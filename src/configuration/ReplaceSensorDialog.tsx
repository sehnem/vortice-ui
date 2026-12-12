// SPDX-License-Identifier: AGPL-3.0-or-later
import { Alert, Button, Group, Modal, Select, Stack, Text, TextInput } from "@mantine/core";
import { useState } from "react";
import { t } from "../i18n";
import { DateField } from "./DateField";
import { modelCatalog, modelOptions } from "./models";
import { Field, type FormContext, object, type Value } from "./SchemaForm";
import { TubeFields } from "./SensorSettings";
import {
  dateKey,
  effectiveState,
  type RecordValue,
  records,
  replaceAt,
  text,
  uniqueId,
} from "./stationState";

const NEW = "__new__";

/** Swaps one sensor for another at a date: the new one takes its position, so the
 *  column mappings stay and earlier data keeps the old sensor. */
export function ReplaceSensorDialog({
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
  onApply: (values: RecordValue, replacement: string) => void;
}) {
  const [at, setAt] = useState("");
  const state = effectiveState(context.values, at || undefined);
  const original = object(state.equipment[unit]);
  const models = modelCatalog(context);
  const kind = text(original.kind);
  const equipment = records(context.values.equipment);
  const occupied = new Set(Object.values(state.positions).map((p) => text(p.unit)));
  const spares = equipment.filter(
    (u) => u.kind === kind && u.id !== unit && !occupied.has(text(u.id)),
  );
  const [choice, setChoice] = useState(NEW);
  const spare = spares.find((u) => u.id === choice);
  const [newModel, setNewModel] = useState(text(original.model));
  const [typedId, setTypedId] = useState<string | null>(null);
  const [serial, setSerial] = useState("");
  const model = spare ? text(spare.model) : newModel;
  const id =
    typedId ??
    uniqueId(
      model,
      equipment.map((u) => text(u.id)),
    );
  const mounted = Object.entries(state.positions).filter(([, p]) => p.unit === unit);
  const current = mounted[0]?.[1] ?? {};
  const [edits, setEdits] = useState<RecordValue>({});
  const placement = { ...current, ...edits };
  const closed = models[model]?.path_type === "closed";
  const tube = object(edits.tube ?? current.tube);
  const [error, setError] = useState("");
  const geometry = [
    "height_m",
    ...(kind === "sonic" ? ["north_offset_deg", "north_reference"] : []),
  ];

  const apply = () => {
    if (!at || !model || (!spare && !id.trim())) {
      setError(t("replace.required"));
      return;
    }
    if (!mounted.length) {
      setError(t("replace.notInstalled", { id: unit }));
      return;
    }
    const installedThen = records(context.values.log).some(
      (e) =>
        e.at &&
        dateKey(text(e.at)) === dateKey(at) &&
        Object.values(object(e.positions)).some((p) => object(p as Value).unit === unit),
    );
    if (installedThen) {
      setError(t("replace.installedThen", { id: unit }));
      return;
    }
    if (!spare && equipment.some((u) => u.id === id.trim())) {
      setError(t("station.duplicateId"));
      return;
    }
    if (closed && ["length_m", "diameter_m", "flow_rate_lpm"].some((k) => tube[k] == null)) {
      setError(t("replace.tube"));
      return;
    }
    const replacement = spare ? text(spare.id) : id.trim();
    const values = spare
      ? context.values
      : {
          ...context.values,
          equipment: [
            ...equipment,
            {
              id: replacement,
              kind,
              model,
              ...(serial.trim() ? { serial: serial.trim() } : {}),
              ...(model === original.model && original.sonic ? { sonic: original.sonic } : {}),
            },
          ],
        };
    const same = model === original.model;
    onApply(
      replaceAt(
        values,
        at,
        Object.fromEntries(
          mounted.map(([name, position]) => [
            name,
            {
              ...position,
              ...edits,
              unit: replacement,
              tube: closed ? tube : null,
              lag_window: same ? (position.lag_window ?? null) : null,
            },
          ]),
        ),
      ),
      replacement,
    );
  };

  return (
    <Modal opened onClose={onClose} title={t("replace.title", { id: unit })} size="lg">
      <Stack>
        <Text size="sm" c="dimmed">
          {t("replace.help", { id: unit })}
        </Text>
        <DateField value={at} onChange={setAt} context={context} />
        {spares.length > 0 && (
          <Select
            label={t("replace.with")}
            allowDeselect={false}
            value={choice}
            onChange={(v) => setChoice(v ?? NEW)}
            data={[
              { value: NEW, label: t("replace.new") },
              ...spares.map((u) => ({
                value: text(u.id),
                label: `${text(u.id)} · ${text(u.model)}`,
              })),
            ]}
          />
        )}
        <div className="station-form-grid">
          {!spare && (
            <>
              <Select
                label={t("station.model")}
                required
                searchable
                allowDeselect={false}
                data={modelOptions(
                  Object.fromEntries(Object.entries(models).filter(([, m]) => m.kind === kind)),
                )}
                value={newModel || null}
                onChange={(v) => setNewModel(v ?? "")}
              />
              <TextInput
                label={t("station.sensorId")}
                required
                value={id}
                onChange={(e) => setTypedId(e.currentTarget.value)}
                data-testid="replacement-id"
              />
              <TextInput
                label={t("station.serial")}
                value={serial}
                onChange={(e) => setSerial(e.currentTarget.value)}
              />
            </>
          )}
          {geometry.map((name) => (
            <Field
              key={name}
              raw={context.schema.$defs?.PositionUpdate?.properties?.[name] ?? {}}
              name={name}
              path={`replacement.${name}`}
              value={placement[name]}
              context={context}
              onChange={(v) => setEdits((old) => ({ ...old, [name]: v }))}
            />
          ))}
        </div>
        {closed && (
          <TubeFields tube={tube} onChange={(v) => setEdits((old) => ({ ...old, tube: v }))} />
        )}
        <Text size="xs" c="dimmed">
          {t("replace.columns")}
        </Text>
        {error && (
          <Alert color="red" role="alert">
            {error}
          </Alert>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t("new.cancel")}
          </Button>
          <Button disabled={disabled || !mounted.length} onClick={apply}>
            {t("replace.action")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
