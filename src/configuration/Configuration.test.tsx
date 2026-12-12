// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("./ProcessingEditor", () => ({
  ProcessingEditor: () => <div>Configuration editor contents</div>,
}));
const { Configuration } = await import("./Configuration");

it("hides the previous editor when the newly selected configuration fails to load", async () => {
  let failures = 0;
  invoke.mockImplementation((_command, { method, params }) => {
    if (method === "configuration.load" && params.variant === "broken" && failures++ === 0)
      return Promise.reject("Cannot load configuration");
    return Promise.resolve({
      variant: "default",
      version: "v1",
      station_version: "s1",
      values: {},
      schema_: {},
      columns: {},
      references: {},
      date_hints: [],
      timezone: "UTC",
      draft: false,
    });
  });
  render(
    <MantineProvider env="test">
      <Configuration
        root="/site"
        kind="processing"
        variants={["default", "broken"]}
        onSaved={async () => {}}
        onDirty={() => {}}
      />
    </MantineProvider>,
  );
  await screen.findByText("Configuration editor contents");
  fireEvent.click(screen.getByLabelText("Processing variant", { selector: "input" }));
  fireEvent.click(await screen.findByRole("option", { name: "broken" }));
  await screen.findByText("Cannot load configuration");
  expect(screen.queryByText("Configuration editor contents")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry loading configuration" }));
  expect(await screen.findByText("Configuration editor contents")).toBeTruthy();
});
