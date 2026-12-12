// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "vitest";
import {
  clock,
  dailyMeans,
  diurnalBins,
  fingerprintGrid,
  isSigned,
  monthOf,
  niceTicks,
  passes,
  qcCounts,
  qcLevel,
  quantile,
  readout,
  robustRange,
  shortUnit,
} from "./chartData";

const DAY = 86400;
const HALF_HOUR = 1800;
// 2025-01-15 00:00 on the recorded clock
const START = Date.UTC(2025, 0, 15) / 1000;

test("flags map to three levels and a missing flag passes", () => {
  expect([0, 1, 2, 3, null].map((f) => qcLevel(f))).toEqual([0, 1, 2, 2, null]);
  expect(passes(null, 0)).toBe(true);
  expect(passes(1, 0)).toBe(false);
  expect(passes(1, 1)).toBe(true);
  expect(passes(2, 1)).toBe(false);
});

test("quality counts only cover periods that have a value", () => {
  const counts = qcCounts([1, null, 3, 4, 5], [0, 0, 1, 2, null]);
  expect(counts).toEqual({ good: 1, care: 1, poor: 1, unflagged: 1, valid: 4 });
});

test("quantiles interpolate and ranges ignore the extremes", () => {
  expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
  expect(quantile([], 0.5)).toBeNaN();
  const values = Array.from({ length: 101 }, (_, i) => i);
  expect(robustRange([...values, 10000])?.[1]).toBeLessThan(110);
  expect(robustRange([null])).toBeNull();
});

test("a variable is signed when both signs are common", () => {
  expect(isSigned([-5, -4, 3, 4, 5, 6])).toBe(true);
  expect(isSigned([1, 2, 3, 4])).toBe(false);
  expect(isSigned(Array.from({ length: 100 }, (_, i) => (i === 0 ? -1 : i)))).toBe(false);
});

test("the typical day groups periods by time of day and respects the quality limit", () => {
  const times = [0, 1, 2].flatMap((d) => [START + d * DAY, START + d * DAY + HALF_HOUR]);
  const values = [10, 1, 20, 2, 30, 3];
  const flags = [0, 0, 1, 0, 2, 0];
  const all = diurnalBins(times, values, flags, 2, HALF_HOUR);
  expect(all).toHaveLength(48);
  expect(all[0]).toMatchObject({ n: 3, mean: 20, p50: 20, p25: 15, p75: 25, hour: 0.25 });
  const best = diurnalBins(times, values, flags, 0, HALF_HOUR);
  expect(best[0]).toMatchObject({ n: 1, mean: 10 });
  expect(best[1]).toMatchObject({ n: 3, mean: 2 });
  expect(best[2]).toMatchObject({ n: 0, mean: null, p50: null });
});

test("the typical day can be limited to some periods", () => {
  const times = [START, START + 40 * DAY];
  const january = diurnalBins(times, [1, 100], undefined, 2, HALF_HOUR, (t) => monthOf(t) === 0);
  expect(january[0]).toMatchObject({ n: 1, mean: 1 });
  expect(monthOf(START + 40 * DAY)).toBe(1);
});

test("the fingerprint grid keeps gaps as gaps", () => {
  const times = [START, START + HALF_HOUR, START + 2 * DAY + 3 * HALF_HOUR];
  const grid = fingerprintGrid(times, [1, null, 4], [0, 0, 2], 1, HALF_HOUR);
  expect(grid).toMatchObject({ days: 3, rows: 48 });
  expect(grid.value[0]).toBe(1);
  expect(grid.value[1]).toBeNaN(); // no value
  expect(grid.value[2 * 48 + 3]).toBeNaN(); // flag 2 is above the limit
  expect(grid.flag[0]).toBe(0);
  const loose = fingerprintGrid(times, [1, null, 4], [0, 0, 2], 2, HALF_HOUR);
  expect(loose.value[2 * 48 + 3]).toBe(4);
  expect(loose.flag[2 * 48 + 3]).toBe(2);
});

test("an empty series gives an empty grid", () => {
  expect(fingerprintGrid([], [], undefined, 2, HALF_HOUR).days).toBe(0);
});

test("ticks are round numbers inside the range", () => {
  expect(niceTicks(0, 100, 5)).toEqual([0, 20, 40, 60, 80, 100]);
  expect(niceTicks(-1, 1, 4)).toEqual([-1, -0.5, 0, 0.5, 1]);
  expect(niceTicks(3, 3)).toEqual([3]);
});

test("units and numbers are short enough to read", () => {
  expect(shortUnit("µmol m-2 s-1 (H2O: mmol m-2 s-1)")).toBe("µmol m-2 s-1");
  expect(shortUnit(null)).toBe("");
  expect(readout(1234.567)).toBe("1,235");
  expect(readout(0.004567)).toBe("0.0046");
  expect(readout(0.4567)).toBe("0.457");
  expect(readout(null)).toBe("—");
  expect(clock(START + 12.5 * 3600)).toBe("2025-01-15 12:30");
});

test("a daily mean needs at least half of the day's periods and respects the quality limit", () => {
  const day = (d: number, n: number) =>
    Array.from({ length: n }, (_, i) => START + d * DAY + i * HALF_HOUR);
  const times = [...day(0, 48), ...day(1, 10), ...day(2, 30)];
  const values = [...Array(48).fill(10), ...Array(10).fill(99), ...Array(30).fill(20)];
  const flags = [...Array(48).fill(0), ...Array(10).fill(0), ...Array(30).fill(0)];
  flags[48 + 10] = 2; // the first period of the third day is discarded
  const all = dailyMeans(times, values, flags, 2, HALF_HOUR);
  expect(all.values).toEqual([10, 20]); // the sparse day is left out
  expect(all.n).toEqual([48, 30]);
  expect(all.times[0]).toBe(START + DAY / 2);
  expect(dailyMeans(times, values, flags, 1, HALF_HOUR).n).toEqual([48, 29]);
});
