// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { ConfigDocument, ProjectInfo, SetupDocument } from "../engine";
import { SetupFlow } from "./SetupFlow";

const call = vi.fn();
vi.mock("../engine", async (original) => ({
  ...(await original<typeof import("../engine")>()),
  call: (...args: unknown[]) => call(...args),
}));
vi.mock("./AddData", () => ({ AddData: () => null }));
const doc: ConfigDocument = {
  kind: "station",
  variant: "default",
  file: "station.toml",
  version: "station-1",
  station_version: "station-1",
  draft: false,
  timezone: "UTC",
  date_hints: [{ kind: "data_start", source: "hf", value: "2025-01-15T12:00:00", timezone: "UTC" }],
  references: { systems: [] },
  columns: { hf: ["TIMESTAMP", "u", "v", "w", "TS", "CO2", "H2O", "diag", "RSSI"] },
  values: {
    site: { timezone: "UTC" },
    equipment: [],
    log: [],
    streams: [{ id: "hf", timestamp: { timezone: "UTC" } }],
  },
  schema_: {
    "x-catalogs": {
      instrument_models: {
        csat3: { kind: "sonic", path_length_vertical_m: 0.115, time_constant_hz: 60 },
        li7500: {
          kind: "gas_analyzer",
          path_type: "open",
          path_length_vertical_m: 0.127,
          path_length_horizontal_m: 0.0095,
          time_constant_s: 0.1,
        },
        irgason: {
          kind: "sonic",
          path_length_vertical_m: 0.115,
          time_constant_hz: 60,
          gas_head: "irgason_ga",
        },
        irgason_ga: { kind: "gas_analyzer", path_type: "open" },
      },
      roles: ["wind_u", "wind_v", "wind_w", "sonic_temperature", "gas"],
      role_dimensions: {
        wind_u: "velocity",
        wind_v: "velocity",
        wind_w: "velocity",
        sonic_temperature: "temperature",
        gas: "gas",
      },
      units: { velocity: ["m s-1", "m/s", "cm s-1"], temperature: ["degC", "K"] },
      gas_units: {
        molar_density: ["mmol m-3", "g m-3"],
        mole_fraction: ["ppm"],
        mixing_ratio: ["ppm"],
      },
    },
  },
};
const info: ProjectInfo = {
  root: "/protocol/control",
  station: "station.toml",
  name: "Control",
  site: "Control",
  variants: ["default"],
  problems: [],
  streams: [],
};
const initial: SetupDocument = {
  path: info.root,
  configuration: doc,
  required: true,
  revision: 0,
  draft: null,
  stale: false,
  issues: [],
};
function mount(status = initial) {
  const complete = vi.fn().mockResolvedValue(undefined);
  const view = render(
    <MantineProvider env="test">
      <SetupFlow initial={status} info={info} onComplete={complete} />
    </MantineProvider>,
  );
  return { ...view, complete };
}
async function choose(label: string, option: string) {
  fireEvent.click(screen.getByLabelText(label, { selector: "input", exact: false }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
}
async function idle() {
  await waitFor(() => expect(screen.queryByText("Saving progress…")).toBeNull());
}
beforeEach(() => {
  call.mockReset();
  call.mockImplementation(async (method: string, params: Record<string, unknown>) => {
    if (method === "columns.review")
      return {
        review_id: "review-1",
        total: 1,
        next_offset: 1,
        missing: [],
        headers: [
          {
            path: "source.dat",
            columns: (doc.columns.hf || []).map((name) => ({
              name,
              unit: name === "TS" ? "K" : null,
            })),
          },
        ],
      };
    if (method === "setup.checkpoint")
      return { path: info.root, revision: Number(params.revision) + 1 };
    if (method === "setup.review") return { ok: true, issues: [] };
    if (method === "setup.finish") return { ...doc, values: params.values };
    throw Error(`Unexpected method ${method}`);
  });
});
it("does not let a sensor whose model lacks its specifications be saved", async () => {
  mount();
  await choose("Sensor model", "irgason");
  fireEvent.change(screen.getByLabelText(/Measured height/), { target: { value: "3" } });
  expect(screen.getByRole("alert").textContent).toContain("gas analyzer head irgason_ga lacks");
  expect(screen.getByRole("button", { name: "Save sensor" })).toHaveProperty("disabled", true);
  await choose("Sensor model", "csat3");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("button", { name: "Save sensor" })).toHaveProperty("disabled", false);
});
it("requires saved sensors before mapping, confirms each device, and checkpoints the complete flow", async () => {
  const { complete } = mount();
  const nav = within(screen.getByRole("navigation", { name: "Required setup steps" }));
  expect(nav.getByRole("button", { name: /Map sensors/ })).toHaveProperty("disabled", true);
  expect(screen.getByRole("button", { name: "Save sensor" })).toHaveProperty("disabled", true);
  expect(screen.getByRole("button", { name: "Continue to data" })).toHaveProperty("disabled", true);
  for (const model of ["csat3", "li7500"]) {
    await choose("Sensor model", model);
    expect(screen.getByRole("button", { name: "Save sensor" })).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByLabelText(/Measured height/), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Save sensor" }));
    await idle();
    if (model.startsWith("csat3"))
      fireEvent.click(screen.getByRole("button", { name: "Add another sensor" }));
  }
  fireEvent.click(screen.getByRole("button", { name: "Continue to data" }));
  await idle();
  fireEvent.click(screen.getByRole("button", { name: "Continue to mapping" }));
  await idle();
  await waitFor(() =>
    expect(screen.getByLabelText("Units for Sonic temperature")).toHaveProperty("value", "K"),
  );
  // The sonic's status word is found by its name and has no units to choose.
  expect(screen.getByLabelText("Column for Instrument diagnostic")).toHaveProperty("value", "diag");
  expect(screen.queryByLabelText("Units for Instrument diagnostic")).toBeNull();
  expect(screen.queryByRole("button", { name: "Apply sensor mapping" })).toBeNull();
  expect(screen.queryByText("Effective date and time")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Confirm and next sensor" }));
  await idle();
  expect(screen.getByLabelText("Units for CO₂")).toHaveProperty("value", "mmol m-3");
  fireEvent.click(screen.getByRole("button", { name: "Confirm and review" }));
  await idle();
  // Columns nothing reads are listed, and don't block finishing; a missing location does.
  expect(screen.getByText("1 source columns not used")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Finish setup" })).toHaveProperty("disabled", true);
  for (const [field, value] of [
    [/latitude/i, "-30"],
    [/longitude/i, "-53"],
    [/altitude/i, "83"],
  ] as const) {
    fireEvent.change(screen.getByRole("textbox", { name: field }), { target: { value } });
    await idle();
  }
  fireEvent.click(screen.getByRole("button", { name: "Finish setup" }));
  await waitFor(() => expect(complete).toHaveBeenCalledOnce());
  const saved = call.mock.calls.find(([method]) => method === "setup.finish")?.[1];
  expect(saved.values.equipment).toHaveLength(2);
  const entries = saved.values.log;
  expect(
    entries.flatMap((entry: Record<string, unknown>) => Object.keys(entry.variables || {})),
  ).toHaveLength(7);
  expect(JSON.stringify(entries)).toContain('"role":"diagnostic"');
  expect(JSON.stringify(entries)).toContain('"system":"ec"');
}, 15000);
it("resumes a completed sensor stage after reopening, retaining the checkpoint revision", async () => {
  const saved = {
    version: 1,
    step: 1,
    values: { ...doc.values, equipment: [{ id: "tower-sonic", kind: "sonic", model: "csat3" }] },
    mounts: { "tower-sonic": { height_m: 3, system: "ec" } },
    labels: {},
    confirmed: [],
    excluded: [],
    active: "",
    rows: {},
    outputs: {},
  };
  mount({ ...initial, revision: 7, draft: saved });
  expect(screen.getByRole("heading", { name: "Add your data" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Continue to mapping" }));
  await idle();
  const checkpoint = call.mock.calls.find(([method]) => method === "setup.checkpoint")?.[1];
  expect(checkpoint.revision).toBe(7);
  expect(screen.getByLabelText("Column for Wind velocity (u)")).toHaveProperty("value", "u");
});
it("shows an external-edit conflict instead of silently overwriting a previous draft", () => {
  mount({
    ...initial,
    stale: true,
    draft: {
      version: 1,
      step: 0,
      values: doc.values,
      mounts: {},
      labels: {},
      confirmed: [],
      excluded: [],
      active: "",
      rows: {},
      outputs: {},
    },
  });
  expect(screen.getByText("The station changed outside this setup")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Continue to data" })).toHaveProperty("disabled", true);
  expect(call.mock.calls.some(([method]) => method === "setup.checkpoint")).toBe(false);
});
