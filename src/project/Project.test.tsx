// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Note, ProjectInfo, StreamInfo } from "../engine";

const invoke = vi.fn();
const open = vi.fn();
let emit: ((n: Note) => void) | undefined;

vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: (...a: unknown[]) => open(...a) }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: (_: string, cb: (e: { payload: Note }) => void) => {
    emit = (n) => cb({ payload: n });
    return Promise.resolve(() => {
      emit = undefined;
    });
  },
}));
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({ onDragDropEvent: () => Promise.resolve(() => {}) }),
}));

const { App } = await import("../App");
const { runJob } = await import("../engine");

const HOUR = 3_600_000;
const T0 = Date.UTC(2025, 0, 15);

function stream(over: Partial<StreamInfo> = {}): StreamInfo {
  return {
    id: "hf",
    format: "toa5",
    sampling: "10 Hz",
    sources: ["raw/hf"],
    pattern: "*.dat",
    missing: [],
    files: 48,
    scanned: 48,
    unreadable: 0,
    records: 864_000,
    first: "2025-01-15T00:00:00",
    last: "2025-01-15T23:59:59.9",
    coverage: [
      [T0, T0 + 10 * HOUR],
      [T0 + 12 * HOUR, T0 + 24 * HOUR],
    ],
    layouts: [
      { since: "2025-01-15T00:00:00", columns: ["Ux", "Uz"], step_s: 0.1, files: 30 },
      { since: "2025-01-15T15:00:00", columns: ["Ux", "Uz", "Ts"], step_s: 0.1, files: 18 },
    ],
    issues: ["1 file(s) start before the previous file ends (overlapping records)"],
    ...over,
  };
}

function project(over: Partial<ProjectInfo> = {}): ProjectInfo {
  return {
    root: "/work/fazenda",
    name: "fazenda",
    station: "station.toml",
    site: "Fazenda Experimental",
    variants: ["default"],
    problems: [],
    streams: [stream()],
    ...over,
  };
}

const HELLO = { engine: "0.1.0", vortice: "0.1.0", tob: "0.3.0", python: "3.12.9" };

function engine(answers: Record<string, (params: Record<string, unknown>) => unknown>) {
  invoke.mockImplementation(
    (_cmd: string, { method, params }: { method: string; params: Record<string, unknown> }) => {
      if (method === "app.hello") return Promise.resolve(HELLO);
      if (method === "setup.load" && !answers[method])
        return Promise.resolve({
          path: params.path,
          required: false,
          revision: 0,
          draft: null,
          stale: false,
          issues: [],
          configuration: {
            kind: "station",
            variant: "default",
            version: "station-1",
            station_version: "station-1",
            values: {},
            columns: {},
            references: {},
            date_hints: [],
            timezone: "UTC",
            schema_: {},
            draft: false,
            file: "station.toml",
          },
        });
      if (method === "sites.overview" && !answers[method])
        return Promise.resolve({
          root: params.path,
          name: "fazenda",
          site: "Fazenda Experimental",
          streams: [],
          crops: 0,
          last_run: null,
          problems: [],
        });
      const a = answers[method];
      if (!a) return Promise.reject({ code: -32601, message: `no method ${method}` });
      try {
        return Promise.resolve(a(params));
      } catch (e) {
        return Promise.reject(e);
      }
    },
  );
}

function renderApp() {
  return render(
    <MantineProvider>
      <App />
    </MantineProvider>,
  );
}

async function ready() {
  await screen.findByTestId("versions");
}

