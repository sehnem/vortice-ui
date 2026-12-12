// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import type { FormContext } from "./SchemaForm";
import { StationHistory } from "./StationHistory";
import type { RecordValue } from "./stationState";

const initial: RecordValue = {
  site: { timezone: "UTC-03:00" },
  log: [
    {
      at: "2025-01-01T00:00:00",
      event: "installation",
      note: "Sonic installed",
      source: "Recorded field book",
      positions: { mast: { unit: "sonic", height_m: 3 } },
      attachments: ["original.pdf"],
    },
    {
      from: "2025-02-01T00:00:00",
      to: "2025-02-02T00:00:00",
      event: "maintenance",
      note: "Rain exclusion",
      flag: { severity: "invalid", targets: ["u"] },
    },
  ],
};
const context: FormContext = {
  values: initial,
  columns: {},
  schema: {
    $defs: {
      Entry: {
        properties: {
          event: { type: "string", enum: ["installation", "maintenance"] },
          note: { type: "string" },
          source: { type: "string" },
          positions: { type: "object", additionalProperties: {} },
          attachments: { type: "array", items: { type: "string" } },
        },
      },
    },
  },
};
function Harness() {
  const [values, setValues] = useState(initial);
  return (
    <MantineProvider env="test">
      <StationHistory context={{ ...context, values }} disabled={false} onChange={setValues} />
      <output data-testid="draft">{JSON.stringify(values)}</output>
    </MantineProvider>
  );
}
it("shows recorded changes and intervals, searches their contents, and edits the original index transactionally", () => {
  render(<Harness />);
  expect(screen.getByText(/Height \(m\): 3/)).toBeTruthy();
  expect(screen.getByText("2025-02-01 00:00:00 → 2025-02-02 00:00:00")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Search station history"), { target: { value: "sonic" } });
  expect(screen.queryByText("Rain exclusion")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Edit history record 1" }));
  let dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("Note"), { target: { value: "Pending note" } });
  expect(JSON.parse(screen.getByTestId("draft").textContent ?? "{}")).toEqual(initial);
  fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
  fireEvent.click(screen.getByRole("button", { name: "Edit history record 1" }));
  dialog = within(screen.getByRole("dialog"));
  expect((dialog.getByLabelText("Note") as HTMLInputElement).value).toBe("Sonic installed");
  fireEvent.change(dialog.getByLabelText("Note"), { target: { value: "Sonic inspected" } });
  fireEvent.click(dialog.getByRole("button", { name: "Apply record" }));
  const saved = JSON.parse(screen.getByTestId("draft").textContent ?? "{}");
  expect(saved.log[0]).toEqual({ ...(initial.log as object[])[0], note: "Sonic inspected" });
  expect(saved.log[1]).toEqual((initial.log as object[])[1]);
});
it("does not invent the date of a new field record", () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: "Record event" }));
  const dialog = within(screen.getByRole("dialog"));
  expect(
    (
      dialog.getByLabelText("Effective date and time", {
        exact: false,
        selector: "input",
      }) as HTMLInputElement
    ).value,
  ).toBe("");
  fireEvent.click(dialog.getByRole("button", { name: "Apply record" }));
  expect(dialog.getByRole("alert").textContent).toContain("recorded date");
  expect(JSON.parse(screen.getByTestId("draft").textContent ?? "{}")).toEqual(initial);
});
