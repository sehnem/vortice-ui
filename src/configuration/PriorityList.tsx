// SPDX-License-Identifier: AGPL-3.0-or-later
// An ordered list of sources tried in turn: the first one with a valid value is used.
import { Button, Group, Select, Stack, Text } from "@mantine/core";

const names: Record<string, string> = {
  biomet: "Low-frequency data (biomet)",
  air_temperature: "Air temperature measurement",
  sonic: "Sonic temperature",
  air_pressure: "Air pressure measurement",
  altitude: "Estimated from the site altitude",
};
const name = (id: string) => names[id] ?? id;

export function PriorityList({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: string[];
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const left = options.filter((id) => !value.includes(id));
  const move = (from: number, to: number) => {
    const next = [...value];
    const [item] = next.splice(from, 1);
    if (item !== undefined) next.splice(to, 0, item);
    onChange(next);
  };
  return (
    <Stack gap="xs" data-testid={`priority-${label}`}>
      <Text size="sm" fw={500}>
        {label}
      </Text>
      {value.length === 0 && (
        <Text size="xs" c="dimmed">
          No source chosen: add one below.
        </Text>
      )}
      {value.map((id, i) => (
        <Group key={id} gap="xs" wrap="nowrap" className="priority-row">
          <Text size="xs" c="dimmed" w={16}>
            {i + 1}
          </Text>
          <Text size="sm" style={{ flex: 1 }}>
            {name(id)}
          </Text>
          <Button
            variant="default"
            size="compact-xs"
            disabled={i === 0}
            aria-label={`Move ${name(id)} up`}
            onClick={() => move(i, i - 1)}
          >
            ↑
          </Button>
          <Button
            variant="default"
            size="compact-xs"
            disabled={i === value.length - 1}
            aria-label={`Move ${name(id)} down`}
            onClick={() => move(i, i + 1)}
          >
            ↓
          </Button>
          <Button
            variant="subtle"
            color="red"
            size="compact-xs"
            aria-label={`Remove ${name(id)}`}
            onClick={() => onChange(value.filter((x) => x !== id))}
          >
            Remove
          </Button>
        </Group>
      ))}
      {left.length > 0 && (
        <Select
          aria-label={`Add to ${label}`}
          placeholder="Add a source…"
          data={left.map((id) => ({ value: id, label: name(id) }))}
          value={null}
          onChange={(id) => id && onChange([...value, id])}
        />
      )}
    </Stack>
  );
}
