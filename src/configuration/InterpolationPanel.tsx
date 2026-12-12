// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  Alert,
  Badge,
  Button,
  Card,
  Group,
  Modal,
  NumberInput,
  Select,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { RecordedDateTimePicker } from "../dates/RecordedDateTimePicker";
import {
  type AncillaryPreview,
  type AncillarySeries,
  call,
  errorMessage,
  type InterpolationChoice,
  type Observations,
  type SeriesMethod,
} from "../engine";
import { t } from "../i18n";
import { AncillaryPlot } from "./AncillaryPlot";
import { type AncillaryProject, observationHints, seriesUnit } from "./ancillaryState";
import { cropChoices } from "./cropState";
import { type FormContext, label } from "./SchemaForm";
import { type RecordValue, records } from "./stationState";

const methods = () => [
  { value: "step", label: t("anc.step") },
  { value: "linear", label: t("anc.linear") },
  { value: "pchip", label: t("anc.pchip") },
  { value: "logistic", label: t("anc.logistic") },
  { value: "thermal_time", label: t("anc.thermal") },
];
const origin = (value: string) =>
  value === "point"
    ? t("anc.observed")
    : value === "extrapolated"
      ? t("anc.held")
      : value === "default"
        ? t("anc.defaultOrigin")
        : value === "missing"
          ? t("anc.missing")
          : t("anc.estimate");

