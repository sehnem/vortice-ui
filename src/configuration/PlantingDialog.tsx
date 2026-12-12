// SPDX-License-Identifier: AGPL-3.0-or-later
// One crop on the field, from planting to harvest, with the heights measured as it grew.
import {
  ActionIcon,
  Alert,
  Autocomplete,
  Button,
  Group,
  Modal,
  NumberInput,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { useState } from "react";
import { RecordedDateTimePicker } from "../dates/RecordedDateTimePicker";
import { t } from "../i18n";
import { Icon } from "../ui";
import {
  cropKey,
  cropName,
  type DateOrder,
  fromMeters,
  type Height,
  near,
  type Planting,
  parseRows,
  plantingId,
  problem,
  showDate,
  toMeters,
  type Unit,
  withoutHeightFiles,
  withPlanting,
} from "./cropState";
import { type FormContext, object } from "./SchemaForm";
import { type RecordValue, text } from "./stationState";

interface Row {
  key: number;
  at: string;
  value: number | "";
  note?: string | null;
  source?: string | null;
}
let rowKey = 0;
const row = (at = "", value: number | "" = "", extra: Partial<Row> = {}): Row => ({
  ...extra,
  key: rowKey++,
  at,
  value,
});

export function PlantingDialog({
  context,
  planting,
  earlier = [],
  onClose,
  onApply,
}: {
  context: FormContext;
  /** The planting being edited; none to add one. */
  planting?: Planting;
  /** Heights entered before crops existed: they move into the new crop. */
  earlier?: Height[];
  onClose: () => void;
  onApply: (values: RecordValue) => void;
}) {
  const known = planting ? cropName(context.values, planting.crop) : undefined;
  const [name, setName] = useState(known?.name ?? "");
  const [variety, setVariety] = useState(known?.variety ?? "");
  const [permanent, setPermanent] = useState(planting?.permanent ?? false);
  const [planted, setPlanted] = useState(planting?.planted ?? "");
  const [harvested, setHarvested] = useState(planting?.harvested ?? "");
  const [stubble, setStubble] = useState<number | "">(
    planting?.stubble_height_m ? fromMeters(planting.stubble_height_m, "cm") : "",
  );
  const [unit, setUnit] = useState<Unit>("cm");
  const [rows, setRows] = useState<Row[]>(() =>
    (planting?.heights ?? earlier).map((h) =>
      row(h.at, fromMeters(h.height_m, "cm"), { note: h.note, source: h.source }),
    ),
  );
  const [paste, setPaste] = useState<string | null>(null);
  const [order, setOrder] = useState<DateOrder>("ymd");
  const [note, setNote] = useState(planting?.note ?? "");
  const [error, setError] = useState("");
  const timezone = text(object(context.values.site).timezone) || context.timezone || "";
  const registry = Object.keys(object(context.values.crops)).map((id) =>
    cropName(context.values, id),
  );
  const names = [...new Set(registry.map((c) => c.name))];
  const varieties = registry.filter((c) => c.name === name && c.variety).map((c) => c.variety);

  const changeUnit = (next: Unit) => {
    setRows(
      rows.map((r) =>
        r.value === "" ? r : { ...r, value: fromMeters(toMeters(r.value, unit), next) },
      ),
    );
    setUnit(next);
  };
  const addPasted = () => {
    try {
      const added = parseRows(paste ?? "", order).map((r) => row(r.at, r.value));
      setRows([...rows.filter((r) => r.at || r.value !== ""), ...added]);
      setPaste(null);
      setError("");
    } catch (e) {
      setError(t("crop.pasteError", { line: (e as Error).message }));
    }
  };
  const apply = () => {
    if (!name.trim()) return setError(t("crop.nameRequired"));
    const filled = rows.filter((r) => r.at || r.value !== "");
    if (filled.some((r) => !r.at || r.value === "")) return setError(t("crop.rowIncomplete"));
    const heights: Height[] = filled.map((r) => ({
      at: r.at,
      height_m: toMeters(Number(r.value), unit),
      note: r.note ?? null,
      source: r.source ?? null,
    }));
    const { crops, key } = cropKey(context.values, name, variety, planting);
    const draft: Planting = {
      ...planting,
      id: planting?.id ?? plantingId(context.values, key, planted || null),
      crop: key,
      planted: planted || null,
      harvested: harvested || null,
      permanent,
      stubble_height_m: harvested && stubble !== "" ? toMeters(Number(stubble), "cm") : 0,
      heights,
      note: note || null,
    };
    const wrong = problem(draft);
    if (wrong)
      return setError(
        t(`crop.problem.${wrong.kind}`, { date: "at" in wrong ? showDate(wrong.at) : "" }),
      );
    const values = withPlanting({ ...context.values, crops }, draft);
    onApply(earlier.length ? withoutHeightFiles(values) : values);
  };

  return (
    <Modal
      opened
      onClose={onClose}
      size="lg"
      title={t(planting ? "crop.editTitle" : "crop.addTitle")}
    >
      <Stack>
        {earlier.length > 0 && (
          <Alert color="blue">{t("crop.moving", { n: earlier.length })}</Alert>
        )}
        <Group grow align="start">
          <Autocomplete
            required
            label={t("crop.name")}
            placeholder={t("crop.namePlaceholder")}
            data={names}
            value={name}
            onChange={setName}
            data-autofocus
          />
          <Autocomplete
            label={t("crop.variety")}
            data={varieties}
            value={variety}
            onChange={setVariety}
          />
        </Group>
        <Switch
          label={t("crop.permanent")}
          description={t("crop.permanentHelp")}
          checked={permanent}
          onChange={(e) => setPermanent(e.currentTarget.checked)}
        />
        <Group grow align="start">
          <RecordedDateTimePicker
            label={t(permanent ? "crop.plantedPermanent" : "crop.planted")}
            value={planted}
            onChange={setPlanted}
            timezone={timezone}
            hints={context.dateHints}
            required={!permanent}
          />
          <RecordedDateTimePicker
            label={t(permanent ? "crop.removed" : "crop.harvested")}
            description={t("crop.optional")}
            value={harvested}
            onChange={setHarvested}
            timezone={timezone}
            hints={near(rows.at(-1)?.at || planted, name, timezone, context.dateHints)}
          />
        </Group>
        {(planted || harvested) && (
          <Group gap="xs">
            {permanent && planted && (
              <Button size="compact-xs" variant="subtle" onClick={() => setPlanted("")}>
                {t("crop.clearPlanted")}
              </Button>
            )}
            {harvested && (
              <Button size="compact-xs" variant="subtle" onClick={() => setHarvested("")}>
                {t("crop.clearHarvest")}
              </Button>
            )}
          </Group>
        )}
        {harvested && (
          <NumberInput
            label={t("crop.stubble")}
            description={t("crop.stubbleHelp")}
            suffix=" cm"
            min={0}
            value={stubble}
            onChange={(v) => setStubble(typeof v === "number" ? v : "")}
            placeholder="0 cm"
          />
        )}
        <Group justify="space-between" align="end">
          <div>
            <Text fw={600} size="sm">
              {t("crop.heights")}
            </Text>
            <Text size="xs" c="dimmed">
              {t("crop.heightsHelp")}
            </Text>
          </div>
          <SegmentedControl
            size="xs"
            aria-label={t("crop.unit")}
            value={unit}
            onChange={(v) => changeUnit(v as Unit)}
            data={["cm", "m"]}
          />
        </Group>
        {rows.map((r, i) => (
          <Group key={r.key} align="end" wrap="nowrap">
            <div style={{ flex: 1 }}>
              <RecordedDateTimePicker
                dateOnly
                label={t("crop.heightDate", { n: i + 1 })}
                value={r.at}
                onChange={(at) => setRows(rows.map((o) => (o.key === r.key ? { ...o, at } : o)))}
                timezone={timezone}
                hints={near(
                  r.at ? "" : rows[i - 1]?.at || planted,
                  name,
                  timezone,
                  context.dateHints,
                )}
              />
            </div>
            <NumberInput
              label={t("crop.heightValue", { n: i + 1 })}
              suffix={` ${unit}`}
              min={0}
              hideControls
              w={150}
              value={r.value}
              onChange={(v) =>
                setRows(
                  rows.map((o) =>
                    o.key === r.key ? { ...o, value: typeof v === "number" ? v : "" } : o,
                  ),
                )
              }
            />
            <ActionIcon
              variant="subtle"
              color="gray"
              mb={4}
              aria-label={t("crop.removeHeight", { n: i + 1 })}
              onClick={() => setRows(rows.filter((o) => o.key !== r.key))}
            >
              <Icon name="x" />
            </ActionIcon>
          </Group>
        ))}
        <Group gap="xs">
          <Button size="xs" variant="default" onClick={() => setRows([...rows, row()])}>
            {t("crop.addRow")}
          </Button>
          <Button size="xs" variant="subtle" onClick={() => setPaste(paste === null ? "" : null)}>
            {t("crop.paste")}
          </Button>
        </Group>
        {paste !== null && (
          <Stack gap="xs">
            <Textarea
              label={t("crop.pasteLabel")}
              description={t("crop.pasteHelp", { unit })}
              autosize
              minRows={3}
              maxRows={10}
              value={paste}
              onChange={(e) => setPaste(e.currentTarget.value)}
            />
            <Group align="end">
              <Select
                label={t("crop.dateOrder")}
                allowDeselect={false}
                value={order}
                onChange={(v) => v && setOrder(v as DateOrder)}
                data={[
                  { value: "ymd", label: "2025-03-31" },
                  { value: "dmy", label: "31/03/2025" },
                  { value: "mdy", label: "03/31/2025" },
                ]}
              />
              <Button variant="default" onClick={addPasted}>
                {t("crop.pasteApply")}
              </Button>
            </Group>
          </Stack>
        )}
        <TextInput
          label={t("crop.notes")}
          value={note}
          onChange={(e) => setNote(e.currentTarget.value)}
        />
        {error && <Alert color="red">{error}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t("new.cancel")}
          </Button>
          <Button onClick={apply}>{t("crop.apply")}</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
