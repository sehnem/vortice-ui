// SPDX-License-Identifier: AGPL-3.0-or-later
// Project identity only. The required setup opens Sensors before adding data.
import { Alert, Button, Group, Modal, Stack, TextInput } from "@mantine/core";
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pickFolder = async () => {
    const p = await open({ directory: true, title: t("new.folder") });
    if (typeof p === "string") {
      setFolder(p);
      if (!name) setName(p.split(/[\\/]/).filter(Boolean).pop() ?? "");
    }
  };
  const create = () => {
    setBusy(true);
    setError(null);
    call("project.create", { path: folder.trim(), name: name.trim(), sources: [] })
      .then(onCreated)
      .catch((e: unknown) => setError(errorMessage(e)))
      .finally(() => setBusy(false));
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t("start.newProject")}
      size="lg"
      closeOnClickOutside={!busy}
      closeOnEscape={!busy}
      withCloseButton={!busy}
    >
      <Stack gap="sm">
        <Group align="flex-end" gap="xs">
          <TextInput
            label={t("new.folder")}
            description={t("new.folderHelp")}
            value={folder}
            disabled={busy}
            onChange={(e) => setFolder(e.currentTarget.value)}
            style={{ flex: 1 }}
          />
          <Button variant="default" disabled={busy} onClick={pickFolder}>
            {t("new.browse")}
          </Button>
        </Group>
        <TextInput
          label={t("new.name")}
          value={name}
          disabled={busy}
          onChange={(e) => setName(e.currentTarget.value)}
        />
        {error && <Alert color="red">{error}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" disabled={busy} onClick={onClose}>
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
