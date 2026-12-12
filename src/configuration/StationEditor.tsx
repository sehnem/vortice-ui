// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  Alert,
  Badge,
  Button,
  Drawer,
  Group,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { useState } from "react";
import { RecordedDateTimePicker } from "../dates/RecordedDateTimePicker";
import { t } from "../i18n";
import { Icon } from "../ui";
import { AncillaryEditor, type AncillaryProject } from "./AncillaryEditor";
import { CropCanopy } from "./CropCanopy";
import { CustomModelDialog } from "./CustomModelDialog";
import { measurementName, roleLabel } from "./measurementNames";
import { modelCatalog } from "./models";
import { ReplaceSensorDialog } from "./ReplaceSensorDialog";
import { Field, type FormContext, label, object } from "./SchemaForm";
import {
  InstallationDialog,
  MeasurementDialog,
  RetirementDialog,
  SensorDialog,
  SensorGlyph,
  schemaProperty,
} from "./StationDialogs";
import { StationHistory } from "./StationHistory";
import { effectiveState, type RecordValue, records, text } from "./stationState";

type Section =
  | "sensors"
  | "measurements"
  | "site"
  | "history"
  | "series"
  | "canopy"
  | "models"
  | "advanced";
type EditorProps = {
  context: FormContext;
  disabled: boolean;
  onChange: (values: RecordValue) => void;
  project?: AncillaryProject;
  /** The project's Sensors tab (instruments and their measurements) or its station
   *  settings (everything else). */
  area: "sensors" | "settings";
  /** Opens the guided column mapping for one sensor. */
  onMapColumns?: (sensor: string) => void;
};
const kinds = (context: FormContext) =>
  context.schema.$defs?.EquipmentKind?.enum?.map(String) ?? [];
