// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  type ColumnEvidence,
  headerUnit,
  headerUnitsConflict,
  replaceMapping,
} from "./columnMapping";
import { modelCatalog } from "./models";
import { type FormContext, object } from "./SchemaForm";
import {
  appendChange,
  effectiveState,
  type RecordValue,
  records,
  text,
  uniqueId,
} from "./stationState";
import { unitsFor } from "./unitChoices";

export interface SensorMeasurement {
  key: string;
  role: string;
  species: string;
  quantity: string;
  units: string;
  suggestedUnits: string;
  column: string;
  unitSource: string;
}
export interface SensorPreset {
  /** The model the measurements are for (its base model for a custom one). */
  base: string;
  id: string;
  label: string;
  group: "sonic" | "gas" | "other";
  measurements: SensorMeasurement[];
}
const measurement = (role: string, units = "", species = "", quantity = ""): SensorMeasurement => ({
  key: `${role}-${species}`,
  role,
  species,
  quantity,
  units,
  suggestedUnits: units,
  column: "",
  unitSource: units ? "Suggested default" : "Choose units",
});
/** What a diagnostic word has instead of units. */
export const NO_UNITS = "Status word, no units";
const diagnostic = (): SensorMeasurement => ({
  ...measurement("diagnostic"),
  unitSource: NO_UNITS,
});
const wind = () => [
  measurement("wind_u", "m s-1"),
  measurement("wind_v", "m s-1"),
  measurement("wind_w", "m s-1"),
  measurement("sonic_temperature", "degC"),
];
const gas = (species: string, units: string, quantity: string) =>
  measurement("gas", units, species, quantity);
/**
 * The measurements of a model, with its diagnostic word where processing uses one: it
 * removes the records the instrument marks as bad (sonic, LI-7200, LI-7700) and counts the
 * flags and AGC the output reports (LI-7500). An IRGASON's word belongs to its sonic.
 */
export function sensorPresets(context: FormContext, model: string): SensorPreset[] {
  const info = modelCatalog(context)[model];
  const base = text(info?.base) || model;
  const hasDiagnostic = (group: string) =>
    info?.kind === "sonic"
      ? group === "sonic"
      : group === "gas" && (!!text(info?.diagnostics) || /^li7500/.test(base));
  return measurementPresets(info, base).map((preset) => ({
    ...preset,
    base,
    measurements: hasDiagnostic(preset.group)
      ? [...preset.measurements, diagnostic()]
      : preset.measurements,
  }));
}
function measurementPresets(
  info: RecordValue | undefined,
  base: string,
): Omit<SensorPreset, "base">[] {
  const sonic: Omit<SensorPreset, "base"> = {
    id: "sonic",
    label: "Wind and sonic temperature",
    group: "sonic",
    measurements: wind(),
  };
  const density = (
    id: string,
    label: string,
    co2 = "mmol m-3",
    h2o = "mmol m-3",
  ): Omit<SensorPreset, "base"> => ({
    id,
    label,
    group: "gas",
    measurements: [gas("co2", co2, "molar_density"), gas("h2o", h2o, "molar_density")],
  });
  if (base === "irgason")
    return [
      sonic,
      density("irgason-gas", "Gas density — CO₂ mg m⁻³, H₂O g m⁻³", "mg m-3", "g m-3"),
    ];
  if (info?.kind === "sonic") return [sonic];
  if (base === "irgason_ga")
    return [density("density", "Gas density — CO₂ mg m⁻³, H₂O g m⁻³", "mg m-3", "g m-3")];
  if (/^li7500/.test(base)) return [density("density", "Gas density — mmol m⁻³")];
  if (/^li7200/.test(base))
    return [
      {
        id: "wet",
        label: "Wet mole fractions — CO₂ ppm, H₂O mmol mol⁻¹",
        group: "gas",
        measurements: [
          gas("co2", "ppm", "mole_fraction"),
          gas("h2o", "mmol mol-1", "mole_fraction"),
        ],
      },
      {
        id: "dry",
        label: "Dry mixing ratios — CO₂ ppm, H₂O mmol mol⁻¹",
        group: "gas",
        measurements: [gas("co2", "ppm", "mixing_ratio"), gas("h2o", "mmol mol-1", "mixing_ratio")],
      },
      density("density", "Gas density — mmol m⁻³"),
    ];
  if (base === "li7700")
    return [
      {
        id: "fraction",
        label: "CH₄ mole fraction — ppm",
        group: "gas",
        measurements: [gas("ch4", "ppm", "mole_fraction")],
      },
      {
        id: "density",
        label: "CH₄ density — mmol m⁻³",
        group: "gas",
        measurements: [gas("ch4", "mmol m-3", "molar_density")],
      },
    ];
  return [
    {
      id: "custom",
      label: "Choose measurements and source units",
      group: info?.kind === "gas_analyzer" ? "gas" : "other",
      measurements: [measurement(info?.kind === "gas_analyzer" ? "gas" : "")],
    },
  ];
}
const normalizedName = (column: string) =>
  column
    .toLowerCase()
    .replace(/\([^)]*\)/g, "")
    .trim()
    .replace(/[_\s-]+/g, "_")
    .replace(/_(avg|average|mean)$/, "");
