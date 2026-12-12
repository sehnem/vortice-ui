// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import { ProcessingEditor } from "./ProcessingEditor";
import type { FormContext, Value } from "./SchemaForm";

const initial: Record<string, Value> = {
  qc: {
    scheme: "mauder_foken_04",
    tests: { spikes: { enabled: true, max_consecutive: 3, extra: { retained: 42 } } },
    detection_limit: { enabled: true, noise_lags_s: [150, 180], z: 1.96 },
  },
  filters: { records: [], wind_direction: { exclude: [] } },
  processing: { averaging: "30 min", random_uncertainty: { method: "none", max_lag_s: 10 } },
  output: { path: "untouched" },
};
const schema: FormContext["schema"] = {
  properties: {
    qc: {
      type: "object",
      properties: {
        scheme: { type: "string", enum: ["mauder_foken_04", "none"] },
        tests: {
          type: "object",
          properties: {
            spikes: {
              type: "object",
              properties: {
                enabled: { type: "boolean" },
                max_consecutive: { type: "integer" },
              },
            },
          },
        },
        detection_limit: {
          type: "object",
          properties: {
            enabled: { type: "boolean" },
            noise_lags_s: {
              type: "array",
              prefixItems: [{ type: "number" }, { type: "number" }],
            },
            z: { type: "number" },
          },
        },
      },
    },
    processing: {
      type: "object",
      properties: {
        random_uncertainty: {
          type: "object",
          properties: {
            method: { type: "string", enum: ["none", "finkelstein_sims_01"] },
            max_lag_s: { type: "number" },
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
      <ProcessingEditor context={{ schema, values, columns: {} }} onChange={setValues} />
      <output data-testid="draft">{JSON.stringify(values)}</output>
    </MantineProvider>
  );
}
const draft = () => JSON.parse(screen.getByTestId("draft").textContent ?? "{}");

it("retains thresholds and unrelated settings when disabling, browsing and enabling a QC test", () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: "Quality control" }));
  fireEvent.click(screen.getByRole("button", { name: "Show Spikes settings" }));
  const threshold = screen.getByTestId("qc.tests.spikes.max_consecutive");
  fireEvent.change(threshold, { target: { value: "5" } });
  fireEvent.click(screen.getByRole("switch", { name: "Enable Spikes" }));
  expect(threshold.matches(":disabled")).toBe(true);
  expect(draft().qc.tests.spikes).toEqual({
    enabled: false,
    max_consecutive: 5,
    extra: { retained: 42 },
  });
  fireEvent.click(screen.getByRole("tab", { name: "Record filters" }));
  fireEvent.click(screen.getByRole("tab", { name: /Quality tests/ }));
  fireEvent.click(screen.getByRole("switch", { name: "Enable Spikes" }));
  expect(screen.getByTestId("qc.tests.spikes.max_consecutive").matches(":disabled")).toBe(false);
  expect(draft()).toEqual({
    ...initial,
    qc: {
      ...(initial.qc as object),
      tests: { spikes: { enabled: true, max_consecutive: 5, extra: { retained: 42 } } },
    },
  });
});

it("edits fixed uncertainty bounds and stores original method codes across sections", async () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: "Quality control" }));
  fireEvent.click(screen.getByRole("tab", { name: "Uncertainty" }));
  fireEvent.click(screen.getByRole("button", { name: "Show Flux detection limit settings" }));
  fireEvent.change(screen.getByTestId("qc.detection_limit.noise_lags_s.0"), {
    target: { value: "140" },
  });
  expect(draft().qc.detection_limit).toEqual({ enabled: true, noise_lags_s: [140, 180], z: 1.96 });
  expect(screen.queryByRole("button", { name: "Add item" })).toBeNull();
  fireEvent.click(screen.getByLabelText("Method", { selector: "input" }));
  fireEvent.click(await screen.findByRole("option", { name: "Finkelstein & Sims (2001)" }));
  fireEvent.click(screen.getByRole("button", { name: "Output" }));
  fireEvent.click(screen.getByRole("button", { name: "Quality control" }));
  fireEvent.click(screen.getByRole("tab", { name: "Uncertainty" }));
  expect(draft().processing.random_uncertainty).toEqual({
    method: "finkelstein_sims_01",
    max_lag_s: 10,
  });
  expect(draft().qc.tests).toEqual((initial.qc as Record<string, Value>).tests);
  expect(draft().output).toEqual(initial.output);
});