function Empty({ title, help, action }: { title: string; help: string; action?: React.ReactNode }) {
  return (
    <div className="station-empty">
      <span className="station-empty-icon">
        <Icon name="sensor" size={28} />
      </span>
      <Title order={3} size="h4">
        {title}
      </Title>
      <Text size="sm" c="dimmed" maw={420}>
        {help}
      </Text>
      {action}
    </div>
  );
}
export function StationEditor({
  context,
  disabled,
  onChange,
  project,
  area,
  onMapColumns,
}: EditorProps) {
  const { values } = context;
  const [section, setSection] = useState<Section>(area === "sensors" ? "sensors" : "site");
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [sensor, setSensor] = useState<{ id?: string } | null>(null);
  const [install, setInstall] = useState<string | null>(null);
  const [replace, setReplace] = useState<string | null>(null);
  const [retire, setRetire] = useState<string | null>(null);
  const [mapping, setMapping] = useState<{ id?: string; position?: string } | null>(null);
  const [customModel, setCustomModel] = useState<RecordValue | null>(null);
  const [advanced, setAdvanced] = useState("equipment");
  const [at, setAt] = useState("");
  const [customDate, setCustomDate] = useState(false);
  const state = effectiveState(values, at || undefined);
  const equipment = Object.values(state.equipment);
  const positions = Object.entries(state.positions);
  const variables = Object.entries(state.variables);
  const sensorPositions = (id: string) => positions.filter(([, p]) => p.unit === id);
  const sensorVariables = (id: string) =>
    variables.filter(([, v]) => sensorPositions(id).some(([name]) => name === v.position));
  const active = selected ? state.equipment[selected] : null;
  const query = search.trim().toLowerCase();
  const filtered = equipment.filter(
    (u) =>
      (!kind || u.kind === kind) &&
      [
        u.id,
        u.model,
        u.serial,
        u.kind,
        ...sensorPositions(text(u.id)).flatMap(([id, p]) => [id, p.system]),
      ].some((v) => text(v).toLowerCase().includes(query)),
  );
  const matchingVariables = variables.filter(([id, v]) => {
    const position = state.positions[text(v.position)];
    return [
      measurementName(id, v, values.variable_names),
      roleLabel(text(v.role)),
      id,
      v.column,
      v.stream,
      v.role,
      v.species,
      v.position,
      v.units,
      position?.unit,
      position?.system,
    ].some((value) => text(value).toLowerCase().includes(query));
  });
  const allSections: [Section, string, string, number?][] = [
    ["sensors", "station.sensors", "sensor", equipment.length],
    ["measurements", "station.measurements", "layers", variables.length],
    ["site", "station.site", "pin"],
    ["history", "station.history", "history", records(values.log).length],
    ["canopy", "crop.title", "calendar"],
    [
      "series",
      "station.series",
      "chart",
      records(values.series).filter((s) => s.quantity !== "canopy_height").length,
    ],
    ["models", "model.title", "layers", records(values.instrument_models).length],
    ["advanced", "station.advanced", "settings"],
  ];
  const sections = allSections.filter(
    ([key]) => (key === "sensors" || key === "measurements") === (area === "sensors"),
  );
  const sectionTitle = sections.find(([key]) => key === section)?.[1] ?? "station.sensors";
  const addSensor = (
    <Button
      leftSection={<Icon name="plus" size={16} />}
      disabled={disabled}
      onClick={() => setSensor({})}
    >
      {t("station.addSensor")}
    </Button>
  );
  const measurementTable = (items: [string, RecordValue][]) => (
    <div className="station-table-scroll">
      <Table verticalSpacing="sm" highlightOnHover className="station-table">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>{t("station.measurement")}</Table.Th>
            <Table.Th>{t("station.source")}</Table.Th>
            <Table.Th>{t("station.role")}</Table.Th>
            <Table.Th>{t("station.units")}</Table.Th>
            <Table.Th>
              <span className="sr-only">{t("station.actions")}</span>
            </Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {items.map(([id, v]) => (
            <Table.Tr key={id}>
              <Table.Td>
                <Text size="sm" fw={550}>
                  {measurementName(id, v, values.variable_names)}
                </Text>
                <Text size="xs" c="dimmed">
                  {id} · {text(v.position) || "—"}
                  {state.positions[text(v.position)]?.system
                    ? ` · ${text(state.positions[text(v.position)]?.system)}`
                    : ""}
                </Text>
              </Table.Td>
              <Table.Td>
                <Text size="xs" ff="monospace">
                  {text(v.column) || "—"}
                </Text>
                <Text size="xs" c="dimmed">
                  {text(v.stream) || "—"}
                </Text>
              </Table.Td>
              <Table.Td>
                <Text size="sm">{roleLabel(text(v.role)) || "—"}</Text>
                {v.species && (
                  <Badge size="xs" color="gray">
                    {text(v.species)}
                  </Badge>
                )}
              </Table.Td>
              <Table.Td>
                <Text size="sm" ff="monospace">
                  {text(v.units) || "—"}
                </Text>
              </Table.Td>
              <Table.Td>
                <Button
                  variant="default"
                  size="compact-xs"
                  disabled={disabled}
                  aria-label={t("station.editMeasurement", { id })}
                  onClick={() => setMapping({ id })}
                >
                  {t("station.edit")}
                </Button>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </div>
  );
  return (
    <>
      <div className="station-layout">
        <nav className="station-nav" aria-label={t("station.navigation")}>
          {sections.map(([key, title, icon, n]) => (
            <UnstyledButton
              key={key}
              className="station-nav-item"
              data-active={section === key || undefined}
              onClick={() => {
                setSection(key);
                setSearch("");
              }}
              aria-current={section === key ? "page" : undefined}
              aria-label={t(title as Parameters<typeof t>[0])}
            >
              <Icon name={icon as Parameters<typeof Icon>[0]["name"]} size={17} />
              <span>{t(title as Parameters<typeof t>[0])}</span>
              {n !== undefined && <span className="station-nav-count">{n}</span>}
            </UnstyledButton>
          ))}
          <div className="station-nav-note">
            <Text size="xs" fw={550}>
              {text(object(values.site).name)}
            </Text>
            <Text size="xs" c="dimmed" mt={4}>
              {text(object(values.site).timezone)}
            </Text>
          </div>
        </nav>
        <section
          className="station-content"
          aria-label={t(sectionTitle as Parameters<typeof t>[0])}
        >
          {section !== "series" && (
            <Group justify="space-between" className="station-section-heading" align="start">
              <div>
                <Title order={2} size="h3">
                  {t(sectionTitle as Parameters<typeof t>[0])}
                </Title>
                <Text size="sm" c="dimmed" mt={5}>
                  {t(`station.help.${section}`)}
                </Text>
              </div>
              {section === "sensors" && addSensor}
              {section === "measurements" && (
                <Button
                  leftSection={<Icon name="plus" size={16} />}
                  disabled={disabled || !positions.length}
                  onClick={() => setMapping({})}
                >
                  {t("station.addMeasurement")}
                </Button>
              )}
            </Group>
          )}
          {(section === "sensors" || section === "measurements") && (
            <>
              <div className="station-stats">
                <div>
                  <strong>{equipment.length}</strong>
                  <span>{t("station.registered")}</span>
                </div>
                <div>
                  <strong>{positions.length}</strong>
                  <span>{t("station.installed")}</span>
                </div>
                <div>
                  <strong>{variables.length}</strong>
                  <span>{t("station.mapped")}</span>
                </div>
                <div className="station-asof">
                  <Select
                    size="xs"
                    label={t("station.asOf")}
                    aria-label={t("station.asOf")}
                    value={customDate ? "__custom__" : at || "__latest__"}
                    data={[
                      { value: "__latest__", label: t("station.latestConfiguration") },
                      ...[
                        ...new Set(
                          records(values.log)
                            .filter((e) => e.at)
                            .map((e) => text(e.at)),
                        ),
                      ]
                        .sort()
                        .reverse()
                        .map((value) => ({ value, label: value.replace("T", " ") })),
                      { value: "__custom__", label: t("station.customDate") },
                    ]}
                    allowDeselect={false}
                    onChange={(value) => {
                      setCustomDate(value === "__custom__");
                      setAt(value?.startsWith("__") ? "" : (value ?? ""));
                    }}
                  />
                  {customDate && (
                    <RecordedDateTimePicker
                      label={t("station.customDate")}
                      value={at}
                      onChange={setAt}
                      hints={context.dateHints}
                      timezone={context.timezone}
                    />
                  )}
                </div>
              </div>
              <Group className="station-toolbar" gap="sm" wrap="nowrap">
                <TextInput
                  leftSection={<Icon name="search" size={16} />}
                  aria-label={t(
                    section === "sensors" ? "station.searchSensors" : "station.searchMeasurements",
                  )}
                  placeholder={t(
                    section === "sensors" ? "station.searchSensors" : "station.searchMeasurements",
                  )}
                  value={search}
                  onChange={(e) => setSearch(e.currentTarget.value)}
                  style={{ flex: 1 }}
                />
                {section === "sensors" && (
                  <Select
                    aria-label={t("station.filterKind")}
                    placeholder={t("station.allTypes")}
                    data={kinds(context).map((value) => ({ value, label: label(value) }))}
                    value={kind}
                    onChange={setKind}
                    clearable
                    searchable
                    w={200}
                  />
                )}
              </Group>
            </>
          )}
          {section === "sensors" &&
            (equipment.length === 0 ? (
              <Empty
                title={t("station.noSensors")}
                help={t("station.noSensorsHelp")}
                action={addSensor}
              />
            ) : filtered.length === 0 ? (
              <Empty title={t("station.noMatch")} help={t("station.noMatchHelp")} />
            ) : (
              <div className="station-table-scroll">
                <Table
                  verticalSpacing="md"
                  highlightOnHover
                  className="station-table station-sensor-table"
                >
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>{t("station.sensor")}</Table.Th>
                      <Table.Th>{t("station.position")}</Table.Th>
                      <Table.Th>{t("station.measurements")}</Table.Th>
                      <Table.Th>{t("station.status")}</Table.Th>
                      <Table.Th>
                        <span className="sr-only">{t("station.actions")}</span>
                      </Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {filtered.map((u) => {
                      const id = text(u.id);
                      const placed = sensorPositions(id);
                      const count = sensorVariables(id).length;
                      return (
                        <Table.Tr key={id} data-testid={`sensor-row-${id}`}>
                          <Table.Td>
                            <Group gap="sm" wrap="nowrap">
                              <SensorGlyph kind={text(u.kind)} />
                              <div>
                                <UnstyledButton
                                  className="sensor-name"
                                  onClick={() => setSelected(id)}
                                >
                                  {id}
                                </UnstyledButton>
                                <Text size="xs" c="dimmed" mt={3}>
                                  {text(u.model)} · {label(text(u.kind))}
                                </Text>
                                <Text size="xs" c="dimmed" mt={2}>
                                  {u.serial ? `S/N ${text(u.serial)}` : t("station.noSerial")}
                                </Text>
                              </div>
                            </Group>
                          </Table.Td>
                          <Table.Td>
                            {placed.length ? (
                              placed.map(([name, p]) => (
                                <div key={name}>
                                  <Text size="sm">
                                    {name}
                                    <Text span size="xs" c="dimmed">
                                      {p.system ? ` · ${text(p.system)}` : ""}
                                    </Text>
                                  </Text>
                                  <Text size="xs" c="dimmed">
                                    {p.height_m != null
                                      ? `${text(p.height_m)} m`
                                      : t("station.noHeight")}
                                  </Text>
                                </div>
                              ))
                            ) : (
                              <Text size="sm" c="dimmed">
                                —
                              </Text>
                            )}
                          </Table.Td>
                          <Table.Td>
                            <Text size="sm">
                              {count} {t("station.mappedShort")}
                            </Text>
                            {!count && placed.length > 0 && (
                              <Button
                                variant="subtle"
                                size="compact-xs"
                                disabled={disabled || project?.dirty}
                                title={project?.dirty ? t("station.saveFirst") : undefined}
                                aria-label={t("station.mapColumnsFor", { id })}
                                onClick={() =>
                                  onMapColumns
                                    ? onMapColumns(id)
                                    : setMapping({ position: placed[0]?.[0] })
                                }
                              >
                                {t("station.mapColumns")}
                              </Button>
                            )}
                          </Table.Td>
                          <Table.Td>
                            <Badge color={placed.length ? "teal" : "gray"} variant="light">
                              {t(
                                placed.length
                                  ? "station.installedShort"
                                  : "station.registeredShort",
                              )}
                            </Badge>
                          </Table.Td>
                          <Table.Td>
                            <Button
                              variant="default"
                              size="xs"
                              onClick={() => setSelected(id)}
                              aria-label={t("station.openSensor", { id })}
                            >
                              {t("station.details")} <Icon name="arrow" size={14} />
                            </Button>
                          </Table.Td>
                        </Table.Tr>
                      );
                    })}
                  </Table.Tbody>
                </Table>
              </div>
            ))}
          {section === "measurements" &&
            (variables.length ? (
              matchingVariables.length ? (
                measurementTable(matchingVariables)
              ) : (
                <Empty
                  title={t("station.noMeasurementMatch")}
                  help={t("station.noMeasurementMatchHelp")}
                />
              )
            ) : (
              <Empty
                title={t("station.noMeasurements")}
                help={t("station.noMeasurementsHelp")}
                action={
                  positions.length ? (
                    <Button onClick={() => setMapping({})}>{t("station.addMeasurement")}</Button>
                  ) : (
                    <Button onClick={() => setSection("sensors")}>{t("station.goSensors")}</Button>
                  )
                }
              />
            ))}
          {section === "site" && (
            <div className="station-panel">
              <div className="station-form-grid">
                {[
                  "name",
                  "timezone",
                  "latitude_deg",
                  "longitude_deg",
                  "altitude_m",
                  "magnetic_declination_deg",
                  "surface",
                  "notes",
                ].map((name) => (
                  <Field
                    key={name}
                    raw={schemaProperty(context, "Site", name)}
                    value={object(values.site)[name]}
                    name={name}
                    path={`site.${name}`}
                    context={context}
                    required={["name", "latitude_deg", "longitude_deg", "altitude_m"].includes(
                      name,
                    )}
                    onChange={(v) =>
                      onChange({ ...values, site: { ...object(values.site), [name]: v } })
                    }
                  />
                ))}
              </div>
            </div>
          )}
          {section === "history" && (
            <StationHistory context={context} disabled={disabled} onChange={onChange} />
          )}
          {section === "canopy" && (
            <CropCanopy
              context={context}
              project={project}
              disabled={disabled}
              onChange={onChange}
            />
          )}
          {section === "series" && (
            <AncillaryEditor
              context={context}
              project={project}
              disabled={disabled}
              onChange={onChange}
              quantities={["lai", "displacement_height", "roughness_length", "other"]}
            />
          )}
          {section === "models" && (
            <Stack>
              <Group justify="space-between">
                <Text size="xs" c="dimmed">
                  {t("model.revisions")}
                </Text>
                {records(values.instrument_models).length > 0 && (
                  <Button
                    onClick={() => setCustomModel({})}
                    leftSection={<Icon name="plus" size={16} />}
                  >
                    {t("model.define")}
                  </Button>
                )}
              </Group>
              {records(values.instrument_models).length === 0 ? (
                <Empty
                  title={t("model.empty")}
                  help={t("model.defineHelp")}
                  action={<Button onClick={() => setCustomModel({})}>{t("model.define")}</Button>}
                />
              ) : (
                <div className="station-table-scroll">
                  <Table verticalSpacing="sm">
                    <Table.Thead>
                      <Table.Tr>
                        <Table.Th>{t("model.id")}</Table.Th>
                        <Table.Th>{t("model.base")}</Table.Th>
                        <Table.Th>{t("station.sensorType")}</Table.Th>
                        <Table.Th>{t("model.path")}</Table.Th>
                        <Table.Th>{t("station.actions")}</Table.Th>
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {records(values.instrument_models).map((model) => {
                        const resolved = modelCatalog(context)[text(model.id)] ?? {};
                        return (
                          <Table.Tr key={text(model.id)}>
                            <Table.Td>{text(model.id)}</Table.Td>
                            <Table.Td>{text(model.base) || "—"}</Table.Td>
                            <Table.Td>{label(text(resolved.kind))}</Table.Td>
                            <Table.Td>{text(resolved.path_type) || "—"}</Table.Td>
                            <Table.Td>
                              <Button
                                variant="subtle"
                                size="compact-xs"
                                onClick={() => setCustomModel(model)}
                                aria-label={t("model.deriveId", { id: text(model.id) })}
                              >
                                {t("model.derive")}
                              </Button>
                            </Table.Td>
                          </Table.Tr>
                        );
                      })}
                    </Table.Tbody>
                  </Table>
                </div>
              )}
            </Stack>
          )}
          {section === "advanced" && (
            <Stack>
              <Alert color="gray">{t("station.advancedHelp")}</Alert>
              <Select
                label={t("station.editor")}
                value={advanced}
                onChange={(v) => v && setAdvanced(v)}
                data={[
                  { value: "equipment", label: t("station.sensorRecords") },
                  { value: "log", label: t("config.log") },
                  { value: "site", label: t("station.siteRecords") },
                  { value: "variable_names", label: t("measurement.names") },
                  { value: "crops", label: t("crop.definitions") },
                  { value: "plantings", label: t("crop.plantings") },
                ]}
              />
              <div className="station-panel">
                <Field
                  key={advanced}
                  raw={context.schema.properties?.[advanced] ?? {}}
                  value={values[advanced]}
                  name={advanced}
                  path={advanced}
                  context={context}
                  required
                  onChange={(v) => onChange({ ...values, [advanced]: v })}
                />
              </div>
            </Stack>
          )}
        </section>
      </div>
      <Drawer
        opened={!!active}
        onClose={() => setSelected(null)}
        position="right"
        size={720}
        title={<Text fw={600}>{t("station.sensorDetails")}</Text>}
      >
        {active && (
          <Stack gap="lg">
            <Group>
              <SensorGlyph kind={text(active.kind)} />
              <div>
                <Title order={2} size="h3">
                  {text(active.id)}
                </Title>
                <Text size="sm" c="dimmed">
                  {text(active.model)} · {label(text(active.kind))}
                </Text>
              </div>
            </Group>
            <div className="sensor-detail-facts">
              <div>
                <Text size="xs" c="dimmed">
                  {t("station.serial")}
                </Text>
                <Text size="sm">{text(active.serial) || "—"}</Text>
              </div>
              <div>
                <Text size="xs" c="dimmed">
                  {t("station.owner")}
                </Text>
                <Text size="sm">{text(active.owner) || "—"}</Text>
              </div>
            </div>
            <Group>
              {sensorPositions(text(active.id)).length > 0 && (
                <Button disabled={disabled} onClick={() => setReplace(text(active.id))}>
                  {t("replace.action")}
                </Button>
              )}
              <Button
                variant="default"
                disabled={disabled}
                onClick={() => setInstall(text(active.id))}
              >
                {t(
                  sensorPositions(text(active.id)).length
                    ? "station.changeMounting"
                    : "station.installSensor",
                )}
              </Button>
              <Button
                variant="default"
                disabled={disabled}
                onClick={() => setSensor({ id: text(active.id) })}
              >
                {t("station.editSensor")}
              </Button>
              {sensorPositions(text(active.id)).length > 0 && (
                <Button
                  variant="subtle"
                  color="red"
                  disabled={disabled}
                  onClick={() => setRetire(text(active.id))}
                >
                  {t("station.endInstallation")}
                </Button>
              )}
            </Group>
            <div>
              <Text className="eyebrow" mb="sm">
                {t("station.installations")}
              </Text>
              {sensorPositions(text(active.id)).map(([id, p]) => (
                <div className="sensor-position" key={id}>
                  <Group justify="space-between">
                    <Text fw={550} size="sm">
                      {id}
                    </Text>
                    <Badge color="gray">{text(p.system) || t("station.noSystem")}</Badge>
                  </Group>
                  <Text size="sm" c="dimmed" mt={6}>
                    {p.height_m != null ? `${text(p.height_m)} m` : t("station.noHeight")}
                    {p.north_offset_deg != null
                      ? ` · ${text(p.north_offset_deg)}° ${text(p.north_reference)}`
                      : ""}
                  </Text>
                </div>
              ))}
              {!sensorPositions(text(active.id)).length && (
                <Text size="sm" c="dimmed">
                  {t("station.unplacedHelp")}
                </Text>
              )}
            </div>
            <div>
              <Group justify="space-between" mb="sm">
                <Text className="eyebrow">{t("station.measurements")}</Text>
                <Button
                  size="xs"
                  leftSection={<Icon name="plus" size={14} />}
                  disabled={disabled || !sensorPositions(text(active.id)).length}
                  onClick={() => setMapping({ position: sensorPositions(text(active.id))[0]?.[0] })}
                >
                  {t("station.addMeasurement")}
                </Button>
              </Group>
              {sensorVariables(text(active.id)).length ? (
                measurementTable(sensorVariables(text(active.id)))
              ) : (
                <Text size="sm" c="dimmed">
                  {t("station.noMeasurementsHelp")}
                </Text>
              )}
            </div>
            {active.notes && <Text size="sm">{text(active.notes)}</Text>}
          </Stack>
        )}
      </Drawer>
      {customModel && (
        <CustomModelDialog
          context={context}
          seed={customModel}
          onClose={() => setCustomModel(null)}
          onApply={(model) => {
            onChange({
              ...values,
              instrument_models: [...records(values.instrument_models), model],
            });
            setCustomModel(null);
          }}
        />
      )}
      {sensor && (
        <SensorDialog
          context={context}
          existing={sensor.id}
          disabled={disabled}
          onClose={() => setSensor(null)}
          onApply={(next) => {
            onChange(next);
            setSensor(null);
          }}
        />
      )}
      {install && (
        <InstallationDialog
          context={context}
          unit={install}
          disabled={disabled}
          onClose={() => setInstall(null)}
          onApply={(next) => {
            onChange(next);
            setInstall(null);
          }}
        />
      )}
      {replace && (
        <ReplaceSensorDialog
          context={context}
          unit={replace}
          disabled={disabled}
          onClose={() => setReplace(null)}
          onApply={(next, replacement) => {
            onChange(next);
            setReplace(null);
            setSelected(replacement);
          }}
        />
      )}
      {mapping && (
        <MeasurementDialog
          context={context}
          mapping={mapping}
          disabled={disabled}
          onClose={() => setMapping(null)}
          onApply={(next) => {
            if (next !== context.values) onChange(next);
            setMapping(null);
          }}
        />
      )}
      {retire && (
        <RetirementDialog
          context={context}
          unit={retire}
          onClose={() => setRetire(null)}
          onApply={(next) => {
            onChange(next);
            setRetire(null);
          }}
        />
      )}
    </>
  );
}
