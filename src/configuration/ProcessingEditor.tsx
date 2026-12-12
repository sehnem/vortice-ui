// SPDX-License-Identifier: AGPL-3.0-or-later
// Presentation groups only. Values, choices and validation belong to Vortice.
import {
  Autocomplete,
  Badge,
  Card,
  Group,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { useState } from "react";
import { Hint } from "../ui";
import { BiometEditor } from "./BiometEditor";
import { ProcessingFields } from "./ProcessingFields";
import { QualityEditor } from "./QualityEditor";
import {
  Field,
  type FormContext,
  label,
  object,
  prose,
  resolveSchema,
  type Value,
} from "./SchemaForm";

type Entry = string | { path: string; only: string[] };
interface Section {
  id: string;
  title: string;
  help: string;
  paths: readonly Entry[];
  /** Further titled blocks of settings that most people leave alone. */
  blocks?: readonly { title: string; paths: readonly Entry[] }[];
}
const groups: readonly Section[] = [
  {
    id: "inputs",
    title: "Periods and inputs",
    help: "Which stretch of data to process, and how long each flux period is. Dates are period starts in the clock the data was recorded in; leave a date empty to use all the data.",
    paths: ["periods", "processing.averaging", "processing.max_missing_pct"],
  },
  {
    id: "flux",
    title: "Flux calculations",
    help: "The methods that turn the fast data into fluxes and correct them. The starting values suit most sites.",
    paths: [
      "processing.rotation",
      "processing.detrending",
      "processing.timelag",
      "processing.sonic",
      "processing.wpl",
      "spectral",
      "processing.storage",
    ],
  },
  {
    id: "quality",
    title: "Quality control",
    help: "Which tests flag a period, which records are dropped, and how uncertain each flux is. Open a test's settings to see its thresholds.",
    paths: ["qc", "filters", "processing.random_uncertainty"],
  },
  {
    id: "site",
    title: "Site and ancillary",
    help: "Where air temperature and pressure come from, how rough the surface is, and which footprint model to use. Crop heights are set under Station settings → Crop and canopy.",
    paths: ["processing.ambient", "processing.roughness", "processing.footprint"],
  },
  {
    id: "biomet",
    title: "Low frequency data",
    help: "Which slow meteorological measurements go with the fluxes, and how much of each period they must cover.",
    paths: ["biomet"],
  },
  {
    id: "output",
    title: "Output",
    help: "Which tables are written and in which file formats.",
    paths: [{ path: "output", only: ["formats", "tables"] }],
  },
  {
    id: "advanced",
    title: "Advanced",
    help: "Settings most people never change, grouped by what they affect. Their starting values are the usual choice.",
    paths: [],
    blocks: [
      {
        title: "Input handling",
        paths: [
          "processing.missing_samples",
          "processing.duplicates",
          "processing.boundary_periods",
        ],
      },
      { title: "Corrections", paths: ["processing.drift", "processing.fast_temperature"] },
      { title: "Ancillary series", paths: ["processing.series"] },
      { title: "Output files", paths: [{ path: "output", only: ["missing", "path"] }] },
      {
        title: "Calculation",
        paths: ["processing.numerics", "processing.clock", "processing.logbook"],
      },
      { title: "Several systems", paths: ["systems"] },
    ],
  },
];
const captions: Record<string, string> = {
  averaging: "Averaging interval",
  systems: "Settings for individual EC systems",
  max_missing_pct: "Maximum missing samples (%)",
  missing_samples: "Count missing samples against",
  boundary_periods: "Periods crossing a deployment boundary",
  duplicates: "Duplicate sample slots",
  sonic: "Sonic corrections",
  timelag: "Time lag",
  wpl: "Density correction (WPL)",
  fast_temperature: "Fast temperature",
  random_uncertainty: "Random uncertainty",
  series: "Ancillary interpolation",
  roughness: "Surface roughness",
  ambient: "Ambient sources",
  qc: "Quality control",
  numerics: "Arithmetic",
  clock: "Clock corrections",
  logbook: "Station log intervals",
  drift: "Analyzer drift",
  storage: "Storage flux",
  missing: "CSV missing-value text",
};
export function ProcessingEditor({
  context,
  onChange,
}: {
  context: FormContext;
  onChange: (v: Record<string, Value>) => void;
}) {
  const [section, setSection] = useState("inputs");
  const current = groups.find((g) => g.id === section) ?? (groups[0] as Section);
  const processing = object(context.values.processing);
  const update = (path: string, value: Value) => {
    const [head, child] = path.split(".");
    if (head)
      onChange(
        child
          ? { ...context.values, [head]: { ...object(context.values[head]), [child]: value } }
          : { ...context.values, [head]: value },
      );
  };
  function setting(entry: Entry) {
    const path = typeof entry === "string" ? entry : entry.path;
    const only = typeof entry === "string" ? undefined : entry.only;
    const parts = path.split(".");
    let raw = context.schema;
    let value: Value | undefined = context.values;
    for (const part of parts) {
      raw = resolveSchema(raw, context).properties?.[part] ?? {};
      value = object(value)[part];
    }
    const schema = resolveSchema(raw, context);
    const name = parts.at(-1) ?? path;
    // A card with one setting: its title names the setting, so the field's own label is
    // visually hidden, and its description is shown once, beside the input.
    const leaf = path === "processing.averaging" || !(schema.properties && value != null);
    const heading = only
      ? only.includes("formats")
        ? "Tables and file formats"
        : "Folder and missing values"
      : (captions[name] ?? label(name));
    const omit = only ? Object.keys(schema.properties ?? {}).filter((k) => !only.includes(k)) : [];
    return (
      <Card
        withBorder
        padding="lg"
        key={only ? `${path}:${only.join(",")}` : path}
        data-testid={`setting-${path}`}
        className={leaf ? "setting-leaf" : undefined}
        data-wide={path === "systems" || path === "output" || undefined}
      >
        <Group justify="space-between" align="center" mb="md" wrap="nowrap">
          <Title order={3} size="h4">
            {heading}
          </Title>
          {schema.description && <Hint label={heading}>{prose(schema.description)}</Hint>}
        </Group>
        {path === "processing.averaging" ? (
          <Autocomplete
            label="Averaging interval"
            data={[
              ...new Set(
                ["5 min", "10 min", "15 min", "30 min", "1 h", String(value ?? "")].filter(Boolean),
              ),
            ]}
            value={String(value ?? "")}
            onChange={(v) => update(path, v)}
            description="Select an interval or enter a supported duration."
            data-testid={path}
          />
        ) : (
          <ProcessingFields
            raw={raw}
            value={value}
            path={path}
            context={context}
            collapseNested
            omit={omit}
            onChange={(value) => update(path, value)}
          />
        )}
        {path === "processing.footprint" && (
          <Text size="xs" c="dimmed" mt="sm">
            After a run, Process data → View footprint shows how big it is and which way it points.
          </Text>
        )}
      </Card>
    );
  }
  return (
    <div className="processing-layout">
      <nav className="processing-nav" aria-label="Processing sections">
        <Text className="eyebrow" px="sm" mb="xs">
          Processing setup
        </Text>
        {groups.map((group) => (
          <UnstyledButton
            key={group.id}
            className="station-nav-item"
            data-active={section === group.id || undefined}
            aria-current={section === group.id ? "page" : undefined}
            onClick={() => {
              setSection(group.id);
            }}
          >
            <span>{group.title}</span>
          </UnstyledButton>
        ))}
        <Text size="xs" c="dimmed" p="sm">
          Saved settings are used when checking and starting a run.
        </Text>
      </nav>
      <Stack className="processing-content" gap="md">
        <div>
          <Group justify="space-between">
            <Title order={2} size="h3">
              {current.title}
            </Title>
            <Badge variant="light" color="gray">
              {String(processing.averaging ?? "—")}
            </Badge>
          </Group>
          <Text c="dimmed" size="sm" mt={6}>
            {current.help}
          </Text>
        </div>
        {section === "quality" ? (
          <QualityEditor context={context} onChange={onChange} />
        ) : section === "biomet" ? (
          <BiometEditor context={context} onChange={(v) => update("biomet", v)} />
        ) : (
          <>
            {current.paths.length > 0 && (
              <div className="processing-panels">{current.paths.map(setting)}</div>
            )}
            {current.blocks?.map((block) => (
              <Stack key={block.title} gap="sm">
                <Title order={3} size="h5" c="dimmed">
                  {block.title}
                </Title>
                <div className="processing-panels">{block.paths.map(setting)}</div>
              </Stack>
            ))}
          </>
        )}
        {section === "advanced" && (
          <details className="schema-section">
            <summary>Complete configuration</summary>
            <Stack p="md">
              {Object.entries(context.schema.properties ?? {})
                .filter(([key]) => !["schema_version", "kind", "station", "resolved"].includes(key))
                .map(([key, raw]) => (
                  <Field
                    key={key}
                    raw={raw}
                    value={context.values[key]}
                    name={key}
                    path={key}
                    context={context}
                    required
                    onChange={(v) => update(key, v)}
                  />
                ))}
            </Stack>
          </details>
        )}
      </Stack>
    </div>
  );
}
