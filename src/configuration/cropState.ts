// SPDX-License-Identifier: AGPL-3.0-or-later
// Crops on the field over time: the station's `plantings` and their `crops` registry.
import type { DateHint } from "../engine";
import { object } from "./SchemaForm";
import { dateKey, type RecordValue, records, text, uniqueId } from "./stationState";

/** The station-log events that record crop management rather than a sensor change. */
export const managementEvents = new Set([
  "emergence",
  "cutting",
  "grazing_start",
  "grazing_end",
  "tillage",
  "irrigation",
  "fertilization",
  "burning",
  "land_cover_change",
]);

export interface Height {
  at: string;
  height_m: number;
  note?: string | null;
  source?: string | null;
}
export interface Planting {
  id: string;
  crop: string;
  planted: string | null;
  harvested: string | null;
  permanent: boolean;
  stubble_height_m: number;
  heights: Height[];
  note?: string | null;
  source?: string | null;
}
export type Unit = "cm" | "m";

export const toMeters = (value: number, unit: Unit) =>
  Number((unit === "cm" ? value / 100 : value).toFixed(6));
export const fromMeters = (value: number, unit: Unit) =>
  Number((unit === "cm" ? value * 100 : value).toFixed(4));
export const showHeight = (meters: number) =>
  meters < 2 ? `${Number((meters * 100).toFixed(1))} cm` : `${Number(meters.toFixed(2))} m`;
/** A recorded date as people read it, with its time only when it is not midnight. */
export const showDate = (value: string) =>
  dateKey(value).replace("T", " ").replace(" 00:00:00", "");
export const epoch = (value: string) => Date.parse(`${dateKey(value)}Z`);

export const plantings = (values: RecordValue): Planting[] =>
  records(values.plantings)
    .map((p) => ({
      id: text(p.id),
      crop: text(p.crop),
      planted: p.planted ? text(p.planted) : null,
      harvested: p.harvested ? text(p.harvested) : null,
      permanent: p.permanent === true,
      stubble_height_m: Number(p.stubble_height_m ?? 0),
      heights: records(p.heights)
        .map((h) => ({
          at: text(h.at),
          height_m: Number(h.height_m),
          note: h.note == null ? null : text(h.note),
          source: h.source == null ? null : text(h.source),
        }))
        .sort((a, b) => dateKey(a.at).localeCompare(dateKey(b.at))),
      note: p.note == null ? null : text(p.note),
      source: p.source == null ? null : text(p.source),
    }))
    .sort((a, b) => startKey(a).localeCompare(startKey(b)));

const startKey = (p: Planting) => dateKey(p.planted ?? p.heights[0]?.at ?? "0000-01-01");

export function cropName(values: RecordValue, key: string) {
  const crop = object(object(values.crops)[key]);
  return {
    name: text(crop.name) || key,
    variety: text(crop.variety),
  };
}
export function cycleTitle(values: RecordValue, p: Planting) {
  const { name, variety } = cropName(values, p.crop);
  return variety ? `${name} · ${variety}` : name;
}
export function cropChoices(values: RecordValue) {
  return Object.keys(object(values.crops)).map((id) => {
    const { name, variety } = cropName(values, id);
    return { value: id, label: [name, variety, id].filter(Boolean).join(" · ") };
  });
}

/** One row per crop sharing the field, so overlapping crops are drawn one under the other. */
export function lanes(list: Planting[]): number[] {
  const free: number[] = [];
  return list.map((p) => {
    const start = p.planted ? epoch(p.planted) : Number.NEGATIVE_INFINITY;
    const end = p.harvested ? epoch(p.harvested) : Number.POSITIVE_INFINITY;
    let lane = free.findIndex((until) => until <= start);
    if (lane < 0) lane = free.length;
    free[lane] = end;
    return lane;
  });
}

/** The registry key for a name and variety. A crop only this planting uses is renamed
 *  in place, so processing settings that name its key keep working. */
