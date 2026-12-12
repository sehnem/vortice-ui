// SPDX-License-Identifier: AGPL-3.0-or-later
// What the charts compute from a run's flux table. Pure: values in, numbers out. The values are
// the output's own; nothing here fills, smooths or converts them, and timestamps stay the
// recorded clock (seconds since 1970 of the wall-clock time, no zone applied).

export type Num = number | null;
/** The most doubtful quality flag a chart accepts: 0 only, 0 and 1, or every flag. */
export type Quality = 0 | 1 | 2;

const DAY = 86400;

/** 0 best, 1 use with care, 2 discard; null when the period has no flag. */
export function qcLevel(flag: Num | undefined): Quality | null {
  if (flag == null || !Number.isFinite(flag)) return null;
  return flag <= 0 ? 0 : flag <= 1 ? 1 : 2;
}

/** A period passes when it has no flag (the variable has none) or its flag is within `max`. */
export function passes(flag: Num | undefined, max: Quality): boolean {
  const level = qcLevel(flag);
  return level === null || level <= max;
}

/** How many of the periods that have a value carry each flag; `unflagged` have none. */
export function qcCounts(values: Num[], flags: Num[] | undefined) {
  const counts = { good: 0, care: 0, poor: 0, unflagged: 0, valid: 0 };
  for (let i = 0; i < values.length; i++) {
    if (values[i] == null) continue;
    counts.valid++;
    const level = qcLevel(flags?.[i]);
    if (level === 0) counts.good++;
    else if (level === 1) counts.care++;
    else if (level === 2) counts.poor++;
    else counts.unflagged++;
  }
  return counts;
}

/** The q-quantile (0..1) of an ascending list, interpolating between neighbours. */
export function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return Number.NaN;
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return (sorted[lo] ?? 0) + ((sorted[hi] ?? 0) - (sorted[lo] ?? 0)) * (at - lo);
}

const finite = (values: Num[]): number[] =>
  values.filter((v): v is number => v != null && Number.isFinite(v)).sort((a, b) => a - b);

/** The span of the middle of the values (default 2nd to 98th percentile), so a few extremes
 *  do not wash out a colour scale; null without values. */
export function robustRange(values: Num[], lo = 0.02, hi = 0.98): [number, number] | null {
  const sorted = finite(values);
  if (!sorted.length) return null;
  return [quantile(sorted, lo), quantile(sorted, hi)];
}

/** A y or x scale holding [lo, hi] with some room around it (a share of the extent). */
export function padded(lo: number, hi: number, share: number): [number, number] {
  const pad = (hi - lo) * share || Math.abs(hi) * 0.1 || 1;
  return [lo - pad, hi + pad];
}

/** Whether zero is a meaningful middle: both signs are common (each at least 5% of values). */
export function isSigned(values: Num[]): boolean {
  const sorted = finite(values);
  if (!sorted.length) return false;
  const negative = sorted.filter((v) => v < 0).length;
  const positive = sorted.filter((v) => v > 0).length;
  return negative >= sorted.length * 0.05 && positive >= sorted.length * 0.05;
}

const dayOf = (t: number) => Math.floor(t / DAY);
const secondOfDay = (t: number) => t - dayOf(t) * DAY;
/** Calendar month (0-11) of a recorded time. */
export const monthOf = (t: number) => new Date(t * 1000).getUTCMonth();

export interface DiurnalBin {
  /** Hour of day at the start and at the middle of the averaging period. */
  start: number;
  hour: number;
  n: number;
  mean: number | null;
  p25: number | null;
  p50: number | null;
  p75: number | null;
}

/** The typical day: for each time of day, the mean, median and quartiles over the periods that
 *  have a value and pass the quality limit. `select` narrows to some periods (a month). */
