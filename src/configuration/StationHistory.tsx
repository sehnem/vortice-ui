// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  Alert,
  Badge,
  Button,
  Card,
  Group,
  Modal,
  SegmentedControl,
  Select,
  Stack,
  Table,
  Tabs,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useState } from "react";
import { RecordedDateTimePicker } from "../dates/RecordedDateTimePicker";
import { stamp } from "../format";
import { Icon } from "../ui";
import { managementEvents } from "./cropState";
import { RecordFields } from "./RecordFields";
import { Field, type FormContext, label, object, type Value } from "./SchemaForm";
import { dateKey, type RecordValue, records, text } from "./stationState";

const groups = [
  "site",
  "equipment",
  "streams",
  "positions",
  "variables",
  "remove",
  "calibration",
  "checks",
  "clock",
  "obstacles",
  "profiles",
  "flag",
];
const categories = [
  { value: "all", label: "All records" },
  { value: "configuration", label: "Sensors and configuration" },
  { value: "crop", label: "Crop management" },
  { value: "annotations", label: "Intervals and field notes" },
];
const present = (v: Value | undefined) =>
  v != null &&
  (Array.isArray(v) ? v.length > 0 : typeof v === "object" ? Object.keys(v).length > 0 : v !== "");
function recordedValue(value: Value): string {
  if (Array.isArray(value)) return value.map(recordedValue).join(", ");
  if (value && typeof value === "object")
    return Object.entries(value)
      .filter(([, v]) => v != null)
      .map(([k, v]) => `${label(k)}: ${recordedValue(v)}`)
      .join(" · ");
  return text(value);
}
function recordChanges(entry: RecordValue): { group: string; items: string[] }[] {
  return groups
    .filter((key) => present(entry[key]))
    .map((key) => ({
      group: key,
      items: Array.isArray(entry[key])
        ? entry[key].map(text)
        : typeof entry[key] === "object"
          ? Object.entries(object(entry[key])).map(([id, patch]) => {
              if (patch != null && typeof patch === "object" && !Array.isArray(patch)) {
                const details = Object.entries(object(patch))
                  .filter(([, v]) => v != null)
                  .map(([field, v]) => `${label(field)}: ${recordedValue(v)}`)
                  .join(" · ");
                return `${id}${details ? ` — ${details}` : ""}`;
              }
              return `${label(id)}: ${text(patch)}`;
            })
          : [text(entry[key])],
    }));
}
export function StationHistory({
  context,
  disabled,
  onChange,
}: {
  context: FormContext;
  disabled: boolean;
  onChange: (v: RecordValue) => void;
}) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string | null>("all");
  const [order, setOrder] = useState<string | null>("newest");
  const [editing, setEditing] = useState<{ index: number | null } | null>(null);
  const log = records(context.values.log);
  const entries = log
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => {
      const isCrop = managementEvents.has(text(entry.event));
      const matchesCategory =
        category === "all" ||
        (category === "crop"
          ? isCrop
          : category === "configuration"
            ? !isCrop && groups.some((k) => k !== "flag" && present(entry[k]))
            : !!entry.from || (!groups.some((k) => present(entry[k])) && !isCrop));
      return matchesCategory && JSON.stringify(entry).toLowerCase().includes(search.toLowerCase());
    })
    .sort(
      (a, b) =>
        (order === "oldest" ? 1 : -1) *
        dateKey(text(a.entry.at || a.entry.from)).localeCompare(
          dateKey(text(b.entry.at || b.entry.from)),
        ),
    );
  return (
    <Stack gap="md">
      <Group justify="flex-end">
        <Button
          leftSection={<Icon name="plus" size={16} />}
          disabled={disabled}
          onClick={() => setEditing({ index: null })}
        >
          Record event
        </Button>
      </Group>
      <div className="history-toolbar">
        <TextInput
          aria-label="Search station history"
          placeholder="Search notes, sensors, columns or sources"
          leftSection={<Icon name="search" size={16} />}
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
        />
        <Select
          aria-label="Filter station history"
          data={categories}
          value={category}
          onChange={setCategory}
          allowDeselect={false}
        />
        <Select
          aria-label="History order"
          data={[
            { value: "newest", label: "Newest first" },
            { value: "oldest", label: "Oldest first" },
          ]}
          value={order}
          onChange={setOrder}
          allowDeselect={false}
        />
      </div>
      <Text size="xs" c="dimmed">
        Showing {entries.length} of {log.length} records
      </Text>
      {!entries.length && (
        <Card withBorder padding="lg">
          <Title order={3} size="h4">
            {log.length ? "No matching records" : "No station history yet"}
          </Title>
          <Text c="dimmed" size="sm" mt="xs">
            {log.length
              ? "Change the search or filter to see other records."
              : "Install sensors or record a dated event. Dates and field observations are never inferred."}
          </Text>
        </Card>
      )}
      <div className="history-records">
        {entries.map(({ entry, index }) => {
          const changes = recordChanges(entry);
          return (
            <Card key={index} withBorder padding="lg" data-testid={`history-record-${index}`}>
              <Group justify="space-between" align="start" wrap="nowrap">
                <div style={{ minWidth: 0 }}>
                  <Group gap="xs">
                    <Text fw={600}>{label(text(entry.event) || "Station change")}</Text>
                    <Badge color={entry.from ? "orange" : "gray"} variant="light">
                      {entry.from ? "Interval" : "Point record"}
                    </Badge>
                  </Group>
                  <Text size="sm" mt={6} ff="monospace">
                    {entry.at || entry.from ? stamp(text(entry.at || entry.from)) : "Date not set"}
                    {entry.to
                      ? ` → ${stamp(text(entry.to))}`
                      : entry.from
                        ? " → open interval"
                        : ""}
                  </Text>
                </div>
                <Button
                  size="compact-xs"
                  variant="default"
                  disabled={disabled}
                  aria-label={`Edit history record ${index + 1}`}
                  onClick={() => setEditing({ index })}
                >
                  Review / edit
                </Button>
              </Group>
              {entry.note && (
                <Text size="sm" mt="sm" style={{ whiteSpace: "pre-wrap" }}>
                  {text(entry.note)}
                </Text>
              )}
              {changes.length > 0 && (
                <Stack gap="xs" mt="sm">
                  <Group gap="xs">
                    {changes.map((change) => (
                      <Badge key={change.group} color="gray" variant="light">
                        {label(change.group)} · {change.items.length}
                      </Badge>
                    ))}
                  </Group>
                  {changes.map((change) => (
                    <Text size="xs" c="dimmed" key={change.group} lineClamp={2}>
                      {label(change.group)}:{" "}
                      {Array.isArray(entry[change.group])
                        ? (entry[change.group] as Value[]).map(text).join(", ")
                        : Object.keys(object(entry[change.group])).join(", ")}
                    </Text>
                  ))}
                  <details className="history-change-details">
                    <summary>View recorded changes</summary>
                    <Stack gap="md" mt="sm">
                      {changes.map((change) => (
                        <div key={change.group}>
                          <Text fw={600} size="sm" mb={6}>
                            {label(change.group)}
                          </Text>
                          <Table withRowBorders={false}>
                            <Table.Tbody>
                              {change.items.map((item) => (
                                <Table.Tr key={item}>
                                  <Table.Td className="history-change-summary">{item}</Table.Td>
                                </Table.Tr>
                              ))}
                            </Table.Tbody>
                          </Table>
                        </div>
                      ))}
                    </Stack>
                  </details>
                </Stack>
              )}
              {entry.source && (
                <Text size="xs" c="dimmed" mt="sm">
                  Source: {text(entry.source)}
                </Text>
              )}
            </Card>
          );
        })}
      </div>
      {editing && (
        <HistoryDialog
          key={editing.index ?? "new"}
          context={context}
          index={editing.index}
          onClose={() => setEditing(null)}
          onApply={(draft) => {
            onChange({
              ...context.values,
              log:
                editing.index === null
                  ? [...log, draft]
                  : log.map((entry, i) => (i === editing.index ? draft : entry)),
            });
            setEditing(null);
          }}
        />
      )}
    </Stack>
  );
}
function HistoryDialog({
  context,
  index,
  onClose,
  onApply,
}: {
  context: FormContext;
  index: number | null;
  onClose: () => void;
  onApply: (draft: RecordValue) => void;
}) {
  const original = index === null ? {} : (records(context.values.log)[index] ?? {});
  const [draft, setDraft] = useState<RecordValue>(() => structuredClone(original));
  const [interval, setInterval] = useState(!!original.from);
  const [change, setChange] = useState<string | null>(null);
  const [error, setError] = useState("");
  const properties = context.schema.$defs?.Entry?.properties ?? {};
  const timezone = text(object(context.values.site).timezone) || context.timezone;
  const changeType = (
    <Select
      label="Change type"
      placeholder="Choose additional fields if needed"
      value={change}
      onChange={setChange}
      data={groups.filter((k) => k in properties).map((value) => ({ value, label: label(value) }))}
      clearable
    />
  );
  const update = (key: string, value: Value) => setDraft((d) => ({ ...d, [key]: value }));
  const draftContext: FormContext = {
    ...context,
    values: {
      ...context.values,
      log: [
        ...records(context.values.log).slice(0, index ?? records(context.values.log).length),
        draft,
        ...(index === null ? [] : records(context.values.log).slice(index + 1)),
      ],
    },
  };
  const field = (key: string) => (
    <Field
      key={key}
      raw={properties[key] ?? {}}
      value={draft[key]}
      name={key}
      path={`log.${index ?? records(context.values.log).length}.${key}`}
      context={draftContext}
      onChange={(v) => update(key, v)}
    />
  );
  const shown = groups.filter((k) => present(draft[k]) || k === change);
  return (
    <Modal
      opened
      onClose={onClose}
      title={index === null ? "Record station event" : "Review station record"}
      size="min(1100px, 95vw)"
      classNames={{ body: "record-dialog-body" }}
    >
      <Stack gap="md">
        {error && (
          <Alert color="red" role="alert">
            {error}
          </Alert>
        )}
        <Text size="sm" c="dimmed">
          Apply the record to the draft, then save the station configuration.
        </Text>
        <div className="record-metadata-grid">
          {field("event")}
          <Stack gap="sm">
            <SegmentedControl
              aria-label="Record timing"
              value={interval ? "interval" : "point"}
              data={[
                { value: "point", label: "Point in time" },
                { value: "interval", label: "Time interval" },
              ]}
              onChange={(value) => {
                setInterval(value === "interval");
                setDraft((d) =>
                  value === "interval" ? { ...d, at: null } : { ...d, from: null, to: null },
                );
              }}
            />
            {interval ? (
              <div className="station-form-grid">
                <RecordedDateTimePicker
                  label="Interval start"
                  value={text(draft.from)}
                  onChange={(v) => update("from", v)}
                  timezone={timezone}
                  hints={context.dateHints}
                  required
                />
                <RecordedDateTimePicker
                  label="Interval end"
                  value={text(draft.to)}
                  onChange={(v) => update("to", v)}
                  timezone={timezone}
                  hints={context.dateHints}
                  required
                />
              </div>
            ) : (
              <RecordedDateTimePicker
                label="Effective date and time"
                value={text(draft.at)}
                onChange={(v) => update("at", v)}
                timezone={timezone}
                hints={context.dateHints}
                required
              />
            )}
          </Stack>
        </div>
        <div className="record-metadata-grid">
          {field("note")}
          {field("source")}
        </div>
        {shown.length ? (
          <details className="record-add-target">
            <summary>Add another change type</summary> {changeType}
          </details>
        ) : (
          changeType
        )}
        {shown.length > 0 && (
          <Tabs
            value={change && shown.includes(change) ? change : shown[0]}
            onChange={setChange}
            keepMounted={false}
          >
            <Tabs.List>
              {shown.map((key) => (
                <Tabs.Tab key={key} value={key}>
                  {label(key)}
                </Tabs.Tab>
              ))}
            </Tabs.List>
            {shown.map((key) => (
              <Tabs.Panel key={key} value={key} pt="md">
                <RecordFields
                  group={key}
                  raw={properties[key] ?? {}}
                  value={draft[key]}
                  path={`log.${index ?? records(context.values.log).length}.${key}`}
                  context={draftContext}
                  onChange={(v) => update(key, v)}
                />
              </Tabs.Panel>
            ))}
          </Tabs>
        )}
        <details className="schema-section">
          <summary>Additional record fields</summary>
          <Stack p="md">
            {Object.keys(properties)
              .filter(
                (k) => !["event", "at", "from", "to", "note", "source", ...groups].includes(k),
              )
              .map(field)}
          </Stack>
        </details>
        <Group justify="flex-end" className="record-dialog-actions">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              if (interval ? !draft.from || !draft.to : !draft.at) {
                setError("Choose the recorded date, or both interval endpoints.");
                return;
              }
              if (interval && dateKey(text(draft.from)) >= dateKey(text(draft.to))) {
                setError("Interval end must be after its start.");
                return;
              }
              const boundaries = context.references?.season_boundaries ?? [];
              if (
                !interval &&
                boundaries.includes(text(draft.event)) &&
                (draft.event !== original.event ||
                  dateKey(text(draft.at)) !== dateKey(text(original.at))) &&
                records(context.values.log).some(
                  (e, i) =>
                    i !== index &&
                    e.at &&
                    dateKey(text(e.at)) === dateKey(text(draft.at)) &&
                    boundaries.includes(text(e.event)),
                )
              ) {
                setError("A field event already exists at this time. Review that record first.");
                return;
              }
              onApply(draft);
            }}
          >
            Apply record
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
