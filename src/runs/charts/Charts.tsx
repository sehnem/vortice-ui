// SPDX-License-Identifier: AGPL-3.0-or-later
// A finished run's flux table, drawn: time series, the fingerprint of a variable, its typical day,
// and one variable against another. One row of controls scopes every chart below it.
import {
  Alert,
  Group,
  Loader,
  MultiSelect,
  SegmentedControl,
  Select,
  Stack,
  Text,
} from "@mantine/core";
import { useEffect, useMemo, useState } from "react";
import {
  call,
  errorMessage,
  type RunRecord,
  type SeriesVariable,
  type VariablesView,
} from "../../engine";
import { count, sampling } from "../../format";
import { t } from "../../i18n";
import type { Quality } from "./chartData";
import { shortUnit } from "./chartData";
import { Diurnal } from "./Diurnal";
import { Fingerprint } from "./Fingerprint";
import { useChartColors } from "./palette";
import { Scatter } from "./Scatter";
import { TimeSeries } from "./TimeSeries";
import { useSeries } from "./useSeries";

type View = "series" | "fingerprint" | "diurnal" | "scatter";

const first = (names: string[], known: Set<string>) => names.find((n) => known.has(n));

/** What to draw before the reader chooses: the main fluxes, and the usual driver of them. */
function defaults(info: VariablesView) {
  const known = new Set(info.variables.map((v) => v.name));
  const fluxes = info.variables.filter((v) => v.group === "Fluxes").map((v) => v.name);
  const main = ["h", "le", "CO2_flux"].filter((n) => known.has(n));
  const series = (main.length ? main : fluxes).slice(0, 3);
  const single = series[0] ?? info.variables[0]?.name ?? null;
  const x =
    first(["ustar", "wind_speed", "air_temperature"], known) ?? info.variables[0]?.name ?? null;
  const y = first(["CO2_flux", "h", "le"], known) ?? fluxes[0] ?? info.variables[1]?.name ?? null;
  return { series, single, x, y };
}

