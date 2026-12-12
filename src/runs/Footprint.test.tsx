// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { FootprintView, RunRecord } from "../engine";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
const { Footprint, ringStep, wedge } = await import("./Footprint");

const run: RunRecord = {
  id: "a",
  variant: "default",
  status: "complete",
  created: "2025-01-15",
  options: {},
  output: "/output",
  summary: {},
  message: "",
  progress: 0,
  total: 0,
  events: [],
  error: null,
  finished: null,
  pid: null,
};
const view: FootprintView = {
  available: true,
  reason: null,
  models: { kljun_04: 90 },
  periods: 100,
  used: 90,
  months: ["2025-01", "2025-02"],
  peak: 40,
  profile: { "10": 20, "30": 40, "50": 70, "70": 110, "80": 140, "90": 200 },
  sectors: [
    { from_deg: 90, to_deg: 100, periods: 60, peak: 40, x50: 70, x80: 140, x90: 200 },
    { from_deg: 270, to_deg: 280, periods: 30, peak: 30, x50: 50, x80: 100, x90: 150 },
  ],
};
beforeEach(() => {
  invoke.mockReset();
  invoke.mockResolvedValue(view);
});
const show = () =>
  render(
    <MantineProvider env="test">
      <Footprint root="/project" run={run} />
    </MantineProvider>,
  );

it("says how far the flux comes from and draws a wedge per wind sector", async () => {
  show();
  const summary = await screen.findByText(/Half of it within/);
  expect(summary.textContent).toContain("70 m");
  expect(summary.textContent).toContain("200 m");
  expect(screen.getByTestId("footprint-sector-90")).toBeTruthy();
  expect(screen.getByTestId("footprint-sector-270")).toBeTruthy();
  fireEvent.mouseEnter(screen.getByTestId("footprint-sector-90"));
  expect(screen.getByText(/Wind from 90–100° \(E\)/)).toBeTruthy();
  expect(screen.getByText(/Half of the flux within 70 m/)).toBeTruthy();
});

it("narrows to a month and explains a run without footprints", async () => {
  show();
  await screen.findByText(/Half of it within/);
  expect(screen.getByRole("combobox", { name: "Period" })).toBeTruthy();
  invoke.mockResolvedValue({
    ...view,
    available: false,
    reason: "No period has a footprint: switch a footprint model on.",
    sectors: [],
  });
  fireEvent.click(screen.getByRole("combobox", { name: "Period" }));
  fireEvent.click(await screen.findByText("2025-02"));
  expect(await screen.findByText(/switch a footprint model on/)).toBeTruthy();
  await waitFor(() =>
    expect(invoke).toHaveBeenLastCalledWith("engine_call", {
      method: "runs.footprint",
      params: { path: "/project", run_id: "a", month: "2025-02" },
    }),
  );
});

it("picks round rings and draws wedges from north, clockwise", () => {
  expect([ringStep(300), ringStep(1000), ringStep(45)]).toEqual([100, 500, 20]);
  expect(wedge(90, 100, 100)).toMatch(/^M220 220L320\.0 220\.0A100\.0 100\.0 0 0 1 /);
});
