// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import { RecordFields } from "./RecordFields";
import type { FormContext, Value } from "./SchemaForm";

const initial = {
  first: { height_m: 3, separation_m: { east: 0.3, north: -0.2, vertical: 0 } },
  second: { height_m: 4 },
};
const context: FormContext = {
  values: {},
  columns: {},
  schema: {
    $defs: {
      Position: {
        type: "object",
        properties: {
          height_m: {
            type: "number",
          },
          unit: {
            type: "string",
          },
          separation_m: {
            type: "object",
            properties: {
              east: {
                type: "number",
              },
              north: {
                type: "number",
              },
              vertical: {
                type: "number",
              },
            },
          },
        },
      },
    },
  },
};
function Harness() {
  const [value, setValue] = useState<Value>(initial);
  return (
    <MantineProvider env="test">
      <RecordFields
        group="positions"
        raw={{ type: "object", additionalProperties: { $ref: "#/$defs/Position" } }}
        value={value}
        path="log.0.positions"
        context={context}
        onChange={setValue}
      />
      <output data-testid="draft">{JSON.stringify(value)}</output>
    </MantineProvider>
  );
}
it("browses nested targets without seeding fields and edits one target without altering the other", async () => {
  render(<Harness />);
  expect(screen.getByLabelText("East")).toBeTruthy();
  expect(screen.queryByLabelText("Unit")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /second 1 fields recorded/ }));
  expect(JSON.parse(screen.getByTestId("draft").textContent ?? "{}")).toEqual(initial);
  expect((screen.getByLabelText("Height (m)") as HTMLInputElement).value).toBe("4");
  fireEvent.click(screen.getByLabelText("Add a recorded field", { selector: "input" }));
  fireEvent.click(await screen.findByRole("option", { name: "Unit" }));
  expect(JSON.parse(screen.getByTestId("draft").textContent ?? "{}")).toEqual(initial);
  fireEvent.change(screen.getByLabelText("Height (m)"), { target: { value: "" } });
  expect(screen.getByLabelText("Height (m)")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Height (m)"), { target: { value: "5" } });
  expect(JSON.parse(screen.getByTestId("draft").textContent ?? "{}")).toEqual({
    ...initial,
    second: { height_m: 5 },
  });
});
