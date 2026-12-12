// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Group,
  Modal,
  Progress,
  Radio,
  Select,
  Stack,
  Text,
} from "@mantine/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  call,
  errorMessage,
  type ImportPlan,
  runJob,
  type Selection,
  type Stream,
  type StreamInfo,
} from "../engine";
import { bytes, count } from "../format";
import { t } from "../i18n";
import { SamplingInput } from "./SamplingInput";
import { timezoneOptions } from "./timezones";

const zones = timezoneOptions(
  t("import.suggestedZones"),
  t("import.allZones"),
  t("import.fixedZones"),
);

/** The streams this batch can extend: the same format, columns and sampling step. */
function extendable(
  group: ImportPlan["groups"][number],
  mode: "managed" | "direct",
  streams: StreamInfo[],
  readers: Record<string, Stream>,
) {
  return streams.filter(
    (s) =>
      readers[s.id] &&
      s.format === (mode === "managed" ? "parquet" : group.format) &&
      s.layouts.some(
        (layout) =>
          layout.columns.length === group.columns.length &&
          (group.step_s == null ||
            layout.step_s == null ||
            Math.abs(layout.step_s - group.step_s) < 0.000001) &&
          layout.columns.every((column) => group.columns.includes(column)),
      ),
  );
}

/** A selection that appends to a stream keeps that stream's clock and sampling. */
const appending = (id: string, reader: Stream): Selection => ({
  id,
  target: reader.id,
  sampling: reader.sampling,
  timezone: reader.timestamp?.timezone ?? "",
  reference: reader.timestamp?.reference ?? "end",
});

interface Props {
  root: string;
  opened: boolean;
  onClose: () => void;
  onAdded: (streams?: string[]) => Promise<void>;
  streams?: StreamInfo[];
  lowFrequency?: boolean;
}

