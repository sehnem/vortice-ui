// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  Alert,
  Button,
  Group,
  Loader,
  MultiSelect,
  ScrollArea,
  Select,
  Stack,
  Table,
  Text,
} from "@mantine/core";
import { useEffect, useState } from "react";
import { call, errorMessage, type ResultPage, type RunRecord } from "../engine";
import { count } from "../format";
import { t } from "../i18n";

export function Results({
  root,
  run,
  initialTable = "fluxes",
}: {
  root: string;
  run: RunRecord;
  initialTable?: string;
}) {
  const [name, setName] = useState(initialTable);
  const [columns, setColumns] = useState<string[]>([]);
  const [offset, setOffset] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; page: ResultPage } | null>(null);
  const requestKey = JSON.stringify([name, columns, offset]);
  const page = loaded?.key === requestKey ? loaded.page : null;
  const catalog = loaded?.page;
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setError(null);
    call("runs.table", { path: root, run_id: run.id, table: name, columns, offset, limit: 100 })
      .then((p) => {
        if (active) {
          setLoaded({ key: requestKey, page: p });
          setError(null);
        }
      })
      .catch((e) => {
        if (active) setError(errorMessage(e));
      });
    return () => {
      active = false;
    };
  }, [root, run.id, name, columns, offset, requestKey]);
  const selected = columns.length
    ? columns
    : catalog?.selected?.length
      ? catalog.selected
      : (catalog?.columns.slice(0, 12) ?? []);
  return (
    <Stack gap="sm">
      <Group align="end">
        <Select
          label={t("run.table")}
          data={catalog?.tables ?? []}
          value={name}
          onChange={(v) => {
            if (v) {
              setName(v);
              setColumns([]);
              setOffset(0);
            }
          }}
        />
        <Text size="xs" c="dimmed">
          {page ? `${count(page.total)} ${t("data.recordLabel")}` : ""}
        </Text>
      </Group>
      {name === "periods" && (
        <Text size="sm" c="dimmed">
          Each requested period is listed with its processing status, skip/error reason, input
          records and the ambient sources actually used.
        </Text>
      )}
      {name === "biomet" && (
        <Text size="sm" c="dimmed">
          Values are paired with their coverage. Missing measurements stay missing; incomplete
          summed observations are not treated as zero. This export contains EC-processed periods;
          review period statuses for intervals skipped because of missing wind data.
        </Text>
      )}
      {error && <Alert color="red">{error}</Alert>}
      {!page && !error && (
        <Group gap="xs" role="status">
          <Loader size="xs" />
          <Text size="sm" c="dimmed">
            Loading output table…
          </Text>
        </Group>
      )}
      {page && !page.tables.length && (
        <Text size="sm" c="dimmed">
          {t("run.noTables")}
        </Text>
      )}
      {catalog && (
        <MultiSelect
          label={t("inspector.columns")}
          description="Select columns to show in this preview. Clearing the selection restores the default columns."
          data={catalog.columns}
          value={selected}
          searchable
          clearable
          onChange={(v) => {
            setColumns(v);
            setOffset(0);
          }}
        />
      )}
      {page && (
        <>
          {page.tables.length > 0 && page.total === 0 && (
            <Text size="sm" c="dimmed">
              This output table has no rows.
            </Text>
          )}
          <ScrollArea>
            <Table striped withTableBorder data-testid="run-results">
              <Table.Thead>
                <Table.Tr>
                  {selected.map((c) => (
                    <Table.Th key={c}>
                      {c}
                      {(page.units[c] || page.units[c] === null) && (
                        <Text size="xs" c="dimmed" style={{ whiteSpace: "nowrap" }}>
                          {page.units[c] ?? "Unit unavailable"}
                        </Text>
                      )}
                    </Table.Th>
                  ))}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {page.rows.map((row, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: Stable positions within this immutable output page, including duplicate rows.
                  <Table.Tr key={`${offset + i}`}>
                    {row.map((v, j) => (
                      <Table.Td ff="monospace" key={selected[j]} style={{ whiteSpace: "nowrap" }}>
                        {v ?? "—"}
                      </Table.Td>
                    ))}
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </ScrollArea>
          <Group>
            <Button
              variant="default"
              size="compact-xs"
              aria-label="Previous output page"
              disabled={!offset}
              onClick={() => setOffset(Math.max(0, offset - 100))}
            >
              ←
            </Button>
            <Text size="xs">
              {page.total ? count(offset + 1) : 0}–{count(Math.min(offset + 100, page.total))} /{" "}
              {count(page.total)}
            </Text>
            <Button
              variant="default"
              size="compact-xs"
              aria-label="Next output page"
              disabled={offset + 100 >= page.total}
              onClick={() => setOffset(offset + 100)}
            >
              →
            </Button>
          </Group>
        </>
      )}
      <Text size="xs" c="dimmed" ff="monospace" style={{ overflowWrap: "anywhere" }}>
        {run.output}
      </Text>
    </Stack>
  );
}
