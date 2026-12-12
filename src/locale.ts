// SPDX-License-Identifier: AGPL-3.0-or-later
// WebKit on Linux can expose a POSIX locale ("C") as navigator.language.
// uPlot creates Intl.NumberFormat at module load, before React can catch errors.
export function validLocale(language: string): string {
  const tag = language.split(".")[0]?.replaceAll("_", "-") ?? "en-US";
  try {
    return Intl.getCanonicalLocales(tag)[0] ?? "en-US";
  } catch {
    return "en-US";
  }
}

if (typeof navigator !== "undefined") {
  const language = validLocale(navigator.language);
  if (language !== navigator.language) {
    Object.defineProperty(navigator, "language", { value: language, configurable: true });
  }
}
