// SPDX-License-Identifier: AGPL-3.0-or-later
import { MultiSelect, NumberInput, Select, Text } from "@mantine/core";
import { Hinted } from "../ui";
import { PriorityList } from "./PriorityList";
import {
  Field,
  type FormContext,
  label,
  object,
  prose,
  resolveSchema,
  type Schema,
  type Value,
} from "./SchemaForm";

const captions: Record<string, string> = {
  absolute_limits: "Absolute limits",
  spikes: "Spikes",
  attack_angle: "Angle of attack",
  non_steady_wind: "Non-steady wind",
  skewness_kurtosis: "Skewness and kurtosis",
  amplitude_resolution: "Amplitude resolution",
  dropouts: "Dropouts",
  discontinuities: "Discontinuities",
  timelag: "Time lag",
  kurtosis_index: "Kurtosis index",
  longest_gap: "Longest gap",
  repeated_values: "Repeated values",
  detection_limit: "Flux detection limit",
  random_uncertainty: "Random uncertainty",
  threshold_sd: "Standard-deviation thresholds",
  hard: "Hard flag thresholds",
  soft: "Soft flag thresholds",
  hard_flag_pct: "Hard flag threshold",
  soft_flag_pct: "Soft flag threshold",
  hard_flag_s: "Hard flag threshold",
  hard_flag: "Hard flag threshold",
  hard_flag_relative: "Relative hard flag threshold",
  filter: "Filter flagged samples",
  feed_flags: "Include in quality flags",
  max_consecutive: "Maximum consecutive samples",
  mad_threshold: "MAD threshold",
  range_sd: "Range in standard deviations",
  bins: "Number of bins",
  hard_flag_empty_bins_pct: "Empty bins for a hard flag",
  extreme_bins_pct: "Extreme bins",
  hard_flag_central_pct: "Central-bin hard flag threshold",
  hard_flag_extreme_pct: "Extreme-bin hard flag threshold",
  expected_s: "Expected time lags",
  noise_lags_s: "Noise lag range",
  fit_lags: "Autocovariance lags to fit",
  z: "Detection-limit multiplier (z)",
  u: "Horizontal wind (u)",
  uv: "Horizontal wind (u, v)",
  w: "Vertical wind (w)",
  ts: "Sonic temperature",
  co2: "CO₂",
  h2o: "H₂O",
  ch4: "CH₄",
  n2o: "N₂O",
  min: "Minimum",
  max: "Maximum",
  min_deg: "Minimum angle",
  max_deg: "Maximum angle",
  skewness_min: "Minimum skewness",
  skewness_max: "Maximum skewness",
  kurtosis_min: "Minimum kurtosis",
  kurtosis_max: "Maximum kurtosis",
  max_lag_s: "Maximum lag",
  integral_time_scale: "Integral time scale",
  records: "Record filters",
  wind_direction: "Wind-direction exclusions",
  exclude: "Excluded sectors",
  formats: "File formats",
  tables: "Additional tables",
  missing: "CSV missing-value text",
  planar_fit: "Planar-fit settings",
  low_snr: "Low signal-to-noise settings",
  optimization: "Lag optimization",
  time_constant_s: "Time constant",
  in_situ: "In-situ correction",
  ogive: "Ogive settings",
  by_crop: "Crop-specific settings",
  temperature: "Air temperature",
  pressure: "Air pressure",
  correct_ghg_block_average: "Correct LI-7550 block averaging",
  correct_ghg_zero_order_hold: "Correct zero-order hold",
};
const choices: Record<string, string> = {
  none: "None",
  auto: "Automatic",
  double: "Double rotation",
  triple: "Triple rotation",
  planar_fit: "Planar fit",
  planar_fit_no_bias: "Planar fit without bias",
  block_average: "Block average",
  linear: "Linear",
  running_mean: "Running mean",
  covariance_max: "Maximum covariance",
  nominal: "Nominal",
  optimization: "Optimization",
  point_by_point: "Point by point",
  mauder_foken_04: "Mauder & Foken (2004)",
  foken_03: "Foken (2003)",
  goeckede_06: "Göckede et al. (2006)",
  vitale_20: "Vitale et al. (2020)",
  vickers_mahrt_97: "Vickers & Mahrt (1997)",
  mauder_13: "Mauder et al. (2013)",
  finkelstein_sims_01: "Finkelstein & Sims (2001)",
  mann_lenschow_94: "Mann & Lenschow (1994)",
  mahrt_98: "Mahrt (1998)",
  van_dijk_04: "Van Dijk et al. (2004)",
  schotanus_83: "Schotanus et al. (1983)",
  nakai_06: "Nakai et al. (2006)",
  nakai_12: "Nakai & Shimoyama (2012)",
  cross_e: "1/e crossing",
  cross_0: "Zero crossing",
  full_integral: "Full integral",
  parquet: "Parquet",
  csv: "CSV",
  fluxnet: "FLUXNET",
  qc_tests: "Quality tests",
  flux_levels: "Flux levels",
  user_variables: "User variables",
  biomet: "Meteorological data",
  statistics: "Statistics",
  spectra: "Spectra",
};
export function processingCaption(name: string, schema?: Schema): string {
  const unit = schema?.["x-unit"];
  return `${captions[name] ?? label(name)}${unit ? ` (${unit === "degree" ? "°" : unit})` : ""}`;
}
export function ProcessingFields({
  raw,
  value,
  path,
  context,
  onChange,
  omit = [],
  collapseNested = false,
}: {
  raw: Schema;
  value: Value | undefined;
  path: string;
  context: FormContext;
  onChange: (value: Value) => void;
  omit?: string[];
  collapseNested?: boolean;
}) {
  const schema = resolveSchema(raw, context);
  const name = path.split(".").at(-1) ?? path;
  const title = processingCaption(name, schema);
  if (schema.properties && value != null) {
    return (
      <div className="processing-fields">
        {Object.entries(schema.properties)
          .filter(([key]) => !omit.includes(key))
          .sort(([a, ra], [b, rb]) => {
            if (path === "periods")
              return ["start", "end"].indexOf(a) - ["start", "end"].indexOf(b);
            const rank = (key: string, raw: Schema) =>
              key === "method"
                ? 0
                : key === "enabled"
                  ? 1
                  : ["object", "array"].includes(resolveSchema(raw, context).type ?? "")
                    ? 3
                    : 2;
            return rank(a, ra) - rank(b, rb);
          })
          .map(([key, child]) => {
            const resolved = resolveSchema(child, context);
            const nested = !!resolved.properties && object(value)[key] != null;
            const wide = nested || resolved.type === "object" || resolved.type === "array";
            if (nested && collapseNested && Object.keys(resolved.properties ?? {}).length > 2) {
              return (
                <details key={key} className="processing-field-group processing-nested" data-wide>
                  <summary className="processing-summary">
                    {processingCaption(key, resolved)}
                  </summary>
                  <ProcessingFields
                    raw={child}
                    value={object(value)[key]}
                    path={`${path}.${key}`}
                    context={context}
                    collapseNested
                    onChange={(next) => onChange({ ...object(value), [key]: next })}
                  />
                </details>
              );
            }
            return (
              <div
                key={key}
                className={nested ? "processing-field-group" : undefined}
                data-wide={wide || undefined}
              >
                {nested && (
                  <Text size="sm" fw={600} mb="sm">
                    {processingCaption(key, resolved)}
                  </Text>
                )}
                <ProcessingFields
                  raw={child}
                  value={object(value)[key]}
                  path={`${path}.${key}`}
                  context={context}
                  collapseNested={collapseNested}
                  onChange={(next) => onChange({ ...object(value), [key]: next })}
                />
              </div>
            );
          })}
      </div>
    );
  }
  if (
    schema.prefixItems?.length === 2 &&
    Array.isArray(value) &&
    value.length === 2 &&
    schema.prefixItems.every((item) => item.type === "number" || item.type === "integer")
  ) {
    return (
      <div className="processing-fixed-range">
        <Hinted hint={prose(schema.description)} label={title}>
          <Text size="sm" fw={500}>
            {title}
          </Text>
        </Hinted>
        <div className="processing-fields">
          {(["lower", "upper"] as const).map((bound, index) => {
            const item = schema.prefixItems?.[index] ?? {};
            const current = value[index];
            return (
              <NumberInput
                key={bound}
                label={index ? "Upper bound" : "Lower bound"}
                data-testid={`${path}.${index}`}
                value={typeof current === "number" || typeof current === "string" ? current : ""}
                min={item.minimum}
                max={item.maximum}
                allowDecimal={item.type !== "integer"}
                onChange={(next) =>
                  onChange(value.map((old, i) => (i === index ? (next === "" ? null : next) : old)))
                }
              />
            );
          })}
        </div>
      </div>
    );
  }
  const item = schema.items ? resolveSchema(schema.items, context) : undefined;
  if (path.startsWith("output.") && Array.isArray(value) && item?.enum) {
    const options = [...new Set([...item.enum.map(String), ...value.map(String)])];
    return (
      <Hinted hint={prose(schema.description)} label={title}>
        <MultiSelect
          label={title}
          searchable
          clearable
          data={options.map((value) => ({ value, label: choices[value] ?? label(value) }))}
          value={value.map(String)}
          onChange={onChange}
          data-testid={path}
        />
      </Hinted>
    );
  }
  if (path.startsWith("processing.ambient.") && Array.isArray(value) && item?.enum) {
    return (
      <Hinted hint={prose(schema.description)} label={title}>
        <PriorityList
          label={title}
          options={item.enum.map(String)}
          value={value.map(String)}
          onChange={onChange}
        />
      </Hinted>
    );
  }
  if (schema.enum) {
    return (
      <Hinted
        hint={prose(schema.description)}
        label={name === "scheme" ? "Quality flag scheme" : title}
      >
        <Select
          label={name === "scheme" ? "Quality flag scheme" : title}
          data={schema.enum
            .map(String)
            .map((value) => ({ value, label: choices[value] ?? label(value) }))}
          value={value == null ? null : String(value)}
          allowDeselect={false}
          searchable
          clearable={raw.anyOf?.some((item) => item.type === "null")}
          data-testid={path}
          filter={({ options, search }) =>
            options.filter(
              (option) =>
                "label" in option &&
                `${option.label} ${option.value}`.toLowerCase().includes(search.toLowerCase()),
            )
          }
          renderOption={({ option }) => (
            <span data-option-value={option.value}>{option.label}</span>
          )}
          onChange={(next) => onChange(next)}
        />
      </Hinted>
    );
  }
  return (
    <Field
      raw={raw}
      value={value}
      name={name}
      path={path}
      caption={title}
      context={context}
      onChange={onChange}
    />
  );
}
