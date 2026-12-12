// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Group,
  Modal,
  Progress,
  SegmentedControl,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useEffect, useState } from "react";
import { RecordedDateTimePicker } from "../dates/RecordedDateTimePicker";
import { inClock } from "../dates/recordedClock";
import { call, errorMessage } from "../engine";
import { t } from "../i18n";
import {
  type ColumnEvidence,
  collectHeaders,
  headerUnit,
  headerUnitsConflict,
  mappingDate,
  replaceMapping,
} from "./columnMapping";
import { measurementName, roleLabel, withMeasurementName } from "./measurementNames";
import { Field, type FormContext, object, type Value } from "./SchemaForm";
import { SensorMappingDialog } from "./SensorMappingDialog";
import { effectiveState, type RecordValue, records, text, uniqueId } from "./stationState";

interface Review {
  columns: Record<string, ColumnEvidence>;
  done: number;
  total: number;
  complete: boolean;
  errors: string[];
}
const emptyReview = (): Review => ({ columns: {}, done: 0, total: 0, complete: false, errors: [] });

export function ColumnMapping({
  root,
  version,
  initialStream,
  context,
  disabled,
  onChange,
}: {
  root: string;
  version: string;
  initialStream?: string;
  context: FormContext;
  disabled: boolean;
  onChange: (value: RecordValue) => void;
}) {
  const streams = records(context.values.streams);
  const [stream, setStream] = useState(initialStream || text(streams[0]?.id));
  const [chosenAt, setAt] = useState("");
  const [customDate, setCustomDate] = useState(false);
  const timezone = text(object(context.values.site).timezone) || context.timezone;
  const at = chosenAt || mappingDate(context.values, stream, timezone, context.dateHints);
  const hints = (context.dateHints ?? []).flatMap((hint) => {
    const value = timezone ? inClock(hint.value, hint.timezone, timezone) : null;
    return value ? [{ ...hint, value, timezone: timezone ?? "" }] : [];
  });
  const [review, setReview] = useState<Review>(emptyReview);
  const [generation, setGeneration] = useState(0);
  const [stopped, setStopped] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState<{ column: string; id?: string } | null>(null);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [link, setLink] = useState<string | null>(null);
  const [sensorSetup, setSensorSetup] = useState(false);
  const streamClock = text(object(streams.find((s) => s.id === stream)?.timestamp).timezone);
  // biome-ignore lint/correctness/useExhaustiveDependencies: The explicit review action must reread cached fingerprints even when the stream and station version are unchanged.
  useEffect(() => {
    let active = true;
    if (stopped) return;
    setReview(emptyReview());
    if (!stream) return;
    void (async () => {
      let state = emptyReview();
      let reviewId: string | undefined;
      try {
        do {
          const batch = await call("columns.review", {
            path: root,
            stream_id: stream,
            version,
            offset: state.done,
            limit: 20,
            review_id: reviewId,
          });
          reviewId = batch.review_id;
          if (!active) return;
          state = {
            columns: collectHeaders(batch.headers, state.columns),
            done: batch.next_offset,
            total: batch.total,
            complete: batch.next_offset === batch.total,
            errors: [
              ...state.errors,
              ...batch.missing.map((p) => t("mapping.missingFile", { path: p })),
              ...batch.headers.filter((h) => h.error).map((h) => `${h.path}: ${h.error}`),
            ].filter((v, i, all) => all.indexOf(v) === i),
          };
          setReview(state);
        } while (!state.complete);
      } catch (error) {
        if (active) setReview({ ...state, errors: [...state.errors, errorMessage(error)] });
      }
    })();
    return () => {
      active = false;
    };
  }, [root, stream, version, generation, stopped]);
  const state = effectiveState(context.values, at || undefined);
  const variables = Object.entries(state.variables).filter(([, v]) => v.stream === stream);
  const names = [
    ...new Set([
      ...(context.columns[stream] ?? []),
      ...Object.keys(review.columns),
      ...variables.map(([, v]) => text(v.column)),
    ]),
  ].filter(Boolean);
  const rows = names.flatMap<{
    column: string;
    id: string | undefined;
    variable: RecordValue | undefined;
  }>((column) => {
    const matches = variables.filter(([, v]) => v.column === column);
    return matches.length
      ? matches.map(([id, variable]) => ({ column, id, variable }))
      : [{ column, id: undefined, variable: undefined }];
  });
  const visible = rows.filter(
    (row) =>
      (!search ||
        `${row.column} ${row.id ?? ""} ${measurementName(row.id ?? "", row.variable, context.values.variable_names)} ${roleLabel(text(row.variable?.role))} ${text(row.variable?.role)}`
          .toLowerCase()
          .includes(search.toLowerCase())) &&
      (filter !== "unmapped" || !row.id),
  );
  const safeUnits = review.complete && review.errors.length === 0;
  const visibleIds = visible.flatMap((row) => (row.id ? [row.id] : []));
  const installations = Object.entries(state.positions).map(([value, p]) => ({
    value,
    label: `${text(p.unit)} · ${value} · ${text(state.equipment[text(p.unit)]?.model)}`,
  }));
  return (
    <Stack gap="lg">
      <div>
        <Title order={2} size="h3">
          {t("mapping.title")}
        </Title>
        <Text size="sm" c="dimmed" mt={6}>
          {t("mapping.help")}
        </Text>
        <Text size="xs" c="dimmed" mt={4}>
          {t("mapping.dateHelp")}
        </Text>
      </div>
      {streamClock && timezone && streamClock !== timezone && (
        <Alert color="blue">
          {t("low.clockMismatch", { source: streamClock, station: timezone })}
        </Alert>
      )}
      <div className="column-mapping-toolbar">
        <Select
          label={t("mapping.stream")}
          data={streams.map((s) => text(s.id))}
          value={stream || null}
          searchable
          allowDeselect={false}
          disabled={disabled}
          onChange={(v) => {
            if (v) {
              setStream(v);
              setAt("");
              setCustomDate(false);
              setCheckedIds([]);
              setLink(null);
              setStopped(false);
            }
          }}
        />
        <Stack gap="xs">
          <Text size="sm">
            {t("mapping.appliesFrom", { date: at.replace("T", " ") || "—", zone: timezone ?? "" })}
          </Text>
          <Checkbox
            label={t("mapping.changeDate")}
            checked={customDate || !at}
            disabled={disabled || !at}
            onChange={(event) => {
              setCustomDate(event.currentTarget.checked);
              setAt("");
              setCheckedIds([]);
              setLink(null);
            }}
          />
          {(customDate || !at) && (
            <RecordedDateTimePicker
              label={t("station.effective")}
              value={at}
              onChange={(value) => {
                setAt(value);
                setCheckedIds([]);
                setLink(null);
              }}
              hints={hints}
              timezone={timezone}
              required
              disabled={disabled}
              testId="mapping-date"
            />
          )}
        </Stack>
      </div>
      {!streams.length && <Alert>{t("mapping.noStreams")}</Alert>}
      {stream && (
        <>
          <div className="sensor-mapping-start">
            <div>
              <Text fw={600}>Start with a sensor</Text>
              <Text size="sm" c="dimmed">
                Define the sensor once, then link its columns together with editable unit defaults.
              </Text>
            </div>
            <Button
              disabled={disabled || !at || !review.complete || !names.length}
              onClick={() => setSensorSetup(true)}
            >
              Set up sensor and columns
            </Button>
          </div>
          <div className="column-review-status">
            <Group justify="space-between" align="center">
              <Stack gap={4}>
                <Text size="sm" fw={500}>
                  {t(
                    review.complete
                      ? "mapping.reviewed"
                      : stopped
                        ? "mapping.paused"
                        : "mapping.reviewing",
                    { done: review.done, total: review.total },
                  )}
                </Text>
                <Text size="xs" c="dimmed">
                  {t("mapping.headerHelp")}
                </Text>
              </Stack>
              <Button
                variant="default"
                size="xs"
                disabled={disabled}
                onClick={() => {
                  if (!review.complete && !stopped && !review.errors.length) setStopped(true);
                  else {
                    setStopped(false);
                    setGeneration((n) => n + 1);
                  }
                }}
              >
                {t(
                  !review.complete && !stopped && !review.errors.length
                    ? "mapping.pause"
                    : "mapping.reviewAgain",
                )}
              </Button>
            </Group>
            {!review.complete && !stopped && !review.errors.length && (
              <Progress
                value={review.total ? (review.done / review.total) * 100 : 0}
                size="xs"
                mt="sm"
                aria-label={t("mapping.reviewProgress")}
              />
            )}
          </div>
          {review.errors.length > 0 && (
            <Alert color="orange" title={t("mapping.reviewErrors")}>
              <details>
                <summary>{t("mapping.errorCount", { n: review.errors.length })}</summary>
                {review.errors.slice(0, 50).map((e) => (
                  <Text size="xs" key={e} style={{ overflowWrap: "anywhere" }}>
                    {e}
                  </Text>
                ))}
              </details>
            </Alert>
          )}
          <Group justify="space-between">
            <TextInput
              aria-label={t("mapping.search")}
              placeholder={t("mapping.search")}
              value={search}
              onChange={(e) => setSearch(e.currentTarget.value)}
              miw={300}
            />
            <Group>
              <Badge variant="light" color="gray">
                {t("mapping.count", { mapped: variables.length, total: names.length })}
              </Badge>
              <SegmentedControl
                value={filter}
                onChange={setFilter}
                data={[
                  { value: "all", label: t("mapping.all") },
                  { value: "unmapped", label: t("mapping.unmapped") },
                ]}
              />
            </Group>
          </Group>
          {!!checkedIds.length && (
            <div className="column-review-status">
              <Group align="end" justify="space-between">
                <Text size="sm" fw={500}>
                  {t("mapping.selected", { n: checkedIds.length })}
                </Text>
                <Select
                  label={t("mapping.linkSelected")}
                  placeholder={t("mapping.chooseInstallation")}
                  value={link}
                  onChange={setLink}
                  searchable
                  allowDeselect={false}
                  disabled={disabled}
                  data={[
                    { value: "__unlinked__", label: t("mapping.linkLater") },
                    ...installations,
                  ]}
                  miw={280}
                />
                <Group>
                  <Button variant="default" size="sm" onClick={() => setCheckedIds([])}>
                    {t("mapping.clearSelection")}
                  </Button>
                  <Button
                    size="sm"
                    disabled={disabled || !link || !at}
                    onClick={() => {
                      let next = context.values;
                      for (const id of checkedIds) {
                        const variable = state.variables[id];
                        if (variable)
                          next = replaceMapping(next, at, id, {
                            ...variable,
                            position: link === "__unlinked__" ? null : link,
                          });
                      }
                      if (next !== context.values) onChange(next);
                      setCheckedIds([]);
                      setLink(null);
                    }}
                  >
                    {t("mapping.applyLinks")}
                  </Button>
                </Group>
              </Group>
            </div>
          )}
          <div className="column-mapping-table">
            <Table highlightOnHover verticalSpacing="sm" miw={780}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>
                    <Checkbox
                      aria-label={t("mapping.selectVisible")}
                      checked={
                        !!visibleIds.length && visibleIds.every((id) => checkedIds.includes(id))
                      }
                      indeterminate={
                        visibleIds.some((id) => checkedIds.includes(id)) &&
                        !visibleIds.every((id) => checkedIds.includes(id))
                      }
                      disabled={disabled || !visibleIds.length}
                      onChange={(e) =>
                        setCheckedIds(
                          e.currentTarget.checked
                            ? [...new Set([...checkedIds, ...visibleIds])]
                            : checkedIds.filter((id) => !visibleIds.includes(id)),
                        )
                      }
                    />
                  </Table.Th>
                  {[
                    "mapping.column",
                    "mapping.headerUnit",
                    "mapping.role",
                    "mapping.processingUnit",
                    "mapping.sensor",
                    "mapping.action",
                  ].map((key) => (
                    <Table.Th key={key}>{t(key as Parameters<typeof t>[0])}</Table.Th>
                  ))}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {visible.map(({ column, id, variable }) => {
                  const evidence = review.columns[column];
                  const position = state.positions[text(variable?.position)];
                  const isTime = column === "TIMESTAMP";
                  return (
                    <Table.Tr key={`${column}:${id ?? ""}`} data-testid={`column-${column}`}>
                      <Table.Td>
                        {id && (
                          <Checkbox
                            aria-label={t("mapping.selectMeasurement", { id })}
                            checked={checkedIds.includes(id)}
                            disabled={disabled}
                            onChange={(e) =>
                              setCheckedIds(
                                e.currentTarget.checked
                                  ? [...checkedIds, id]
                                  : checkedIds.filter((value) => value !== id),
                              )
                            }
                          />
                        )}
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm" ff="monospace" fw={500}>
                          {column}
                        </Text>
                        {id && (
                          <Text size="sm">
                            {measurementName(id, variable, context.values.variable_names)}
                          </Text>
                        )}
                        <Text size="xs" c="dimmed">
                          {id || t(isTime ? "mapping.timeCoordinate" : "mapping.notMapped")}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <Stack gap={3}>
                          {evidence?.units.map((unit) => (
                            <Text size="sm" key={unit.value} title={unit.sources.join("\n")}>
                              {unit.value}{" "}
                              <Text component="span" size="xs" c="dimmed">
                                {t("mapping.unitFiles", { n: unit.files })}
                              </Text>
                            </Text>
                          ))}
                          {!evidence?.units.length && (
                            <Text c="dimmed" size="sm">
                              —
                            </Text>
                          )}
                          {headerUnitsConflict(evidence) && (
                            <Badge size="xs" color="orange">
                              {t("mapping.conflict")}
                            </Badge>
                          )}
                          {review.complete && !evidence && (
                            <Badge size="xs" color="red">
                              {t("mapping.absent")}
                            </Badge>
                          )}
                          {evidence && evidence.files < review.total && (
                            <Text size="xs" c="dimmed">
                              {t("mapping.present", { n: evidence.files, total: review.total })}
                            </Text>
                          )}
                        </Stack>
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm">
                          {roleLabel(text(variable?.role)) ||
                            (isTime ? t("mapping.timeCoordinate") : "—")}
                        </Text>
                        {variable?.species && (
                          <Text size="xs" c="dimmed">
                            {text(variable.species)} · {text(variable.quantity)}
                          </Text>
                        )}
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm">{text(variable?.units) || "—"}</Text>
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm">
                          {position
                            ? `${text(position.unit)} · ${text(variable?.position)}`
                            : id
                              ? t("mapping.linkLater")
                              : "—"}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        {isTime && !id ? (
                          <Text size="xs" c="dimmed">
                            {t("mapping.readerTimestamp")}
                          </Text>
                        ) : (
                          <Button
                            size="compact-xs"
                            variant={id ? "default" : "light"}
                            disabled={disabled || !at}
                            aria-label={t("mapping.configureColumn", { column, id: id || "" })}
                            onClick={() => setSelected({ column, id })}
                          >
                            {t(id ? "mapping.edit" : "mapping.configure")}
                          </Button>
                        )}
                      </Table.Td>
                    </Table.Tr>
                  );
                })}
              </Table.Tbody>
            </Table>
            {!visible.length && (
              <Text ta="center" c="dimmed" p="lg">
                {t("mapping.noColumns")}
              </Text>
            )}
          </div>
        </>
      )}
      {selected && (
        <ColumnDialog
          key={`${stream}:${selected.column}:${selected.id ?? ""}:${at}`}
          context={{ ...context, timezone }}
          stream={stream}
          at={at}
          column={selected.column}
          id={selected.id}
          evidence={review.columns[selected.column]}
          safeUnits={safeUnits}
          disabled={disabled}
          onClose={() => setSelected(null)}
          onApply={(v) => {
            if (v !== context.values) onChange(v);
            setSelected(null);
          }}
        />
      )}
      {sensorSetup && (
        <SensorMappingDialog
          key={`${stream}:${at}`}
          context={{ ...context, timezone }}
          at={at}
          stream={stream}
          columns={names}
          evidence={review.columns}
          safeUnits={safeUnits}
          disabled={disabled}
          onClose={() => setSensorSetup(false)}
          onApply={(value) => {
            if (value !== context.values) onChange(value);
            setSensorSetup(false);
          }}
        />
      )}
    </Stack>
  );
}

