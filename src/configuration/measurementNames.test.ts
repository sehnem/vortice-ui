// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from "vitest";
import { measurementName, roleLabel, withMeasurementName } from "./measurementNames";
import type { Value } from "./SchemaForm";

it("uses the explicit role for a readable default without guessing from a logger column", () => {
  expect(measurementName("AirTC_Avg", { role: "air_temperature" }, {})).toBe("Air temperature");
  expect(measurementName("unknown_30m", {}, {})).toBe("unknown_30m");
  expect(measurementName("gas_1", { role: "gas", species: "co2" }, {})).toBe("CO₂ concentration");
  expect(roleLabel("ppfd")).toBe("Photosynthetic photon flux density");
});

it("stores only the supplied name and restores the default when cleared", () => {
  const values: Record<string, Value> = {
    log: [
      {
        at: "2025-01-01T00:00:00",
        variables: {
          ta: { stream: "slow", column: "AirTC_Avg", role: "air_temperature", units: "degC" },
        },
      },
    ],
  };
  const named = withMeasurementName(values, "ta", "  Ambient air temperature  ");
  expect(named.variable_names).toEqual({ ta: "Ambient air temperature" });
  expect(named.log).toBe(values.log);
  expect(measurementName("ta", {}, named.variable_names)).toBe("Ambient air temperature");
  expect(withMeasurementName(named, "ta", "Ambient air temperature")).toBe(named);
  expect(withMeasurementName(named, "ta", "").variable_names).toEqual({});
});
