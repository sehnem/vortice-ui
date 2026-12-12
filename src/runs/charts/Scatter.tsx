// SPDX-License-Identifier: AGPL-3.0-or-later
// One variable against another, a point per period, coloured by the quality flag. The pointer
// finds the nearest point, so no dot has to be hit exactly.
import { Group, Text } from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import { useEffect, useMemo, useRef, useState } from "react";
import type { SeriesData, SeriesVariable } from "../../engine";
import { count } from "../../format";
import { t } from "../../i18n";
import {
  clock,
  type Num,
  niceTicks,
  padded,
  passes,
  type Quality,
  qcCounts,
  qcLevel,
  readout,
  robustRange,
  shortUnit,
} from "./chartData";
import type { ChartColors } from "./palette";
import { QcBar } from "./QcBar";

const HEIGHT = 380;
const LEFT = 64;
const RIGHT = 12;
const TOP = 8;
const BOTTOM = 42;
const REACH = 24; // px: how near the pointer must be to a point to read it
const CELL = 24;

type Span = [number, number];

/** The span of the values with room around it: the typical range, or all of them. */
function typicalSpan(values: Num[], typical: boolean): Span | null {
  const range = typical ? robustRange(values, 0.005, 0.995) : robustRange(values, 0, 1);
  if (!range) return null;
  return padded(range[0], range[1], 0.06);
}

