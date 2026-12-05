// SPDX-License-Identifier: AGPL-3.0-or-later
import { Alert, Button, Container, Group, Loader, Stack, Text, Title } from "@mantine/core";
import { useEffect, useState } from "react";
import { call, errorMessage, type Hello } from "./engine";
import { t } from "./i18n";
import { Inspector } from "./inspector/Inspector";

type EngineState =
  | { kind: "starting" }
  | { kind: "ready"; hello: Hello }
  | { kind: "failed"; message: string };

type View = "start" | "inspector";

export function App() {
  const [engine, setEngine] = useState<EngineState>({ kind: "starting" });
  const [view, setView] = useState<View>("start");

  useEffect(() => {
    call("app.hello", {})
      .then((hello) => setEngine({ kind: "ready", hello }))
      .catch((e: unknown) => setEngine({ kind: "failed", message: errorMessage(e) }));
  }, []);

  if (view === "inspector") {
    return (
      <Container fluid py="md">
        <Inspector onBack={() => setView("start")} />
      </Container>
    );
  }

  return (
    <Container size="sm" py="xl">
      <Stack gap="lg">
        <div>
          <Title order={1}>{t("app.name")}</Title>
          <Text c="dimmed">{t("start.title")}</Text>
        </div>
        <Group>
          {(["start.newProject", "start.openProject"] as const).map((k) => (
            <Button key={k} variant="default" disabled title={t("start.comingSoon")}>
              {t(k)}
            </Button>
          ))}
          <Button
            variant="default"
            disabled={engine.kind !== "ready"}
            onClick={() => setView("inspector")}
          >
            {t("start.tools")}
          </Button>
        </Group>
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
    </Container>
  );
}
