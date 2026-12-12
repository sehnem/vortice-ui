// SPDX-License-Identifier: AGPL-3.0-or-later
// Where the flux comes from: the distances each period records, by the direction the wind blows from.
import { Alert, Group, Loader, Select, Stack, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import { LINE, MARK } from "../configuration/CanopyChart";
import {
  call,
  errorMessage,
  type FootprintSector,
  type FootprintView,
  type RunRecord,
} from "../engine";
import { count } from "../format";

const SIZE = 440;
const CENTRE = SIZE / 2;
const RADIUS = 190;
const POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const compass = (deg: number) => POINTS[Math.round(deg / 45) % 8] ?? "N";
const metres = (value: number) => `${count(Math.round(value))} m`;

/** A round step (1, 2 or 5 times a power of ten) that puts two to four rings in the range. */
export function ringStep(max: number) {
  const raw = max / 3;
  const power = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 5, 10].find((m) => m * power >= raw) ?? 10) * power;
}

const point = (bearing: number, r: number) => {
  const a = (bearing * Math.PI) / 180;
  return [CENTRE + r * Math.sin(a), CENTRE - r * Math.cos(a)] as const;
};
export function wedge(from: number, to: number, r: number) {
  const [x0, y0] = point(from, r);
  const [x1, y1] = point(to, r);
  return `M${CENTRE} ${CENTRE}L${x0.toFixed(1)} ${y0.toFixed(1)}A${r.toFixed(1)} ${r.toFixed(1)} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}Z`;
}

function PlanView({ sectors }: { sectors: FootprintSector[] }) {
  const [hover, setHover] = useState<FootprintSector | null>(null);
  const reach = Math.max(...sectors.map((s) => s.x90), 1);
  const step = ringStep(reach);
  const range = Math.ceil(reach / step) * step;
  const scale = (m: number) => (m / range) * RADIUS;
  return (
    <div className="footprint-plan">
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="img"
        aria-label="Footprint by wind direction"
        data-testid="footprint-plan"
      >
        {Array.from({ length: Math.round(range / step) }, (_, i) => (i + 1) * step).map((m) => (
          <g key={m}>
            <circle
              cx={CENTRE}
              cy={CENTRE}
              r={scale(m)}
              fill="none"
              stroke="var(--app-border)"
              strokeDasharray="3 4"
            />
            <text
              x={CENTRE + scale(m) * Math.SQRT1_2 + 4}
              y={CENTRE - scale(m) * Math.SQRT1_2 - 3}
              className="canopy-axis footprint-ring"
            >
              {metres(m)}
            </text>
          </g>
        ))}
        {sectors.map((s) => (
          <g key={s.from_deg}>
            <path d={wedge(s.from_deg, s.to_deg, scale(s.x90))} fill={LINE} fillOpacity={0.16} />
            <path d={wedge(s.from_deg, s.to_deg, scale(s.x80))} fill={LINE} fillOpacity={0.3} />
            <path d={wedge(s.from_deg, s.to_deg, scale(s.x50))} fill={LINE} fillOpacity={0.55} />
          </g>
        ))}
        {sectors.map((s) => (
          // biome-ignore lint/a11y/useSemanticElements: A wedge of the drawing cannot be an HTML button; it takes focus and names its numbers.
          <path
            key={`hit-${s.from_deg}`}
            d={wedge(s.from_deg, s.to_deg, RADIUS)}
            fill="transparent"
            stroke={hover?.from_deg === s.from_deg ? "var(--mantine-color-text)" : "none"}
            role="button"
            tabIndex={0}
            aria-label={`Wind from ${s.from_deg} to ${s.to_deg} degrees: half of the flux within ${metres(s.x50)}, 90 % within ${metres(s.x90)}`}
            onMouseEnter={() => setHover(s)}
            onMouseLeave={() => setHover(null)}
            onFocus={() => setHover(s)}
            onBlur={() => setHover(null)}
            data-testid={`footprint-sector-${s.from_deg}`}
          />
        ))}
        {POINTS.filter((_, i) => i % 2 === 0).map((name, i) => {
          const [x, y] = point(i * 90, RADIUS + 14);
          return (
            <text key={name} x={x} y={y + 4} textAnchor="middle" className="canopy-axis">
              {name}
            </text>
          );
        })}
        <circle cx={CENTRE} cy={CENTRE} r={5} fill={MARK} stroke="var(--app-surface)" />
      </svg>
      <div className="footprint-readout" aria-live="polite">
        {hover ? (
          <>
            <Text size="sm" fw={600}>
              Wind from {hover.from_deg}–{hover.to_deg}° ({compass(hover.from_deg + 5)}) ·{" "}
              {count(hover.periods)} periods
            </Text>
            <Text size="xs" c="dimmed">
              Half of the flux within {metres(hover.x50)}, 80 % within {metres(hover.x80)}, 90 %
              within {metres(hover.x90)}. Peak at {metres(hover.peak)}.
            </Text>
          </>
        ) : (
          <Text size="xs" c="dimmed">
            Point at a direction for its numbers.
          </Text>
        )}
      </div>
    </div>
  );
}

