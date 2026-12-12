// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  Alert,
  Button,
  Group,
  NumberInput,
  Select,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useEffect, useState } from "react";
import { CustomModelDialog } from "../configuration/CustomModelDialog";
import { modelCatalog, modelOptions, modelProblems } from "../configuration/models";
import { Field, type FormContext, object } from "../configuration/SchemaForm";
import { type RecordValue, records, text, uniqueId } from "../configuration/stationState";
import type { SetupDraft } from "./setupState";

/** What a person can usefully say about where a sensor is, by kind of sensor. */
const MOUNT_HELP: Record<string, string> = {
  north_reference: "Whether the reference axis above is measured from true or magnetic north.",
  separation_m: "Distance between the gas analyzer and the sonic's measuring volume.",
  tube: "The sampling tube of a closed-path analyzer.",
  lag_window:
    "Where to search for the delay between wind and gas signals. Leave unset to derive it from the setup.",
  system:
    "A system is one sonic with its gas analyzer. Give every sensor of the same set the same name; a second set takes another, such as ec2.",
  depth_m: "Depth below ground, for soil sensors.",
};

function mountFields(kind: string, pathType: string): string[] {
  if (kind === "sonic") return ["north_reference", "system"];
  if (kind === "gas_analyzer")
    return ["separation_m", ...(pathType === "closed" ? ["tube"] : []), "lag_window", "system"];
  return ["depth_m", "system"];
}

