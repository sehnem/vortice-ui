// SPDX-License-Identifier: AGPL-3.0-or-later
import { type FormContext, object, type Value } from "./SchemaForm";
import { type RecordValue, records, text } from "./stationState";
export function modelCatalog(
  context: FormContext,
  custom = records(context.values.instrument_models),
): Record<string, RecordValue> {
  const builtins = Object.fromEntries(
    Object.entries(context.schema["x-catalogs"]?.instrument_models ?? {}).map(([id, model]) => [
      id,
      object(model as Value),
    ]),
  );
  return {
    ...builtins,
    ...Object.fromEntries(
      custom.map((model) => [
        text(model.id),
        {
          ...builtins[text(model.base)],
          ...Object.fromEntries(Object.entries(model).filter(([, v]) => v !== null)),
        },
      ]),
    ),
  };
}

const KIND_GROUPS: Record<string, string> = {
  sonic: "Sonic anemometers",
  gas_analyzer: "Gas analyzers",
};

/** Models for a dropdown, grouped by what they measure. */
export function modelOptions(models: Record<string, RecordValue>) {
  const groups = new Map<string, { value: string; label: string }[]>();
  for (const id of Object.keys(models).sort()) {
    const kind = text(models[id]?.kind);
    const name = KIND_GROUPS[kind] ?? "Other instruments";
    groups.set(name, [...(groups.get(name) ?? []), { value: id, label: id }]);
  }
  return [...groups].map(([group, items]) => ({ group, items }));
}

const positive = (v: unknown) => typeof v === "number" && v > 0;

/**
 * What a model still lacks before processing can use it, in the library's terms: path
 * lengths and a response time, and for an integrated sonic (IRGASON) the same for its
 * analyzer head. Empty when the model is complete or unknown.
 */
export function modelProblems(models: Record<string, RecordValue>, id: string): string[] {
  const info = models[id];
  if (!info) return [];
  const lacks = (model: RecordValue, kind: string) => {
    const out: string[] = [];
    if (!positive(model.path_length_vertical_m)) out.push("vertical path length");
    if (kind === "gas_analyzer" && !positive(model.path_length_horizontal_m))
      out.push("horizontal path length");
    const response =
      kind === "gas_analyzer"
        ? positive(model.time_constant_s)
        : positive(model.time_constant_hz) || positive(model.time_constant_s);
    if (!response) out.push(kind === "gas_analyzer" ? "response time" : "response frequency");
    return out;
  };
  const kind = text(info.kind);
  const problems: string[] = [];
  if (kind === "sonic" || kind === "gas_analyzer") {
    const own = lacks(info, kind);
    if (own.length) problems.push(`${id} lacks its ${own.join(", ")}`);
  }
  const head = text(info.gas_head);
  if (kind === "sonic" && head) {
    const headInfo = models[head] ?? {};
    const own = lacks(headInfo, "gas_analyzer");
    if (own.length) problems.push(`its gas analyzer head ${head} lacks its ${own.join(", ")}`);
  }
  return problems;
}
