// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { RunRecord, SeriesData, VariablesView } from "../../engine";

const invoke = vi.hoisted(() => vi.fn());
const plots = vi.hoisted(() => [] as { opts: unknown; data: (number | null)[][] }[]);
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@mantine/hooks", async (orig) => ({
  ...(await orig<typeof import("@mantine/hooks")>()),
  useElementSize: () => ({ ref: { current: null }, width: 800, height: 0 }),
}));
vi.mock("uplot", () => {
  class FakePlot {
    constructor(opts: unknown, data: (number | null)[][]) {
      plots.push({ opts, data });
    }
    destroy() {}
    static tzDate(d: Date) {
      return d;
    }
  }
  return { default: FakePlot };
});
vi.mock("uplot/dist/uPlot.min.css", () => ({}));
HTMLCanvasElement.prototype.getContext = () => null;

const { Charts } = await import("./Charts");

const RUN: RunRecord = {
  id: "run1",
  variant: "default",
  status: "complete",
  created: "2025-01-15",
  options: {},
  output: "/output",
};
const START = Date.UTC(2025, 0, 15) / 1000;
const VARIABLES: VariablesView = {
  available: true,
  systems: ["ec", "ec2"],
  total: 4,
  start: "2025-01-15 00:00:00",
  end: "2025-01-15 01:30:00",
  step_seconds: 1800,
  groups: ["Fluxes", "Turbulence and wind"],
  variables: [
    {
      name: "h",
      unit: "W m-2",
      description: "Sensible heat.",
      group: "Fluxes",
      valid: 4,
      qc: "qc_h",
    },
    {
      name: "le",
      unit: "W m-2",
      description: "Latent heat.",
      group: "Fluxes",
      valid: 4,
      qc: "qc_le",
    },
    {
      name: "ustar",
      unit: "m s-1",
      description: "u*.",
      group: "Turbulence and wind",
      valid: 4,
      qc: "qc_tau",
    },
  ],
};
const SERIES: SeriesData = {
  times: [0, 1, 2, 3].map((i) => START + i * 1800),
  values: {
    h: [10, 20, 30, 40],
    qc_h: [0, 1, 2, 0],
    le: [1, 2, 3, 4],
    qc_le: [0, 0, 0, 0],
    ustar: [0.1, 0.2, 0.3, 0.4],
    qc_tau: [0, 0, 0, 0],
  },
  total: 4,
  stride: 1,
};

function engine(variables: VariablesView = VARIABLES) {
  invoke.mockImplementation((_cmd, { method, params }) => {
    if (method === "runs.variables") return Promise.resolve(variables);
    if (method === "runs.series") {
      const values = Object.fromEntries(params.columns.map((c: string) => [c, SERIES.values[c]]));
      return Promise.resolve({ ...SERIES, values });
    }
    return Promise.reject(new Error(`unexpected ${method}`));
  });
}
const mount = () =>
  render(
    <MantineProvider env="test">
      <Charts root="/project" run={RUN} />
    </MantineProvider>,
  );
const requests = () =>
  invoke.mock.calls.filter(([, a]) => a.method === "runs.series").map(([, a]) => a.params);

beforeEach(() => {
  invoke.mockReset();
  plots.length = 0;
});

it("draws the main fluxes on the first system, with their quality flags requested too", async () => {
  engine();
  mount();
  await waitFor(() => expect(plots.length).toBe(2));
  expect(requests().at(-1)).toMatchObject({
    run_id: "run1",
    system: "ec",
    columns: ["h", "qc_h", "le", "qc_le"],
  });
  // good, use-with-care and discard periods are separate series on one clock
  const [times, good, care, poor] = plots[0]?.data ?? [];
  expect(times).toEqual(SERIES.times);
  expect(good).toEqual([10, null, null, 40]);
  expect(care).toEqual([null, 20, null, null]);
  expect(poor).toEqual([null, null, 30, null]);
  expect(screen.getByText("QC 0 50%")).toBeTruthy();
});

it("a quality limit leaves the doubtful periods out", async () => {
  engine();
  mount();
  await waitFor(() => expect(plots.length).toBe(2));
  plots.length = 0;
  fireEvent.click(screen.getByText("QC 0–1"));
  await waitFor(() => expect(plots.length).toBeGreaterThan(0));
  const [, , , poor] = plots.at(-2)?.data ?? [];
  expect(poor).toEqual([null, null, null, null]);
});

it("switching to the fingerprint asks for one variable and its flag", async () => {
  engine();
  mount();
  await waitFor(() => expect(plots.length).toBe(2));
  fireEvent.click(screen.getByText("Fingerprint"));
  await waitFor(() => expect(screen.getByRole("img", { name: "Fingerprint: h" })).toBeTruthy());
  expect(requests().at(-1)).toMatchObject({ columns: ["h", "qc_h"] });
});

it("the typical day is drawn from the periods within the quality limit", async () => {
  engine();
  mount();
  await waitFor(() => expect(plots.length).toBe(2));
  plots.length = 0;
  fireEvent.click(screen.getByText("Typical day"));
  await waitFor(() => expect(plots.length).toBeGreaterThan(0));
  const [hours, , , median] = plots.at(-1)?.data ?? [];
  expect(hours).toHaveLength(48);
  // the first three periods are at 00:00, 00:30 and 01:00; the median of the first is 10
  expect(median?.[0]).toBe(10);
});

it("says so when the run has no flux table", async () => {
  engine({ ...VARIABLES, available: false, variables: [], groups: [], systems: [] });
  mount();
  await waitFor(() =>
    expect(screen.getByText("This run's output has no flux table to chart.")).toBeTruthy(),
  );
  expect(requests()).toHaveLength(0);
});

it("shows an engine error instead of an empty chart", async () => {
  invoke.mockRejectedValue(new Error("the output is gone"));
  mount();
  await waitFor(() => expect(screen.getByText(/the output is gone/)).toBeTruthy());
});
