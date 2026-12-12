// SPDX-License-Identifier: AGPL-3.0-or-later
import { Alert, Autocomplete, Button, Group, Select, Stack, Text } from "@mantine/core";
import { useState } from "react";
import type { ColumnEvidence } from "../configuration/columnMapping";
import { roleLabel } from "../configuration/measurementNames";
import type { FormContext } from "../configuration/SchemaForm";
import {
  availableSensorColumn,
  bindSensorColumn,
  NO_UNITS,
  type SensorMeasurement,
  sensorMappingIssue,
} from "../configuration/sensorMapping";
import { unitsFor } from "../configuration/unitChoices";

export function SetupAssignments({
  context,
  rows,
  at,
  stream,
  position,
  evidence,
  safeUnits,
  disabled,
  onChange,
}: {
  context: FormContext;
  rows: SensorMeasurement[];
  at: string;
  stream: string;
  position: string;
  evidence: Record<string, ColumnEvidence>;
  safeUnits: boolean;
  disabled: boolean;
  onChange: (rows: SensorMeasurement[]) => void;
}) {
  const [searching, setSearching] = useState<string | null>(null);
  const update = (key: string, patch: Partial<SensorMeasurement>) =>
    onChange(
      rows.map((row) => {
        if (row.key !== key) return row;
        const next = { ...row, ...patch };
        const choices = unitsFor(context.schema, {
          role: next.role,
          quantity: next.quantity,
        }).choices;
        if (!next.units && next.unitSource === "Choose units" && choices.length === 1) {
          next.units = choices[0] || "";
          next.unitSource = "Suggested default";
        }
        return next;
      }),
    );
  const roles = context.schema["x-catalogs"]?.roles;
  const extraRoles = (Array.isArray(roles) ? roles.map(String) : []).map((value) => ({
    value,
    label: roleLabel(value),
  }));
  const issue = sensorMappingIssue(rows, context, evidence);
  return (
    <Stack gap="md">
      <Text size="sm" c="dimmed">
        Review the suggested columns and recorded units. Declared file units and saved mappings take
        priority.
      </Text>
      {!safeUnits && (
        <Alert color="orange">
          Header review is incomplete. Resolve unreadable files before confirming this sensor.
        </Alert>
      )}
      <div className="setup-map-head">
        <span>Measurement</span>
        <span>Source column</span>
        <span>Recorded units</span>
      </div>
      {rows.map((row) => {
        const name =
          row.role === "gas"
            ? { co2: "CO₂", h2o: "H₂O", ch4: "CH₄", n2o: "N₂O" }[row.species] || "Gas"
            : roleLabel(row.role);
        const choices = unitsFor(context.schema, { role: row.role, quantity: row.quantity });
        return (
          <div className="setup-map-row" key={row.key}>
            <div className="setup-map-measurement">
              {row.key.startsWith("extra-") ? (
                <Select
                  label="Measurement"
                  data={extraRoles}
                  value={row.role || null}
                  searchable
                  onChange={(v) =>
                    update(row.key, { role: v || "", units: "", quantity: "", species: "" })
                  }
                />
              ) : (
                <Text size="sm" fw={500}>
                  {name}
                </Text>
              )}
              {row.role === "gas" && !row.species && (
                <Select
                  label="Gas species"
                  data={["co2", "h2o", "ch4", "n2o"]}
                  value={row.species || null}
                  onChange={(v) => update(row.key, { species: v || "" })}
                />
              )}
              {(row.role === "gas" || row.key.startsWith("extra-")) && (
                <Button
                  variant="subtle"
                  color="gray"
                  size="compact-xs"
                  disabled={disabled}
                  onClick={() => onChange(rows.filter((r) => r.key !== row.key))}
                  aria-label={`Remove ${name}`}
                >
                  Remove
                </Button>
              )}
            </div>
            <Select
              label="Source column"
              aria-label={`Column for ${name}`}
              searchable
              clearable
              disabled={disabled}
              data={(context.columns[stream] || []).filter(
                (c) =>
                  availableSensorColumn(context, at, stream, position, c) &&
                  (c === row.column ||
                    !rows.some((other) => other.key !== row.key && other.column === c)),
              )}
              value={row.column || null}
              placeholder="Choose column"
              onChange={(v) =>
                update(
                  row.key,
                  bindSensorColumn(row, v || "", context, at, stream, evidence[v || ""], safeUnits),
                )
              }
            />
            {row.role === "diagnostic" ? (
              <div>
                <Text size="sm">—</Text>
                <Text size="xs" c="dimmed">
                  {NO_UNITS}
                </Text>
              </div>
            ) : choices.choices.length === 1 && row.units === choices.choices[0] ? (
              <div>
                <Text size="sm">{row.units || choices.choices[0]}</Text>
                <Text size="xs" c="dimmed">
                  {row.unitSource}
                </Text>
              </div>
            ) : (
              <Autocomplete
                label="Recorded units"
                aria-label={`Units for ${name}`}
                data={choices.choices}
                value={row.units}
                disabled={disabled}
                description={row.unitSource}
                inputWrapperOrder={["label", "input", "description", "error"]}
                onFocus={() => setSearching(null)}
                onClick={() => setSearching(null)}
                filter={({ options, search }) => {
                  const matches = options.filter(
                    (option) =>
                      "label" in option &&
                      option.label.toLowerCase().includes(search.toLowerCase()),
                  );
                  return searching === row.key && matches.length ? matches : options;
                }}
                onChange={(v) => {
                  setSearching(row.key);
                  update(row.key, { units: v, unitSource: "Chosen units" });
                }}
              />
            )}
            {row.role === "gas" &&
              (!row.quantity ||
                !row.suggestedUnits ||
                (row.unitSource === "File header" && row.quantity !== "molar_density")) && (
                <Select
                  className="setup-map-quantity"
                  label={`Quantity for ${name}`}
                  description="Distinguish wet mole fractions from dry mixing ratios."
                  data={[
                    { value: "molar_density", label: "Density" },
                    { value: "mole_fraction", label: "Wet mole fraction" },
                    { value: "mixing_ratio", label: "Dry mixing ratio" },
                  ]}
                  value={row.quantity || null}
                  allowDeselect={false}
                  onChange={(v) =>
                    update(row.key, {
                      quantity: v || "",
                      units: "",
                      suggestedUnits: "",
                      unitSource: "Choose units",
                    })
                  }
                />
              )}
          </div>
        );
      })}
      {issue && (
        <Text role="status" size="sm" c="dimmed">
          {issue}
        </Text>
      )}
      <Group>
        <Button
          variant="subtle"
          disabled={disabled}
          onClick={() =>
            onChange([
              ...rows,
              {
                key: `extra-${Date.now()}`,
                role: "",
                species: "",
                quantity: "",
                units: "",
                suggestedUnits: "",
                column: "",
                unitSource: "Choose units",
              },
            ])
          }
        >
          Add another measurement
        </Button>
      </Group>
    </Stack>
  );
}
