// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FileInfo, Series } from "../engine";

const invoke = vi.fn();
const open = vi.fn();
const plots: { data: unknown[]; opts: { hooks: { setSelect: ((u: unknown) => void)[] } } }[] = [];
let drop: ((e: { payload: { type: string; paths?: string[] } }) => void) | undefined;

vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: (...a: unknown[]) => open(...a) }));
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({
    onDragDropEvent: (cb: typeof drop) => {
      drop = cb;
      return Promise.resolve(() => {});
    },
  }),
}));
vi.mock("@mantine/hooks", async (orig) => ({
  ...(await orig<typeof import("@mantine/hooks")>()),
  useElementSize: () => ({ ref: { current: null }, width: 800, height: 0 }),
}));
vi.mock("uplot", () => {
  class FakePlot {
    constructor(opts: (typeof plots)[number]["opts"], data: unknown[]) {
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

const { Inspector } = await import("./Inspector");

const INFO: FileInfo = {
  path: "/data/site/ts_2025-01-15.dat",
  name: "ts_2025-01-15.dat",
  size_bytes: 12_345_678,
  format: "toa5",
  records: 36000,
  first: "2025-01-15T00:00:00",
  last: "2025-01-15T00:59:59.9",
  step_s: 0.1,
  timestamp: "TIMESTAMP",
  columns: [
    { name: "Ux", unit: "m/s" },
    { name: "Uy", unit: "m/s" },
    { name: "Uz", unit: "m/s" },
    { name: "Ts", unit: "C" },
  ],
  facts: [{ key: "logger.model", value: "CR3000", source: "toa5 header" }],
};

const SERIES: Series = {
  mode: "envelope",
  records: 36000,
  x: [0, 50, 100, 150],
  traces: [
    { name: "Ux", values: [1, 2, 1, null] },
    { name: "Uy", values: [0, 1, 0, 1] },
    { name: "Uz", values: [0, 0, 0, 0] },
  ],
  skipped: {},
};

function answer(method: string, params: Record<string, unknown>) {
  if (method !== "engine_call") throw new Error(method);
  const m = params.method;
  if (m === "files.inspect") return Promise.resolve(INFO);
  if (m === "files.series") return Promise.resolve(SERIES);
  return Promise.reject({ code: -32601, message: `no method ${String(m)}` });
}

function renderInspector() {
  return render(
    <MantineProvider>
      <Inspector onBack={() => {}} />
    </MantineProvider>,
  );
}

describe("Inspector", () => {
  beforeEach(() => {
    invoke.mockReset();
    open.mockReset();
    plots.length = 0;
    drop = undefined;
    invoke.mockImplementation(answer);
  });

  it("opens a file from the dialog and summarises it", async () => {
    open.mockResolvedValue(INFO.path);
    renderInspector();
    fireEvent.click(screen.getByRole("button", { name: "Open a file…" }));
    const summary = await screen.findByTestId("summary");
    for (const text of ["toa5", "36,000", "2025-01-15 00:00:00", "10 Hz", "12.3 MB", "60 min"]) {
      expect(summary.textContent).toContain(text);
    }
    expect(invoke).toHaveBeenCalledWith("engine_call", {
      method: "files.inspect",
      params: { path: INFO.path },
    });
  });

  it("plots the first columns over the whole file, then zooms to a dragged window", async () => {
    open.mockResolvedValue(INFO.path);
    renderInspector();
    fireEvent.click(screen.getByRole("button", { name: "Open a file…" }));
    expect(await screen.findByTestId("plot-status")).toHaveProperty(
      "textContent",
      "36,000 records, drawn as the minimum and maximum per pixel",
    );
    expect(invoke).toHaveBeenCalledWith("engine_call", {
      method: "files.series",
      params: {
        path: INFO.path,
        columns: ["Ux", "Uy", "Uz"],
        start: null,
        end: null,
        pixels: 1200,
      },
    });
    await waitFor(() => expect(plots).toHaveLength(3));
    // x is drawn in seconds on the recorded clock
    expect(plots[0]?.data[0]).toEqual([0, 0.05, 0.1, 0.15]);

    const start = Date.UTC(2025, 0, 15, 0, 10);
    const end = Date.UTC(2025, 0, 15, 0, 20);
    const fake = {
      select: { left: 10, width: 100 },
      posToVal: (px: number) => (px === 10 ? start / 1000 : end / 1000),
      setSelect: () => {},
    };
    plots[0]?.opts.hooks.setSelect[0]?.(fake);
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("engine_call", {
        method: "files.series",
        params: {
          path: INFO.path,
          columns: ["Ux", "Uy", "Uz"],
          start: "2025-01-15T00:10:00.000",
          end: "2025-01-15T00:20:00.000",
          pixels: 1200,
        },
      }),
    );
    expect(await screen.findByRole("button", { name: "Whole file" })).toBeTruthy();
  });

  it("opens a dropped file", async () => {
    renderInspector();
    await waitFor(() => expect(drop).toBeDefined());
    drop?.({ payload: { type: "drop", paths: ["/data/dropped.dat"] } });
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("engine_call", {
        method: "files.inspect",
        params: { path: "/data/dropped.dat" },
      }),
    );
  });

  it("shows why a file could not be read", async () => {
    open.mockResolvedValue("/data/broken.dat");
    invoke.mockImplementation(() => Promise.reject({ code: -32000, message: "not a data file" }));
    renderInspector();
    fireEvent.click(screen.getByRole("button", { name: "Open a file…" }));
    expect(await screen.findByText("not a data file")).toBeTruthy();
    expect(screen.getByText("Could not read /data/broken.dat")).toBeTruthy();
  });

  it("does nothing when the dialog is cancelled", async () => {
    open.mockResolvedValue(null);
    renderInspector();
    fireEvent.click(screen.getByRole("button", { name: "Open a file…" }));
    await waitFor(() => expect(open).toHaveBeenCalled());
    expect(invoke).not.toHaveBeenCalled();
  });
});
