// SPDX-License-Identifier: AGPL-3.0-or-later
// Runtime IANA catalog, so the selector follows the webview's timezone database.
export function timezoneOptions(
  suggestedLabel: string,
  allLabel: string,
  fixedLabel?: string,
  current?: string,
) {
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const suggested = [
    ...new Set([current, local, "UTC", "America/Sao_Paulo"].filter((v): v is string => !!v)),
  ];
  const all = Intl.supportedValuesOf("timeZone").filter((zone) => !suggested.includes(zone));
  return [
    { group: suggestedLabel, items: suggested },
    { group: allLabel, items: all },
    ...(fixedLabel
      ? [
          {
            group: fixedLabel,
            items: Array.from({ length: 105 }, (_, i) => {
              const minutes = (i - 48) * 15;
              const hour = String(Math.floor(Math.abs(minutes) / 60)).padStart(2, "0");
              const minute = String(Math.abs(minutes) % 60).padStart(2, "0");
              return `UTC${minutes < 0 ? "-" : "+"}${hour}:${minute}`;
            }).filter((zone) => !suggested.includes(zone)),
          },
        ]
      : []),
  ];
}
