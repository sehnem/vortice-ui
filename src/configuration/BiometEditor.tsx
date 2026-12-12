// SPDX-License-Identifier: AGPL-3.0-or-later
import { Alert, Card, Select, Stack, Text } from "@mantine/core";
import { t } from "../i18n";
import { roleLabel } from "./measurementNames";
import { Field, type FormContext, label, object, type Value } from "./SchemaForm";

export function BiometEditor({
  context,
  onChange,
}: {
  context: FormContext;
  onChange: (value: Value) => void;
}) {
  const value = object(context.values.biomet);
  const sources = object(value.sources);
  const prefix = "biomet.sources.";
  const catalogKeys = Object.keys(context.references ?? {})
    .filter((key) => key.startsWith(prefix))
    .map((key) => key.slice(prefix.length));
  const aliases = catalogKeys.map((key) => context.references?.[`biomet.alias.${key}`]?.[0] ?? key);
  const keys = [
    ...new Set([...catalogKeys, ...Object.keys(sources).filter((key) => !aliases.includes(key))]),
  ];
  return (
    <Stack gap="lg">
      <Text size="sm" c="dimmed">
        {t("low.processingHelp")}
      </Text>
      <Field
        raw={context.schema.$defs?.Biomet?.properties?.min_coverage_pct ?? {}}
        name="min_coverage_pct"
        path="biomet.min_coverage_pct"
        value={value.min_coverage_pct}
        context={context}
        onChange={(coverage) => onChange({ ...value, min_coverage_pct: coverage })}
      />
      <Text size="sm" c="dimmed">
        {t("low.coverageHelp")}
      </Text>
      {!keys.length && <Alert color="gray">{t("low.noMappings")}</Alert>}
      {keys.map((key) => {
        const alias = context.references?.[`biomet.alias.${key}`]?.[0] ?? key;
        const storedKey = key in sources ? key : alias in sources ? alias : key;
        const current = Array.isArray(sources[storedKey]) ? sources[storedKey].map(String) : [];
        const choices = [
          ...new Set([...(context.references?.[`${prefix}${key}`] ?? []), ...current]),
        ];
        return (
          <Card key={key} withBorder padding="md">
            <Select
              label={t("low.preferred", {
                role: context.references?.[`biomet.role.${key}`]?.[0]
                  ? roleLabel(context.references[`biomet.role.${key}`]?.[0] ?? key)
                  : label(key),
              })}
              description={t("low.sourceHelp")}
              data={choices.map((id) => ({
                value: id,
                label: context.references?.[`biomet.label.${id}`]?.[0] ?? id,
              }))}
              value={current[0] ?? null}
              placeholder={t("low.defaultSource", { id: choices[0] ?? "—" })}
              searchable
              clearable
              allowDeselect={false}
              onChange={(id) => {
                const next = { ...sources };
                if (id) next[storedKey] = [id, ...current.filter((old) => old !== id)];
                else {
                  delete next[key];
                  delete next[alias];
                }
                onChange({ ...value, sources: next });
              }}
            />
          </Card>
        );
      })}
      <details className="sensor-advanced">
        <summary>{t("low.advanced")}</summary>
        <Stack mt="md">
          <Field
            raw={context.schema.properties?.biomet ?? {}}
            name="biomet"
            path="biomet"
            value={value}
            context={context}
            onChange={onChange}
          />
        </Stack>
      </details>
    </Stack>
  );
}
