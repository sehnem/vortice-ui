// SPDX-License-Identifier: AGPL-3.0-or-later
// Data → Streams: each stream of the station with its files, span, coverage, column
// layout changes and issues, described from the project's file index.
import { Alert, Badge, Button, Card, Group, List, Stack, Table, Text } from "@mantine/core";
import { useCallback, useEffect, useState } from "react";
import { call, errorMessage, type FilePage, type StreamInfo } from "../engine";
import { bytes, count, stamp } from "../format";
import { t } from "../i18n";
import { Coverage } from "./Coverage";

function Files({
  root,
  stream,
  onOpen,
}: {
  root: string;
  stream: string;
  onOpen: (path: string) => void;
}) {
  const [page, setPage] = useState<FilePage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const limit = 100;

  const load = useCallback(
    (at: number) => {
      setOffset(at);
      call("project.files", { path: root, stream, offset: at, limit })
        .then((p) => {
          setPage(p);
          setError(null);
        })
        .catch((e: unknown) => setError(errorMessage(e)));
    },
    [root, stream],
  );
  useEffect(() => load(0), [load]);

  if (error) return <Alert color="red">{error}</Alert>;
  if (!page) return null;
  return (
    <Stack gap={4}>
      <Table striped withTableBorder fz="xs" data-testid={`files-${stream}`}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>{t("data.file")}</Table.Th>
            <Table.Th>{t("inspector.first")}</Table.Th>
            <Table.Th>{t("inspector.last")}</Table.Th>
            <Table.Th>{t("inspector.records")}</Table.Th>
            <Table.Th>{t("inspector.size")}</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {page.files.map((f) => (
            <Table.Tr
              key={f.path}
              style={{ cursor: "pointer" }}
              onClick={() => onOpen(f.path)}
              title={f.path}
            >
              <Table.Td ff="monospace">{f.name}</Table.Td>
              {f.error ? (
                <Table.Td colSpan={4} c="red">
                  {f.error}
                </Table.Td>
              ) : f.scanned ? (
                <>
                  <Table.Td>{stamp(f.first)}</Table.Td>
                  <Table.Td>{stamp(f.last)}</Table.Td>
                  <Table.Td>{f.records === null ? "—" : count(f.records)}</Table.Td>
                  <Table.Td>{f.size_bytes === null ? "—" : bytes(f.size_bytes)}</Table.Td>
                </>
              ) : (
                <Table.Td colSpan={4} c="dimmed">
                  {t("data.notScanned")}
                </Table.Td>
              )}
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      {page.total > limit && (
        <Group gap="xs">
          <Button
            size="compact-xs"
            variant="default"
            disabled={offset === 0}
            onClick={() => load(Math.max(0, offset - limit))}
          >
            ←
          </Button>
          <Text size="xs">
            {t("data.page", {
              from: count(offset + 1),
              to: count(Math.min(offset + limit, page.total)),
              total: count(page.total),
            })}
          </Text>
          <Button
            size="compact-xs"
            variant="default"
            disabled={offset + limit >= page.total}
            onClick={() => load(offset + limit)}
          >
            →
          </Button>
        </Group>
      )}
    </Stack>
  );
}

function Stream({
  s,
  root,
  range,
  onOpen,
}: {
  s: StreamInfo;
  root: string;
  range: [number, number];
  onOpen: (path: string) => void;
}) {
  const [files, setFiles] = useState(false);
  return (
    <Card withBorder padding="sm" data-testid={`stream-${s.id}`}>
      <Stack gap={6}>
        <Group justify="space-between">
          <Group gap="xs">
            <Text fw={600} ff="monospace">
              {s.id}
            </Text>
            <Badge variant="light">{s.format}</Badge>
            <Badge variant="outline">{s.sampling}</Badge>
            {s.unreadable > 0 && (
              <Badge color="red">{t("data.unreadable", { n: s.unreadable })}</Badge>
            )}
          </Group>
          <Button size="compact-xs" variant="subtle" onClick={() => setFiles((v) => !v)}>
            {files ? t("data.hideFiles") : t("data.showFiles")}
          </Button>
        </Group>
        <Text size="xs" c="dimmed" ff="monospace">
          {s.sources.join(", ")}
          {s.pattern ? ` · ${s.pattern}` : ""}
        </Text>
        <Text size="sm">
          {t("data.summary", {
            files: count(s.files),
            scanned: count(s.scanned),
            records: count(s.records),
            first: stamp(s.first),
            last: stamp(s.last),
          })}
        </Text>
        <Coverage spans={s.coverage} range={range} label={t("data.coverage", { id: s.id })} />
        {s.missing.length > 0 && (
          <Alert color="orange" title={t("data.missing")} p="xs">
            {s.missing.map((m) => (
              <Text key={m} size="xs" ff="monospace">
                {m}
              </Text>
            ))}
          </Alert>
        )}
        {s.layouts.length > 1 && (
          <Stack gap={2}>
            <Text size="xs" fw={600}>
              {t("data.layouts")}
            </Text>
            {s.layouts.map((l, i) => {
              const prev = s.layouts[i - 1];
              const added = prev ? l.columns.filter((c) => !prev.columns.includes(c)) : [];
              const removed = prev ? prev.columns.filter((c) => !l.columns.includes(c)) : [];
              return (
                <Text
                  key={`${l.since}|${l.step_s}|${l.columns.join(",")}`}
                  size="xs"
                  ff="monospace"
                >
                  {stamp(l.since)} · {t("data.layoutFiles", { n: l.files })} · {l.step_s ?? "—"} s
                  {added.length > 0 && ` · +${added.join(" +")}`}
                  {removed.length > 0 && ` · −${removed.join(" −")}`}
                  {i === 0 && ` · ${t("data.layoutColumns", { n: l.columns.length })}`}
                </Text>
              );
            })}
          </Stack>
        )}
        {s.issues.length > 0 && (
          <List size="xs" c="orange">
            {s.issues.map((issue) => (
              <List.Item key={issue}>{issue}</List.Item>
            ))}
          </List>
        )}
        {files && <Files root={root} stream={s.id} onOpen={onOpen} />}
      </Stack>
    </Card>
  );
}

export function Streams({
  root,
  streams,
  onOpen,
}: {
  root: string;
  streams: StreamInfo[];
  onOpen: (path: string) => void;
}) {
  const spans = streams.flatMap((s) => s.coverage);
  const range: [number, number] = spans.length
    ? [Math.min(...spans.map((x) => x[0] ?? 0)), Math.max(...spans.map((x) => x[1] ?? 0))]
    : [0, 1];
  if (streams.length === 0) return <Text c="dimmed">{t("data.noStreams")}</Text>;
  return (
    <Stack gap="sm">
      {streams.map((s) => (
        <Stream key={s.id} s={s} root={root} range={range} onOpen={onOpen} />
      ))}
    </Stack>
  );
}
