// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import type { FormContext } from "./SchemaForm";
import { StationEditor } from "./StationEditor";
import type { RecordValue } from "./stationState";

const context: FormContext = {
  columns: {},
  values: {},
  schema: {
    $defs: {
      EquipmentKind: { enum: ["gas_analyzer"] },
      InstrumentModel: {
        properties: { kind: { anyOf: [{ $ref: "#/$defs/EquipmentKind" }, { type: "null" }] } },
      },
    },
    "x-catalogs": { instrument_models: { li7200: { kind: "gas_analyzer", path_type: "closed" } } },
  },
};
function Harness() {
  const [values, setValues] = useState<RecordValue>({
    equipment: [],
    log: [],
    instrument_models: [],
  });
  return (
    <MantineProvider env="test">
      <StationEditor
        area="sensors"
        context={{ ...context, values }}
        disabled={false}
        onChange={setValues}
      />
      <output>{JSON.stringify(values)}</output>
    </MantineProvider>
  );
}
it("offers custom models inheriting closed-path type and discards a cancelled sensor draft", async () => {
  render(<Harness />);
  fireEvent.click(screen.getAllByRole("button", { name: "Add sensor" })[0] as HTMLElement);
  fireEvent.click(screen.getByRole("button", { name: "Define custom model" }));
  const dialogs = screen.getAllByRole("dialog");
  const dialog = within(dialogs[dialogs.length - 1] as HTMLElement);
  fireEvent.change(dialog.getByLabelText("Model ID", { exact: false }), {
    target: { value: "qa_custom_closed" },
  });
  fireEvent.click(dialog.getByLabelText("Based on supported model", { selector: "input" }));
  fireEvent.click(await screen.findByRole("option", { name: "li7200" }));
  fireEvent.click(dialog.getByRole("button", { name: "Add model definition" }));
  expect(
    screen.getByLabelText("Instrument model", { exact: false, selector: "input" }),
  ).toHaveProperty("value", "qa_custom_closed");
  expect(screen.getByRole("status").textContent).toBe(
    '{"equipment":[],"log":[],"instrument_models":[]}',
  );
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByRole("status").textContent).toBe(
    '{"equipment":[],"log":[],"instrument_models":[]}',
  );
});

it("fixes path type to a known base and does not carry a contradictory override into the new model", async () => {
  const { CustomModelDialog } = await import("./CustomModelDialog");
  let saved: RecordValue | undefined;
  render(
    <MantineProvider env="test">
      <CustomModelDialog
        context={context}
        seed={{ base: "li7200", path_type: "open" }}
        onClose={() => {}}
        onApply={(value) => {
          saved = value;
        }}
      />
    </MantineProvider>,
  );
  const path = screen.getByLabelText("Path type", { selector: "input" }) as HTMLInputElement;
  expect(path.value).toBe("Closed path");
  expect(path.readOnly).toBe(true);
  expect(screen.queryByRole("combobox", { name: "Path type" })).toBeNull();
  fireEvent.change(screen.getByLabelText("Model ID", { exact: false }), {
    target: { value: "custom_closed" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add model definition" }));
  expect(saved).toEqual({ base: "li7200", id: "custom_closed", kind: "gas_analyzer" });
});
