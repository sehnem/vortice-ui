// SPDX-License-Identifier: AGPL-3.0-or-later
// One panel per variable on a shared clock: zoom one and all follow, and the pointer reads every
// variable at the same time. Periods are coloured by their quality flag.
import { Group, Stack, Text } from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import { useEffect, useMemo, useRef } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import type { SeriesData, SeriesVariable } from "../../engine";
import { count } from "../../format";
import { t } from "../../i18n";
import {
  axisColor,
  axisStyle,
  numberValues,
  plotPadding,
  recordedClock,
  timeSpace,
  timeValues,
} from "../../plotStyle";
import {
  clock,
  dailyMeans,
  type Num,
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

const SYNC = "run-charts";
const HEIGHT = 190;

/** Where most of the values lie, with room around them: the scale that keeps a few spikes from
 *  flattening everything else. */
function typicalRange(values: Num[]): [number, number] | null {
  const range = robustRange(values, 0.005, 0.995);
  if (!range) return null;
  const pad = (range[1] - range[0]) * 0.08 || Math.abs(range[0]) * 0.1 || 1;
  return [range[0] - pad, range[1] + pad];
}

function Panel({
  data,
  variable,
  max,
  typical,
  daily,
  step,
  colors,
  stale,
}: {
  data: SeriesData;
  variable: SeriesVariable;
  max: Quality;
  typical: boolean;
  daily: boolean;
  step: number;
  colors: ChartColors;
  stale: boolean;
}) {
  const values = data.values[variable.name] ?? [];
  const flags = variable.qc ? data.values[variable.qc] : undefined;
  const shown = useMemo(
    () => values.map((v, i) => (passes(flags?.[i], max) ? v : null)),
    [values, flags, max],
  );
  const split = useMemo(() => {
    const out: Record<"good" | "care" | "poor", Num[]> = { good: [], care: [], poor: [] };
    shown.forEach((v, i) => {
      const level = qcLevel(flags?.[i]);
      out.good.push(v != null && (level === 0 || level === null) ? v : null);
      out.care.push(v != null && level === 1 ? v : null);
      out.poor.push(v != null && level === 2 ? v : null);
    });
    return out;
  }, [shown, flags]);
  const means = useMemo(
    () => (daily ? dailyMeans(data.times, values, flags, max, step) : null),
    [daily, data.times, values, flags, max, step],
  );
  const counts = useMemo(() => qcCounts(values, flags), [values, flags]);
  const drawn = means?.values ?? shown;
  const range = useMemo(() => (typical ? typicalRange(drawn) : null), [typical, drawn]);
  const outside = range
    ? drawn.filter((v) => v != null && (v < range[0] || v > range[1])).length
    : 0;
  const { ref, width } = useElementSize();
  const host = useRef<HTMLDivElement>(null);
  const when = useRef<HTMLSpanElement>(null);
  const value = useRef<HTMLElement>(null);
  const flag = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!host.current || !width) return;
    const axis = axisColor(colors.scheme);
    const show = (idx: number | null | undefined) => {
      const times = means?.times ?? data.times;
      const at = idx == null ? undefined : times[idx];
      const v = idx == null ? null : (drawn[idx] ?? null);
      const level = idx == null || means ? null : qcLevel(flags?.[idx]);
      if (when.current)
        when.current.textContent = at == null ? "" : means ? clock(at).slice(0, 10) : clock(at);
      if (value.current) value.current.textContent = at == null ? "" : readout(v);
      if (flag.current)
        flag.current.textContent =
          idx == null || v == null
            ? ""
            : means
              ? `${t("chart.dailyMean")} · n ${means.n[idx]}`
              : level == null
                ? ""
                : `QC ${level}`;
    };
    const dot = (color: string, size: number, ring: boolean): uPlot.Series.Points => ({
      show: true,
      size,
      fill: color,
      stroke: ring ? colors.surface : color,
      width: ring ? 1 : 0,
    });
    const u = new uPlot(
      {
        width,
        height: HEIGHT,
        tzDate: recordedClock,
        legend: { show: false },
        padding: plotPadding,
        cursor: { drag: { x: true, y: false }, sync: { key: SYNC, scales: ["x", null] } },
        scales: { y: range ? { range: () => range } : {} },
        hooks: { setCursor: [(plot) => show(plot.cursor.idx)] },
        series: means
          ? [
              {},
              {
                label: t("chart.dailyMean"),
                stroke: colors.series,
                width: 2,
                points: dot(colors.series, 5, true),
              },
            ]
          : [
              {},
              {
                label: t("chart.qc0"),
                stroke: `${colors.series}73`,
                width: 1,
                spanGaps: false,
                points: dot(colors.series, 3, false),
              },
              { label: t("chart.qc1"), width: 0, points: dot(colors.care, 5, true) },
              { label: t("chart.qc2"), width: 0, points: dot(colors.poor, 5, true) },
            ],
        axes: [
          { ...axisStyle(axis), values: timeValues, space: timeSpace },
          { ...axisStyle(axis), size: 62, values: numberValues },
        ],
      },
      means ? [means.times, means.values] : [data.times, split.good, split.care, split.poor],
      host.current,
    );
    return () => u.destroy();
  }, [data.times, drawn, means, split, flags, range, colors, width]);

  return (
    <div className="chart-panel" data-stale={stale || undefined}>
      <Group justify="space-between" align="baseline" gap="md" wrap="wrap">
        <Group gap="xs" align="baseline" wrap="nowrap">
          <Text fw={600} size="sm" title={variable.description}>
            {variable.name}
          </Text>
          <Text size="xs" c="dimmed">
            {shortUnit(variable.unit)}
          </Text>
        </Group>
        <QcBar counts={counts} colors={colors} />
        <Text size="xs" className="chart-readout">
          <span ref={when} />
          <strong ref={value} />
          <span ref={flag} />
        </Text>
      </Group>
      <div ref={ref}>
        <div ref={host} />
      </div>
      {outside > 0 && (
        <Text size="xs" c="dimmed">
          {count(outside)} {t("chart.beyondRange")}
        </Text>
      )}
    </div>
  );
}

export function TimeSeries({
  data,
  variables,
  max,
  typical,
  daily,
  step,
  colors,
  stale,
}: {
  data: SeriesData;
  variables: SeriesVariable[];
  max: Quality;
  typical: boolean;
  daily: boolean;
  step: number;
  colors: ChartColors;
  stale: boolean;
}) {
  return (
    <Stack gap="md">
      {variables.map((variable) => (
        <Panel
          key={variable.name}
          data={data}
          variable={variable}
          max={max}
          typical={typical}
          daily={daily}
          step={step}
          colors={colors}
          stale={stale}
        />
      ))}
      <Text size="xs" c="dimmed">
        {t("chart.zoomHint")}
      </Text>
    </Stack>
  );
}
