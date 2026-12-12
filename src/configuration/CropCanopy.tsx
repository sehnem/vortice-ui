// SPDX-License-Identifier: AGPL-3.0-or-later
// The crops on the field over the years, which give processing its canopy height.
import {
  Alert,
  Button,
  Card,
  Group,
  Modal,
  Select,
  Stack,
  Table,
  Tabs,
  Text,
  Title,
} from "@mantine/core";
import { useEffect, useMemo, useState } from "react";
import {
  type CanopyChoice,
  type CanopyCurve,
  type CanopyDraft,
  call,
  errorMessage,
} from "../engine";
import { t } from "../i18n";
import type { AncillaryProject } from "./ancillaryState";
import { CanopyChart } from "./CanopyChart";
import { ManagementDialog, type Quick, QuickDialog } from "./CropDialogs";
import {
  cycleTitle,
  type Height,
  managementEvents,
  type Planting,
  plantings,
  problem,
  showDate,
  showHeight,
  toMeters,
  unassignedSeries,
} from "./cropState";
import { PlantingDialog } from "./PlantingDialog";
import { type FormContext, label } from "./SchemaForm";
import { dateKey, type RecordValue, records, text } from "./stationState";

type Method = NonNullable<CanopyDraft["method"]>;

export function CropCanopy({
  context,
  project,
  disabled,
  onChange,
}: {
  context: FormContext;
  project?: AncillaryProject;
  disabled: boolean;
  onChange: (v: RecordValue) => void;
}) {
  const [tab, setTab] = useState<string | null>("crops");
  const [editing, setEditing] = useState<number | null | false>(false);
  const events = records(context.values.log)
    .map((e, index) => ({ e, index }))
    .filter(({ e }) => e.at && managementEvents.has(text(e.event)))
    .sort((a, b) => dateKey(text(b.e.at)).localeCompare(dateKey(text(a.e.at))));
  return (
    <Stack gap="lg">
      <Tabs value={tab} onChange={setTab} keepMounted={false}>
        <Tabs.List>
          <Tabs.Tab value="crops">{t("crop.crops")}</Tabs.Tab>
          <Tabs.Tab value="history">{t("crop.history")}</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="crops" pt="lg">
          <Crops context={context} project={project} disabled={disabled} onChange={onChange} />
        </Tabs.Panel>
        <Tabs.Panel value="history" pt="lg">
          <Stack>
            <Group justify="space-between">
              <Text size="sm" c="dimmed">
                {t("crop.historyHelp")}
              </Text>
              <Button disabled={disabled} onClick={() => setEditing(null)}>
                {t("crop.record")}
              </Button>
            </Group>
            <div className="station-table-scroll">
              <Table withTableBorder>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>{t("crop.date")}</Table.Th>
                    <Table.Th>{t("crop.event")}</Table.Th>
                    <Table.Th>{t("crop.notes")}</Table.Th>
                    <Table.Th />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {events.map(({ e, index }) => (
                    <Table.Tr key={index}>
                      <Table.Td>{text(e.at).replace("T", " ")}</Table.Td>
                      <Table.Td>{label(text(e.event))}</Table.Td>
                      <Table.Td>
                        <Text size="sm">{text(e.note) || "—"}</Text>
                        <Text size="xs" c="dimmed">
                          {text(e.source)}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <Button
                          size="compact-xs"
                          variant="subtle"
                          disabled={disabled}
                          aria-label={t("crop.editEvent", { n: index + 1 })}
                          onClick={() => setEditing(index)}
                        >
                          {t("crop.edit")}
                        </Button>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </div>
            {!events.length && (
              <Text size="sm" c="dimmed">
                {t("crop.noHistory")}
              </Text>
            )}
          </Stack>
        </Tabs.Panel>
      </Tabs>
      {editing !== false && (
        <ManagementDialog
          context={context}
          index={editing}
          onClose={() => setEditing(false)}
          onApply={(value) => {
            onChange(value);
            setEditing(false);
          }}
        />
      )}
    </Stack>
  );
}

function Crops({
  context,
  project,
  disabled,
  onChange,
}: {
  context: FormContext;
  project?: AncillaryProject;
  disabled: boolean;
  onChange: (v: RecordValue) => void;
}) {
  const list = plantings(context.values);
  const [open, setOpen] = useState<{ planting?: Planting; earlier?: Height[] } | null>(null);
  const [quick, setQuick] = useState<Quick | null>(null);
  const [remove, setRemove] = useState<Planting | null>(null);
  const [error, setError] = useState("");
  const unassigned = unassignedSeries(context.values);
  const sensor = records(context.values.series).find(
    (s) => s.quantity === "canopy_height" && s.variable,
  );

  const move = async () => {
    const series = unassigned[0];
    if (!project || !series) return;
    setError("");
    try {
      const data = await call("ancillary.read", {
        path: project.root,
        station_version: project.stationVersion,
        series: series as never,
      });
      setOpen({
        earlier: data.points.map((p) => ({
          at: p.at.replace(" ", "T"),
          height_m: toMeters(
            p.unit === "mm" ? p.value / 10 : p.value,
            p.unit === "m" || p.unit === undefined ? "m" : "cm",
          ),
          note: p.note || null,
          source: p.source || null,
        })),
      });
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const setSensor = (variable: string | null) => {
    const others = records(context.values.series).filter((s) => s.quantity !== "canopy_height");
    const entry = variable
      ? [{ id: "canopy", quantity: "canopy_height", variable, target: "site" }]
      : [];
    onChange({ ...context.values, series: [...others, ...entry] });
  };

  return (
    <Stack gap="lg">
      <Group justify="space-between" align="start" wrap="nowrap">
        <Text size="sm" c="dimmed" maw={620}>
          {t("crop.help")}
        </Text>
        <Button style={{ flexShrink: 0 }} disabled={disabled} onClick={() => setOpen({})}>
          {t("crop.add")}
        </Button>
      </Group>
      {unassigned.length > 0 && (
        <Alert color="orange" title={t("crop.unassignedTitle")}>
          <Stack align="start" gap="xs">
            <Text size="sm">{t("crop.unassignedHelp")}</Text>
            <Button size="xs" disabled={disabled || !project} onClick={() => void move()}>
              {t("crop.moveHeights")}
            </Button>
          </Stack>
        </Alert>
      )}
      {error && <Alert color="red">{error}</Alert>}
      {list.length > 0 && (
        <Card withBorder>
          <Preview
            context={context}
            project={project}
            disabled={disabled}
            list={list}
            onSelect={(planting) => setOpen({ planting })}
          />
        </Card>
      )}
      {!list.length && !unassigned.length && (
        <Card withBorder p="xl">
          <Stack align="start">
            <Title order={3} size="h4">
              {t("crop.emptyTitle")}
            </Title>
            <Text size="sm" c="dimmed">
              {t("crop.emptyHelp")}
            </Text>
            <Button disabled={disabled} onClick={() => setOpen({})}>
              {t("crop.add")}
            </Button>
          </Stack>
        </Card>
      )}
      <div className="crop-grid">
        {[...list].reverse().map((p) => {
          const title = cycleTitle(context.values, p);
          const latest = p.heights.at(-1);
          return (
            <Card withBorder key={p.id} aria-label={title} component="article">
              <Title order={3} size="h4">
                {title}
              </Title>
              <Text size="sm" mt={4}>
                {p.planted ? showDate(p.planted) : t("crop.before")} →{" "}
                {p.harvested
                  ? showDate(p.harvested)
                  : t(p.permanent ? "crop.permanentShort" : "crop.notHarvested")}
              </Text>
              <Text size="xs" c="dimmed" mt={4}>
                {latest
                  ? t("crop.latest", {
                      n: p.heights.length,
                      height: showHeight(latest.height_m),
                      date: showDate(latest.at),
                    })
                  : t("crop.noHeights")}
              </Text>
              {p.stubble_height_m > 0 && (
                <Text size="xs" c="dimmed">
                  {t("crop.stubbleShort", { height: showHeight(p.stubble_height_m) })}
                </Text>
              )}
              <Group gap="xs" mt="md">
                <Button
                  size="compact-sm"
                  disabled={disabled}
                  onClick={() => setQuick({ kind: "height", planting: p })}
                >
                  {t("crop.addHeight")}
                </Button>
                {!p.harvested && !p.permanent && (
                  <Button
                    size="compact-sm"
                    variant="default"
                    disabled={disabled}
                    onClick={() => setQuick({ kind: "harvest", planting: p })}
                  >
                    {t("crop.harvest")}
                  </Button>
                )}
                {(p.permanent || !p.harvested) && (
                  <Button
                    size="compact-sm"
                    variant="default"
                    disabled={disabled}
                    onClick={() => setQuick({ kind: "cut", planting: p })}
                  >
                    {t("crop.cut")}
                  </Button>
                )}
                <Button
                  size="compact-sm"
                  variant="subtle"
                  disabled={disabled}
                  onClick={() => setOpen({ planting: p })}
                >
                  {t("crop.edit")}
                </Button>
                <Button
                  size="compact-sm"
                  variant="subtle"
                  color="gray"
                  disabled={disabled}
                  onClick={() => setRemove(p)}
                >
                  {t("crop.remove")}
                </Button>
              </Group>
            </Card>
          );
        })}
      </div>
      <Select
        label={t("crop.sensor")}
        description={t("crop.sensorHelp")}
        clearable
        searchable
        maw={420}
        disabled={disabled}
        placeholder={t("crop.noSensor")}
        data={[
          ...new Set([
            ...(context.references?.variables ?? []),
            ...(sensor ? [text(sensor.variable)] : []),
          ]),
        ]}
        value={sensor ? text(sensor.variable) : null}
        onChange={setSensor}
      />
      {open && (
        <PlantingDialog
          context={context}
          planting={open.planting}
          earlier={open.earlier}
          onClose={() => setOpen(null)}
          onApply={(values) => {
            onChange(values);
            setOpen(null);
          }}
        />
      )}
      {quick && (
        <QuickDialog
          context={context}
          quick={quick}
          onClose={() => setQuick(null)}
          onApply={(values) => {
            onChange(values);
            setQuick(null);
          }}
        />
      )}
      {remove && (
        <Modal opened onClose={() => setRemove(null)} title={t("crop.removeTitle")}>
          <Stack>
            <Text size="sm">
              {t("crop.removeHelp", {
                crop: cycleTitle(context.values, remove),
                n: remove.heights.length,
              })}
            </Text>
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setRemove(null)}>
                {t("new.cancel")}
              </Button>
              <Button
                color="red"
                onClick={() => {
                  onChange({
                    ...context.values,
                    plantings: records(context.values.plantings).filter((p) => p.id !== remove.id),
                  });
                  setRemove(null);
                }}
              >
                {t("crop.removeConfirm")}
              </Button>
            </Group>
          </Stack>
        </Modal>
      )}
    </Stack>
  );
}

/** The height processing will use, and how it fills the time between measurements. */
function Preview({
  context,
  project,
  disabled,
  list,
  onSelect,
}: {
  context: FormContext;
  project?: AncillaryProject;
  disabled: boolean;
  list: Planting[];
  onSelect: (p: Planting) => void;
}) {
  const variants = project?.variants ?? [];
  const [variant, setVariant] = useState(
    variants.includes("default") ? "default" : (variants[0] ?? "default"),
  );
  const [choice, setChoice] = useState<CanopyChoice | null>(null);
  const [curve, setCurve] = useState<CanopyCurve | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const root = project?.root;
  useEffect(() => {
    let active = true;
    setChoice(null);
    if (root)
      call("canopy.method", { path: root, variant })
        .then((c) => active && setChoice(c))
        .catch((e) => active && setError(errorMessage(e)));
    return () => {
      active = false;
    };
  }, [root, variant]);
  const draft = useMemo(() => JSON.stringify(context.values), [context.values]);
  const method: Method = choice?.method ?? "linear";
  const fallback = choice?.default ?? null;
  useEffect(() => {
    let active = true;
    call("canopy.preview", { station_values: JSON.parse(draft), method, default: fallback })
      .then((c) => {
        if (!active) return;
        setCurve(c);
        setError("");
      })
      .catch((e) => active && setError(errorMessage(e)));
    return () => {
      active = false;
    };
  }, [draft, method, fallback]);
  const change = async (next: string | null) => {
    if (!project || !choice || !next) return;
    setSaving(true);
    setError("");
    try {
      setChoice(
        await call("canopy.set_method", {
          path: project.root,
          variant,
          version: choice.version,
          station_version: project.stationVersion,
          method: next as Method,
        }),
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  const missing = list.filter((p) => !p.heights.length && !problem(p));
  return (
    <Stack>
      {project && (
        <Group align="end">
          <Select
            label={t("crop.between")}
            allowDeselect={false}
            w={300}
            disabled={disabled || saving || !choice}
            value={method}
            onChange={(v) => void change(v)}
            data={[
              { value: "linear", label: t("crop.linear") },
              { value: "pchip", label: t("crop.pchip") },
              { value: "step", label: t("crop.step") },
              { value: "logistic", label: t("crop.logistic") },
              ...(method === "thermal_time"
                ? [{ value: "thermal_time", label: t("anc.thermal") }]
                : []),
            ]}
          />
          {variants.length > 1 && (
            <Select
              label={t("crop.variant")}
              allowDeselect={false}
              w={180}
              data={variants}
              value={variant}
              onChange={(v) => v && setVariant(v)}
            />
          )}
          <Text size="xs" c="dimmed">
            {t("crop.methodSaved")}
          </Text>
        </Group>
      )}
      {error && <Alert color="red">{error}</Alert>}
      {curve?.note && <Alert color="orange">{curve.note}</Alert>}
      {missing.length > 0 && fallback === null && (
        <Alert color="orange">
          {t("crop.missing", {
            crops: missing.map((p) => cycleTitle(context.values, p)).join(", "),
          })}
        </Alert>
      )}
      {curve && curve.curve.length > 0 && (
        <CanopyChart values={context.values} list={list} curve={curve.curve} onSelect={onSelect} />
      )}
    </Stack>
  );
}
