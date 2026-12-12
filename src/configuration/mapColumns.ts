// SPDX-License-Identifier: AGPL-3.0-or-later

import { inClock } from "../dates/recordedClock";
import type { ColumnHeader, DateHint } from "../engine";
import { object, type Value } from "./SchemaForm";
import { dateKey, effectiveState, type RecordValue, records, text } from "./stationState";
import { distinctUnits } from "./unitChoices";

export interface ColumnEvidence {
  files: number;
  units: { value: string; files: number; sources: string[] }[];
}
export function mappingDate(
  values: RecordValue,
  stream: string,
  timezone: string | undefined,
  hints: DateHint[] = [],
): string {
  const fromData = hints.find((h) => h.kind === "data_start" && h.source === stream);
  const fromMapping = records(values.log)
    .filter((e) => Object.values(object(e.variables)).some((v) => object(v).stream === stream))
    .sort((a, b) => dateKey(text(a.at)).localeCompare(dateKey(text(b.at))))[0];
  return (
    text(fromMapping?.at) ||
    (fromData && timezone ? inClock(fromData.value, fromData.timezone, timezone) : null) ||
    ""
  );
}
export function collectHeaders(
  headers: ColumnHeader[],
  previous: Record<string, ColumnEvidence> = {},
) {
  const result = structuredClone(previous);
  for (const header of headers) {
    if (header.error) continue;
    for (const column of header.columns ?? []) {
      const item = result[column.name] ?? { files: 0, units: [] };
      result[column.name] = item;
      item.files++;
      if (!column.unit) continue;
      let unit = item.units.find((u) => u.value === column.unit);
      if (!unit) {
        unit = { value: column.unit, files: 0, sources: [] };
        item.units.push(unit);
      }
      unit.files++;
      const source = `${header.path} · ${column.source ?? ""}`;
      if (unit.sources.length < 3 && !unit.sources.includes(source)) unit.sources.push(source);
    }
  }
  return result;
}
export function headerUnit(evidence: ColumnEvidence | undefined, complete: boolean): string | null {
  const unit = evidence?.units[0];
  return complete &&
    evidence &&
    !headerUnitsConflict(evidence) &&
    unit &&
    evidence.units.reduce((sum, item) => sum + item.files, 0) === evidence.files
    ? unit.value
    : null;
}
export function headerUnitsConflict(evidence: ColumnEvidence | undefined): boolean {
  return distinctUnits(evidence?.units.map((unit) => unit.value) ?? []).length > 1;
}

// A replacement removes the prior binding before installing its full definition.
// This also permits unlinking equipment: null in an ordinary patch means "keep".
function normalized(value: Value): Value {
  if (Array.isArray(value)) return value.map(normalized);
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== null)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, v]) => [key, normalized(v)]),
    );
  return value;
}
export function sameMapping(a: RecordValue | undefined, b: RecordValue): boolean {
  return !!a && JSON.stringify(normalized(a)) === JSON.stringify(normalized(b));
}
export function replaceMapping(
  values: RecordValue,
  at: string,
  id: string,
  mapping: RecordValue,
): RecordValue {
  if (sameMapping(effectiveState(values, at).variables[id], mapping)) return values;
  const log = records(values.log).map((entry) => ({ ...entry }));
  const index = log.findIndex(
    (e) => dateKey(text(e.at)) === dateKey(at) && id in object(e.variables),
  );
  const prior = effectiveState({
    ...values,
    log: log.filter(
      (entry, i) =>
        dateKey(text(entry.at)) < dateKey(at) ||
        (dateKey(text(entry.at)) === dateKey(at) && (index < 0 || i < index)),
    ),
  });
  const remove = prior.variables[id] ? [`variables.${id}`] : [];
  if (index >= 0 && sameMapping(prior.variables[id], mapping)) {
    const entry = log[index];
    if (entry) {
      const variables = { ...object(entry.variables) };
      delete variables[id];
      log[index] = {
        ...entry,
        variables,
        remove: (Array.isArray(entry.remove) ? entry.remove : []).filter(
          (item) => item !== `variables.${id}`,
        ),
      };
    }
    return { ...values, log };
  }
  const changes: RecordValue = {
    remove,
    variables: { [id]: mapping },
  };
  if (index >= 0) {
    const entry = log[index];
    if (entry)
      log[index] = {
        ...entry,
        remove: [...new Set([...(Array.isArray(entry.remove) ? entry.remove : []), ...remove])],
        variables: { ...object(entry.variables), [id]: mapping },
      };
  } else log.push({ at: dateKey(at), event: "program_change", ...changes });
  return { ...values, log };
}
