// SPDX-License-Identifier: AGPL-3.0-or-later
import { object, type Value } from "./SchemaForm";
export type RecordValue = Record<string, Value>;
export const records = (value: Value | undefined): RecordValue[] =>
  Array.isArray(value) ? value.map(object) : [];
export const text = (value: Value | undefined): string => (value == null ? "" : String(value));
export const dateKey = (value: string): string =>
  value.length === 10 ? `${value}T00:00:00` : value.length === 16 ? `${value}:00` : value;
export function effectiveState(values: RecordValue, at?: string) {
  const positions: Record<string, RecordValue> = {};
  const variables: Record<string, RecordValue> = {};
  const equipment = Object.fromEntries(
    records(values.equipment).map((unit) => [text(unit.id), { ...unit }]),
  );
  // Stable order retains the file's order for simultaneous changes. Interval
  // annotations never change the configuration. Null means no update.
  const entries = records(values.log)
    .filter((e) => e.at && (!at || dateKey(text(e.at)) <= dateKey(at)))
    .sort((a, b) => dateKey(text(a.at)).localeCompare(dateKey(text(b.at))));
  for (const entry of entries) {
    // Vortice removes an old record before installing a replacement in the same entry.
    for (const removed of Array.isArray(entry.remove) ? entry.remove : []) {
      const [kind, ...rest] = text(removed).split(".");
      const id = rest.join(".");
      if (kind === "positions") delete positions[id];
      if (kind === "variables") delete variables[id];
    }
    for (const [kind, target] of [
      ["equipment", equipment],
      ["positions", positions],
      ["variables", variables],
    ] as const) {
      for (const [id, patch] of Object.entries(object(entry[kind]))) {
        target[id] = {
          ...target[id],
          ...Object.fromEntries(Object.entries(object(patch)).filter(([, v]) => v !== null)),
        };
      }
    }
  }
  return { positions, variables, equipment };
}
export function appendChange(
  values: RecordValue,
  at: string,
  changes: RecordValue,
  event = "installation",
): RecordValue {
  const log = records(values.log).map((e) => ({ ...e }));
  // Editing a mapping at its recorded date updates that record. It must not
  // produce two conflicting definitions at the same instant.
  const pending = { ...changes };
  for (const kind of ["positions", "variables"] as const) {
    const additions = { ...object(pending[kind]) };
    for (const [id, patch] of Object.entries(additions)) {
      const index = log.findIndex(
        (e) => e.at && dateKey(text(e.at)) === dateKey(at) && id in object(e[kind]),
      );
      if (index < 0) continue;
      const entry = log[index];
      if (entry)
        entry[kind] = {
          ...object(entry[kind]),
          [id]: { ...object(object(entry[kind])[id]), ...object(patch) },
        };
      delete additions[id];
    }
    if (Object.keys(additions).length) pending[kind] = additions;
    else delete pending[kind];
  }
  if (Object.keys(pending).length) log.push({ at: dateKey(at), event, ...pending });
  return { ...values, log };
}
/** Records a sensor replacement: from `at`, each of these positions is as given.
 *  Measurements stay mapped to the positions. Log entries only add settings to a
 *  position, so one the new sensor doesn't have (a tube, a lag window) is cleared
 *  by removing the position and installing it again in the same entry. */
export function replaceAt(
  values: RecordValue,
  at: string,
  positions: Record<string, RecordValue>,
): RecordValue {
  const before = effectiveState(values, at).positions;
  const log = records(values.log).map((e) => ({ ...e }));
  let added: RecordValue | undefined;
  for (const [name, record] of Object.entries(positions)) {
    let entry = log.find(
      (e) => e.at && dateKey(text(e.at)) === dateKey(at) && name in object(e.positions),
    );
    if (!entry) {
      if (!added) {
        added = { at: dateKey(at), event: "swap" };
        log.push(added);
      }
      entry = added;
    }
    const kept = Object.fromEntries(Object.entries(record).filter(([, v]) => v !== null));
    entry.positions = { ...object(entry.positions), [name]: kept };
    if (Object.keys(before[name] ?? {}).some((key) => kept[key] === undefined)) {
      const removed = Array.isArray(entry.remove) ? entry.remove : [];
      entry.remove = [...new Set([...removed, `positions.${name}`])];
    }
  }
  return { ...values, log };
}
export function uniqueId(base: string, used: string[]): string {
  const clean = base.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "sensor";
  let id = clean;
  let i = 2;
  while (used.includes(id)) id = `${clean}_${i++}`;
  return id;
}
