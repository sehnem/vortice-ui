// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  Alert,
  Button,
  Group,
  Loader,
  Modal,
  NumberInput,
  Pagination,
  SegmentedControl,
  Select,
  Stack,
  Table,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { RecordedDateTimePicker } from "../dates/RecordedDateTimePicker";
import {
  type AncillarySeries,
  call,
  errorMessage,
  type Observation,
  type Observations,
} from "../engine";
import { t } from "../i18n";
import { type AncillaryProject, observationHints, quantityLabels } from "./ancillaryState";
import { measurementName } from "./measurementNames";
import type { FormContext } from "./SchemaForm";
import { effectiveState, records, text, uniqueId } from "./stationState";

type DraftPoint = Omit<Observation, "value"> & { value: number | string };
type Mode = "manual" | "file" | "variable";
const units = (quantity?: string): Observation["unit"][] =>
  quantity === "lai" ? ["1"] : quantity === "other" ? ["native"] : ["m", "cm", "mm"];
function blankPoint(quantity: string | undefined, previous?: Observation["unit"]): DraftPoint {
  return {
    at: "",
    value: "",
    unit: previous && units(quantity).includes(previous) ? previous : units(quantity)[0],
    note: "",
    source: "",
  };
}

export function AncillaryDialog({
  project,
  context,
  initial,
  initialMode = "manual",
  initialData,
  append = false,
  onChooseExisting,
  onClose,
  onApply,
  quantities,
}: {
  project: AncillaryProject;
  context: FormContext;
  initial?: AncillarySeries;
  initialMode?: Mode;
  initialData?: Observations | null;
  append?: boolean;
  onChooseExisting?: (series: AncillarySeries) => void;
  onClose: () => void;
  onApply: (series: AncillarySeries) => void;
  quantities?: AncillarySeries["quantity"][];
}) {
  const [draft, setDraft] = useState<AncillarySeries>(
    initial ?? {
      id: uniqueId(
        quantities?.[0] === "lai" ? "lai" : quantities?.[0] === "other" ? "ancillary" : "canopy",
        records(context.values.series).map((s) => text(s.id)),
      ),
      quantity: quantities?.[0] ?? "canopy_height",
      target: "site",
    },
  );
  const [mode, setMode] = useState<Mode>(initialMode);
  const seedKey = useRef(
    initialData ? JSON.stringify([draft.file, draft.quantity, project.stationVersion]) : null,
  );
  const appendOnLoad = useRef(append && !initialData);
  const [points, setPoints] = useState<DraftPoint[]>(() =>
    initialData
      ? [
          ...initialData.points,
          ...(append ? [blankPoint(draft.quantity, initialData.points.at(-1)?.unit)] : []),
        ]
      : [],
  );
  const [sourceHash, setSourceHash] = useState<string | null>(initialData?.sha256 ?? null);
  const [loading, setLoading] = useState(!!initial?.file && !initialData);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [baselineCount, setBaselineCount] = useState(
    append ? (initialData?.points.length ?? 0) : 0,
  );
  const [paste, setPaste] = useState(false);
  const [pasted, setPasted] = useState("");
  const [delimiter, setDelimiter] = useState<"," | "\t">("\t");
  const [pasteUnit, setPasteUnit] = useState<Observation["unit"]>(units(draft.quantity)[0]);
  const [pasteError, setPasteError] = useState("");
  const [loadError, setLoadError] = useState("");
  useEffect(() => {
    let active = true;
    const key = JSON.stringify([draft.file, draft.quantity, project.stationVersion]);
    if (seedKey.current === key) return;
    seedKey.current = null;
    if (!draft.file) {
      setLoading(false);
      setLoadError("");
      if (appendOnLoad.current) {
        setPoints([blankPoint(draft.quantity)]);
        appendOnLoad.current = false;
      }
      return;
    }
    setLoading(true);
    const timer = setTimeout(() => {
      void call("ancillary.read", {
        path: project.root,
        station_version: project.stationVersion,
        series: { id: "table-preview", file: draft.file, quantity: draft.quantity },
      })
        .then((data) => {
          if (active) {
            const rows: DraftPoint[] = [
              ...data.points,
              ...(appendOnLoad.current
                ? [blankPoint(draft.quantity, data.points.at(-1)?.unit)]
                : []),
            ];
            setPoints(rows);
            if (appendOnLoad.current) {
              setBaselineCount(data.points.length);
              setPage(1);
            }
            appendOnLoad.current = false;
            setSourceHash(data.sha256 ?? null);
            setLoadError("");
          }
        })
        .catch((e) => {
          if (active) setLoadError(errorMessage(e));
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [draft.file, draft.quantity, project.root, project.stationVersion]);
  const offset = append ? baselineCount : 0;
  const visibleCount = points.length - offset;
  const latest = [...points.slice(0, offset)].sort((a, b) => b.at.localeCompare(a.at))[0];
  const updatePoint = (index: number, patch: Partial<DraftPoint>) =>
    setPoints((old) => old.map((point, i) => (i === index ? { ...point, ...patch } : point)));
  const apply = async () => {
    setError("");
    if (
      !draft.id.trim() ||
      (!initial && records(context.values.series).some((s) => s.id === draft.id))
    ) {
      setError(t("anc.uniqueId"));
      return;
    }
    setBusy(true);
    try {
      const reference = {
        path: project.root,
        station_version: project.stationVersion,
        series: draft,
      };
      if (mode === "manual") {
        if (
          !visibleCount ||
          points.some((p) => !p.at || p.value === "" || !Number.isFinite(Number(p.value)))
        )
          throw new Error(t("anc.pointsRequired"));
        const result = await call("ancillary.stage", {
          ...reference,
          source_hash: sourceHash,
          points: points.map((point) => ({ ...point, value: Number(point.value) })),
        });
        onApply({ ...draft, id: draft.id.trim(), file: result.file });
      } else if (mode === "file") {
        if (!draft.file) throw new Error(t("anc.fileRequired"));
        await call("ancillary.read", reference);
        onApply({ ...draft, id: draft.id.trim() });
      } else {
        if (!draft.variable) throw new Error(t("anc.variableRequired"));
        onApply({ ...draft, id: draft.id.trim(), file: null });
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const appendPaste = async () => {
    setPasteError("");
    setBusy(true);
    try {
      const data = await call("ancillary.parse", {
        text: pasted,
        quantity: draft.quantity ?? "canopy_height",
        delimiter,
        input_unit: pasteUnit,
      });
      setPoints((old) => [...old, ...data.points]);
      setPage(Math.max(1, Math.ceil((visibleCount + data.points.length) / 8)));
      setPaste(false);
      setPasted("");
    } catch (e) {
      setPasteError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const chooseFile = async () => {
    try {
      const path = await open({ multiple: false, filters: [{ name: "CSV", extensions: ["csv"] }] });
      if (typeof path === "string") {
        setDraft((old) => ({ ...old, file: path }));
        setSourceHash(null);
        setLoadError("");
      }
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const labels = quantityLabels();
  const duplicate =
    !initial && draft.quantity !== "other" && (draft.target ?? "site") === "site"
      ? records(context.values.series).find(
          (s) => s.quantity === draft.quantity && (s.target ?? "site") === "site",
        )
      : undefined;
  const hints = [
    ...observationHints(
      points.filter((p) => typeof p.value === "number") as Observation[],
      draft.id,
      context.timezone,
    ),
    ...(context.dateHints ?? []),
  ];
  return (
    <>
      <Modal
        opened
        onClose={onClose}
        title={t(append ? "anc.addObservations" : initial ? "anc.editSeries" : "anc.addSeries")}
        size="min(1180px, 96vw)"
      >
        <Stack gap="lg">
          {error && (
            <Alert color="red" role="alert">
              {error}
            </Alert>
          )}
          {duplicate && (
            <Alert color="orange" title={t("anc.existingProperty")}>
              <Text size="sm">{t("anc.existingHelp", { id: text(duplicate.id) })}</Text>
              {onChooseExisting && (
                <Button
                  variant="subtle"
                  size="xs"
                  mt="sm"
                  onClick={() => onChooseExisting(duplicate as unknown as AncillarySeries)}
                >
                  {t("anc.useExisting")}
                </Button>
              )}
            </Alert>
          )}
          {append ? (
            <div className="ancillary-entry-context">
              <Text fw={600}>
                {labels[draft.quantity ?? "canopy_height"]} · {draft.id}
              </Text>
              <Text size="sm" c="dimmed">
                {loading ? t("anc.loadingHistory") : t("anc.existingCount", { n: baselineCount })}
              </Text>
              {latest && (
                <Text size="sm">
                  {t("anc.latestObservation", {
                    at: latest.at.replace("T", " "),
                    value: latest.value,
                    unit: latest.unit ?? "m",
                  })}
                </Text>
              )}
              {draft.variable && (
                <Text size="xs" c="dimmed">
                  {t("anc.measuredPriority", { variable: draft.variable })}
                </Text>
              )}
            </div>
          ) : (
            <>
              <div className="station-form-grid">
                <TextInput
                  label={t("anc.seriesId")}
                  value={draft.id}
                  disabled={!!initial}
                  required
                  onChange={(e) => {
                    const id = e.currentTarget.value;
                    setDraft((old) => ({ ...old, id }));
                  }}
                />
                <Select
                  label={t("anc.quantity")}
                  data={Object.entries(labels)
                    .filter(
                      ([value]) =>
                        !quantities || quantities.includes(value as AncillarySeries["quantity"]),
                    )
                    .map(([value, label]) => ({ value, label }))}
                  value={draft.quantity ?? "canopy_height"}
                  disabled={!!initial || quantities?.length === 1}
                  allowDeselect={false}
                  onChange={(value) => {
                    if (value) {
                      setDraft((old) => ({
                        ...old,
                        quantity: value as AncillarySeries["quantity"],
                      }));
                      setPasteUnit(units(value)[0]);
                    }
                  }}
                />
                <Select
                  label={t("anc.appliesTo")}
                  data={["site", ...Object.keys(effectiveState(context.values).positions)]}
                  searchable
                  allowDeselect={false}
                  value={draft.target ?? "site"}
                  onChange={(value) => setDraft((old) => ({ ...old, target: value ?? "site" }))}
                />
              </div>
              <SegmentedControl
                value={mode}
                onChange={(value) => setMode(value as Mode)}
                data={[
                  { value: "manual", label: t("anc.enterPoints") },
                  { value: "file", label: t("anc.useCSV") },
                  { value: "variable", label: t("anc.useVariable") },
                ]}
              />
            </>
          )}
          {mode === "manual" && (
            <>
              <Group justify="space-between">
                <Text size="sm" c="dimmed">
                  {t("anc.manualHelp")}
                </Text>
                <Group gap="xs">
                  <Button
                    size="xs"
                    variant="default"
                    disabled={loading}
                    onClick={() => {
                      setPoints((old) => [...old, blankPoint(draft.quantity, old.at(-1)?.unit)]);
                      setPage(Math.ceil((visibleCount + 1) / 8));
                    }}
                  >
                    {t("anc.addPoint")}
                  </Button>
                  <Button
                    size="xs"
                    variant="subtle"
                    disabled={loading}
                    onClick={() => setPaste(true)}
                  >
                    {t("anc.paste")}
                  </Button>
                </Group>
              </Group>
              {loading && <Loader size="sm" />}
              {loadError && <Alert color="red">{loadError}</Alert>}
              {!visibleCount && !loading && (
                <div className="ancillary-empty">
                  <Text fw={500}>{t(append ? "anc.noNewPoints" : "anc.noPointsYet")}</Text>
                  <Text size="sm" c="dimmed" mt={6}>
                    {t(append ? "anc.appendHelp" : "anc.onePointHelp")}
                  </Text>
                  <Button
                    mt="md"
                    onClick={() =>
                      setPoints((old) => [...old, blankPoint(draft.quantity, old.at(-1)?.unit)])
                    }
                  >
                    {t("anc.addPoint")}
                  </Button>
                </div>
              )}
              {!!visibleCount && (
                <div className={`ancillary-point-editor${append ? " is-append" : ""}`}>
                  <Table miw={append ? 0 : 920} verticalSpacing="sm">
                    <Table.Thead>
                      <Table.Tr>
                        {[
                          "anc.date",
                          "anc.value",
                          "anc.unit",
                          "anc.note",
                          "anc.source",
                          "anc.actions",
                        ].map((key) => (
                          <Table.Th key={key}>{t(key as Parameters<typeof t>[0])}</Table.Th>
                        ))}
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {points
                        .slice(offset + (page - 1) * 8, offset + page * 8)
                        .map((point, local) => {
                          const index = offset + (page - 1) * 8 + local;
                          return (
                            <Table.Tr key={index} data-testid={`observation-${index}`}>
                              <Table.Td miw={append ? 0 : 230}>
                                <RecordedDateTimePicker
                                  label={t("anc.pointDate", { n: index + 1 })}
                                  value={point.at.replace(" ", "T")}
                                  onChange={(at) => updatePoint(index, { at })}
                                  hints={hints}
                                  timezone={context.timezone}
                                  testId={`point-date-${index}`}
                                />
                              </Table.Td>
                              <Table.Td miw={append ? 0 : 100} data-label={t("anc.value")}>
                                <NumberInput
                                  aria-label={t("anc.pointValue", { n: index + 1 })}
                                  value={point.value}
                                  onChange={(value) => updatePoint(index, { value })}
                                />
                              </Table.Td>
                              <Table.Td miw={append ? 0 : 85} data-label={t("anc.unit")}>
                                <Select
                                  aria-label={t("anc.pointUnit", { n: index + 1 })}
                                  data={[...new Set([...units(draft.quantity), point.unit])]
                                    .filter((v): v is NonNullable<typeof v> => !!v)
                                    .map((value) => ({
                                      value,
                                      label: value === "native" ? t("anc.nativeUnit") : value,
                                    }))}
                                  value={point.unit ?? units(draft.quantity)[0]}
                                  allowDeselect={false}
                                  onChange={(unit) =>
                                    updatePoint(index, { unit: unit as Observation["unit"] })
                                  }
                                />
                              </Table.Td>
                              <Table.Td miw={append ? 0 : 160} data-label={t("anc.note")}>
                                <TextInput
                                  aria-label={t("anc.pointNote", { n: index + 1 })}
                                  value={point.note ?? ""}
                                  onChange={(e) =>
                                    updatePoint(index, { note: e.currentTarget.value })
                                  }
                                />
                              </Table.Td>
                              <Table.Td miw={append ? 0 : 160} data-label={t("anc.source")}>
                                <TextInput
                                  aria-label={t("anc.pointSource", { n: index + 1 })}
                                  value={point.source ?? ""}
                                  onChange={(e) =>
                                    updatePoint(index, { source: e.currentTarget.value })
                                  }
                                />
                              </Table.Td>
                              <Table.Td>
                                <Button
                                  size="compact-xs"
                                  color="red"
                                  variant="subtle"
                                  aria-label={t("anc.removePoint", { n: index + 1 })}
                                  onClick={() => {
                                    setPoints((old) => old.filter((_, i) => i !== index));
                                    setPage(
                                      Math.max(
                                        1,
                                        Math.min(page, Math.ceil((visibleCount - 1) / 8)),
                                      ),
                                    );
                                  }}
                                >
                                  {t("anc.remove")}
                                </Button>
                              </Table.Td>
                            </Table.Tr>
                          );
                        })}
                    </Table.Tbody>
                  </Table>
                  {visibleCount > 8 && (
                    <Pagination
                      value={page}
                      onChange={setPage}
                      total={Math.ceil(visibleCount / 8)}
                      size="sm"
                      mt="sm"
                    />
                  )}
                </div>
              )}
              <Text size="xs" c="dimmed">
                {t("anc.revisionHelp")}
              </Text>
            </>
          )}
          {mode === "file" && (
            <Stack>
              <Text size="sm" c="dimmed">
                {t("anc.csvHelp", {
                  unit:
                    draft.quantity === "lai"
                      ? "1"
                      : draft.quantity === "other"
                        ? t("anc.nativeUnit")
                        : "m",
                })}
              </Text>
              <Group align="end">
                <TextInput
                  style={{ flex: 1 }}
                  label={t("anc.csvFile")}
                  value={draft.file ?? ""}
                  onChange={(e) => {
                    const file = e.currentTarget.value;
                    setDraft((old) => ({ ...old, file }));
                    setSourceHash(null);
                  }}
                />
                <Button variant="default" onClick={() => void chooseFile()}>
                  {t("new.browse")}
                </Button>
              </Group>
              <Text size="xs" c="dimmed">
                {t("anc.importHelp")}
              </Text>
            </Stack>
          )}
          {!append && (
            <Select
              label={t("anc.measuredVariable")}
              description={t("anc.measuredHelp")}
              placeholder={t("anc.noVariable")}
              data={(
                context.references?.variables ??
                Object.keys(effectiveState(context.values).variables)
              ).map((id) => {
                const name = measurementName(
                  id,
                  effectiveState(context.values).variables[id],
                  context.values.variable_names,
                );
                return { value: id, label: name === id ? id : `${name} · ${id}` };
              })}
              searchable
              clearable
              allowDeselect={false}
              value={draft.variable ?? null}
              onChange={(variable) => setDraft((old) => ({ ...old, variable }))}
            />
          )}
          <Group justify="space-between" className="ancillary-dialog-footer">
            <Text size="xs" c="dimmed">
              {t("anc.draftHelp")}
            </Text>
            <Group>
              <Button variant="default" onClick={onClose}>
                {t("new.cancel")}
              </Button>
              <Button
                loading={busy}
                disabled={
                  loading ||
                  !!duplicate ||
                  (append && visibleCount <= 0) ||
                  (mode === "manual" && !!loadError)
                }
                onClick={() => void apply()}
              >
                {t("anc.applySeries")}
              </Button>
            </Group>
          </Group>
        </Stack>
      </Modal>
      <Modal opened={paste} onClose={() => setPaste(false)} title={t("anc.paste")} size="lg">
        <Stack>
          {pasteError && (
            <Alert color="red" role="alert">
              {pasteError}
            </Alert>
          )}
          <Text size="sm" c="dimmed">
            {t("anc.pasteHelp")}
          </Text>
          <Group grow>
            <Select
              label={t("anc.delimiter")}
              value={delimiter}
              allowDeselect={false}
              data={[
                { value: "\t", label: t("anc.tab") },
                { value: ",", label: t("anc.comma") },
              ]}
              onChange={(value) => setDelimiter(value as "," | "\t")}
            />
            <Select
              label={t("anc.pasteUnits")}
              data={units(draft.quantity).filter((v): v is NonNullable<typeof v> => !!v)}
              value={pasteUnit}
              allowDeselect={false}
              onChange={(value) => setPasteUnit(value as Observation["unit"])}
            />
          </Group>
          <Textarea
            label={t("anc.pastedTable")}
            value={pasted}
            onChange={(e) => setPasted(e.currentTarget.value)}
            minRows={7}
            styles={{ input: { fontFamily: "var(--mantine-font-family-monospace)" } }}
            placeholder="at,value,note,source"
          />
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setPaste(false)}>
              {t("new.cancel")}
            </Button>
            <Button loading={busy} disabled={!pasted.trim()} onClick={() => void appendPaste()}>
              {t("anc.appendPaste")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
