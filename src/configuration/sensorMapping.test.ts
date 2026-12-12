// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from "vitest";
import { collectHeaders } from "./columnMapping";
import type { FormContext } from "./SchemaForm";
import {
  applySensorMappings,
  availableSensorColumn,
  bindSensorColumn,
  type SensorMeasurement,
  type SensorPreset,
  sensorMappingIssue,
  sensorPresets,
  suggestSensorColumns,
} from "./sensorMapping";
import { effectiveState } from "./stationState";

const sensorContext: FormContext = {
  schema: {
    $defs: {
      VariableUpdate: {
        properties: {
          role: { enum: ["wind_u", "wind_v", "wind_w", "sonic_temperature", "gas", "diagnostic"] },
        },
      },
    },
    "x-catalogs": {
      instrument_models: {
        csat3: { kind: "sonic" },
        csat3b: { kind: "sonic" },
        li7500: { kind: "gas_analyzer", path_type: "open" },
        li7200: { kind: "gas_analyzer", path_type: "closed", diagnostics: "li7200" },
        li7700: { kind: "gas_analyzer", diagnostics: "li7700" },
        irgason: { kind: "sonic" },
        irgason_ga: { kind: "gas_analyzer" },
        generic_closed_path: { kind: "gas_analyzer" },
      },
      role_dimensions: {
        wind_u: "velocity",
        wind_v: "velocity",
        wind_w: "velocity",
        sonic_temperature: "temperature",
        gas: "gas",
      },
      units: { velocity: ["m s-1", "m/s", "cm/s"], temperature: ["degC", "K"] },
      gas_units: {
        molar_density: ["mmol m-3", "mmol/m^3", "mg m-3", "g m-3"],
        mole_fraction: ["ppm", "mmol mol-1"],
        mixing_ratio: ["ppm", "mmol mol-1"],
      },
    },
  },
  values: { site: { timezone: "UTC" }, streams: [{ id: "hf" }], equipment: [], log: [] },
  columns: { hf: ["u", "v", "w", "ts"] },
  timezone: "UTC",
};
const at = "2025-01-01T00:00:00";
const sonic = () => {
  const preset = sensorPresets(sensorContext, "csat3")[0];
  if (!preset) throw Error("Missing sonic preset");
  return preset;
};
it("groups unambiguous columns with visible defaults and gives recorded units priority", () => {
  const evidence = collectHeaders([
    {
      path: "recorded.dat",
      columns: [
        { name: "u", unit: "cm/s" },
        { name: "ts", unit: "K" },
      ],
    },
  ]);
  const rows = suggestSensorColumns(
    sonic(),
    ["u", "v", "w", "ts"],
    sensorContext,
    at,
    "hf",
    "sonic",
    evidence,
    true,
  );
  expect(rows.map((row) => [row.column, row.units, row.unitSource])).toEqual([
    ["u", "cm/s", "File header"],
    ["v", "m s-1", "Suggested default"],
    ["w", "m s-1", "Suggested default"],
    ["ts", "K", "File header"],
    ["", "", "Status word, no units"],
  ]);
  const temperature = rows[3];
  if (!temperature) throw Error("Missing temperature");
  expect(
    bindSensorColumn(temperature, "other", sensorContext, at, "hf", undefined, true).units,
  ).toBe("degC");
});
it("leaves ambiguous columns unselected and blocks conflicting headers instead of replacing them with defaults", () => {
  const evidence = collectHeaders([
    { path: "a", columns: [{ name: "u", unit: "m/s" }] },
    { path: "b", columns: [{ name: "u", unit: "cm/s" }] },
  ]);
  const rows = suggestSensorColumns(
    sonic(),
    ["u", "Ux", "v"],
    sensorContext,
    at,
    "hf",
    "sonic",
    evidence,
    true,
  );
  expect(rows[0]?.column).toBe("");
  const first = sonic().measurements[0];
  if (!first) throw Error("Missing wind");
  const conflict = bindSensorColumn(first, "u", sensorContext, at, "hf", evidence.u, true);
  expect(conflict.units).toBe("");
  expect(sensorMappingIssue([{ ...conflict, units: "m/s" }], sensorContext, evidence)).toMatch(
    /conflicting/,
  );
});
it("says what is recorded when only some files state a unit, without choosing it", () => {
  const evidence = collectHeaders([
    { path: "binary", columns: [{ name: "u", unit: "m/s" }] },
    { path: "text", columns: [{ name: "u" }] },
  ]);
  const first = sonic().measurements[0];
  if (!first) throw Error("Missing wind");
  const row = bindSensorColumn(first, "u", sensorContext, at, "hf", evidence.u, true);
  expect([row.units, row.unitSource]).toEqual(["", "Only 1 of 2 files state a unit: m/s"]);
});
it("requires wet/dry output choices and keeps generic gas quantities and units unset", () => {
  const closed = sensorPresets(sensorContext, "li7200");
  expect(closed.map((preset) => preset.id)).toEqual(["wet", "dry", "density"]);
  expect(closed[0]?.measurements[0]?.quantity).toBe("mole_fraction");
  expect(closed[1]?.measurements[0]?.quantity).toBe("mixing_ratio");
  const row = closed[0]?.measurements[0];
  if (!row) throw Error("Missing CO2");
  const density = bindSensorColumn(
    row,
    "CO2",
    sensorContext,
    at,
    "hf",
    { files: 1, units: [{ value: "mg m-3", files: 1, sources: [] }] },
    true,
  );
  expect(density.quantity).toBe("molar_density");
  expect(density.units).toBe("mg m-3");
  const generic = sensorPresets(sensorContext, "generic_closed_path")[0]?.measurements[0];
  expect(generic).toMatchObject({ species: "", quantity: "", units: "" });
  expect(
    sensorPresets(sensorContext, "irgason_ga")[0]?.measurements.map((value) => value.units),
  ).toEqual(["mg m-3", "g m-3"]);
});
it("atomically creates one sensor/link/group without inventing geometry and preserves source identities", () => {
  const before = structuredClone(sensorContext.values);
  const rows = suggestSensorColumns(
    sonic(),
    ["u", "v", "w", "ts"],
    sensorContext,
    at,
    "hf",
    "sonic",
    {},
    true,
  );
  const after = applySensorMappings(
    sensorContext,
    at,
    "hf",
    { id: "sonic", model: "csat3", kind: "sonic" },
    "sonic",
    { system: "ec" },
    rows,
    {},
  );
  expect(sensorContext.values).toEqual(before);
  expect(after.log).toHaveLength(1);
  expect(effectiveState(after).positions.sonic).toEqual({ unit: "sonic", system: "ec" });
  expect(Object.values(effectiveState(after).variables).map((value) => value.column)).toEqual([
    "u",
    "v",
    "w",
    "ts",
  ]);
  expect(effectiveState(after, "2024-12-31").variables).toEqual({});
  const repeated = applySensorMappings(
    { ...sensorContext, values: after },
    at,
    "hf",
    { id: "sonic", model: "csat3", kind: "sonic" },
    "sonic",
    {},
    rows,
    {},
  );
  expect(repeated).toBe(after);
});
it("preserves existing IDs, scales, geometry and units, and excludes columns linked to another sensor", () => {
  const values = {
    ...sensorContext.values,
    equipment: [{ id: "sonic", model: "csat3", kind: "sonic", serial: "recorded" }],
    log: [
      {
        at: "2020-01-01",
        positions: { mast: { unit: "sonic", height_m: 4 } },
        variables: {
          stable: { stream: "hf", column: "u", role: "wind_u", units: "cm/s", scale: 2 },
        },
      },
    ],
  };
  const context = { ...sensorContext, values };
  const rows = suggestSensorColumns(sonic(), ["u"], context, at, "hf", "mast", {}, true);
  expect(rows[0]?.units).toBe("cm/s");
  const after = applySensorMappings(
    context,
    at,
    "hf",
    values.equipment[0] ?? {},
    "mast",
    { system: "different" },
    rows,
    {},
  );
  expect(effectiveState(after).variables.stable).toMatchObject({
    scale: 2,
    units: "cm/s",
    position: "mast",
  });
  expect(effectiveState(after).positions.mast).toEqual({ unit: "sonic", height_m: 4 });
  expect(after.equipment).toEqual(values.equipment);
  expect(availableSensorColumn({ ...context, values: after }, at, "hf", "another", "u")).toBe(
    false,
  );
});
it("rejects duplicate assignments and sensor ID/model conflicts before changing a draft", () => {
  const rows = suggestSensorColumns(
    sonic(),
    ["u", "v"],
    sensorContext,
    at,
    "hf",
    "sonic",
    {},
    true,
  );
  if (!rows[0] || !rows[1]) throw Error("Missing rows");
  rows[1] = { ...rows[1], column: "u" };
  expect(sensorMappingIssue(rows, sensorContext, {})).toMatch(/only once/);
  expect(() => applySensorMappings(sensorContext, at, "hf", {}, "sonic", {}, rows, {})).toThrow(
    /only once/,
  );
  const registered = {
    ...sensorContext,
    values: {
      ...sensorContext.values,
      equipment: [{ id: "same-id", model: "csat3", kind: "sonic" }],
    },
  };
  const valid = suggestSensorColumns(sonic(), ["u"], registered, at, "hf", "sonic", {}, true);
  expect(() =>
    applySensorMappings(
      registered,
      at,
      "hf",
      { id: "same-id", model: "li7500", kind: "gas_analyzer" },
      "sonic",
      {},
      valid,
      {},
    ),
  ).toThrow(/another model/);
});
it("links the two IRGASON heads separately while retaining one physical sensor", () => {
  const presets = sensorPresets(sensorContext, "irgason");
  const wind = presets[0],
    gas = presets[1];
  if (!wind || !gas) throw Error("Missing integrated presets");
  const sensor = { id: "integrated", model: "irgason", kind: "sonic" };
  const windRows = suggestSensorColumns(
    wind,
    ["u", "v", "w", "ts"],
    sensorContext,
    at,
    "hf",
    "wind-head",
    {},
    true,
  );
  const first = applySensorMappings(sensorContext, at, "hf", sensor, "wind-head", {}, windRows, {});
  const context = { ...sensorContext, values: first };
  const gasRows = suggestSensorColumns(
    gas,
    ["CO2", "H2O"],
    context,
    at,
    "hf",
    "gas-head",
    {},
    true,
  );
  expect(() =>
    applySensorMappings(context, at, "hf", sensor, "wind-head", {}, gasRows, {}),
  ).toThrow(/separate sensor links/);
  const second = applySensorMappings(context, at, "hf", sensor, "gas-head", {}, gasRows, {});
  expect(second.equipment).toHaveLength(1);
  expect(Object.keys(effectiveState(second).positions)).toEqual(["wind-head", "gas-head"]);
  expect(
    Object.values(effectiveState(second).variables)
      .filter((value) => value.role === "gas")
      .map((value) => [value.position, value.units]),
  ).toEqual([
    ["gas-head", "mg m-3"],
    ["gas-head", "g m-3"],
  ]);
});
const diagnosticOf = (model: string) =>
  sensorPresets(sensorContext, model).map((preset) =>
    preset.measurements.some((row) => row.role === "diagnostic"),
  );
