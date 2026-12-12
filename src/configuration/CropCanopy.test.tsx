// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { CropCanopy } from "./CropCanopy";
import { cropKey, lanes, parseRows, plantings, problem } from "./cropState";
import type { RecordValue } from "./stationState";

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../engine", async (load) => ({
  ...(await load<typeof import("../engine")>()),
  call,
}));

const empty: RecordValue = { site: { timezone: "UTC" }, log: [], series: [], crops: {} };
const soy: RecordValue = {
  ...empty,
  crops: { soy: { name: "Soybean" } },
  plantings: [
    {
      id: "soy-2024",
      crop: "soy",
      planted: "2024-11-05",
      harvested: null,
      heights: [{ at: "2024-12-01", height_m: 0.25 }],
    },
  ],
};

beforeEach(() => {
  call.mockReset();
  call.mockImplementation(async (name: string) => {
    if (name === "canopy.preview") return { curve: [] };
    if (name === "canopy.method") return { method: "linear", default: null, version: "v" };
    if (name === "ancillary.read")
      return {
        points: [
          { at: "2024-05-01T00:00:00", value: 1, unit: "cm" },
          { at: "2024-05-29T00:00:00", value: 5, unit: "cm" },
        ],
      };
    throw new Error(name);
  });
});

function Harness({ initial = empty, project = false }) {
  const [values, setValues] = useState(initial);
  return (
    <MantineProvider env="test">
      <CropCanopy
        context={{
          schema: { "x-catalogs": { events: ["cutting", "tillage"] } },
          values,
          columns: {},
          dateHints: [
            { kind: "data_start", value: "2025-01-02T00:00:00", source: "x", timezone: "UTC" },
          ],
        }}
        project={
          project
            ? { root: "/p", stationVersion: "s", variants: ["default"], dirty: false }
            : undefined
        }
        disabled={false}
        onChange={setValues}
      />
      <output data-testid="saved">{JSON.stringify(values)}</output>
    </MantineProvider>
  );
}
const saved = () => JSON.parse(screen.getByTestId("saved").textContent ?? "{}");
const dialog = () => within(screen.getByRole("dialog"));
const type = (label: string, value: string) =>
  fireEvent.change(dialog().getByLabelText(label, { exact: false, selector: "input,textarea" }), {
    target: { value },
  });
const apply = () => fireEvent.click(dialog().getByRole("button", { name: "Apply to draft" }));
/** Dates are chosen on the calendar, which opens next to the dates already known. */
const pick = (label: string, day: string) => {
  fireEvent.click(dialog().getByLabelText(label, { exact: false, selector: "input" }));
  fireEvent.click(screen.getByRole("button", { name: day }));
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
};

it("adds a permanent crop with pasted heights and no planting date", () => {
  render(<Harness />);
  fireEvent.click(screen.getAllByRole("button", { name: "Add crop" })[0] as HTMLElement);
  apply();
  expect(dialog().getByRole("alert").textContent).toContain("crop's name");
  type("Crop", "Pampa grass");
  apply();
  expect(dialog().getByRole("alert").textContent).toContain("planting date");
  fireEvent.click(dialog().getByRole("switch", { name: /Permanent vegetation/ }));
  fireEvent.click(dialog().getByRole("button", { name: "Paste from a spreadsheet" }));
  type("Rows of date and height", "date,height\n2024-05-01,60\n2024-09-01,120");
  fireEvent.click(dialog().getByRole("button", { name: "Add these rows" }));
  apply();
  const [planting] = saved().plantings;
  expect(planting).toMatchObject({ permanent: true, planted: null, harvested: null });
  expect(planting.heights).toEqual([
    { at: "2024-05-01", height_m: 0.6, note: null, source: null },
    { at: "2024-09-01", height_m: 1.2, note: null, source: null },
  ]);
  expect(saved().crops[planting.crop].name).toBe("Pampa grass");
});

it("shows each crop with the actions that fit it", () => {
  render(<Harness initial={soy} />);
  const card = within(screen.getByRole("article", { name: "Soybean" }));
  expect(card.getByText(/not harvested yet/)).toBeTruthy();
  expect(card.getByText(/latest 25 cm/)).toBeTruthy();
  expect(card.getByRole("button", { name: "Harvest" })).toBeTruthy();
  expect(card.getByRole("button", { name: "Record cut" })).toBeTruthy();
});

it("keeps the other crop when one is sown into it", () => {
  render(<Harness initial={soy} />);
  fireEvent.click(screen.getByRole("button", { name: "Add crop" }));
  type("Crop", "Maize");
  pick("Planting date", "2025-01-20");
  apply();
  const list = plantings(saved());
  expect(list.map((p) => p.crop)).toEqual(["soy", "Maize"]);
  expect(lanes(list)).toEqual([0, 1]);
});

it("moves heights entered without a crop into the new one", async () => {
  const initial = {
    ...empty,
    series: [{ id: "canopy", quantity: "canopy_height", file: "series/heights.csv" }],
  };
  render(<Harness initial={initial} project />);
  fireEvent.click(screen.getByRole("button", { name: "Move them into a crop" }));
  expect(await screen.findByText(/2 heights entered earlier/)).toBeTruthy();
  type("Crop", "Soybean");
  fireEvent.click(dialog().getByRole("switch", { name: /Permanent vegetation/ }));
  apply();
  expect(saved().series).toEqual([]);
  expect(saved().plantings[0].heights.map((h: { height_m: number }) => h.height_m)).toEqual([
    0.01, 0.05,
  ]);
});

it("records a cut as a field event and the height left", () => {
  render(<Harness initial={soy} />);
  fireEvent.click(screen.getByRole("button", { name: "Record cut" }));
  apply();
  expect(dialog().getByRole("alert").textContent).toContain("date");
  pick("Cut on", "2024-12-20");
  type("Height left after the cut", "8");
  apply();
  expect(saved().log).toHaveLength(1);
  expect(saved().log[0]).toMatchObject({ event: "cutting" });
  expect(saved().plantings[0].heights.at(-1).height_m).toBe(0.08);
});

it("records field events without a crop or planting and harvest kinds", () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole("tab", { name: "Field events" }));
  fireEvent.click(screen.getByRole("button", { name: "Record field event" }));
  fireEvent.click(dialog().getByRole("button", { name: "Apply event to draft" }));
  expect(dialog().getByRole("alert").textContent).toContain("date");
  expect(saved()).toEqual(empty);
});

it("reads pasted rows only in the chosen date order", () => {
  expect(parseRows("31/03/2025;12,5", "dmy")).toEqual([{ at: "2025-03-31", value: 12.5 }]);
  expect(() => parseRows("2025-02-30,1", "ymd")).toThrow("1:");
  expect(() => parseRows("31/03/2025,12", "mdy")).toThrow("1:");
});

it("refuses impossible crop dates and renames a crop only one planting uses", () => {
  const [planting] = plantings(soy);
  if (!planting) throw new Error("fixture");
  expect(problem({ ...planting, harvested: "2024-11-01" })?.kind).toBe("order");
  expect(problem({ ...planting, harvested: "2024-11-20" })?.kind).toBe("outside");
  const renamed = cropKey(soy, "Soya", "", planting);
  expect(renamed.key).toBe("soy");
  expect(Object.keys(renamed.crops)).toEqual(["soy"]);
});