export function InterpolationPanel({
  reference,
  project,
  context,
  data,
  disabled,
  onChange,
}: {
  reference: { path: string; station_version: string; series: AncillarySeries };
  project: AncillaryProject;
  context: FormContext;
  data: Observations | null;
  disabled: boolean;
  onChange: (values: RecordValue) => void;
}) {
  const [variant, setVariant] = useState(
    project.variants.includes("default") ? "default" : (project.variants[0] ?? "default"),
  );
  const [choice, setChoice] = useState<InterpolationChoice | null>(null);
  const [settings, setSettings] = useState<SeriesMethod>({});
  const [preview, setPreview] = useState<AncillaryPreview | null>(null);
  const [error, setError] = useState("");
  const [previewError, setPreviewError] = useState("");
  const [previewBusy, setPreviewBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [query, setQuery] = useState("");
  const [reload, setReload] = useState(0);
  const pending = useRef<{ variant: string; id: string; settings: SeriesMethod } | null>(null);
  const [season, setSeason] = useState<{ at: string; event: string | null; note: string } | null>(
    null,
  );
  const [seasonError, setSeasonError] = useState("");
  const editSettings = (next: SeriesMethod) => {
    pending.current = { variant, id: reference.series.id, settings: next };
    setSettings(next);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: Reload refreshes the optimistic processing version after an external edit.
  useEffect(() => {
    let active = true;
    setChoice(null);
    setError("");
    call("ancillary.method", { ...reference, variant })
      .then((choice) => {
        if (active) {
          setChoice(choice);
          const draft = pending.current;
          setSettings(
            draft?.variant === variant && draft.id === reference.series.id
              ? draft.settings
              : choice.settings,
          );
        }
      })
      .catch((e) => {
        if (active) setError(errorMessage(e));
      });
    return () => {
      active = false;
    };
  }, [reference, variant, reload]);
  useEffect(() => {
    let active = true;
    setPreviewError("");
    if (!data?.points.length) {
      setPreview(null);
      setPreviewBusy(false);
      return;
    }
    if (!choice) return;
    setPreviewBusy(true);
    const timer = setTimeout(() => {
      call("ancillary.preview", {
        ...reference,
        points: data.points,
        settings,
        station_values: context.values,
        start: start || null,
        end: end || null,
        query: query || null,
      })
        .then((preview) => {
          if (active) {
            setPreview(preview);
            setPreviewBusy(false);
          }
        })
        .catch((e) => {
          if (active) {
            setPreviewError(errorMessage(e));
            setPreview(null);
            setPreviewBusy(false);
          }
        });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [reference, data, settings, start, end, query, context.values, choice]);
  const hints = useMemo(
    () => [
      ...observationHints(data?.points ?? [], reference.series.id, context.timezone),
      ...(context.dateHints ?? []),
    ],
    [data, reference.series.id, context.timezone, context.dateHints],
  );
  const changed = !!choice && JSON.stringify(settings) !== JSON.stringify(choice.settings);
  const apply = async () => {
    if (!choice) return;
    setBusy(true);
    setError("");
    try {
      const result = await call("ancillary.set_method", {
        ...reference,
        variant,
        version: choice.version,
        settings,
      });
      setChoice(result);
      pending.current = null;
      setSettings(result.settings);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card withBorder p="md">
      <Stack gap="md">
        <Group justify="space-between">
          <Title order={4} size="sm">
            {t("anc.interpolation")}
          </Title>
          {changed && (
            <Badge color="orange" variant="light">
              {t("anc.previewOnly")}
            </Badge>
          )}
        </Group>
        <div className="station-form-grid">
          <Select
            label={t("anc.variant")}
            data={project.variants}
            value={variant}
            allowDeselect={false}
            searchable
            disabled={busy}
            onChange={(v) => {
              if (v) {
                pending.current = null;
                setVariant(v);
              }
            }}
          />
          <Select
            label={t("anc.method")}
            data={methods()}
            value={settings.method ?? "step"}
            allowDeselect={false}
            disabled={!choice || busy}
            onChange={(v) => editSettings({ ...settings, method: v as SeriesMethod["method"] })}
          />
        </div>
        <Text size="xs" c="dimmed">
          {t(
            settings.method === "linear"
              ? "anc.linearHelp"
              : settings.method === "pchip"
                ? "anc.pchipHelp"
                : settings.method === "logistic"
                  ? "anc.logisticHelp"
                  : settings.method === "thermal_time"
                    ? "anc.thermalHelp"
                    : "anc.stepHelp",
          )}
        </Text>
        <Text size="xs" c="dimmed">
          {t("anc.seasonHelp")}
        </Text>
        {settings.method === "thermal_time" && (
          <Stack gap="sm">
            <Text size="sm" c="dimmed">
              {t("crop.baseHelp")}
            </Text>
            {[
              ...new Set([
                ...cropChoices(context.values).map((c) => c.value),
                ...Object.keys(settings.base_temperature_c ?? {}),
              ]),
            ].map((id) => (
              <NumberInput
                key={id}
                label={t("crop.base", {
                  crop: cropChoices(context.values).find((c) => c.value === id)?.label ?? id,
                })}
                value={settings.base_temperature_c?.[id] ?? ""}
                disabled={busy}
                onChange={(value) => {
                  const next = { ...settings.base_temperature_c };
                  if (typeof value === "number" && Number.isFinite(value)) next[id] = value;
                  else if (value === "") delete next[id];
                  else return;
                  editSettings({ ...settings, base_temperature_c: next });
                }}
              />
            ))}
            {!cropChoices(context.values).length &&
              !Object.keys(settings.base_temperature_c ?? {}).length && (
                <Text size="sm">{t("crop.baseEmpty")}</Text>
              )}
          </Stack>
        )}
        <Button
          size="compact-xs"
          variant="subtle"
          disabled={disabled || !choice?.season_events?.length}
          style={{ alignSelf: "flex-start" }}
          onClick={() => {
            setSeason({ at: "", event: null, note: "" });
            setSeasonError("");
          }}
        >
          {t("anc.recordSeason")}
        </Button>
        {error && <Alert color="red">{error}</Alert>}
        <Group justify="space-between">
          <Text size="xs" c="dimmed">
            {project.dirty
              ? t("anc.saveStationFirst")
              : choice
                ? t("anc.appliedMethod", {
                    variant,
                    method:
                      methods().find((m) => m.value === choice.settings.method)?.label ??
                      t("anc.step"),
                  })
                : t("anc.loadingMethod")}
          </Text>
          <Button
            size="xs"
            disabled={
              disabled ||
              !changed ||
              project.dirty ||
              (!!previewError && settings.method !== "thermal_time")
            }
            loading={busy}
            onClick={() => void apply()}
          >
            {t("anc.applyMethod")}
          </Button>
        </Group>
        {previewError && <Alert color="orange">{previewError}</Alert>}
        {previewBusy && (
          <Text size="xs" c="dimmed" role="status">
            {t("anc.updating")}
          </Text>
        )}
        {preview && (
          <>
            <AncillaryPlot
              preview={preview}
              unit={seriesUnit(reference.series.quantity)}
              method={settings.method ?? "step"}
            />
            <Group gap="lg">
              <Text size="xs" c="dimmed">
                <Text component="span" c="#d17c2b">
                  ●
                </Text>{" "}
                {t("anc.observations")}
              </Text>
              <Text size="xs" c="dimmed">
                <Text component="span" c="#187c92">
                  ━
                </Text>{" "}
                {t("anc.estimate")}
              </Text>
              {preview.boundaries.length > 0 && (
                <Badge color="orange" variant="light">
                  {t("anc.boundaries", { n: preview.boundaries.length })}
                </Badge>
              )}
            </Group>
          </>
        )}
        <details className="sensor-advanced">
          <summary>{t("anc.previewWindow")}</summary>
          <Stack mt="md">
            <div className="station-form-grid">
              <RecordedDateTimePicker
                label={t("anc.previewStart")}
                value={start || preview?.start || ""}
                onChange={setStart}
                hints={hints}
                timezone={context.timezone}
              />
              <RecordedDateTimePicker
                label={t("anc.previewEnd")}
                value={end || preview?.end || ""}
                onChange={setEnd}
                hints={hints}
                timezone={context.timezone}
              />
            </div>
            <Group>
              <Button
                variant="default"
                size="xs"
                onClick={() => {
                  const dates = context.dateHints
                    ?.filter(
                      (h) =>
                        h.timezone === context.timezone &&
                        (h.kind === "data_start" || h.kind === "data_end"),
                    )
                    .map((h) => h.value)
                    .sort();
                  if (dates?.length) {
                    setStart(dates[0] ?? "");
                    setEnd(dates.at(-1) ?? "");
                  }
                }}
              >
                {t("anc.dataRange")}
              </Button>
              <Button
                variant="subtle"
                size="xs"
                onClick={() => {
                  setStart("");
                  setEnd("");
                }}
              >
                {t("anc.observationRange")}
              </Button>
            </Group>
            {preview?.boundaries.map((at) => (
              <Text size="xs" key={at}>
                {t("anc.seasonAt", { at: at.replace("T", " ") })}
              </Text>
            ))}
          </Stack>
        </details>
        <div className="ancillary-probe">
          <RecordedDateTimePicker
            label={t("anc.inspectDate")}
            value={query}
            onChange={setQuery}
            hints={hints}
            timezone={context.timezone}
            testId="ancillary-query"
          />
          {!previewBusy && preview?.query && (
            <Text size="sm" data-testid="ancillary-query-value">
              <strong>{preview.query.value ?? "—"}</strong> {seriesUnit(reference.series.quantity)}{" "}
              · {origin(preview.query.origin)}
            </Text>
          )}
        </div>
        <details className="sensor-advanced">
          <summary>{t("anc.advanced")}</summary>
          <Stack mt="md">
            <NumberInput
              label={t("anc.default")}
              description={t("anc.defaultHelp")}
              value={settings.default ?? ""}
              onChange={(v) =>
                editSettings({ ...settings, default: typeof v === "number" ? v : null })
              }
            />
            <Button
              variant="subtle"
              size="xs"
              onClick={() => {
                pending.current = null;
                setReload((n) => n + 1);
              }}
            >
              {t("anc.reloadMethod")}
            </Button>
          </Stack>
        </details>
        <Modal
          opened={!!season}
          onClose={() => setSeason(null)}
          title={t("anc.recordSeason")}
          size="lg"
        >
          {season && (
            <Stack>
              <Text size="sm" c="dimmed">
                {t("anc.seasonDialogHelp")}
              </Text>
              {seasonError && (
                <Alert color="red" role="alert">
                  {seasonError}
                </Alert>
              )}
              <RecordedDateTimePicker
                label={t("anc.seasonDate")}
                value={season.at}
                onChange={(at) => setSeason({ ...season, at })}
                timezone={context.timezone}
                hints={hints}
                required
              />
              <Select
                label={t("anc.seasonEvent")}
                data={(choice?.season_events ?? []).map((value) => ({
                  value,
                  label: label(value),
                }))}
                value={season.event}
                onChange={(event) => setSeason({ ...season, event })}
                searchable
                allowDeselect={false}
                required
              />
              <TextInput
                label={t("anc.note")}
                value={season.note}
                onChange={(e) => setSeason({ ...season, note: e.currentTarget.value })}
              />
              <Group justify="flex-end">
                <Button variant="default" onClick={() => setSeason(null)}>
                  {t("new.cancel")}
                </Button>
                <Button
                  onClick={() => {
                    if (!season.at || !season.event) {
                      setSeasonError(t("anc.seasonRequired"));
                      return;
                    }
                    onChange({
                      ...context.values,
                      log: [
                        ...records(context.values.log),
                        { at: season.at, event: season.event, note: season.note },
                      ],
                    });
                    setSeason(null);
                  }}
                >
                  {t("anc.addSeason")}
                </Button>
              </Group>
            </Stack>
          )}
        </Modal>
      </Stack>
    </Card>
  );
}