it("offers a diagnostic word where processing uses one, and never for an IRGASON's gas head", () => {
  expect(diagnosticOf("csat3")).toEqual([true]);
  expect(diagnosticOf("irgason")).toEqual([true, false]);
  expect(diagnosticOf("li7500")).toEqual([true]);
  expect(diagnosticOf("li7200")).toEqual([true, true, true]);
  expect(diagnosticOf("li7700")).toEqual([true, true]);
  expect(diagnosticOf("irgason_ga")).toEqual([false]);
  expect(diagnosticOf("generic_closed_path")).toEqual([false]);
});
it("finds each instrument's own diagnostic column among several", () => {
  const columns = [
    "u",
    "v",
    "w",
    "ts",
    "CO2",
    "H2O",
    "CH4",
    "Diag_Sonic",
    "diag_7500",
    "diag_7700",
  ];
  const suggested = (model: string, index = 0) =>
    suggestSensorColumns(
      sensorPresets(sensorContext, model)[index] as SensorPreset,
      columns,
      sensorContext,
      at,
      "hf",
      model,
      {},
      true,
    );
  const diagnostic = (rows: SensorMeasurement[]) => rows.find((r) => r.role === "diagnostic");
  expect(diagnostic(suggested("csat3"))?.column).toBe("Diag_Sonic");
  expect(diagnostic(suggested("li7500"))?.column).toBe("diag_7500");
  const methane = suggested("li7700");
  expect(methane.map((row) => [row.species || row.role, row.column])).toEqual([
    ["ch4", "CH4"],
    ["diagnostic", "diag_7700"],
  ]);
  // A bare "diag" is the only one there is, so it is the sensor's.
  const bare = suggestSensorColumns(
    sonic(),
    ["u", "v", "w", "ts", "diag"],
    sensorContext,
    at,
    "hf",
    "sonic",
    {},
    true,
  );
  expect(diagnostic(bare)?.column).toBe("diag");
  // Two words that could both be the sonic's are left for the person to choose.
  const either = suggestSensorColumns(
    sonic(),
    ["u", "diag_a", "diag_b"],
    sensorContext,
    at,
    "hf",
    "sonic",
    {},
    true,
  );
  expect(diagnostic(either)?.column).toBe("");
});
it("saves a diagnostic word as a variable with no units and no gas species", () => {
  const rows = suggestSensorColumns(
    sonic(),
    ["u", "v", "w", "ts", "diag"],
    sensorContext,
    at,
    "hf",
    "sonic",
    collectHeaders([{ path: "a", columns: [{ name: "diag", unit: "unitless" }] }]),
    true,
  );
  const sensor = { id: "s1", model: "csat3", kind: "sonic" };
  const saved = applySensorMappings(sensorContext, at, "hf", sensor, "sonic", {}, rows, {});
  const word = Object.values(effectiveState(saved).variables).find((v) => v.role === "diagnostic");
  expect(word).toMatchObject({ column: "diag", position: "sonic" });
  expect(word?.units ?? null).toBeNull();
  expect(word?.species).toBeUndefined();
});

