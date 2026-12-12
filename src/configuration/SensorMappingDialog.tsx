// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ActionIcon,
  Alert,
  Autocomplete,
  Badge,
  Button,
  Group,
  Modal,
  Select,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import type { ColumnEvidence } from "./columnMapping";
import { roleLabel } from "./measurementNames";
import { modelCatalog, modelOptions } from "./models";
import { type FormContext, object } from "./SchemaForm";
import {
  applySensorMappings,
  availableSensorColumn,
  bindSensorColumn,
  NO_UNITS,
  type SensorMeasurement,
  type SensorPreset,
  sensorMappingIssue,
  sensorPresets,
  suggestSensorColumns,
} from "./sensorMapping";
import { effectiveState, type RecordValue, records, text, uniqueId } from "./stationState";
import { unitsFor } from "./unitChoices";

type Props = {
  context: FormContext;
  at: string;
  stream: string;
  columns: string[];
  evidence: Record<string, ColumnEvidence>;
  safeUnits: boolean;
  disabled: boolean;
  onClose: () => void;
  onApply: (values: RecordValue) => void;
};
const title = (row: SensorMeasurement) =>
  row.role === "gas"
    ? ({ co2: "CO₂", h2o: "H₂O", ch4: "CH₄", n2o: "N₂O" }[row.species] ?? "Gas")
    : roleLabel(row.role);
const quantities = [
  { value: "molar_density", label: "Density" },
  { value: "mole_fraction", label: "Wet mole fraction" },
  { value: "mixing_ratio", label: "Dry mixing ratio" },
];

