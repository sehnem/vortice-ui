// SPDX-License-Identifier: AGPL-3.0-or-later
// Flat, schema-backed fields for one dated record. No values are seeded by browsing.
import { Autocomplete, Button, Select, Stack, Text, Title, UnstyledButton } from "@mantine/core";
import { useState } from "react";
import {
  Field,
  type FormContext,
  label,
  object,
  resolveSchema,
  type Schema,
  type Value,
} from "./SchemaForm";

function FlatFields({
  raw,
  value,
  path,
  context,
  onChange,
}: {
  raw: Schema;
  value: Value | undefined;
  path: string;
  context: FormContext;
  onChange: (v: Value) => void;
}) {
  const schema = resolveSchema(raw, context);
  const [extra, setExtra] = useState<string[]>([]);
  const [included] = useState(() =>
    Object.keys(object(value)).filter((name) => object(value)[name] != null),
  );
  if (schema.properties && value != null) {
    const properties = schema.properties;
    const shown = Object.keys(properties).filter(
      (name) =>
        included.includes(name) ||
        object(value)[name] != null ||
        schema.required?.includes(name) ||
        extra.includes(name),
    );
    const available = Object.keys(properties).filter((name) => !shown.includes(name));
    return (
      <Stack gap="md" className="record-flat-fields">
        {shown.map((name) => {
          const raw = properties[name] ?? {};
          const child = resolveSchema(raw, context),
            current = object(value)[name];
          const update = (v: Value) => onChange({ ...object(value), [name]: v });
          return child.properties && current != null ? (
            <div key={name} className="record-field-group">
              <Text size="xs" fw={600} c="dimmed" mb="sm">
                {label(name)}
                {raw["x-unit"] ? ` (${raw["x-unit"]})` : ""}
              </Text>
              <FlatFields
                raw={raw}
                value={current}
                path={`${path}.${name}`}
                context={context}
                onChange={update}
              />
            </div>
          ) : (
            <Field
              key={name}
              raw={raw}
              value={current}
              path={`${path}.${name}`}
              name={name}
              context={context}
              required={schema.required?.includes(name)}
              onChange={update}
            />
          );
        })}
        {available.length > 0 && (
          <Select
            label="Add a recorded field"
            placeholder="Choose a field to include"
            value={null}
            searchable
            data={available.map((value) => ({ value, label: label(value) }))}
            onChange={(v) => v && setExtra((list) => [...list, v])}
          />
        )}
      </Stack>
    );
  }
  return (
    <Field
      raw={raw}
      value={value}
      path={path}
      name={path.split(".").at(-1) ?? path}
      context={context}
      onChange={onChange}
    />
  );
}

export function RecordFields({
  group,
  raw,
  value,
  path,
  context,
  onChange,
}: {
  group: string;
  raw: Schema;
  value: Value | undefined;
  path: string;
  context: FormContext;
  onChange: (v: Value) => void;
}) {
  const schema = resolveSchema(raw, context);
  const [selected, setSelected] = useState<string | null>(Object.keys(object(value))[0] ?? null);
  const [newId, setNewId] = useState("");
  if (
    schema.type !== "object" ||
    schema.properties ||
    !schema.additionalProperties ||
    typeof schema.additionalProperties !== "object"
  )
    return <FlatFields raw={raw} value={value} path={path} context={context} onChange={onChange} />;
  const ids = Object.keys(object(value));
  const active = selected && ids.includes(selected) ? selected : ids[0];
  const suggestions = context.references?.[group] ?? [];
  return (
    <div className="record-target-layout">
      <Stack className="record-target-list" gap="xs">
        <Text size="xs" c="dimmed" fw={600}>
          Recorded targets · {ids.length}
        </Text>
        {ids.map((id) => (
          <UnstyledButton
            key={id}
            className="record-target"
            data-active={id === active || undefined}
            onClick={() => setSelected(id)}
          >
            <Text size="sm" fw={550}>
              {id}
            </Text>
            <Text size="xs" c="dimmed">
              {Object.values(object(object(value)[id])).filter((v) => v != null).length} fields
              recorded
            </Text>
          </UnstyledButton>
        ))}
        <details className="record-add-target">
          <summary>Add a target</summary>
          <Stack gap="xs" mt="sm">
            <Autocomplete
              label="Target ID"
              placeholder="Select or enter an ID"
              data={suggestions.filter((id) => !ids.includes(id))}
              value={newId}
              onChange={setNewId}
            />
            <Button
              variant="default"
              size="xs"
              disabled={!newId.trim() || ids.includes(newId.trim())}
              onClick={() => {
                const id = newId.trim();
                onChange({ ...object(value), [id]: {} });
                setSelected(id);
                setNewId("");
              }}
            >
              Add target
            </Button>
          </Stack>
        </details>
      </Stack>
      <Stack className="record-target-fields" gap="md">
        {active ? (
          <>
            <div>
              <Title order={4} size="h4">
                {active}
              </Title>
              <Text c="dimmed" size="xs" mt={4}>
                Only entered values change at this date. Empty fields leave the previous value in
                force.
              </Text>
            </div>
            <FlatFields
              key={active}
              raw={schema.additionalProperties}
              value={object(value)[active]}
              path={`${path}.${active}`}
              context={context}
              onChange={(patch) => onChange({ ...object(value), [active]: patch })}
            />
          </>
        ) : (
          <Text size="sm" c="dimmed">
            Select or add the target whose recorded fields changed.
          </Text>
        )}
      </Stack>
    </div>
  );
}
