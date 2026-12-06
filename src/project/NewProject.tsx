// SPDX-License-Identifier: AGPL-3.0-or-later
// New project: a folder, the site's name and, optionally, data to draft the station
// from (files or folders; they stay where they are).
import { ActionIcon, Alert, Button, Group, Modal, Stack, Text, TextInput } from "@mantine/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import { call, errorMessage, type ProjectInfo } from "../engine";
import { t } from "../i18n";

interface Props {
  opened: boolean;
  onClose: () => void;
  onCreated: (p: ProjectInfo) => void;
}

export function NewProject({ opened, onClose, onCreated }: Props) {
  const [folder, setFolder] = useState("");
  const [name, setName] = useState("");
  const [sources, setSources] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pickFolder = async () => {
    const p = await open({ directory: true, title: t("new.folder") });
    if (typeof p === "string") {
      setFolder(p);
      if (!name) setName(p.split(/[\\/]/).filter(Boolean).pop() ?? "");
    }
  };
  const addData = async (directory: boolean) => {
    const p = await open({ directory, multiple: true, title: t("new.addData") });
    const list = Array.isArray(p) ? p : typeof p === "string" ? [p] : [];
    setSources((s) => [...s, ...list.filter((x) => !s.includes(x))]);
  };
  const create = () => {
    setBusy(true);
    setError(null);
    call("project.create", { path: folder.trim(), name: name.trim(), sources })
      .then(onCreated)
      .catch((e: unknown) => setError(errorMessage(e)))
      .finally(() => setBusy(false));
  };

  return (
    <Modal opened={opened} onClose={onClose} title={t("start.newProject")} size="lg">
      <Stack gap="sm">
        <Group align="flex-end" gap="xs">
          <TextInput
            label={t("new.folder")}
            description={t("new.folderHelp")}
            value={folder}
            onChange={(e) => setFolder(e.currentTarget.value)}
            style={{ flex: 1 }}
          />
          <Button variant="default" onClick={pickFolder}>
            {t("new.browse")}
          </Button>
        </Group>
        <TextInput
          label={t("new.name")}
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
        />
        <Stack gap={4}>
          <Text size="sm" fw={500}>
            {t("new.data")}
          </Text>
          <Text size="xs" c="dimmed">
            {t("new.dataHelp")}
          </Text>
          {sources.map((s) => (
            <Group key={s} gap="xs" wrap="nowrap">
              <Text size="xs" ff="monospace" style={{ flex: 1 }} truncate>
                {s}
              </Text>
              <ActionIcon
                size="xs"
                variant="subtle"
                aria-label={t("new.remove")}
                onClick={() => setSources((x) => x.filter((y) => y !== s))}
              >
                ×
              </ActionIcon>
            </Group>
          ))}
          <Group gap="xs">
            <Button size="compact-xs" variant="default" onClick={() => addData(true)}>
              {t("new.addFolder")}
            </Button>
            <Button size="compact-xs" variant="default" onClick={() => addData(false)}>
              {t("new.addFiles")}
            </Button>
          </Group>
        </Stack>
        {error && <Alert color="red">{error}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t("new.cancel")}
          </Button>
          <Button onClick={create} loading={busy} disabled={!folder.trim() || !name.trim()}>
            {t("new.create")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
