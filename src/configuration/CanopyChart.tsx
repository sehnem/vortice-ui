// SPDX-License-Identifier: AGPL-3.0-or-later
// The field's canopy height over the years, with one bar per crop underneath.
import { Box, SegmentedControl, Stack, Text } from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import { useMemo, useState } from "react";
import type { CanopySample } from "../engine";
import { t } from "../i18n";
import { cycleTitle, epoch, lanes, type Planting, showDate, showHeight } from "./cropState";
import type { RecordValue } from "./stationState";

const LEFT = 52;
const RIGHT = 12;
const TOP = 10;
const PLOT = 190;
const AXIS = 24;
const LANE = 22;
export const LINE = "#0a86a8";
export const MARK = "#d17c2b";
const MONTH = new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" });

function dateTicks(from: number, to: number, width: number) {
  const room = Math.max(2, Math.floor(width / 90));
  const months = (to - from) / (30.44 * 86_400_000);
  const step = [1, 2, 3, 6, 12, 24, 60].find((s) => months / s <= room) ?? 120;
  const start = new Date(from);
  const ticks: { at: number; label: string }[] = [];
  for (let m = start.getUTCFullYear() * 12 + start.getUTCMonth() + 1; ; m++) {
    if (m % step) continue;
    const at = Date.UTC(Math.floor(m / 12), m % 12, 1);
    if (at > to) return ticks;
    const month = m % 12;
    ticks.push({
      at,
      label: step >= 12 || month === 0 ? String(Math.floor(m / 12)) : MONTH.format(new Date(at)),
    });
  }
}

