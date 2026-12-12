// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import { ProcessingEditor } from "./ProcessingEditor";
import type { FormContext } from "./SchemaForm";
import type { RecordValue } from "./stationState";

const initial: RecordValue = {
  periods: { start: null, end: null },
  systems: { ec: { primary: { co2: "co2" } } },
  processing: {
    averaging: "30 min",
    max_missing_pct: 10,
    rotation: { method: "double", planar_fit: { subtract_b0: true } },
    numerics: "sequential",
  },
  output: { path: "out", formats: ["parquet"] },
};
const context: FormContext = {
  values: initial,
  columns: {},
  schema: {
    properties: {
      periods: { type: "object", properties: {} },
      systems: { type: "object", additionalProperties: {} },
      processing: { $ref: "#/$defs/ProcessingSection" },
      output: { type: "object", properties: { path: { type: "string" } } },
    },
    $defs: {
      ProcessingSection: {
        type: "object",
        properties: {
          averaging: { type: "string" },
          max_missing_pct: { type: "number" },
          rotation: {
            type: "object",
            properties: {
              method: { type: "string", enum: ["double", "triple"] },
              planar_fit: { type: "object", properties: { subtract_b0: { type: "boolean" } } },
            },
          },
        },
      },
    },
  },
};
function Harness() {
  const [values, setValues] = useState(initial);
  return (
    <MantineProvider env="test">
      <ProcessingEditor context={{ ...context, values }} onChange={setValues} />
      <output data-testid="draft">{JSON.stringify(values)}</output>
    </MantineProvider>
  );
}
it("edits a method through selectors without overwriting advanced or other configuration values", async () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: "Flux calculations" }));
  fireEvent.click(screen.getByLabelText("Method", { selector: "input" }));
  fireEvent.click(await screen.findByRole("option", { name: "Triple rotation" }));
  const saved = JSON.parse(screen.getByTestId("draft").textContent ?? "{}");
  expect(saved).toEqual({
    ...initial,
    processing: {
      ...(initial.processing as object),
      rotation: { method: "triple", planar_fit: { subtract_b0: true } },
    },
  });
  fireEvent.click(screen.getByRole("button", { name: "Advanced" }));
  const files = within(screen.getByTestId("setting-output"));
  expect((files.getByLabelText("Path") as HTMLInputElement).value).toBe("out");
  // Rarely changed settings are only there, and every setting explains itself on request.
  expect(screen.getByText("Folder and missing values")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Output" }));
  expect(screen.queryByText("Folder and missing values")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Periods and inputs" }));
  expect(
    (screen.getByLabelText("Averaging interval", { selector: "input" }) as HTMLInputElement).value,
  ).toBe("30 min");
});

function OutputHarness({ schema }: { schema: FormContext["schema"] }) {
  const [values, setValues] = useState<RecordValue>({
    ...initial,
    output: { path: "out", formats: ["parquet"], tables: [] },
  });
  return (
    <MantineProvider env="test">
      <ProcessingEditor context={{ ...context, schema, values }} onChange={setValues} />
      <output data-testid="saved-output">{JSON.stringify(values)}</output>
    </MantineProvider>
  );
}

it("selects output tables without changing formats or scientific settings", async () => {
  const schema = structuredClone(context.schema);
  const output = schema.properties?.output;
  if (!output) throw Error("Output schema missing");
  output.properties = {
    ...output.properties,
    tables: {
      type: "array",
      items: {
        type: "string",
        enum: ["statistics", "qc_tests", "flux_levels", "biomet", "user_variables"],
      },
    },
  };
  render(<OutputHarness schema={schema} />);
  fireEvent.click(screen.getByRole("button", { name: "Output" }));
  fireEvent.click(screen.getByLabelText("Additional tables", { selector: "input" }));
  fireEvent.click(await screen.findByRole("option", { name: "Meteorological data" }));
  const saved = JSON.parse(screen.getByTestId("saved-output").textContent ?? "{}");
  expect(saved.output).toEqual({ path: "out", formats: ["parquet"], tables: ["biomet"] });
  expect(saved.processing).toEqual(initial.processing);
});
