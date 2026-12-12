// SPDX-License-Identifier: AGPL-3.0-or-later
import type { DateHint, Observation } from "../engine";
import { t } from "../i18n";

export interface AncillaryProject {
  root: string;
  stationVersion: string;
  variants: string[];
  dirty: boolean;
}
export const quantityLabels = () => ({
  canopy_height: t("anc.canopy"),
  lai: t("anc.lai"),
  displacement_height: t("anc.displacement"),
  roughness_length: t("anc.roughness"),
  other: t("anc.other"),
});
export const seriesUnit = (quantity?: string) =>
  quantity === "lai" ? "1" : quantity === "other" ? t("anc.nativeUnit") : "m";
export function observationHints(points: Observation[], id: string, timezone = ""): DateHint[] {
  return [...points]
    .filter((p) => /^\d{4}-\d{2}-\d{2}(?:[T ]|$)/.test(p.at))
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((p) => ({
      kind: "observation",
      value: p.at.replace(" ", "T"),
      source: `${id} · ${p.value} ${p.unit === "native" ? t("anc.nativeUnit") : (p.unit ?? "m")}`,
      timezone,
    }));
}
