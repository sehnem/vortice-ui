// SPDX-License-Identifier: AGPL-3.0-or-later
import { Autocomplete } from "@mantine/core";

export function SamplingInput({
  value,
  onChange,
  measured,
  ...props
}: {
  label: string;
  description?: string;
  value: string;
  onChange: (value: string) => void;
  measured?: string;
  disabled?: boolean;
}) {
  return (
    <Autocomplete
      {...props}
      data={[
        ...new Set(
          [
            measured,
            "20 Hz",
            "10 Hz",
            "1 s",
            "10 s",
            "30 s",
            "60 s",
            "5 min",
            "10 min",
            "15 min",
            "30 min",
            "1 h",
          ].filter((s): s is string => !!s),
        ),
      ]}
      value={value}
      onChange={onChange}
      maxDropdownHeight={200}
      filter={({ options, search }) => {
        const matches = options.filter(
          (o) => "label" in o && o.label.toLowerCase().includes(search.toLowerCase()),
        );
        return options.some((o) => "label" in o && o.label === search) || !matches.length
          ? options
          : matches;
      }}
    />
  );
}