export function Scatter({
  data,
  x,
  y,
  max,
  typical,
  colors,
  stale,
}: {
  data: SeriesData;
  x: SeriesVariable;
  y: SeriesVariable;
  max: Quality;
  typical: boolean;
  colors: ChartColors;
  stale: boolean;
}) {
  const xs = data.values[x.name] ?? [];
  const ys = data.values[y.name] ?? [];
  const flagColumn = y.qc ?? x.qc;
  const flags = flagColumn ? data.values[flagColumn] : undefined;
  const points = useMemo(() => {
    const index: number[] = [];
    for (let i = 0; i < xs.length; i++)
      if (xs[i] != null && ys[i] != null && passes(flags?.[i], max)) index.push(i);
    return index;
  }, [xs, ys, flags, max]);
  const xSpan = useMemo(
    () =>
      typicalSpan(
        points.map((i) => xs[i] as number),
        typical,
      ),
    [points, xs, typical],
  );
  const ySpan = useMemo(
    () =>
      typicalSpan(
        points.map((i) => ys[i] as number),
        typical,
      ),
    [points, ys, typical],
  );
  const { ref, width } = useElementSize();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const plotWidth = Math.max(0, width - LEFT - RIGHT);
  const plotHeight = HEIGHT - TOP - BOTTOM;

  const at = useMemo(() => {
    if (!xSpan || !ySpan || !plotWidth) return null;
    return {
      x: (v: number) => LEFT + ((v - xSpan[0]) / (xSpan[1] - xSpan[0])) * plotWidth,
      y: (v: number) => TOP + plotHeight - ((v - ySpan[0]) / (ySpan[1] - ySpan[0])) * plotHeight,
    };
  }, [xSpan, ySpan, plotWidth, plotHeight]);

  // The points inside the view, and a grid of them for finding the one nearest the pointer.
  const view = useMemo(() => {
    if (!at || !xSpan || !ySpan)
      return { shown: [] as number[], cells: new Map<number, number[]>() };
    const shown: number[] = [];
    const cells = new Map<number, number[]>();
    const columns = Math.ceil(width / CELL) + 1;
    for (const i of points) {
      const xv = xs[i] as number;
      const yv = ys[i] as number;
      if (xv < xSpan[0] || xv > xSpan[1] || yv < ySpan[0] || yv > ySpan[1]) continue;
      shown.push(i);
      const key = Math.floor(at.y(yv) / CELL) * columns + Math.floor(at.x(xv) / CELL);
      const cell = cells.get(key);
      if (cell) cell.push(i);
      else cells.set(key, [i]);
    }
    return { shown, cells };
  }, [at, points, xs, ys, xSpan, ySpan, width]);

  useEffect(() => {
    const el = canvas.current;
    if (!el || !at || !xSpan || !ySpan) return;
    const dpr = window.devicePixelRatio || 1;
    el.width = Math.round(width * dpr);
    el.height = Math.round(HEIGHT * dpr);
    const ctx = el.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, HEIGHT);
    ctx.font = "11px system-ui, sans-serif";
    const grid = "rgba(128, 128, 128, 0.18)";
    ctx.fillStyle = colors.axis;
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    for (const v of niceTicks(ySpan[0], ySpan[1], 6)) {
      ctx.fillStyle = grid;
      ctx.fillRect(LEFT, at.y(v), plotWidth, 1);
      ctx.fillStyle = colors.axis;
      ctx.fillText(readout(v), LEFT - 6, at.y(v));
    }
    ctx.textBaseline = "top";
    ctx.textAlign = "center";
    for (const v of niceTicks(xSpan[0], xSpan[1], 8)) {
      ctx.fillStyle = grid;
      ctx.fillRect(at.x(v), TOP, 1, plotHeight);
      ctx.fillStyle = colors.axis;
      ctx.fillText(readout(v), at.x(v), TOP + plotHeight + 6);
    }
    ctx.fillStyle = colors.axis;
    ctx.fillText(
      `${x.name}${shortUnit(x.unit) ? ` (${shortUnit(x.unit)})` : ""}`,
      LEFT + plotWidth / 2,
      TOP + plotHeight + 24,
    );
    ctx.save();
    ctx.translate(14, TOP + plotHeight / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textBaseline = "middle";
    ctx.fillText(`${y.name}${shortUnit(y.unit) ? ` (${shortUnit(y.unit)})` : ""}`, 0, 0);
    ctx.restore();
    // The doubtful periods first, so the good ones are never buried beneath them.
    const layers: [Quality | null, string, number, number][] = [
      [2, colors.poor, 0.6, 2.2],
      [1, colors.care, 0.6, 2.2],
      [0, colors.series, 0.55, 2.2],
      [null, colors.series, 0.55, 2.2],
    ];
    for (const [level, color, alpha, radius] of layers) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      for (const i of view.shown) {
        if (qcLevel(flags?.[i]) !== level) continue;
        const px = at.x(xs[i] as number);
        const py = at.y(ys[i] as number);
        ctx.moveTo(px + radius, py);
        ctx.arc(px, py, radius, 0, Math.PI * 2);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }, [at, view, xs, ys, flags, xSpan, ySpan, x, y, colors, plotWidth, plotHeight, width]);

  const move = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!at) return;
    const box = event.currentTarget.getBoundingClientRect();
    const px = event.clientX - box.left;
    const py = event.clientY - box.top;
    const columns = Math.ceil(width / CELL) + 1;
    let best: number | null = null;
    let nearest = REACH * REACH;
    const cx = Math.floor(px / CELL);
    const cy = Math.floor(py / CELL);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++)
        for (const i of view.cells.get((cy + dy) * columns + cx + dx) ?? []) {
          const d = (at.x(xs[i] as number) - px) ** 2 + (at.y(ys[i] as number) - py) ** 2;
          if (d < nearest) {
            nearest = d;
            best = i;
          }
        }
    setHover(best);
  };
  const level = hover == null ? null : qcLevel(flags?.[hover]);
  const counts = useMemo(() => qcCounts(ys, flags), [ys, flags]);

  if (!xSpan || !ySpan) return <Text c="dimmed">{t("chart.noValues")}</Text>;
  return (
    <div className="chart-panel" data-stale={stale || undefined}>
      <Group justify="space-between" align="baseline" wrap="wrap" gap="md">
        <Text size="xs" c="dimmed">
          {count(view.shown.length)} {t("chart.periods")}
          {view.shown.length < points.length &&
            ` · ${count(points.length - view.shown.length)} ${t("chart.beyondRange")}`}
        </Text>
        <QcBar counts={counts} colors={colors} />
        <Text size="xs" className="chart-readout">
          {hover != null && (
            <>
              <span>{clock(data.times[hover] as number)}</span>
              <strong>
                {readout(xs[hover])} · {readout(ys[hover])}
              </strong>
              {level != null && <span>{`QC ${level}`}</span>}
            </>
          )}
        </Text>
      </Group>
      <div
        ref={ref}
        className="scatter"
        style={{ height: HEIGHT }}
        onPointerMove={move}
        onPointerLeave={() => setHover(null)}
      >
        <canvas
          ref={canvas}
          style={{ width, height: HEIGHT }}
          role="img"
          aria-label={`${y.name} ${t("chart.against")} ${x.name}`}
        />
        {hover != null && at && (
          <div
            className="scatter-point"
            style={{ left: at.x(xs[hover] as number), top: at.y(ys[hover] as number) }}
          />
        )}
      </div>
    </div>
  );
}
