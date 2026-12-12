// SPDX-License-Identifier: AGPL-3.0-or-later
import { Alert, Button, Group, Loader, Stack, Text, Title } from "@mantine/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { call, errorMessage, type Hello, type ProjectInfo } from "./engine";
import { t } from "./i18n";
import { Inspector } from "./inspector/Inspector";
import { NewProject } from "./project/NewProject";
import { Project } from "./project/Project";
import { type SiteAction, Sites } from "./project/Sites";
import { forget, type Recent, recentProjects, remember } from "./recent";
import { Brand, Icon, ThemeToggle } from "./ui";

type EngineState =
  | { kind: "starting" }
  | { kind: "ready"; hello: Hello }
  | { kind: "failed"; message: string };

type View =
  | { kind: "start" }
  | { kind: "inspector" }
  | { kind: "project"; info: ProjectInfo; action: SiteAction };

export function App() {
  const [engine, setEngine] = useState<EngineState>({ kind: "starting" });
  const [view, setView] = useState<View>({ kind: "start" });
  const [recent, setRecent] = useState<Recent[]>(recentProjects);
  const [creating, setCreating] = useState(false);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<{ message: string; root?: string } | null>(null);

  useEffect(() => {
    call("app.hello", {})
      .then((hello) => setEngine({ kind: "ready", hello }))
      .catch((e: unknown) => setEngine({ kind: "failed", message: errorMessage(e) }));
  }, []);

  const show = (info: ProjectInfo, action: SiteAction = "data") => {
    setRecent(remember({ root: info.root, name: info.name, site: info.site }));
    setError(null);
    setCreating(false);
    setView({ kind: "project", info, action });
  };
  const openPath = async (path: string, action: SiteAction = "data") => {
    setOpening(true);
    try {
      show(await call("project.open", { path }), action);
    } catch (e: unknown) {
      setError({ message: errorMessage(e), root: path });
    } finally {
      setOpening(false);
    }
  };
  const chooseProject = async () => {
    const p = await open({ directory: true, title: t("start.openProject") });
    if (typeof p === "string") await openPath(p);
  };

  const header = (
    <header className="app-header">
      <Brand />
      <ThemeToggle />
    </header>
  );

  if (view.kind === "inspector") {
    return (
      <>
        {header}
        <main className="workspace">
          <Inspector backLabel={t("start.title")} onBack={() => setView({ kind: "start" })} />
        </main>
      </>
    );
  }
  if (view.kind === "project") {
    return (
      <>
        {header}
        <main className="workspace">
          <Project
            key={view.info.root}
            initial={view.info}
            initialAction={view.action}
            onClose={() => {
              setRecent(recentProjects());
              setView({ kind: "start" });
            }}
          />
        </main>
      </>
    );
  }

  const ready = engine.kind === "ready" && !opening;
  return (
    <>
      {header}
      <main className="start-page">
        <section className="start-heading">
          <Title order={1}>{t("start.title")}</Title>
          <Text c="dimmed" size="sm" mt={8}>
            {t("start.description")}
          </Text>
        </section>
        <Group className="sites-toolbar" mb="md" mt="sm">
          <Button
            disabled={!ready}
            leftSection={<Icon name="plus" size={16} />}
            onClick={() => setCreating(true)}
          >
            {t("start.newProject")}
          </Button>
          <Button
            disabled={!ready}
            variant="default"
            leftSection={<Icon name="folder" size={16} />}
            onClick={() => void chooseProject()}
          >
            {t("start.openProject")}
          </Button>
          <Button disabled={!ready} variant="subtle" onClick={() => setView({ kind: "inspector" })}>
            {t("start.tools")}
          </Button>
        </Group>
        <Stack gap="lg">
          {opening && (
            <Text size="sm" role="status">
              {t("sites.opening")}
            </Text>
          )}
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
          <Sites
            sites={recent}
            ready={ready}
            onOpen={(root, action) => void openPath(root, action)}
            onRemove={(root) => setRecent(forget(root))}
          />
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
            <Group gap="xs" className="engine-footer">
              <span className="status-dot" />
              <Text size="sm" c="dimmed" data-testid="versions">
                {t("engine.versions", {
                  ...engine.hello,
                  tob: engine.hello.tob ?? t("engine.noTob"),
                })}
              </Text>
            </Group>
          )}
        </Stack>
        <NewProject opened={creating} onClose={() => setCreating(false)} onCreated={show} />
      </main>
    </>
  );
}
