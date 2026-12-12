// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  Alert,
  Badge,
  Button,
  Card,
  Group,
  Loader,
  Pagination,
  Stack,
  Table,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { useEffect, useMemo, useState } from "react";
import { type AncillarySeries, call, errorMessage, type Observations } from "../engine";
import { t } from "../i18n";
import { AncillaryDialog } from "./AncillaryDialog";
import { type AncillaryProject, quantityLabels, seriesUnit } from "./ancillaryState";
import { InterpolationPanel } from "./InterpolationPanel";
import { type FormContext, object } from "./SchemaForm";
import { type RecordValue, records, text } from "./stationState";

export type { AncillaryProject } from "./ancillaryState";

export function AncillaryEditor({
  project,
  context,
  disabled,
  onChange,
  quantities,
}: {
  project?: AncillaryProject;
  context: FormContext;
  disabled: boolean;
  onChange: (values: RecordValue) => void;
  quantities?: AncillarySeries["quantity"][];
}) {
  return project ? (
    <Workspace
      project={project}
      context={{
        ...context,
        timezone: text(object(context.values.site).timezone) || context.timezone,
      }}
      disabled={disabled}
      onChange={onChange}
      quantities={quantities}
    />
  ) : (
    <Text>{t("anc.openProject")}</Text>
  );
}

