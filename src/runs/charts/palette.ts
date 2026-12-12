// SPDX-License-Identifier: AGPL-3.0-or-later
// The colours of the output charts: the validated data-visualisation palette (one series hue,
// the status colours for quality flags, one-hue sequential and blue-red diverging ramps).
// Dark mode is its own set of steps against the app's dark surface, not an inversion.
import { useComputedColorScheme } from "@mantine/core";

type Scheme = "light" | "dark";

export interface ChartColors {
  scheme: Scheme;
  surface: string;
  /** Marks of one variable, and quality flag 0. */
  series: string;
  /** A second series beside the first (never on a chart that shows quality flags). */
  second: string;
  /** Quality flag 1 (use with care) and 2 (discard): status colours, always with a label. */
  care: string;
  poor: string;
  axis: string;
  /** Colour stops of the ramps, lowest to highest. */
  sequential: string[];
  diverging: string[];
}

const BLUE_STEPS = [
  "#cce3fd",
  "#b6d5f8",
  "#9dc8f7",
  "#84b9f3",
  "#6aabf1",
  "#519ced",
  "#338ced",
  "#257de0",
  "#2370cd",
  "#1b64be",
  "#1757ac",
  "#0f4a96",
  "#0e3d7e",
];

const LIGHT: ChartColors = {
  scheme: "light",
  surface: "#ffffff",
  series: "#257de0",
  second: "#f47230",
  care: "#fbb315",
  poor: "#dc3c3d",
  axis: "#4d6573",
  // The lightest step is "near zero" and recedes toward the surface.
  sequential: BLUE_STEPS,
  diverging: ["#1757ac", "#6aabf1", "#efefef", "#ef8a85", "#c8323a"],
};

const DARK: ChartColors = {
  scheme: "dark",
  surface: "#121c25",
  series: "#338ced",
  second: "#e76624",
  care: "#fbb315",
  poor: "#dc3c3d",
  axis: "#8b9ca8",
  // On a dark surface "near zero" is the dark end.
  sequential: [...BLUE_STEPS].reverse(),
  diverging: ["#5ea9f5", "#2a5f9b", "#383838", "#9b3d3f", "#f07475"],
};

const chartColors = (scheme: Scheme): ChartColors => (scheme === "dark" ? DARK : LIGHT);

export function useChartColors(): ChartColors {
  return chartColors(useComputedColorScheme("light"));
}

export function rgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** `steps` evenly spaced colours along the stops, as [r, g, b] (linear between stops). */
export function colorRamp(stops: string[], steps = 256): [number, number, number][] {
  const points = stops.map(rgb);
  return Array.from({ length: steps }, (_, i) => {
    const at = (i / Math.max(1, steps - 1)) * (points.length - 1);
    const lo = Math.min(points.length - 2, Math.floor(at));
    const [r0 = 0, g0 = 0, b0 = 0] = points[lo] ?? [];
    const [r1 = 0, g1 = 0, b1 = 0] = points[lo + 1] ?? [];
    const f = at - lo;
    return [
      Math.round(r0 + (r1 - r0) * f),
      Math.round(g0 + (g1 - g0) * f),
      Math.round(b0 + (b1 - b0) * f),
    ];
  });
}

/** The CSS gradient of a ramp, for its legend bar. */
export const gradient = (stops: string[]) => `linear-gradient(to right, ${stops.join(", ")})`;
