// SPDX-License-Identifier: AGPL-3.0-or-later
// Data → Streams: each stream of the station with its files, span, coverage, column
// layout changes and issues, described from the project's file index.
import { Alert, Badge, Button, Card, Group, List, Stack, Table, Text } from "@mantine/core";
import { useCallback, useEffect, useState } from "react";
import { call, errorMessage, type FilePage, type StreamInfo } from "../engine";
import { bytes, count, isoFromMs, stamp } from "../format";
import { t } from "../i18n";
import { Icon } from "../ui";
import { Coverage } from "./Coverage";

function Files({
  root,
  stream,
  onOpen,
}: {
  root: string;
  stream: string;
  onOpen: (path: string, table?: string, stream?: string) => void;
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
    <Stack gap={4} style={{ overflowX: "auto" }}>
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
            <Table.Tr key={f.path} title={f.path}>
              <Table.Td ff="monospace">
                <Button
                  variant="subtle"
                  size="compact-xs"
                  onClick={() => onOpen(f.path, f.table, stream)}
                >
                  {f.name}
                </Button>
              </Table.Td>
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
  onEdit,
  onMap,
}: {
  s: StreamInfo;
  root: string;
  range: [number, number];
  onOpen: (path: string, table?: string, stream?: string) => void;
  onEdit?: (id: string) => void;
  onMap?: (id: string) => void;
}) {
  const [files, setFiles] = useState(false);
  return (
    <Card className="stream-card" withBorder padding="lg" data-testid={`stream-${s.id}`}>
      <Stack gap={14}>
        <Group justify="space-between">
          <Group gap="xs">
            <Icon name="layers" size={18} />
            <Text className="stream-name" fw={600} ff="monospace">
              {s.id}
            </Text>
            <Badge variant="light">{s.format}</Badge>
            <Badge variant="light" color="gray">
              {s.sampling}
            </Badge>
            {s.unreadable > 0 && (
              <Badge color="red">{t("data.unreadable", { n: s.unreadable })}</Badge>
            )}
          </Group>
          <Group gap="xs">
            {onMap && (
              <Button size="compact-xs" onClick={() => onMap(s.id)}>
                {t("mapping.mapColumns")}
              </Button>
            )}
            {onEdit && (
              <Button size="compact-xs" variant="default" onClick={() => onEdit(s.id)}>
                {t("stream.edit")}
              </Button>
            )}
            <Button size="compact-xs" variant="subtle" onClick={() => setFiles((v) => !v)}>
              {files ? t("data.hideFiles") : t("data.showFiles")}
            </Button>
          </Group>
        </Group>
        <Text
          className="stream-source"
          size="xs"
          c="dimmed"
          ff="monospace"
          title={s.sources.slice(0, 3).join("\n")}
        >
          {s.sources.every((source) => source.startsWith(`data/${s.id}/`))
            ? t("data.managedSource", { id: s.id })
            : s.sources.slice(0, 3).join(", ")}
          {s.sources.length > 3 &&
            !s.sources[0]?.startsWith(`data/${s.id}/`) &&
            ` · ${t("data.moreSources", { n: s.sources.length - 3 })}`}
          {s.pattern ? ` · ${s.pattern}` : ""}
        </Text>
        <div className="stream-stats">
          <span>
            <strong>{count(s.records)}</strong> {t("data.recordLabel")}
          </span>
          <span>
            <strong>{count(s.files)}</strong>{" "}
            {t(s.files === 1 ? "data.fileSingle" : "data.fileLabel")}
          </span>
          {s.scanned < s.files && <span>{t("project.filesDetail", { n: count(s.scanned) })}</span>}
          <span>
            {s.layouts[0] ? t("data.layoutColumns", { n: s.layouts[0].columns.length }) : ""}
          </span>
        </div>
        <Text size="xs" c="dimmed" style={{ overflowWrap: "anywhere" }}>
          {stamp(s.first)} → {stamp(s.last)}
        </Text>
        <div>
          <Coverage spans={s.coverage} range={range} label={t("data.coverage", { id: s.id })} />
          <div className="coverage-caption">
            <span>{isoFromMs(range[0]).slice(0, 10)}</span>
            <span>{isoFromMs(range[1]).slice(0, 10)}</span>
          </div>
        </div>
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
  onEdit,
  mapped,
  onMap,
}: {
  /** Streams whose columns are already connected to sensors. */
  mapped?: Set<string>;
  root: string;
  streams: StreamInfo[];
  onOpen: (path: string, table?: string, stream?: string) => void;
  onEdit?: (id: string) => void;
  onMap?: (id: string) => void;
}) {
  const spans = streams.flatMap((s) => s.coverage);
  const range: [number, number] = spans.length
    ? spans.reduce<[number, number]>(
        ([lo, hi], x) => [Math.min(lo, x[0] ?? 0), Math.max(hi, x[1] ?? 0)],
        [Infinity, -Infinity],
      )
    : [0, 1];
  if (streams.length === 0)
    return (
      <div className="empty-state">
        <div className="icon-tile">
          <Icon name="layers" size={25} />
        </div>
        <Text fw={500}>{t("data.noStreams")}</Text>
        <Text size="sm" c="dimmed" mt={8}>
          {t("data.emptyHelp")}
        </Text>
      </div>
    );
  return (
    <Stack gap="sm">
      {streams.map((s) => (
        <Stream
          key={s.id}
          s={s}
          root={root}
          range={range}
          onOpen={onOpen}
          onEdit={onEdit}
          onMap={mapped?.has(s.id) ? undefined : onMap}
        />
      ))}
    </Stack>
  );
}
