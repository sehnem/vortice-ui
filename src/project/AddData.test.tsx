// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { ImportPlan } from "../engine";
import { AddData } from "./AddData";

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../engine", async (original) => ({
  ...(await original<typeof import("../engine")>()),
  call,
  runJob: async (start: () => Promise<unknown>) => {
    await start();
    return { job: "j1", ok: true };
  },
}));

const plan: ImportPlan = {
  id: "a".repeat(32),
  station_hash: "station",
  status: "ready",
  current: "",
  error: null,
  mode: null,
  selections: [],
  station_after: null,
  excluded: [],
  groups: [
    {
      id: "import_1",
      format: "toa5",
      columns: ["u", "v", "w"],
      timestamp: "TIMESTAMP",
      step_s: 0.1,
      sampling: "10 Hz",
      identity: [],
      files: [{ path: "/raw/hf.dat", size: 2000, mtime_ns: 1, records: 20 }],
    },
  ],
};

beforeEach(() => {
  call.mockReset();
  call.mockImplementation(async (method: string) => {
    if (method === "project.pending_import") return { plan };
    if (method === "project.import_data") return { job: "j1" };
    if (method === "project.import_plan") return { ...plan, status: "complete" };
    throw new Error(method);
  });
});

it("guides a low frequency import and saves its selected interval convention", async () => {
  const slow = {
    ...plan,
    groups: [{ ...plan.groups[0], columns: ["Ta", "RH", "Rain"], step_s: 60, sampling: "60 s" }],
  };
  call.mockImplementation(async (method: string) => {
    if (method === "project.pending_import") return { plan: slow };
    if (method === "project.import_data") return { job: "j1" };
    if (method === "project.import_plan") return { ...slow, status: "complete" };
    throw new Error(method);
  });
  const added = vi.fn().mockResolvedValue(undefined);
  render(
    <MantineProvider env="test">
      <AddData root="/station" opened lowFrequency onClose={() => {}} onAdded={added} />
    </MantineProvider>,
  );
  expect(await screen.findByText(/meteorological logger files/)).toBeTruthy();
  const cadence = screen.getByLabelText("Sampling to use", { selector: "input" });
  fireEvent.focus(cadence);
  expect(await screen.findByRole("option", { name: "30 min" })).toBeTruthy();
  const reference = screen.getByLabelText("Timestamp marks", { selector: "input" });
  fireEvent.click(reference);
  fireEvent.click(await screen.findByRole("option", { name: "Start of record interval" }));
  const zone = screen.getByLabelText("Recorded clock timezone", { selector: "input" });
  fireEvent.click(zone);
  zone.focus();
  fireEvent.change(zone, { target: { value: "UTC" } });
  fireEvent.click(await screen.findByRole("option", { name: "UTC" }));
  fireEvent.click(screen.getByRole("button", { name: "Add to site" }));
  await waitFor(() => expect(added).toHaveBeenCalledWith(["import_1"]));
  expect(call).toHaveBeenCalledWith(
    "project.import_data",
    expect.objectContaining({
      selections: [{ id: "import_1", sampling: "60 s", timezone: "UTC", reference: "start" }],
    }),
  );
});

it("selects embedded biomet rather than the fast GHG table in a low frequency import", async () => {
  const file = { path: "/raw/logger.ghg", size: 2000, mtime_ns: 1, records: 20 };
  call.mockResolvedValue({
    plan: {
      ...plan,
      groups: [
        { ...plan.groups[0], id: "fast", format: "ghg", files: [file] },
        { ...plan.groups[0], id: "slow", format: "ghg_biomet", files: [file] },
      ],
    },
  });
  render(
    <MantineProvider env="test">
      <AddData root="/station" opened lowFrequency onClose={() => {}} onAdded={async () => {}} />
    </MantineProvider>,
  );
  expect(await screen.findByRole("checkbox", { name: /^slow/ })).toHaveProperty("checked", true);
  expect(screen.getByRole("checkbox", { name: /^fast/ })).toHaveProperty("checked", false);
});

