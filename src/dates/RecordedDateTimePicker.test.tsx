// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import type { DateHint } from "../engine";
import { RecordedDateTimePicker } from "./RecordedDateTimePicker";

const hints: DateHint[] = [
  { value: "2025-01-15T12:00:00", kind: "data_start", source: "hf", timezone: "UTC-03:00" },
  { value: "2025-01-15T14:29:59.900000", kind: "data_end", source: "hf", timezone: "UTC-03:00" },
  { value: "2025-01-16T00:00:00", kind: "data_start", source: "utc_logger", timezone: "UTC" },
];
function Harness({ initial = "" }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <MantineProvider env="test">
      <RecordedDateTimePicker
        label="Installation date"
        value={value}
        onChange={setValue}
        hints={hints}
        timezone="UTC-03:00"
      />
      <output>{value}</output>
    </MantineProvider>
  );
}
it("starts unset, opens in the data month, and selects an observed timestamp exactly", async () => {
  render(<Harness />);
  const input = screen.getByLabelText("Installation date", { selector: "input" });
  expect(input).toHaveProperty("value", "");
  fireEvent.click(input);
  const calendar = within(screen.getByRole("dialog"));
  expect(calendar.getByLabelText("Year", { selector: "input" })).toHaveProperty("value", "2025");
  fireEvent.click(calendar.getByLabelText("Dates from this project", { selector: "input" }));
  fireEvent.click(await calendar.findByRole("option", { name: /Last recorded sample/ }));
  expect(screen.getByRole("status").textContent).toBe("2025-01-15T14:29:59.900000");
});
it("does not offer a mismatched clock as an interchangeable site timestamp", async () => {
  render(<Harness />);
  fireEvent.click(screen.getByLabelText("Installation date", { selector: "input" }));
  fireEvent.click(screen.getByLabelText("Dates from this project", { selector: "input" }));
  expect(
    (await screen.findByRole("option", { name: /utc_logger/ })).hasAttribute(
      "data-combobox-disabled",
    ),
  ).toBe(true);
});
it("selects calendar days and time fields without converting the clock", async () => {
  render(<Harness initial="2024-02-28T23:15:30" />);
  fireEvent.click(screen.getByLabelText("Installation date", { selector: "input" }));
  const calendar = within(screen.getByRole("dialog"));
  fireEvent.click(calendar.getByRole("button", { name: "2024-02-29" }));
  fireEvent.click(calendar.getByLabelText("Hour", { selector: "input" }));
  fireEvent.click(await calendar.findByRole("option", { name: "12" }));
  expect(screen.getByRole("status").textContent).toBe("2024-02-29T12:15:30");
  fireEvent.click(calendar.getByRole("button", { name: "Clear date" }));
  expect(screen.getByRole("status").textContent).toBe("");
});

it("keeps the selected calendar and clock values when the same option is chosen again", async () => {
  render(<Harness initial="2024-02-28T23:15:30" />);
  fireEvent.click(screen.getByLabelText("Installation date", { selector: "input" }));
  const calendar = within(screen.getByRole("dialog"));
  for (const [label, value] of [
    ["Year", "2024"],
    ["Month", "February"],
    ["Hour", "23"],
  ]) {
    fireEvent.click(calendar.getByLabelText(label ?? "", { selector: "input" }));
    fireEvent.click(await calendar.findByRole("option", { name: value }));
  }
  expect(calendar.getByLabelText("Month", { selector: "input" })).toHaveProperty(
    "value",
    "February",
  );
  expect(calendar.getByLabelText("Year", { selector: "input" })).toHaveProperty("value", "2024");
  expect(screen.getByRole("status").textContent).toBe("2024-02-28T23:15:30");
});
