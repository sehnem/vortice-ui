// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Group,
  Modal,
  Select,
  Stack,
  Stepper,
  Text,
  TextInput,
} from "@mantine/core";
import { useState } from "react";
import { t } from "../i18n";
import { Icon } from "../ui";
import { CustomModelDialog } from "./CustomModelDialog";
import { sameMapping } from "./columnMapping";
import { DateField } from "./DateField";
import { measurementName, withMeasurementName } from "./measurementNames";
import { modelCatalog } from "./models";
import { Field, type FormContext, label, object, type Schema, type Value } from "./SchemaForm";
import { SamplingSettings, SonicSettings } from "./SensorSettings";
import {
  appendChange,
  effectiveState,
  type RecordValue,
  records,
  text,
  uniqueId,
} from "./stationState";

export function schemaProperty(context: FormContext, definition: string, name: string): Schema {
  return context.schema.$defs?.[definition]?.properties?.[name] ?? {};
}

export function SensorGlyph({ kind }: { kind: string }) {
  return (
    <span className={`sensor-glyph ${kind === "sonic" ? "sensor-sonic" : ""}`}>
      <Icon name={kind === "sonic" ? "wind" : "sensor"} size={21} />
    </span>
  );
}

function UnitsField({
  draft,
  onChange,
  context,
}: {
  draft: RecordValue;
  onChange: (v: Value) => void;
  context: FormContext;
}) {
  return (
    <Field
      raw={schemaProperty(context, "VariableUpdate", "units")}
      value={draft.units}
      name="units"
      path="draft.units"
      context={{ ...context, values: { ...context.values, draft } }}
      onChange={onChange}
    />
  );
}

