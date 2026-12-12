// SPDX-License-Identifier: AGPL-3.0-or-later
// Display formats. Timestamps are shown as recorded, never converted to a zone.

export function bytes(n: number): string {
  const units = ["B", "kB", "MB", "GB", "TB"];
  let v = n;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${i === 0 ? v : v.toPrecision(3)} ${units[i]}`;
}

export function count(n: number): string {
  return n.toLocaleString("en-US");
}

/** An ISO timestamp as recorded ("2025-01-15T12:00:00.1") → "2025-01-15 12:00:00.1". */
export function stamp(iso: string | null): string {
  return iso ? iso.replace("T", " ").replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1") : "—";
}

/** When something happened on this computer ("2026-12-09T23:05:54.868512-03:00" →
 * "2026-12-09 23:05:54 -03:00"): seconds are enough, and the offset says which clock. */
export function when(iso: string | null): string {
  if (!iso) return "—";
  return iso
    .replace("T", " ")
    .replace(/\.\d+/, "")
    .replace(/([+-]\d\d:\d\d)$/, " $1");
}

/** A sampling step as a rate when it is under a second ("10 Hz"), else as a duration. */
export function sampling(stepS: number | null): string {
  if (!stepS) return "—";
  if (stepS < 1) return `${Number((1 / stepS).toPrecision(4))} Hz`;
  return duration(stepS * 1000);
}

export function duration(ms: number): string {
  const s = ms / 1000;
  if (s < 60) return `${Number(s.toPrecision(3))} s`;
  if (s < 3600) return `${Number((s / 60).toPrecision(3))} min`;
  if (s < 86400 * 2) return `${Number((s / 3600).toPrecision(3))} h`;
  return `${Number((s / 86400).toPrecision(3))} days`;
}

/** Milliseconds on the recorded clock → the ISO string the engine takes ("…T12:00:00.100"). */
export function isoFromMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 23);
}

/** A length of time people can read: "45 s", "7 min 05 s", "2 h 10 min". */
export function span(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const minutes = Math.floor(s / 60);
  if (minutes < 60) return `${minutes} min ${String(s % 60).padStart(2, "0")} s`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}
