// SPDX-License-Identifier: AGPL-3.0-or-later
// The fingerprint of a variable: one column per day, one row per period of the day. Gaps,
// seasons, day/night differences and instrument problems show up as shapes and bands.
import { Group, Text } from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import { useEffect, useMemo, useRef, useState } from "react";
import type { SeriesData, SeriesVariable } from "../../engine";
import { t } from "../../i18n";
import {
  clock,
  fingerprintGrid,
  isSigned,
  type Num,
  type Quality,
  readout,
  robustRange,
  shortUnit,
} from "./chartData";
import { type ChartColors, colorRamp, gradient, rgb } from "./palette";

const HEIGHT = 340;
const LEFT = 48;
const RIGHT = 6;
const TOP = 6;
const BOTTOM = 26;
const DAY = 86400;

export function Fingerprint({
  data,
  variable,
  max,
  step,
  colors,
  stale,
}: {
  data: SeriesData;
  variable: SeriesVariable;
  max: Quality;
  step: number;
  colors: ChartColors;
  stale: boolean;
}) {
  const values = data.values[variable.name] ?? [];
  const flags = variable.qc ? data.values[variable.qc] : undefined;
  const grid = useMemo(
    () => fingerprintGrid(data.times, values, flags, max, step),
    [data.times, values, flags, max, step],
  );
  const present = useMemo(
    () => Array.from(grid.value, (v): Num => (Number.isNaN(v) ? null : v)),
    [grid],
  );
  const range = useMemo(() => robustRange(present), [present]);
  const signed = useMemo(() => isSigned(present), [present]);
  // A signed variable is centred on zero, so colour says which way it goes.
  const domain: [number, number] | null = range
    ? signed
      ? [
          -Math.max(Math.abs(range[0]), Math.abs(range[1])),
          Math.max(Math.abs(range[0]), Math.abs(range[1])),
        ]
      : range[0] === range[1]
        ? [range[0] - 1, range[1] + 1]
        : range
    : null;
  const stops = signed ? colors.diverging : colors.sequential;
  const { ref, width } = useElementSize();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState<{ day: number; row: number } | null>(null);
  const plotWidth = Math.max(0, width - LEFT - RIGHT);
  const plotHeight = HEIGHT - TOP - BOTTOM;

  useEffect(() => {
    const el = canvas.current;
    if (!el || !plotWidth || !domain || !grid.days) return;
    const dpr = window.devicePixelRatio || 1;
    el.width = Math.round(width * dpr);
    el.height = Math.round(HEIGHT * dpr);
    const ctx = el.getContext("2d");
    if (!ctx) return;
    const pw = Math.floor(plotWidth * dpr);
    const ph = Math.floor(plotHeight * dpr);
    const lut = colorRamp(stops, 256);
    const empty = rgb(colors.surface);
    const span = domain[1] - domain[0];
    const image = ctx.createImageData(pw, ph);
    const rowAt = Array.from(
      { length: ph },
      (_, y) => grid.rows - 1 - Math.floor((y * grid.rows) / ph),
    );
    const sum = new Float64Array(grid.rows);
    const n = new Uint32Array(grid.rows);
    for (let x = 0; x < pw; x++) {
      const first = Math.floor((x * grid.days) / pw);
      const last = Math.max(first + 1, Math.floor(((x + 1) * grid.days) / pw));
      sum.fill(0);
      n.fill(0);
      for (let d = first; d < last; d++)
        for (let r = 0; r < grid.rows; r++) {
          const v = grid.value[d * grid.rows + r] as number;
          if (!Number.isNaN(v)) {
            sum[r] = (sum[r] as number) + v;
            n[r] = (n[r] as number) + 1;
          }
        }
      for (let y = 0; y < ph; y++) {
        const r = rowAt[y] as number;
        const count = n[r] as number;
        const color = count
          ? (lut[
              Math.max(
                0,
                Math.min(255, Math.round((((sum[r] as number) / count - domain[0]) / span) * 255)),
              )
            ] as [number, number, number])
          : empty;
        const at = (y * pw + x) * 4;
        image.data[at] = color[0];
        image.data[at + 1] = color[1];
        image.data[at + 2] = color[2];
        image.data[at + 3] = 255;
      }
    }
    ctx.clearRect(0, 0, el.width, el.height);
    ctx.putImageData(image, Math.round(LEFT * dpr), Math.round(TOP * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = colors.axis;
    ctx.strokeStyle = colors.axis;
    ctx.font = "11px system-ui, sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    for (const hour of [0, 6, 12, 18, 24]) {
      const y = TOP + plotHeight * (1 - hour / 24);
      ctx.fillText(
        `${String(hour).padStart(2, "0")}:00`,
        LEFT - 6,
        hour === 24 ? y + 6 : hour === 0 ? y - 6 : y,
      );
    }
    ctx.textBaseline = "top";
    ctx.textAlign = "center";
    const perDay = plotWidth / grid.days;
    let lastX = -Infinity;
    const every = Math.max(1, Math.ceil(64 / perDay));
    for (let d = 0; d < grid.days; d++) {
      const date = new Date((grid.firstDay + d) * DAY * 1000);
      const label =
        grid.days > 45
          ? date.getUTCDate() === 1
            ? date.toISOString().slice(0, 7)
            : null
          : d % every === 0
            ? date.toISOString().slice(5, 10)
            : null;
      const x = LEFT + (d + 0.5) * perDay;
      if (label && x - lastX >= 64 && x < LEFT + plotWidth - 24) {
        ctx.fillText(label, x, TOP + plotHeight + 6);
        ctx.fillRect(x - 0.5, TOP + plotHeight, 1, 3);
        lastX = x;
      }
    }
  }, [grid, domain?.[0], domain?.[1], stops, colors, plotWidth, plotHeight, width]);

  const point = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left - LEFT;
    const y = event.clientY - box.top - TOP;
    if (x < 0 || y < 0 || x >= plotWidth || y >= plotHeight || !grid.days) return setHover(null);
    const day = Math.floor((x / plotWidth) * grid.days);
    const row = grid.rows - 1 - Math.floor((y / plotHeight) * grid.rows);
    setHover((h) => (h?.day === day && h.row === row ? h : { day, row }));
  };
  const cell = hover ? hover.day * grid.rows + hover.row : null;
  const hoverValue = cell == null ? null : (grid.value[cell] as number);
  const hoverFlag = cell == null ? null : (grid.flag[cell] as number);
  const unit = shortUnit(variable.unit);

  if (!domain)
    return (
      <Text size="sm" c="dimmed">
        {t("chart.noValues")}
      </Text>
    );
  return (
    <div className="chart-panel" data-stale={stale || undefined}>
      <Group justify="space-between" align="baseline" gap="md" wrap="wrap">
        <Group gap="xs" align="baseline" wrap="nowrap">
          <Text fw={600} size="sm" title={variable.description}>
            {variable.name}
          </Text>
          <Text size="xs" c="dimmed">
            {unit}
          </Text>
        </Group>
        <Text size="xs" className="chart-readout">
          {hover && (
            <>
              <span>
                {clock(
                  (grid.firstDay + hover.day) * DAY +
                    Math.round(((hover.row * DAY) / grid.rows) as number),
                )}
              </span>
              <strong>{Number.isNaN(hoverValue) ? t("chart.noValue") : readout(hoverValue)}</strong>
              {hoverFlag != null && hoverFlag >= 0 && !Number.isNaN(hoverValue) && (
                <span>{`QC ${hoverFlag}`}</span>
              )}
            </>
          )}
        </Text>
      </Group>
      <div
        ref={ref}
        className="fingerprint"
        style={{ height: HEIGHT }}
        onPointerMove={point}
        onPointerLeave={() => setHover(null)}
      >
        <canvas
          ref={canvas}
          style={{ width, height: HEIGHT }}
          role="img"
          aria-label={`${t("chart.fingerprint")}: ${variable.name}`}
        />
        {hover && (
          <div
            className="fingerprint-cell"
            style={{
              left: LEFT + (hover.day * plotWidth) / grid.days,
              top: TOP + ((grid.rows - 1 - hover.row) * plotHeight) / grid.rows,
              width: Math.max(2, plotWidth / grid.days),
              height: Math.max(2, plotHeight / grid.rows),
            }}
          />
        )}
      </div>
      <Group gap="md" align="center" wrap="wrap" className="chart-ramp">
        <Text size="xs">{readout(domain[0])}</Text>
        <div className="chart-ramp-bar" style={{ background: gradient(stops) }} />
        <Text size="xs">
          {readout(domain[1])} {unit}
        </Text>
        <Text size="xs" c="dimmed">
          <span
            className="chart-swatch"
            style={{ background: colors.surface, border: "1px solid var(--app-border)" }}
            aria-hidden="true"
          />
          {t("chart.noValue")}
        </Text>
        <Text size="xs" c="dimmed">
          {t("chart.rampNote")}
        </Text>
      </Group>
    </div>
  );
}
