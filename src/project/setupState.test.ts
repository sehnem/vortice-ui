// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from "vitest";
import type { FormContext } from "../configuration/SchemaForm";
import { sensorTasks } from "./setupState";

const context = (log: unknown[]): FormContext => ({
  schema: {
    "x-catalogs": {
      instrument_models: {
        csat3: { kind: "sonic" },
        li7500: { kind: "gas_analyzer", path_type: "open" },
        li7200: { kind: "gas_analyzer", path_type: "closed" },
      },
    },
  },
  values: {
    site: { timezone: "UTC-03:00" },
    streams: [{ id: "hf" }],
    equipment: [
      { id: "IRGA", kind: "gas_analyzer", model: "li7500" },
      { id: "IRGA2", kind: "gas_analyzer", model: "li7200" },
    ],
    log,
  } as FormContext["values"],
  columns: { hf: ["CO2"] },
  timezone: "UTC-03:00",
});
const at = (tasks: ReturnType<typeof sensorTasks>, sensor: string) =>
  tasks.find((t) => t.sensor.id === sensor)?.at;

it("maps a sensor installed after the data starts from its own installation", () => {
  const tasks = sensorTasks(
    context([
      {
        at: "2025-01-15T11:30:00",
        positions: { IRGA: { unit: "IRGA" } },
        variables: { CO2: { stream: "hf", column: "CO2", position: "IRGA", role: "gas" } },
      },
      { at: "2025-01-15T12:30:00", positions: { IRGA2: { unit: "IRGA2" } } },
    ]),
  );
  expect(at(tasks, "IRGA")).toBe("2025-01-15T11:30:00");
  expect(at(tasks, "IRGA2")).toBe("2025-01-15T12:30:00");
});

it("keeps the start of the data for a sensor that was there from the beginning", () => {
  const tasks = sensorTasks(
    context([
      {
        at: "2025-01-15T11:30:00",
        positions: { IRGA: { unit: "IRGA" }, IRGA2: { unit: "IRGA2" } },
        variables: { CO2: { stream: "hf", column: "CO2", position: "IRGA", role: "gas" } },
      },
    ]),
  );
  expect(at(tasks, "IRGA2")).toBe("2025-01-15T11:30:00");
});
