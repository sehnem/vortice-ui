// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Schema, Value } from "./SchemaForm";

// Alias groups mirror the engine's conversion tables. Distinct scales (including
// centikelvin and centicelsius) remain separate. Catalogs decide compatibility.
const aliases = [
  ["K", "kelvin"],
  ["°C", "c", "deg c", "deg_c", "degc", "celsius"],
  ["°F", "f", "deg f", "deg_f", "degf", "fahrenheit"],
  ["Pa", "pascal"],
  ["hPa", "mbar", "hectopascal"],
  ["kPa", "kilopascal"],
  ["mmHg", "torr"],
  ["m s-1", "m/s", "ms-1", "m_sec", "m+1s-1"],
  ["cm s-1", "cm/s", "cm_sec"],
  ["mm s-1", "mm/s", "mm_sec"],
  ["m3 s-1", "m3/s", "m3_s", "m+3s-1"],
  ["l min-1", "l/min", "lpm", "lit_m"],
  ["mmol m-3", "mmol/m3", "mmol/m^3", "mmol m^-3"],
  ["umol m-3", "umol/m3", "umol/m^3", "µmol/m^3"],
  ["g m-3", "g/m3", "g/m^3"],
  ["mg m-3", "mg/m3", "mg/m^3"],
  ["ug m-3", "ug/m3", "ug/m^3", "µg/m^3"],
  ["mmol mol-1", "mmol/mol"],
  ["ppm", "umol mol-1", "umol/mol", "µmol/mol"],
  ["ppb", "nmol mol-1", "nmol/mol"],
  ["umol m-2 s-1", "µmol m-2 s-1"],
];
const key = (unit: string) => unit.trim().toLowerCase();

export function distinctUnits(supported: string[]): string[] {
  return [
    ...new Set(
      supported.map((unit) => {
        const group = aliases.find((items) => items.some((alias) => key(alias) === key(unit)));
        return (
          group
            ?.map((alias) => supported.find((value) => key(value) === key(alias)))
            .find((value) => value !== undefined) ?? unit
        );
      }),
    ),
  ];
}

export function unitsFor(schema: Schema, parent: Record<string, Value>) {
  const catalogs = schema["x-catalogs"];
  const role = String(parent.role ?? "");
  const dimension = catalogs?.role_dimensions?.[role];
  const quantity = String(parent.quantity ?? "");
  const pending = !role || (dimension === "gas" && !quantity);
  const supported = pending
    ? []
    : dimension === "gas"
      ? (catalogs?.gas_units?.[quantity] ?? [])
      : dimension
        ? (catalogs?.units?.[dimension] ?? [])
        : (catalogs?.role_units?.[role] ?? []);
  const choices = distinctUnits(supported);
  return {
    role,
    dimension,
    pending,
    supported,
    choices,
    defaultUnit: choices.length === 1 ? choices[0] : undefined,
  };
}
