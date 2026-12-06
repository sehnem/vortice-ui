// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  Alert,
  Button,
  Container,
  Group,
  Loader,
  Paper,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { call, errorMessage, type Hello, type ProjectInfo } from "./engine";
import { t } from "./i18n";
import { Inspector } from "./inspector/Inspector";
import { NewProject } from "./project/NewProject";
import { Project } from "./project/Project";
import { forget, type Recent, recentProjects, remember } from "./recent";

type EngineState =
  | { kind: "starting" }
  | { kind: "ready"; hello: Hello }
  | { kind: "failed"; message: string };

type View = { kind: "start" } | { kind: "inspector" } | { kind: "project"; info: ProjectInfo };

export function App() {
  const [engine, setEngine] = useState<EngineState>({ kind: "starting" });
  const [view, setView] = useState<View>({ kind: "start" });
  const [recent, setRecent] = useState<Recent[]>(recentProjects);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<{ message: string; root?: string } | null>(null);

  useEffect(() => {
    call("app.hello", {})
      .then((hello) => setEngine({ kind: "ready", hello }))
      .catch((e: unknown) => setEngine({ kind: "failed", message: errorMessage(e) }));
  }, []);

  const show = (info: ProjectInfo) => {
    setRecent(remember({ root: info.root, name: info.name, site: info.site }));
    setError(null);
    setCreating(false);
    setView({ kind: "project", info });
  };
  const openPath = (path: string) =>
    call("project.open", { path })
      .then(show)
      .catch((e: unknown) => setError({ message: errorMessage(e), root: path }));
  const chooseProject = async () => {
    const p = await open({ directory: true, title: t("start.openProject") });
    if (typeof p === "string") await openPath(p);
  };

  if (view.kind === "inspector") {
    return (
      <Container fluid py="md">
        <Inspector onBack={() => setView({ kind: "start" })} />
      </Container>
    );
  }
  if (view.kind === "project") {
    return (
      <Container fluid py="md">
        <Project
          key={view.info.root}
          initial={view.info}
          onClose={() => setView({ kind: "start" })}
        />
      </Container>
    );
  }

  const ready = engine.kind === "ready";
  return (
    <Container size="sm" py="xl">
      <Stack gap="lg">
        <div>
          <Title order={1}>{t("app.name")}</Title>
          <Text c="dimmed">{t("start.title")}</Text>
        </div>
        <Group>
          <Button variant="default" disabled={!ready} onClick={() => setCreating(true)}>
            {t("start.newProject")}
          </Button>
          <Button variant="default" disabled={!ready} onClick={chooseProject}>
            {t("start.openProject")}
          </Button>
          <Button
            variant="default"
            disabled={!ready}
            onClick={() => setView({ kind: "inspector" })}
          >
            {t("start.tools")}
          </Button>
        </Group>
        {error && (
          <Alert color="red" withCloseButton onClose={() => setError(null)}>
            <Text size="sm">{error.message}</Text>
            {error.root && recent.some((r) => r.root === error.root) && (
              <Button
                mt="xs"
                size="compact-xs"
                variant="default"
                onClick={() => {
                  setRecent(forget(error.root ?? ""));
                  setError(null);
                }}
              >
                {t("start.forget")}
              </Button>
            )}
          </Alert>
        )}
        {recent.length > 0 && (
          <Stack gap={4}>
            <Text size="sm" fw={600}>
              {t("start.recent")}
            </Text>
            {recent.map((r) => (
              <UnstyledButton key={r.root} disabled={!ready} onClick={() => openPath(r.root)}>
                <Paper withBorder p="xs">
                  <Group justify="space-between" wrap="nowrap">
                    <Text size="sm" fw={500}>
                      {r.name}
                      {r.site && r.site !== r.name ? ` · ${r.site}` : ""}
                    </Text>
                    <Text size="xs" c="dimmed" ff="monospace" truncate>
                      {r.root}
                    </Text>
                  </Group>
                </Paper>
              </UnstyledButton>
            ))}
          </Stack>
        )}
        {engine.kind === "starting" && (
          <Group gap="xs">
            <Loader size="xs" />
            <Text size="sm">{t("engine.starting")}</Text>
          </Group>
        )}
        {engine.kind === "failed" && (
          <Alert color="red" title={t("engine.failed")}>
            {engine.message}
          </Alert>
        )}
        {engine.kind === "ready" && (
          <Text size="sm" c="dimmed" data-testid="versions">
            {t("engine.versions", { ...engine.hello, tob: engine.hello.tob ?? t("engine.noTob") })}
          </Text>
        )}
      </Stack>
      <NewProject opened={creating} onClose={() => setCreating(false)} onCreated={show} />
    </Container>
  );
}
