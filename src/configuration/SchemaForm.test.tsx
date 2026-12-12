// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { Field, type FormContext, type Schema, type Value } from "./SchemaForm";

function Harness({ schema, initial, name }: { schema: Schema; initial: Value; name: string }) {
  const [value, setValue] = useState(initial);
  const context: FormContext = { schema, values: {}, columns: {} };
  return (
    <MantineProvider env="test">
      <Field
        raw={schema}
        value={value}
        name={name}
        path={name}
        context={context}
        required
        onChange={setValue}
      />
      <output data-testid="saved">{JSON.stringify(value)}</output>
    </MantineProvider>
  );
}
describe("Scientific schema controls", () => {
  it("shows readable role names, accepts code searches and saves the stable role value", async () => {
    render(
      <Harness
        name="role"
        schema={{ type: "string", enum: ["wind_u", "ppfd", "air_temperature"] }}
        initial={null}
      />,
    );
    const field = screen.getByLabelText("Role", { selector: "input", exact: false });
    fireEvent.click(field);
    fireEvent.change(field, { target: { value: "ppfd" } });
    fireEvent.click(
      await screen.findByRole("option", { name: /Photosynthetic photon flux density/ }),
    );
    expect(field).toHaveProperty("value", "Photosynthetic photon flux density");
    expect(screen.getByTestId("saved").textContent).toBe('"ppfd"');
  });
  it("leaves optional measurements unset until entered", () => {
    render(
      <Harness
        name="height_m"
        schema={{ anyOf: [{ type: "number" }, { type: "null" }], description: "Measured height" }}
        initial={null}
      />,
    );
    expect(screen.getByTestId("saved").textContent).toBe("null");
    fireEvent.change(screen.getByTestId("height_m"), { target: { value: "3.5" } });
    expect(screen.getByTestId("saved").textContent).toBe("3.5");
  });
  it("preserves order when source priorities move", () => {
    render(
      <Harness
        name="temperature"
        schema={{ type: "array", items: { type: "string" } }}
        initial={["sonic", "air_temperature"]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Move Temperature 2 up" }));
    expect(screen.getByTestId("saved").textContent).toBe('["air_temperature","sonic"]');
  });
  it("does not choose a scientific role when a mapping is added", async () => {
    const schema: Schema = {
      type: "object",
      additionalProperties: {
        type: "object",
        properties: {
          role: { type: "string", enum: ["wind_u", "gas"] },
          column: { type: "string" },
        },
      },
    };
    render(<Harness name="variables" schema={schema} initial={{}} />);
    fireEvent.click(screen.getByText("Variable mappings"));
    fireEvent.change(await screen.findByTestId("variables.key"), { target: { value: "co2" } });
    fireEvent.click(screen.getByTestId("variables.add"));
    expect(screen.getByTestId("saved").textContent).toBe('{"co2":{}}');
  });
  it("keeps minus signs and decimal points while entering coordinates", () => {
    render(
      <Harness
        name="latitude_deg"
        schema={{ type: "number", minimum: -90, maximum: 90 }}
        initial={0}
      />,
    );
    const input = screen.getByTestId("latitude_deg") as HTMLInputElement;
    for (const value of ["-", "-30.", "-30.431944"]) {
      fireEvent.change(input, { target: { value } });
      expect(input.value).toBe(value);
    }
    expect(screen.getByTestId("saved").textContent).toBe("-30.431944");
  });
});

function UnitChoice({ measurementRole, quantity }: { measurementRole: string; quantity?: string }) {
  const [value, setValue] = useState<Value>(null);
  const schema: Schema = {
    "x-catalogs": {
      units: {
        velocity: ["m s-1", "cm s-1"],
        temperature: ["K", "degC"],
        gas: ["mmol m-3", "ppm"],
      },
      role_dimensions: { wind_u: "velocity", sonic_temperature: "temperature", gas: "gas" },
      gas_units: { molar_density: ["mmol m-3", "g m-3"], mole_fraction: ["ppm", "mmol mol-1"] },
      role_units: {
        relative_humidity: ["%"],
        global_radiation: ["W m-2"],
        ppfd: ["umol m-2 s-1", "µmol m-2 s-1"],
        precipitation: ["mm"],
        wind_direction: ["deg"],
        user: [],
      },
      measurement_units: ["K", "kPa", "W m-2", "%"],
    },
  };
  const context: FormContext = {
    schema,
    columns: {},
    values: {
      log: [
        {
          variables: {
            signal: { role: measurementRole, quantity: quantity ?? null, units: value },
          },
        },
      ],
    },
  };
  return (
    <MantineProvider env="test">
      <Field
        raw={{ type: "string" }}
        name="units"
        path="log.0.variables.signal.units"
        value={value}
        onChange={setValue}
        context={context}
      />
      <output data-testid="chosen-unit">{JSON.stringify(value)}</output>
    </MantineProvider>
  );
}
it("offers measurement units for the declared role without choosing one automatically", async () => {
  render(<UnitChoice measurementRole="wind_u" />);
  const field = screen.getByLabelText("Units", { selector: "input" });
  fireEvent.focus(field);
  fireEvent.click(await screen.findByRole("option", { name: "m s-1" }));
  expect(screen.getByTestId("chosen-unit").textContent).toBe('"m s-1"');
  expect(screen.queryByRole("option", { name: "degC" })).toBeNull();
});
it("filters gas density choices and preserves an existing unit when quantity changes", async () => {
  const view = render(<UnitChoice measurementRole="gas" quantity="molar_density" />);
  const field = screen.getByLabelText("Units", { selector: "input" }) as HTMLInputElement;
  fireEvent.focus(field);
  expect(screen.queryByRole("option", { name: "ppm" })).toBeNull();
  fireEvent.click(await screen.findByRole("option", { name: "mmol m-3" }));
  view.rerender(<UnitChoice measurementRole="gas" quantity="mole_fraction" />);
  expect(field.value).toBe("mmol m-3");
  expect(screen.getByTestId("chosen-unit").textContent).toBe('"mmol m-3"');
  expect(screen.getByText(/not supported for the selected role/)).toBeTruthy();
  fireEvent.focus(field);
  fireEvent.click(await screen.findByRole("option", { name: "ppm" }));
  expect(screen.getByTestId("chosen-unit").textContent).toBe('"ppm"');
  expect(screen.queryByText(/not supported for the selected role/)).toBeNull();
});

it.each([
  ["relative_humidity", ["%"]],
  ["global_radiation", ["W m-2"]],
  ["ppfd", ["umol m-2 s-1"]],
  ["precipitation", ["mm"]],
  ["wind_direction", ["deg"]],
])(
  "defaults the only supported scale for passthrough role %s without a dropdown",
  (role, expected) => {
    render(<UnitChoice measurementRole={role} />);
    const field = screen.getByLabelText("Units", { selector: "input" }) as HTMLInputElement;
    fireEvent.focus(field);
    expect(field.readOnly).toBe(true);
    expect(screen.queryByRole("option")).toBeNull();
    expect(screen.getByText(/without unit conversion/)).toBeTruthy();
    expect(screen.getByTestId("chosen-unit").textContent).toBe(JSON.stringify(expected[0]));
  },
);

it.each([
  ["", /Choose a role/],
  ["gas", /Choose a gas quantity/],
])("asks for prerequisites before suggesting units for %s", (role, hint) => {
  render(<UnitChoice measurementRole={role} />);
  const field = screen.getByLabelText("Units", { selector: "input" }) as HTMLInputElement;
  expect(field.readOnly).toBe(true);
  fireEvent.focus(field);
  expect(screen.queryByRole("option")).toBeNull();
  expect(screen.getByText(hint)).toBeTruthy();
});

it("keeps the source spelling and offers the new dimension when the role changes", async () => {
  const view = render(<UnitChoice measurementRole="wind_u" />);
  const field = screen.getByLabelText("Units", { selector: "input" }) as HTMLInputElement;
  fireEvent.change(field, { target: { value: "M/S" } });
  // Test catalog explicitly includes only its declared supported aliases.
  view.rerender(<UnitChoice measurementRole="sonic_temperature" />);
  expect(field.value).toBe("M/S");
  fireEvent.focus(field);
  expect((await screen.findAllByRole("option")).map((el) => el.textContent)).toEqual(["K", "degC"]);
  expect(screen.getByText(/existing value has been retained/)).toBeTruthy();
  fireEvent.click(screen.getByRole("option", { name: "degC" }));
  expect(field.value).toBe("degC");
});

it("accepts custom source units without suggesting unrelated dimensions", () => {
  render(<UnitChoice measurementRole="user" />);
  const field = screen.getByLabelText("Units", { selector: "input" });
  fireEvent.change(field, { target: { value: "logger counts" } });
  expect(screen.getByTestId("chosen-unit").textContent).toBe('"logger counts"');
  expect(screen.queryByRole("option")).toBeNull();
  expect(screen.getByText(/no predefined unit conversion/)).toBeTruthy();
});

it("retains a gas source unit while its quantity is being selected", async () => {
  const view = render(<UnitChoice measurementRole="gas" quantity="molar_density" />);
  const field = screen.getByLabelText("Units", { selector: "input" }) as HTMLInputElement;
  fireEvent.focus(field);
  fireEvent.click(await screen.findByRole("option", { name: "mmol m-3" }));
  view.rerender(<UnitChoice measurementRole="gas" />);
  expect(field.value).toBe("mmol m-3");
  expect(field.readOnly).toBe(true);
  expect(screen.queryByRole("option")).toBeNull();
  expect(screen.getByTestId("chosen-unit").textContent).toBe('"mmol m-3"');
});

it("recognizes a source unit's case without rewriting its spelling", () => {
  render(<UnitChoice measurementRole="wind_u" />);
  const field = screen.getByLabelText("Units", { selector: "input" });
  fireEvent.change(field, { target: { value: " M S-1 " } });
  expect(screen.getByTestId("chosen-unit").textContent).toBe('" M S-1 "');
  expect(screen.queryByText(/not supported for the selected role/)).toBeNull();
});

it("shows other valid units when opening an existing selection and filters partial searches", async () => {
  render(<UnitChoice measurementRole="sonic_temperature" />);
  const field = screen.getByLabelText("Units", { selector: "input" });
  fireEvent.focus(field);
  fireEvent.click(await screen.findByRole("option", { name: "K" }));
  fireEvent.focus(field);
  expect((await screen.findAllByRole("option")).map((el) => el.textContent)).toEqual(["K", "degC"]);
  fireEvent.change(field, { target: { value: "deg" } });
  expect((await screen.findAllByRole("option")).map((el) => el.textContent)).toEqual(["degC"]);
  fireEvent.change(field, { target: { value: "degC" } });
  expect((await screen.findAllByRole("option")).map((el) => el.textContent)).toEqual(["degC"]);
});

it("shows an inherited closed path as a fixed fact in the advanced model editor", () => {
  const context: FormContext = {
    columns: {},
    values: { instrument_models: [{ base: "li7200", path_type: null }] },
    schema: {
      "x-catalogs": {
        instrument_models: { li7200: { kind: "gas_analyzer", path_type: "closed" } },
      },
    },
  };
  render(
    <MantineProvider env="test">
      <Field
        name="path_type"
        path="instrument_models.0.path_type"
        raw={{ type: "string", enum: ["open", "closed"] }}
        value={null}
        onChange={() => {}}
        context={context}
      />
    </MantineProvider>,
  );
  const field = screen.getByLabelText("Path type", { selector: "input" }) as HTMLInputElement;
  expect(field.readOnly).toBe(true);
  expect(field.value).toBe("Closed path");
  expect(screen.queryByRole("combobox", { name: "Path type" })).toBeNull();
});
