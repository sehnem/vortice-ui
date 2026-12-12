// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import { modelCatalog } from "./models";
import type { FormContext } from "./SchemaForm";
import { SamplingSettings } from "./SensorSettings";
import type { RecordValue } from "./stationState";

const context: FormContext = {
  schema: {
    "x-catalogs": { instrument_models: { li7200: { kind: "gas_analyzer", path_type: "closed" } } },
  },
  values: {
    instrument_models: [{ id: "custom_closed", base: "li7200", kind: null, path_type: null }],
  },
  columns: {},
};
it("resolves inherited type and path for custom equipment selectors", () => {
  expect(modelCatalog(context).custom_closed).toMatchObject({
    kind: "gas_analyzer",
    path_type: "closed",
  });
});
function Harness() {
  const [placement, onChange] = useState<RecordValue>({});
  return (
    <MantineProvider env="test">
      <SamplingSettings
        context={context}
        placement={placement}
        onChange={onChange}
        pathType="closed"
      />
      <output>{JSON.stringify(placement)}</output>
    </MantineProvider>
  );
}
it("keeps tube measurements unset and stores an explicitly entered millimetre diameter in metres", () => {
  render(<Harness />);
  expect(screen.getByRole("status").textContent).toBe("{}");
  fireEvent.click(screen.getByLabelText("Specify sampling tube"));
  expect(JSON.parse(screen.getByRole("status").textContent ?? "{}").tube).toEqual({
    length_m: null,
    diameter_m: null,
    flow_rate_lpm: null,
  });
  fireEvent.change(screen.getByTestId("placement.tube.length_m"), { target: { value: "0.71" } });
  fireEvent.change(screen.getByTestId("placement.tube.diameter_m"), { target: { value: "5.3" } });
  fireEvent.change(screen.getByTestId("placement.tube.flow_rate_lpm"), { target: { value: "15" } });
  expect(JSON.parse(screen.getByRole("status").textContent ?? "{}").tube).toEqual({
    length_m: 0.71,
    diameter_m: 0.0053,
    flow_rate_lpm: 15,
  });
});

it.each(["open", ""])("only shows tube controls for closed-path equipment (%s)", (pathType) => {
  render(
    <MantineProvider env="test">
      <SamplingSettings context={context} placement={{}} onChange={() => {}} pathType={pathType} />
    </MantineProvider>,
  );
  expect(screen.queryByLabelText("Specify sampling tube")).toBeNull();
  expect(screen.queryByText("Tube inner diameter")).toBeNull();
  expect(screen.getByLabelText("Override time-lag search window")).toBeTruthy();
});
