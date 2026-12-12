// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { AncillaryEditor } from "./AncillaryEditor";
import type { FormContext } from "./SchemaForm";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => invoke(...args) }));
vi.mock("./AncillaryPlot", () => ({ AncillaryPlot: () => <div data-testid="curve" /> }));
const project = { root: "/project", stationVersion: "v1", variants: ["default"], dirty: false };
const context: FormContext = {
  values: { site: { timezone: "UTC" }, series: [] },
  schema: {},
  columns: {},
  timezone: "UTC",
};
beforeEach(() => {
  invoke.mockReset();
});

it("offers observations, a CSV and measured-variable entry paths instead of a generic form", () => {
  render(
    <MantineProvider env="test">
      <AncillaryEditor project={project} context={context} disabled={false} onChange={vi.fn()} />
    </MantineProvider>,
  );
  expect(screen.getByRole("button", { name: "Enter observations" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Use CSV file" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Use measured variable" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Enter observations" }));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getAllByRole("button", { name: "Add observation" })[0] as HTMLElement);
  expect(dialog.getByLabelText("Observation 1: value")).toHaveProperty("value", "");
  fireEvent.click(dialog.getByRole("button", { name: "Apply series to draft" }));
  expect(dialog.getByRole("alert").textContent).toContain("Every observation needs a date");
  expect(invoke).not.toHaveBeenCalled();
});

it("lists original units and provenance while keeping interpolation application blocked for an unsaved station", async () => {
  invoke.mockImplementation((_: string, { method }: { method: string }) => {
    if (method === "ancillary.read")
      return Promise.resolve({
        points: [
          { at: "2025-01-01", value: 30, unit: "cm", note: "measured", source: "field book" },
        ],
      });
    if (method === "ancillary.method")
      return Promise.resolve({ settings: { method: "step" }, version: "p1", inherited_from: null });
    if (method === "ancillary.stage")
      return Promise.resolve({ points: [], file: "series/observations/revision.csv" });
    if (method === "ancillary.preview")
      return Promise.resolve({
        start: "2025-01-01",
        end: "2025-01-02",
        curve: [],
        query: null,
        boundaries: [],
      });
    throw Error(method);
  });
  render(
    <MantineProvider env="test">
      <AncillaryEditor
        project={{ ...project, dirty: true }}
        context={{
          ...context,
          values: {
            series: [
              { id: "canopy", file: "source.csv", quantity: "canopy_height", target: "site" },
            ],
          },
        }}
        disabled={false}
        onChange={vi.fn()}
      />
    </MantineProvider>,
  );
  expect(await screen.findByText("field book")).toBeTruthy();
  expect(screen.getByText("cm", { selector: "td" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Apply to processing variant" })).toHaveProperty(
    "disabled",
    true,
  );
  expect(
    screen.getByText("Save station changes before applying an interpolation choice."),
  ).toBeTruthy();
});

function seriesBackend() {
  invoke.mockImplementation((_: string, { method }: { method: string }) => {
    if (method === "ancillary.read")
      return Promise.resolve({
        points: [
          {
            at: "2025-01-01T00:00:00",
            value: 30,
            unit: "cm",
            note: "measured",
            source: "field book",
          },
        ],
        sha256: "source-hash",
      });
    if (method === "ancillary.method")
      return Promise.resolve({ settings: { method: "step" }, version: "p1", inherited_from: null });
    if (method === "ancillary.stage")
      return Promise.resolve({ points: [], file: "series/observations/revision.csv" });
    if (method === "ancillary.preview")
      return Promise.resolve({
        start: "2025-01-01",
        end: "2025-01-02",
        curve: [],
        query: null,
        boundaries: [],
      });
    throw Error(method);
  });
}
const canopyContext = {
  ...context,
  values: {
    series: [{ id: "canopy", file: "source.csv", quantity: "canopy_height", target: "site" }],
  },
} as FormContext;

it("opens a blank next observation in the previous unit without rereading over the draft", async () => {
  seriesBackend();
  render(
    <StrictMode>
      <MantineProvider env="test">
        <AncillaryEditor
          project={project}
          context={canopyContext}
          disabled={false}
          onChange={vi.fn()}
        />
      </MantineProvider>
    </StrictMode>,
  );
  await screen.findByText("field book");
  fireEvent.click(screen.getByRole("button", { name: "Add observation to canopy" }));
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByLabelText("Observation 2: value")).toHaveProperty("value", "");
  expect(dialog.getByLabelText("Observation 2: date")).toHaveProperty("value", "");
  expect(dialog.getByRole("combobox", { name: "Observation 2: unit" })).toHaveProperty(
    "value",
    "cm",
  );
  fireEvent.change(dialog.getByLabelText("Observation 2: value"), { target: { value: "40" } });
  await new Promise((resolve) => setTimeout(resolve, 450));
  expect(dialog.getByLabelText("Observation 2: value")).toHaveProperty("value", "40");
  fireEvent.click(dialog.getByRole("button", { name: "Remove observation 2" }));
  expect(dialog.getByRole("button", { name: "Apply series to draft" })).toHaveProperty(
    "disabled",
    true,
  );
  fireEvent.click(document.querySelector(".ancillary-empty button") as HTMLElement);
  fireEvent.change(dialog.getByLabelText("Observation 2: value"), { target: { value: "40" } });
  expect(dialog.queryByLabelText("Observation 1: value")).toBeNull();
  fireEvent.click(dialog.getByLabelText("Observation 2: date"));
  fireEvent.click(
    document.querySelector('.recorded-calendar [data-day="2025-01-02"]') as HTMLElement,
  );
  fireEvent.click(
    [...document.querySelectorAll(".recorded-calendar button")].find(
      (e) => e.textContent === "Done",
    ) as HTMLElement,
  );
  fireEvent.click(dialog.getByRole("button", { name: "Apply series to draft" }));
  await waitFor(() =>
    expect(invoke.mock.calls.some(([, r]) => r?.method === "ancillary.stage")).toBe(true),
  );
  const staged = invoke.mock.calls.find(([, r]) => r?.method === "ancillary.stage")?.[1].params;
  expect(staged.source_hash).toBe("source-hash");
  expect(staged.points[0]).toMatchObject({
    at: "2025-01-01T00:00:00",
    value: 30,
    unit: "cm",
    note: "measured",
    source: "field book",
  });
  expect(staged.points[1]).toMatchObject({ at: "2025-01-02T00:00:00", value: 40, unit: "cm" });
});

it("keeps other properties when applying a filtered canopy editor", async () => {
  seriesBackend();
  const changed = vi.fn();
  const leaf = { id: "leaf", quantity: "lai", file: "leaf.csv", target: "site" };
  render(
    <MantineProvider env="test">
      <AncillaryEditor
        project={project}
        context={{
          ...canopyContext,
          values: {
            ...canopyContext.values,
            series: [leaf, ...(canopyContext.values.series as [])],
          },
        }}
        quantities={["canopy_height"]}
        disabled={false}
        onChange={changed}
      />
    </MantineProvider>,
  );
  await screen.findByText("field book");
  fireEvent.click(screen.getByRole("button", { name: "Edit source" }));
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "Apply series to draft" }),
  );
  await waitFor(() => expect(changed).toHaveBeenCalled());
  expect(changed.mock.calls[0]?.[0].series.find((s: { id: string }) => s.id === "leaf")).toEqual(
    leaf,
  );
  expect(changed.mock.calls[0]?.[0].series).toHaveLength(2);
});

it("uses dimensionless LAI input separately from canopy height", () => {
  render(
    <MantineProvider env="test">
      <AncillaryEditor
        project={project}
        context={context}
        quantities={["lai", "other"]}
        disabled={false}
        onChange={vi.fn()}
      />
    </MantineProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Enter observations" }));
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByLabelText("Property", { selector: "input" })).toHaveProperty(
    "value",
    "Leaf area index (LAI)",
  );
  fireEvent.click(dialog.getAllByRole("button", { name: "Add observation" })[0] as HTMLElement);
  expect(dialog.getByLabelText("Observation 1: unit", { selector: "input" })).toHaveProperty(
    "value",
    "1",
  );
});

it("guides later measurements to the existing site series", async () => {
  seriesBackend();
  render(
    <MantineProvider env="test">
      <AncillaryEditor
        project={project}
        context={canopyContext}
        disabled={false}
        onChange={vi.fn()}
      />
    </MantineProvider>,
  );
  await screen.findByText("field book");
  fireEvent.click(screen.getByRole("button", { name: "Add series" }));
  expect(screen.getByText("This property already has a site series")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Apply series to draft" })).toHaveProperty(
    "disabled",
    true,
  );
  fireEvent.click(screen.getByRole("button", { name: "Add observations to the existing series" }));
  await waitFor(() =>
    expect(screen.getByLabelText("Observation 2: value")).toHaveProperty("value", ""),
  );
  expect(screen.getByText("Canopy height · canopy")).toBeTruthy();
});

it("does not show another property's observations while its own source is loading", async () => {
  let resolveLAI: (value: unknown) => void = () => {};
  invoke.mockImplementation(
    (_: string, request: { method: string; params: { series: { id: string } } }) => {
      if (request.method === "ancillary.read")
        return request.params.series.id === "lai"
          ? new Promise((resolve) => {
              resolveLAI = resolve;
            })
          : Promise.resolve({
              points: [{ at: "2025-01-01", value: 30, unit: "cm", source: "canopy-only source" }],
            });
      if (request.method === "ancillary.method")
        return Promise.resolve({
          settings: { method: "step" },
          version: "p1",
          inherited_from: null,
        });
      return Promise.resolve({
        start: "2025-01-01",
        end: "2025-01-02",
        curve: [],
        query: null,
        boundaries: [],
      });
    },
  );
  render(
    <MantineProvider env="test">
      <AncillaryEditor
        project={project}
        context={{
          ...context,
          values: {
            series: [
              ...(Array.isArray(canopyContext.values.series) ? canopyContext.values.series : []),
              { id: "lai", file: "lai.csv", quantity: "lai", target: "site" },
            ],
          },
        }}
        disabled={false}
        onChange={vi.fn()}
      />
    </MantineProvider>,
  );
  await screen.findByText("canopy-only source");
  const buttons = within(screen.getByRole("navigation", { name: "Ancillary series" })).getAllByRole(
    "button",
  );
  fireEvent.click(buttons[1] as HTMLElement);
  expect(screen.queryByText("canopy-only source")).toBeNull();
  await waitFor(() =>
    expect(
      invoke.mock.calls.some(
        ([, request]) => request?.method === "ancillary.read" && request.params.series.id === "lai",
      ),
    ).toBe(true),
  );
  resolveLAI({ points: [{ at: "2025-01-01", value: 2, unit: "1", source: "LAI-only source" }] });
  expect(await screen.findByText("LAI-only source")).toBeTruthy();
});