export function SetupSensors({
  context,
  draft,
  disabled,
  onChange,
  onEditingChange,
}: {
  context: FormContext;
  draft: SetupDraft;
  disabled: boolean;
  onChange: (next: SetupDraft) => void;
  onEditingChange: (editing: boolean) => void;
}) {
  const units = records(draft.values.equipment),
    models = modelCatalog(context);
  const [editing, setEditing] = useState<string | null>(units.length ? null : "");
  const [unit, setUnit] = useState<RecordValue>({});
  const [mount, setMount] = useState<RecordValue>({
    system: context.references?.systems?.[0] || "ec",
  });
  const [name, setName] = useState("");
  const [custom, setCustom] = useState(false);
  useEffect(() => onEditingChange(editing !== null), [editing, onEditingChange]);
  const model = text(unit.model),
    kind = text(models[model]?.kind);
  const needsHeight = kind === "sonic" || kind === "gas_analyzer";
  const problems = modelProblems(models, model);
  const valid =
    !!model &&
    problems.length === 0 &&
    !!name.trim() &&
    (!needsHeight || (typeof mount.height_m === "number" && mount.height_m > 0));
  const begin = (sensor?: RecordValue) => {
    setEditing(sensor ? text(sensor.id) : "");
    setUnit(sensor ? { ...sensor } : {});
    setName(sensor ? text(object(sensor.properties).display_name) || text(sensor.id) : "");
    setMount(
      sensor
        ? { ...draft.mounts[text(sensor.id)] }
        : { system: context.references?.systems?.[0] || "ec" },
    );
  };
  return (
    <Stack gap="lg">
      <div>
        <Title order={2}>Define your sensors</Title>
        <Text c="dimmed" size="sm" mt={6}>
          Start with the physical devices that recorded your measurements.
        </Text>
      </div>
      {units.length > 0 && (
        <div className="setup-sensor-list">
          {units.map((sensor) => (
            <div className="setup-sensor-item" key={text(sensor.id)}>
              <div>
                <Text fw={500}>
                  {text(object(sensor.properties).display_name) || text(sensor.id)}
                </Text>
                <Text size="sm" c="dimmed">
                  {text(sensor.model)}
                  {draft.mounts[text(sensor.id)]?.height_m != null
                    ? ` · ${draft.mounts[text(sensor.id)]?.height_m} m above ground`
                    : ""}
                </Text>
              </div>
              <Button
                variant="subtle"
                disabled={disabled || editing !== null}
                onClick={() => begin(sensor)}
              >
                Edit sensor
              </Button>
            </div>
          ))}
        </div>
      )}
      {editing !== null ? (
        <fieldset className="configuration-fields" disabled={disabled}>
          <Stack>
            <div className="setup-form-grid">
              <Select
                label="Sensor model"
                required
                searchable
                allowDeselect={false}
                placeholder="Choose the sensor model"
                data={modelOptions(models)}
                value={model || null}
                disabled={!!editing}
                onChange={(value) => {
                  setUnit({ ...unit, model: value, kind: models[value || ""]?.kind ?? null });
                  if (!name) setName(value?.toUpperCase() || "");
                }}
              />
              <TextInput
                label="Sensor name"
                required
                value={name}
                onChange={(e) => setName(e.currentTarget.value)}
              />
              <NumberInput
                label="Measured height (m)"
                description="Enter the measured mounting height; no height is assumed."
                required={needsHeight}
                min={0}
                value={typeof mount.height_m === "number" ? mount.height_m : ""}
                onChange={(v) => setMount({ ...mount, height_m: typeof v === "number" ? v : null })}
              />
              {kind === "sonic" && (
                <NumberInput
                  label="Reference axis (° clockwise from north)"
                  min={0}
                  max={360}
                  value={typeof mount.north_offset_deg === "number" ? mount.north_offset_deg : ""}
                  onChange={(v) =>
                    setMount({ ...mount, north_offset_deg: typeof v === "number" ? v : null })
                  }
                />
              )}
            </div>
            {problems.length > 0 && (
              <Alert color="orange" title="This model needs its specifications" role="alert">
                <Text size="sm">
                  Processing cannot use it yet: {problems.join("; ")}. Choose "Define a custom
                  model" below and enter the values from the manufacturer's manual; for an
                  integrated sonic, declare the analyzer head first, then a sonic model whose gas
                  head is that model, and choose the sonic model here.
                </Text>
              </Alert>
            )}
            <details>
              <summary>Serial number and mounting details</summary>
              <Stack mt="md">
                <TextInput
                  label="Serial number"
                  value={text(unit.serial)}
                  onChange={(e) => setUnit({ ...unit, serial: e.currentTarget.value || null })}
                />
                <div className="setup-form-grid">
                  {mountFields(kind, text(models[model]?.path_type)).map((key) => (
                    <Field
                      key={key}
                      raw={{
                        type: "string",
                        ...context.schema.$defs?.PositionUpdate?.properties?.[key],
                        description: MOUNT_HELP[key],
                      }}
                      value={mount[key]}
                      name={key}
                      path={`setup.mount.${key}`}
                      context={context}
                      onChange={(value) => setMount({ ...mount, [key]: value })}
                    />
                  ))}
                </div>
              </Stack>
            </details>
            <Group justify="space-between">
              <Button variant="subtle" onClick={() => setCustom(true)}>
                Define a custom model
              </Button>
              <Group>
                {units.length > 0 && (
                  <Button variant="default" onClick={() => setEditing(null)}>
                    Cancel edit
                  </Button>
                )}
                <Button
                  disabled={!valid || disabled}
                  onClick={() => {
                    const id =
                      editing ||
                      uniqueId(
                        name,
                        units.map((s) => text(s.id)),
                      );
                    const saved = {
                      ...unit,
                      id,
                      model,
                      kind: unit.kind || kind,
                      properties: { ...object(unit.properties), display_name: name.trim() },
                    };
                    const values: RecordValue = {
                      ...draft.values,
                      equipment: editing
                        ? units.map((s) => (s.id === id ? saved : s))
                        : [...units, saved],
                    };
                    const mountEdits =
                      editing && JSON.stringify(draft.mounts[id]) !== JSON.stringify(mount)
                        ? [...new Set([...(draft.mountEdits || []), id])]
                        : draft.mountEdits;
                    onChange({
                      ...draft,
                      values,
                      mountEdits,
                      mounts: { ...draft.mounts, [id]: mount },
                    });
                    setEditing(null);
                  }}
                >
                  Save sensor
                </Button>
              </Group>
            </Group>
          </Stack>
        </fieldset>
      ) : (
        <Button
          variant="default"
          disabled={disabled}
          onClick={() => begin()}
          style={{ alignSelf: "start" }}
        >
          Add another sensor
        </Button>
      )}
      {custom && (
        <CustomModelDialog
          context={context}
          onClose={() => setCustom(false)}
          onApply={(definition) => {
            onChange({
              ...draft,
              values: {
                ...draft.values,
                instrument_models: [...records(draft.values.instrument_models), definition],
              },
            });
            setCustom(false);
            setUnit({ ...unit, model: definition.id ?? null, kind: definition.kind ?? null });
            if (!name) setName(text(definition.id));
          }}
        />
      )}
    </Stack>
  );
}
