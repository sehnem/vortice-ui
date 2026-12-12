// SPDX-License-Identifier: AGPL-3.0-or-later
// How a variable's periods split over the quality flags: a thin segmented bar and the figures
// beside it, so the colours are never the only way to read it.
import { Group, Text } from "@mantine/core";
import { count } from "../../format";
import { t } from "../../i18n";
import type { qcCounts } from "./chartData";
import type { ChartColors } from "./palette";

type Counts = ReturnType<typeof qcCounts>;

export function QcBar({ counts, colors }: { counts: Counts; colors: ChartColors }) {
  const flagged = counts.good + counts.care + counts.poor;
  if (!flagged) return null;
  const parts = [
    { key: "good", n: counts.good, color: colors.series, label: t("chart.qc0") },
    { key: "care", n: counts.care, color: colors.care, label: t("chart.qc1") },
    { key: "poor", n: counts.poor, color: colors.poor, label: t("chart.qc2") },
  ];
  const percent = (n: number) => `${Math.round((n / flagged) * 100)}%`;
  const summary = parts.map((p) => `${p.label} ${percent(p.n)}`).join(", ");
  return (
    <Group gap="sm" wrap="nowrap" className="chart-qc">
      <div className="chart-qc-bar" role="img" aria-label={`${t("chart.qcShare")}: ${summary}`}>
        {parts
          .filter((p) => p.n)
          .map((p) => (
            <span key={p.key} style={{ flex: p.n, background: p.color }} />
          ))}
      </div>
      <Group gap="xs" wrap="nowrap">
        {parts
          .filter((p) => p.n)
          .map((p) => (
            <Text size="xs" key={p.key} c="dimmed" title={`${count(p.n)} ${t("chart.periods")}`}>
              <span className="chart-swatch" style={{ background: p.color }} aria-hidden="true" />
              {p.label} {percent(p.n)}
            </Text>
          ))}
      </Group>
    </Group>
  );
}
