// SPDX-License-Identifier: AGPL-3.0-or-later
// The typical day of a variable: for each time of day the median, the mean and the middle half
// of the periods, over the whole run or month by month on one shared scale.
import { Alert, Group, SimpleGrid, Stack, Text } from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import { useEffect, useMemo, useRef } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import type { SeriesData, SeriesVariable } from "../../engine";
import { count } from "../../format";
import { t } from "../../i18n";
import { axisColor, axisStyle, numberValues } from "../../plotStyle";
import {
  type DiurnalBin,
  diurnalBins,
  monthOf,
  padded,
  type Quality,
  readout,
  shortUnit,
} from "./chartData";
import type { ChartColors } from "./palette";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type Span = [number, number];

function DayPlot({
  bins,
  span,
  height,
  colors,
  stale,
  unit,
  title,
}: {
  bins: DiurnalBin[];
  span: Span;
  height: number;
  colors: ChartColors;
  stale: boolean;
  unit: string;
  title?: string;
}) {
  const { ref, width } = useElementSize();
  const host = useRef<HTMLDivElement>(null);
  const when = useRef<HTMLSpanElement>(null);
  const value = useRef<HTMLElement>(null);
  const spread = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!host.current || !width) return;
    const axis = axisColor(colors.scheme);
    const show = (idx: number | null | undefined) => {
      const bin = idx == null ? undefined : bins[idx];
      const clockOf = (h: number) => {
        const minutes = Math.round(h * 60);
        return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
      };
      if (when.current) when.current.textContent = bin ? clockOf(bin.start) : "";
      if (value.current)
        value.current.textContent = bin ? `${t("chart.median")} ${readout(bin.p50)}` : "";
      if (spread.current)
        spread.current.textContent = bin
          ? `${t("chart.mean")} ${readout(bin.mean)} · ${readout(bin.p25)}…${readout(bin.p75)} · n ${count(bin.n)}`
          : "";
    };
    const column = (pick: (b: DiurnalBin) => number | null) => bins.map(pick);
    const u = new uPlot(
      {
        width,
        height,
        legend: { show: false },
        padding: [null, 24, null, null],
        cursor: { drag: { x: false, y: false } },
        scales: { x: { time: false, range: [0, 24] }, y: { range: () => span } },
        hooks: { setCursor: [(plot) => show(plot.cursor.idx)] },
        bands: [{ series: [1, 2], fill: `${colors.series}22` }],
        series: [
          {},
          { label: "75%", stroke: `${colors.series}55`, width: 1, points: { show: false } },
          { label: "25%", stroke: `${colors.series}55`, width: 1, points: { show: false } },
          { label: t("chart.median"), stroke: colors.series, width: 2, points: { show: false } },
          { label: t("chart.mean"), stroke: colors.second, width: 1.5, points: { show: false } },
        ],
        axes: [
          {
            ...axisStyle(axis),
            splits: () => [0, 3, 6, 9, 12, 15, 18, 21, 24],
            values: (_u, splits) => splits.map((h) => `${String(h).padStart(2, "0")}:00`),
          },
          { ...axisStyle(axis), size: 58, values: numberValues },
        ],
      },
      [
        bins.map((b) => b.hour),
        column((b) => b.p75),
        column((b) => b.p25),
        column((b) => b.p50),
        column((b) => b.mean),
      ],
      host.current,
    );
    return () => u.destroy();
  }, [bins, span, height, colors, width]);

  return (
    <div data-stale={stale || undefined} className="chart-panel">
      <Group justify="space-between" align="baseline" wrap="wrap" gap="xs">
        <Text fw={600} size="sm">
          {title ?? ""}
          {title && unit ? " " : ""}
          {unit && (
            <Text span size="xs" c="dimmed">
              {unit}
            </Text>
          )}
        </Text>
        <Text size="xs" className="chart-readout">
          <span ref={when} />
          <strong ref={value} />
          <span ref={spread} />
        </Text>
      </Group>
      <div ref={ref}>
        <div ref={host} />
      </div>
    </div>
  );
}

/** The y scale that holds the middle half and the mean of every bin, with some room. */
function binsSpan(groups: DiurnalBin[][]): Span {
  const all = groups
    .flat()
    .flatMap((b) => [b.p25, b.p75, b.p50, b.mean])
    .filter((v): v is number => v != null);
  if (!all.length) return [0, 1];
  return padded(Math.min(...all), Math.max(...all), 0.1);
}

export function Diurnal({
  data,
  variable,
  max,
  step,
  byMonth,
  colors,
  stale,
}: {
  data: SeriesData;
  variable: SeriesVariable;
  max: Quality;
  step: number;
  byMonth: boolean;
  colors: ChartColors;
  stale: boolean;
}) {
  const values = data.values[variable.name] ?? [];
  const flags = variable.qc ? data.values[variable.qc] : undefined;
  const unit = shortUnit(variable.unit);
  const whole = useMemo(
    () => diurnalBins(data.times, values, flags, max, step),
    [data.times, values, flags, max, step],
  );
  const months = useMemo(
    () =>
      MONTHS.map((name, month) => ({
        name,
        bins: diurnalBins(data.times, values, flags, max, step, (time) => monthOf(time) === month),
      })).filter((m) => m.bins.some((b) => b.n)),
    [data.times, values, flags, max, step],
  );
  const span = useMemo(
    () => binsSpan(byMonth ? months.map((m) => m.bins) : [whole]),
    [byMonth, months, whole],
  );
  if (unit === "deg") return <Alert color="blue">{t("chart.angleNotAveraged")}</Alert>;
  if (!whole.some((b) => b.n)) return <Text c="dimmed">{t("chart.noValues")}</Text>;
  return (
    <Stack gap="sm">
      <Text size="xs" c="dimmed">
        {t("chart.diurnalNote")}
      </Text>
      {byMonth ? (
        <SimpleGrid cols={{ base: 1, md: 2, xl: 3 }} spacing="md">
          {months.map((m) => (
            <DayPlot
              key={m.name}
              bins={m.bins}
              span={span}
              height={150}
              colors={colors}
              stale={stale}
              unit=""
              title={m.name}
            />
          ))}
        </SimpleGrid>
      ) : (
        <DayPlot
          bins={whole}
          span={span}
          height={300}
          colors={colors}
          stale={stale}
          unit={unit}
          title={variable.name}
        />
      )}
      <Group gap="md">
        <Text size="xs">
          <span className="chart-key" style={{ background: colors.series }} aria-hidden="true" />
          {t("chart.median")}
        </Text>
        <Text size="xs">
          <span className="chart-key" style={{ background: colors.second }} aria-hidden="true" />
          {t("chart.mean")}
        </Text>
        <Text size="xs">
          <span
            className="chart-swatch"
            style={{ background: `${colors.series}33` }}
            aria-hidden="true"
          />
          {t("chart.middleHalf")}
        </Text>
      </Group>
    </Stack>
  );
}
