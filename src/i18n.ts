// SPDX-License-Identifier: LicenseRef-Proprietary
// Every visible string comes from a catalog, so languages are added without touching
// the screens.
import en from "./locales/en.json";

type Key = keyof typeof en;
const catalogs: Record<string, Record<Key, string>> = { en };
let current: Record<Key, string> = en;

export function setLanguage(lang: string): void {
  current = catalogs[lang] ?? en;
}

export function t(key: Key, vars: Record<string, string | number> = {}): string {
  return current[key].replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? `{${name}}`));
}