// A diagnostic column is told by its name: it starts with "diag" (diag_CSAT, diagCSAT,
// Diagnostic Value) and often names its instrument (sonic, CSAT, a model number, a gas).
const DIAGNOSTIC_NAME = /(^|_)diag/;
const PLAIN_DIAGNOSTIC = /^(diag|diagnostics?|diag_value|diagnostic_value)$/;
const SONIC_WORD = /sonic|csat|anemo/;
const ANALYZER_WORD = /irga|gas|licor|analy[sz]er/;
const GAS_WORD = /(^|_)(co2|h2o|ch4|n2o)(_|$)/;
const MODEL_NUMBER = /(^|_)(?:li_?)?(7[2-7])(?:\d\d)?($|_)/;
/**
 * How well a column is this preset's diagnostic word: 0 when it names the instrument (its
 * sonic or analyzer word, its model number or its gas), 1 for the plain "Diagnostic Value",
 * 2 for any other diagnostic column, and null when it is another instrument's.
 */
function diagnosticRank(name: string, preset: SensorPreset): number | null {
  if (!DIAGNOSTIC_NAME.test(name)) return null;
  const gases = preset.measurements.map((row) => row.species).filter(Boolean);
  const named = GAS_WORD.exec(name)?.[2];
  const number = MODEL_NUMBER.exec(name)?.[2];
  if (preset.group === "sonic") {
    if (named || number || ANALYZER_WORD.test(name)) return null;
    return SONIC_WORD.test(name) ? 0 : PLAIN_DIAGNOSTIC.test(name) ? 1 : 2;
  }
  if (SONIC_WORD.test(name)) return null;
  if (named && !gases.includes(named)) return null;
  const own = /^li(7\d)/.exec(preset.base)?.[1];
  if (number && own && number !== own) return null;
  if (named || number || ANALYZER_WORD.test(name)) return 0;
  return PLAIN_DIAGNOSTIC.test(name) ? 1 : 2;
}
function matchesMeasurement(column: string, row: SensorMeasurement, preset: SensorPreset): boolean {
  const name = normalizedName(column);
  if (row.role === "diagnostic") return diagnosticRank(name, preset) !== null;
  if (row.role === "gas")
    return (
      !!row.species &&
      new RegExp(`^${row.species}(_(density|conc|concentration|dry|wet|ppm|mf))?$`).test(name)
    );
  const patterns: Record<string, RegExp> = {
    wind_u: /^(u|ux|wind_u|u_wind|aux_\d+_u)$/,
    wind_v: /^(v|uy|wind_v|v_wind|aux_\d+_v)$/,
    wind_w: /^(w|uz|wind_w|w_wind|aux_\d+_w)$/,
    sonic_temperature: /^(ts|t_s|tsonic|t_sonic|sonic_temp|sonic_temperature|aux_\d+_ts)$/,
  };
  return patterns[row.role]?.test(name) ?? false;
}
export function availableSensorColumn(
  context: FormContext,
  at: string,
  stream: string,
  position: string,
  column: string,
) {
  const matches = Object.values(effectiveState(context.values, at).variables).filter(
    (v) => v.stream === stream && v.column === column,
  );
  return (
    column !== "TIMESTAMP" &&
    matches.length <= 1 &&
    matches.every((v) => !v.position || v.position === position)
  );
}
export function bindSensorColumn(
  row: SensorMeasurement,
  column: string,
  context: FormContext,
  at: string,
  stream: string,
  evidence: ColumnEvidence | undefined,
  safeUnits: boolean,
): SensorMeasurement {
  const previous = Object.values(effectiveState(context.values, at).variables).find(
    (v) => v.stream === stream && v.column === column,
  );
  if (previous)
    return {
      ...row,
      column,
      role: text(previous.role),
      species: text(previous.species),
      quantity: text(previous.quantity),
      units: text(previous.units),
      unitSource: "Saved mapping",
    };
  if (row.role === "diagnostic") return { ...row, column, units: "", unitSource: NO_UNITS };
  const declared = headerUnit(evidence, safeUnits);
  if (declared) {
    const density = unitsFor(context.schema, { role: "gas", quantity: "molar_density" }).supported;
    const fraction = unitsFor(context.schema, { role: "gas", quantity: "mole_fraction" }).supported;
    const isDensity = density.some((unit) => unit.toLowerCase() === declared.toLowerCase());
    const isFraction = fraction.some((unit) => unit.toLowerCase() === declared.toLowerCase());
    const quantity =
      row.role !== "gas"
        ? row.quantity
        : isDensity
          ? "molar_density"
          : isFraction && row.quantity === "molar_density"
            ? ""
            : row.quantity;
    return { ...row, column, units: declared, quantity, unitSource: "File header" };
  }
  if (evidence?.units.length) {
    const stated = evidence.units.reduce((sum, item) => sum + item.files, 0);
    return {
      ...row,
      column,
      units: "",
      // Say what the files that do state a unit record: the choice is not blind.
      unitSource: headerUnitsConflict(evidence)
        ? "Conflicting file headers"
        : stated < evidence.files
          ? `Only ${stated} of ${evidence.files} files state a unit: ${evidence.units[0]?.value}`
          : "Incomplete header units",
    };
  }
  const units = row.unitSource === "Chosen units" ? row.units : row.suggestedUnits;
  return {
    ...row,
    column,
    units,
    unitSource:
      row.unitSource === "Chosen units"
        ? "Chosen units"
        : units
          ? "Suggested default"
          : "Choose units",
  };
}
export function suggestSensorColumns(
  preset: SensorPreset,
  columns: string[],
  context: FormContext,
  at: string,
  stream: string,
  position: string,
  evidence: Record<string, ColumnEvidence>,
  safeUnits: boolean,
): SensorMeasurement[] {
  return preset.measurements.map((row) => {
    let candidates = columns.filter(
      (column) =>
        availableSensorColumn(context, at, stream, position, column) &&
        matchesMeasurement(column, row, preset),
    );
    if (row.role === "diagnostic") {
      // Of several diagnostic columns the best-named ones decide; still several, none is chosen.
      const rank = (column: string) => diagnosticRank(normalizedName(column), preset) ?? 3;
      const best = Math.min(...candidates.map(rank));
      candidates = candidates.filter((column) => rank(column) === best);
    }
    const column = candidates.length === 1 ? candidates[0] : undefined;
    return column
      ? bindSensorColumn(row, column, context, at, stream, evidence[column], safeUnits)
      : { ...row };
  });
}
export function sensorMappingIssue(
  rows: SensorMeasurement[],
  context: FormContext,
  evidence: Record<string, ColumnEvidence>,
): string {
  const selected = rows.filter((row) => row.column);
  if (!selected.length) return "Choose at least one source column.";
  if (new Set(selected.map((row) => row.column)).size !== selected.length)
    return "Each source column can be selected only once.";
  for (const row of selected) {
    if (headerUnitsConflict(evidence[row.column]))
      return `${row.column}: conflicting header units must be resolved before grouping this column.`;
    if (!row.role || (row.role === "gas" && (!row.species || !row.quantity)))
      return `${row.column}: choose its measurement and gas quantity.`;
    const choices = unitsFor(context.schema, { role: row.role, quantity: row.quantity });
    if ((choices.dimension || choices.choices.length) && !row.units)
      return `${row.column}: choose the recorded units.`;
    if (
      choices.supported.length &&
      !choices.supported.some((unit) => unit.toLowerCase() === row.units.toLowerCase())
    )
      return `${row.column}: choose a supported source unit.`;
  }
  return "";
}
export function applySensorMappings(
  context: FormContext,
  at: string,
  stream: string,
  sensor: RecordValue,
  position: string,
  placement: RecordValue,
  rows: SensorMeasurement[],
  evidence: Record<string, ColumnEvidence>,
): RecordValue {
  const issue = sensorMappingIssue(rows, context, evidence);
  if (issue) throw Error(issue);
  if (!at || !text(sensor.id).trim() || !sensor.model || !sensor.kind || !position.trim())
    throw Error("Choose the sensor, model and sensor link.");
  const state = effectiveState(context.values, at);
  const existing = state.equipment[text(sensor.id)];
  if (existing && existing.model !== sensor.model)
    throw Error("This sensor ID is already registered with another model.");
  if (state.positions[position]?.unit && state.positions[position]?.unit !== sensor.id)
    throw Error("This sensor link belongs to another sensor.");
  const model = text(sensor.model),
    info = modelCatalog(context)[model];
  if ((text(info?.base) || model) === "irgason") {
    const roles = [
      ...rows.filter((row) => row.column).map((row) => row.role),
      ...Object.values(state.variables)
        .filter((value) => value.position === position)
        .map((value) => text(value.role)),
    ];
    if (
      roles.includes("gas") &&
      roles.some((role) => ["wind_u", "wind_v", "wind_w", "sonic_temperature"].includes(role))
    )
      throw Error("Use separate sensor links for the IRGASON wind measurements and gas head.");
  }
  for (const row of rows.filter((row) => row.column))
    if (!availableSensorColumn(context, at, stream, position, row.column))
      throw Error(`${row.column} is already linked to another sensor.`);
  let next = existing
    ? context.values
    : { ...context.values, equipment: [...records(context.values.equipment), sensor] };
  if (!state.positions[position])
    next = appendChange(
      next,
      at,
      { positions: { [position]: { ...placement, unit: sensor.id ?? null } } },
      "program_change",
    );
  const used = records(context.values.log).flatMap((entry) => Object.keys(object(entry.variables)));
  for (const row of rows.filter((row) => row.column)) {
    const prior = Object.entries(state.variables).find(
      ([, value]) => value.stream === stream && value.column === row.column,
    );
    const id = prior?.[0] ?? uniqueId(row.column, used);
    used.push(id);
    const mapping: RecordValue = {
      ...prior?.[1],
      stream,
      column: row.column,
      role: row.role,
      units: row.units || null,
      position,
    };
    if (row.role === "gas") {
      mapping.species = row.species;
      mapping.quantity = row.quantity;
    } else {
      delete mapping.species;
      delete mapping.quantity;
    }
    next = replaceMapping(next, at, id, mapping);
  }
  const log = records(next.log),
    start = records(context.values.log).length;
  const added = log.slice(start);
  if (added.length > 1) {
    const combined: RecordValue = { ...added[0] };
    for (const entry of added.slice(1))
      for (const group of ["positions", "variables"] as const)
        combined[group] = { ...object(combined[group]), ...object(entry[group]) };
    combined.remove = [
      ...new Set(added.flatMap((entry) => (Array.isArray(entry.remove) ? entry.remove : []))),
    ];
    next = { ...next, log: [...log.slice(0, start), combined] };
  }
  return next;
}
