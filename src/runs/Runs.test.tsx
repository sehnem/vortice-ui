// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { ResultPage, RunRecord } from "../engine";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
const { Runs } = await import("./Runs");
const { Results } = await import("./Results");
beforeEach(() => {
  invoke.mockReset();
  invoke.mockImplementation((_cmd, { method }) =>
    Promise.resolve(method === "processing.overview" ? { configurations: [] } : { runs: [] }),
  );
});
it("allows execution options to be cleared and replaced without a manual run window", async () => {
  render(
    <MantineProvider env="test">
      <Runs root="/project" variants={["default"]} />
    </MantineProvider>,
  );
  fireEvent.click(screen.getByText("Execution options"));
  expect(screen.queryByRole("button", { name: "Configuration default" })).toBeNull();
  expect(screen.getByRole("heading", { name: "Update" })).toBeTruthy();
  expect(screen.queryByLabelText("Workers")).toBeNull();
  expect(
    screen.getByText("Processing automatically uses all available physical CPU cores."),
  ).toBeTruthy();
  expect(screen.queryByLabelText("First period start")).toBeNull();
  const field = screen.getByLabelText("Periods per block") as HTMLInputElement;
  fireEvent.change(field, { target: { value: "" } });
  expect(field.value).toBe("");
  await act(async () => {});
  // Nothing is checked or offered with an unusable option.
  expect(invoke.mock.calls.some(([, arg]) => arg.method === "runs.check")).toBe(false);
  expect(screen.queryByRole("button", { name: "Update output" })).toBeNull();
  fireEvent.change(field, { target: { value: "1" } });
  expect(field.value).toBe("1");
});

it("shows progress while an output loads and explains an empty table", async () => {
  let resolve: (page: ResultPage) => void = () => {};
  invoke.mockReturnValue(
    new Promise<ResultPage>((done) => {
      resolve = done;
    }),
  );
  render(
    <MantineProvider env="test">
      <Results
        root="/project"
        run={{
          id: "empty",
          variant: "default",
          status: "complete",
          created: "2025-01-15",
          options: {},
          output: "/output",
        }}
      />
    </MantineProvider>,
  );
  expect(screen.getByRole("status").textContent).toContain("Loading output table");
  await act(async () =>
    resolve({ tables: ["fluxes"], columns: ["period_start"], units: {}, rows: [], total: 0 }),
  );
  expect(screen.getByText("This output table has no rows.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Previous output page" })).toHaveProperty(
    "disabled",
    true,
  );
});

it("hides old result rows while a different table is loading", async () => {
  const old: ResultPage = {
    tables: ["fluxes", "periods"],
    columns: ["old_column"],
    units: {},
    rows: [["old-cell"]],
    total: 1,
  };
  let resolve: (page: ResultPage) => void = () => {};
  const pending = new Promise<ResultPage>((done) => {
    resolve = done;
  });
  invoke.mockImplementation((_cmd, { params }) =>
    params.table === "periods" ? pending : Promise.resolve(old),
  );
  const run: RunRecord = {
    id: "example",
    variant: "default",
    status: "complete",
    created: "2025-01-15",
    options: {},
    output: "/output",
  };
  render(
    <MantineProvider env="test">
      <Results root="/project" run={run} />
    </MantineProvider>,
  );
  await screen.findByText("old-cell");
  fireEvent.click(screen.getByLabelText("Output table", { selector: "input" }));
  fireEvent.click(await screen.findByRole("option", { name: "periods" }));
  await waitFor(() => expect(screen.queryByText("old-cell")).toBeNull());
  await act(async () => {
    resolve({ ...old, columns: ["new_column"], rows: [["new-cell"]] });
  });
  expect(await screen.findByText("new-cell")).toBeTruthy();
  expect(screen.queryByText("old-cell")).toBeNull();
});

