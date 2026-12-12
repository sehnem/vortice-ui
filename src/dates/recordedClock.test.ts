// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from "vitest";
import { inClock } from "./recordedClock";

it("expresses mapping boundaries in the station clock, retaining subsecond precision", () => {
  expect(inClock("2025-01-01T01:21:04.500000", "UTC", "UTC-03:00")).toBe(
    "2024-12-31T22:21:04.500000",
  );
  expect(inClock("2025-01-01T01:21:04", "America/Sao_Paulo", "UTC")).toBe("2025-01-01T04:21:04");
  expect(inClock("2025-01-01T00:00:00", "UTC", "UTC+05:30")).toBe("2025-01-01T05:30:00");
});

it("uses historical IANA offsets and follows engine DST boundary policy", () => {
  expect(inClock("2018-01-01T12:00:00", "America/Sao_Paulo", "UTC")).toBe("2018-01-01T14:00:00");
  expect(inClock("2025-11-02T01:30:00", "America/New_York", "UTC")).toBe("2025-11-02T05:30:00");
  expect(inClock("2025-03-09T02:30:00", "America/New_York", "UTC")).toBeNull();
  expect(inClock("2025-01-01", "unknown", "UTC")).toBeNull();
});