export function cropKey(
  values: RecordValue,
  name: string,
  variety: string,
  planting?: Planting,
): { crops: RecordValue; key: string } {
  const crops = object(values.crops);
  const same = (v: string) => v.trim().toLocaleLowerCase();
  const found = Object.keys(crops).find((key) => {
    const c = cropName(values, key);
    return same(c.name) === same(name) && same(c.variety) === same(variety);
  });
  if (found) return { crops, key: found };
  const old = planting?.crop;
  const onlyMine = old && plantings(values).filter((p) => p.crop === old).length === 1;
  const key = onlyMine
    ? old
    : uniqueId([name, variety].filter(Boolean).join(" "), Object.keys(crops));
  return {
    key,
    crops: {
      ...crops,
      [key]: { ...object(crops[key]), name: name.trim(), variety: variety.trim() || null },
    },
  };
}

export function plantingId(values: RecordValue, crop: string, planted: string | null) {
  const taken = plantings(values).map((p) => p.id);
  return uniqueId([crop, planted?.slice(0, 4)].filter(Boolean).join(" "), taken);
}

/** Adds or replaces one planting, keeping them in time order. */
export function withPlanting(values: RecordValue, planting: Planting): RecordValue {
  const others = plantings(values).filter((p) => p.id !== planting.id);
  const list = [...others, planting].sort((a, b) => startKey(a).localeCompare(startKey(b)));
  return { ...values, plantings: list as unknown as RecordValue[] };
}

type PlantingProblem =
  | { kind: "planted" | "order" }
  | { kind: "outside" | "twice" | "height"; at: string };

/** What makes a planting impossible; the engine refuses the same things on save. */
export function problem(p: Planting): PlantingProblem | null {
  if (!p.planted && !p.permanent) return { kind: "planted" };
  if (p.planted && p.harvested && dateKey(p.harvested) <= dateKey(p.planted))
    return { kind: "order" };
  const seen = new Set<string>();
  for (const h of p.heights) {
    const at = dateKey(h.at);
    if (!(h.height_m >= 0)) return { kind: "height", at: h.at };
    if (seen.has(at)) return { kind: "twice", at: h.at };
    seen.add(at);
    if ((p.planted && at < dateKey(p.planted)) || (p.harvested && at > dateKey(p.harvested)))
      return { kind: "outside", at: h.at };
  }
  return null;
}

export type DateOrder = "ymd" | "dmy" | "mdy";

/** Rows of "date, height" pasted from a spreadsheet. The date order is chosen, never
 *  guessed; with tabs or semicolons between the columns a decimal comma is read. */
export function parseRows(source: string, order: DateOrder): { at: string; value: number }[] {
  const out: { at: string; value: number }[] = [];
  source.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const separator = /[\t;]/.test(line) ? /[\t;]+/ : /,/;
    const [date = "", raw = ""] = line.split(separator).map((c) => c.trim());
    const parts = date.split(/[-/.]/).map(Number);
    const [y, m, d] =
      order === "ymd"
        ? parts
        : order === "dmy"
          ? [parts[2], parts[1], parts[0]]
          : [parts[2], parts[0], parts[1]];
    const value = raw === "" ? Number.NaN : Number(raw.replace(",", "."));
    const day = new Date(Date.UTC(y ?? 0, (m ?? 0) - 1, d ?? 0));
    const valid =
      parts.length === 3 &&
      (y ?? 0) > 1900 &&
      day.getUTCMonth() === (m ?? 0) - 1 &&
      day.getUTCDate() === d;
    if (!valid || !(value >= 0)) {
      // A first line that is not data is a header.
      if (i === 0 && Number.isNaN(value)) return;
      throw new Error(`${i + 1}: ${line.trim()}`);
    }
    out.push({ at: day.toISOString().slice(0, 10), value });
  });
  return out;
}

/** Canopy height files entered before the crops were recorded. */
export const unassignedSeries = (values: RecordValue) =>
  records(values.series).filter((s) => s.quantity === "canopy_height" && s.file);
/** Once crops hold the heights, a height file may not be linked any more. */
export const withoutHeightFiles = (values: RecordValue): RecordValue => ({
  ...values,
  series: records(values.series).flatMap((s) =>
    s.quantity !== "canopy_height" || !s.file ? [s] : s.variable ? [{ ...s, file: null }] : [],
  ),
});

/** Date suggestions that open the calendar next to `value`, ahead of the others. */
export const near = (
  value: string | null | undefined,
  source: string,
  timezone: string,
  hints: DateHint[] = [],
): DateHint[] => (value ? [{ kind: "observation", value, source, timezone }, ...hints] : hints);
