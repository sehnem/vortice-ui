// SPDX-License-Identifier: AGPL-3.0-or-later
import { Badge, Button, Card, Group, Stack, Switch, Tabs, Text, Title } from "@mantine/core";
import { useState } from "react";
import { ProcessingFields, processingCaption } from "./ProcessingFields";
import { type FormContext, object, resolveSchema, type Schema, type Value } from "./SchemaForm";

const testHelp: Record<string, string> = {
  detection_limit: "Analyzer noise and flux detection-limit settings.",
  absolute_limits: "Configured limits for individual measurements.",
  spikes: "Spike detection method and thresholds.",
  attack_angle: "Minimum and maximum sonic angle of attack.",
  non_steady_wind: "Relative non-steady wind threshold.",
  skewness_kurtosis: "Hard and soft bounds for distribution moments.",
  amplitude_resolution: "Histogram resolution and empty-bin threshold.",
  dropouts: "Central and extreme histogram-bin thresholds.",
  discontinuities: "Hard and soft discontinuity thresholds by measurement.",
  timelag: "Expected time lags and hard/soft thresholds.",
  kurtosis_index: "Kurtosis of first differences, excluding repeated values.",
  longest_gap: "Longest consecutive run of missing samples.",
  repeated_values: "Samples equal to their preceding value.",
};
const testOrder = [
  "absolute_limits",
  "spikes",
  "attack_angle",
  "non_steady_wind",
  "skewness_kurtosis",
  "amplitude_resolution",
  "dropouts",
  "discontinuities",
  "timelag",
  "kurtosis_index",
  "longest_gap",
  "repeated_values",
];
function TestCard({
  name,
  path,
  raw,
  value,
  context,
  onChange,
}: {
  name: string;
  path: string;
  raw: Schema;
  value: Value | undefined;
  context: FormContext;
  onChange: (value: Value) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const current = object(value);
  const enabled = current.enabled === true;
  const title = processingCaption(name);
  return (
    <Card
      withBorder
      className="quality-test"
      data-testid={`qc-test-${name}`}
      data-expanded={expanded || undefined}
    >
      <Group justify="space-between" wrap="nowrap" align="start">
        <div>
          <Text fw={600} size="sm">
            {title}
          </Text>
          <Text size="xs" c="dimmed" mt={4}>
            {testHelp[name] ?? resolveSchema(raw, context).description}
          </Text>
        </div>
        <Switch
          aria-label={`Enable ${title}`}
          checked={enabled}
          label={enabled ? "Enabled" : "Disabled"}
          onChange={(event) => {
            const checked = event.currentTarget.checked;
            onChange({ ...current, enabled: checked });
            if (checked) setExpanded(true);
          }}
        />
      </Group>
      <Button
        variant="subtle"
        size="compact-xs"
        aria-expanded={expanded}
        aria-label={`${expanded ? "Hide" : "Show"} ${title} settings`}
        onClick={() => setExpanded((v) => !v)}
      >
        {expanded ? "Hide settings" : "Settings"}
      </Button>
      {expanded && (
        <div className="quality-test-settings">
          {!enabled && (
            <Text size="xs" c="dimmed" mb="sm">
              Enable this test to edit its settings. Configured values are retained while it is
              disabled.
            </Text>
          )}
          <fieldset disabled={!enabled} inert={!enabled}>
            <legend className="sr-only">{title} settings</legend>
            <ProcessingFields
              raw={raw}
              value={value}
              path={path}
              context={context}
              omit={["enabled"]}
              onChange={onChange}
            />
          </fieldset>
        </div>
      )}
    </Card>
  );
}
export function QualityEditor({
  context,
  onChange,
}: {
  context: FormContext;
  onChange: (value: Record<string, Value>) => void;
}) {
  const qc = object(context.values.qc),
    tests = object(qc.tests);
  const raw = resolveSchema(context.schema.properties?.qc ?? {}, context);
  const testSchema = resolveSchema(raw.properties?.tests ?? {}, context);
  const entries = Object.entries(testSchema.properties ?? {}).sort(
    ([a], [b]) =>
      (testOrder.includes(a) ? testOrder.indexOf(a) : testOrder.length) -
      (testOrder.includes(b) ? testOrder.indexOf(b) : testOrder.length),
  );
  const enabled = entries.filter(([key]) => object(tests[key]).enabled === true).length;
  const changeQc = (key: string, value: Value) =>
    onChange({ ...context.values, qc: { ...qc, [key]: value } });
  const changeTest = (key: string, value: Value) => changeQc("tests", { ...tests, [key]: value });
  const filters = resolveSchema(context.schema.properties?.filters ?? {}, context);
  const processing = object(context.values.processing);
  const resolveSchemaRoot = resolveSchema(context.schema.properties?.processing ?? {}, context);
  return (
    <Stack gap="md">
      <Tabs defaultValue="tests" keepMounted={false}>
        <Tabs.List>
          <Tabs.Tab
            value="tests"
            rightSection={
              <Badge size="xs" variant="light">
                {enabled}/{entries.length}
              </Badge>
            }
          >
            Quality tests
          </Tabs.Tab>
          <Tabs.Tab value="filters">Record filters</Tabs.Tab>
          <Tabs.Tab value="uncertainty">Uncertainty</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="tests" pt="md">
          <Stack gap="md">
            <Card withBorder>
              <ProcessingFields
                raw={raw.properties?.scheme ?? {}}
                value={qc.scheme}
                path="qc.scheme"
                context={context}
                onChange={(value) => changeQc("scheme", value)}
              />
            </Card>
            <Group justify="space-between">
              <Title order={3} size="h4">
                Quality tests
              </Title>
              <Text size="sm" c="dimmed">
                {enabled} of {entries.length} tests enabled
              </Text>
            </Group>
            <div className="quality-tests">
              {entries.map(([key, raw]) => (
                <TestCard
                  key={key}
                  name={key}
                  path={`qc.tests.${key}`}
                  raw={raw}
                  value={tests[key]}
                  context={context}
                  onChange={(value) => changeTest(key, value)}
                />
              ))}
            </div>
          </Stack>
        </Tabs.Panel>
        <Tabs.Panel value="filters" pt="md">
          <Card withBorder>
            <Title order={3} size="h4" mb="sm">
              Record filters
            </Title>
            <Text size="sm" c="dimmed" mb="md">
              Review measurement thresholds and excluded wind-direction sectors.
            </Text>
            <ProcessingFields
              raw={filters}
              value={context.values.filters}
              path="filters"
              context={context}
              onChange={(filters) => onChange({ ...context.values, filters })}
            />
          </Card>
        </Tabs.Panel>
        <Tabs.Panel value="uncertainty" pt="md">
          <Stack gap="md">
            <Card withBorder>
              <Title order={3} size="h4" mb="md">
                Random uncertainty
              </Title>
              <ProcessingFields
                raw={resolveSchemaRoot.properties?.random_uncertainty ?? {}}
                value={processing.random_uncertainty}
                path="processing.random_uncertainty"
                context={context}
                onChange={(value) =>
                  onChange({
                    ...context.values,
                    processing: { ...processing, random_uncertainty: value },
                  })
                }
              />
            </Card>
            <TestCard
              name="detection_limit"
              path="qc.detection_limit"
              raw={raw.properties?.detection_limit ?? {}}
              value={qc.detection_limit}
              context={context}
              onChange={(value) => changeQc("detection_limit", value)}
            />
          </Stack>
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}
