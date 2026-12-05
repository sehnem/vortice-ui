// SPDX-License-Identifier: LicenseRef-Proprietary
import { Alert, Button, Container, Group, Loader, Stack, Text, Title } from "@mantine/core";
import { useEffect, useState } from "react";
import { call, type EngineError, type Hello } from "./engine";
import { t } from "./i18n";

type EngineState =
  | { kind: "starting" }
  | { kind: "ready"; hello: Hello }
  | { kind: "failed"; message: string };

function message(e: unknown): string {
  if (typeof e === "string") return e;
  if (e && typeof e === "object" && "message" in e) return String((e as EngineError).message);
  return String(e);
}

export function App() {
  const [engine, setEngine] = useState<EngineState>({ kind: "starting" });

  useEffect(() => {
    call("app.hello", {})
      .then((hello) => setEngine({ kind: "ready", hello }))
      .catch((e: unknown) => setEngine({ kind: "failed", message: message(e) }));
  }, []);

  return (
    <Container size="sm" py="xl">
      <Stack gap="lg">
        <div>
          <Title order={1}>{t("app.name")}</Title>
          <Text c="dimmed">{t("start.title")}</Text>
        </div>
        <Group>
          {(["start.newProject", "start.openProject", "start.tools"] as const).map((k) => (
            <Button
              key={k}
              variant="default"
              disabled
              title={t("start.comingWith", { milestone: "M1" })}
            >
              {t(k)}
            </Button>
          ))}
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
