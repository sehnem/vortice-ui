// SPDX-License-Identifier: AGPL-3.0-or-later
// An open project: its station's streams (Data) and the file viewer. The file index
// is brought up to date on opening and on demand; data files are never moved.
import { Alert, Button, Group, Progress, Stack, Tabs, Text, Title } from "@mantine/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { call, errorMessage, type ProjectInfo, runJob } from "../engine";
import { count } from "../format";
import { t } from "../i18n";
import { Inspector } from "../inspector/Inspector";
import { Streams } from "./Streams";

type Scan =
  | { kind: "idle" }
  | { kind: "running"; job: string | null; done: number; total: number; file: string }
  | { kind: "failed"; message: string };

export function Project({ initial, onClose }: { initial: ProjectInfo; onClose: () => void }) {
  const [info, setInfo] = useState(initial);
  const [scan, setScan] = useState<Scan>({ kind: "idle" });
  const [viewing, setViewing] = useState<string | null>(null);
  const [tab, setTab] = useState<string | null>("data");
  const started = useRef(false);

  const reload = useCallback(
    () =>
      call("project.open", { path: info.root })
        .then(setInfo)
        .catch((e: unknown) => setScan({ kind: "failed", message: errorMessage(e) })),
    [info.root],
  );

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
    if (initial.streams.some((s) => s.scanned < s.files)) void runScan();
  }, [initial, runScan]);

  if (viewing) {
    return (
      <Inspector initialPath={viewing} backLabel={info.name} onBack={() => setViewing(null)} />
    );
  }

  const pending = info.streams.reduce((n, s) => n + s.files - s.scanned, 0);
  return (
    <Stack gap="md">
      <Group justify="space-between">
        <Group gap="xs">
          <Button variant="subtle" size="compact-sm" onClick={onClose}>
            ← {t("app.name")}
          </Button>
          <Title order={3}>{info.name}</Title>
          {info.site && info.site !== info.name && <Text c="dimmed">{info.site}</Text>}
        </Group>
        <Text size="xs" c="dimmed" ff="monospace" title={info.root}>
          {info.root}
        </Text>
      </Group>
      {info.problems.length > 0 && (
        <Alert color="orange" title={t("project.problems", { station: info.station })}>
          {info.problems.map((p) => (
            <Text key={p} size="xs" ff="monospace" style={{ whiteSpace: "pre-wrap" }}>
              {p}
            </Text>
          ))}
        </Alert>
      )}
      <Tabs value={tab} onChange={setTab} keepMounted={false}>
        <Tabs.List>
          <Tabs.Tab value="data">{t("project.data")}</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="data" pt="sm">
          <Stack gap="sm">
            <Group gap="sm">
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
                <>
                  <Button size="compact-sm" variant="default" onClick={() => void runScan()}>
                    {t("project.scan")}
                  </Button>
                  <Text size="xs" c="dimmed">
                    {pending > 0
                      ? t("project.pending", { n: count(pending) })
                      : t("project.upToDate")}
                  </Text>
                </>
              )}
            </Group>
            {scan.kind === "failed" && <Alert color="red">{scan.message}</Alert>}
            <Streams root={info.root} streams={info.streams} onOpen={setViewing} />
          </Stack>
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}
