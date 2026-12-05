// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { defaultColumns } from "./columns";

describe("defaultColumns", () => {
  it("passes over bookkeeping columns", () => {
    const ghg = [
      "Seconds",
      "Nanoseconds",
      "Sequence Number",
      "Diagnostic Value",
      "CO2 (mmol/m^3)",
      "H2O (mmol/m^3)",
      "Temperature (C)",
      "Aux 1 - U (m/s)",
    ];
    expect(defaultColumns(ghg)).toEqual(["CO2 (mmol/m^3)", "H2O (mmol/m^3)", "Temperature (C)"]);
    expect(defaultColumns(["RECORD", "BattV_Min", "PTemp_C_Avg", "AirTC_Avg"])).toEqual([
      "BattV_Min",
      "PTemp_C_Avg",
      "AirTC_Avg",
    ]);
    expect(defaultColumns(["u", "v", "diag_CSAT", "w"])).toEqual(["u", "v", "w"]);
  });

  it("falls back to the first columns when every one is bookkeeping", () => {
    expect(defaultColumns(["RECORD", "diag"])).toEqual(["RECORD", "diag"]);
  });
});
