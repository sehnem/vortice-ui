// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Code,
  Group,
  Loader,
  Modal,
  NumberInput,
  Radio,
  ScrollArea,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Tabs,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useMemo, useState } from "react";
import { call, errorMessage, runJob, type Sample, type Stream } from "../engine";
import { t } from "../i18n";
import { Icon } from "../ui";
import { SamplingInput } from "./SamplingInput";
import { timezoneOptions } from "./timezones";

interface Form {
  id: string;
  format: Stream["format"];
  mode: "files" | "paths";
  sources: string;
  pattern: string;
  sampling: string;
  timestamp: string;
  reference: "start" | "end" | "middle";
  timezone: string;
  timeFormat: string;
  delimiter: string;
  headerRows: number;
  hasHeader: boolean;
  missing: string;
}

const EMPTY: Form = {
  id: "",
  format: "csv",
  mode: "files",
  sources: "",
  pattern: "",
  sampling: "",
  timestamp: "TIMESTAMP",
  reference: "end",
  timezone: "",
  timeFormat: "",
  delimiter: ",",
  headerRows: 0,
  hasHeader: true,
  missing: "",
};

function fromStream(s: Stream): Form {
  return {
    id: s.id,
    format: s.format,
    mode: s.files?.length ? "files" : "paths",
    sources: (s.files?.length ? s.files : (s.paths ?? [])).join("\n"),
    pattern: s.pattern ?? "",
    sampling: s.sampling,
    timestamp: s.timestamp?.column ?? "TIMESTAMP",
    reference: s.timestamp?.reference ?? "end",
    timezone: s.timestamp?.timezone ?? "UTC",
    timeFormat: s.timestamp?.format ?? "",
    delimiter: s.delimiter ?? ",",
    headerRows: s.header_rows ?? 0,
    hasHeader: s.has_header ?? true,
    missing: (s.missing ?? []).join("\n"),
  };
}

function definition(f: Form): Stream {
  const sources = f.sources
    .split("\n")
    .map((p) => p.trim())
    .filter(Boolean);
  return {
    id: f.id.trim(),
    format: f.format,
    files: f.mode === "files" ? sources : [],
    paths: f.mode === "paths" ? sources : [],
    pattern: f.mode === "paths" && f.pattern ? f.pattern : null,
    sampling: f.sampling,
    timestamp: {
      column: f.timestamp,
      reference: f.reference,
      timezone: f.timezone,
      format: f.timeFormat || null,
    },
    delimiter: f.delimiter,
    header_rows: f.headerRows,
    has_header: f.hasHeader,
    missing: f.missing.split("\n").filter((s) => s.length > 0),
  };
}