it("offers searchable timezones and requires selecting one before import", async () => {
  const close = vi.fn();
  const added = vi.fn().mockResolvedValue(undefined);
  render(
    <MantineProvider env="test">
      <AddData root="/station" opened onClose={close} onAdded={added} />
    </MantineProvider>,
  );
  const zone = await screen.findByRole("combobox", { name: "Recorded clock timezone" });
  const submit = screen.getByRole("button", { name: "Add to site" });
  expect(submit).toHaveProperty("disabled", true);
  fireEvent.click(zone);
  zone.focus();
  fireEvent.change(zone, { target: { value: "Sao" } });
  fireEvent.click(await screen.findByRole("option", { name: /America/ }));
  expect(zone).toHaveProperty("value", "America/Sao_Paulo");
  fireEvent.click(submit);
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(call).toHaveBeenCalledWith("project.import_data", {
    path: "/station",
    import_id: plan.id,
    mode: "managed",
    confirmed: true,
    selections: [{ id: "import_1", sampling: "10 Hz", timezone: "America/Sao_Paulo" }],
  });
  expect(added).toHaveBeenCalledOnce();
});

it("appends a later batch to a selected stream using its saved clock and mapping identity", async () => {
  const base = call.getMockImplementation();
  call.mockImplementation(async (method: string, params: unknown) =>
    method === "streams.get"
      ? {
          station_hash: "station",
          stream: {
            id: "logger_hf",
            format: "parquet",
            sampling: "10 Hz",
            timestamp: { timezone: "UTC-03:00" },
          },
        }
      : base?.(method, params),
  );
  render(
    <MantineProvider env="test">
      <AddData
        root="/station"
        opened
        onClose={() => {}}
        onAdded={async () => {}}
        streams={[
          {
            id: "logger_hf",
            format: "parquet",
            sampling: "10 Hz",
            sources: [],
            pattern: null,
            missing: [],
            files: 4,
            scanned: 4,
            unreadable: 0,
            records: 100,
            first: null,
            last: null,
            coverage: [],
            issues: [],
            layouts: [{ columns: ["u", "v", "w"], files: 4, since: null, step_s: 0.1 }],
          },
        ]}
      />
    </MantineProvider>,
  );
  // The matching stream is already chosen, with its own clock: nothing to fill in.
  expect(await screen.findByDisplayValue(/Append to logger_hf/)).toBeTruthy();
  expect(screen.queryByLabelText("Recorded clock timezone", { selector: "input" })).toBeNull();
  expect(screen.queryByText("Data storage")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Add to site" }));
  await waitFor(() =>
    expect(call).toHaveBeenCalledWith(
      "project.import_data",
      expect.objectContaining({
        selections: [
          {
            id: "import_1",
            target: "logger_hf",
            sampling: "10 Hz",
            timezone: "UTC-03:00",
            reference: "end",
          },
        ],
      }),
    ),
  );
});

it("waits for pending review restoration before exposing the file picker", async () => {
  let resolve: (value: { plan: ImportPlan | null }) => void = () => {};
  const pending = new Promise<{ plan: ImportPlan | null }>((done) => {
    resolve = done;
  });
  call.mockImplementation((method: string) =>
    method === "project.pending_import" ? pending : Promise.reject(Error(method)),
  );
  render(
    <MantineProvider env="test">
      <AddData root="/station" opened onClose={() => {}} onAdded={async () => {}} />
    </MantineProvider>,
  );
  expect(screen.queryByRole("button", { name: "Add files…" })).toBeNull();
  expect(screen.getByRole("status").textContent).toContain("Restoring import review");
  resolve({ plan });
  await screen.findByText("Data storage");
  expect(screen.queryByRole("button", { name: "Add files…" })).toBeNull();
  expect(screen.getByRole("button", { name: "Choose other files" })).toBeTruthy();
});