describe("projects", () => {
  beforeEach(() => {
    invoke.mockReset();
    open.mockReset();
    localStorage.clear();
    emit = undefined;
  });

  it("opens a project folder and shows its streams", async () => {
    engine({ "project.open": () => project() });
    open.mockResolvedValue("/work/fazenda");
    renderApp();
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Open existing site" }));
    const card = await screen.findByTestId("stream-hf");
    expect(card.textContent).toContain("864,000 records");
    expect(card.textContent).toContain("48 files");
    // Nothing is left to read, so there is nothing to scan.
    expect(screen.queryByRole("button", { name: "Scan files" })).toBeNull();
    expect(card.textContent).toContain("+Ts");
    expect(card.textContent).toContain("overlapping records");
    expect(screen.getAllByTestId("span")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Scan files" })).toBeNull();
    expect(invoke).not.toHaveBeenCalledWith(
      "engine_call",
      expect.objectContaining({ method: "project.scan" }),
    );
  });

  it("remembers opened projects and reopens them from the list", async () => {
    engine({ "project.open": () => project() });
    open.mockResolvedValue("/work/fazenda");
    const first = renderApp();
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Open existing site" }));
    await screen.findByTestId("stream-hf");
    first.unmount();
    renderApp();
    await ready();
    fireEvent.click(await screen.findByRole("button", { name: "Open site" }));
    expect(await screen.findByTestId("stream-hf")).toBeTruthy();
  });

  it("offers to forget a recent project that no longer opens", async () => {
    localStorage.setItem(
      "vortice-ui.sites",
      JSON.stringify([{ root: "/gone", name: "gone", site: null, opened: "2025-01-01T00:00:00Z" }]),
    );
    engine({
      "sites.overview": () => {
        throw { code: -32603, message: "/gone does not exist" };
      },
    });
    renderApp();
    await ready();

    expect(await screen.findByText("/gone does not exist")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Options for gone" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remove from site list" }));
    expect(screen.getByText("No sites linked yet")).toBeTruthy();
  });

  it("creates the project identity before the sensor-first setup adds data", async () => {
    engine({ "project.create": () => project({ streams: [stream()] }) });
    open.mockResolvedValueOnce("/work/fazenda").mockResolvedValueOnce(["/data/raw/hf"]);
    renderApp();
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "New site" }));
    fireEvent.click(await screen.findByRole("button", { name: "Browse…" }));
    await waitFor(() =>
      expect(screen.getByLabelText("Site name")).toHaveProperty("value", "fazenda"),
    );
    expect(screen.queryByRole("button", { name: "Add a folder…" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(await screen.findByTestId("stream-hf")).toBeTruthy();
    expect(invoke).toHaveBeenCalledWith("engine_call", {
      method: "project.create",
      params: { path: "/work/fazenda", name: "fazenda", sources: [] },
    });
  });

  it("reads the files not read yet when a project opens, showing progress", async () => {
    let opened = 0;
    engine({
      "project.open": () => {
        opened++;
        return opened === 1 ? project({ streams: [stream({ scanned: 40 })] }) : project();
      },
      "project.scan": () => ({ job: "j7" }),
    });
    open.mockResolvedValue("/work/fazenda");
    renderApp();
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Open existing site" }));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("engine_call", {
        method: "project.scan",
        params: { path: "/work/fazenda" },
      }),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Stop" })).toHaveProperty("disabled", false),
    );
    emit?.({ method: "job.progress", params: { job: "j7", done: 3, total: 8, message: "x.dat" } });
    expect(await screen.findByText(/Reading files: 3 of 8/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(invoke).toHaveBeenCalledWith("engine_call", {
      method: "jobs.cancel",
      params: { job: "j7" },
    });
    emit?.({ method: "job.done", params: { job: "j7", ok: false, cancelled: true, error: null } });
    await waitFor(() => expect(screen.queryByTestId("scan-progress")).toBeNull());
    expect(opened).toBe(2); // reloaded after the scan
  });
});

describe("runJob", () => {
  it("keeps the events a job sends before its id is known", async () => {
    const progress: number[] = [];
    const done = runJob(
      () => {
        emit?.({ method: "job.progress", params: { job: "j1", done: 1, total: 2 } });
        emit?.({ method: "job.progress", params: { job: "j9", done: 5, total: 9 } });
        emit?.({ method: "job.done", params: { job: "j1", ok: true } });
        return Promise.resolve({ job: "j1" });
      },
      (p) => progress.push(p.done),
    );
    expect(await done).toEqual({ job: "j1", ok: true });
    expect(progress).toEqual([1]);
    expect(emit).toBeUndefined(); // stopped listening
  });
});