export function AddData({
  root,
  opened,
  onClose,
  onAdded,
  streams = [],
  lowFrequency = false,
}: Props) {
  const [restoring, setRestoring] = useState(true);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [selections, setSelections] = useState<Selection[]>([]);
  const [mode, setMode] = useState<"managed" | "direct">("managed");
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState<string | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0, message: "" });
  const [error, setError] = useState<string | null>(null);
  const [readers, setReaders] = useState<Record<string, Stream>>({});
  const streamIds = streams.map((s) => s.id).join("\n");

  // Later batches go to the stream they continue, without being asked again.
  const review = useCallback(
    (p: ImportPlan, known: Record<string, Stream>) => {
      const biometFiles = new Set(
        p.groups
          .filter((g) => g.format === "ghg_biomet")
          .flatMap((g) => g.files.map((f) => f.path)),
      );
      const groups = p.groups.filter(
        (g) => !lowFrequency || g.format !== "ghg" || !g.files.some((f) => biometFiles.has(f.path)),
      );
      const extends_ = (mode: "managed" | "direct") =>
        groups.some((g) => extendable(g, mode, streams, known).length);
      const proposed =
        p.mode ?? (!extends_("managed") && extends_("direct") ? "direct" : "managed");
      setPlan(p);
      setMode(proposed);
      setSelections(
        p.selections.length
          ? p.selections
          : groups.map((g) => {
              const [stream] = extendable(g, proposed, streams, known);
              const reader = stream && known[stream.id];
              return reader
                ? appending(g.id, reader)
                : { id: g.id, sampling: g.sampling, timezone: "" };
            }),
      );
    },
    [lowFrequency, streams],
  );
  // The review is rebuilt when a stream list arrives, not on every render of it.
  const reviewRef = useRef(review);
  reviewRef.current = review;

  useEffect(() => {
    if (!opened) {
      setRestoring(true);
      return;
    }
    let active = true;
    setRestoring(true);
    void Promise.all([
      call("project.pending_import", { path: root }),
      Promise.allSettled(
        streamIds
          ? streamIds.split("\n").map((id) => call("streams.get", { path: root, stream_id: id }))
          : [],
      ),
    ])
      .then(([{ plan: p }, results]) => {
        if (!active) return;
        const known = Object.fromEntries(
          results.flatMap((result) =>
            result.status === "fulfilled" ? [[result.value.stream.id, result.value.stream]] : [],
          ),
        );
        setReaders(known);
        if (p) reviewRef.current(p, known);
        else setPlan(null);
      })
      .catch((e) => {
        if (active) setError(errorMessage(e));
      })
      .finally(() => {
        if (active) setRestoring(false);
      });
    return () => {
      active = false;
    };
  }, [opened, root, streamIds]);

  const pick = async (directory: boolean) => {
    let paths: string[] = [];
    try {
      const p = await open({ directory, multiple: true, title: t("new.addData") });
      paths = Array.isArray(p) ? p : typeof p === "string" ? [p] : [];
    } catch (e) {
      setError(errorMessage(e));
    }
    if (paths.length) await prepare(paths);
  };

  const prepare = async (sources: string[]) => {
    setBusy(true);
    setError(null);
    let id = "";
    try {
      const done = await runJob(
        async () => {
          const result = await call("project.prepare_import", { path: root, sources });
          id = result.import_id;
          return result;
        },
        (p) => setProgress({ done: p.done, total: p.total, message: p.message ?? "" }),
        setJob,
      );
      if (!done.ok && !done.cancelled) throw new Error(done.error ?? "");
      review(await call("project.import_plan", { path: root, import_id: id }), readers);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      setJob(null);
    }
  };

  const apply = async () => {
    if (!plan) return;
    setBusy(true);
    setError(null);
    try {
      const done = await runJob(
        () =>
          call("project.import_data", {
            path: root,
            import_id: plan.id,
            mode,
            selections,
            // Adding with these settings on screen is the confirmation.
            confirmed: true,
          }),
        (p) => setProgress({ done: p.done, total: p.total, message: p.message ?? "" }),
        setJob,
      );
      const updated = await call("project.import_plan", { path: root, import_id: plan.id });
      setPlan(updated);
      if (!done.ok && !done.cancelled) throw new Error(done.error ?? "");
      await onAdded(done.ok ? selections.map((s) => s.target ?? s.id) : undefined);
      if (done.ok) {
        setPlan(null);
        setSelections([]);
        onClose();
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      setJob(null);
    }
  };

  const change = (id: string, field: "sampling" | "timezone", value: string) =>
    setSelections((old) => old.map((s) => (s.id === id ? { ...s, [field]: value } : s)));
  const locked = plan?.mode != null;
  const allAppend = selections.length > 0 && selections.every((s) => s.target);

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t(lowFrequency ? "low.add" : "new.addData")}
      size={960}
      closeOnClickOutside={!busy}
      closeOnEscape={!busy}
      withCloseButton={!busy}
    >
      <Stack gap="sm" data-testid="import-panel" aria-busy={restoring || busy}>
        <Text size="sm" c="dimmed">
          {t(lowFrequency ? "low.importHelp" : "import.help")}
        </Text>
        {restoring && (
          <Text size="sm" role="status">
            Restoring import review…
          </Text>
        )}
        {!plan && !busy && !restoring && (
          <Group>
            <Button onClick={() => void pick(false)}>{t("new.addFiles")}</Button>
            <Button variant="default" onClick={() => void pick(true)}>
              {t("new.addFolder")}
            </Button>
          </Group>
        )}
        {busy && (
          <Stack gap={4}>
            <Progress
              value={progress.total ? (100 * progress.done) / progress.total : 0}
              animated
            />
            <Text size="sm" role="status">
              {t("import.progress", {
                done: count(progress.done),
                total: count(progress.total),
              })}{" "}
              {progress.message}
            </Text>
            <Button
              variant="default"
              disabled={!job}
              onClick={() => job && call("jobs.cancel", { job })}
            >
              {t("project.cancel")}
            </Button>
          </Stack>
        )}
        {plan && !busy && !restoring && (
          <>
            {plan.status !== "ready" && <Alert color="orange">{t("import.resume")}</Alert>}
            {!allAppend && (
              <Radio.Group
                className="import-storage"
                label={t("import.storage")}
                value={mode}
                onChange={(v) => {
                  setMode(v as typeof mode);
                  setSelections((old) => old.map((s) => ({ ...s, target: null })));
                }}
              >
                <Stack gap={4} mt={4}>
                  <Radio disabled={locked} value="managed" label={t("import.managed")} />
                  <Radio disabled={locked} value="direct" label={t("import.direct")} />
                </Stack>
              </Radio.Group>
            )}
            {plan.groups.map((g) => {
              const selection = selections.find((s) => s.id === g.id);
              const compatible = extendable(g, mode, streams, readers);
              return (
                <Card className="import-group" withBorder padding="lg" key={g.id}>
                  <Stack gap={12}>
                    <Group>
                      <Checkbox
                        // The stream it goes to, and a file name a person recognizes.
                        label={`${selection?.target ?? g.id} · ${
                          g.files[0]?.path.split(/[\\/]/).pop() ?? ""
                        }${g.files.length > 1 ? ` +${g.files.length - 1}` : ""}`}
                        checked={!!selection}
                        disabled={locked}
                        onChange={(e) => {
                          const checked = e.currentTarget.checked;
                          setSelections((old) =>
                            checked
                              ? [...old, { id: g.id, sampling: g.sampling, timezone: "" }]
                              : old.filter((s) => s.id !== g.id),
                          );
                        }}
                      />
                      <Badge>{g.format}</Badge>
                      <Text size="xs">
                        {t("import.group", {
                          files: g.files.length,
                          records: count(g.files.reduce((n, f) => n + f.records, 0)),
                          size: bytes(g.files.reduce((n, f) => n + f.size, 0)),
                        })}
                      </Text>
                    </Group>
                    <details>
                      <summary>
                        <Text span size="sm">
                          {t("import.contents", { n: g.columns.length })}
                        </Text>
                      </summary>
                      <Stack gap={4} mt="xs">
                        {g.identity.length > 0 && (
                          <Text size="xs" c="dimmed">
                            {g.identity.join(" · ")}
                          </Text>
                        )}
                        <Text size="xs" ff="monospace" style={{ overflowWrap: "anywhere" }}>
                          {g.columns.join(", ")}
                        </Text>
                        <Text size="xs" c="dimmed" style={{ overflowWrap: "anywhere" }}>
                          {g.files[0]?.path}
                          {g.files.length > 1 ? ` (+${g.files.length - 1})` : ""}
                        </Text>
                      </Stack>
                    </details>
                    {selection && (
                      <Stack gap="sm">
                        {compatible.length > 0 && (
                          <Select
                            label={t("import.destination")}
                            description={t("import.destinationHelp")}
                            data={[
                              ...compatible.map((s) => ({
                                value: s.id,
                                label: t("import.extendStream", { id: s.id, n: s.files }),
                              })),
                              { value: "__new__", label: t("import.newStream") },
                            ]}
                            value={selection.target ?? "__new__"}
                            disabled={locked}
                            allowDeselect={false}
                            onChange={(target) => {
                              const reader = readers[target ?? ""];
                              setSelections((old) =>
                                old.map((s) =>
                                  s.id === g.id
                                    ? reader
                                      ? appending(g.id, reader)
                                      : { id: g.id, sampling: g.sampling, timezone: "" }
                                    : s,
                                ),
                              );
                            }}
                          />
                        )}
                        {selection.target ? (
                          <Text size="sm">
                            {t("import.keepMappings", {
                              sampling: selection.sampling,
                              timezone: selection.timezone,
                            })}
                          </Text>
                        ) : (
                          <>
                            <Group grow align="flex-start">
                              <SamplingInput
                                label={t("import.sampling")}
                                description={t("import.measured", { step: g.step_s ?? "—" })}
                                measured={g.sampling}
                                value={selection.sampling}
                                disabled={locked}
                                onChange={(value) => change(g.id, "sampling", value)}
                              />
                              <Select
                                label={t("import.timezone")}
                                placeholder={t("import.chooseTimezone")}
                                description={t("import.clock")}
                                data={zones}
                                searchable
                                clearable
                                nothingFoundMessage={t("import.noTimezone")}
                                value={selection.timezone || null}
                                disabled={locked}
                                onChange={(value) => change(g.id, "timezone", value ?? "")}
                              />
                            </Group>
                            <Select
                              label={t("stream.reference")}
                              description={t("low.referenceHelp")}
                              value={selection.reference ?? "end"}
                              data={[
                                { value: "start", label: t("stream.start") },
                                { value: "middle", label: t("stream.middle") },
                                { value: "end", label: t("stream.end") },
                              ]}
                              allowDeselect={false}
                              disabled={locked}
                              onChange={(value) =>
                                setSelections((old) =>
                                  old.map((s) =>
                                    s.id === g.id
                                      ? { ...s, reference: value as Selection["reference"] }
                                      : s,
                                  ),
                                )
                              }
                            />
                          </>
                        )}
                      </Stack>
                    )}
                  </Stack>
                </Card>
              );
            })}
            {plan.excluded.length > 0 && (
              <Alert color="orange" title={t("import.excluded", { n: plan.excluded.length })}>
                {plan.excluded.slice(0, 100).map((f) => (
                  <Text size="xs" key={`${f.path}|${f.reason}`}>
                    {f.path}: {f.reason}
                  </Text>
                ))}
              </Alert>
            )}
          </>
        )}
        {error && (
          <Alert color="red" role="alert">
            {error}
          </Alert>
        )}
        {!busy && (
          <Group className="modal-footer" justify="flex-end">
            {plan && !restoring && (
              <Button
                variant="subtle"
                onClick={() => {
                  setPlan(null);
                  setError(null);
                }}
              >
                {t("import.other")}
              </Button>
            )}
            <Button variant="default" onClick={onClose}>
              {t("new.cancel")}
            </Button>
            {!restoring && plan && (
              <Button
                disabled={
                  !selections.length ||
                  selections.some((s) => !s.sampling.trim() || !s.timezone.trim())
                }
                onClick={() => void apply()}
              >
                {locked ? t("import.retry") : t("import.add")}
              </Button>
            )}
          </Group>
        )}
      </Stack>
    </Modal>
  );
}
