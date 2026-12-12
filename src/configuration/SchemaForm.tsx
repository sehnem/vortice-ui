// SPDX-License-Identifier: AGPL-3.0-or-later
// Controls follow vortice's schema. Optional scientific values stay unset until
// entered; a control's initial value never becomes an inferred measurement.
import {
  Autocomplete,
  Button,
  Checkbox,
  Group,
  NumberInput,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { RecordedDateTimePicker } from "../dates/RecordedDateTimePicker";
import type { DateHint } from "../engine";
import { errorMessage } from "../engine";
import { t } from "../i18n";
import { timezoneOptions } from "../project/timezones";
import { Hinted } from "../ui";
import { roleLabel } from "./measurementNames";
import { unitsFor } from "./unitChoices";

export type Value = null | boolean | number | string | Value[] | { [key: string]: Value };
export interface Schema {
  $ref?: string;
  $defs?: Record<string, Schema>;
  type?: string;
  title?: string;
  description?: string;
  format?: string;
  default?: Value;
  const?: Value;
  enum?: (string | number | boolean)[];
  anyOf?: Schema[];
  properties?: Record<string, Schema>;
  additionalProperties?: boolean | Schema;
  items?: Schema;
  prefixItems?: Schema[];
  required?: string[];
  minimum?: number;
  maximum?: number;
  "x-unit"?: string;
  "x-catalog"?: string;
  "x-catalogs"?: {
    [name: string]: Record<string, unknown> | string[] | undefined;
    units?: Record<string, string[]>;
    gas_units?: Record<string, string[]>;
    role_dimensions?: Record<string, string | null>;
    role_units?: Record<string, string[]>;
    species?: string[];
    measurement_units?: string[];
  };
}

export interface FormContext {
  schema: Schema;
  values: Record<string, Value>;
  columns: Record<string, string[]>;
  references?: Record<string, string[]>;
  dateHints?: DateHint[];
  timezone?: string;
}

const labels: Record<string, string> = {
  latitude_deg: "Latitude (°N)",
  longitude_deg: "Longitude (°E)",
  altitude_m: "Altitude (m)",
  magnetic_declination_deg: "Magnetic declination (°)",
  timezone: "Timezone",
  id: "Id",
  instrument_models: "Instrument models",
  log: "Station log",
  positions: "Instrument positions",
  variables: "Variable mappings",
  at: "Effective date and time",
  from: "Interval start",
  to: "Interval end",
  qc: "Quality control",
  co2: "CO₂",
  h2o: "H₂O",
  ch4: "CH₄",
  n2o: "N₂O",
  path_type: "Path type",
  path_length_vertical_m: "Vertical path length (m)",
  path_length_horizontal_m: "Horizontal path length (m)",
  time_constant_s: "Response time (s)",
  time_constant_hz: "Response frequency (Hz)",
  output_rate_hz: "Output rate (Hz)",
  height_m: "Height (m)",
  depth_m: "Depth (m)",
  separation_m: "Separation from the sonic",
  tube: "Sampling tube",
  lag_window: "Lag window",
  north_reference: "North reference",
  system: "Measurement system",
  north_offset_deg: "North offset (°)",
  nominal_s: "Nominal lag (s)",
  variable_names: "Measurement display names",
  min_coverage_pct: "Minimum valid records (%)",
  min_s: "Minimum lag (s)",
  max_s: "Maximum lag (s)",
};
/** Schema descriptions mark code in backticks; show it as inline code, not literal quotes. */
export function prose(text: string | undefined): React.ReactNode {
  if (!text?.includes("`")) return text;
  return text.split("`").map((part, i) =>
    i % 2 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: The segments of one fixed string never reorder.
      <code key={i}>{part}</code>
    ) : (
      part
    ),
  );
}
export function label(key: string): string {
  return labels[key] ?? key.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
}
export function object(value: Value | undefined): Record<string, Value> {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}
function parentValue(path: string, values: Record<string, Value>): Record<string, Value> {
  return object(
    path
      .split(".")
      .slice(0, -1)
      .reduce<Value>(
        (v, key) => (Array.isArray(v) ? (v[Number(key)] ?? null) : (object(v)[key] ?? null)),
        values,
      ),
  );
}
/** A schema with its `$ref` replaced by the definition it names; the field's own keys win. */
function deref(raw: Schema, root: Schema): Schema {
  return raw.$ref
    ? { ...root.$defs?.[raw.$ref.split("/").pop() ?? ""], ...raw, $ref: undefined }
    : raw;
}
/** `deref`, and an optional `anyOf: [X, null]` replaced by X: what a form field renders. */
export function resolveSchema(raw: Schema, context: FormContext): Schema {
  const schema = deref(raw, context.schema);
  const branch = schema.anyOf?.find((node) => node.type !== "null");
  return branch ? { ...schema, ...resolveSchema(branch, context), anyOf: undefined } : schema;
}
function seed(raw: Schema, root: Schema): Value {
  const s = deref(raw, root);
  if (s.default !== undefined && s.default !== null) return structuredClone(s.default);
  if (s.const !== undefined) return s.const;
  if (s.anyOf) return seed(s.anyOf.find((x) => x.type !== "null") ?? {}, root);
  if (s.type === "array") return [];
  if (s.type === "object")
    return Object.fromEntries(
      [
        ...new Set([
          ...(s.required ?? []),
          ...Object.entries(s.properties ?? {})
            .filter(([, node]) => node.default != null)
            .map(([key]) => key),
        ]),
      ].map((k) => [k, seed(s.properties?.[k] ?? {}, root)]),
    );
  if (s.type === "boolean") return false;
  return "";
}

