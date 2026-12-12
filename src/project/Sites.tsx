// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  Alert,
  Badge,
  Button,
  Card,
  Group,
  Loader,
  Menu,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useEffect, useState } from "react";
import { call, errorMessage, type SiteOverview } from "../engine";
import { count, stamp } from "../format";
import { t } from "../i18n";
import type { Recent } from "../recent";
import { Icon } from "../ui";

export type SiteAction = "data" | "add_data" | "process";

export function Sites({
  sites,
  ready,
  onOpen,
  onRemove,
}: {
  sites: Recent[];
  ready: boolean;
  onOpen: (root: string, action: SiteAction) => void;
  onRemove: (root: string) => void;
}) {
  const [search, setSearch] = useState("");
  return (
    <Stack gap="lg">
      <details className="workflow-help">
        <summary>How to work with a site</summary>
        <ol>
          <li>Open or create a site, then add the files from your datalogger.</li>
          <li>
            Map the file columns to measurements and units, and register the sensors and their
            installation dates.
          </li>
          <li>Review the processing settings, check the data, and update the output.</li>
          <li>When more data arrives, add it to the same site and update the output.</li>
        </ol>
        <Text size="sm" c="dimmed">
          Each processing configuration has its own cumulative output. Review site history when
          instruments or conditions change.
        </Text>
      </details>
      {sites.length > 0 && (
        <TextInput
          maw={360}
          aria-label={t("sites.search")}
          placeholder={t("sites.search")}
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
          leftSection={<Icon name="search" size={16} />}
        />
      )}
      <div className="sites-grid">
        {sites.map((site) => (
          <SiteCard
            search={search}
            key={site.root}
            site={site}
            ready={ready}
            onOpen={onOpen}
            onRemove={() => onRemove(site.root)}
          />
        ))}
      </div>
      {sites.length > 0 && search.trim() && (
        <Card className="sites-no-matches" withBorder padding="lg">
          <Title order={2} size="h4">
            {t("sites.noMatches")}
          </Title>
          <Text c="dimmed" size="sm" mt="xs">
            {t("sites.searchHelp")}
          </Text>
        </Card>
      )}
      {!sites.length && (
        <Card withBorder padding="xl">
          <Title order={2} size="h3">
            {t("sites.empty")}
          </Title>
          <Text c="dimmed" size="sm" mt="xs">
            {t("sites.emptyHelp")}
          </Text>
        </Card>
      )}
      <Text size="xs" c="dimmed">
        {t("sites.cacheHelp")}
      </Text>
    </Stack>
  );
}

function SiteCard({
  site,
  ready,
  onOpen,
  onRemove,
  search,
}: {
  site: Recent;
  ready: boolean;
  onOpen: (root: string, action: SiteAction) => void;
  onRemove: () => void;
  search: string;
}) {
  const [overview, setOverview] = useState<SiteOverview | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!ready) return;
    let active = true;
    setLoading(true);
    void call("sites.overview", { path: site.root })
      .then((v) => {
        if (active) {
          setOverview(v);
          setError("");
        }
      })
      .catch((e) => {
        if (active) setError(errorMessage(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [site.root, ready]);
  const indexedFiles = overview?.streams.reduce((n, s) => n + s.indexed_files, 0) ?? 0;
  if (
    !`${overview?.site ?? ""} ${site.site ?? ""} ${site.name} ${site.root}`
      .toLowerCase()
      .includes(search.trim().toLowerCase())
  )
    return null;
  return (
    <Card withBorder padding="lg" className="site-card" data-testid={`site-${site.root}`}>
      <Group justify="space-between" align="start" wrap="nowrap">
        <div style={{ minWidth: 0, flex: 1, overflowWrap: "anywhere" }}>
          <Text className="eyebrow">{t("sites.site")}</Text>
          <Title order={2} size="h3" mt={6}>
            {overview?.site || site.site || site.name}
          </Title>
        </div>
        <Group gap="xs" wrap="nowrap" style={{ flexShrink: 0 }}>
          {loading && <Loader size="xs" />}
          <Menu position="bottom-end">
            <Menu.Target>
              <Button
                size="compact-xs"
                variant="subtle"
                aria-label={t("sites.options", { name: site.site || site.name })}
              >
                <Icon name="settings" size={16} />
              </Button>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item onClick={onRemove}>{t("sites.remove")}</Menu.Item>
              <Menu.Label>{t("sites.removeHelp")}</Menu.Label>
            </Menu.Dropdown>
          </Menu>
        </Group>
      </Group>
      <Text size="xs" c="dimmed" ff="monospace" mt="xs" style={{ overflowWrap: "anywhere" }}>
        {site.root}
      </Text>
      {error ? (
        <Alert color="orange" mt="md" title={t("sites.unavailable")}>
          {error}
        </Alert>
      ) : overview ? (
        <Stack gap="sm" my="md">
          <Group gap="xs">
            <Badge variant="light" color="gray">
              {t("sites.streams", { n: overview?.streams.length ?? 0 })}
            </Badge>
            {indexedFiles > 0 && (
              <Badge variant="light" color="gray">
                {t("sites.indexed", { n: count(indexedFiles) })}
              </Badge>
            )}
          </Group>
          {overview?.streams.slice(0, 2).map((s) => (
            <div key={s.id}>
              <Text size="xs" fw={600}>
                {s.id} · {s.sampling}
              </Text>
              <Text size="xs" c="dimmed">
                {s.last
                  ? `${t("sites.lastRecord")}: ${stamp(s.last)} · ${s.timezone}`
                  : t("sites.noIndex")}
              </Text>
            </div>
          ))}
          {overview.streams.length > 2 && (
            <Text size="xs" c="dimmed">
              {t("sites.moreStreams", { n: overview.streams.length - 2 })}
            </Text>
          )}
          <Text size="xs" c="dimmed">
            {overview?.last_run
              ? t("sites.lastRun", {
                  variant: overview.last_run.variant,
                  status: overview.last_run.status,
                })
              : t("sites.noRun")}
          </Text>
          {!!overview?.problems.length && (
            <Alert color="orange" py="xs">
              {t("sites.issues", { n: overview.problems.length })}
            </Alert>
          )}
        </Stack>
      ) : (
        <Text size="sm" c="dimmed" my="md">
          {t("sites.loading")}
        </Text>
      )}
      <Group className="site-actions" mt="auto" pt="md">
        {error ? (
          // The folder can't be read: nothing else works until it is back.
          <Button variant="default" onClick={onRemove}>
            {t("sites.remove")}
          </Button>
        ) : (
          <>
            <Button disabled={!ready} onClick={() => onOpen(site.root, "add_data")}>
              {t("new.addData")}
            </Button>
            <Button
              disabled={!ready}
              variant="default"
              onClick={() => onOpen(site.root, "process")}
            >
              {t("run.title")}
            </Button>
            <Button disabled={!ready} variant="subtle" onClick={() => onOpen(site.root, "data")}>
              {t("sites.open")}
            </Button>
          </>
        )}
      </Group>
    </Card>
  );
}
