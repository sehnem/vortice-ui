// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { bytes, duration, isoFromMs, sampling, stamp, when } from "./format";

describe("format", () => {
  it("shows sizes, rates and durations", () => {
    expect(bytes(512)).toBe("512 B");
    expect(bytes(12_345_678)).toBe("12.3 MB");
    expect(sampling(0.1)).toBe("10 Hz");
    expect(sampling(0.05)).toBe("20 Hz");
    expect(sampling(1800)).toBe("30 min");
    expect(sampling(null)).toBe("—");
    expect(duration(7_200_000)).toBe("2 h");
  });

  it("keeps timestamps as recorded", () => {
    expect(stamp("2025-01-15T12:00:00.1")).toBe("2025-01-15 12:00:00.1");
    expect(isoFromMs(Date.UTC(2025, 0, 15, 12, 0, 0, 100))).toBe("2025-01-15T12:00:00.100");
  });
});

describe("when", () => {
  it("keeps seconds and the clock offset, and nothing finer", () => {
    expect(when("2026-12-09T23:05:54.868512-03:00")).toBe("2026-12-09 23:05:54 -03:00");
    expect(when("2026-12-09T23:05:54+00:00")).toBe("2026-12-09 23:05:54 +00:00");
    expect(when(null)).toBe("—");
  });
});
