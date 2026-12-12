// SPDX-License-Identifier: AGPL-3.0-or-later
import { Alert, Badge, Button, Group, Loader, Select, Stack, Text, Title } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import { type ColumnEvidence, collectHeaders } from "../configuration/columnMapping";
import { Field, type FormContext, object, type Schema } from "../configuration/SchemaForm";
import {
  applySensorMappings,
  type SensorMeasurement,
  sensorMappingIssue,
  suggestSensorColumns,
} from "../configuration/sensorMapping";
import {
  appendChange,
  effectiveState,
  type RecordValue,
  records,
  text,
} from "../configuration/stationState";
import { call, errorMessage, type ProjectInfo, runJob, type SetupDocument } from "../engine";
import { count } from "../format";
import { t } from "../i18n";
import { AddData } from "./AddData";
import { SetupAssignments } from "./SetupAssignments";
import { SetupSensors } from "./SetupSensors";
import { freshSetup, type SetupDraft, sensorTasks, unusedColumns } from "./setupState";

const steps = ["Sensors", "Data files", "Map sensors", "Review"];
type Evidence = {
  columns: Record<string, ColumnEvidence>;
  complete: boolean;
  error: string;
  done: number;
  total: number;
};
export function SetupFlow({
  initial,
  info,
  onComplete,
  onClose,
  embedded = false,
  initialStream,
  initialSensor,
  onResume,
  onDiscard,
}: {
  initial: SetupDocument;
  info: ProjectInfo;
  onComplete: () => Promise<void>;
  onClose?: () => void;
  embedded?: boolean;
  initialStream?: string;
  initialSensor?: string;
  onResume?: (status: SetupDocument) => void;
  /** Offered when the saved station already works without these changes. */
  onDiscard?: () => Promise<void>;
}) {
  const initialDraft =
    initial.draft?.version === 1
      ? (initial.draft as unknown as SetupDraft)
      : freshSetup(initial.configuration.values as RecordValue);
  if (
    !initial.draft &&
    initial.configuration.draft &&
    !records(initialDraft.values.equipment).length &&
    !records(initialDraft.values.streams).length
  ) {
    // The empty-project template marks these zeroes as TODOs. They are not
    // observations; keep the draft blank until the user supplies the location.
    initialDraft.values = {
      ...initialDraft.values,
      site: {
        ...object(initialDraft.values.site),
        latitude_deg: null,
        longitude_deg: null,
        altitude_m: null,
      },
    };
  }
  const [draft, setDraft] = useState<SetupDraft>(() => ({
    ...initialDraft,
    step: embedded ? (records(initialDraft.values.streams).length ? 2 : 1) : initialDraft.step,
  }));
  const [doc, setDoc] = useState(initial.configuration);
  const docRef = useRef(doc);
  const revision = useRef(initial.revision);
  const queue = useRef(Promise.resolve());
  const [saving, setSaving] = useState(0);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(initial.stale);
  const [adding, setAdding] = useState(false);
  const [evidence, setEvidence] = useState<Record<string, Evidence>>({});
  const [reviewIssues, setReviewIssues] = useState<{ path: string; message: string }[]>([]);
  const [sensorEditing, setSensorEditing] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanInfo, setScanInfo] = useState(info);
  const context: FormContext = {
    schema: doc.schema_ as Schema,
    values: draft.values,
    columns: {
      ...doc.columns,
      ...Object.fromEntries(
        scanInfo.streams
          .filter((s) => s.layouts.length)
          .map((s) => [s.id, [...new Set(s.layouts.flatMap((l) => l.columns))]]),
      ),
      ...Object.fromEntries(
        Object.entries(evidence).map(([stream, review]) => [
          stream,
          [...new Set([...(doc.columns[stream] || []), ...Object.keys(review.columns)])],
        ]),
      ),
    },
    references: doc.references,
    dateHints: doc.date_hints,
    timezone: text(object(draft.values.site).timezone) || doc.timezone,
  };
  const tasks = sensorTasks(context);
  // A sensor the saved station already maps needs no new confirmation until its
  // mapping is edited here.
  const keeps = (task: (typeof tasks)[number]) =>
    !draft.rows[task.key] &&
    Object.values(effectiveState(doc.values as RecordValue, task.at || undefined).variables).some(
      (v) => v.stream === task.stream && v.position === task.position,
    );
  const isDone = (task: (typeof tasks)[number], confirmed = draft.confirmed) =>
    confirmed.includes(task.key) || draft.excluded.includes(task.key) || keeps(task);
  const pending = tasks.filter((task) => !isDone(task));
  const asked = (task: (typeof tasks)[number]) =>
    (!initialStream || task.stream === initialStream) &&
    (!initialSensor || task.sensor.id === initialSensor);
  const selected =
    tasks.find((task) => task.key === draft.active) ||
    pending.find(asked) ||
    pending[0] ||
    tasks.find(asked) ||
    tasks[0];
  const review = selected ? evidence[selected.stream] : undefined;
  const preset =
    selected &&
    (selected.presets.find((p) => p.id === draft.outputs[selected.key]) ||
      (selected.presets.length === 1 ? selected.presets[0] : undefined));
  const existingRows: SensorMeasurement[] = selected
    ? Object.values(effectiveState(draft.values, selected.at || undefined).variables)
        .filter((v) => v.stream === selected.stream && v.position === selected.position)
        .map((v, i) => ({
          key: `saved-${i}`,
          role: text(v.role),
          species: text(v.species),
          quantity: text(v.quantity),
          units: text(v.units),
          suggestedUnits: text(v.units),
          column: text(v.column),
          unitSource: "Saved mapping",
        }))
    : [];
  const rows = selected
    ? draft.rows[selected.key] ||
      (existingRows.length
        ? existingRows
        : preset && review?.complete && !review.error
          ? suggestSensorColumns(
              preset,
              context.columns[selected.stream] || [],
              context,
              selected.at,
              selected.stream,
              selected.position,
              review.columns,
              true,
            )
          : [])
    : [];
  const allMapped = tasks.length > 0 && pending.length === 0;
  const hasData = records(draft.values.streams).length > 0;
  const hasSensors = records(draft.values.equipment).length > 0;
  const manyStreams = records(draft.values.streams).length > 1;
  const unusedItems = unusedColumns(context);
  const unusedCount = unusedItems.reduce((n, [, columns]) => n + columns.length, 0);
  const locked = saving > 0 || stale || scanning || !!error;
  const located = ["latitude_deg", "longitude_deg", "altitude_m"].every(
    (key) => object(draft.values.site)[key] != null,
  );
  const persist = (change: SetupDraft) => {
    // Saving from the embedded view reopens the full setup: keep the sensor in hand.
    const next = { ...change, active: change.active || selected?.key || "" };
    setDraft(next);
    setSaving((n) => n + 1);
    setReviewIssues([]);
    const savingDoc = docRef.current;
    const pending = queue.current.then(async () => {
      const saved = await call("setup.checkpoint", {
        path: info.root,
        revision: revision.current,
        station_version: savingDoc.version,
        draft: next as unknown as Record<string, unknown>,
      });
      revision.current = saved.revision;
      if (embedded)
        onResume?.({
          ...initial,
          configuration: savingDoc,
          required: true,
          revision: saved.revision,
          draft: next as unknown as Record<string, unknown>,
        });
    });
    queue.current = pending.catch(() => {});
    void pending.catch((e) => setError(errorMessage(e))).finally(() => setSaving((n) => n - 1));
    return pending;
  };
  const navigate = (step: number) => void persist({ ...draft, step }).catch(() => {});
  const canVisit = (step: number) =>
    !locked &&
    (step === 0 ||
      (hasSensors && !sensorEditing && (step === 1 || (hasData && (step === 2 || allMapped)))));
  // Inspect headers incrementally once per source/version. Never infer units from
  // a partial review or reread data on each sensor selection.
  useEffect(() => {
    let active = true;
    const streams = Object.keys(doc.columns);
    setEvidence({});
    void (async () => {
      for (const stream of streams) {
        let result: Evidence = { columns: {}, complete: false, error: "", done: 0, total: 0 };
        let reviewId: string | undefined;
        try {
          do {
            const batch = await call("columns.review", {
              path: info.root,
              stream_id: stream,
              version: doc.version,
              offset: result.done,
              limit: 20,
              review_id: reviewId,
            });
            if (!active) return;
            reviewId = batch.review_id;
            result = {
              columns: collectHeaders(batch.headers, result.columns),
              done: batch.next_offset,
              total: batch.total,
              complete: batch.next_offset === batch.total,
              error: [
                result.error,
                ...batch.missing,
                ...batch.headers.filter((h) => h.error).map((h) => `${h.path}: ${h.error}`),
              ]
                .filter(Boolean)
                .join("\n"),
            };
            setEvidence((old) => ({ ...old, [stream]: result }));
          } while (!result.complete);
        } catch (e) {
          if (active)
            setEvidence((old) => ({ ...old, [stream]: { ...result, error: errorMessage(e) } }));
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [doc.version, doc.columns, info.root]);
  const refreshAfterImport = async () => {
    const [loaded, updated] = await Promise.all([
      call("configuration.load", { path: info.root, kind: "station" }),
      call("project.open", { path: info.root }),
    ]);
    docRef.current = loaded;
    setDoc(loaded);
    setScanInfo(updated);
    const clocks = [
      ...new Set(
        records(loaded.values.streams as RecordValue[])
          .map((stream) => text(object(stream.timestamp).timezone))
          .filter(Boolean),
      ),
    ];
    const site = { ...(loaded.values.site as RecordValue), ...object(draft.values.site) };
    if (!records(draft.values.log).length && clocks.length === 1)
      site.timezone = clocks[0] || site.timezone || "UTC";
    await persist({
      ...draft,
      values: {
        ...draft.values,
        streams: loaded.values.streams as RecordValue[],
        site,
      },
      confirmed: [],
      excluded: [],
      rows: {},
      step: 1,
    });
  };
  const scan = async () => {
    setScanning(true);
    setError("");
    try {
      const result = await runJob(() => call("project.scan", { path: info.root }));
      if (!result.ok) throw Error(result.error || "Data inspection did not finish.");
      const loaded = await call("configuration.load", { path: info.root, kind: "station" });
      docRef.current = loaded;
      setDoc(loaded);
      setScanInfo(await call("project.open", { path: info.root }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setScanning(false);
    }
  };
  const mappingsReady =
    !!selected &&
    (!!preset || existingRows.length > 0) &&
    !!selected.at &&
    !!review?.complete &&
    !review.error;
  const confirm = async () => {
    if (!selected || !review) return;
    try {
      let values = applySensorMappings(
        context,
        selected.at,
        selected.stream,
        selected.sensor,
        selected.position,
        draft.mounts[text(selected.sensor.id)] || {},
        rows,
        review.columns,
      );
      if (draft.mountEdits?.includes(text(selected.sensor.id))) {
        values = appendChange(
          values,
          selected.at,
          { positions: { [selected.position]: draft.mounts[text(selected.sensor.id)] || {} } },
          "program_change",
        );
      }
      const confirmed = [...new Set([...draft.confirmed, selected.key])];
      const excluded = draft.excluded.filter((key) => key !== selected.key);
      const nextTask = tasks.find(
        (task) => !excluded.includes(task.key) && !isDone(task, confirmed),
      );
      await persist({
        ...draft,
        values,
        confirmed,
        excluded,
        active: nextTask?.key || selected.key,
        step: nextTask ? 2 : 3,
      });
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const discard = async () => {
    setSaving((n) => n + 1);
    setError("");
    try {
      await queue.current;
      await call("setup.discard", { path: info.root, revision: revision.current });
      await onDiscard?.();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving((n) => n - 1);
    }
  };
  const finish = async () => {
    setSaving((n) => n + 1);
    setError("");
    try {
      await queue.current;
      const params = {
        path: info.root,
        kind: "station" as const,
        variant: doc.variant,
        version: doc.version,
        station_version: doc.station_version,
        values: draft.values,
      };
      const checked = await call("setup.review", params);
      if (!checked.ok) {
        setReviewIssues(checked.issues);
        return;
      }
      await call("setup.finish", { ...params, revision: revision.current });
      await onComplete();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving((n) => n - 1);
    }
  };
  return (
    <Stack gap="lg" className="setup-flow">
      {!embedded && (
        <Group justify="space-between">
          <Group>
            <Button variant="subtle" disabled={locked} onClick={onClose}>
              Sites
            </Button>
            <Title order={1}>{info.site || info.name}</Title>
            <Badge variant="light">Project setup</Badge>
          </Group>
          <Group gap="sm">
            <Text size="xs" c="dimmed">
              {saving ? "Saving progress…" : "Progress saved on this computer"}
            </Text>
            {onDiscard && !initial.issues.length && (
              <Button variant="default" size="xs" disabled={locked} onClick={() => void discard()}>
                {t("config.discard")}
              </Button>
            )}
          </Group>
        </Group>
      )}
      {stale && (
        <Alert color="orange" title="The station changed outside this setup">
          <Stack>
            <Text size="sm">
              Your previous draft is retained. Load the saved station to review its current sensors
              and mappings.
            </Text>
            <Button
              variant="default"
              onClick={() => {
                setStale(false);
                void persist(freshSetup(doc.values as RecordValue)).catch(() => setStale(true));
              }}
            >
              Load saved station; retain prior draft in history
            </Button>
          </Stack>
        </Alert>
      )}
      {error && (
        <Alert color="red" role="alert" title="Setup could not be saved">
          <Stack>
            <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
              {error}
            </Text>
            <Button
              variant="default"
              onClick={() => {
                setError("");
                void persist(draft).catch(() => {});
              }}
            >
              Retry saving progress
            </Button>
          </Stack>
        </Alert>
      )}
      <div className="setup-shell">
        <nav className="setup-nav" aria-label="Required setup steps">
          {steps.map((label, i) => {
            const done = i === 0 ? hasSensors : i === 1 ? hasData : i === 2 ? allMapped : false;
            return (
              <button
                type="button"
                className="setup-step"
                key={label}
                aria-current={draft.step === i ? "step" : undefined}
                disabled={!canVisit(i)}
                onClick={() => navigate(i)}
              >
                <span className="setup-step-number">{done ? "✓" : i + 1}</span>
                <span>
                  <span className="setup-step-label">{label}</span>
                  <span className="setup-step-status">
                    {draft.step === i
                      ? "Current step"
                      : done
                        ? "Complete"
                        : canVisit(i)
                          ? "Ready"
                          : "Locked"}
                  </span>
                </span>
              </button>
            );
          })}
        </nav>
        <div className="setup-main">
          {draft.step === 0 && (
            <>
              <SetupSensors
                context={context}
                draft={draft}
                disabled={locked}
                onChange={(next) => void persist(next).catch(() => {})}
                onEditingChange={setSensorEditing}
              />
              <div className="setup-footer">
                <Text size="sm" c="dimmed">
                  Save each device before continuing.
                </Text>
                <Button
                  disabled={locked || !hasSensors || sensorEditing}
                  onClick={() => navigate(1)}
                >
                  Continue to data
                </Button>
              </div>
            </>
          )}
          {draft.step === 1 && (
            <>
              <div>
                <Title order={2}>Add your data</Title>
                <Text size="sm" c="dimmed" mt={6}>
                  Attach the files recorded by your sensors. Confirm their recording clock and
                  sampling during import.
                </Text>
              </div>
              <div className="setup-data-list">
                {scanInfo.streams.map((stream) => (
                  <div className="setup-sensor-item" key={stream.id}>
                    <div>
                      <Text fw={500}>{stream.id}</Text>
                      <Text size="sm" c="dimmed">
                        {count(stream.files)}{" "}
                        {t(stream.files === 1 ? "data.fileSingle" : "data.fileLabel")} ·{" "}
                        {count(stream.records)} records · {stream.sampling} ·{" "}
                        {text(
                          object(
                            records(draft.values.streams).find((s) => s.id === stream.id)
                              ?.timestamp,
                          ).timezone,
                        )}
                      </Text>
                      {stream.issues.length > 0 && (
                        <Text size="xs" c="orange">
                          {stream.issues.join(" · ")}
                        </Text>
                      )}
                    </div>
                    <Badge variant="light">
                      {stream.scanned < stream.files ? "Needs inspection" : "Attached"}
                    </Badge>
                  </div>
                ))}
              </div>
              <Group>
                <Button variant="default" disabled={locked} onClick={() => setAdding(true)}>
                  Add data
                </Button>
                {scanInfo.streams.some((s) => s.scanned < s.files) && (
                  <Button
                    variant="default"
                    loading={scanning}
                    disabled={locked}
                    onClick={() => void scan()}
                  >
                    Inspect data files
                  </Button>
                )}
              </Group>
              <Text size="sm" c="dimmed">
                Timestamps remain as recorded. The initial mapping boundary comes from the data
                range in the station clock.
              </Text>
              <div className="setup-footer">
                <Button variant="default" disabled={locked} onClick={() => navigate(0)}>
                  Back
                </Button>
                <Button disabled={locked || !hasData} onClick={() => navigate(2)}>
                  Continue to mapping
                </Button>
              </div>
            </>
          )}
          {draft.step === 2 && (
            <>
              <div>
                <Title order={2}>Map columns to each sensor</Title>
                <Text size="sm" c="dimmed" mt={6}>
                  Confirm each device’s measurements, or explicitly leave it unused for this data
                  source.
                </Text>
              </div>
              <div className="setup-task-list">
                {tasks.map((task) => (
                  <Button
                    key={task.key}
                    variant={selected?.key === task.key ? "light" : "default"}
                    disabled={locked}
                    aria-pressed={selected?.key === task.key}
                    onClick={() => void persist({ ...draft, active: task.key }).catch(() => {})}
                  >
                    {text(object(task.sensor.properties).display_name) || text(task.sensor.id)}
                    {manyStreams && ` · ${task.stream}`}
                    {draft.excluded.includes(task.key) ? " · unused" : isDone(task) ? " ✓" : ""}
                  </Button>
                ))}
              </div>
              {selected && (
                <>
                  <Group justify="space-between">
                    <div>
                      <Title order={3}>
                        {text(object(selected.sensor.properties).display_name) ||
                          text(selected.sensor.id)}
                      </Title>
                      <Text size="sm" c="dimmed">
                        {text(selected.sensor.model)} · {selected.stream} ·{" "}
                        {selected.presets.length === 1
                          ? selected.presets[0]?.label
                          : "Choose the recorded sensor output"}
                      </Text>
                    </div>
                    <Button variant="subtle" disabled={locked} onClick={() => navigate(0)}>
                      Edit sensors
                    </Button>
                  </Group>
                  {!selected.at && (
                    <Alert color="orange">
                      Inspect the data files to determine the initial mapping boundary.{" "}
                      <Button variant="subtle" onClick={() => navigate(1)}>
                        Go to data
                      </Button>
                    </Alert>
                  )}
                  {selected.presets.length > 1 && !existingRows.length && (
                    <Select
                      label="Recorded sensor output"
                      placeholder="Choose what this sensor records"
                      data={selected.presets.map((p) => ({ value: p.id, label: p.label }))}
                      value={draft.outputs[selected.key] || null}
                      disabled={locked}
                      onChange={(v) => {
                        const next = { ...draft.rows };
                        delete next[selected.key];
                        void persist({
                          ...draft,
                          outputs: { ...draft.outputs, [selected.key]: v || "" },
                          rows: next,
                          confirmed: draft.confirmed.filter((k) => k !== selected.key),
                        }).catch(() => {});
                      }}
                    />
                  )}
                  {!review?.complete && !review?.error && (
                    <Group>
                      <Loader size="xs" />
                      <Text size="sm">
                        Reviewing source headers
                        {review ? ` · ${review.done} / ${review.total}` : ""}…
                      </Text>
                    </Group>
                  )}
                  {review?.error && (
                    <Alert color="red" role="alert" style={{ whiteSpace: "pre-wrap" }}>
                      {review.error}
                    </Alert>
                  )}
                  {mappingsReady && (
                    <SetupAssignments
                      context={context}
                      rows={rows}
                      at={selected.at}
                      stream={selected.stream}
                      position={selected.position}
                      evidence={review?.columns || {}}
                      safeUnits={!!review?.complete && !review.error}
                      disabled={stale || scanning}
                      onChange={(next) =>
                        void persist({
                          ...draft,
                          rows: { ...draft.rows, [selected.key]: next },
                          confirmed: draft.confirmed.filter((k) => k !== selected.key),
                        }).catch(() => {})
                      }
                    />
                  )}
                  <Text size="xs" c="dimmed">
                    Applies from {selected.at.replace("T", " ") || "data start"} ·{" "}
                    {context.timezone}. Later changes remain in station history.
                  </Text>
                  <div className="setup-footer">
                    <Button
                      variant="subtle"
                      disabled={
                        locked ||
                        Object.values(effectiveState(draft.values, selected.at).variables).some(
                          (v) => v.position === selected.position && v.stream === selected.stream,
                        )
                      }
                      onClick={() => {
                        const excluded = [...new Set([...draft.excluded, selected.key])];
                        const next = pending.find((t) => !excluded.includes(t.key));
                        void persist({
                          ...draft,
                          excluded,
                          active: next?.key || selected.key,
                          step: next ? 2 : 3,
                        }).catch(() => {});
                      }}
                    >
                      {manyStreams ? `Not recorded in ${selected.stream}` : "Skip this sensor"}
                    </Button>
                    <Button
                      disabled={
                        locked ||
                        !mappingsReady ||
                        !!sensorMappingIssue(rows, context, review?.columns || {})
                      }
                      onClick={() => void confirm()}
                    >
                      Confirm and{" "}
                      {pending.some((t) => t.key !== selected.key) ? "next sensor" : "review"}
                    </Button>
                  </div>
                </>
              )}
            </>
          )}
          {draft.step === 3 && (
            <>
              <div>
                <Title order={2}>Review your setup</Title>
                <Text size="sm" c="dimmed" mt={6}>
                  Every selected measurement needs a sensor, source column and recorded units.
                </Text>
              </div>
              {tasks
                .filter((task) => !draft.excluded.includes(task.key))
                .map((task) => {
                  const variables = Object.values(
                    effectiveState(draft.values, task.at).variables,
                  ).filter((v) => v.position === task.position && v.stream === task.stream);
                  return (
                    <div className="setup-review-item" key={task.key}>
                      <div>
                        <Text fw={500}>
                          {text(object(task.sensor.properties).display_name) ||
                            text(task.sensor.id)}
                          {manyStreams && ` · ${task.stream}`}
                        </Text>
                        <Text size="sm" c="dimmed">
                          {variables
                            .map((v) => `${v.column} (${v.units || "unitless"})`)
                            .join(" · ")}
                        </Text>
                      </div>
                      <Button
                        variant="subtle"
                        disabled={locked}
                        onClick={() =>
                          void persist({ ...draft, step: 2, active: task.key }).catch(() => {})
                        }
                      >
                        Review mapping
                      </Button>
                    </div>
                  );
                })}
              {draft.excluded.length > 0 && (
                <Text size="sm" c="dimmed">
                  {draft.excluded.length} sensor/source association(s) explicitly left unused.
                </Text>
              )}
              <details open={!located}>
                <summary>Site location and station context</summary>
                <Text size="sm" c="dimmed" mt="sm">
                  Confirm the site location before processing. Crop/canopy and maintenance can be
                  entered later in Station settings.
                </Text>
                <div className="setup-form-grid">
                  {["latitude_deg", "longitude_deg", "altitude_m", "timezone"].map((key) => (
                    <Field
                      key={key}
                      raw={context.schema.$defs?.Site?.properties?.[key] || { type: "number" }}
                      value={object(draft.values.site)[key]}
                      name={key}
                      path={`setup.site.${key}`}
                      required={key !== "timezone"}
                      context={context}
                      onChange={(value) =>
                        void persist({
                          ...draft,
                          values: {
                            ...draft.values,
                            site: { ...object(draft.values.site), [key]: value },
                          },
                        }).catch(() => {})
                      }
                    />
                  ))}
                </div>
              </details>
              {unusedCount > 0 && (
                <details>
                  <summary>{unusedCount} source columns not used</summary>
                  <Stack mt="sm">
                    {unusedItems.map(
                      ([stream, columns]) =>
                        columns.length > 0 && (
                          <Text key={stream} size="sm" style={{ overflowWrap: "anywhere" }}>
                            {stream}: {columns.join(", ")}
                          </Text>
                        ),
                    )}
                  </Stack>
                </details>
              )}
              {reviewIssues.length > 0 && (
                <Alert color="red" title="Complete these fields">
                  <Stack>
                    {reviewIssues.map((issue) => (
                      <div key={`${issue.path}:${issue.message}`}>
                        <Text size="sm">
                          {issue.path ? `${issue.path}: ` : ""}
                          {issue.message}
                        </Text>
                        <Button
                          variant="subtle"
                          onClick={() =>
                            navigate(
                              issue.path.startsWith("site")
                                ? 3
                                : issue.path.includes("stream")
                                  ? 1
                                  : issue.path.includes("variable")
                                    ? 2
                                    : 0,
                            )
                          }
                        >
                          Edit the affected setup
                        </Button>
                      </div>
                    ))}
                  </Stack>
                </Alert>
              )}
              <div className="setup-footer">
                <Button variant="default" disabled={locked} onClick={() => navigate(2)}>
                  Back to mapping
                </Button>
                <Button
                  disabled={locked || !allMapped || !located}
                  loading={saving > 0}
                  onClick={() => void finish()}
                >
                  Finish setup
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
      <AddData
        root={info.root}
        streams={scanInfo.streams}
        opened={adding}
        onClose={() => setAdding(false)}
        onAdded={async () => refreshAfterImport()}
      />
    </Stack>
  );
}
