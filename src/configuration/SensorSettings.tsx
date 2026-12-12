// SPDX-License-Identifier: AGPL-3.0-or-later
import { Badge, Checkbox, Group, NumberInput, Select, Stack, Text } from "@mantine/core";
import { useState } from "react";
import { t } from "../i18n";
import { Field, type FormContext, object, type Value } from "./SchemaForm";
import { type RecordValue, text } from "./stationState";

function Length({
  value,
  onChange,
  label,
  testId,
  defaultUnit = "m",
}: {
  value: Value | undefined;
  onChange: (v: Value) => void;
  label: string;
  testId: string;
  defaultUnit?: "m" | "mm";
}) {
  const [unit, setUnit] = useState<"m" | "mm">(defaultUnit);
  const [editing, setEditing] = useState<string | number | null>(null);
  const factor = unit === "mm" ? 1000 : 1;
  const displayed = editing ?? (typeof value === "number" ? value * factor : "");
  return (
    <Group align="start" gap="xs" wrap="nowrap">
      <NumberInput
        label={label}
        data-testid={testId}
        min={0}
        style={{ flex: 1 }}
        value={displayed}
        onBlur={() => setEditing(null)}
        onChange={(v) => {
          setEditing(v);
          onChange(v === "" ? null : typeof v === "number" ? v / factor : v);
        }}
      />
      <Select
        label={t("station.units")}
        aria-label={`${label}: ${t("station.units")}`}
        w={90}
        data={["m", "mm"]}
        value={unit}
        allowDeselect={false}
        onChange={(v) => {
          setEditing(null);
          setUnit(v === "mm" ? "mm" : "m");
        }}
      />
    </Group>
  );
}
/** The sampling tube of a closed-path analyzer. */
export function TubeFields({
  tube,
  onChange,
}: {
  tube: RecordValue;
  onChange: (tube: RecordValue) => void;
}) {
  return (
    <div className="station-form-grid">
      <Length
        label={t("sensor.tubeLength")}
        value={tube.length_m}
        onChange={(v) => onChange({ ...tube, length_m: v })}
        testId="placement.tube.length_m"
      />
      <Length
        label={t("sensor.tubeDiameter")}
        value={tube.diameter_m}
        onChange={(v) => onChange({ ...tube, diameter_m: v })}
        testId="placement.tube.diameter_m"
        defaultUnit="mm"
      />
      <NumberInput
        label={t("sensor.tubeFlow")}
        min={0}
        data-testid="placement.tube.flow_rate_lpm"
        value={
          typeof tube.flow_rate_lpm === "number" || typeof tube.flow_rate_lpm === "string"
            ? tube.flow_rate_lpm
            : ""
        }
        onChange={(v) => onChange({ ...tube, flow_rate_lpm: v === "" ? null : v })}
      />
    </div>
  );
}
export function SamplingSettings({
  context,
  placement,
  onChange,
  pathType,
}: {
  context: FormContext;
  placement: RecordValue;
  onChange: (p: RecordValue) => void;
  pathType: string;
}) {
  const tube = object(placement.tube);
  const lag = object(placement.lag_window);
  return (
    <div className="sensor-configuration-panel">
      <Group justify="space-between" mb="sm">
        <Text fw={550} size="sm">
          {t("sensor.sampling")}
        </Text>
        <Badge color="gray">
          {t(
            pathType === "closed"
              ? "sensor.closed"
              : pathType === "open"
                ? "sensor.open"
                : "sensor.unknownPath",
          )}
        </Badge>
      </Group>
      <Stack gap="md">
        <Text size="xs" c="dimmed">
          {t(
            pathType === "closed"
              ? "sensor.closedHelp"
              : pathType === "open"
                ? "sensor.openHelp"
                : "sensor.unknownPathHelp",
          )}
        </Text>
        {pathType === "closed" && (
          <Checkbox
            label={t("sensor.defineTube")}
            checked={placement.tube != null}
            onChange={(e) =>
              onChange({
                ...placement,
                tube: e.currentTarget.checked
                  ? { length_m: null, diameter_m: null, flow_rate_lpm: null }
                  : null,
              })
            }
          />
        )}
        {pathType !== "closed" && placement.tube != null && (
          <Text size="xs" c="dimmed">
            {t("sensor.savedTubeAdvanced")}
          </Text>
        )}
        {pathType === "closed" && placement.tube != null && (
          <TubeFields tube={tube} onChange={(tube) => onChange({ ...placement, tube })} />
        )}
        <Checkbox
          label={t("sensor.defineLag")}
          checked={placement.lag_window != null}
          onChange={(e) =>
            onChange({
              ...placement,
              lag_window: e.currentTarget.checked
                ? { nominal_s: null, min_s: null, max_s: null }
                : null,
            })
          }
        />
        {placement.lag_window != null && (
          <div className="station-form-grid">
            {["nominal_s", "min_s", "max_s"].map((name) => (
              <Field
                key={name}
                raw={context.schema.$defs?.LagWindow?.properties?.[name] ?? { type: "number" }}
                value={lag[name]}
                name={name}
                path={`placement.lag_window.${name}`}
                context={context}
                onChange={(v) => onChange({ ...placement, lag_window: { ...lag, [name]: v } })}
              />
            ))}
          </div>
        )}
      </Stack>
    </div>
  );
}
export function SonicSettings({
  context,
  value,
  onChange,
}: {
  context: FormContext;
  value: Value | undefined;
  onChange: (v: Value) => void;
}) {
  const settings = object(value);
  return (
    <div className="sensor-configuration-panel">
      <Text fw={550} size="sm" mb="sm">
        {t("sensor.sonicSettings")}
      </Text>
      <Checkbox
        label={t("sensor.overrideSonic")}
        checked={value != null}
        onChange={(e) => onChange(e.currentTarget.checked ? {} : null)}
      />
      {value != null && (
        <div className="station-form-grid" style={{ marginTop: 16 }}>
          {Object.entries(context.schema.$defs?.SonicSettings?.properties ?? {}).map(
            ([name, raw]) => (
              <Field
                key={name}
                raw={raw}
                name={name}
                path={`sensor.sonic.${name}`}
                value={settings[name] ?? raw.default}
                context={context}
                onChange={(v) => onChange({ ...settings, [name]: v })}
              />
            ),
          )}
        </div>
      )}
      <Text size="xs" c="dimmed" mt="sm">
        {t("sensor.sonicHelp", { format: text(settings.wind_format) || "uvw" })}
      </Text>
    </div>
  );
}
