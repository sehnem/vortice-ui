// SPDX-License-Identifier: AGPL-3.0-or-later
import { mappingDate } from "../configuration/columnMapping";
import { modelCatalog } from "../configuration/models";
import { type FormContext, object } from "../configuration/SchemaForm";
import type { SensorMeasurement } from "../configuration/sensorMapping";
import { sensorPresets } from "../configuration/sensorMapping";
import {
  dateKey,
  effectiveState,
  type RecordValue,
  records,
  text,
} from "../configuration/stationState";

export interface SetupDraft {
  version: 1;
  step: number;
  values: RecordValue;
  mounts: Record<string, RecordValue>;
  labels: Record<string, string>;
  confirmed: string[];
  excluded: string[];
  active: string;
  rows: Record<string, SensorMeasurement[]>;
  outputs: Record<string, string>;
  mountEdits?: string[];
}
export function freshSetup(values: RecordValue): SetupDraft {
  const state = effectiveState(values);
  return {
    version: 1,
    step: records(values.equipment).length ? (records(values.streams).length ? 2 : 1) : 0,
    values,
    mounts: Object.fromEntries(
      Object.values(state.positions)
        .filter((p) => p.unit)
        .map((p) => [text(p.unit), p]),
    ),
    labels: {},
    confirmed: [],
    excluded: [],
    active: "",
    rows: {},
    outputs: {},
  };
}
/** When the sensor was first installed, or "" if the log never places it. */
function firstInstallation(values: RecordValue, sensor: string) {
  return (
    records(values.log)
      .filter((e) => Object.values(object(e.positions)).some((p) => object(p).unit === sensor))
      .map((e) => text(e.at))
      .filter(Boolean)
      .sort((a, b) => dateKey(a).localeCompare(dateKey(b)))[0] ?? ""
  );
}
export function sensorTasks(context: FormContext) {
  return records(context.values.equipment).flatMap((sensor) => {
    const installed = firstInstallation(context.values, text(sensor.id));
    const presets = sensorPresets(context, text(sensor.model));
    const integrated =
      (text(modelCatalog(context)[text(sensor.model)]?.base) || sensor.model) === "irgason";
    return records(context.values.streams).flatMap((stream) =>
      (integrated ? ["sonic", "gas"] : [""]).map((group) => {
        const streamStart = mappingDate(
          context.values,
          text(stream.id),
          context.timezone,
          context.dateHints,
        );
        // A sensor put up after the data begins is mapped from its own installation.
        const at =
          streamStart && installed && dateKey(installed) > dateKey(streamStart)
            ? installed
            : streamStart;
        const state = effectiveState(context.values, at || undefined);
        const position = Object.entries(state.positions).find(
          ([id, p]) =>
            p.unit === sensor.id &&
            (!integrated ||
              Object.values(state.variables).some((v) => v.position === id && v.role === "gas") ===
                (group === "gas")),
        )?.[0];
        return {
          key: `${sensor.id}:${stream.id}:${group}`,
          sensor,
          stream: text(stream.id),
          at,
          presets: integrated ? presets.filter((p) => p.group === group) : presets,
          position: position || `${sensor.id}${group ? `_${group}` : ""}`,
          existing: !!position,
        };
      }),
    );
  });
}
/** The source columns of each stream that no measurement reads. */
export function unusedColumns(context: FormContext): [string, string[]][] {
  return records(context.values.streams).map((stream) => {
    const at = mappingDate(context.values, text(stream.id), context.timezone, context.dateHints);
    const used = Object.values(effectiveState(context.values, at || undefined).variables)
      .filter((v) => v.stream === stream.id)
      .map((v) => v.column);
    return [
      text(stream.id),
      (context.columns[text(stream.id)] || []).filter(
        (c) => c !== "TIMESTAMP" && !used.includes(c),
      ),
    ];
  });
}
