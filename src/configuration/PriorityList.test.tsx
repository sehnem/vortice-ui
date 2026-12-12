// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PriorityList } from "./PriorityList";

const show = (value: string[], onChange = vi.fn()) => {
  render(
    <MantineProvider env="test">
      <PriorityList
        label="Air pressure"
        options={["biomet", "air_pressure", "altitude"]}
        value={value}
        onChange={onChange}
      />
    </MantineProvider>,
  );
  return onChange;
};

it("reorders and removes sources, keeping the order that decides which one is used", () => {
  const onChange = show(["biomet", "air_pressure", "altitude"]);
  fireEvent.click(screen.getByRole("button", { name: "Move Air pressure measurement up" }));
  expect(onChange).toHaveBeenLastCalledWith(["air_pressure", "biomet", "altitude"]);
  fireEvent.click(screen.getByRole("button", { name: "Remove Estimated from the site altitude" }));
  expect(onChange).toHaveBeenLastCalledWith(["biomet", "air_pressure"]);
  expect(screen.queryByLabelText("Add to Air pressure")).toBeNull();
});

it("offers only the sources not yet listed", async () => {
  const onChange = show(["biomet"]);
  fireEvent.click(screen.getByRole("combobox", { name: "Add to Air pressure" }));
  fireEvent.click(await screen.findByRole("option", { name: "Estimated from the site altitude" }));
  expect(onChange).toHaveBeenLastCalledWith(["biomet", "altitude"]);
  expect(screen.queryByRole("option", { name: "Low-frequency data (biomet)" })).toBeNull();
});
