// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from "vitest";
import { observationHints } from "./ancillaryState";

it("labels observations separately from station events and retains dates, units and clock", () => {
  const hints = observationHints(
    [
      { at: "2025-01-01 12:30:00.100000", value: 30, unit: "cm" },
      { at: "2025-01-08T13:00:00", value: 40, unit: "cm" },
    ],
    "canopy",
    "UTC-03:00",
  );
  expect(hints.map((h) => h.kind)).toEqual(["observation", "observation"]);
  expect(hints[0]?.source).toBe("canopy · 40 cm");
  expect(hints[1]?.value).toBe("2025-01-01T12:30:00.100000");
  expect(hints[1]?.timezone).toBe("UTC-03:00");
});
