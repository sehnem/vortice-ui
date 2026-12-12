// SPDX-License-Identifier: AGPL-3.0-or-later
// The crops on the field over the years, which give processing its canopy height.
import {
  Alert,
  Button,
  Group,
  Modal,
  NumberInput,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { useState } from "react";
import { RecordedDateTimePicker } from "../dates/RecordedDateTimePicker";
import { t } from "../i18n";
import {
  cycleTitle,
  fromMeters,
  managementEvents,
  near,
  type Planting,
  problem,
  showDate,
  toMeters,
  type Unit,
  withPlanting,
} from "./cropState";
import { type FormContext, label, object } from "./SchemaForm";
import { dateKey, type RecordValue, records, text } from "./stationState";

export type Quick = { kind: "height" | "harvest" | "cut"; planting: Planting };

/** One thing that happened to a crop: a new height, its harvest, or a cut. */
export function QuickDialog({
  context,
  quick,
  onClose,
  onApply,
}: {
  context: FormContext;
  quick: Quick;
  onClose: () => void;
  onApply: (v: RecordValue) => void;
}) {
  const { kind, planting } = quick;
  const last = planting.heights.at(-1);
  const [at, setAt] = useState("");
  const [value, setValue] = useState<number | "">("");
  const [unit, setUnit] = useState<Unit>(last && last.height_m >= 2 ? "m" : "cm");
  const [error, setError] = useState("");
  const timezone = text(object(context.values.site).timezone) || context.timezone || "";
  const apply = () => {
    if (!at) return setError(t("crop.dateRequired"));
    if (kind !== "harvest" && value === "") return setError(t("crop.heightRequired"));
    const meters = value === "" ? 0 : toMeters(value, unit);
    const next: Planting =
      kind === "harvest"
        ? { ...planting, harvested: at, stubble_height_m: meters }
        : { ...planting, heights: [...planting.heights, { at, height_m: meters }] };
    const wrong = problem(next);
    if (wrong)
      return setError(
        t(`crop.problem.${wrong.kind}`, { date: "at" in wrong ? showDate(wrong.at) : "" }),
      );
    const values = withPlanting(context.values, next);
    onApply(
      kind === "cut"
        ? { ...values, log: [...records(values.log), { at, event: "cutting" }] }
        : values,
    );
  };
  return (
    <Modal
      opened
      onClose={onClose}
      title={t(`crop.quick.${kind}`, { crop: cycleTitle(context.values, planting) })}
    >
      <Stack>
        <RecordedDateTimePicker
          dateOnly={kind === "height"}
          label={t(`crop.quickDate.${kind}`)}
          value={at}
          onChange={setAt}
          timezone={timezone}
          hints={near(
            last?.at ?? planting.planted,
            cycleTitle(context.values, planting),
            timezone,
            context.dateHints,
          )}
          required
        />
        <Group align="end" wrap="nowrap">
          <NumberInput
            style={{ flex: 1 }}
            label={t(`crop.quickValue.${kind}`)}
            min={0}
            hideControls
            suffix={` ${unit}`}
            placeholder={kind === "harvest" ? `0 ${unit}` : undefined}
            value={value}
            onChange={(v) => setValue(typeof v === "number" ? v : "")}
          />
          <Select
            aria-label={t("crop.unit")}
            w={80}
            allowDeselect={false}
            data={["cm", "m"]}
            value={unit}
            onChange={(v) => {
              if (!v) return;
              if (value !== "") setValue(fromMeters(toMeters(value, unit), v as Unit));
              setUnit(v as Unit);
            }}
          />
        </Group>
        <Text size="xs" c="dimmed">
          {t(`crop.quickHelp.${kind}`)}
        </Text>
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

export function ManagementDialog({
  context,
  index,
  onClose,
  onApply,
}: {
  context: FormContext;
  index: number | null;
  onClose: () => void;
  onApply: (v: RecordValue) => void;
}) {
  const log = records(context.values.log);
  const original = index === null ? undefined : log[index];
  const [at, setAt] = useState(text(original?.at));
  const [event, setEvent] = useState<string | null>(text(original?.event) || null);
  const [note, setNote] = useState(text(original?.note));
  const [source, setSource] = useState(text(original?.source));
  const [error, setError] = useState("");
  const boundaries = context.references?.season_boundaries ?? [];
  const available = context.schema["x-catalogs"]?.events;
  const events = Array.isArray(available) ? available.filter((v) => managementEvents.has(v)) : [];
  return (
    <Modal opened onClose={onClose} title={t("crop.record")} size="lg">
      <Stack>
        {error && <Alert color="red">{error}</Alert>}
        <RecordedDateTimePicker
          label={t("crop.date")}
          value={at}
          onChange={setAt}
          timezone={text(object(context.values.site).timezone) || context.timezone}
          hints={context.dateHints}
          required
        />
        <Select
          required
          label={t("crop.event")}
          data={events.map((value) => ({ value, label: label(value) }))}
          value={event}
          onChange={setEvent}
          allowDeselect={false}
        />
        {event && boundaries.includes(event) && (
          <Alert color="blue">{t("crop.boundaryHelp")}</Alert>
        )}
        <TextInput
          label={t("crop.source")}
          value={source}
          onChange={(e) => setSource(e.currentTarget.value)}
        />
        <Textarea
          label={t("crop.notes")}
          value={note}
          onChange={(e) => setNote(e.currentTarget.value)}
          autosize
          minRows={2}
        />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t("new.cancel")}
          </Button>
          <Button
            onClick={() => {
              if (!at || !event) {
                setError(t("crop.eventRequired"));
                return;
              }
              const changesBoundary =
                !original || dateKey(text(original.at)) !== dateKey(at) || event !== original.event;
              if (
                changesBoundary &&
                boundaries.includes(event) &&
                log.some(
                  (entry, i) =>
                    i !== index &&
                    entry.at &&
                    dateKey(text(entry.at)) === dateKey(at) &&
                    boundaries.includes(text(entry.event)),
                )
              ) {
                setError(t("crop.coincident"));
                return;
              }
              const entry = {
                ...original,
                at,
                event,
                note: note || null,
                source: source || null,
              };
              onApply({
                ...context.values,
                log:
                  index === null
                    ? [...log, entry]
                    : log.map((old, i) => (i === index ? entry : old)),
              });
            }}
          >
            {t("crop.applyEvent")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