it("checks the selected saved configuration and invalidates the plan when execution options change", async () => {
  invoke.mockImplementation((_cmd, { method }) =>
    Promise.resolve(
      method === "processing.overview"
        ? { configurations: [] }
        : method === "runs.check"
          ? {
              ok: true,
              token: "checked",
              systems: ["ec"],
              periods: { ec: 4 },
              files: { hf: 2 },
              fits: [],
              findings: [],
              plan: [],
              update: {
                action: "initial",
                reason: "First output",
                added: 2,
                changed: 0,
                removed: 0,
                output: "/processed/comparison",
              },
            }
          : { runs: [] },
    ),
  );
  render(
    <MantineProvider env="test">
      <Runs root="/project" variants={["default", "comparison"]} />
    </MantineProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Configuration comparison" }));
  // The saved configuration is checked without being asked.
  await screen.findByText("Ready to update");
  expect(invoke).toHaveBeenCalledWith("engine_call", {
    method: "runs.check",
    params: {
      path: "/project",
      variant: "comparison",
      block: 48,
      fail_fast: false,
      mode: "update",
    },
  });
  expect(
    (screen.getByRole("button", { name: "Update output" }) as HTMLButtonElement).disabled,
  ).toBe(false);
  fireEvent.click(screen.getByText("Execution options"));
  fireEvent.change(screen.getByLabelText("Periods per block"), { target: { value: "1" } });
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("engine_call", {
      method: "runs.check",
      params: expect.objectContaining({ variant: "comparison", block: 1 }),
    }),
  );
  expect(screen.queryByLabelText("First period start")).toBeNull();
});
it("keeps a published output accessible when the check finds no changes", async () => {
  const run: RunRecord = {
    id: "published",
    variant: "default",
    status: "complete",
    created: "2025-01-15",
    options: {},
    output: "/output",
    message: "4 periods OK",
  };
  invoke.mockImplementation((_cmd, { method }) =>
    Promise.resolve(
      method === "processing.overview"
        ? {
            configurations: [
              {
                variant: "default",
                run_id: "published",
                output: "/processed/default",
                summary: { ok: 4 },
              },
            ],
          }
        : method === "runs.check"
          ? {
              ok: true,
              token: "same",
              systems: [],
              periods: {},
              files: {},
              fits: [],
              findings: [],
              plan: [],
              update: {
                action: "unchanged",
                reason: "No changes",
                added: 0,
                changed: 0,
                removed: 0,
                output: "/processed/default",
              },
            }
          : { runs: [run] },
    ),
  );
  render(
    <MantineProvider env="test">
      <Runs root="/project" variants={["default"]} />
    </MantineProvider>,
  );
  await screen.findByRole("button", { name: "View output" });
  await screen.findByText("Output is up to date");
  expect(screen.queryByRole("button", { name: "Update output" })).toBeNull();
  expect(screen.getByRole("button", { name: "View output" })).toBeTruthy();
  expect(invoke.mock.calls.some(([, arg]) => arg.method === "runs.start")).toBe(false);
});

it("keeps result headers aligned with the engine's selected status columns", async () => {
  const page: ResultPage = {
    tables: ["periods"],
    columns: ["period_start", "status", "reason", "ambient_temperature_source"],
    selected: ["reason", "status"],
    rows: [["wind_incomplete", "skipped"]],
    total: 1,
    units: {},
  };
  invoke.mockResolvedValue(page);
  const run: RunRecord = {
    id: "status-output",
    variant: "default",
    status: "complete",
    created: "2025-01-05",
    options: {},
    output: "/output",
  };
  render(
    <MantineProvider env="test">
      <Results root="/project" run={run} initialTable="periods" />
    </MantineProvider>,
  );
  await screen.findByText("wind_incomplete");
  expect(screen.getAllByRole("columnheader").map((e) => e.textContent)).toEqual([
    "reason",
    "status",
  ]);
  expect(screen.getAllByRole("cell").map((e) => e.textContent)).toEqual([
    "wind_incomplete",
    "skipped",
  ]);
  expect(invoke).toHaveBeenCalledWith("engine_call", {
    method: "runs.table",
    params: {
      path: "/project",
      run_id: "status-output",
      table: "periods",
      columns: [],
      offset: 0,
      limit: 100,
    },
  });
});