export function SensorMappingDialog(props: Props) {
  const { context, at, disabled, onClose } = props;
  const state = effectiveState(context.values, at);
  const equipment = Object.values(state.equipment);
  const models = modelCatalog(context);
  const [phase, setPhase] = useState<"sensor" | "columns">("sensor");
  const body = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Switching steps resets the viewport while retaining both drafts.
  useEffect(() => {
    if (body.current?.parentElement) body.current.parentElement.scrollTop = 0;
  }, [phase]);
  const [choice, setChoice] = useState(
    equipment.length === 1 ? text(equipment[0]?.id) : equipment.length ? "" : "__new__",
  );
  const [newModel, setNewModel] = useState("");
  const [newId, setNewId] = useState("");
  const [serial, setSerial] = useState("");
  const [output, setOutput] = useState<string | null>(null);
  const [positionChoice, setPositionChoice] = useState<string | null>(null);
  const [linkId, setLinkId] = useState("");
  const [system, setSystem] = useState(
    context.references?.systems?.length === 1 ? (context.references.systems[0] ?? "ec") : "ec",
  );
  const existing = equipment.find((unit) => unit.id === choice);
  const model = existing ? text(existing.model) : choice === "__new__" ? newModel : "";
  const id = existing ? text(existing.id) : choice === "__new__" ? newId.trim() : "";
  const duplicate = choice === "__new__" && equipment.some((unit) => unit.id === id);
  const presets = sensorPresets(context, model);
  const preset =
    presets.find((p) => p.id === output) ?? (presets.length === 1 ? presets[0] : undefined);
  const integrated = (text(models[model]?.base) || model) === "irgason";
  const positions = Object.entries(state.positions).filter(
    ([name, value]) =>
      value.unit === id &&
      (!integrated ||
        Object.values(state.variables).some((v) => v.position === name && v.role === "gas") ===
          (preset?.group === "gas")),
  );
  const link = positionChoice ?? (positions.length === 1 ? positions[0]?.[0] : "__new__");
  const suggestedId = uniqueId(
    `${id || model}${integrated ? `_${preset?.group ?? "sonic"}` : ""}`,
    records(context.values.log).flatMap((entry) => Object.keys(object(entry.positions))),
  );
  const position = link === "__new__" ? linkId.trim() || suggestedId : (link ?? "");
  const sensor = existing ?? {
    id,
    model,
    kind: models[model]?.kind ?? "",
    ...(serial.trim() ? { serial: serial.trim() } : {}),
  };
  const reset = () => {
    setOutput(null);
    setPositionChoice(null);
    setLinkId("");
  };
  return (
    <Modal
      opened
      onClose={onClose}
      title="Set up sensor and columns"
      size="xl"
      classNames={{ body: "sensor-mapping-modal" }}
    >
      <Stack gap="lg" ref={body}>
        <Group gap="xs">
          <Badge variant={phase === "sensor" ? "filled" : "light"}>1 · Sensor</Badge>
          <Badge variant={phase === "columns" ? "filled" : "light"}>2 · Columns and units</Badge>
        </Group>
        <div hidden={phase !== "sensor"}>
          <Stack gap="md">
            <Text size="sm" c="dimmed">
              Choose a sensor, then link its measurements to source columns. Review the units and
              apply the group together.
            </Text>
            <div className="station-form-grid">
              {!!equipment.length && (
                <Select
                  label="Sensor"
                  data={[
                    ...equipment.map((unit) => ({
                      value: text(unit.id),
                      label: `${text(unit.id)} · ${text(unit.model)}`,
                    })),
                    { value: "__new__", label: "Define a new sensor…" },
                  ]}
                  value={choice || null}
                  searchable
                  allowDeselect={false}
                  onChange={(value) => {
                    setChoice(value ?? "");
                    reset();
                  }}
                />
              )}
              {choice === "__new__" && (
                <Select
                  label="Instrument model"
                  data={modelOptions(models)}
                  value={newModel || null}
                  searchable
                  allowDeselect={false}
                  required
                  onChange={(value) => {
                    setNewModel(value ?? "");
                    if (
                      !newId ||
                      newId ===
                        uniqueId(
                          newModel,
                          equipment.map((unit) => text(unit.id)),
                        )
                    )
                      setNewId(
                        uniqueId(
                          value ?? "sensor",
                          equipment.map((unit) => text(unit.id)),
                        ),
                      );
                    reset();
                  }}
                />
              )}
              {choice === "__new__" && (
                <TextInput
                  label="Sensor ID"
                  value={newId}
                  required
                  error={
                    duplicate
                      ? "This ID is already registered. Choose the existing sensor or use another ID."
                      : undefined
                  }
                  onChange={(event) => setNewId(event.currentTarget.value)}
                />
              )}
              {choice === "__new__" && (
                <TextInput
                  label="Serial number (optional)"
                  value={serial}
                  onChange={(event) => setSerial(event.currentTarget.value)}
                />
              )}
              {!!model && presets.length > 1 && (
                <Select
                  label="Sensor output"
                  description={
                    presets.length > 1
                      ? "Choose the output that was recorded. Wet and dry fractions can use the same units."
                      : undefined
                  }
                  data={presets.map((p) => ({ value: p.id, label: p.label }))}
                  value={preset?.id ?? null}
                  allowDeselect={false}
                  onChange={(value) => {
                    setOutput(value);
                    setPositionChoice(null);
                    setLinkId("");
                  }}
                  required
                />
              )}
              {!!positions.length && (
                <Select
                  label="Sensor link"
                  data={[
                    ...positions.map(([value]) => ({ value, label: value })),
                    { value: "__new__", label: "Use a new sensor link…" },
                  ]}
                  value={link}
                  allowDeselect={false}
                  onChange={(value) => {
                    setPositionChoice(value);
                    setLinkId("");
                  }}
                />
              )}
            </div>
            <Group justify="space-between" className="modal-footer">
              <Button variant="default" onClick={onClose}>
                Cancel
              </Button>
              <Button
                disabled={disabled || !model || !preset || !id || duplicate}
                onClick={() => setPhase("columns")}
              >
                Continue to columns
              </Button>
            </Group>
          </Stack>
        </div>
        {!!model && preset && !!id && (
          <div hidden={phase !== "columns"}>
            <Stack gap="md">
              <div className="sensor-mapping-context">
                <Group justify="space-between">
                  <Text fw={600} size="sm">
                    {id} · {model}
                  </Text>
                  <Badge variant="light">{props.stream}</Badge>
                  <Button variant="subtle" size="compact-xs" onClick={() => setPhase("sensor")}>
                    Edit sensor
                  </Button>
                </Group>
                <Text size="xs" c="dimmed" mt={6}>
                  Applies from {at.replace("T", " ")} · {context.timezone}
                </Text>
                {link === "__new__" && (
                  <details className="sensor-mapping-details">
                    <summary>
                      Sensor link: {position} · system {system || "not set"}
                    </summary>
                    <div className="station-form-grid sensor-mapping-link-fields">
                      <TextInput
                        label="Sensor link ID"
                        value={linkId}
                        placeholder={suggestedId}
                        onChange={(event) => setLinkId(event.currentTarget.value)}
                      />
                      <Autocomplete
                        label="EC system"
                        data={context.references?.systems ?? []}
                        value={system}
                        onChange={setSystem}
                      />
                    </div>
                    <Text size="xs" c="dimmed" mt="xs">
                      Enter height and mounting details in Station.
                    </Text>
                  </details>
                )}
              </div>
              <Assignments
                key={`${choice}:${model}:${preset.id}:${link}`}
                {...props}
                preset={preset}
                sensor={sensor}
                position={position}
                placement={{ ...(system.trim() ? { system: system.trim() } : {}) }}
              />
            </Stack>
          </div>
        )}
      </Stack>
    </Modal>
  );
}

