// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider, TextInput } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Hinted } from "./ui";

const show = (hint?: string) =>
  render(
    <MantineProvider env="test">
      <Hinted hint={hint} label="Averaging">
        <TextInput label="Averaging" />
      </Hinted>
    </MantineProvider>,
  );

it("explains a setting in a tooltip that keyboard users reach too, leaving its label intact", async () => {
  show("Length of each flux averaging period.");
  expect(screen.getByLabelText("Averaging")).toBeTruthy();
  expect(screen.queryByText("Length of each flux averaging period.")).toBeNull();
  fireEvent.focus(screen.getByRole("button", { name: "About Averaging" }));
  expect(await screen.findByText("Length of each flux averaging period.")).toBeTruthy();
});

it("adds nothing to a setting with nothing to explain", () => {
  show();
  expect(screen.queryByRole("button", { name: "About Averaging" })).toBeNull();
});
