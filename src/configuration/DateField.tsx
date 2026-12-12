// SPDX-License-Identifier: AGPL-3.0-or-later
import { RecordedDateTimePicker } from "../dates/RecordedDateTimePicker";
import { t } from "../i18n";
import { type FormContext, object } from "./SchemaForm";
import { records, text } from "./stationState";

/** When a station change takes effect; dates already in the log are offered. */
export function DateField({
  value,
  onChange,
  context,
  required = true,
}: {
  value: string;
  onChange: (v: string) => void;
  context: FormContext;
  required?: boolean;
}) {
  const timezone = text(object(context.values.site).timezone) || context.timezone;
  const hints = [
    ...(context.dateHints ?? []),
    ...records(context.values.log)
      .filter((e) => e.at)
      .map((e) => ({
        value: text(e.at),
        kind: "event" as const,
        source: text(e.event) || "log",
        timezone: timezone ?? "",
      })),
  ];
  return (
    <RecordedDateTimePicker
      label={t("station.effective")}
      value={value}
      onChange={onChange}
      hints={hints}
      timezone={timezone}
      required={required}
      testId="sensor-date"
    />
  );
}
