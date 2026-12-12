// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import { BiometEditor } from "./BiometEditor";
import type { FormContext, Value } from "./SchemaForm";

function Harness({ legacy = false }: { legacy?: boolean }) {
  const [value, setValue] = useState<Value>({
    min_coverage_pct: null,
    sources: { [legacy ? "air_temperature" : "ta"]: ["upper", "lower"], rh: ["humidity"] },
  });
  const context: FormContext = {
    values: { biomet: value },
    columns: {},
    references: {
      "biomet.sources.ta": ["upper", "lower"],
      "biomet.role.ta": ["air_temperature"],
      "biomet.alias.ta": ["air_temperature"],
      "biomet.sources.rh": ["humidity"],
      "biomet.role.rh": ["relative_humidity"],
    },
    schema: {
      $defs: {
        Biomet: {
          properties: {
            min_coverage_pct: {
              anyOf: [{ type: "number", minimum: 0, maximum: 100 }, { type: "null" }],
            },
          },
        },
      },
    },
  };
  return (
    <MantineProvider env="test">
      <BiometEditor context={context} onChange={setValue} />
      <output data-testid="value">{JSON.stringify(value)}</output>
    </MantineProvider>
  );
}

it("selects a preferred mapped measurement and retains the other source settings", async () => {
  render(<Harness />);
  const source = screen.getByLabelText("Air temperature: preferred measurement", {
    selector: "input",
  });
  fireEvent.click(source);
  fireEvent.click(await screen.findByRole("option", { name: "lower" }));
  expect(JSON.parse(screen.getByTestId("value").textContent ?? "")).toEqual({
    min_coverage_pct: null,
    sources: { ta: ["lower", "upper"], rh: ["humidity"] },
  });
  expect(screen.getAllByText(/not substituted automatically/)).toHaveLength(2);
});

it("edits existing role aliases without duplicate source controls or rewriting other choices", async () => {
  render(<Harness legacy />);
  const fields = screen.getAllByLabelText("Air temperature: preferred measurement", {
    selector: "input",
  });
  expect(fields).toHaveLength(1);
  expect(fields[0]).toHaveProperty("value", "upper");
  fireEvent.click(fields[0] as HTMLElement);
  fireEvent.click(await screen.findByRole("option", { name: "lower" }));
  expect(JSON.parse(screen.getByTestId("value").textContent ?? "")).toEqual({
    min_coverage_pct: null,
    sources: { air_temperature: ["lower", "upper"], rh: ["humidity"] },
  });
});

it("keeps coverage unset until explicitly entered and shows the sum constraint", () => {
  render(<Harness />);
  const coverage = screen.getByLabelText("Minimum valid records (%)", { selector: "input" });
  expect(coverage).toHaveProperty("value", "");
  expect(screen.getByText(/Sum always requires 100%/)).toBeTruthy();
  fireEvent.change(coverage, { target: { value: "75" } });
  expect(JSON.parse(screen.getByTestId("value").textContent ?? "").min_coverage_pct).toBe(75);
});
