// SPDX-License-Identifier: AGPL-3.0-or-later
import { Alert, Button, Group, Modal, Select, Stack, Text, TextInput } from "@mantine/core";
import { useState } from "react";
import { t } from "../i18n";
import { Field, type FormContext, label, object, type Value } from "./SchemaForm";
import { type RecordValue, records, text } from "./stationState";
export function CustomModelDialog({
  context,
  seed = {},
  onClose,
  onApply,
}: {
  context: FormContext;
  seed?: RecordValue;
  onClose: () => void;
  onApply: (model: RecordValue) => void;
}) {
  const [draft, setDraft] = useState<RecordValue>({ ...seed, id: "" });
  const [error, setError] = useState("");
  const schema = context.schema.$defs?.InstrumentModel;
  const builtins = object(context.schema["x-catalogs"]?.instrument_models as Value);
  const base = object(builtins[text(draft.base)] as Value);
  const kind = text(base.kind || draft.kind);
  const pathType = text(base.path_type || draft.path_type);
  const set = (key: string, value: Value) =>
    setDraft((d) => {
      const next = { ...d, [key]: value };
      if (key === "base" && value) {
        const selected = object(builtins[text(value)]);
        if (selected.kind) delete next.kind;
        if (selected.path_type) delete next.path_type;
      }
      return next;
    });
  const fields = (names: string[]) =>
    names.map((name) => (
      <Field
        key={name}
        raw={schema?.properties?.[name] ?? {}}
        value={draft[name]}
        name={name}
        path={`custom-model.${name}`}
        context={context}
        onChange={(v) => set(name, v)}
      />
    ));
  return (
    <Modal opened onClose={onClose} title={t("model.define")} size="lg">
      <Stack gap="lg">
        <Text size="sm" c="dimmed">
          {t("model.defineHelp")}
        </Text>
        {error && (
          <Alert color="red" role="alert">
            {error}
          </Alert>
        )}
        <TextInput
          required
          label={t("model.id")}
          value={text(draft.id)}
          onChange={(e) => set("id", e.currentTarget.value)}
        />
        <Select
          label={t("model.base")}
          description={t("model.inheritance")}
          searchable
          clearable
          allowDeselect={false}
          value={text(draft.base) || null}
          data={Object.keys(builtins)}
          onChange={(v) => set("base", v)}
        />
        <div className="station-form-grid">
          {base.kind ? (
            <TextInput
              label={t("station.sensorType")}
              value={label(kind)}
              readOnly
              description={t("model.fixedByBase", { id: text(draft.base) })}
            />
          ) : (
            fields(["kind"])
          )}
          {kind === "gas_analyzer" &&
            (base.path_type ? (
              <TextInput
                label={t("model.path")}
                value={t(pathType === "closed" ? "sensor.closed" : "sensor.open")}
                readOnly
                description={t("model.fixedByBase", { id: text(draft.base) })}
              />
            ) : (
              fields(["path_type"])
            ))}
        </div>
        {kind && (
          <Text size="xs" c="dimmed">
            {t("model.effective", {
              kind: label(kind),
              path: pathType || "—",
            })}
          </Text>
        )}
        <div className="sensor-configuration-panel">
          <Text fw={550} size="sm" mb="md">
            {t("model.response")}
          </Text>
          <div className="station-form-grid">
            {fields([
              "path_length_vertical_m",
              ...(kind === "gas_analyzer"
                ? ["path_length_horizontal_m", "time_constant_s"]
                : ["time_constant_hz"]),
              "output_rate_hz",
            ])}
          </div>
        </div>
        <details className="sensor-advanced">
          <summary>{t("model.advanced")}</summary>
          <Stack mt="md">
            {fields([
              "firm",
              "diagnostics",
              "diagnostic_ok_codes",
              ...(kind === "sonic"
                ? [
                    "frame",
                    "north_adjust_deg",
                    "cross_wind_on_board",
                    "cross_wind_default",
                    "cross_wind_angle_deg",
                    "angle_of_attack",
                    "gas_head",
                  ]
                : []),
            ])}
          </Stack>
        </details>
        {fields(["note"])}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t("new.cancel")}
          </Button>
          <Button
            onClick={() => {
              const id = text(draft.id).trim();
              if (!id || !kind) {
                setError(t("model.required"));
                return;
              }
              if (
                id in builtins ||
                records(context.values.instrument_models).some((m) => m.id === id)
              ) {
                setError(t("model.duplicate"));
                return;
              }
              const definition: RecordValue = { ...draft, id, kind };
              if (base.path_type) delete definition.path_type;
              onApply(definition);
            }}
          >
            {t("model.add")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
