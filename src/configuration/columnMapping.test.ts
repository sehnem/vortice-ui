// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from "vitest";
import { collectHeaders, headerUnit, mappingDate, replaceMapping } from "./columnMapping";
import { effectiveState, type RecordValue } from "./stationState";

it("takes the chosen stream's data boundary in the station clock", () => {
  const values = { log: [{ at: "2025-01-01", variables: { u: { stream: "hf" } } }] };
  const hints = [
    { kind: "data_start" as const, source: "slow", value: "2014-04-01T00:00:00", timezone: "UTC" },
  ];
  expect(mappingDate(values, "slow", "UTC", hints)).toBe("2014-04-01T00:00:00");
  expect(mappingDate(values, "slow", "UTC-03:00", hints)).toBe("2014-03-31T21:00:00");
  expect(mappingDate(values, "hf", "UTC", hints)).toBe("2025-01-01");
});

it("keeps the original mapping date when the data range or timezone belief changes", () => {
  const values = { log: [{ at: "2024-12-31T21:00:00", variables: { u: { stream: "hf" } } }] };
  const hints = [
    { kind: "data_start" as const, source: "hf", value: "2025-02-01T00:00:00", timezone: "UTC" },
  ];
  expect(mappingDate(values, "hf", "America/Sao_Paulo", hints)).toBe("2024-12-31T21:00:00");
  expect(mappingDate({ log: [] }, "absent", "UTC", hints)).toBe("");
});

it("autofills only unanimous declared units after a complete review", () => {
  const one = { path: "a.dat", columns: [{ name: "Ux", unit: "m/s", source: "units row" }] };
  const complete = collectHeaders([one, { ...one, path: "b.dat" }]);
  expect(headerUnit(complete.Ux, false)).toBeNull();
  expect(headerUnit(complete.Ux, true)).toBe("m/s");
  const conflict = collectHeaders(
    [{ path: "c.dat", columns: [{ name: "Ux", unit: "cm/s" }] }],
    complete,
  );
  expect(headerUnit(conflict.Ux, true)).toBeNull();
  const missingUnit = collectHeaders([{ path: "c.dat", columns: [{ name: "Ux" }] }], complete);
  expect(headerUnit(missingUnit.Ux, true)).toBeNull();
  expect(complete.Ux?.files).toBe(2);
});

it("accepts equivalent header spellings without changing the first recorded unit", () => {
  const evidence = collectHeaders([
    { path: "a.dat", columns: [{ name: "u", unit: "m/s" }] },
    { path: "b.dat", columns: [{ name: "u", unit: "m s-1" }] },
  ]);
  expect(headerUnit(evidence.u, true)).toBe("m/s");
  expect(headerUnit(evidence.u, false)).toBeNull();
});
it("creates unlinked mappings, links later and can unlink without changing history", () => {
  const mapping = { stream: "hf", column: "Ux", role: "wind_u", units: "m/s" };
  const original: RecordValue = { log: [] };
  const first = replaceMapping(original, "2025-01-01", "u", mapping);
  expect(effectiveState(first).variables.u).toEqual(mapping);
  expect(first.log).toEqual([
    { at: "2025-01-01T00:00:00", event: "program_change", remove: [], variables: { u: mapping } },
  ]);
  const linked = replaceMapping(first, "2025-01-02", "u", { ...mapping, position: "sonic" });
  const unlinked = replaceMapping(linked, "2025-01-03", "u", { ...mapping, position: null });
  expect(effectiveState(unlinked, "2025-01-02").variables.u?.position).toBe("sonic");
  expect(effectiveState(unlinked).variables.u?.position).toBeUndefined();
  expect(original.log).toEqual([]);
});

it("edits a same-date definition without removing a nonexistent original", () => {
  const mapping = { stream: "hf", column: "Ux", role: "wind_u", position: "sonic" };
  const first = replaceMapping({ log: [] }, "2025-01-01", "u", mapping);
  const changed = replaceMapping(first, "2025-01-01", "u", { ...mapping, position: null });
  expect(changed.log).toHaveLength(1);
  expect(effectiveState(changed).variables.u?.position).toBeUndefined();
  expect((changed.log as RecordValue[])[0]?.remove).toEqual([]);
});

it("ignores unchanged links and cancels a same-date reversal without a new deployment", () => {
  const original = { stream: "hf", column: "u", role: "wind_u", units: "m/s", position: "sonic" };
  const values: RecordValue = { log: [{ at: "2000-01-01", variables: { u: original } }] };
  expect(replaceMapping(values, "2025-01-01", "u", { ...original, aggregate: null })).toBe(values);
  const unlinked = replaceMapping(values, "2025-01-01", "u", { ...original, position: null });
  const restored = replaceMapping(unlinked, "2025-01-01", "u", original);
  const later = (restored.log as RecordValue[])[1];
  expect(later?.variables).toEqual({});
  expect(later?.remove).toEqual([]);
  expect(effectiveState(restored).variables.u).toEqual(original);
  expect((restored.log as RecordValue[])[0]?.variables).toEqual({ u: original });
});