export function Charts({ root, run }: { root: string; run: RunRecord }) {
  const colors = useChartColors();
  const [info, setInfo] = useState<VariablesView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("series");
  const [system, setSystem] = useState<string | null>(null);
  const [max, setMax] = useState<Quality>(2);
  const [typical, setTypical] = useState(true);
  const [byMonth, setByMonth] = useState(false);
  const [daily, setDaily] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [single, setSingle] = useState<string | null>(null);
  const [xName, setX] = useState<string | null>(null);
  const [yName, setY] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setError(null);
    call("runs.variables", { path: root, run_id: run.id })
      .then((v) => {
        if (!active) return;
        const d = defaults(v);
        setInfo(v);
        setSystem(v.systems[0] ?? null);
        setPicked(d.series);
        setSingle(d.single);
        setX(d.x);
        setY(d.y);
      })
      .catch((e) => active && setError(errorMessage(e)));
    return () => {
      active = false;
    };
  }, [root, run.id]);

  const byName = useMemo(() => new Map(info?.variables.map((v) => [v.name, v]) ?? []), [info]);
  const choose = (names: (string | null)[]): SeriesVariable[] =>
    names.flatMap((n) => (n ? (byName.get(n) ?? []) : []));
  const xv = xName ? byName.get(xName) : undefined;
  const yv = yName ? byName.get(yName) : undefined;
  const wanted =
    view === "series"
      ? choose(picked)
      : view === "scatter"
        ? choose([xName, yName])
        : choose([single]);
  const columns = [...new Set(wanted.flatMap((v) => (v.qc ? [v.name, v.qc] : [v.name])))];
  const { data, stale, error: seriesError } = useSeries(root, run.id, system, columns);

  const options = useMemo(
    () =>
      (info?.groups ?? []).map((group) => ({
        group,
        items: (info?.variables ?? [])
          .filter((v) => v.group === group)
          .map((v) => ({
            value: v.name,
            label: v.unit ? `${v.name} (${shortUnit(v.unit)})` : v.name,
          })),
      })),
    [info],
  );

  if (error) return <Alert color="red">{error}</Alert>;
  if (!info)
    return (
      <Group gap="xs" role="status">
        <Loader size="xs" />
        <Text size="sm" c="dimmed">
          {t("chart.loading")}
        </Text>
      </Group>
    );
  if (!info.available || !info.variables.length) return <Text c="dimmed">{t("chart.noFlux")}</Text>;

  const step = info.step_seconds ?? 1800;
  const picker = (label: string, value: string | null, onChange: (v: string) => void) => (
    <Select
      label={label}
      data={options}
      value={value}
      searchable
      allowDeselect={false}
      w={260}
      onChange={(v) => v && onChange(v)}
    />
  );
  const drawn = data;

  return (
    <Stack gap="md" className="run-charts">
      <Group align="end" gap="md" wrap="wrap">
        <SegmentedControl
          value={view}
          onChange={(v) => setView(v as View)}
          data={[
            { value: "series", label: t("chart.timeSeries") },
            { value: "fingerprint", label: t("chart.fingerprint") },
            { value: "diurnal", label: t("chart.typicalDay") },
            { value: "scatter", label: t("chart.relationship") },
          ]}
        />
        {info.systems.length > 1 && (
          <Select
            label={t("chart.system")}
            data={info.systems}
            value={system}
            allowDeselect={false}
            w={140}
            onChange={setSystem}
          />
        )}
        <div>
          <Text size="sm" fw={500} mb={4}>
            {t("chart.quality")}
          </Text>
          <SegmentedControl
            value={String(max)}
            onChange={(v) => setMax(Number(v) as Quality)}
            data={[
              { value: "0", label: t("chart.qc0") },
              { value: "1", label: t("chart.qc01") },
              { value: "2", label: t("chart.allFlags") },
            ]}
          />
        </div>
        {view === "series" && (
          <div>
            <Text size="sm" fw={500} mb={4}>
              {t("chart.resolution")}
            </Text>
            <SegmentedControl
              value={daily ? "daily" : "periods"}
              onChange={(v) => setDaily(v === "daily")}
              data={[
                { value: "periods", label: t("chart.eachPeriod") },
                { value: "daily", label: t("chart.dailyMean") },
              ]}
            />
          </div>
        )}
        {(view === "series" || view === "scatter") && (
          <div>
            <Text size="sm" fw={500} mb={4}>
              {t("chart.scale")}
            </Text>
            <SegmentedControl
              value={typical ? "typical" : "full"}
              onChange={(v) => setTypical(v === "typical")}
              data={[
                { value: "typical", label: t("chart.typicalRange") },
                { value: "full", label: t("chart.fullRange") },
              ]}
            />
          </div>
        )}
        {view === "diurnal" && (
          <SegmentedControl
            value={byMonth ? "month" : "all"}
            onChange={(v) => setByMonth(v === "month")}
            data={[
              { value: "all", label: t("chart.wholeRun") },
              { value: "month", label: t("chart.byMonth") },
            ]}
          />
        )}
      </Group>
      <Group align="end" gap="md" wrap="wrap">
        {view === "series" && (
          <MultiSelect
            label={t("chart.variables")}
            data={options}
            value={picked}
            searchable
            maxValues={4}
            w={520}
            onChange={setPicked}
          />
        )}
        {(view === "fingerprint" || view === "diurnal") &&
          picker(t("chart.variable"), single, setSingle)}
        {view === "scatter" && (
          <>
            {picker(t("chart.xAxis"), xName, setX)}
            {picker(t("chart.yAxis"), yName, setY)}
          </>
        )}
        <Text size="xs" c="dimmed" pb={8}>
          {count(info.total)} {t("chart.periods")}
          {info.start && info.end && ` · ${info.start.slice(0, 10)} → ${info.end.slice(0, 10)}`}
          {` · ${sampling(step)}`}
          {drawn && drawn.stride > 1 && ` · ${t("chart.thinned", { n: drawn.stride })}`}
        </Text>
      </Group>
      {seriesError && <Alert color="red">{seriesError}</Alert>}
      {!drawn && !seriesError && (
        <Group gap="xs" role="status">
          <Loader size="xs" />
          <Text size="sm" c="dimmed">
            {t("chart.loading")}
          </Text>
        </Group>
      )}
      {drawn && view === "series" && (
        <TimeSeries
          data={drawn}
          variables={wanted}
          max={max}
          typical={typical}
          daily={daily}
          step={step}
          colors={colors}
          stale={stale}
        />
      )}
      {drawn && view === "fingerprint" && wanted[0] && (
        <Fingerprint
          data={drawn}
          variable={wanted[0]}
          max={max}
          step={step}
          colors={colors}
          stale={stale}
        />
      )}
      {drawn && view === "diurnal" && wanted[0] && (
        <Diurnal
          data={drawn}
          variable={wanted[0]}
          max={max}
          step={step}
          byMonth={byMonth}
          colors={colors}
          stale={stale}
        />
      )}
      {drawn && view === "scatter" && xv && yv && (
        <Scatter
          data={drawn}
          x={xv}
          y={yv}
          max={max}
          typical={typical}
          colors={colors}
          stale={stale}
        />
      )}
      <Text size="xs" c="dimmed">
        {t("chart.tableNote")}
      </Text>
    </Stack>
  );
}
