// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from "vitest";
import { appendChange, effectiveState, type RecordValue, replaceAt } from "./stationState";

const values: RecordValue = {
  equipment: [{ id: "sonic", model: "csat3", kind: "sonic" }],
  log: [
    {
      at: "2025-01-01T00:00:00",
      positions: { mast: { unit: "sonic", height_m: 3, system: "ec" } },
      variables: { u: { position: "mast", column: "u", units: "m s-1" } },
    },
    { at: "2025-02-01T00:00:00", positions: { mast: { height_m: 4, unit: null } } },
    { from: "2025-01-02", to: "2025-01-03", note: "Maintenance interval" },
  ],
};
it("shows the configuration at a selected recorded date and merges partial updates", () => {
  const state = effectiveState(values, "2025-02-01T00:00");
  expect(state.positions.mast).toEqual({ unit: "sonic", height_m: 4, system: "ec" });
  expect(effectiveState(values, "2025-01-15").positions.mast?.height_m).toBe(3);
  expect(effectiveState(values, "2024-01-01").positions).toEqual({});
});
it("removes old records before replacements at the same date, matching Vortice", () => {
  const next = appendChange(values, "2025-03-01", {
    remove: ["positions.mast", "variables.u"],
    positions: { mast: { unit: "sonic", height_m: 5 } },
  });
  const state = effectiveState(next);
  expect(state.positions.mast).toEqual({ unit: "sonic", height_m: 5 });
  expect(state.variables).toEqual({});
  expect(effectiveState(values).positions.mast?.height_m).toBe(4);
});
it("updates a mapping at its original date without conflicting duplicate definitions", () => {
  const next = appendChange(values, "2025-01-01T00:00", { variables: { u: { units: "cm s-1" } } });
  expect((next.log as unknown[]).length).toBe(3);
  expect(effectiveState(next).variables.u).toEqual({
    position: "mast",
    column: "u",
    units: "cm s-1",
  });
  expect(effectiveState(values).variables.u?.units).toBe("m s-1");
});
it("replaces the unit in a position and keeps its measurements", () => {
  const next = replaceAt(values, "2025-03-01", {
    mast: { unit: "spare", height_m: 4, system: "ec" },
  });
  expect(effectiveState(next).positions.mast).toEqual({ unit: "spare", height_m: 4, system: "ec" });
  expect(effectiveState(next).variables.u?.position).toBe("mast");
  expect(effectiveState(next, "2025-02-15").positions.mast?.unit).toBe("sonic");
  expect((next.log as RecordValue[]).at(-1)).toEqual({
    at: "2025-03-01T00:00:00",
    event: "swap",
    positions: { mast: { unit: "spare", height_m: 4, system: "ec" } },
  });
});
it("clears a setting the new sensor doesn't have by installing the position again", () => {
  const next = replaceAt(values, "2025-03-01", {
    mast: { unit: "spare", height_m: null, system: "ec" },
  });
  expect(effectiveState(next).positions.mast).toEqual({ unit: "spare", system: "ec" });
  expect((next.log as RecordValue[]).at(-1)?.remove).toEqual(["positions.mast"]);
});