const W = 340;
const H = 220;
const L = 44;
function Profile({ profile, peak }: { profile: Record<string, number>; peak: number | null }) {
  const shares = Object.keys(profile)
    .map(Number)
    .sort((a, b) => a - b);
  const far = Math.max(...shares.map((s) => profile[String(s)] ?? 0), 1);
  const x = (m: number) => L + (m / (far * 1.05)) * (W - L - 12);
  const y = (share: number) => H - 26 - (share / 100) * (H - 40);
  const path = [[0, 0] as const, ...shares.map((s) => [profile[String(s)] ?? 0, s] as const)]
    .map(([m, s], i) => `${i ? "L" : "M"}${x(m).toFixed(1)} ${y(s).toFixed(1)}`)
    .join("");
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Share of the flux within a distance"
      data-testid="footprint-profile"
    >
      {[0, 50, 100].map((s) => (
        <g key={s}>
          <line x1={L} x2={W - 12} y1={y(s)} y2={y(s)} stroke="var(--app-border)" />
          <text x={L - 6} y={y(s) + 4} textAnchor="end" className="canopy-axis">
            {s} %
          </text>
        </g>
      ))}
      {peak != null && Number.isFinite(peak) && (
        <g>
          <line
            x1={x(peak)}
            x2={x(peak)}
            y1={y(100)}
            y2={y(0)}
            stroke={MARK}
            strokeDasharray="4 3"
          />
          <text x={x(peak) + 4} y={y(100) + 10} className="canopy-axis">
            peak
          </text>
        </g>
      )}
      <path d={path} fill="none" stroke={LINE} strokeWidth={2} />
      {shares.map((s) => (
        <circle key={s} cx={x(profile[String(s)] ?? 0)} cy={y(s)} r={3.5} fill={LINE} />
      ))}
      {[0, far / 2, far].map((m) => (
        <text key={m} x={x(m)} y={H - 8} textAnchor="middle" className="canopy-axis">
          {metres(m)}
        </text>
      ))}
    </svg>
  );
}

export function Footprint({ root, run }: { root: string; run: RunRecord }) {
  const [month, setMonth] = useState<string | null>(null);
  const [view, setView] = useState<FootprintView | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setError(null);
    call("runs.footprint", { path: root, run_id: run.id, month })
      .then((v) => active && setView(v))
      .catch((e) => active && setError(errorMessage(e)));
    return () => {
      active = false;
    };
  }, [root, run.id, month]);
  if (error) return <Alert color="red">{error}</Alert>;
  if (!view)
    return (
      <Group gap="xs" role="status">
        <Loader size="xs" />
        <Text size="sm" c="dimmed">
          Reading the footprints…
        </Text>
      </Group>
    );
  const picker = view.months.length > 1 && (
    <Select
      label="Period"
      data={[
        { value: "", label: "Every period" },
        ...view.months.map((m) => ({ value: m, label: m })),
      ]}
      value={month ?? ""}
      allowDeselect={false}
      onChange={(v) => setMonth(v || null)}
      w={200}
    />
  );
  if (!view.available)
    return (
      <Stack gap="sm">
        {picker}
        <Alert color="gray" title="No footprint to show">
          {view.reason}
        </Alert>
      </Stack>
    );
  const p = view.profile;
  return (
    <Stack gap="md" data-testid="footprint-view">
      <Group justify="space-between" align="end">
        <Text size="sm" c="dimmed" maw={640}>
          Each wedge points to where the wind blows from. Its darkest part holds half of the flux,
          the lighter ones 80 % and 90 %. Distances are the middle value of the periods in that 10°
          sector.
        </Text>
        {picker}
      </Group>
      <div className="footprint-layout">
        <PlanView sectors={view.sectors} />
        <Stack gap="sm">
          <Text fw={600}>How far the flux comes from</Text>
          <Text size="sm">
            Half of it within <b>{metres(p["50"] ?? 0)}</b>, 80 % within{" "}
            <b>{metres(p["80"] ?? 0)}</b>, 90 % within <b>{metres(p["90"] ?? 0)}</b>. The strongest
            contribution is at <b>{metres(view.peak ?? 0)}</b>.
          </Text>
          <Profile profile={p} peak={view.peak ?? null} />
          <Text size="xs" c="dimmed">
            {count(view.used)} of {count(view.periods)} periods have a footprint (
            {Object.entries(view.models)
              .map(([name, n]) => `${name.replaceAll("_", " ")}: ${count(n)}`)
              .join(", ")}
            ). Distances run along the wind; the width across it is not calculated.
          </Text>
        </Stack>
      </div>
    </Stack>
  );
}
