// SPDX-License-Identifier: AGPL-3.0-or-later
// Calendar arithmetic uses UTC only to lay out calendar cells. Selected values
// remain naive recorded-clock strings, never Date.toISOString() conversions.
import { ActionIcon, Button, Group, Popover, Select, Stack, Text, TextInput } from "@mantine/core";
import { useId, useRef, useState } from "react";
import type { DateHint } from "../engine";
import { t } from "../i18n";
import { Icon } from "../ui";

const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (d: Date) =>
  `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const calendarDate = (s: string) => new Date(`${s.slice(0, 10)}T12:00:00Z`);
const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const hours = Array.from({ length: 24 }, (_, n) => pad(n));
const minutes = Array.from({ length: 60 }, (_, n) => pad(n));
interface DatePickerProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hints?: DateHint[];
  timezone?: string;
  description?: string;
  required?: boolean;
  disabled?: boolean;
  dateOnly?: boolean;
  testId?: string;
}
export function RecordedDateTimePicker({
  label,
  value,
  onChange,
  hints = [],
  timezone,
  description,
  required,
  disabled,
  dateOnly = false,
  testId,
}: DatePickerProps) {
  const [opened, setOpened] = useState(false);
  const initial = () =>
    value.slice(0, 10) ||
    hints.find((h) => !timezone || h.timezone === timezone)?.value.slice(0, 10) ||
    localToday();
  const [view, setView] = useState(initial);
  const [focused, setFocused] = useState(initial);
  const grid = useRef<HTMLDivElement>(null);
  const id = useId();
  const selected = value.slice(0, 10);
  const [hour = "00", minute = "00", second = "00"] = (value.split("T")[1] ?? "00:00:00").split(
    ":",
  );
  const time = [hour, minute, second];
  const emit = (day: string, parts = time) =>
    onChange(dateOnly ? day : `${day}T${parts.join(":")}`);
  const show = () => {
    const day = initial();
    setView(day);
    setFocused(day);
    setOpened(true);
  };
  const d = calendarDate(view);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const first = new Date(Date.UTC(year, month, 1, 12));
  const skip = (first.getUTCDay() + 6) % 7;
  const days = Array.from(
    { length: 42 },
    (_, n) => new Date(Date.UTC(year, month, n - skip + 1, 12)),
  );
  const move = (delta: number) => {
    const next = new Date(Date.UTC(year, month + delta, 1, 12));
    setView(dayKey(next));
    setFocused(dayKey(next));
  };
  const hintDays = new Set(
    hints.filter((h) => !timezone || h.timezone === timezone).map((h) => h.value.slice(0, 10)),
  );
  const allYears = [
    year,
    new Date().getFullYear(),
    ...hints.map((h) => Number(h.value.slice(0, 4))).filter(Number.isFinite),
  ];
  const years = Array.from(
    { length: Math.max(...allYears) + 6 - (Math.min(1900, ...allYears) - 5) },
    (_, i) => String(Math.min(1900, ...allYears) - 5 + i),
  );
  const hintData = [
    ...new Map(
      hints.filter((h) => h.value).map((h) => [`${h.kind}:${h.source}:${h.value}`, h]),
    ).values(),
  ].map((h, i) => ({
    value: String(i),
    label: `${t(`date.${h.kind}`)} · ${h.source} · ${h.value.replace("T", " ")}${h.timezone ? ` (${h.timezone})` : ""}`,
    disabled: !!timezone && h.timezone !== timezone,
  }));
  const uniqueHints = [
    ...new Map(
      hints.filter((h) => h.value).map((h) => [`${h.kind}:${h.source}:${h.value}`, h]),
    ).values(),
  ];
  const months = Array.from({ length: 12 }, (_, n) => ({
    value: String(n),
    label: new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" }).format(
      new Date(Date.UTC(2024, n, 1)),
    ),
  }));
  return (
    <Stack gap={5} className="recorded-date-picker">
      <Popover
        opened={opened}
        onChange={setOpened}
        position="bottom-start"
        middlewares={{ flip: true, shift: { crossAxis: true, padding: 12 } }}
        withArrow
        shadow="md"
        withinPortal
      >
        <Popover.Target>
          <TextInput
            id={id}
            label={label}
            required={required}
            disabled={disabled}
            value={value.replace("T", " ")}
            data-testid={testId}
            placeholder={t("date.choose")}
            readOnly
            onClick={show}
            aria-haspopup="dialog"
            aria-expanded={opened}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
                e.preventDefault();
                show();
              }
            }}
            rightSection={
              <ActionIcon
                variant="subtle"
                disabled={disabled}
                aria-label={t("date.open", { label })}
                onClick={() => (opened ? setOpened(false) : show())}
              >
                <Icon name="calendar" size={17} />
              </ActionIcon>
            }
          />
        </Popover.Target>
        <Popover.Dropdown aria-label={t("date.dialog", { label })}>
          <Stack gap="sm" className="recorded-calendar">
            <Text size="xs" c="dimmed">
              {timezone ? t("date.clock", { zone: timezone }) : t("date.recordedClock")}
            </Text>
            {hintData.length > 0 && (
              <Select
                label={t("date.suggestions")}
                placeholder={t("date.suggestionPlaceholder")}
                searchable
                data={hintData}
                value={null}
                onChange={(v) => {
                  const hint = uniqueHints[Number(v)];
                  if (!hint) return;
                  const day = hint.value.slice(0, 10);
                  onChange(
                    dateOnly ? day : hint.value.length === 10 ? `${day}T00:00:00` : hint.value,
                  );
                  setView(day);
                  setFocused(day);
                }}
                comboboxProps={{ withinPortal: false }}
                maxDropdownHeight={180}
              />
            )}
            <Group gap={6} wrap="nowrap">
              <ActionIcon
                variant="default"
                aria-label={t("date.previousMonth")}
                onClick={() => move(-1)}
              >
                ‹
              </ActionIcon>
              <Select
                aria-label={t("date.month")}
                allowDeselect={false}
                data={months}
                value={String(month)}
                onChange={(v) => {
                  const next = dayKey(new Date(Date.UTC(year, Number(v), 1, 12)));
                  setView(next);
                  setFocused(next);
                }}
                comboboxProps={{ withinPortal: false }}
                w={140}
              />
              <Select
                aria-label={t("date.year")}
                allowDeselect={false}
                data={years}
                value={String(year)}
                searchable
                onChange={(v) => {
                  const next = dayKey(new Date(Date.UTC(Number(v), month, 1, 12)));
                  setView(next);
                  setFocused(next);
                }}
                comboboxProps={{ withinPortal: false }}
                w={94}
              />
              <ActionIcon
                variant="default"
                aria-label={t("date.nextMonth")}
                onClick={() => move(1)}
              >
                ›
              </ActionIcon>
            </Group>
            <div className="calendar-weekdays" aria-hidden="true">
              {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((day) => (
                <span key={day}>{day}</span>
              ))}
            </div>
            <div className="calendar-days" ref={grid}>
              {days.map((day) => {
                const key = dayKey(day);
                return (
                  <button
                    type="button"
                    key={key}
                    data-day={key}
                    data-outside={day.getUTCMonth() !== month || undefined}
                    data-selected={key === selected || undefined}
                    data-hint={hintDays.has(key) || undefined}
                    aria-label={key}
                    aria-pressed={key === selected}
                    tabIndex={key === focused ? 0 : -1}
                    onKeyDown={(e) => {
                      const delta = (
                        { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } as Record<
                          string,
                          number
                        >
                      )[e.key];
                      if (delta === undefined) return;
                      e.preventDefault();
                      const next = calendarDate(focused);
                      next.setUTCDate(next.getUTCDate() + delta);
                      const key = dayKey(next);
                      setView(key);
                      setFocused(key);
                      requestAnimationFrame(() =>
                        grid.current
                          ?.querySelector<HTMLButtonElement>(`[data-day="${key}"]`)
                          ?.focus(),
                      );
                    }}
                    onClick={() => {
                      emit(key);
                      setView(key);
                      setFocused(key);
                    }}
                  >
                    {day.getUTCDate()}
                  </button>
                );
              })}
            </div>
            {!dateOnly && (
              <Group grow gap="xs" wrap="nowrap">
                {[t("date.hour"), t("date.minute"), t("date.second")].map((title, i) => (
                  <Select
                    key={title}
                    label={title}
                    allowDeselect={false}
                    data={i === 0 ? hours : i === 1 ? minutes : [...new Set([...minutes, second])]}
                    value={time[i] ?? "00"}
                    searchable
                    comboboxProps={{ withinPortal: false }}
                    maxDropdownHeight={160}
                    onChange={(v) => {
                      const parts = [...time];
                      parts[i] = v ?? "00";
                      emit(selected || focused, parts);
                    }}
                  />
                ))}
              </Group>
            )}
            <Group justify="space-between">
              <Button
                size="compact-xs"
                variant="subtle"
                onClick={() => {
                  onChange("");
                  setOpened(false);
                }}
              >
                {t("date.clear")}
              </Button>
              <Button size="xs" onClick={() => setOpened(false)}>
                {t("date.done")}
              </Button>
            </Group>
          </Stack>
        </Popover.Dropdown>
      </Popover>
      {(description || timezone) && (
        <Text size="xs" c="dimmed">
          {description ?? t("date.clock", { zone: timezone ?? "" })}
        </Text>
      )}
    </Stack>
  );
}
