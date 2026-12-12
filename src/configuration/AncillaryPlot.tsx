// SPDX-License-Identifier: AGPL-3.0-or-later
import { Box, useComputedColorScheme } from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import { useEffect, useRef } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import type { AncillaryPreview } from "../engine";
import { t } from "../i18n";
import {
  axisColor,
  axisStyle,
  numberValues,
  plotPadding,
  recordedClock,
  timeSpace,
  timeValues,
} from "../plotStyle";

export function AncillaryPlot({
  preview,
  unit,
  method,
}: {
  preview: AncillaryPreview;
  unit: string;
  method?: string;
}) {
  const { ref, width } = useElementSize();
  const host = useRef<HTMLDivElement>(null);
  const scheme = useComputedColorScheme("light");
  useEffect(() => {
    if (!host.current || !width || !preview.curve.length) return;
    const seasons = [...new Set(preview.curve.map((p) => p.season))];
    const data: uPlot.AlignedData = [
      preview.curve.map((p) => Date.parse(`${p.at}Z`) / 1000),
      ...seasons.map((season) => preview.curve.map((p) => (p.season === season ? p.value : null))),
      preview.curve.map((p) => p.observed ?? null),
    ];
    const axis = axisColor(scheme);
    const plot = new uPlot(
      {
        width,
        height: 240,
        tzDate: recordedClock,
        cursor: { drag: { x: true, y: false } },
        padding: plotPadding,
        legend: { show: false },
        series: [
          {},
          ...seasons.map(() => ({
            label: t("anc.estimate"),
            stroke: "#187c92",
            width: 2,
            spanGaps: false,
            paths: method === "step" ? uPlot.paths.stepped?.({ align: 1 }) : undefined,
            points: { show: false },
          })),
          {
            label: t("anc.observations"),
            stroke: "#d17c2b",
            width: 0,
            points: { show: true, size: 9, fill: "#d17c2b" },
          },
        ],
        axes: [
          { ...axisStyle(axis), values: timeValues, space: timeSpace },
          {
            ...axisStyle(axis),
            label: unit,
            size: 65,
            labelSize: 16,
            values: numberValues,
          },
        ],
      },
      data,
      host.current,
    );
    return () => plot.destroy();
  }, [preview, unit, width, scheme, method]);
  return (
    <Box ref={ref}>
      <div ref={host} data-testid="ancillary-plot" role="img" aria-label={t("anc.plotLabel")} />
    </Box>
  );
}
