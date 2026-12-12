// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from "vitest";
import { distinctUnits, unitsFor } from "./unitChoices";

it("collapses aliases while keeping distinct source scales available", () => {
  expect(
    distinctUnits([
      "K",
      "kelvin",
      "c",
      "°C",
      "deg_c",
      "celsius",
      "°F",
      "fahrenheit",
      "ckelvin",
      "ccelsius",
    ]),
  ).toEqual(["K", "°C", "°F", "ckelvin", "ccelsius"]);
  expect(
    distinctUnits([
      "Pa",
      "pascal",
      "hPa",
      "mbar",
      "hectopascal",
      "kPa",
      "kilopascal",
      "mmHg",
      "torr",
    ]),
  ).toEqual(["Pa", "hPa", "kPa", "mmHg"]);
  expect(distinctUnits(["umol mol-1", "µmol/mol", "ppm", "mmol mol-1", "ppb", "nmol/mol"])).toEqual(
    ["ppm", "mmol mol-1", "ppb"],
  );
});

it("offers only catalog-supported spellings and leaves source-defined roles unset", () => {
  expect(distinctUnits(["degC", "celsius"])).toEqual(["degC"]);
  const schema = {
    "x-catalogs": { role_units: { user: [], ppfd: ["umol m-2 s-1", "µmol m-2 s-1"] } },
  };
  expect(unitsFor(schema, { role: "ppfd" }).defaultUnit).toBe("umol m-2 s-1");
  expect(unitsFor(schema, { role: "user" }).defaultUnit).toBeUndefined();
  expect(unitsFor(schema, { role: "user" }).choices).toEqual([]);
});
