// SPDX-License-Identifier: AGPL-3.0-or-later
import { t } from "../i18n";
import type { Value } from "./SchemaForm";

const roles = {
  wind_u: "measurement.role.wind_u",
  wind_v: "measurement.role.wind_v",
  wind_w: "measurement.role.wind_w",
  sonic_temperature: "measurement.role.sonic_temperature",
  fast_temperature: "measurement.role.fast_temperature",
  gas: "measurement.role.gas",
  cell_temperature: "measurement.role.cell_temperature",
  cell_temperature_in: "measurement.role.cell_temperature_in",
  cell_temperature_out: "measurement.role.cell_temperature_out",
  cell_pressure: "measurement.role.cell_pressure",
  air_temperature: "measurement.role.air_temperature",
  air_pressure: "measurement.role.air_pressure",
  flow_rate: "measurement.role.flow_rate",
  signal_strength: "measurement.role.signal_strength",
  diagnostic: "measurement.role.diagnostic",
  relative_humidity: "measurement.role.relative_humidity",
  global_radiation: "measurement.role.global_radiation",
  net_radiation: "measurement.role.net_radiation",
  ppfd: "measurement.role.ppfd",
  longwave_in: "measurement.role.longwave_in",
  soil_water_content: "measurement.role.soil_water_content",
  soil_temperature: "measurement.role.soil_temperature",
  soil_heat_flux: "measurement.role.soil_heat_flux",
  precipitation: "measurement.role.precipitation",
  wind_speed: "measurement.role.wind_speed",
  wind_direction: "measurement.role.wind_direction",
  user: "measurement.role.user",
} as const;
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
export function roleLabel(role: string): string {
  const key = roles[role as keyof typeof roles];
  return key ? t(key) : role.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
}
export function measurementName(id: string, variable: unknown, names: unknown): string {
  const custom = record(names)[id];
  if (typeof custom === "string" && custom.trim()) return custom;
  const value = record(variable);
  if (!value.role || value.role === "user") return id;
  if (value.role === "gas" && typeof value.species === "string") {
    const species: Record<string, string> = { co2: "CO₂", h2o: "H₂O", ch4: "CH₄", n2o: "N₂O" };
    return t("measurement.gasName", { species: species[value.species] ?? value.species });
  }
  return roleLabel(String(value.role));
}
export function withMeasurementName(
  values: Record<string, Value>,
  id: string,
  name: string,
): Record<string, Value> {
  const names = record(values.variable_names) as Record<string, Value>;
  const next = name.trim();
  if ((names[id] ?? "") === next) return values;
  const updated = { ...names };
  if (next) updated[id] = next;
  else delete updated[id];
  return { ...values, variable_names: updated };
}
