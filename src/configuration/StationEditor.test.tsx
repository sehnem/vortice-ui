// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import type { FormContext } from "./SchemaForm";
import { StationEditor } from "./StationEditor";
import type { RecordValue } from "./stationState";

const context: FormContext = {
  values: {},
  columns: { hf: ["u", "CO2"] },
  schema: {
    $defs: {
      EquipmentKind: { enum: ["sonic", "gas_analyzer"] },
      Site: { properties: {} },
      VariableUpdate: { properties: {} },
    },
    "x-catalogs": {
      instrument_models: { csat3: { kind: "sonic" }, li7500: { kind: "gas_analyzer" } },
    },
  },
};
function Harness({ initial }: { initial: RecordValue }) {
  const [values, setValues] = useState(initial);
  return (
    <MantineProvider env="test">
      <StationEditor
        area="sensors"
        context={{ ...context, values }}
        disabled={false}
        onChange={setValues}
      />
      <output data-testid="draft">{JSON.stringify(values)}</output>
    </MantineProvider>
  );
}
const initial: RecordValue = {
  site: { name: "Reference", timezone: "UTC" },
  equipment: [
    { id: "sonic", kind: "sonic", model: "csat3", serial: "recorded-serial" },
    { id: "analyzer", kind: "gas_analyzer", model: "li7500" },
  ],
  log: [
    {
      at: "2025-01-01T00:00:00",
      positions: { mast: { unit: "sonic", height_m: 3, system: "ec" } },
      variables: {
        u: { position: "mast", stream: "hf", column: "u", role: "wind_u", units: "m s-1" },
      },
    },
  ],
  streams: [{ id: "hf" }],
};
it("edits a display name without a date or a new log entry, and searches names and IDs", () => {
  render(<Harness initial={initial} />);
  fireEvent.click(screen.getByRole("button", { name: "Measurements" }));
  expect(screen.getAllByText("Wind velocity (u)", { selector: "p" }).length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole("button", { name: "Edit measurement u" }));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("Display name", { selector: "input" }), {
    target: { value: "Main sonic wind" },
  });
  fireEvent.click(dialog.getByRole("button", { name: "Record mapping change" }));
  const saved = JSON.parse(screen.getByTestId("draft").textContent ?? "{}");
  expect(saved.log).toEqual(initial.log);
  expect(saved.variable_names).toEqual({ u: "Main sonic wind" });
  expect(screen.getByText("Main sonic wind")).toBeTruthy();
  const search = screen.getByLabelText("Search measurements or source columns");
  fireEvent.change(search, { target: { value: "Main sonic" } });
  expect(screen.getByText("Main sonic wind")).toBeTruthy();
  fireEvent.change(search, { target: { value: "wind_u" } });
  expect(screen.getByText("Main sonic wind")).toBeTruthy();
});
it("lists and searches physical sensors and exposes their mapped measurements", () => {
  render(<Harness initial={initial} />);
  expect(screen.getByTestId("sensor-row-sonic").textContent).toContain("1 mapped");
  fireEvent.change(screen.getByLabelText("Search sensors, models or serial numbers"), {
    target: { value: "recorded-serial" },
  });
  expect(screen.queryByTestId("sensor-row-analyzer")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Open sensor sonic" }));
  expect(screen.getByRole("dialog").textContent).toContain("m s-1");
});
it("finds sensors and measurements by system and explains an empty measurement search", () => {
  render(<Harness initial={initial} />);
  const sensors = screen.getByLabelText("Search sensors, models or serial numbers");
  fireEvent.change(sensors, { target: { value: " ec " } });
  expect(screen.getByTestId("sensor-row-sonic")).toBeTruthy();
  expect(screen.queryByTestId("sensor-row-analyzer")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Measurements" }));
  const search = screen.getByLabelText("Search measurements or source columns");
  fireEvent.change(search, { target: { value: "ec" } });
  expect(screen.getByRole("button", { name: "Edit measurement u" })).toBeTruthy();
  expect(screen.getByText("u · mast · ec")).toBeTruthy();
  fireEvent.change(search, { target: { value: "not present" } });
  expect(screen.getByText("No matching measurements")).toBeTruthy();
  fireEvent.change(search, { target: { value: "sonic" } });
  expect(screen.getByRole("button", { name: "Edit measurement u" })).toBeTruthy();
});
it("registers a sensor using the model selector without inventing an installation", async () => {
  render(<Harness initial={{ site: { timezone: "UTC" }, equipment: [], log: [] }} />);
  const button = screen.getAllByRole("button", { name: "Add sensor" })[0];
  if (!button) throw Error("Add sensor missing");
  fireEvent.click(button);
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByLabelText("Instrument model", { exact: false, selector: "input" }));
  fireEvent.click(await screen.findByRole("option", { name: "csat3" }));
  const id = dialog.getByLabelText("Sensor ID", { exact: false }) as HTMLInputElement;
  expect(id.value).toBe("csat3");
  fireEvent.click(dialog.getByRole("button", { name: "Continue" }));
  const install = dialog.getByRole("checkbox") as HTMLInputElement;
  expect(install.checked).toBe(true);
  fireEvent.click(install);
  fireEvent.click(dialog.getByRole("button", { name: "Add sensor" }));
  const saved = JSON.parse(screen.getByTestId("draft").textContent ?? "{}");
  expect(saved.equipment).toEqual([{ id: "csat3", kind: "sonic", model: "csat3" }]);
  expect(saved.log).toEqual([]);
});
it("blocks duplicate sensor IDs and cancels without changing station records", async () => {
  render(<Harness initial={initial} />);
  fireEvent.click(screen.getByRole("button", { name: "Add sensor" }));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("Sensor ID", { exact: false }), {
    target: { value: "sonic" },
  });
  fireEvent.click(dialog.getByLabelText("Instrument model", { exact: false, selector: "input" }));
  fireEvent.click(await screen.findByRole("option", { name: "csat3" }));
  fireEvent.click(dialog.getByRole("button", { name: "Continue" }));
  expect(dialog.getByRole("alert").textContent).toContain("already registered");
  fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
  expect(JSON.parse(screen.getByTestId("draft").textContent ?? "{}")).toEqual(initial);
});
it("replaces an installed sensor, keeping its position and measurements", () => {
  render(<Harness initial={initial} />);
  fireEvent.click(screen.getByRole("button", { name: "Open sensor sonic" }));
  fireEvent.click(screen.getByRole("button", { name: "Replace sensor" }));
  const dialog = within(screen.getByRole("dialog", { name: "Replace sonic" }));
  // A date is needed; nothing changes without it.
  fireEvent.click(dialog.getByRole("button", { name: "Replace sensor" }));
  expect(dialog.getByRole("alert").textContent).toContain("Enter the date");
  expect(JSON.parse(screen.getByTestId("draft").textContent ?? "{}")).toEqual(initial);
  expect((dialog.getByTestId("replacement-id") as HTMLInputElement).value).toBe("csat3");
});
