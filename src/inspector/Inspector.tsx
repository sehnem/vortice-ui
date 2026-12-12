// SPDX-License-Identifier: AGPL-3.0-or-later
// Tools → file inspector: open one data file (dialog or drop), see what vortice reads
// from it (format, records, span, sampling, columns and units, facts) and plot columns.
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Group,
  Loader,
  Paper,
  ScrollArea,
  SimpleGrid,
  Stack,
  Table,
  Tabs,
  Text,
  Title,
} from "@mantine/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useRef, useState } from "react";
import { call, errorMessage, type FileInfo, type Series } from "../engine";
import { bytes, count, duration, isoFromMs, sampling, stamp } from "../format";
import { t } from "../i18n";
import { Icon } from "../ui";
import { defaultColumns } from "./columns";
import { SeriesPlots, type Window } from "./SeriesPlots";

const MAX_PLOTS = 16;
const PIXELS = 1200;

type Load =
  | { kind: "empty" }
  | { kind: "loading"; path: string }
  | { kind: "loaded"; info: FileInfo }
  | { kind: "failed"; path: string; message: string };

function Summary({ info }: { info: FileInfo }) {
  const span =
    info.first && info.last ? Date.parse(`${info.last}Z`) - Date.parse(`${info.first}Z`) : null;
  const rows: [string, string][] = [
    [t("inspector.format"), info.format],
    [t("inspector.records"), count(info.records)],
    [t("inspector.first"), stamp(info.first)],
    [t("inspector.last"), stamp(info.last)],
    [t("inspector.span"), span === null || Number.isNaN(span) ? "—" : duration(span)],
    [t("inspector.sampling"), sampling(info.step_s)],
    [t("inspector.size"), bytes(info.size_bytes)],
    [t("inspector.timestamp"), info.timestamp],
  ];
  return (
    <SimpleGrid
      className="inspector-summary"
      cols={{ base: 2, sm: 4 }}
      spacing="sm"
      data-testid="summary"
    >
      {rows.map(([k, v]) => (
        <Paper key={k} withBorder p="xs">
          <Text size="xs" c="dimmed">
            {k}
          </Text>
          <Text size="sm" ff="monospace">
            {v}
          </Text>
        </Paper>
      ))}
    </SimpleGrid>
  );
}

function Plots({ info, chosen }: { info: FileInfo; chosen: string[] }) {
  const [win, setWin] = useState<Window | null>(null);
  const [series, setSeries] = useState<Series | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const units = Object.fromEntries(info.columns.map((c) => [c.name, c.unit]));

  useEffect(() => {
    if (chosen.length === 0) {
      setSeries(null);
      return;
    }
    const id = ++request.current;
    setBusy(true);
    call("files.series", {
      path: info.path,
      ...(info.table && info.table !== "data" ? { table: info.table } : {}),
      ...(info.project ? { project: info.project, stream_id: info.stream_id } : {}),
      columns: chosen,
      start: win ? isoFromMs(win.startMs) : null,
      end: win ? isoFromMs(win.endMs) : null,
      pixels: PIXELS,
    })
      .then((s) => {
        if (id !== request.current) return;
        setSeries(s);
        setError(null);
      })
      .catch((e: unknown) => {
        if (id === request.current) setError(errorMessage(e));
      })
      .finally(() => {
        if (id === request.current) setBusy(false);
      });
  }, [info.path, info.table, info.project, info.stream_id, chosen, win]);

  if (chosen.length === 0) return <Text c="dimmed">{t("inspector.choose")}</Text>;
  return (
    <Stack gap="xs">
      <Group gap="xs">
        {busy && <Loader size="xs" />}
        {series && (
          <Text size="xs" c="dimmed" data-testid="plot-status">
            {t(series.mode === "exact" ? "inspector.exact" : "inspector.envelope", {
              records: count(series.records),
            })}
          </Text>
        )}
        {win && (
          <Button size="compact-xs" variant="subtle" onClick={() => setWin(null)}>
            {t("inspector.wholeFile")}
          </Button>
        )}
      </Group>
      {error && <Alert color="red">{error}</Alert>}
      {Object.entries(series?.skipped ?? {}).map(([name, why]) => (
        <Text key={name} size="xs" c="orange">
          {t("inspector.skipped", { name, why })}
        </Text>
      ))}
      {series && (
        <SeriesPlots series={series} units={units} onZoom={setWin} onReset={() => setWin(null)} />
      )}
      <Text size="xs" c="dimmed">
        {t("inspector.plotHelp")}
      </Text>
    </Stack>
  );
}