export function CanopyChart({
  values,
  list,
  curve,
  onSelect,
}: {
  values: RecordValue;
  list: Planting[];
  curve: CanopySample[];
  onSelect: (planting: Planting) => void;
}) {
  const { ref, width: measured } = useElementSize();
  const width = measured || 760;
  const [year, setYear] = useState("all");
  const [hover, setHover] = useState<number | null>(null);
  const points = useMemo(() => curve.map((s) => ({ ...s, ms: epoch(s.at) })), [curve]);
  const first = points[0]?.ms ?? 0;
  const last = points.at(-1)?.ms ?? 1;
  const years: string[] = [];
  for (let y = new Date(first).getUTCFullYear(); y <= new Date(last).getUTCFullYear(); y++)
    years.push(String(y));
  const shown = years.includes(year) && years.length > 1 ? year : "all";
  const from = shown === "all" ? first : Date.UTC(Number(shown), 0, 1);
  const to = shown === "all" ? last : Date.UTC(Number(shown) + 1, 0, 1);
  const x = (ms: number) => LEFT + ((ms - from) / (to - from || 1)) * (width - LEFT - RIGHT);
  const visible = points.filter((p) => p.ms >= from && p.ms <= to);
  const observed = list.flatMap((p) => p.heights.map((h) => ({ ...h, ms: epoch(h.at), p })));
  const peak = Math.max(
    0.1,
    ...visible.map((p) => p.height ?? 0),
    ...observed.filter((o) => o.ms >= from && o.ms <= to).map((o) => o.height_m),
  );
  const unit = peak < 2 ? "cm" : "m";
  const step = [0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20].find((s) => peak / s <= 4) ?? 50;
  const top = Math.ceil((peak * 1.05) / step) * step;
  const y = (h: number) => TOP + PLOT - (h / top) * PLOT;
  const rows = lanes(list);
  const laneTop = TOP + PLOT + AXIS;
  const height = laneTop + (Math.max(-1, ...rows) + 1) * LANE + 4;
  // One path per stretch with a height: a crop without one leaves a gap.
  let path = "";
  let drawing = false;
  for (const p of visible) {
    if (p.height == null) {
      drawing = false;
      continue;
    }
    path += `${drawing ? "L" : "M"}${x(p.ms).toFixed(1)} ${y(p.height).toFixed(1)}`;
    drawing = true;
  }
  const at = hover == null ? undefined : visible[hover];
  const crop = at && list.find((p) => p.id === at.planting);
  const move = (clientX: number, left: number) => {
    const ms = from + ((clientX - left - LEFT) / (width - LEFT - RIGHT)) * (to - from);
    let best = 0;
    visible.forEach((p, i) => {
      if (Math.abs(p.ms - ms) < Math.abs((visible[best]?.ms ?? 0) - ms)) best = i;
    });
    setHover(best);
  };
  return (
    <Stack gap="xs" ref={ref}>
      {years.length > 1 && (
        <SegmentedControl
          size="xs"
          aria-label={t("crop.range")}
          style={{ alignSelf: "start" }}
          value={shown}
          onChange={setYear}
          data={[{ value: "all", label: t("crop.allYears") }, ...years]}
        />
      )}
      <Box pos="relative">
        <svg
          width="100%"
          height={height}
          role="img"
          aria-label={t("crop.chartLabel")}
          data-testid="canopy-chart"
          onMouseMove={(e) => move(e.clientX, e.currentTarget.getBoundingClientRect().left)}
          onMouseLeave={() => setHover(null)}
        >
          {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map((v) => (
            <g key={v}>
              <line x1={LEFT} x2={width - RIGHT} y1={y(v)} y2={y(v)} stroke="var(--app-border)" />
              <text x={LEFT - 8} y={y(v) + 4} textAnchor="end" className="canopy-axis">
                {unit === "cm" ? `${Math.round(v * 100)}` : Number(v.toFixed(2))}
              </text>
            </g>
          ))}
          <text x={4} y={TOP + 4} className="canopy-axis">
            {unit}
          </text>
          {dateTicks(from, to, width - LEFT).map((tick) => (
            <text
              key={tick.at}
              x={x(tick.at)}
              y={TOP + PLOT + 17}
              textAnchor="middle"
              className="canopy-axis"
            >
              {tick.label}
            </text>
          ))}
          <path d={path} fill="none" stroke={LINE} strokeWidth={2} />
          {observed
            .filter((o) => o.ms >= from && o.ms <= to)
            .map((o) => (
              <circle
                key={`${o.p.id}:${o.at}`}
                cx={x(o.ms)}
                cy={y(o.height_m)}
                r={4.5}
                fill={MARK}
                stroke="var(--app-surface)"
                strokeWidth={2}
              />
            ))}
          {list.map((p, i) => {
            const start = p.planted ? epoch(p.planted) : from;
            const end = p.harvested ? epoch(p.harvested) : to;
            if (end < from || start > to) return null;
            const left = x(Math.max(start, from));
            const right = x(Math.min(end, to));
            const w = Math.max(3, right - left - 2);
            const label = cycleTitle(values, p);
            const fits = Math.floor((w - 10) / 6.5);
            return (
              // biome-ignore lint/a11y/useSemanticElements: an SVG mark cannot be a button element.
              <g
                key={p.id}
                role="button"
                tabIndex={0}
                aria-label={t("crop.openBar", { crop: label })}
                style={{ cursor: "pointer" }}
                onClick={() => onSelect(p)}
                onKeyDown={(e) => e.key === "Enter" && onSelect(p)}
              >
                <rect
                  x={left}
                  y={laneTop + (rows[i] ?? 0) * LANE}
                  width={w}
                  height={LANE - 4}
                  rx={4}
                  className="canopy-crop"
                  strokeDasharray={p.harvested ? undefined : "4 3"}
                />
                <text
                  x={left + 6}
                  y={laneTop + (rows[i] ?? 0) * LANE + 13}
                  className="canopy-crop-label"
                >
                  {fits >= label.length ? label : fits > 2 ? `${label.slice(0, fits - 1)}…` : ""}
                </text>
              </g>
            );
          })}
          {at && (
            <line
              x1={x(at.ms)}
              x2={x(at.ms)}
              y1={TOP}
              y2={TOP + PLOT}
              stroke="var(--app-border)"
              strokeWidth={1}
            />
          )}
        </svg>
        {at && (
          <Box
            className="canopy-tooltip"
            style={x(at.ms) > width / 2 ? { right: width - x(at.ms) + 8 } : { left: x(at.ms) + 8 }}
          >
            <Text size="xs" c="dimmed">
              {showDate(at.at).slice(0, 10)}
            </Text>
            <Text size="sm" fw={600}>
              {at.height == null ? t("crop.noHeight") : showHeight(at.height)}
            </Text>
            <Text size="xs">
              {at.origin === "bare"
                ? t("crop.bare")
                : at.origin === "stubble"
                  ? t("crop.stubbleOf", { crop: crop ? cycleTitle(values, crop) : "" })
                  : crop
                    ? cycleTitle(values, crop)
                    : ""}
            </Text>
          </Box>
        )}
      </Box>
      <Text size="xs" c="dimmed">
        {t("crop.legend")}
      </Text>
    </Stack>
  );
}