export function SensorDialog({
  context,
  existing,
  disabled,
  onClose,
  onApply,
}: {
  context: FormContext;
  existing?: string;
  disabled: boolean;
  onClose: () => void;
  onApply: (v: RecordValue) => void;
}) {
  const original = records(context.values.equipment).find((e) => e.id === existing);
  const [draft, setDraft] = useState<RecordValue>(
    original ? { ...original } : { id: "", kind: "", model: "" },
  );
  const [step, setStep] = useState(0);
  const [install, setInstall] = useState(true);
  const [typedId, setTypedId] = useState(!!original);
  const [at, setAt] = useState("");
  const [position, setPosition] = useState("");
  const [placement, setPlacement] = useState<RecordValue>({});
  const [error, setError] = useState("");
  const [customModels, setCustomModels] = useState(records(context.values.instrument_models));
  const [defining, setDefining] = useState<RecordValue | null>(null);
  const models = modelCatalog(context, customModels);
  const localContext = {
    ...context,
    values: { ...context.values, instrument_models: customModels },
  };
  const customIds = new Set(customModels.map((m) => text(m.id)));
  const groups = new Map<string, string[]>();
  for (const [id, model] of Object.entries(models)) {
    if (existing && model.kind !== draft.kind) continue;
    const group = `${t(customIds.has(id) ? "model.custom" : "model.supported")} · ${model.path_type ? t(model.path_type === "closed" ? "sensor.closed" : "sensor.open") : label(text(model.kind))}`;
    groups.set(group, [...(groups.get(group) ?? []), id]);
  }
  const modelOptions = [...groups].map(([group, items]) => ({ group, items }));
  if (draft.model && !Object.keys(models).includes(text(draft.model)))
    modelOptions.push({ group: t("model.current"), items: [text(draft.model)] });
  const set = (key: string, v: Value) => setDraft((d) => ({ ...d, [key]: v }));
  const choose = (model: string | null, kind: Value) =>
    setDraft((d) => ({
      ...d,
      model,
      kind: kind ?? d.kind ?? null,
      id:
        typedId || !model
          ? (d.id ?? "")
          : uniqueId(
              model,
              records(context.values.equipment).map((e) => text(e.id)),
            ),
    }));
  const check = () => {
    if (!text(draft.id).trim() || !draft.kind || !draft.model) {
      setError(t("station.identityRequired"));
      return false;
    }
    if (
      !existing &&
      records(context.values.equipment).some((e) => e.id === text(draft.id).trim())
    ) {
      setError(t("station.duplicateId"));
      return false;
    }
    setError("");
    return true;
  };
  const apply = () => {
    if (!check()) return;
    if (install && (!at || !position.trim())) {
      setError(t("station.installRequired"));
      return;
    }
    if (install && effectiveState(context.values, at).positions[position.trim()]) {
      setError(t("station.positionExists"));
      return;
    }
    let next = {
      ...context.values,
      instrument_models: customModels,
      equipment: original
        ? records(context.values.equipment).map((e) => (e.id === existing ? draft : e))
        : [...records(context.values.equipment), { ...draft, id: text(draft.id).trim() }],
    };
    if (install)
      next = appendChange(next, at, {
        positions: { [position.trim()]: { ...placement, unit: text(draft.id).trim() } },
      }) as typeof next;
    onApply(next);
  };
  return (
    <>
      <Modal
        opened
        onClose={onClose}
        title={t(existing ? "station.editSensor" : "station.addSensor")}
        size="lg"
      >
        <Stack gap="lg">
          {!existing && (
            <Stepper active={step} size="sm">
              <Stepper.Step label={t("station.instrument")} />
              <Stepper.Step label={t("station.installation")} />
            </Stepper>
          )}
          {error && (
            <Alert color="red" role="alert">
              {error}
            </Alert>
          )}
          {(step === 0 || existing) && (
            <>
              <div className="station-form-grid">
                <Select
                  label={t("station.model")}
                  required
                  searchable
                  allowDeselect={false}
                  data={modelOptions}
                  value={text(draft.model) || null}
                  onChange={(v) => choose(v, object(models[v ?? ""] as Value).kind ?? null)}
                  description={t("station.modelHelp")}
                />
                <TextInput
                  label={t("station.sensorId")}
                  required
                  value={text(draft.id)}
                  disabled={!!existing}
                  description={t("station.sensorIdHelp")}
                  onChange={(e) => {
                    setTypedId(true);
                    set("id", e.currentTarget.value);
                  }}
                  data-testid="sensor-id"
                />
                <TextInput
                  label={t("station.serial")}
                  value={text(draft.serial)}
                  onChange={(e) => set("serial", e.currentTarget.value || null)}
                />
              </div>
              <Group justify="space-between">
                {draft.model ? (
                  <Badge color="gray">
                    {models[text(draft.model)]?.path_type
                      ? t(
                          models[text(draft.model)]?.path_type === "closed"
                            ? "sensor.closed"
                            : "sensor.open",
                        )
                      : label(text(draft.kind))}
                  </Badge>
                ) : (
                  <span />
                )}
                <Group gap="xs">
                  <Button variant="subtle" size="compact-xs" onClick={() => setDefining({})}>
                    {t("model.define")}
                  </Button>
                  {draft.model && (
                    <Button
                      variant="default"
                      size="compact-xs"
                      onClick={() => {
                        const previous = customModels.find((m) => m.id === draft.model);
                        setDefining(previous ?? { base: draft.model ?? null });
                      }}
                    >
                      {t("model.customize")}
                    </Button>
                  )}
                </Group>
              </Group>
              {draft.kind === "sonic" && (
                <SonicSettings
                  context={localContext}
                  value={draft.sonic}
                  onChange={(v) => set("sonic", v)}
                />
              )}
              <details className="sensor-advanced">
                <summary>{t("station.ownerNotes")}</summary>
                <Stack mt="md">
                  <div className="station-form-grid">
                    <TextInput
                      label={t("station.owner")}
                      value={text(draft.owner)}
                      onChange={(e) => set("owner", e.currentTarget.value || null)}
                    />
                    <TextInput
                      label={t("station.firmware")}
                      value={text(draft.firmware)}
                      onChange={(e) => set("firmware", e.currentTarget.value || null)}
                    />
                  </div>
                  <Field
                    raw={schemaProperty(context, "Equipment", "notes")}
                    name="notes"
                    path="sensor.notes"
                    value={draft.notes}
                    context={context}
                    onChange={(v) => set("notes", v)}
                  />
                </Stack>
              </details>
              {existing && (
                <details className="sensor-advanced">
                  <summary>{t("station.instrumentSettings")}</summary>
                  <Stack mt="md">
                    {["properties", "attachments"].map((name) => (
                      <Field
                        key={name}
                        raw={schemaProperty(context, "Equipment", name)}
                        name={name}
                        path={`sensor.${name}`}
                        value={draft[name]}
                        context={context}
                        onChange={(v) => set(name, v)}
                      />
                    ))}
                  </Stack>
                </details>
              )}
            </>
          )}
          {step === 1 && !existing && (
            <>
              <div className="sensor-wizard-summary">
                <SensorGlyph kind={text(draft.kind)} />
                <div>
                  <Text fw={550}>{text(draft.id)}</Text>
                  <Text size="sm" c="dimmed">
                    {text(draft.model)} · {text(draft.serial) || t("station.noSerial")}
                  </Text>
                </div>
              </div>
              <Checkbox
                label={t("station.installNow")}
                description={t("station.installNowHelp")}
                checked={install}
                onChange={(e) => setInstall(e.currentTarget.checked)}
              />
              {install && (
                <PlacementFields
                  context={context}
                  at={at}
                  setAt={setAt}
                  position={position}
                  setPosition={setPosition}
                  placement={placement}
                  setPlacement={setPlacement}
                  kind={text(draft.kind)}
                  pathType={text(models[text(draft.model)]?.path_type)}
                />
              )}
            </>
          )}
          <Group justify="space-between" className="sensor-dialog-footer">
            <Button variant="subtle" color="gray" onClick={onClose}>
              {t("new.cancel")}
            </Button>
            <Group>
              {step === 1 && !existing && (
                <Button variant="default" onClick={() => setStep(0)}>
                  {t("station.back")}
                </Button>
              )}
              {step === 0 && !existing ? (
                <Button
                  onClick={() => {
                    if (!check()) return;
                    if (!position)
                      setPosition(
                        uniqueId(
                          text(draft.id),
                          Object.keys(effectiveState(context.values).positions),
                        ),
                      );
                    setStep(1);
                  }}
                >
                  {t("station.continue")}
                </Button>
              ) : (
                <Button disabled={disabled} onClick={apply}>
                  {t(existing ? "station.applySensor" : "station.addSensor")}
                </Button>
              )}
            </Group>
          </Group>
        </Stack>
      </Modal>
      {defining && (
        <CustomModelDialog
          context={localContext}
          seed={defining}
          onClose={() => setDefining(null)}
          onApply={(model) => {
            setCustomModels((old) => [...old, model]);
            const resolved = {
              ...models[text(model.base)],
              ...Object.fromEntries(Object.entries(model).filter(([, v]) => v !== null)),
            };
            choose(text(model.id) || null, resolved.kind ?? null);
            setDefining(null);
          }}
        />
      )}
    </>
  );
}