function Loaded({ info }: { info: FileInfo }) {
  const [chosen, setChosen] = useState<string[]>(() =>
    defaultColumns(info.columns.map((c) => c.name)),
  );
  const toggle = (name: string, on: boolean) =>
    setChosen((c) =>
      on
        ? info.columns.map((x) => x.name).filter((n) => n === name || c.includes(n))
        : c.filter((n) => n !== name),
    );

  return (
    <Stack gap="md">
      <Summary info={info} />
      <Tabs className="inspector-content" defaultValue="plot" keepMounted={false}>
        <Tabs.List>
          <Tabs.Tab value="plot">{t("inspector.plot")}</Tabs.Tab>
          <Tabs.Tab value="columns">
            {t("inspector.columns")} <Badge size="xs">{info.columns.length}</Badge>
          </Tabs.Tab>
          <Tabs.Tab value="facts">
            {t("inspector.facts")} <Badge size="xs">{info.facts.length}</Badge>
          </Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="plot" pt="sm">
          <div className="plot-layout">
            <ScrollArea.Autosize className="column-picker" mah={600} type="auto">
              <Text className="eyebrow" mb="md">
                {t("inspector.columns")}
              </Text>
              <Stack gap={4}>
                {info.columns.map((c) => (
                  <Checkbox
                    key={c.name}
                    size="xs"
                    label={c.unit ? `${c.name} (${c.unit})` : c.name}
                    checked={chosen.includes(c.name)}
                    disabled={!chosen.includes(c.name) && chosen.length >= MAX_PLOTS}
                    onChange={(e) => toggle(c.name, e.currentTarget.checked)}
                  />
                ))}
              </Stack>
            </ScrollArea.Autosize>
            <div style={{ flex: 1, minWidth: 0 }}>
              <Plots info={info} chosen={chosen} />
            </div>
          </div>
        </Tabs.Panel>
        <Tabs.Panel value="columns" pt="sm">
          <Table striped withTableBorder data-testid="columns">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>{t("inspector.column")}</Table.Th>
                <Table.Th>{t("inspector.unit")}</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {info.columns.map((c) => (
                <Table.Tr key={c.name}>
                  <Table.Td ff="monospace">{c.name}</Table.Td>
                  <Table.Td>{c.unit ?? "—"}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Tabs.Panel>
        <Tabs.Panel value="facts" pt="sm">
          <Table striped withTableBorder data-testid="facts">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>{t("inspector.key")}</Table.Th>
                <Table.Th>{t("inspector.value")}</Table.Th>
                <Table.Th>{t("inspector.source")}</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {info.facts.map((f) => (
                <Table.Tr key={f.key}>
                  <Table.Td ff="monospace">{f.key}</Table.Td>
                  <Table.Td>{String(f.value)}</Table.Td>
                  <Table.Td c="dimmed">{f.source}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}

export function Inspector({
  onBack,
  initialPath,
  initialTable,
  initialProject,
  initialStream,
  backLabel,
}: {
  onBack: () => void;
  initialPath?: string;
  initialTable?: string;
  initialProject?: string;
  initialStream?: string;
  backLabel?: string;
}) {
  const [load, setLoad] = useState<Load>({ kind: "empty" });
  const [over, setOver] = useState(false);

  const inspect = useCallback(
    (path: string, table?: string, project?: string, stream_id?: string) => {
      setLoad({ kind: "loading", path });
      call("files.inspect", {
        path,
        ...(table && table !== "data" ? { table } : {}),
        ...(project ? { project, stream_id } : {}),
      })
        .then((info) => setLoad({ kind: "loaded", info }))
        .catch((e: unknown) => setLoad({ kind: "failed", path, message: errorMessage(e) }));
    },
    [],
  );

  useEffect(() => {
    if (initialPath) inspect(initialPath, initialTable, initialProject, initialStream);
  }, [initialPath, initialTable, initialProject, initialStream, inspect]);

  const choose = async () => {
    const path = await open({ multiple: false, directory: false, title: t("inspector.open") });
    if (typeof path === "string") inspect(path);
  };

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let gone = false;
    getCurrentWebview()
      .onDragDropEvent((e) => {
        const p = e.payload;
        if (p.type === "over" || p.type === "enter") setOver(true);
        else if (p.type === "leave") setOver(false);
        else if (p.type === "drop") {
          setOver(false);
          const first = p.paths[0];
          if (first) inspect(first);
        }
      })
      .then((u) => {
        if (gone) u();
        else unlisten = u;
      })
      .catch(() => {});
    return () => {
      gone = true;
      unlisten?.();
    };
  }, [inspect]);

  const name = load.kind === "loaded" ? load.info.name : null;
  return (
    <Stack
      gap="md"
      style={over ? { outline: "2px dashed var(--mantine-color-blue-5)" } : undefined}
    >
      <Group justify="space-between">
        <Group gap="xs">
          <Button variant="subtle" size="compact-sm" onClick={onBack}>
            ← {backLabel ?? t("app.name")}
          </Button>
          <Title order={2} size="h3">
            {t("inspector.title")}
          </Title>
          {name && (
            <Text
              c="dimmed"
              ff="monospace"
              size="sm"
              title={load.kind === "loaded" ? load.info.path : ""}
            >
              {name}
            </Text>
          )}
        </Group>
        <Button leftSection={<Icon name="folder" size={16} />} onClick={choose}>
          {t("inspector.open")}
        </Button>
      </Group>
      {load.kind === "empty" && (
        <Paper className="empty-state" withBorder p="xl" ta="center">
          <div className="icon-tile">
            <Icon name="chart" size={26} />
          </div>
          <Text c="dimmed">{t("inspector.empty")}</Text>
        </Paper>
      )}
      {load.kind === "loading" && (
        <Group gap="xs">
          <Loader size="xs" />
          <Text size="sm">{t("inspector.reading", { path: load.path })}</Text>
        </Group>
      )}
      {load.kind === "failed" && (
        <Alert color="red" title={t("inspector.failed", { path: load.path })}>
          {load.message}
        </Alert>
      )}
      {load.kind === "loaded" && <Loaded key={load.info.path} info={load.info} />}
    </Stack>
  );
}