export function diurnalBins(
  times: number[],
  values: Num[],
  flags: Num[] | undefined,
  max: Quality,
  step: number,
  select: (t: number) => boolean = () => true,
): DiurnalBin[] {
  const rows = Math.max(1, Math.round(DAY / step));
  const buckets: number[][] = Array.from({ length: rows }, () => []);
  for (let i = 0; i < times.length; i++) {
    const v = values[i];
    const t = times[i] as number;
    if (v == null || !Number.isFinite(v) || !passes(flags?.[i], max) || !select(t)) continue;
    buckets[Math.min(rows - 1, Math.floor(secondOfDay(t) / step))]?.push(v);
  }
  return buckets.map((bucket, r) => {
    const sorted = bucket.sort((a, b) => a - b);
    const n = sorted.length;
    return {
      start: (r * step) / 3600,
      hour: ((r + 0.5) * step) / 3600,
      n,
      mean: n ? sorted.reduce((a, b) => a + b, 0) / n : null,
      p25: n ? quantile(sorted, 0.25) : null,
      p50: n ? quantile(sorted, 0.5) : null,
      p75: n ? quantile(sorted, 0.75) : null,
    };
  });
}

/** One mean per calendar day, from the periods that have a value and pass the quality limit;
 *  days with fewer than half their periods are left out rather than averaged from a few. */
export function dailyMeans(
  times: number[],
  values: Num[],
  flags: Num[] | undefined,
  max: Quality,
  step: number,
): { times: number[]; values: number[]; n: number[] } {
  const need = Math.ceil(DAY / step / 2);
  const out = { times: [] as number[], values: [] as number[], n: [] as number[] };
  let day = Number.NaN;
  let sum = 0;
  let n = 0;
  const close = () => {
    if (n >= need) {
      out.times.push(day * DAY + DAY / 2);
      out.values.push(sum / n);
      out.n.push(n);
    }
    sum = 0;
    n = 0;
  };
  for (let i = 0; i < times.length; i++) {
    const v = values[i];
    const t = times[i] as number;
    if (dayOf(t) !== day) {
      close();
      day = dayOf(t);
    }
    if (v != null && Number.isFinite(v) && passes(flags?.[i], max)) {
      sum += v;
      n++;
    }
  }
  close();
  return out;
}

interface Grid {
  /** Day number (days since 1970) of the first column. */
  firstDay: number;
  days: number;
  /** Periods per day: the rows. */
  rows: number;
  /** Row-major by day: `value[day * rows + row]`, NaN where there is none. */
  value: Float32Array;
  flag: Int8Array;
}

/** Day by time of day: one cell per period, left empty where it has no value or is above the
 *  quality limit, so gaps show as gaps. */
export function fingerprintGrid(
  times: number[],
  values: Num[],
  flags: Num[] | undefined,
  max: Quality,
  step: number,
): Grid {
  const rows = Math.max(1, Math.round(DAY / step));
  if (!times.length)
    return { firstDay: 0, days: 0, rows, value: new Float32Array(0), flag: new Int8Array(0) };
  const firstDay = dayOf(times[0] as number);
  const days = dayOf(times[times.length - 1] as number) - firstDay + 1;
  const value = new Float32Array(days * rows).fill(Number.NaN);
  const flag = new Int8Array(days * rows).fill(-1);
  for (let i = 0; i < times.length; i++) {
    const v = values[i];
    const t = times[i] as number;
    if (v == null || !Number.isFinite(v) || !passes(flags?.[i], max)) continue;
    const cell =
      (dayOf(t) - firstDay) * rows + Math.min(rows - 1, Math.floor(secondOfDay(t) / step));
    value[cell] = v;
    flag[cell] = qcLevel(flags?.[i]) ?? -1;
  }
  return { firstDay, days, rows, value, flag };
}

/** Round tick values covering [min, max], about `target` of them. */
export function niceTicks(min: number, max: number, target = 6): number[] {
  if (!(max > min)) return [min];
  const raw = (max - min) / target;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * power >= raw) ?? 10) * power;
  const ticks: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step)
    ticks.push(Number(v.toPrecision(12)));
  return ticks;
}

/** The part of a unit before an alternative in brackets: "µmol m-2 s-1 (H2O: mmol m-2 s-1)"
 *  is drawn as "µmol m-2 s-1". */
export const shortUnit = (unit: string | null | undefined): string =>
  (unit ?? "").replace(/\s*\(.*$/, "").trim();

/** A recorded time as "YYYY-MM-DD HH:mm". */
export function clock(t: number): string {
  return new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ");
}

/** A number for a readout: enough digits to tell neighbours apart, never exponent noise. */
export function readout(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  const digits = a >= 1000 ? 0 : a >= 100 ? 1 : a >= 1 ? 2 : a >= 0.01 ? 3 : 4;
  return v.toLocaleString("en-US", { maximumFractionDigits: digits });
}
