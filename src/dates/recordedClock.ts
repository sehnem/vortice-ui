// SPDX-License-Identifier: AGPL-3.0-or-later
// Convert configuration boundaries only. Source timestamps stay as recorded.
export function inClock(value: string, source: string, target: string): string | null {
  if (!source || !target) return null;
  if (source === target) return value;
  const match = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}(?::\d{2})?)(\.\d+)?)?$/.exec(value);
  if (!match) return null;
  const wall = Date.parse(`${match[1]}T${match[2] ?? "00:00:00"}Z`);
  if (!Number.isFinite(wall)) return null;
  const offset = (zone: string, instant: number): number => {
    const fixed = /^UTC([+-])(\d{2}):(\d{2})$/.exec(zone);
    if (fixed) {
      const hours = Number(fixed[2]);
      const minutes = Number(fixed[3]);
      if (hours >= 24 || minutes >= 60) throw new Error("Invalid UTC offset");
      return (hours * 60 + minutes) * 60_000 * (fixed[1] === "+" ? 1 : -1);
    }
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(instant);
    const p = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`) - instant;
  };
  try {
    // Test both sides of a daylight-saving transition. Like the engine, choose
    // the earlier occurrence of an ambiguous time and refuse nonexistent times.
    const candidates = [-86_400_000, 0, 86_400_000]
      .map((delta) => wall - offset(source, wall + delta))
      .filter((instant) => instant + offset(source, instant) === wall);
    if (!candidates.length) return null;
    const instant = Math.min(...candidates);
    return `${new Date(instant + offset(target, instant)).toISOString().slice(0, 19)}${match[3] ?? ""}`;
  } catch {
    return null;
  }
}
