// SPDX-License-Identifier: AGPL-3.0-or-later
// One look for every chart: the same axis colors in both appearances, and axis labels in the
// app's own formats (24-hour recorded clock, en-US numbers) rather than uPlot's locale defaults.
import uPlot from "uplot";

export function axisColor(scheme: "light" | "dark"): string {
  return scheme === "dark" ? "#8b9ca8" : "#4d6573";
}

/** Room between time ticks, so a date or a clock with seconds never touches its neighbor. */
export const timeSpace = 90;
/** Room at the right edge for the last tick label, which is centered on its tick. */
export const plotPadding: [null, number, null, null] = [null, 28, null, null];

const gridStyle = { stroke: "rgba(128, 128, 128, 0.14)", width: 1 };
const tickStyle = { stroke: "rgba(128, 128, 128, 0.3)", width: 1 };

/** The stroke, grid and tick look shared by every axis; callers add what is theirs. */
export const axisStyle = (stroke: string) => ({ stroke, grid: gridStyle, ticks: tickStyle });

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 });
// Built on first use: uPlot is only touched once a chart is actually drawn.
const formats = new Map<string, (d: Date) => string>();
function format(template: string, d: Date): string {
  let f = formats.get(template);
  if (!f) {
    f = uPlot.fmtDate(template);
    formats.set(template, f);
  }
  return f(d);
}

/** Timestamps are the recorded clock, shown as written (never converted to the viewer's zone). */
export const recordedClock = (ts: number): Date => uPlot.tzDate(new Date(ts * 1000), "Etc/UTC");

/** Tick labels for a numeric axis. */
export function numberValues(_u: uPlot, splits: number[]): string[] {
  return splits.map((v) => number.format(v));
}

/** Tick labels for a time axis: dates from a day up, otherwise the clock; midnight shows the date. */
export function timeValues(
  _u: uPlot,
  splits: number[],
  _axis: number,
  _space: number,
  incr: number,
): string[] {
  return splits.map((ts) => {
    const d = recordedClock(ts);
    if (incr >= 86400) return format("{YYYY}-{MM}-{DD}", d);
    if (d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0)
      return format("{MM}-{DD}", d);
    if (incr < 1) return format("{HH}:{mm}:{ss}.{fff}", d);
    return format(incr < 60 ? "{HH}:{mm}:{ss}" : "{HH}:{mm}", d);
  });
}