function Assignments({
  context,
  at,
  stream,
  columns,
  evidence,
  safeUnits,
  disabled,
  onClose,
  onApply,
  preset,
  sensor,
  position,
  placement,
}: Props & {
  preset: SensorPreset;
  sensor: RecordValue;
  position: string;
  placement: RecordValue;
}) {
  const [rows, setRows] = useState(() =>
    suggestSensorColumns(preset, columns, context, at, stream, position, evidence, safeUnits),
  );
  const [error, setError] = useState("");
  const [unitSearch, setUnitSearch] = useState<string | null>(null);
  const nextKey = useRef(0);
  const update = (key: string, patch: Partial<SensorMeasurement>) =>
    setRows((old) => old.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  const roles = context.schema.$defs?.VariableUpdate?.properties?.role;
  const rawRoles =
    roles?.enum ??
    roles?.anyOf?.find((branch) => branch.enum)?.enum ??
    context.schema["x-catalogs"]?.roles ??
    [];
  const measurements = (Array.isArray(rawRoles) ? rawRoles.map(String) : []).flatMap((role) =>
    role === "gas"
      ? ["co2", "h2o", "ch4", "n2o"].map((species) => ({
          value: `gas:${species}`,
          label: species.toUpperCase(),
        }))
      : [{ value: role, label: roleLabel(role) }],
  );
  const issue = sensorMappingIssue(rows, context, evidence);
  const count = rows.filter((row) => row.column).length;
  const available = columns.filter((column) =>
    availableSensorColumn(context, at, stream, position, column),
  );
  return (
    <>
      <Group justify="space-between">
        <Title order={3} size="h4">
          Link columns
        </Title>
        <Text size="sm" c="dimmed">
          {count} selected
        </Text>
      </Group>
      <Text size="xs" c="dimmed">
        Review suggested columns and units. File headers and saved mappings take priority.
      </Text>
      {!safeUnits && (
        <Alert color="orange">
          Header review has unresolved files. Review each selected column's units before applying.
        </Alert>
      )}
      <div className="sensor-mapping-rows">
        {rows.map((row) => {
          const unitOptions = unitsFor(context.schema, { role: row.role, quantity: row.quantity });
          const prior = Object.values(effectiveState(context.values, at).variables).find(
            (value) => value.stream === stream && value.column === row.column,
          );
          return (
            <div
              key={row.key}
              className="sensor-mapping-row"
              data-testid={`sensor-mapping-${row.key}`}
            >
              <div className="sensor-mapping-row-fields">
                <Select
                  label="Measurement"
                  aria-label={`Measurement ${row.key}`}
                  data={measurements}
                  searchable
                  allowDeselect={false}
                  value={
                    row.role === "gas" && row.species ? `gas:${row.species}` : row.role || null
                  }
                  disabled={!!prior}
                  onChange={(value) => {
                    const [role = "", species = ""] = (value ?? "").split(":");
                    const units =
                      unitsFor(context.schema, { role }).defaultUnit ??
                      (role.startsWith("wind_")
                        ? "m s-1"
                        : role === "sonic_temperature"
                          ? "degC"
                          : "");
                    const next = {
                      ...row,
                      role,
                      species,
                      quantity: "",
                      units,
                      suggestedUnits: units,
                      unitSource:
                        role === "diagnostic"
                          ? NO_UNITS
                          : units
                            ? "Suggested default"
                            : "Choose units",
                    };
                    update(
                      row.key,
                      row.column
                        ? bindSensorColumn(
                            next,
                            row.column,
                            context,
                            at,
                            stream,
                            evidence[row.column],
                            safeUnits,
                          )
                        : next,
                    );
                  }}
                />
                <Select
                  label="Source column"
                  aria-label={`Column for ${title(row) || row.key}`}
                  data={available.filter(
                    (column) =>
                      column === row.column ||
                      !rows.some((other) => other.key !== row.key && other.column === column),
                  )}
                  value={row.column || null}
                  placeholder="Leave unassigned"
                  searchable
                  clearable
                  onChange={(value) =>
                    update(
                      row.key,
                      bindSensorColumn(
                        row,
                        value ?? "",
                        context,
                        at,
                        stream,
                        evidence[value ?? ""],
                        safeUnits,
                      ),
                    )
                  }
                />
                <Autocomplete
                  label="Source units"
                  aria-label={`Units for ${title(row) || row.key}`}
                  description={row.unitSource}
                  inputWrapperOrder={["label", "input", "description", "error"]}
                  data={unitOptions.choices}
                  filter={({ options, search }) => {
                    const matches = options.filter(
                      (option) =>
                        "label" in option &&
                        option.label.toLowerCase().includes(search.toLowerCase()),
                    );
                    return unitSearch === row.key && matches.length ? matches : options;
                  }}
                  value={row.units}
                  disabled={row.role === "diagnostic"}
                  onFocus={() => setUnitSearch(null)}
                  onClick={() => setUnitSearch(null)}
                  onChange={(units) => {
                    setUnitSearch(row.key);
                    update(row.key, { units, unitSource: "Chosen units" });
                  }}
                />
                <ActionIcon
                  className="sensor-mapping-remove"
                  variant="subtle"
                  color="gray"
                  aria-label={`Remove ${title(row) || "measurement"}`}
                  onClick={() => setRows((old) => old.filter((item) => item.key !== row.key))}
                >
                  <span aria-hidden="true">×</span>
                </ActionIcon>
              </div>
              {row.role === "gas" && (
                <Select
                  label={`Quantity for ${title(row)}`}
                  description="Wet mole fraction and dry mixing ratio are different quantities."
                  data={quantities}
                  value={row.quantity || null}
                  allowDeselect={false}
                  required={!!row.column}
                  disabled={!!prior}
                  onChange={(quantity) =>
                    update(row.key, {
                      quantity: quantity ?? "",
                      units: "",
                      suggestedUnits: "",
                      unitSource: "Choose units",
                    })
                  }
                />
              )}
            </div>
          );
        })}
      </div>
      <Button
        variant="subtle"
        size="sm"
        onClick={() =>
          setRows((old) => [
            ...old,
            {
              key: `extra-${nextKey.current++}`,
              role: "",
              species: "",
              quantity: "",
              units: "",
              suggestedUnits: "",
              column: "",
              unitSource: "Choose units",
            },
          ])
        }
      >
        Add measurement
      </Button>
      {error && (
        <Alert color="red" role="alert">
          {error}
        </Alert>
      )}
      <div className="modal-footer">
        <Group justify="space-between" align="center">
          <Text size="xs" c="dimmed" style={{ flex: 1 }}>
            {issue ||
              `${count} measurements will be linked to ${text(sensor.id)}. Save configuration to keep them.`}
          </Text>
          <Group>
            <Button variant="default" onClick={onClose}>
              Cancel
            </Button>
            <Button
              disabled={disabled || !!issue}
              onClick={() => {
                try {
                  onApply(
                    applySensorMappings(
                      context,
                      at,
                      stream,
                      sensor,
                      position,
                      placement,
                      rows,
                      evidence,
                    ),
                  );
                } catch (caught) {
                  setError(String(caught instanceof Error ? caught.message : caught));
                }
              }}
            >
              Apply sensor mapping
            </Button>
          </Group>
        </Group>
      </div>
    </>
  );
}
