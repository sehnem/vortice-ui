// SPDX-License-Identifier: AGPL-3.0-or-later
// A stream's coverage: its spans with data drawn on a shared time range, gaps blank.

interface Props {
  spans: number[][]; // [start, end] in ms as recorded
  range: [number, number];
  label: string;
}

export function Coverage({ spans, range, label }: Props) {
  const [t0, t1] = range;
  const width = t1 - t0 || 1;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox="0 0 1000 10"
      preserveAspectRatio="none"
      width="100%"
      height={12}
      style={{
        display: "block",
        background: "var(--mantine-color-default-hover)",
        borderRadius: 2,
      }}
    >
      {spans.map(([a = 0, b = 0]) => {
        const x = ((a - t0) / width) * 1000;
        return (
          <rect
            key={a}
            data-testid="span"
            x={x}
            y={0}
            width={Math.max(((b - a) / width) * 1000, 0.8)}
            height={10}
            fill="var(--mantine-color-blue-6)"
          />
        );
      })}
    </svg>
  );
}
