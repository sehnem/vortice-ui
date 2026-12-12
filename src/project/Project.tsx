// SPDX-License-Identifier: AGPL-3.0-or-later
// An open project: its station's streams (Data) and the file viewer. The file index
// is brought up to date on opening and on demand; data files are never moved.
import {
  Alert,
  Button,
  Group,
  Loader,
  Modal,
  Progress,
  Stack,
  Tabs,
  Text,
  Title,
} from "@mantine/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { Configuration } from "../configuration/Configuration";
import { effectiveState, type RecordValue, text } from "../configuration/stationState";
import { call, errorMessage, type ProjectInfo, runJob, type SetupDocument } from "../engine";
import { count } from "../format";
import { t } from "../i18n";
import { Inspector } from "../inspector/Inspector";
import { Runs } from "../runs/Runs";
import { Icon } from "../ui";
import { AddData } from "./AddData";
import { SetupFlow } from "./SetupFlow";
import type { SiteAction } from "./Sites";
import { StreamEditor } from "./StreamEditor";
import { Streams } from "./Streams";

type Scan =
  | { kind: "idle" }
  | { kind: "running"; job: string | null; done: number; total: number; file: string }
  | { kind: "failed"; message: string };

export function Project({
  initial,
  onClose,
  initialAction = "data",
}: {
  initial: ProjectInfo;
  onClose: () => void;
  initialAction?: SiteAction;
}) {
  const [info, setInfo] = useState(initial);
  const [setup, setSetup] = useState<SetupDocument | null>(null);
  const [setupError, setSetupError] = useState("");
  const [scan, setScan] = useState<Scan>({ kind: "idle" });
  const [viewing, setViewing] = useState<{ path: string; table?: string; stream?: string } | null>(
    null,
  );
  const [editing, setEditing] = useState<{ id: string | null } | null>(null);
  const [adding, setAdding] = useState(initialAction === "add_data");
  const [lowFrequency, setLowFrequency] = useState(false);
  const [processingVariant, setProcessingVariant] = useState<string | undefined>();
  const [tab, setTab] = useState<string | null>(initialAction === "process" ? "runs" : "data");
  // The guided column mapping, shown in place of the sensor list.
  const [mapping, setMapping] = useState<{ stream?: string; sensor?: string } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const navigate = (action: () => void) => {
    if (dirty) setLeaving(() => action);
    else action();
  };
  // Column mappings started from the Sensors tab are kept as a setup draft until they
  // are finished; leaving them drops it, so the site stays as it was saved.
  const dropMapping = async () => {
    const status = await call("setup.load", { path: info.root });
    if (status.draft && !status.issues.length) {
      await call("setup.discard", { path: info.root, revision: status.revision });
    }
    setSetup(await call("setup.load", { path: info.root }));
  };
  const started = useRef(false);

  const reload = useCallback(
    () =>
      Promise.all([
        call("project.open", { path: info.root }),
        call("setup.load", { path: info.root }),
      ])
        .then(([updated, status]) => {
          setInfo(updated);
          setSetup(status);
        })
        .catch((e: unknown) => setScan({ kind: "failed", message: errorMessage(e) })),
    [info.root],
  );
  const loadSetup = useCallback(() => {
    setSetupError("");
    void call("setup.load", { path: info.root })
      .then(setSetup)
      .catch((e) => setSetupError(errorMessage(e)));
  }, [info.root]);
  useEffect(loadSetup, [loadSetup]);

  const runScan = useCallback(async () => {
    setScan({ kind: "running", job: null, done: 0, total: 0, file: "" });
    try {
      const done = await runJob(
        () => call("project.scan", { path: info.root }),
        (p) =>
          setScan({
            kind: "running",
            job: p.job,
            done: p.done,
            total: p.total,
            file: p.message ?? "",
          }),
        (job) => setScan((s) => (s.kind === "running" ? { ...s, job } : s)),
      );
      setScan(
        done.ok || done.cancelled
          ? { kind: "idle" }
          : { kind: "failed", message: done.error ?? "" },
      );
    } catch (e) {
      setScan({ kind: "failed", message: errorMessage(e) });
    }
    await reload();
  }, [info.root, reload]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (initialAction === "data" && initial.streams.some((s) => s.scanned < s.files))
      void runScan();
  }, [initial, initialAction, runScan]);

  if (!setup)
    return (
      <Stack>
        <Button variant="subtle" onClick={onClose}>
          Sites
        </Button>
        {setupError ? (
          <Alert color="red" role="alert">
            {setupError}
            <Button variant="default" onClick={loadSetup}>
              Retry loading setup
            </Button>
          </Alert>
        ) : (
          <Group>
            <Loader size="sm" />
            <Text>Opening project setup…</Text>
          </Group>
        )}
      </Stack>
    );
  if (setup.required && !mapping)
    return (
      <SetupFlow
        key={info.root}
        initial={setup}
        info={info}
        onClose={onClose}
        onDiscard={reload}
        onComplete={async () => {
          await reload();
          setTab("runs");
        }}
      />
    );
  if (viewing) {
    return (
      <Inspector
        initialPath={viewing.path}
        initialTable={viewing.table}
        initialProject={info.root}
        initialStream={viewing.stream}
        backLabel={info.name}
        onBack={() => setViewing(null)}
      />
    );
  }

  const pending = info.streams.reduce((n, s) => n + s.files - s.scanned, 0);
  return (
    <Stack gap="lg">
      <div className="project-heading">
        <Group gap="md">
          <Button variant="subtle" size="compact-sm" onClick={() => navigate(onClose)}>
            {t("sites.back")}
          </Button>
          <Text size="xs" c="dimmed">
            /
          </Text>
          <Title order={1}>{info.site || info.name}</Title>
        </Group>
        <Text className="project-path" size="xs" c="dimmed" ff="monospace" title={info.root}>
          {info.root}
        </Text>
      </div>
      <Tabs
        value={tab}
        onChange={(v) =>
          navigate(() => {
            setDirty(false);
            setMapping(null);
            setTab(v);
          })
        }
        keepMounted={false}
      >
        <Tabs.List>
          <Tabs.Tab value="data">{t("project.data")}</Tabs.Tab>
          <Tabs.Tab value="station">{t("station.sensors")}</Tabs.Tab>
          <Tabs.Tab value="context">{t("project.settings")}</Tabs.Tab>
          <Tabs.Tab value="processing">{t("config.processing")}</Tabs.Tab>
          <Tabs.Tab value="runs">{t("run.title")}</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="data" pt="lg">
          {info.problems.length > 0 && (
            <Alert color="orange" title={t("project.problems", { station: info.station })}>
              {info.problems.map((p) => (
                <Text key={p} size="xs" ff="monospace" style={{ whiteSpace: "pre-wrap" }}>
                  {p}
                </Text>
              ))}
            </Alert>
          )}
          <Stack gap="sm">
            <div className="data-toolbar">
              <div>
                <Title order={3} size="h4">
                  {t("project.streams")}
                </Title>
                <Text size="xs" c="dimmed" mt={4}>
                  {t("project.dataHelp")}
                </Text>
              </div>
              <Group gap="sm">
                <Button
                  size="sm"
                  leftSection={<Icon name="plus" size={16} />}
                  disabled={scan.kind === "running"}
                  onClick={() => {
                    setLowFrequency(false);
                    setAdding(true);
                  }}
                >
                  {t("new.addData")}
                </Button>
                <Button
                  size="sm"
                  variant="default"
                  disabled={scan.kind === "running"}
                  onClick={() => {
                    setLowFrequency(true);
                    setAdding(true);
                  }}
                >
                  {t("low.add")}
                </Button>
                <Button
                  size="sm"
                  variant="subtle"
                  color="gray"
                  disabled={scan.kind === "running"}
                  onClick={() => setEditing({ id: null })}
                >
                  {t("stream.new")}
                </Button>
                {scan.kind === "running" ? (
                  <>
                    <Progress
                      value={scan.total ? (100 * scan.done) / scan.total : 0}
                      w={240}
                      animated
                      data-testid="scan-progress"
                    />
                    <Text size="xs" c="dimmed">
                      {t("project.scanning", { done: count(scan.done), total: count(scan.total) })}{" "}
                      {scan.file}
                    </Text>
                    <Button
                      size="compact-xs"
                      variant="default"
                      disabled={scan.job === null}
                      onClick={() => scan.job && call("jobs.cancel", { job: scan.job })}
                    >
                      {t("project.cancel")}
                    </Button>
                  </>
                ) : (
                  pending > 0 && (
                    <>
                      <Button
                        size="sm"
                        variant="subtle"
                        leftSection={<Icon name="refresh" size={15} />}
                        onClick={() => void runScan()}
                      >
                        {t("project.scan")}
                      </Button>
                      <Text size="xs" c="dimmed">
                        {t("project.pending", { n: count(pending) })}
                      </Text>
                    </>
                  )
                )}
              </Group>
            </div>
            {scan.kind === "failed" && <Alert color="red">{scan.message}</Alert>}
            <Streams
              root={info.root}
              streams={info.streams}
              onOpen={(path, table, stream) => setViewing({ path, table, stream })}
              onEdit={scan.kind === "running" ? undefined : (id) => setEditing({ id })}
              mapped={
                new Set(
                  Object.values(
                    effectiveState((setup.configuration.values ?? {}) as RecordValue).variables,
                  ).map((v) => text(v.stream)),
                )
              }
              onMap={(id) => {
                setMapping({ stream: id });
                setTab("station");
              }}
            />
          </Stack>
        </Tabs.Panel>
        <Tabs.Panel value="station" pt="lg">
          {mapping ? (
            <Stack align="flex-start">
              <Button
                variant="subtle"
                size="compact-sm"
                onClick={() =>
                  navigate(() => {
                    setDirty(false);
                    setMapping(null);
                  })
                }
              >
                {t("project.backToSensors")}
              </Button>
              <SetupFlow
                key={`${mapping.stream}:${mapping.sensor}`}
                initial={setup}
                info={info}
                embedded
                onResume={(status) => {
                  setSetup(status);
                  if (!status.issues.length) setDirty(true);
                }}
                initialStream={mapping.stream}
                initialSensor={mapping.sensor}
                onComplete={async () => {
                  await reload();
                  setDirty(false);
                  setMapping(null);
                  setTab("runs");
                }}
              />
            </Stack>
          ) : (
            <Configuration
              key="sensors"
              root={info.root}
              kind="station"
              area="sensors"
              variants={info.variants}
              indexedStreams={info.streams}
              onSaved={reload}
              onDirty={setDirty}
              onMapColumns={(sensor) => setMapping({ sensor })}
            />
          )}
        </Tabs.Panel>
        <Tabs.Panel value="context" pt="lg">
          <Configuration
            key="settings"
            root={info.root}
            kind="station"
            variants={info.variants}
            indexedStreams={info.streams}
            onSaved={reload}
            onDirty={setDirty}
          />
        </Tabs.Panel>
        <Tabs.Panel value="processing" pt="lg">
          <Configuration
            root={info.root}
            kind="processing"
            initialVariant={processingVariant}
            variants={info.variants}
            indexedStreams={info.streams}
            onSaved={reload}
            onDirty={setDirty}
          />
        </Tabs.Panel>
        <Tabs.Panel value="runs" pt="lg">
          <Runs
            root={info.root}
            variants={info.variants}
            onConfigure={(variant) => {
              setProcessingVariant(variant);
              setTab("processing");
            }}
          />
        </Tabs.Panel>
      </Tabs>
      <AddData
        root={info.root}
        opened={adding}
        streams={info.streams}
        lowFrequency={lowFrequency}
        onClose={() => setAdding(false)}
        onAdded={async (ids) => {
          const updated = await call("project.open", { path: info.root });
          setInfo(updated);
          // Data that continues a stream is ready to process; a new stream needs
          // its columns mapped first.
          const added = ids?.filter((id) => !info.streams.some((s) => s.id === id)) ?? [];
          const unmapped = added.find((id) => updated.streams.some((s) => s.id === id));
          if (unmapped) {
            setMapping({ stream: unmapped });
            setTab("station");
          } else if (ids?.length) setTab("runs");
        }}
      />
      {editing && (
        <StreamEditor
          root={info.root}
          streamId={editing.id}
          onClose={() => setEditing(null)}
          onSaved={reload}
        />
      )}
      <Modal opened={!!leaving} onClose={() => setLeaving(null)} title={t("config.unsaved")}>
        <Stack>
          <Text size="sm">{t("config.discardHelp")}</Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setLeaving(null)}>
              {t("new.cancel")}
            </Button>
            <Button
              color="red"
              onClick={async () => {
                const action = leaving;
                setLeaving(null);
                setDirty(false);
                if (mapping) {
                  await dropMapping().catch((e: unknown) =>
                    setScan({ kind: "failed", message: errorMessage(e) }),
                  );
                }
                action?.();
              }}
            >
              {t("config.discard")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}