export function StreamEditor({
  root,
  streamId,
  onClose,
  onSaved,
}: {
  root: string;
  streamId: string | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [form, setForm] = useState<Form>(EMPTY);
  const [hash, setHash] = useState<string | null>(null);
  const [samplePath, setSamplePath] = useState("");
  const [preview, setPreview] = useState<{ key: string; sample: Sample } | null>(null);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<string | null>(null);
  const [progress, setProgress] = useState("");
  const stream = useMemo(() => definition(form), [form]);
  const key = JSON.stringify([stream, samplePath, hash]);
  const current = preview?.key === key ? preview.sample : null;
  const zones = useMemo(
    () =>
      timezoneOptions(
        t("import.suggestedZones"),
        t("import.allZones"),
        t("import.fixedZones"),
        form.timezone,
      ),
    [form.timezone],
  );

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        if (streamId) {
          const result = await call("streams.get", { path: root, stream_id: streamId });
          if (active) {
            setForm(fromStream(result.stream));
            setHash(result.station_hash);
          }
        } else {
          const result = await call("streams.version", { path: root });
          if (active) setHash(result.station_hash);
        }
      } catch (e) {
        if (active) setError(errorMessage(e));
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [root, streamId]);

  useEffect(() => {
    if (!hash || !stream.id || !(stream.files?.length || stream.paths?.length)) {
      setReading(false);
      setPreview(null);
      return;
    }
    let active = true;
    setReading(true);
    const timer = setTimeout(() => {
      call("streams.preview", {
        path: root,
        station_hash: hash,
        stream,
        sample: samplePath || null,
        rows: 20,
      })
        .then((sample) => {
          if (active) {
            setPreview({ key, sample });
            setError(null);
          }
        })
        .catch((e: unknown) => {
          if (active) {
            setPreview(null);
            setError(errorMessage(e));
          }
        })
        .finally(() => {
          if (active) setReading(false);
        });
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [hash, key, root, stream, samplePath]);

  const change = <K extends keyof Form>(field: K, value: Form[K]) => {
    setConfirmed(false);
    setForm((f) => ({ ...f, [field]: value }));
  };

  const choose = async (directory: boolean) => {
    try {
      const picked = await open({ directory, multiple: true, title: t("stream.sources") });
      const paths = Array.isArray(picked) ? picked : typeof picked === "string" ? [picked] : [];
      if (!paths.length) return;
      const detected = directory ? null : await call("streams.detect", { path: paths[0] ?? "" });
      setConfirmed(false);
      setSamplePath("");
      setForm((f) => ({
        ...f,
        sources: paths.join("\n"),
        mode: directory ? "paths" : "files",
        pattern: directory ? f.pattern || "*" : "",
        format: (detected?.format as Stream["format"]) ?? f.format,
      }));
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const save = async () => {
    if (!hash || !current?.token) return;
    setBusy(true);
    setError(null);
    try {
      const done = await runJob(
        () =>
          call("streams.save", {
            path: root,
            station_hash: hash,
            stream,
            sample: samplePath || null,
            rows: 20,
            token: current.token ?? "",
            create: streamId === null,
            confirmed,
          }),
        (p) => setProgress(p.message ?? ""),
        setJob,
      );
      if (!done.ok && !done.cancelled) throw new Error(done.error ?? "");
      await onSaved();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      setJob(null);
    }
  };

  if (!hash) {
    return (
      <Modal
        opened
        onClose={onClose}
        size="xl"
        title={streamId ? t("stream.edit") : t("stream.new")}
      >
        {error ? (
          <Alert color="red">{error}</Alert>
        ) : (
          <Group>
            <Loader size="xs" />
            <Text>{t("stream.loading")}</Text>
          </Group>
        )}
      </Modal>
    );
  }

  return (
    <Modal
      opened
      onClose={onClose}
      size={1240}
      title={streamId ? t("stream.edit") : t("stream.new")}
      closeOnClickOutside={!busy}
      closeOnEscape={!busy}
      withCloseButton={!busy}
    >
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          {t("stream.help")}
        </Text>
        <div className="editor-layout">
          <Stack gap="md">
            <Text className="eyebrow">{t("stream.readerSection")}</Text>
            <SimpleGrid cols={{ base: 1, sm: 2 }}>
              <TextInput
                label={t("stream.id")}
                value={form.id}
                disabled={!!streamId || busy}
                onChange={(e) => change("id", e.currentTarget.value)}
              />
              <Select
                label={t("stream.format")}
                data={["csv", "toa5", "tob", "ghg", "ghg_biomet", "parquet"]}
                value={form.format}
                disabled={busy}
                allowDeselect={false}
                onChange={(v) => change("format", v as Stream["format"])}
              />
            </SimpleGrid>
            <Radio.Group
              label={t("stream.sources")}
              value={form.mode}
              onChange={(v) => change("mode", v as Form["mode"])}
            >
              <Group mt={4}>
                <Radio disabled={busy} value="files" label={t("stream.explicitFiles")} />
                <Radio disabled={busy} value="paths" label={t("stream.folders")} />
              </Group>
            </Radio.Group>
            <Textarea
              label={form.mode === "files" ? t("stream.filePaths") : t("stream.folderPaths")}
              description={t("stream.pathsHelp")}
              value={form.sources}
              minRows={2}
              maxRows={5}
              autosize
              disabled={busy}
              onChange={(e) => change("sources", e.currentTarget.value)}
            />
            <Group>
              <Button
                variant="default"
                size="compact-sm"
                disabled={busy}
                onClick={() => void choose(false)}
              >
                {t("new.addFiles")}
              </Button>
              <Button
                variant="default"
                size="compact-sm"
                disabled={busy}
                onClick={() => void choose(true)}
              >
                {t("new.addFolder")}
              </Button>
            </Group>
            {form.mode === "paths" && (
              <TextInput
                label={t("stream.pattern")}
                value={form.pattern}
                disabled={busy}
                onChange={(e) => change("pattern", e.currentTarget.value)}
              />
            )}
            <Text className="eyebrow section-label">{t("stream.clockSection")}</Text>
            <SimpleGrid cols={{ base: 1, sm: 2 }}>
              <SamplingInput
                label={t("stream.sampling")}
                value={form.sampling}
                disabled={busy}
                onChange={(value) => change("sampling", value)}
              />
              <Select
                label={t("import.timezone")}
                placeholder={t("import.chooseTimezone")}
                data={zones}
                searchable
                clearable
                nothingFoundMessage={t("import.noTimezone")}
                value={form.timezone || null}
                disabled={busy}
                onChange={(v) => change("timezone", v ?? "")}
              />
              <TextInput
                label={t("stream.timestamp")}
                value={form.timestamp}
                disabled={busy}
                onChange={(e) => change("timestamp", e.currentTarget.value)}
              />
              <Select
                label={t("stream.reference")}
                allowDeselect={false}
                data={[
                  { value: "start", label: t("stream.start") },
                  { value: "end", label: t("stream.end") },
                  { value: "middle", label: t("stream.middle") },
                ]}
                value={form.reference}
                disabled={busy}
                onChange={(v) => change("reference", v as Form["reference"])}
              />
            </SimpleGrid>
            {(form.format === "csv" || form.format === "toa5") && (
              <Text className="eyebrow section-label">{t("stream.textSection")}</Text>
            )}
            {(form.format === "csv" || form.format === "toa5") && (
              <TextInput
                label={t("stream.timeFormat")}
                description={t("stream.timeFormatHelp")}
                value={form.timeFormat}
                disabled={busy}
                onChange={(e) => change("timeFormat", e.currentTarget.value)}
              />
            )}
            {form.format === "csv" && (
              <SimpleGrid cols={{ base: 1, sm: 2 }}>
                <Select
                  label={t("stream.delimiter")}
                  allowDeselect={false}
                  data={[
                    { value: ",", label: t("stream.comma") },
                    { value: ";", label: t("stream.semicolon") },
                    { value: "\t", label: t("stream.tab") },
                    { value: "|", label: t("stream.pipe") },
                    { value: " ", label: t("stream.space") },
                    ...([",", ";", "\t", "|", " "].includes(form.delimiter)
                      ? []
                      : [{ value: form.delimiter, label: form.delimiter }]),
                  ]}
                  value={form.delimiter}
                  disabled={busy}
                  onChange={(v) => change("delimiter", v ?? ",")}
                />
                <NumberInput
                  label={t("stream.headerRows")}
                  min={0}
                  max={2000}
                  allowDecimal={false}
                  value={form.headerRows}
                  disabled={busy}
                  onChange={(v) => change("headerRows", Number(v) || 0)}
                />
                <Checkbox
                  label={t("stream.hasHeader")}
                  checked={form.hasHeader}
                  disabled={busy}
                  onChange={(e) => change("hasHeader", e.currentTarget.checked)}
                />
              </SimpleGrid>
            )}
            <Textarea
              label={t("stream.missing")}
              description={t(
                form.format === "parquet" ? "low.parquetMissing" : "stream.missingHelp",
              )}
              value={form.missing}
              disabled={busy}
              minRows={1}
              maxRows={3}
              autosize
              onChange={(e) => change("missing", e.currentTarget.value)}
            />
          </Stack>
          <Stack className="editor-preview" gap="md">
            <Group gap="xs">
              <Icon name="chart" />
              <Text fw={600}>{t("stream.preview")}</Text>
              {reading && <Loader size="xs" />}
              {current && <Badge variant="outline">{current.format_actual}</Badge>}
            </Group>
            <TextInput
              label={t("stream.samplePath")}
              description={t("stream.samplePathHelp")}
              value={samplePath}
              disabled={busy}
              onChange={(e) => {
                setSamplePath(e.currentTarget.value);
                setConfirmed(false);
              }}
            />
            <Text size="xs" c="dimmed">
              {t("stream.sampleOnly")}
            </Text>
            {current && (
              <>
                <Text size="xs" ff="monospace" style={{ overflowWrap: "anywhere" }}>
                  {current.path}
                </Text>
                {current.issues.length > 0 && (
                  <Alert color="red" title={t("stream.parseErrors")}>
                    {current.issues.map((issue) => (
                      <Text key={`${issue.record}|${issue.column}|${issue.message}`} size="xs">
                        {issue.record > 0 && `${t("stream.record")} ${issue.record} · `}
                        {issue.column && `${issue.column}: `}
                        {issue.message}
                        {issue.raw && <Code ml={4}>{issue.raw}</Code>}
                      </Text>
                    ))}
                  </Alert>
                )}
                <Tabs
                  defaultValue={current.issues.length ? "raw" : "records"}
                  key={current.token ?? "errors"}
                >
                  <Tabs.List>
                    <Tabs.Tab value="records">{t("stream.parsed")}</Tabs.Tab>
                    <Tabs.Tab value="raw" disabled={!current.raw_lines.length}>
                      {t("stream.raw")}
                    </Tabs.Tab>
                  </Tabs.List>
                  <Tabs.Panel value="records" pt="xs">
                    <ScrollArea w="100%" mah={340}>
                      <Table
                        className="preview-records"
                        fz="xs"
                        striped
                        withTableBorder
                        data-testid="stream-preview-records"
                      >
                        <Table.Thead>
                          <Table.Tr>
                            {current.columns.map((c, i) => (
                              <Table.Th key={c}>
                                {c}
                                <Text size="xs" c="dimmed">
                                  {current.types[i]}
                                </Text>
                              </Table.Th>
                            ))}
                          </Table.Tr>
                        </Table.Thead>
                        <Table.Tbody>
                          {current.records.map((row, i) => (
                            // biome-ignore lint/suspicious/noArrayIndexKey: Positions identify immutable sampled records, including identical rows.
                            <Table.Tr key={`${i}|${row[0]}`}>
                              {row.map((v, j) => (
                                <Table.Td key={current.columns[j]}>{v ?? "—"}</Table.Td>
                              ))}
                            </Table.Tr>
                          ))}
                        </Table.Tbody>
                      </Table>
                    </ScrollArea>
                  </Tabs.Panel>
                  <Tabs.Panel value="raw" pt="xs">
                    <Code block style={{ maxHeight: 240, overflow: "auto", whiteSpace: "pre" }}>
                      {current.raw_lines.join("\n")}
                    </Code>
                  </Tabs.Panel>
                </Tabs>
              </>
            )}
            {!current && !reading && !error && (
              <div className="preview-empty">
                <Text fw={500}>{t("stream.previewEmpty")}</Text>
                <Text size="xs" mt={8}>
                  {t("stream.previewEmptyHelp")}
                </Text>
              </div>
            )}
            {error && (
              <Alert color="red" role="alert">
                {error}
              </Alert>
            )}
            <Checkbox
              label={t("stream.confirm")}
              checked={confirmed}
              disabled={busy || !current?.token}
              onChange={(e) => setConfirmed(e.currentTarget.checked)}
            />
          </Stack>
        </div>
        {busy && (
          <Group>
            <Loader size="xs" />
            <Text size="xs">{progress}</Text>
            <Button
              variant="default"
              size="compact-xs"
              disabled={!job}
              onClick={() => job && call("jobs.cancel", { job })}
            >
              {t("project.cancel")}
            </Button>
          </Group>
        )}
        <Group className="modal-footer" justify="flex-end">
          <Button variant="default" disabled={busy} onClick={onClose}>
            {t("new.cancel")}
          </Button>
          <Button
            disabled={
              busy ||
              !hash ||
              !current?.token ||
              !confirmed ||
              !form.timezone ||
              !form.sampling.trim()
            }
            loading={busy}
            onClick={() => void save()}
          >
            {streamId ? t("stream.save") : t("stream.create")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