function PlacementFields({
  context,
  at,
  setAt,
  position,
  setPosition,
  placement,
  setPlacement,
  kind,
  pathType = "",
}: {
  pathType?: string;
  context: FormContext;
  at: string;
  setAt: (s: string) => void;
  position: string;
  setPosition: (s: string) => void;
  placement: RecordValue;
  setPlacement: (v: RecordValue) => void;
  kind: string;
}) {
  return (
    <Stack>
      <DateField value={at} onChange={setAt} context={context} />
      <div className="station-form-grid">
        <TextInput
          label={t("station.positionId")}
          value={position}
          onChange={(e) => setPosition(e.currentTarget.value)}
          required
        />
        {[
          "system",
          "height_m",
          ...(kind === "sonic" ? ["north_offset_deg", "north_reference"] : []),
        ].map((name) => (
          <Field
            key={name}
            raw={schemaProperty(context, "PositionUpdate", name)}
            name={name}
            path={`placement.${name}`}
            value={placement[name]}
            onChange={(v) => setPlacement({ ...placement, [name]: v })}
            context={context}
          />
        ))}
      </div>
      {kind === "gas_analyzer" && (
        <SamplingSettings
          context={context}
          placement={placement}
          onChange={setPlacement}
          pathType={pathType}
        />
      )}
      <details className="sensor-advanced">
        <summary>{t("station.geometry")}</summary>
        <Stack mt="md">
          {[
            "depth_m",
            "separation_m",
            "mast_azimuth_deg",
            ...(kind === "gas_analyzer" ? [] : ["tube", "lag_window"]),
            "from_data",
          ].map((name) => (
            <Field
              key={name}
              raw={schemaProperty(context, "PositionUpdate", name)}
              value={placement[name]}
              name={name}
              path={`placement.${name}`}
              context={context}
              onChange={(v) => setPlacement({ ...placement, [name]: v })}
            />
          ))}
        </Stack>
      </details>
    </Stack>
  );
}
export function InstallationDialog({
  context,
  unit,
  disabled,
  onClose,
  onApply,
}: {
  context: FormContext;
  unit: string;
  disabled: boolean;
  onClose: () => void;
  onApply: (v: RecordValue) => void;
}) {
  const [at, setAt] = useState("");
  const existingPositions = Object.entries(effectiveState(context.values).positions).filter(
    ([, p]) => p.unit === unit,
  );
  const [position, setPosition] = useState(
    existingPositions.length === 1 ? (existingPositions[0]?.[0] ?? "") : "",
  );
  const [placement, setPlacement] = useState<RecordValue>(
    existingPositions.length === 1 ? { ...existingPositions[0]?.[1] } : {},
  );
  const [error, setError] = useState("");
  const state = effectiveState(context.values, at || undefined);
  return (
    <Modal
      opened
      onClose={onClose}
      title={t(existingPositions.length ? "station.mountingTitle" : "station.installTitle", {
        id: unit,
      })}
      size="lg"
    >
      <Stack>
        <Text size="sm" c="dimmed">
          {t("station.installHelp")}
        </Text>
        {error && <Alert color="red">{error}</Alert>}
        <PlacementFields
          context={context}
          at={at}
          setAt={setAt}
          position={position}
          setPosition={setPosition}
          placement={placement}
          setPlacement={setPlacement}
          kind={text(state.equipment[unit]?.kind)}
          pathType={text(modelCatalog(context)[text(state.equipment[unit]?.model)]?.path_type)}
        />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t("new.cancel")}
          </Button>
          <Button
            disabled={disabled}
            onClick={() => {
              if (!at || !position.trim()) {
                setError(t("station.installRequired"));
                return;
              }
              const previous = state.positions[position.trim()];
              if (previous?.unit && previous.unit !== unit) {
                setError(t("station.positionOccupied"));
                return;
              }
              onApply(
                appendChange(context.values, at, {
                  positions: { [position.trim()]: { ...placement, unit } },
                }),
              );
            }}
          >
            {t(existingPositions.length ? "station.changeMounting" : "station.installSensor")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
export function MeasurementDialog({
  context,
  mapping,
  disabled,
  onClose,
  onApply,
}: {
  context: FormContext;
  mapping: { id?: string; position?: string };
  disabled: boolean;
  onClose: () => void;
  onApply: (v: RecordValue) => void;
}) {
  const initial = effectiveState(context.values).variables[mapping.id ?? ""];
  const streams = records(context.values.streams);
  const [draft, setDraft] = useState<RecordValue>(
    initial
      ? { ...initial }
      : {
          position: mapping.position ?? null,
          // The only stream there is needs no choosing.
          ...(streams.length === 1 ? { stream: streams[0]?.id ?? null } : {}),
        },
  );
  const [id, setId] = useState(mapping.id ?? "");
  const [displayName, setDisplayName] = useState(
    text(object(context.values.variable_names)[mapping.id ?? ""]),
  );
  const [at, setAt] = useState("");
  const [error, setError] = useState("");
  const state = effectiveState(context.values, at || undefined);
  const set = (name: string, value: Value) => setDraft((d) => ({ ...d, [name]: value }));
  const required = ["stream", "column", "position", "role"];
  const fields = (names: string[]) =>
    names.map((name) =>
      name === "units" ? (
        <UnitsField key={name} draft={draft} onChange={(v) => set("units", v)} context={context} />
      ) : (
        <Field
          key={name}
          raw={
            // The schema's description of a role lists internal codes; the options name them.
            name === "role"
              ? { ...schemaProperty(context, "VariableUpdate", name), description: undefined }
              : schemaProperty(context, "VariableUpdate", name)
          }
          value={draft[name]}
          name={name}
          path={`draft.${name}`}
          required={required.includes(name)}
          onChange={(v) => set(name, v)}
          context={{ ...context, values: { ...context.values, draft } }}
        />
      ),
    );
  const apply = () => {
    if (mapping.id && sameMapping(initial, draft)) {
      onApply(withMeasurementName(context.values, mapping.id, displayName));
      return;
    }
    if (
      !at ||
      !id.trim() ||
      required.some((k) => !draft[k]) ||
      (draft.role === "gas" && (!draft.species || !draft.quantity))
    ) {
      setError(t("station.mappingRequired"));
      return;
    }
    const dim = context.schema["x-catalogs"]?.role_dimensions?.[text(draft.role)];
    if (dim && !draft.units) {
      setError(t("station.unitsRequired"));
      return;
    }
    if (!mapping.id && state.variables[id.trim()]) {
      setError(t("station.duplicateMeasurement"));
      return;
    }
    if (!state.positions[text(draft.position)]) {
      setError(t("station.positionAtDate"));
      return;
    }
    onApply(
      withMeasurementName(
        appendChange(context.values, at, { variables: { [id.trim()]: draft } }, "program_change"),
        id.trim(),
        displayName,
      ),
    );
  };
  return (
    <Modal
      opened
      onClose={onClose}
      title={t(mapping.id ? "station.editMeasurementTitle" : "station.addMeasurement")}
      size="lg"
    >
      <Stack gap="lg">
        {error && (
          <Alert color="red" role="alert">
            {error}
          </Alert>
        )}
        <DateField
          value={at}
          onChange={setAt}
          context={context}
          required={!mapping.id || !sameMapping(initial, draft)}
        />
        {mapping.id && (
          <Text size="xs" c="dimmed">
            {t("measurement.dateHelp")}
          </Text>
        )}
        <TextInput
          label={t("station.measurementId")}
          description={t("measurement.idHelp")}
          value={id}
          disabled={!!mapping.id}
          onChange={(e) => setId(e.currentTarget.value)}
          required
        />
        <TextInput
          label={t("measurement.name")}
          description={t("measurement.nameHelp")}
          placeholder={measurementName(id, draft, {})}
          value={displayName}
          onChange={(e) => setDisplayName(e.currentTarget.value)}
        />
        <div className="station-form-grid">
          {fields([
            "position",
            ...(streams.length === 1 && draft.stream === streams[0]?.id ? [] : ["stream"]),
            "column",
            "role",
          ])}
        </div>
        {draft.role === "gas" && (
          <div className="station-form-grid">{fields(["species", "quantity"])}</div>
        )}
        {fields(["units"])}
        <details className="sensor-advanced">
          <summary>{t("station.measurementOptions")}</summary>
          <Stack mt="md">
            {fields(["aggregate", "scale", "reference_gas", "reference_scale"])}
          </Stack>
        </details>
        <Text size="xs" c="dimmed">
          {t("station.mappingHelp")}
        </Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t("new.cancel")}
          </Button>
          <Button disabled={disabled} onClick={apply}>
            {t(mapping.id ? "station.applyMapping" : "station.addMeasurement")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

export function RetirementDialog({
  context,
  unit,
  onClose,
  onApply,
}: {
  context: FormContext;
  unit: string;
  onClose: () => void;
  onApply: (v: RecordValue) => void;
}) {
  const [at, setAt] = useState("");
  const [error, setError] = useState("");
  const state = effectiveState(context.values, at || undefined);
  const positions = Object.entries(state.positions)
    .filter(([, p]) => p.unit === unit)
    .map(([id]) => id);
  const variables = Object.entries(state.variables)
    .filter(([, v]) => positions.includes(text(v.position)))
    .map(([id]) => id);
  return (
    <Modal opened onClose={onClose} title={t("station.endInstallation")} size="lg">
      <Stack>
        <Text size="sm">{t("station.endHelp", { id: unit })}</Text>
        <DateField value={at} onChange={setAt} context={context} />
        <Alert color="orange">
          {t("station.endAffected", {
            positions: positions.join(", ") || "—",
            n: variables.length,
          })}
        </Alert>
        {error && <Alert color="red">{error}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t("new.cancel")}
          </Button>
          <Button
            color="red"
            onClick={() => {
              if (!at || !positions.length) {
                setError(t("station.noInstallationAtDate"));
                return;
              }
              onApply(
                appendChange(
                  context.values,
                  at,
                  {
                    remove: [
                      ...variables.map((id) => `variables.${id}`),
                      ...positions.map((id) => `positions.${id}`),
                    ],
                  },
                  "removal",
                ),
              );
            }}
          >
            {t("station.endInstallation")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
