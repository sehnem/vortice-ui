// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  Alert,
  Badge,
  Button,
  Group,
  Loader,
  Modal,
  Select,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type ConfigDocument,
  type ConfigIssue,
  call,
  type DateHint,
  errorMessage,
  type StreamInfo,
} from "../engine";
import { t } from "../i18n";
import { ColumnMapping } from "./ColumnMapping";
import { ProcessingEditor } from "./ProcessingEditor";
import { type FormContext, object, type Schema, type Value } from "./SchemaForm";
import { StationEditor } from "./StationEditor";

export function Configuration({
  root,
  kind,
  variants,
  onSaved,
  onDirty,
  view,
  initialStream,
  indexedStreams,
  area = "settings",
  onMapColumns,
  initialVariant,
}: {
  root: string;
  kind: "station" | "processing";
  variants: string[];
  onSaved: () => Promise<void>;
  onDirty: (dirty: boolean) => void;
  view?: "columns";
  initialStream?: string;
  indexedStreams?: StreamInfo[];
  area?: "sensors" | "settings";
  onMapColumns?: (sensor: string) => void;
  initialVariant?: string;
}) {
  const [variant, setVariant] = useState(initialVariant ?? variants[0] ?? "default");
  const [doc, setDoc] = useState<ConfigDocument | null>(null);
  const [values, setValues] = useState<Record<string, Value>>({});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<ConfigIssue[]>([]);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [copy, setCopy] = useState(false);
  const [discard, setDiscard] = useState<(() => void) | null>(null);
  const loadSequence = useRef(0);
  const changed = (next: boolean) => {
    setDirty(next);
    onDirty(next);
  };
  const accept = useCallback(
    (loaded: ConfigDocument) => {
      setDoc(loaded);
      setValues(loaded.values as Record<string, Value>);
      setDirty(false);
      onDirty(false);
      setIssues([]);
      setError(null);
    },
    [onDirty],
  );
  const load = useCallback(async () => {
    const sequence = ++loadSequence.current;
    setBusy(true);
    setError(null);
    // The previous document must never be editable under a different variant.
    setDoc(null);
    try {
      const loaded = await call("configuration.load", { path: root, kind, variant });
      if (sequence === loadSequence.current) accept(loaded);
    } catch (e) {
      if (sequence === loadSequence.current) setError(errorMessage(e));
    } finally {
      if (sequence === loadSequence.current) setBusy(false);
    }
  }, [root, kind, variant, accept]);
  useEffect(() => {
    void load();
    return () => {
      loadSequence.current++;
    };
  }, [load]);
  const edit = (next: Record<string, Value>) => {
    setValues(next);
    changed(true);
    setIssues([]);
  };
  const save = async () => {
    if (!doc) return;
    setBusy(true);
    setError(null);
    const p = {
      path: root,
      kind,
      variant,
      values,
      version: doc.version,
      station_version: doc.station_version,
    };
    try {
      const result = await call("configuration.validate", p);
      setIssues(result.issues);
      if (result.ok) {
        accept(await call("configuration.save", p));
        await onSaved();
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const navigate = (action: () => void) => {
    if (dirty) setDiscard(() => action);
    else action();
  };
  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const created = await call("configuration.create_variant", {
        path: root,
        name: newName,
        source: copy ? variant : null,
      });
      await onSaved();
      setVariant(created.variant);
      accept(created);
      setCreating(false);
      setNewName("");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const schema = doc?.schema_ as Schema | undefined;
  const liveHints: DateHint[] = (indexedStreams ?? []).flatMap((stream) => {
    if (kind !== "station") return [];
    const configured = Array.isArray(values.streams)
      ? values.streams.map(object).find((s) => s.id === stream.id)
      : undefined;
    const timezone = String(object(configured?.timestamp).timezone ?? "");
    return (
      [
        ["data_start", stream.first],
        ["data_end", stream.last],
      ] as const
    ).flatMap(([kind, value]) => (value ? [{ value, kind, source: stream.id, timezone }] : []));
  });
  const context: FormContext | null =
    schema && doc
      ? {
          schema,
          values,
          columns: {
            ...doc.columns,
            ...Object.fromEntries(
              (indexedStreams ?? [])
                .filter((s) => s.layouts.length)
                .map((s) => [s.id, [...new Set(s.layouts.flatMap((layout) => layout.columns))]]),
            ),
          },
          references: doc.references,
          dateHints: [
            ...doc.date_hints.filter(
              (h) => !liveHints.some((live) => live.source === h.source && live.kind === h.kind),
            ),
            ...liveHints,
          ],
          timezone: doc.timezone,
        }
      : null;
  return (
    <Stack gap="md">
      {kind === "processing" && (
        <Group justify="space-between" align="end">
          {kind === "processing" && (
            <div>
              <Title order={2} size="h3">
                {t("config.processing")}
              </Title>
              <Text size="xs" c="dimmed" mt={6}>
                {t("config.processingHelp")}
              </Text>
            </div>
          )}
          <Group align="end">
            {kind === "processing" && (
              <>
                <Select
                  label={t("config.variant")}
                  description="Each variant has its own settings and cumulative output. New variants start from the factory methods; copies retain the selected variant's settings."
                  data={variants}
                  value={variant}
                  disabled={busy}
                  onChange={(v) => v && navigate(() => setVariant(v))}
                />
                <Button
                  variant="default"
                  onClick={() =>
                    navigate(() => {
                      setCopy(false);
                      setCreating(true);
                    })
                  }
                >
                  {t("config.newVariant")}
                </Button>
                <Button
                  variant="default"
                  onClick={() =>
                    navigate(() => {
                      setCopy(true);
                      setCreating(true);
                    })
                  }
                >
                  {t("config.copyVariant")}
                </Button>
              </>
            )}
            {dirty && kind === "processing" && <Badge color="orange">{t("config.unsaved")}</Badge>}
          </Group>
        </Group>
      )}
      {error && (
        <Alert color="red" role="alert">
          {error}
          {!doc && !busy && (
            <Button variant="default" size="xs" mt="sm" onClick={() => void load()}>
              Retry loading configuration
            </Button>
          )}
        </Alert>
      )}
      {doc?.draft && kind !== "station" && <Alert color="orange">{t("config.draft")}</Alert>}
      {busy && !doc && <Loader size="sm" />}
      {doc && context && schema && (
        <>
          {kind === "station" ? (
            <fieldset className="configuration-fields" disabled={busy}>
              {view === "columns" ? (
                <ColumnMapping
                  root={root}
                  version={doc.version}
                  initialStream={initialStream}
                  context={context}
                  disabled={busy}
                  onChange={edit}
                />
              ) : (
                <StationEditor
                  area={area}
                  onMapColumns={onMapColumns}
                  context={context}
                  project={{ root, stationVersion: doc.station_version, variants, dirty }}
                  disabled={busy}
                  onChange={edit}
                />
              )}
            </fieldset>
          ) : (
            <fieldset className="configuration-fields" disabled={busy}>
              <ProcessingEditor context={context} onChange={edit} />
            </fieldset>
          )}
          {issues.length > 0 && (
            <Alert color="red" title={t("config.invalid")}>
              <Stack gap="xs">
                {issues.map((issue) => (
                  <Text key={`${issue.path}:${issue.message}`} size="sm">
                    <Text component="span" ff="monospace">
                      {issue.path}
                    </Text>
                    {issue.path && ": "}
                    {issue.message}
                  </Text>
                ))}
              </Stack>
            </Alert>
          )}
          <Group
            justify="space-between"
            className="configuration-footer"
            data-dirty={dirty || undefined}
          >
            <Group gap="sm">
              {dirty && <Badge color="orange">{t("config.unsaved")}</Badge>}
              <Text size="xs" c="dimmed" title={doc.file}>
                {dirty ? t("station.pendingChanges") : t("station.saved")}
              </Text>
            </Group>
            {dirty && (
              <Group>
                <Button
                  variant="default"
                  disabled={busy}
                  onClick={() => navigate(() => void load())}
                >
                  {t("config.discard")}
                </Button>
                <Button loading={busy} disabled={busy} onClick={() => void save()}>
                  {t("config.save")}
                </Button>
              </Group>
            )}
          </Group>
        </>
      )}
      <Modal
        opened={creating}
        onClose={() => setCreating(false)}
        title={t(copy ? "config.copyVariant" : "config.newVariant")}
        closeOnClickOutside={!busy}
        closeOnEscape={!busy}
        withCloseButton={!busy}
      >
        <Stack>
          <TextInput
            label={t("config.variantName")}
            value={newName}
            disabled={busy}
            onChange={(e) => setNewName(e.currentTarget.value)}
          />
          <Group justify="flex-end">
            <Button variant="default" disabled={busy} onClick={() => setCreating(false)}>
              {t("new.cancel")}
            </Button>
            <Button loading={busy} disabled={!newName.trim()} onClick={() => void create()}>
              {t("new.create")}
            </Button>
          </Group>
        </Stack>
      </Modal>
      <Modal opened={!!discard} onClose={() => setDiscard(null)} title={t("config.unsaved")}>
        <Stack>
          <Text size="sm">{t("config.discardHelp")}</Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setDiscard(null)}>
              {t("new.cancel")}
            </Button>
            <Button
              color="red"
              onClick={() => {
                const action = discard;
                setDiscard(null);
                changed(false);
                action?.();
              }}
            >
              {t("config.discard")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}
