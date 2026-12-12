// SPDX-License-Identifier: AGPL-3.0-or-later
// Strings shared between screens, and the longer help texts, live in locales/en.json.
import en from "./locales/en.json";

type Key = keyof typeof en;

export function t(key: Key, vars: Record<string, string | number> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? `{${name}}`));
}
