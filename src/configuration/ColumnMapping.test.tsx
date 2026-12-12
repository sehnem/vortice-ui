// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { call } from "../engine";
import { ColumnMapping } from "./ColumnMapping";
import type { FormContext } from "./SchemaForm";

vi.mock("../engine", () => ({ call: vi.fn(), errorMessage: String }));

const context: FormContext = {
  schema: {
    $defs: {
      VariableUpdate: {
        properties: {
          role: { type: "string", enum: ["wind_u", "global_radiation"] },
          units: { type: "string" },
        },
      },
    },
    "x-catalogs": {
      role_dimensions: { wind_u: "velocity" },
      units: { velocity: ["m s-1", "m/s", "cm s-1"] },
    },
  },
  values: {
    site: { timezone: "UTC-03:00" },
    streams: [{ id: "hf", timestamp: { timezone: "UTC" } }],
    log: [],
  },
  columns: { hf: ["TIMESTAMP", "u"] },
  timezone: "UTC",
  dateHints: [
    { kind: "data_start", source: "hf", value: "2025-01-01T01:00:00.500000", timezone: "UTC" },
  ],
};

function setup(value = context) {
  vi.mocked(call).mockResolvedValue({
    review_id: "review",
    total: 1,
    next_offset: 1,
    missing: [],
    headers: [{ path: "/source.dat", columns: [{ name: "u", unit: "m/s" }] }],
  });
  const onChange = vi.fn();
  render(
    <MantineProvider env="test">
      <ColumnMapping
        root="/project"
        version="v1"
        context={value}
        disabled={false}
        onChange={onChange}
      />
    </MantineProvider>,
  );
  return onChange;
}

it("automatically dates a new mapping in the current station clock and preserves header units", async () => {
  const onChange = setup();
  await screen.findByText("Headers reviewed: 1 of 1 files");
  expect(screen.queryByTestId("mapping-date")).toBeNull();
  expect(screen.getByText(/Mapping applies from 2024-12-31 22:00:00.500000/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Configure column u/ }));
  fireEvent.click(await screen.findByLabelText(/^Role/, { selector: "input" }));
  fireEvent.click(await screen.findByRole("option", { name: /Wind velocity/ }));
  fireEvent.click(screen.getByRole("button", { name: "Record mapping change" }));
  await waitFor(() => expect(onChange).toHaveBeenCalledOnce());
  expect(onChange.mock.calls[0]?.[0].log).toEqual([
    {
      at: "2024-12-31T22:00:00.500000",
      event: "program_change",
      remove: [],
      variables: { u: { stream: "hf", column: "u", units: "m/s", role: "wind_u" } },
    },
  ]);
});

it("shows the date picker only for an explicit mapping change", () => {
  setup();
  const control = screen.getByRole("checkbox", {
    name: "Use a different date for a mapping change",
  });
  fireEvent.click(control);
  expect((screen.getByTestId("mapping-date") as HTMLInputElement).value).toBe(
    "2024-12-31 22:00:00.500000",
  );
  fireEvent.click(control);
  expect(screen.queryByTestId("mapping-date")).toBeNull();
});