function Workspace({
  project,
  context,
  disabled,
  onChange,
  quantities,
}: {
  project: AncillaryProject;
  context: FormContext;
  disabled: boolean;
  onChange: (values: RecordValue) => void;
  quantities?: AncillarySeries["quantity"][];
}) {
  const allSeries = records(context.values.series);
  const series = allSeries.filter(
    (s) => !quantities || quantities.includes(s.quantity as AncillarySeries["quantity"]),
  );
  const [selected, setSelected] = useState("");
  const active = series.find((s) => s.id === selected) ?? series[0];
  const definition = useMemo(
    () => (active ? (active as unknown as AncillarySeries) : null),
    [active],
  );
  const [editing, setEditing] = useState<{
    series?: AncillarySeries;
    mode?: "manual" | "file" | "variable";
    append?: boolean;
  } | null>(null);
  const [loaded, setLoaded] = useState<{ key: string; data: Observations } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(1);
  const ref = useMemo(
    () =>
      definition
        ? { path: project.root, station_version: project.stationVersion, series: definition }
        : null,
    [definition, project.root, project.stationVersion],
  );
  const refKey = JSON.stringify(ref);
  const data = loaded?.key === refKey ? loaded.data : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: Explicit reload checks external CSV changes.
  useEffect(() => {
    let active = true;
    setLoaded(null);
    setError(null);
    setPage(1);
    if (ref)
      call("ancillary.read", ref)
        .then((data) => {
          if (active) setLoaded({ key: refKey, data });
        })
        .catch((error) => {
          if (active) setError(errorMessage(error));
        });
    return () => {
      active = false;
    };
  }, [ref, refKey, revision]);
  const sorted = useMemo(
    () => [...(data?.points ?? [])].sort((a, b) => a.at.localeCompare(b.at)),
    [data],
  );
  const labels = quantityLabels();
  return (
    <Stack gap="lg">
      <Group justify="space-between" align="start" wrap="nowrap">
        <div style={{ flex: 1, minWidth: 0 }}>
          <Title order={2} size="h3">
            {t("station.series")}
          </Title>
          <Text size="sm" c="dimmed" mt={6}>
            {t("anc.help")}
          </Text>
        </div>
        <Button
          style={{ flexShrink: 0 }}
          disabled={disabled}
          onClick={() => setEditing({ mode: "manual" })}
        >
          {t("anc.addSeries")}
        </Button>
      </Group>
      {!series.length ? (
        <Card withBorder p="xl">
          <Stack align="start">
            <Title order={3} size="h4">
              {t(
                quantities?.includes("canopy_height") === false
                  ? "anc.startOther"
                  : "anc.startCanopy",
              )}
            </Title>
            <Text size="sm" c="dimmed">
              {t(
                quantities?.includes("canopy_height") === false
                  ? "anc.startOtherHelp"
                  : "anc.startHelp",
              )}
            </Text>
            <Group>
              <Button disabled={disabled} onClick={() => setEditing({ mode: "manual" })}>
                {t("anc.enterPoints")}
              </Button>
              <Button
                variant="default"
                disabled={disabled}
                onClick={() => setEditing({ mode: "file" })}
              >
                {t("anc.useCSV")}
              </Button>
              <Button
                variant="subtle"
                disabled={disabled}
                onClick={() => setEditing({ mode: "variable" })}
              >
                {t("anc.useVariable")}
              </Button>
            </Group>
          </Stack>
        </Card>
      ) : (
        <div className="ancillary-layout">
          <nav className="ancillary-list" aria-label={t("anc.seriesList")}>
            {series.map((record) => (
              <UnstyledButton
                key={text(record.id)}
                className={`ancillary-series-card ${record === active ? "is-active" : ""}`}
                onClick={() => setSelected(text(record.id))}
              >
                <Text size="sm" fw={600}>
                  {labels[text(record.quantity) as keyof typeof labels] ?? text(record.quantity)}
                </Text>
                <Text size="xs" ff="monospace" mt={4}>
                  {text(record.id)}
                </Text>
                <Text size="xs" c="dimmed" mt={8}>
                  {text(record.target) || "site"} ·{" "}
                  {record.file ? t("anc.pointTable") : t("anc.variableSource")}
                </Text>
              </UnstyledButton>
            ))}
          </nav>
          {definition && (
            <Stack gap="lg" className="ancillary-detail">
              <Group justify="space-between" align="start">
                <div>
                  <Title order={3} size="h4">
                    {labels[definition.quantity ?? "canopy_height"]}
                  </Title>
                  <Text size="xs" c="dimmed" mt={5}>
                    {t("anc.target", { target: definition.target ?? "site" })} ·{" "}
                    {seriesUnit(definition.quantity)}
                  </Text>
                </div>
                <Group gap="xs">
                  <Button
                    size="xs"
                    disabled={disabled || !data || !!error}
                    aria-label={t("anc.addToSeries", { id: definition.id })}
                    onClick={() => setEditing({ series: definition, mode: "manual", append: true })}
                  >
                    {t("anc.addPoint")}
                  </Button>
                  <Button
                    size="xs"
                    variant="default"
                    disabled={disabled}
                    onClick={() =>
                      setEditing({
                        series: definition,
                        mode: definition.file ? "manual" : "variable",
                      })
                    }
                  >
                    {t("anc.editObservations")}
                  </Button>
                  <Button
                    size="xs"
                    variant="subtle"
                    disabled={disabled}
                    onClick={() => setEditing({ series: definition, mode: "file" })}
                  >
                    {t("anc.editSource")}
                  </Button>
                </Group>
              </Group>
              {definition.target && definition.target !== "site" && (
                <Alert color="orange">{t("anc.positionHelp")}</Alert>
              )}
              {definition.quantity === "other" && <Alert color="gray">{t("anc.otherHelp")}</Alert>}
              {definition.variable && (
                <Alert
                  color="gray"
                  title={t("anc.measuredPriority", { variable: definition.variable })}
                >
                  {t("anc.measuredHelp")}
                </Alert>
              )}
              {error && (
                <Alert color="red" title={t("anc.fileError")}>
                  {error}
                </Alert>
              )}
              {!data && !error && <Loader size="sm" />}
              <Card withBorder p="md">
                <Group justify="space-between">
                  <Title order={4} size="sm">
                    {t("anc.observations")}
                  </Title>
                  <Group gap="xs">
                    {data && (
                      <Badge variant="light" color="gray">
                        {data.points.length === 1
                          ? t("anc.onePoint")
                          : t("anc.pointCount", { n: data.points.length })}
                      </Badge>
                    )}
                    <Button
                      size="compact-xs"
                      variant="subtle"
                      onClick={() => setRevision((n) => n + 1)}
                    >
                      {t("anc.reload")}
                    </Button>
                  </Group>
                </Group>
                {definition.file && (
                  <div className="ancillary-source-details">
                    <Text size="xs" c="dimmed" mt="sm">
                      {definition.file.startsWith("series/observations/")
                        ? t("anc.enteredTable")
                        : definition.file.split(/[\\/]/).at(-1)}
                    </Text>
                    <details>
                      <summary style={{ cursor: "pointer" }}>{t("anc.sourceDetails")}</summary>
                      <Text size="xs" ff="monospace" style={{ overflowWrap: "anywhere" }}>
                        {definition.file}
                      </Text>
                    </details>
                  </div>
                )}
                {data?.points.length ? (
                  <div className="ancillary-observations">
                    <Table verticalSpacing="sm">
                      <Table.Thead>
                        <Table.Tr>
                          {["anc.date", "anc.value", "anc.unit", "anc.note", "anc.source"].map(
                            (key) => (
                              <Table.Th key={key}>{t(key as Parameters<typeof t>[0])}</Table.Th>
                            ),
                          )}
                        </Table.Tr>
                      </Table.Thead>
                      <Table.Tbody>
                        {sorted.slice((page - 1) * 10, page * 10).map((point) => (
                          <Table.Tr key={point.at}>
                            <Table.Td ff="monospace">{point.at.replace("T", " ")}</Table.Td>
                            <Table.Td>{point.value}</Table.Td>
                            <Table.Td>
                              {point.unit === "native" ? t("anc.nativeUnit") : point.unit}
                            </Table.Td>
                            <Table.Td>{point.note || "—"}</Table.Td>
                            <Table.Td>{point.source || "—"}</Table.Td>
                          </Table.Tr>
                        ))}
                      </Table.Tbody>
                    </Table>
                    {sorted.length > 10 && (
                      <Pagination
                        value={page}
                        onChange={setPage}
                        total={Math.ceil(sorted.length / 10)}
                        size="sm"
                        mt="sm"
                      />
                    )}
                  </div>
                ) : (
                  data && (
                    <Text size="sm" c="dimmed" mt="md">
                      {t("anc.noPoints")}
                    </Text>
                  )
                )}
              </Card>
              {ref && (
                <InterpolationPanel
                  key={definition.id}
                  reference={ref}
                  project={project}
                  context={context}
                  data={data}
                  disabled={disabled}
                  onChange={onChange}
                />
              )}
            </Stack>
          )}
        </div>
      )}
      {editing && (
        <AncillaryDialog
          quantities={quantities}
          key={`${editing.series?.id ?? "new"}:${editing.append ? "append" : "edit"}`}
          append={editing.append}
          initialData={editing.series?.id === definition?.id ? data : null}
          onChooseExisting={(record) => {
            setSelected(record.id);
            setEditing({ series: record, mode: "manual", append: true });
          }}
          project={project}
          context={context}
          initial={editing.series}
          initialMode={editing.mode}
          onClose={() => setEditing(null)}
          onApply={(record) => {
            const rows = allSeries.map((s) =>
              s.id === record.id ? (record as unknown as RecordValue) : s,
            );
            if (!allSeries.some((s) => s.id === record.id))
              rows.push(record as unknown as RecordValue);
            onChange({ ...context.values, series: rows });
            setSelected(record.id);
            setEditing(null);
          }}
        />
      )}
    </Stack>
  );
}