function Section({
  title,
  description,
  children,
  initial = false,
  testId,
}: {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  initial?: boolean;
  testId: string;
}) {
  const [opened, setOpened] = useState(initial);
  return (
    <details
      className="schema-section"
      open={opened}
      onToggle={(e) => setOpened(e.currentTarget.open)}
      data-testid={testId}
    >
      <summary>{title}</summary>
      {opened && (
        <Stack gap="md" p="md">
          {description && (
            <Text size="xs" c="dimmed">
              {description}
            </Text>
          )}
          {children}
        </Stack>
      )}
    </details>
  );
}

export function Field({
  raw,
  value,
  onChange,
  name,
  path,
  context,
  required = false,
  caption,
}: {
  raw: Schema;
  value: Value | undefined;
  onChange: (v: Value) => void;
  name: string;
  path: string;
  context: FormContext;
  required?: boolean;
  caption?: string;
}) {
  const root = context.schema;
  let s = deref(raw, root);
  const [branch, setBranch] = useState<string | null>(null);
  const [newKey, setNewKey] = useState("");
  const [browseError, setBrowseError] = useState<string | null>(null);
  const [unitEditing, setUnitEditing] = useState(false);
  const unitOptions = unitsFor(root, parentValue(path, context.values));
  const unitDefault = name === "units" ? unitOptions.defaultUnit : undefined;
  useEffect(() => {
    if (unitDefault && !value) onChange(unitDefault);
  }, [unitDefault, value, onChange]);
  const nonNull = s.anyOf?.map((x) => deref(x, root)).filter((x) => x.type !== "null");
  const choices = [
    ...new Set(
      nonNull?.map((x) => (x.type === "integer" ? "number" : x.type)).filter(Boolean) ?? [],
    ),
  ];
  if (nonNull) {
    const kind = branch ?? (Array.isArray(value) ? "array" : typeof value);
    s = {
      ...s,
      ...(nonNull.find((x) => (x.type === "integer" ? "number" : x.type) === kind) ?? nonNull[0]),
      anyOf: undefined,
    };
  }
  const title = caption ?? label(name);
  const description = prose(s.description);
  // The field's own explanation sits in a tooltip beside it, not under its label.
  const props = { label: title, "data-testid": path, required };
  const hinted = (node: React.ReactNode) => (
    <Hinted hint={description} label={title}>
      {node}
    </Hinted>
  );
  if (path.startsWith("variable_names."))
    return hinted(
      <TextInput
        {...props}
        value={String(value ?? "")}
        onChange={(e) => onChange(e.currentTarget.value)}
      />,
    );
  const typeChoice = choices.length > 1 && (
    <Select
      label={`${title}: value type`}
      data={choices.filter((x): x is string => !!x)}
      value={branch ?? (typeof value === "number" ? "number" : typeof value)}
      onChange={(v) => {
        setBranch(v);
        const selected = nonNull?.find((x) => (x.type === "integer" ? "number" : x.type) === v);
        if (selected) onChange(seed(selected, root));
      }}
    />
  );
  if (s.const !== undefined) return null;
  if (name === "path_type") {
    const parent = parentValue(path, context.values);
    const known = object(
      object(root["x-catalogs"]?.instrument_models as Value)[String(parent.base ?? "")],
    );
    // A path type the base model already fixes is shown read-only rather than offered as
    // another setup decision; a different value already set stays editable.
    if (
      (known.path_type === "closed" || known.path_type === "open") &&
      (value == null || value === "" || value === known.path_type)
    )
      return (
        <TextInput
          {...props}
          value={t(known.path_type === "closed" ? "sensor.closed" : "sensor.open")}
          readOnly
          description={t("model.fixedByBase", { id: String(parent.base) })}
        />
      );
  }

  if (s.type === "object" && s.properties) {
    if (value == null && !required)
      return (
        <Group justify="space-between">
          <div>
            <Text size="sm">{title}</Text>
            <Text size="xs" c="dimmed">
              {description}
            </Text>
          </div>
          <Button
            size="compact-xs"
            variant="default"
            onClick={() => onChange(seed(s, root))}
            data-testid={`${path}.set`}
          >
            {t("config.set")}
          </Button>
        </Group>
      );
    const current = object(value);
    return (
      <Section
        title={title}
        description={description}
        initial={path.split(".").length < 2}
        testId={`${path}.section`}
      >
        {Object.entries(s.properties).map(([key, schema]) => (
          <Field
            key={key}
            raw={schema}
            value={current[key]}
            name={key}
            path={`${path}.${key}`}
            context={context}
            required={s.required?.includes(key)}
            onChange={(v) => onChange({ ...current, [key]: v })}
          />
        ))}
        {!required && (
          <Button variant="subtle" size="compact-xs" onClick={() => onChange(null)}>
            {t("config.unset")}
          </Button>
        )}
      </Section>
    );
  }
  if (s.type === "object") {
    const current = object(value);
    const itemSchema =
      typeof s.additionalProperties === "object" ? s.additionalProperties : { type: "string" };
    const idChoices =
      name === "by_crop" || name === "base_temperature_c" || name === "crops"
        ? context.references?.crops
        : name === "variable_names"
          ? context.references?.variables
          : name === "systems"
            ? context.references?.systems
            : name === "primary"
              ? root["x-catalogs"]?.species
              : name === "series" && path.startsWith("processing.")
                ? context.references?.series
                : undefined;
    return (
      <Section
        title={title}
        description={description}
        initial={Object.keys(current).length > 0}
        testId={`${path}.section`}
      >
        {Object.entries(current).map(([key, item]) => (
          <div className="schema-entry" key={key}>
            <Group justify="space-between" mb="xs">
              <Text size="sm" ff="monospace">
                {key}
              </Text>
              <Button
                size="compact-xs"
                variant="subtle"
                color="red"
                onClick={() => {
                  const next = { ...current };
                  delete next[key];
                  onChange(next);
                }}
                aria-label={`${t("new.remove")} ${key}`}
              >
                {t("new.remove")}
              </Button>
            </Group>
            <Field
              raw={itemSchema}
              value={item}
              onChange={(v) => onChange({ ...current, [key]: v })}
              name={key}
              path={`${path}.${key}`}
              context={context}
              required
            />
          </div>
        ))}
        <Group align="end">
          <Autocomplete
            label={`${title}: ${t("config.newId")}`}
            data={(idChoices ?? []).filter((id) => !Object.hasOwn(current, id))}
            data-testid={`${path}.key`}
            value={newKey}
            onChange={setNewKey}
          />
          <Button
            size="sm"
            variant="default"
            disabled={!newKey.trim() || Object.hasOwn(current, newKey.trim())}
            data-testid={`${path}.add`}
            onClick={() => {
              onChange({ ...current, [newKey.trim()]: seed(itemSchema, root) });
              setNewKey("");
            }}
          >
            {t("config.add")}
          </Button>
        </Group>
      </Section>
    );
  }
  if (s.type === "array") {
    const items = Array.isArray(value) ? value : [];
    const itemSchema = s.items ?? {};
    const item = deref(itemSchema, root);
    return (
      <Section
        title={`${title} (${items.length})`}
        description={description}
        initial={items.length > 0 || path.split(".").length === 1}
        testId={`${path}.section`}
      >
        {items.map((v, i) => {
          const current = object(v);
          const itemTitle = `${i + 1}${current.id ? ` · ${current.id}` : current.at ? ` · ${current.at}` : ""}${current.event ? ` · ${current.event}` : ""}`;
          const change = (newValue: Value) =>
            onChange(items.map((x, j) => (j === i ? newValue : x)));
          const controls = (
            <Group gap="xs">
              <Button
                variant="default"
                size="compact-xs"
                disabled={i === 0}
                aria-label={`Move ${title} ${i + 1} up`}
                onClick={() => {
                  const next = [...items];
                  [next[i - 1], next[i]] = [next[i] ?? null, next[i - 1] ?? null];
                  onChange(next);
                }}
              >
                ↑
              </Button>
              <Button
                variant="default"
                size="compact-xs"
                disabled={i === items.length - 1}
                aria-label={`Move ${title} ${i + 1} down`}
                onClick={() => {
                  const next = [...items];
                  [next[i + 1], next[i]] = [next[i] ?? null, next[i + 1] ?? null];
                  onChange(next);
                }}
              >
                ↓
              </Button>
              <Button
                variant="subtle"
                size="compact-xs"
                color="red"
                onClick={() => onChange(items.filter((_, j) => j !== i))}
              >
                {t("new.remove")}
              </Button>
            </Group>
          );
          // Positional keys keep focus while editing id/date fields in an ordered list.
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: Paths identify ordered settings; editing ids must preserve input focus.
            <div className="schema-entry" key={`${path}.${i}`}>
              <Group justify="space-between" mb="sm">
                <Text size="xs">{itemTitle}</Text>
                {controls}
              </Group>
              <Field
                raw={s.prefixItems?.[i] ?? itemSchema}
                value={v}
                onChange={change}
                name={item.type === "object" ? `${name} ${i + 1}` : name}
                path={`${path}.${i}`}
                context={context}
                required
              />
            </div>
          );
        })}
        <Button
          variant="default"
          size="sm"
          data-testid={`${path}.add`}
          onClick={() =>
            onChange([...items, seed(s.prefixItems?.[items.length] ?? itemSchema, root)])
          }
        >
          {t("config.add")} {title}
        </Button>
      </Section>
    );
  }
  if (name === "timezone") {
    return hinted(
      <Select
        {...props}
        data={timezoneOptions(
          t("import.suggestedZones"),
          t("import.allZones"),
          t("import.fixedZones"),
          String(value ?? ""),
        )}
        searchable
        allowDeselect={false}
        value={typeof value === "string" && value ? value : null}
        onChange={(v) => onChange(v ?? null)}
        clearable={raw.anyOf?.some((node) => node.type === "null")}
      />,
    );
  }
  if (name === "crop")
    return hinted(
      <Autocomplete
        {...props}
        data={context.references?.crops ?? []}
        value={String(value ?? "")}
        onChange={(v) => onChange(v || null)}
        renderOption={({ option }) => (
          <div data-option-value={option.value}>
            <Text size="sm">
              {context.references?.[`crop.label.${option.value}`]?.[0] ?? option.value}
            </Text>
          </div>
        )}
      />,
    );
  if (name === "units" || name === "species" || name === "system") {
    const catalogs = root["x-catalogs"];
    let choices: string[] = [];
    let unitHint: string | undefined;
    let unitError: string | undefined;
    let unitPending = false;
    let showAllUnits = false;
    if (name === "species") choices = catalogs?.species ?? [];
    else if (name === "system")
      choices = Array.isArray(context.values.log)
        ? [
            ...new Set(
              context.values.log.flatMap((entry) =>
                Object.values(object(object(entry).positions))
                  .map((position) => object(position).system)
                  .filter((v): v is string => typeof v === "string"),
              ),
            ),
          ]
        : (context.references?.systems ?? []);
    else {
      const { role, dimension, pending, supported } = unitOptions;
      unitPending = pending;
      choices = unitOptions.choices;
      unitHint = !role
        ? t("units.chooseRole")
        : unitPending
          ? t("units.chooseQuantity")
          : dimension
            ? t("units.source")
            : choices.length
              ? t("units.passthrough", { units: choices.join(", ") })
              : t("units.custom");
      showAllUnits =
        typeof value === "string" &&
        !!value.trim() &&
        !supported.some((unit) => unit.toLowerCase() === value.trim().toLowerCase());
      if ((dimension || choices.length) && !unitPending && showAllUnits)
        unitError = t("units.incompatible");
    }
    const fixedUnit = name === "units" && !!unitDefault && !showAllUnits;
    const field = (
      <Autocomplete
        {...props}
        description={name === "units" ? unitHint : undefined}
        error={unitError}
        readOnly={unitPending || fixedUnit}
        placeholder={name === "units" ? t("units.placeholder") : undefined}
        data={fixedUnit ? [] : [...new Set(choices)]}
        filter={({ options, search }) => {
          const matches = options.filter(
            (option) =>
              "label" in option && option.label.toLowerCase().includes(search.toLowerCase()),
          );
          // Opening an existing selection should offer the other valid units.
          // An old unit from another role must not hide its replacements either.
          return name === "units" && (!unitEditing || !matches.length) ? options : matches;
        }}
        value={typeof value === "string" ? value : ""}
        onFocus={() => setUnitEditing(false)}
        onClick={() => setUnitEditing(false)}
        onChange={(v) => {
          setUnitEditing(true);
          onChange(v || null);
        }}
        maxDropdownHeight={240}
        rightSection={
          !fixedUnit && (
            <svg width="14" height="14" viewBox="0 0 20 20" aria-hidden="true">
              <path d="m5 8 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          )
        }
      />
    );
    return name === "units" ? field : hinted(field);
  }
  let catalog: string[] | null = null;
  if (s["x-catalog"]) {
    const entries = root["x-catalogs"]?.[s["x-catalog"] ?? ""];
    catalog = Array.isArray(entries) ? entries : Object.keys(entries ?? {});
    if (name === "model" || name === "base")
      catalog = [
        ...new Set([
          ...catalog,
          ...(Array.isArray(context.values.instrument_models)
            ? context.values.instrument_models.map((x) => String(object(x).id ?? ""))
            : []),
        ]),
      ].filter(Boolean);
  }
  if (name === "stream")
    catalog = (
      Array.isArray(context.values.streams)
        ? context.values.streams.map((x) => String(object(x).id ?? ""))
        : (context.references?.streams ?? Object.keys(context.columns))
    ).filter(Boolean);
  if (name === "column") {
    const stream = parentValue(path, context.values).stream;
    catalog =
      typeof stream === "string"
        ? (context.columns[stream] ?? [])
        : [...new Set(Object.values(context.columns).flat())];
  }
  if (name === "position" && Array.isArray(context.values.log))
    catalog = [
      ...new Set(
        context.values.log.flatMap((entry) => Object.keys(object(object(entry).positions))),
      ),
    ];
  else if (name === "position") catalog = context.references?.positions ?? [];
  if (name === "unit" && path.includes("positions"))
    catalog = Array.isArray(context.values.equipment)
      ? context.values.equipment.map((x) => String(object(x).id ?? ""))
      : (context.references?.equipment ?? []);
  if (name === "target" && path.startsWith("series"))
    catalog = [
      "site",
      ...new Set(
        Array.isArray(context.values.log)
          ? context.values.log.flatMap((entry) => Object.keys(object(object(entry).positions)))
          : (context.references?.positions ?? []),
      ),
    ];
  if (name === "reference_gas" || name === "water" || path.includes(".primary.")) {
    const gases = [
      ...new Set(
        Array.isArray(context.values.log)
          ? context.values.log.flatMap((entry) =>
              Object.entries(object(object(entry).variables))
                .filter(([, v]) => object(v).role === "gas")
                .map(([id]) => id),
            )
          : (context.references?.gases ?? []),
      ),
    ];
    catalog =
      name === "water" ? ["biomet", ...(context.references?.water_variables ?? gases)] : gases;
  }
  if (name === "variable") catalog = context.references?.variables ?? [];
  if (s.enum || catalog) {
    const data = [
      ...new Set([
        ...(s.enum?.map(String) ?? catalog ?? []),
        ...(value != null && value !== "" ? [String(value)] : []),
      ]),
    ];
    return hinted(
      <Select
        {...props}
        data={data.map((id) => {
          if (name === "role") return { value: id, label: roleLabel(id) };
          if (name === "quantity") return { value: id, label: label(id) };
          if (
            name === "variable" ||
            name === "reference_gas" ||
            name === "water" ||
            path.includes(".primary.")
          ) {
            const custom =
              object(context.values.variable_names)[id] ??
              context.references?.[`variable.name.${id}`]?.[0];
            if (custom) return { value: id, label: `${String(custom)} · ${id}` };
          }
          return id;
        })}
        filter={
          name === "role" || name === "quantity"
            ? ({ options, search }) =>
                options.filter(
                  (option) =>
                    "label" in option &&
                    `${option.label} ${option.value}`.toLowerCase().includes(search.toLowerCase()),
                )
            : undefined
        }
        renderOption={
          name === "role" || name === "quantity"
            ? ({ option }) => (
                <div data-option-value={option.value}>
                  <Text size="sm">{option.label}</Text>
                  <Text size="xs" c="dimmed" ff="monospace">
                    {option.value}
                  </Text>
                </div>
              )
            : undefined
        }
        value={value == null || value === "" ? null : String(value)}
        searchable
        allowDeselect={false}
        clearable={raw.anyOf?.some((node) => node.type === "null")}
        placeholder={t("config.unset")}
        onChange={(v) => onChange(v ?? null)}
      />,
    );
  }
  if (s.type === "boolean") {
    return hinted(
      <Stack gap="xs">
        {typeChoice}
        {raw.anyOf?.some((node) => node.type === "null") ? (
          <Select
            {...props}
            data={[
              { value: "true", label: t("config.enabled") },
              { value: "false", label: t("config.disabled") },
            ]}
            value={value == null ? null : String(value)}
            clearable
            allowDeselect={false}
            placeholder={t("config.unset")}
            onChange={(v) => onChange(v === null ? null : v === "true")}
          />
        ) : (
          <Checkbox
            {...props}
            checked={value === true}
            onChange={(e) => onChange(e.currentTarget.checked)}
          />
        )}
      </Stack>,
    );
  }
  if (s.type === "number" || s.type === "integer") {
    return hinted(
      <Stack gap="xs">
        {typeChoice}
        <NumberInput
          {...props}
          value={typeof value === "number" || typeof value === "string" ? value : ""}
          placeholder={t("config.unset")}
          allowDecimal={s.type !== "integer"}
          min={s.minimum}
          max={s.maximum}
          onChange={(v) => onChange(v === "" ? null : v)}
        />
      </Stack>,
    );
  }
  if (s.format === "date" || s.format === "date-time")
    return hinted(
      <RecordedDateTimePicker
        label={title}
        value={typeof value === "string" ? value : ""}
        onChange={(v) => onChange(v || null)}
        hints={context.dateHints}
        timezone={context.timezone}
        required={required}
        dateOnly={s.format === "date" && !String(value ?? "").includes("T")}
        testId={path}
      />,
    );
  const input = {
    ...props,
    value: typeof value === "string" ? value : value == null ? "" : String(value),
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      onChange(e.currentTarget.value || (required ? "" : null)),
  };
  if (name === "file")
    return hinted(
      <Stack gap="xs">
        <Group align="end" wrap="nowrap">
          <TextInput {...input} style={{ flex: 1 }} />
          <Button
            variant="default"
            onClick={async () => {
              setBrowseError(null);
              try {
                const selected = await open({ multiple: false, directory: false, title });
                if (typeof selected === "string") onChange(selected);
              } catch (e) {
                setBrowseError(errorMessage(e));
              }
            }}
          >
            {t("new.browse")}
          </Button>
        </Group>
        {browseError && (
          <Text size="xs" c="red">
            {browseError}
          </Text>
        )}
      </Stack>,
    );
  if (name === "notes" || name === "note")
    return hinted(<Textarea {...input} autosize minRows={2} maxRows={6} />);
  return hinted(
    <Stack gap="xs">
      {typeChoice}
      <TextInput
        {...input}
        placeholder={s.format?.includes("date") ? "YYYY-MM-DDTHH:MM:SS" : undefined}
      />
    </Stack>,
  );
}
