// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Drawer,
  Group,
  Loader,
  NumberInput,
  Progress,
  SegmentedControl,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { label } from "../configuration/SchemaForm";
import {
  type ConfigurationOutput,
  call,
  errorMessage,
  type RunCheck,
  type RunRecord,
} from "../engine";
import { count, span, stamp, when } from "../format";
import { t } from "../i18n";
import { Hinted } from "../ui";
import { Charts } from "./charts/Charts";
import { Footprint } from "./Footprint";
import { Results } from "./Results";

/** Time spent so far and, once enough is done to say, about how long is left. */
function pace(run: RunRecord): string {
  const elapsed = (Date.now() - Date.parse(run.created)) / 1000;
  if (!Number.isFinite(elapsed) || elapsed < 1) return "";
  const done = run.progress ?? 0;
  const text = `${span(elapsed)} so far`;
  if (!run.total || done < run.total * 0.02 || elapsed < 20) return text;
  return `${text}, about ${span((elapsed * (run.total - done)) / done)} left`;
}

export function Runs({
  root,
  variants,
  onConfigure,
}: {
  root: string;
  variants: string[];
  onConfigure?: (variant: string) => void;
}) {
  const [variant, setVariant] = useState(variants[0] ?? "default");
  const [block, setBlock] = useState<string | number>(48);
  const [failFast, setFailFast] = useState(false);
  const [rebuild, setRebuild] = useState(false);
  const [report, setReport] = useState<{ key: string; value: RunCheck } | null>(null);
  const [records, setRecords] = useState<RunRecord[]>([]);
  const [outputs, setOutputs] = useState<ConfigurationOutput[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [resultTable, setResultTable] = useState("fluxes");
  const [resultView, setResultView] = useState<"charts" | "tables" | "footprint">("charts");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [recheck, setRecheck] = useState(0);
  const latestCheck = useRef(0);
  const options = {
    path: root,
    variant,
    block: Number(block),
    fail_fast: failFast,
    mode: rebuild ? ("rebuild" as const) : ("update" as const),
  };
  const key = JSON.stringify(options);
  const validCounts =
    block !== "" && Number.isInteger(Number(block)) && Number(block) >= 1 && Number(block) <= 10000;
  const current = report?.key === key ? report.value : null;
  const refresh = useCallback(async () => {
    try {
      const [history, overview] = await Promise.all([
        call("runs.list", { path: root }),
        call("processing.overview", { path: root }),
      ]);
      setRecords(history.runs);
      setOutputs(overview.configurations);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [root]);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 2000);
    return () => clearInterval(timer);
  }, [refresh]);
  const update = async () => {
    if (!current?.ok || current.update?.action === "unchanged") return;
    setBusy(true);
    setError(null);
    try {
      await call("runs.start", { ...options, token: current.token });
      setReport(null);
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
      setRecheck((n) => n + 1);
    } finally {
      setBusy(false);
    }
  };
  const command = async (record: RunRecord, action: "resume" | "cancel") => {
    setBusy(true);
    setError(null);
    try {
      await call(action === "resume" ? "runs.resume" : "runs.cancel", {
        path: root,
        run_id: record.id,
      });
      setReport(null);
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const active = records.find((r) => r.status === "running" || r.status === "prepared");
  const output = outputs.find((o) => o.variant === variant);
  const history = records.filter((r) => r.variant === variant);
  const viewed = records.find((r) => r.id === selected);
  const published = records.find((r) => r.id === output?.run_id);
  const last = history[0];
  // What the report was made from: checked again when an option, the saved
  // settings or the published output changes.
  const stateKey =
    loading || active || output?.problem || !validCounts || !variants.length
      ? null
      : JSON.stringify([key, output?.run_id, output?.settings_changed, recheck]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: stateKey covers options.
  useEffect(() => {
    if (stateKey === null) return;
    const request = ++latestCheck.current;
    setChecking(true);
    setError(null);
    setReport(null);
    call("runs.check", options)
      .then((value) => {
        if (request === latestCheck.current) setReport({ key, value });
      })
      .catch((e) => {
        if (request === latestCheck.current) setError(errorMessage(e));
      })
      .finally(() => {
        if (request === latestCheck.current) setChecking(false);
      });
  }, [stateKey]);
  const startable = !!current?.ok && current.update?.action !== "unchanged" && !active;
  const statusColor = (status: string) =>
    status === "complete"
      ? "teal"
      : status === "failed"
        ? "red"
        : status === "running" || status === "prepared"
          ? "blue"
          : "orange";
  return (
    <Stack gap="lg">
      <Group justify="space-between" align="start">
        <div>
          <Title order={2} size="h3">
            Processing output
          </Title>
          <Text c="dimmed" size="sm" mt={5}>
            One cumulative output per saved configuration. New data and changed settings are
            detected here.
          </Text>
        </div>
        {onConfigure && (
          <Button variant="default" onClick={() => onConfigure(variant)}>
            Edit configuration
          </Button>
        )}
      </Group>
      {error && (
        <Alert color="red" role="alert">
          {error}
        </Alert>
      )}
      {variants.length > 1 && (
        <div className="output-configurations">
          {variants.map((name) => {
            const item = outputs.find((o) => o.variant === name);
            return (
              <UnstyledButton
                key={name}
                className="output-configuration"
                data-active={variant === name || undefined}
                onClick={() => {
                  setVariant(name);
                  setRebuild(false);
                }}
                aria-pressed={variant === name}
                aria-label={`Configuration ${name}`}
              >
                <Group justify="space-between" gap="xs">
                  <Text fw={600}>{name}</Text>
                  <Badge
                    size="sm"
                    color={
                      item?.problem
                        ? "red"
                        : item?.settings_changed
                          ? "orange"
                          : item?.run_id
                            ? "teal"
                            : "gray"
                    }
                  >
                    {item?.problem
                      ? "Configuration error"
                      : item?.settings_changed
                        ? "Settings changed"
                        : item?.run_id
                          ? "Output available"
                          : loading
                            ? "Loading…"
                            : "Not processed"}
                  </Badge>
                </Group>
                <Text size="xs" c="dimmed" mt="xs">
                  {item?.updated
                    ? `Published ${when(item.updated)}`
                    : "Use the saved period limits and all available data."}
                </Text>
              </UnstyledButton>
            );
          })}
        </div>
      )}
      {loading && <Loader size="sm" />}
      <div className="processing-output-layout">
        <Card withBorder padding="lg">
          <Stack gap="md">
            <Group justify="space-between">
              <Title order={3} size="h4">
                {variants.length > 1 ? `Update ${variant}` : "Update"}
              </Title>
            </Group>
            {(output?.first_period || output?.last_period) && (
              <div className="processing-window">
                <Text size="xs" fw={600}>
                  Configured period starts · {output.averaging}
                </Text>
                <Text size="sm" mt={4}>
                  {output.first_period ? stamp(output.first_period) : "First available period"} →{" "}
                  {output.last_period ? stamp(output.last_period) : "Latest available period"}
                </Text>
                <Text size="xs" c="dimmed" mt={4}>
                  {output.timezone} · inclusive limits in the recorded site clock
                </Text>
              </div>
            )}
            {output?.problem && (
              <Alert color="red" title="Configuration needs attention">
                {output.problem}
              </Alert>
            )}
            {output?.settings_changed && (
              <Alert color="orange">
                Saved settings changed. The next update will rebuild the output.
              </Alert>
            )}
            {checking && (
              <Group gap="xs" role="status">
                <Loader size="xs" />
                <Text size="sm" c="dimmed">
                  Checking the data and settings. This can take a minute on a long record.
                </Text>
              </Group>
            )}
            <Group>
              {startable && (
                <Button
                  loading={busy}
                  disabled={busy || !validCounts}
                  onClick={() => void update()}
                >
                  {current?.update?.action === "rebuild" ? "Rebuild output" : "Update output"}
                </Button>
              )}
              {stateKey !== null && !checking && (
                <Button
                  variant="subtle"
                  size="compact-sm"
                  disabled={busy}
                  onClick={() => setRecheck((n) => n + 1)}
                >
                  Check again
                </Button>
              )}
            </Group>
            {current && (
              <Stack gap="sm">
                <Alert
                  color={
                    !current.ok ? "red" : current.update?.action === "unchanged" ? "gray" : "teal"
                  }
                  title={
                    !current.ok
                      ? t("run.invalid")
                      : current.update?.action === "unchanged"
                        ? "Output is up to date"
                        : current.update?.action === "rebuild"
                          ? "Full rebuild required"
                          : "Ready to update"
                  }
                >
                  <Text size="sm">{current.ok ? current.update?.reason : t("run.fixFirst")}</Text>
                  <Text size="xs" mt="xs">
                    {t("run.available", {
                      periods: Object.values(current.periods).reduce((a, b) => a + b, 0),
                      files: Object.values(current.files).reduce((a, b) => a + b, 0),
                    })}
                  </Text>
                </Alert>
                {current.ok &&
                  current.update &&
                  (current.update.added ?? 0) +
                    (current.update.changed ?? 0) +
                    (current.update.removed ?? 0) >
                    0 && (
                    <Group gap="lg">
                      <Text size="sm">New files: {current.update.added}</Text>
                      <Text size="sm">Changed: {current.update.changed}</Text>
                      <Text size="sm">Removed: {current.update.removed}</Text>
                    </Group>
                  )}
                {current.update?.selection_changed &&
                  !current.update.added &&
                  !current.update.changed &&
                  !current.update.removed && (
                    <Alert color="blue">
                      Source selection or file order changed. Overlapping records will be checked
                      again.
                    </Alert>
                  )}
                {current.findings.map((f) => (
                  <Alert
                    color={f.severity === "error" ? "red" : "orange"}
                    key={`${f.rule}.${f.at}.${f.message}`}
                    title={label(f.rule)}
                  >
                    <Text size="sm">
                      {f.at && `${f.at} · `}
                      {f.message}
                    </Text>
                  </Alert>
                ))}
                {current.fits.length > 0 && (
                  <Text size="xs" c="dimmed">
                    Shared fits: {current.fits.join(", ")}. Input changes can require recalculating
                    older periods.
                  </Text>
                )}
                <details className="schema-section">
                  <summary>{t("run.stages")}</summary>
                  <Stack p="md">
                    {current.plan.map((p) => (
                      <Text size="xs" key={`${p.system}.${p.deployment}.${p.start}`}>
                        {String(p.system)} · {String(p.deployment)}:{" "}
                        {Array.isArray(p.stages) ? p.stages.join(" → ") : ""}
                      </Text>
                    ))}
                  </Stack>
                </details>
              </Stack>
            )}
            <details className="schema-section">
              <summary>Execution options</summary>
              <Stack p="md">
                <Text size="sm" c="dimmed">
                  Processing automatically uses all available physical CPU cores.
                </Text>
                <Hinted
                  label={t("run.block")}
                  hint="How many averaging periods are grouped into one processing task. Smaller groups can reuse more of an earlier output; the default suits most sites."
                >
                  <NumberInput
                    label={t("run.block")}
                    min={1}
                    max={10000}
                    allowDecimal={false}
                    value={block}
                    onChange={setBlock}
                  />
                </Hinted>
                <Hinted
                  label={t("run.failFast")}
                  hint="Stop at the first period that fails. The previous published output stays available."
                >
                  <Checkbox
                    label={t("run.failFast")}
                    checked={failFast}
                    onChange={(e) => setFailFast(e.currentTarget.checked)}
                  />
                </Hinted>
                <Hinted
                  label="Rebuild all configured periods"
                  hint="Recalculate every period instead of only what is new or changed. The last published output stays available until the new one finishes without period errors."
                >
                  <Checkbox
                    label="Rebuild all configured periods"
                    checked={rebuild}
                    onChange={(e) => setRebuild(e.currentTarget.checked)}
                  />
                </Hinted>
              </Stack>
            </details>
          </Stack>
        </Card>
        <Card withBorder padding="lg">
          <Stack gap="md">
            <Group justify="space-between">
              <Title order={3} size="h4">
                Published output
              </Title>
              <Badge color={published ? "teal" : "gray"}>
                {published ? "Available" : "Not published"}
              </Badge>
            </Group>
            {published ? (
              <>
                <Text size="sm">{published.message}</Text>
                <Text size="xs" c="dimmed">
                  Updated {when(output?.updated ?? "")}
                </Text>
                <Group gap="xl">
                  {["ok", "skipped", "errors"].map((key) => (
                    <div key={key}>
                      <Text fw={650} size="xl">
                        {count(Number(output?.summary?.[key] ?? 0))}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {key === "ok"
                          ? "Periods processed"
                          : key === "errors"
                            ? "Period errors"
                            : "Skipped periods"}
                      </Text>
                    </div>
                  ))}
                </Group>
                <Button
                  variant="light"
                  onClick={() => {
                    setResultTable("fluxes");
                    setResultView("charts");
                    setSelected(published.id);
                  }}
                >
                  View output
                </Button>
                <Button
                  variant="default"
                  onClick={() => {
                    setResultView("footprint");
                    setSelected(published.id);
                  }}
                >
                  View footprint
                </Button>
                {Number(output?.summary?.skipped ?? 0) > 0 && (
                  <Button
                    variant="default"
                    onClick={() => {
                      setResultTable("periods");
                      setResultView("tables");
                      setSelected(published.id);
                    }}
                  >
                    Review skipped periods
                  </Button>
                )}
              </>
            ) : (
              <Text size="sm" c="dimmed">
                Nothing is published yet. Updating processes all configured periods.
              </Text>
            )}
            <Text size="xs" c="dimmed" ff="monospace" style={{ overflowWrap: "anywhere" }}>
              {output?.output}
            </Text>
            <Text size="xs" c="dimmed">
              The last published output stays available while an update is running.
            </Text>
          </Stack>
        </Card>
      </div>
      {active && (
        <Card withBorder padding="lg">
          <Stack gap="sm">
            <Group justify="space-between">
              <Group>
                <Loader size="sm" />
                <Title order={3} size="h4">
                  Updating {active.variant}
                </Title>
              </Group>
              <Button
                size="xs"
                variant="default"
                disabled={busy}
                onClick={() => void command(active, "cancel")}
              >
                Stop update
              </Button>
            </Group>
            <Text size="sm">{active.message}</Text>
            <Progress
              value={
                active.total ? Math.min(100, (100 * (active.progress ?? 0)) / active.total) : 0
              }
              animated
            />
            <Text size="xs" c="dimmed">
              {count(active.progress ?? 0)} / {active.total ? count(active.total) : "—"} periods
              checked · {Number(active.summary?.reused ?? 0)} reused
              {pace(active) && ` · ${pace(active)}`}
            </Text>
          </Stack>
        </Card>
      )}
      {!active && last && last.id !== output?.run_id && (
        <Alert
          color={last.status === "complete" && !last.summary?.errors ? "gray" : "orange"}
          title="Latest execution"
        >
          <Text size="sm">{last.message || last.status}</Text>
          {last.error && <Text size="sm">{last.error}</Text>}
          <Text size="xs" mt="xs">
            This execution has not replaced the published output.
          </Text>
          {last.status !== "complete" && (
            <Button
              size="compact-xs"
              variant="default"
              mt="sm"
              disabled={busy}
              onClick={() => void command(last, "resume")}
            >
              Continue interrupted update
            </Button>
          )}
        </Alert>
      )}
      <details className="schema-section">
        <summary>Update history · {history.length}</summary>
        <Stack p="md" gap="sm">
          {!history.length && (
            <Text size="sm" c="dimmed">
              No executions for this configuration.
            </Text>
          )}
          {history.map((record) => (
            <div className="update-history-row" key={record.id}>
              <div>
                <Group gap="xs">
                  <Text size="sm" fw={600}>
                    {when(record.created)}
                  </Text>
                  <Badge size="sm" color={statusColor(record.status)}>
                    {record.status}
                  </Badge>
                  {record.id === output?.run_id && (
                    <Badge size="sm" variant="outline">
                      Published
                    </Badge>
                  )}
                </Group>
                <Text size="xs" c="dimmed" mt={4}>
                  {record.message || "Preparing output"} · {Number(record.summary?.reused ?? 0)}{" "}
                  periods reused
                </Text>
                {record.error && (
                  <Text size="xs" c="red">
                    {record.error}
                  </Text>
                )}
              </div>
              <Button
                size="compact-xs"
                variant="subtle"
                onClick={() => {
                  setResultTable("periods");
                  setResultView("tables");
                  setSelected(record.id);
                }}
              >
                Inspect execution
              </Button>
            </div>
          ))}
        </Stack>
      </details>
      <Drawer
        opened={!!viewed}
        onClose={() => setSelected(null)}
        title={
          viewed?.id === output?.run_id
            ? `Published output · ${variant}`
            : `Execution · ${viewed?.variant ?? ""}`
        }
        size="90%"
        position="right"
      >
        {viewed && (
          <Stack gap="lg">
            <Group>
              <Badge color={statusColor(viewed.status)}>{viewed.status}</Badge>
              <Text size="sm">{when(viewed.created)}</Text>
            </Group>
            <SegmentedControl
              w="fit-content"
              value={resultView}
              onChange={(v) =>
                setResultView(
                  v === "footprint" ? "footprint" : v === "tables" ? "tables" : "charts",
                )
              }
              data={[
                { value: "charts", label: t("chart.charts") },
                { value: "tables", label: "Tables" },
                { value: "footprint", label: "Footprint" },
              ]}
            />
            {resultView === "charts" ? (
              <Charts key={`${viewed.id}:${viewed.status}`} root={root} run={viewed} />
            ) : resultView === "footprint" ? (
              <Footprint key={viewed.id} root={root} run={viewed} />
            ) : (
              <Results
                key={`${viewed.id}:${viewed.status}`}
                root={root}
                run={viewed}
                initialTable={resultTable}
              />
            )}
            <details className="schema-section">
              <summary>Execution log and provenance</summary>
              <Stack p="md">
                {(viewed.events ?? []).map((event) => (
                  <Text size="xs" key={JSON.stringify(event)}>
                    {String(event.kind)} · {event.system ? String(event.system) : ""}{" "}
                    {event.period ? String(event.period) : ""}{" "}
                    {event.status ? String(event.status) : ""}{" "}
                    {event.reason ? String(event.reason) : ""}
                  </Text>
                ))}
                <Text size="xs" ff="monospace">
                  Snapshot: {viewed.id}
                </Text>
              </Stack>
            </details>
          </Stack>
        )}
      </Drawer>
    </Stack>
  );
}