function ColumnDialog({
  context,
  stream,
  at,
  column,
  id,
  evidence,
  safeUnits,
  disabled,
  onClose,
  onApply,
}: {
  context: FormContext;
  stream: string;
  at: string;
  column: string;
  id?: string;
  evidence?: ColumnEvidence;
  safeUnits: boolean;
  disabled: boolean;
  onClose: () => void;
  onApply: (v: RecordValue) => void;
}) {
  const state = effectiveState(context.values, at);
  const initial = state.variables[id ?? ""];
  const inferred = headerUnit(evidence, safeUnits);
  const [draft, setDraft] = useState<RecordValue>(
    initial ? { ...initial } : { stream, column, units: inferred },
  );
  const [name, setName] = useState(id || uniqueId(column, Object.keys(state.variables)));
  const [displayName, setDisplayName] = useState(
    text(object(context.values.variable_names)[id ?? ""]),
  );
  const [error, setError] = useState("");
  const set = (key: string, value: Value) => setDraft((old) => ({ ...old, [key]: value }));
  const fields = (names: string[]) =>
    names.map((key) => (
      <Field
        key={key}
        raw={context.schema.$defs?.VariableUpdate?.properties?.[key] ?? {}}
        name={key}
        path={`draft.${key}`}
        value={draft[key]}
        required={["role", "species", "quantity"].includes(key)}
        context={{ ...context, values: { ...context.values, draft } }}
        onChange={(v) => set(key, v)}
      />
    ));
  const apply = () => {
    if (
      !name.trim() ||
      !draft.role ||
      (draft.role === "gas" && (!draft.species || !draft.quantity))
    ) {
      setError(t("mapping.required"));
      return;
    }
    if (!id && Object.keys(state.variables).includes(name.trim())) {
      setError(t("station.duplicateMeasurement"));
      return;
    }
    if (context.schema["x-catalogs"]?.role_dimensions?.[text(draft.role)] && !draft.units) {
      setError(t("station.unitsRequired"));
      return;
    }
    if (draft.position && !state.positions[text(draft.position)]) {
      setError(t("station.positionAtDate"));
      return;
    }
    onApply(
      withMeasurementName(
        replaceMapping(context.values, at, name.trim(), draft),
        name.trim(),
        displayName,
      ),
    );
  };
  return (
    <Modal opened onClose={onClose} title={t("mapping.dialog", { column })} size="lg">
      <Stack gap="lg">
        <Text size="sm" c="dimmed">
          {stream} · {at.replace("T", " ")} · {context.timezone}
        </Text>
        {error && (
          <Alert color="red" role="alert">
            {error}
          </Alert>
        )}
        {evidence?.units.length ? (
          <Alert
            color={headerUnitsConflict(evidence) ? "orange" : "gray"}
            title={t(
              headerUnitsConflict(evidence)
                ? "mapping.conflictHelp"
                : inferred
                  ? "mapping.autoUnit"
                  : "mapping.partialUnits",
            )}
          >
            <Stack gap={4}>
              {evidence.units.map((unit) => (
                <div key={unit.value}>
                  <Text size="sm" fw={500}>
                    {unit.value} · {t("mapping.unitFiles", { n: unit.files })}
                  </Text>
                  {unit.sources.map((source) => (
                    <Text size="xs" c="dimmed" key={source} style={{ overflowWrap: "anywhere" }}>
                      {source}
                    </Text>
                  ))}
                </div>
              ))}
            </Stack>
          </Alert>
        ) : (
          <Text size="sm" c="dimmed">
            {t("mapping.noHeaderUnit")}
          </Text>
        )}
        <TextInput
          label={t("station.measurementId")}
          description={t("measurement.idHelp")}
          value={name}
          disabled={!!id}
          required
          onChange={(e) => setName(e.currentTarget.value)}
        />
        <TextInput
          label={t("measurement.name")}
          description={t("measurement.nameHelp")}
          placeholder={measurementName(name, draft, {})}
          value={displayName}
          onChange={(e) => setDisplayName(e.currentTarget.value)}
        />
        {fields(["role"])}
        {draft.role === "gas" && (
          <div className="station-form-grid">{fields(["species", "quantity"])}</div>
        )}
        {fields(["units"])}
        <Stack gap="xs">
          {fields(["aggregate"])}
          <Text size="xs" c="dimmed">
            {t("low.aggregateHelp")}
          </Text>
        </Stack>
        {inferred && draft.units !== inferred && (
          <Button size="xs" variant="subtle" onClick={() => set("units", inferred)}>
            {t("mapping.useHeader", { unit: inferred })}
          </Button>
        )}
        <Select
          label={t("mapping.equipment")}
          description={t("mapping.equipmentHelp")}
          data={Object.entries(state.positions).map(([value, p]) => ({
            value,
            label: `${text(p.unit)} · ${value} · ${text(state.equipment[text(p.unit)]?.model)}`,
          }))}
          searchable
          clearable
          allowDeselect={false}
          placeholder={t("mapping.linkLater")}
          value={text(draft.position) || null}
          onChange={(v) => set("position", v)}
        />
        <details className="sensor-advanced">
          <summary>{t("station.measurementOptions")}</summary>
          <Stack mt="md">{fields(["scale", "reference_gas", "reference_scale"])}</Stack>
        </details>
        <Text size="xs" c="dimmed">
          {t("mapping.persistHelp")}
        </Text>
        <Group className="modal-footer" justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t("new.cancel")}
          </Button>
          <Button disabled={disabled} onClick={apply}>
            {t("station.applyMapping")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