// The words of real files: Campbell TOA5/TOB tables and LI-COR GHG archives name them differently.
const wordFor = (model: string, columns: string[], index = 0) => {
  const preset = sensorPresets(sensorContext, model)[index] as SensorPreset;
  return suggestSensorColumns(preset, columns, sensorContext, at, "hf", model, {}, true).find(
    (row) => row.role === "diagnostic",
  )?.column;
};
it("finds the status words as the Campbell and LI-COR files name them", () => {
  const ghg = [
    "Anemometer Diagnostics",
    "Diagnostic Value",
    "Diagnostic Value 2",
    "DS Diagnostic Value",
    "CH4 Diagnostic Value",
  ];
  expect(wordFor("csat3", ghg)).toBe("Anemometer Diagnostics");
  expect(wordFor("li7200", ghg)).toBe("Diagnostic Value");
  expect(wordFor("li7700", ghg)).toBe("CH4 Diagnostic Value");
  expect(wordFor("csat3", ["diagCSAT", "diag_irga"])).toBe("diagCSAT");
  expect(wordFor("li7500", ["diagCSAT", "diag_irga"])).toBe("diag_irga");
  expect(wordFor("csat3b", ["diag_CSAT3B", "Diag_LI7500"])).toBe("diag_CSAT3B");
  expect(wordFor("li7500", ["diag_CSAT3B", "Diag_LI7500"])).toBe("Diag_LI7500");
  expect(wordFor("csat3", ["diag_sonic2", "diag_irga2"])).toBe("diag_sonic2");
  expect(wordFor("li7500", ["Diag_sonic", "Diag_irga"])).toBe("Diag_irga");
});
it("leaves a status word unchosen when two columns are equally likely to be it", () => {
  const nrex = ["SONIC_DIAG_NREX", "CO2_DIAG_NREX", "H2O_DIAG_NREX"];
  expect(wordFor("csat3", nrex)).toBe("SONIC_DIAG_NREX");
  expect(wordFor("li7500", nrex)).toBe("");
  expect(wordFor("li7500", ["Diagnostic Value", "Diagnostic Value 2"])).toBe("Diagnostic Value");
  expect(wordFor("li7500", ["Diag A", "Diag B"])).toBe("");
});
