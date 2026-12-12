// SPDX-License-Identifier: AGPL-3.0-or-later
// One small plot per column (each with its own unit and scale), sharing the time axis:
// the cursor moves together, a drag on any plot zooms all of them to that window, and
// a double click goes back to the whole file. Timestamps are drawn as recorded (UTC is
// only the clock the drawing uses, never a conversion).
import { Box, Text, useComputedColorScheme } from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import { useEffect, useRef } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import type { Series } from "../engine";
import {
  axisColor,
  axisStyle,
  numberValues,
  plotPadding,
  recordedClock,
  timeSpace,
  timeValues,
} from "../plotStyle";

const COLORS = [
  "#1c7ed6",
  "#e8590c",
  "#2f9e44",
  "#ae3ec9",
  "#f08c00",
  "#0c8599",
  "#c2255c",
  "#5c940d",
];
const HEIGHT = 150;

export interface Window {
  startMs: number;
  endMs: number;
}

interface Props {
  series: Series;
  units: Record<string, string | null>;
  onZoom: (w: Window) => void;
  onReset: () => void;
}

function Plot({
  name,
  unit,
  x,
  values,
  color,
  width,
  onZoom,
  onReset,
}: {
  name: string;
  unit: string | null;
  x: number[];
  values: (number | null)[];
  color: string;
  width: number;
  onZoom: Props["onZoom"];
  onReset: Props["onReset"];
}) {
  const ref = useRef<HTMLDivElement>(null);
  const colorScheme = useComputedColorScheme("light");
  const axis = axisColor(colorScheme);
  const zoom = useRef(onZoom);
  const reset = useRef(onReset);
  zoom.current = onZoom;
  reset.current = onReset;

  useEffect(() => {
    if (!ref.current || width <= 0) return;
    const opts: uPlot.Options = {
      width,
      height: HEIGHT,
      tzDate: recordedClock,
      cursor: { sync: { key: "inspector" }, drag: { x: true, y: false, setScale: false } },
      padding: plotPadding,
      legend: { show: false },
      scales: { x: { time: true } },
      axes: [
        { ...axisStyle(axis), values: timeValues, space: timeSpace },
        {
          ...axisStyle(axis),
          values: numberValues,
          size: 70,
          label: unit ? `${name} (${unit})` : name,
          labelSize: 18,
        },
      ],
      series: [{}, { label: name, stroke: color, width: 1, spanGaps: false }],
      hooks: {
        setSelect: [
          (u) => {
            if (u.select.width < 3) return;
            const a = u.posToVal(u.select.left, "x");
            const b = u.posToVal(u.select.left + u.select.width, "x");
            u.setSelect({ left: 0, top: 0, width: 0, height: 0 }, false);
            zoom.current({ startMs: a * 1000, endMs: b * 1000 });
          },
        ],
      },
    };
    const plot = new uPlot(opts, [x.map((v) => v / 1000), values], ref.current);
    const el = ref.current;
    const dbl = () => reset.current();
    el.addEventListener("dblclick", dbl);
    return () => {
      el.removeEventListener("dblclick", dbl);
      plot.destroy();
    };
  }, [x, values, width, name, unit, color, axis]);

  return <div ref={ref} data-testid={`plot-${name}`} />;
}

export function SeriesPlots({ series, units, onZoom, onReset }: Props) {
  const { ref, width } = useElementSize();
  return (
    <Box ref={ref}>
      {series.traces.map((t, i) => (
        <Plot
          key={t.name}
          name={t.name}
          unit={units[t.name] ?? null}
          x={series.x}
          values={t.values}
          color={COLORS[i % COLORS.length] ?? "#1c7ed6"}
          width={width}
          onZoom={onZoom}
          onReset={onReset}
        />
      ))}
      {series.traces.length === 0 && <Text c="dimmed">—</Text>}
    </Box>
  );
}
