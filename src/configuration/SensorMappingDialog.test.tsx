// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { collectHeaders } from "./columnMapping";
import type { FormContext } from "./SchemaForm";
import { SensorMappingDialog } from "./SensorMappingDialog";
import { effectiveState } from "./stationState";

const context: FormContext = {
  values: { site: { timezone: "UTC" }, streams: [{ id: "hf" }], equipment: [], log: [] },
  columns: { hf: ["u", "v", "w", "ts", "CO2", "H2O"] },
  timezone: "UTC",
  schema: {
    "x-catalogs": {
      instrument_models: {
        csat3: { kind: "sonic" },
        li7200: { kind: "gas_analyzer", path_type: "closed" },
      },
      roles: ["wind_u", "wind_v", "wind_w", "sonic_temperature", "gas"],
      role_dimensions: {
        wind_u: "velocity",
        wind_v: "velocity",
        wind_w: "velocity",
        sonic_temperature: "temperature",
        gas: "gas",
      },
      units: { velocity: ["m s-1", "m/s", "cm/s"], temperature: ["degC", "K"] },
      gas_units: {
        molar_density: ["mmol m-3"],
        mole_fraction: ["ppm", "mmol mol-1"],
        mixing_ratio: ["ppm", "mmol mol-1"],
      },
    },
  },
};
const evidence = collectHeaders([
  {
    path: "recorded.dat",
    columns: [
      { name: "u", unit: "cm/s" },
      { name: "ts", unit: "K" },
      { name: "CO2", unit: "ppm" },
      { name: "H2O", unit: "mmol mol-1" },
    ],
  },
]);
function setup() {
  const onApply = vi.fn(),
    onClose = vi.fn();
  render(
    <MantineProvider env="test">
      <SensorMappingDialog
        context={context}
        at="2025-01-01T00:00:00"
        stream="hf"
        columns={context.columns.hf ?? []}
        evidence={evidence}
        safeUnits
        disabled={false}
        onClose={onClose}
        onApply={onApply}
      />
    </MantineProvider>,
  );
  return { onApply, onClose };
}
async function model(name: string) {
  fireEvent.click(screen.getByLabelText("Instrument model", { selector: "input", exact: false }));
  fireEvent.click(await screen.findByRole("option", { name }));
}
it("sets up a sensor and all wind columns in one review while retaining declared units", async () => {
  const { onApply } = setup();
  await model("csat3");
  fireEvent.click(screen.getByRole("button", { name: "Continue to columns" }));
  expect((screen.getByLabelText("Units for Wind velocity (u)") as HTMLInputElement).value).toBe(
    "cm/s",
  );
  expect((screen.getByLabelText("Units for Sonic temperature") as HTMLInputElement).value).toBe(
    "K",
  );
  expect(onApply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Apply sensor mapping" }));
  expect(onApply).toHaveBeenCalledOnce();
  const values = onApply.mock.calls[0]?.[0];
  expect(values.equipment).toEqual([{ id: "csat3", model: "csat3", kind: "sonic" }]);
  expect(values.log).toHaveLength(1);
  expect(Object.keys(effectiveState(values).variables)).toHaveLength(4);
  expect(effectiveState(values).positions.csat3).toEqual({ unit: "csat3", system: "ec" });
});
it("cancels a sensor draft without registering equipment or mappings", async () => {
  const { onApply, onClose } = setup();
  await model("csat3");
  fireEvent.click(screen.getByRole("button", { name: "Continue to columns" }));
  fireEvent.change(screen.getByLabelText("Units for Wind velocity (u)"), {
    target: { value: "m/s" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onClose).toHaveBeenCalledOnce();
  expect(onApply).not.toHaveBeenCalled();
  expect(context.values.log).toEqual([]);
  expect(context.values.equipment).toEqual([]);
});
it("requires the closed-path output choice and records dry mixing ratios explicitly", async () => {
  const { onApply } = setup();
  await model("li7200");
  expect(screen.queryByRole("button", { name: "Apply sensor mapping" })).toBeNull();
  fireEvent.click(screen.getByLabelText("Sensor output", { selector: "input", exact: false }));
  fireEvent.click(await screen.findByRole("option", { name: /Dry mixing ratios/ }));
  fireEvent.click(screen.getByRole("button", { name: "Continue to columns" }));
  expect((screen.getByLabelText("Units for CO₂") as HTMLInputElement).value).toBe("ppm");
  fireEvent.click(screen.getByRole("button", { name: "Apply sensor mapping" }));
  const mapped = Object.values(effectiveState(onApply.mock.calls[0]?.[0]).variables);
  expect(mapped.map((value) => value.quantity)).toEqual(["mixing_ratio", "mixing_ratio"]);
  expect(mapped.map((value) => value.column)).toEqual(["CO2", "H2O"]);
});
it("retains edited units when reviewing the sensor step again", async () => {
  setup();
  await model("csat3");
  fireEvent.click(screen.getByRole("button", { name: "Continue to columns" }));
  fireEvent.change(screen.getByLabelText("Units for Wind velocity (u)"), {
    target: { value: "m/s" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Edit sensor" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue to columns" }));
  expect((screen.getByLabelText("Units for Wind velocity (u)") as HTMLInputElement).value).toBe(
    "m/s",
  );
});
it("offers other compatible unit scales immediately without redundant aliases", async () => {
  setup();
  await model("csat3");
  fireEvent.click(screen.getByRole("button", { name: "Continue to columns" }));
  fireEvent.click(screen.getByLabelText("Units for Wind velocity (u)"));
  expect(await screen.findByRole("option", { name: "m s-1" })).toBeTruthy();
  expect(screen.queryByRole("option", { name: "m/s" })).toBeNull();
});
