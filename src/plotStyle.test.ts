// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { numberValues, timeValues } from "./plotStyle";

const at = (iso: string) => Date.parse(`${iso}Z`) / 1000;
// biome-ignore lint/suspicious/noExplicitAny: The axis callback never reads the plot instance.
const u = {} as any;

describe("chart axis labels", () => {
  it("writes numbers the way the rest of the app does, whatever the browser locale", () => {
    expect(numberValues(u, [0.5, 1200, -2.25])).toEqual(["0.5", "1,200", "-2.25"]);
  });

  it("shows the recorded clock in 24 hours, with the date at midnight", () => {
    const splits = [at("2025-01-15T00:00:00"), at("2025-01-15T13:30:00")];
    expect(timeValues(u, splits, 0, 0, 1800)).toEqual(["01-15", "13:30"]);
  });

  it("shows whole dates for day-long ticks and fractions of a second when zoomed in", () => {
    expect(timeValues(u, [at("2025-01-15T00:00:00")], 0, 0, 86400)).toEqual(["2025-01-15"]);
    expect(timeValues(u, [at("2025-01-15T12:00:00.1")], 0, 0, 0.1)).toEqual(["12:00:00.100"]);
  });
});
