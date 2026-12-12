// SPDX-License-Identifier: AGPL-3.0-or-later
// Generated from the engine's models by scripts/gen-contract.mjs: do not edit.

export interface Contract {
  methods: Methods;
  notifications: Notifications;
}
export interface Methods {
  "ancillary.method": {
    params: InterpolationRef;
    result: InterpolationChoice;
  };
  "ancillary.parse": {
    params: PastePoints;
    result: Observations;
  };
  "ancillary.preview": {
    params: PreviewPoints;
    result: AncillaryPreview;
  };
  "ancillary.read": {
    params: AncillaryRef;
    result: Observations;
  };
  "ancillary.set_method": {
    params: SetInterpolation;
    result: InterpolationChoice;
  };
  "ancillary.stage": {
    params: StagePoints;
    result: Observations;
  };
  "app.hello": {
    params: NoParams;
    result: Hello;
  };
  "canopy.method": {
    params: CanopyRef;
    result: CanopyChoice;
  };
  "canopy.preview": {
    params: CanopyDraft;
    result: CanopyCurve;
  };
  "canopy.set_method": {
    params: SetCanopyMethod;
    result: CanopyChoice;
  };
  "columns.review": {
    params: ColumnReviewParams;
    result: ColumnReview;
  };
  "configuration.create_variant": {
    params: CreateVariant;
    result: ConfigDocument;
  };
  "configuration.load": {
    params: ConfigRef;
    result: ConfigDocument;
  };
  "configuration.save": {
    params: ConfigEdit;
    result: ConfigDocument;
  };
  "configuration.validate": {
    params: ConfigEdit;
    result: ConfigValidation;
  };
  "files.inspect": {
    params: PathParams;
    result: FileInfo;
  };
  "files.series": {
    params: SeriesParams;
    result: Series;
  };
  "jobs.cancel": {
    params: Job;
    result: Ok;
  };
  "processing.overview": {
    params: ProjectParams;
    result: ProcessingOverview;
  };
  "project.create": {
    params: CreateParams;
    result: ProjectInfo;
  };
  "project.files": {
    params: FilesParams;
    result: FilePage;
  };
  "project.import_data": {
    params: ApplyParams;
    result: Job;
  };
  "project.import_plan": {
    params: ImportRef;
    result: ImportPlan;
  };
  "project.open": {
    params: ProjectParams;
    result: ProjectInfo;
  };
  "project.pending_import": {
    params: ProjectParams;
    result: PendingImport;
  };
  "project.prepare_import": {
    params: PrepareParams;
    result: Prepared;
  };
  "project.scan": {
    params: ProjectParams;
    result: Job;
  };
  "runs.cancel": {
    params: RunRef;
    result: RunRecord;
  };
  "runs.check": {
    params: CheckParams;
    result: RunCheck;
  };
  "runs.footprint": {
    params: FootprintParams;
    result: FootprintView;
  };
  "runs.get": {
    params: RunRef;
    result: RunRecord;
  };
  "runs.list": {
    params: ProjectParams;
    result: RunList;
  };
  "runs.resume": {
    params: RunRef;
    result: RunRecord;
  };
  "runs.series": {
    params: SeriesParams1;
    result: SeriesData;
  };
  "runs.start": {
    params: StartRun;
    result: RunRecord;
  };
  "runs.table": {
    params: TableRef;
    result: ResultPage;
  };
  "runs.variables": {
    params: RunRef;
    result: VariablesView;
  };
  "setup.checkpoint": {
    params: SetupCheckpoint;
    result: SetupReceipt;
  };
  "setup.discard": {
    params: SetupDiscard;
    result: SetupReceipt;
  };
  "setup.finish": {
    params: SetupFinish;
    result: ConfigDocument;
  };
  "setup.load": {
    params: ProjectParams;
    result: SetupDocument;
  };
  "setup.review": {
    params: ConfigEdit;
    result: ConfigValidation;
  };
  "sites.overview": {
    params: ProjectParams;
    result: SiteOverview;
  };
  "streams.detect": {
    params: DetectParams;
    result: Detected;
  };
  "streams.get": {
    params: StreamRef;
    result: StreamConfig;
  };
  "streams.preview": {
    params: SampleParams;
    result: Sample;
  };
  "streams.save": {
    params: SaveParams;
    result: Job;
  };
  "streams.version": {
    params: DetectParams;
    result: StationVersion;
  };
}
export interface InterpolationRef {
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
  series: AncillarySeries;
  station_version: string;
  variant: string;
}
/**
 * The canonical station series definition (distinct contract name from plots).
 */
export interface AncillarySeries {
  /**
   * CSV: at,value[,note,source].
   */
  file?: string | null;
  id: string;
  quantity?: "canopy_height" | "lai" | "displacement_height" | "roughness_length" | "other";
  /**
   * 'site' or a position.
   */
  target?: string;
  /**
   * A variable that measures it.
   */
  variable?: string | null;
}
export interface InterpolationChoice {
  inherited_from: string | null;
  season_events?: string[];
  settings: SeriesMethod;
  version: string;
}
export interface SeriesMethod {
  base_temperature_c?: {
    [k: string]: number;
  };
  default?: number | null;
  /**
   * How the time between points is filled. Unset: linear for the heights of plantings, step for station series.
   */
  method?: ("step" | "linear" | "pchip" | "logistic" | "thermal_time") | null;
}
export interface PastePoints {
  delimiter?: "," | "\t";
  input_unit?: ("m" | "cm" | "mm" | "1" | "native") | null;
  quantity: "canopy_height" | "lai" | "displacement_height" | "roughness_length" | "other";
  text: string;
}
export interface Observations {
  file?: string | null;
  points: Observation[];
  sha256?: string | null;
}
export interface Observation {
  at: string;
  extra?: {
    [k: string]: string;
  };
  note?: string;
  source?: string;
  unit?: "m" | "cm" | "mm" | "1" | "native";
  value: number;
}
export interface PreviewPoints {
  end?: string | null;
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
  /**
   * @maxItems 5000
   */
  points: Observation[];
  query?: string | null;
  series: AncillarySeries;
  settings: SeriesMethod;
  source_hash?: string | null;
  start?: string | null;
  station_values: {
    [k: string]: unknown;
  };
  station_version: string;
}
export interface AncillaryPreview {
  boundaries: string[];
  curve: CurveSample[];
  end: string;
  query: CurveSample | null;
  start: string;
}
export interface CurveSample {
  at: string;
  observed?: number | null;
  origin: string;
  season: number;
  value: number | null;
}
export interface AncillaryRef {
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
  series: AncillarySeries;
  station_version: string;
}
export interface SetInterpolation {
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
  series: AncillarySeries;
  settings: SeriesMethod;
  station_version: string;
  variant: string;
  version: string;
}
export interface StagePoints {
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
  /**
   * @maxItems 5000
   */
  points: Observation[];
  series: AncillarySeries;
  source_hash?: string | null;
  station_version: string;
}
export type NoParams = Record<string, never>;
export interface Hello {
  engine: string;
  python: string;
  tob: string | null;
  vortice: string;
}
export interface CanopyRef {
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
  variant: string;
}
export interface CanopyChoice {
  default: number | null;
  method: "step" | "linear" | "pchip" | "logistic" | "thermal_time";
  version: string;
}
export interface CanopyDraft {
  default?: number | null;
  method?: "step" | "linear" | "pchip" | "logistic" | "thermal_time";
  station_values: {
    [k: string]: unknown;
  };
}
export interface CanopyCurve {
  curve: CanopySample[];
  note?: string;
}
export interface CanopySample {
  at: string;
  height: number | null;
  origin: string;
  planting: string | null;
}
export interface SetCanopyMethod {
  method: "step" | "linear" | "pchip" | "logistic" | "thermal_time";
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
  station_version: string;
  variant: string;
  version: string;
}
export interface ColumnReviewParams {
  limit?: number;
  offset?: number;
  path: string;
  review_id?: string | null;
  stream_id: string;
  version: string;
}
export interface ColumnReview {
  headers: ColumnHeader[];
  missing: string[];
  next_offset: number;
  review_id: string;
  total: number;
}
export interface ColumnHeader {
  columns?: HeaderColumn[];
  error?: string | null;
  path: string;
}
export interface HeaderColumn {
  name: string;
  source?: string | null;
  unit?: string | null;
}
export interface CreateVariant {
  name: string;
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
  source?: string | null;
}
export interface ConfigDocument {
  columns: {
    [k: string]: string[];
  };
  date_hints: DateHint[];
  draft: boolean;
  file: string;
  kind: "station" | "processing";
  references: {
    [k: string]: string[];
  };
  schema_: {
    [k: string]: unknown;
  };
  station_version: string;
  timezone: string;
  values: {
    [k: string]: unknown;
  };
  variant: string;
  version: string;
}
export interface DateHint {
  kind: "data_start" | "data_end" | "event" | "period_start" | "period_end" | "observation";
  source: string;
  timezone: string;
  value: string;
}
export interface ConfigRef {
  kind: "station" | "processing";
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
  variant?: string;
}
export interface ConfigEdit {
  kind: "station" | "processing";
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
  station_version: string;
  values: {
    [k: string]: unknown;
  };
  variant?: string;
  version: string;
}
export interface ConfigValidation {
  issues: ConfigIssue[];
  ok: boolean;
}
export interface ConfigIssue {
  message: string;
  path: string;
  severity?: string;
}
export interface PathParams {
  /**
   * Absolute path of the file.
   */
  path: string;
  project?: string | null;
  stream_id?: string | null;
  table?: string;
}
export interface FileInfo {
  columns: Column[];
  facts: Fact[];
  first: string | null;
  format: string;
  last: string | null;
  name: string;
  path: string;
  project?: string | null;
  records: number;
  size_bytes: number;
  step_s: number | null;
  stream_id?: string | null;
  table?: string;
  timestamp: string;
}
export interface Column {
  name: string;
  /**
   * The unit the file states for it, if any.
   */
  unit: string | null;
}
export interface Fact {
  key: string;
  source: string;
  value: string | number;
}
export interface SeriesParams {
  /**
   * @minItems 1
   * @maxItems 16
   */
  columns: string[];
  /**
   * Window end, as recorded; unset: the last record.
   */
  end?: string | null;
  path: string;
  /**
   * Plot width: the buckets of an envelope.
   */
  pixels?: number;
  project?: string | null;
  /**
   * Window start, as recorded; unset: the first record.
   */
  start?: string | null;
  stream_id?: string | null;
  table?: string;
}
export interface Series {
  /**
   * exact: every record; envelope: per bucket its minimum then its maximum.
   */
  mode: "exact" | "envelope";
  /**
   * Records in the window.
   */
  records: number;
  /**
   * Columns not plotted, with the reason.
   */
  skipped: {
    [k: string]: string;
  };
  traces: Trace[];
  /**
   * Milliseconds since 1970-01-01, as recorded (no zone).
   */
  x: number[];
}
export interface Trace {
  name: string;
  values: (number | null)[];
}
export interface Job {
  /**
   * The job's id, named in its notifications.
   */
  job: string;
}
export interface Ok {
  ok: boolean;
}
export interface ProjectParams {
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
}
export interface ProcessingOverview {
  configurations: ConfigurationOutput[];
}
export interface ConfigurationOutput {
  averaging?: string;
  first_period?: string | null;
  last_period?: string | null;
  output: string;
  problem?: string | null;
  run_id?: string | null;
  settings_changed?: boolean;
  summary?: {
    [k: string]: number | boolean;
  };
  timezone?: string;
  updated?: string | null;
  variant: string;
}
export interface CreateParams {
  /**
   * The site's name.
   */
  name: string;
  /**
   * The new project's folder (made if missing).
   */
  path: string;
  /**
   * Data files or folders to draft the station from; empty: an empty station.
   */
  sources?: string[];
}
export interface ProjectInfo {
  name: string;
  /**
   * Why the station file does not load, if it does not.
   */
  problems: string[];
  root: string;
  site: string | null;
  /**
   * The station file, relative to the root when inside it.
   */
  station: string;
  streams: StreamInfo[];
  /**
   * Processing configs in processing/, by name.
   */
  variants: string[];
}
export interface StreamInfo {
  /**
   * Spans with data, [start, end] in ms as recorded; gaps between them.
   */
  coverage: number[][];
  /**
   * Files the stream's sources find now.
   */
  files: number;
  first: string | null;
  format: string;
  id: string;
  issues: string[];
  last: string | null;
  /**
   * Column layout and step changes, in time order.
   */
  layouts: Layout[];
  /**
   * Sources that do not exist on this machine.
   */
  missing: string[];
  pattern: string | null;
  records: number;
  sampling: string;
  /**
   * Of those, files the index describes as they are now.
   */
  scanned: number;
  /**
   * The stream's paths or files, as written.
   */
  sources: string[];
  unreadable: number;
}
export interface Layout {
  columns: string[];
  files: number;
  /**
   * First record of the first file laid out so.
   */
  since: string | null;
  step_s: number | null;
}
export interface FilesParams {
  limit?: number;
  offset?: number;
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
  stream: string;
}
export interface FilePage {
  files: FileRow[];
  total: number;
}
export interface FileRow {
  error: string | null;
  first: string | null;
  last: string | null;
  name: string;
  path: string;
  records: number | null;
  scanned: boolean;
  size_bytes: number | null;
  step_s: number | null;
  table?: string;
}
export interface ApplyParams {
  /**
   * User confirmed sampling, timestamp convention and recorded-clock timezone.
   */
  confirmed: boolean;
  import_id: string;
  mode: "direct" | "managed";
  path: string;
  /**
   * @minItems 1
   */
  selections: Selection[];
}
export interface Selection {
  id: string;
  /**
   * What each timestamp marks within its recorded interval.
   */
  reference?: "start" | "middle" | "end";
  sampling: string;
  /**
   * Existing stream to extend; null creates a stream.
   */
  target?: string | null;
  timezone: string;
}
export interface ImportRef {
  import_id: string;
  path: string;
}
export interface ImportPlan {
  current: string;
  error: string | null;
  excluded: Excluded[];
  groups: ImportGroup[];
  id: string;
  mode: ("direct" | "managed") | null;
  selections: Selection[];
  station_after: string | null;
  station_hash: string;
  status: "preparing" | "ready" | "importing" | "cancelled" | "failed" | "complete";
}
export interface Excluded {
  path: string;
  reason: string;
  status?: "quarantined" | "not_data" | "already_attached";
}
export interface ImportGroup {
  columns: string[];
  files: Source[];
  format: string;
  id: string;
  identity: string[];
  sampling: string;
  step_s: number | null;
  timestamp: string;
}
export interface Source {
  digest?: string | null;
  mtime_ns: number;
  output_hashes?: {
    [k: string]: string;
  };
  outputs?: string[];
  path: string;
  records: number;
  size: number;
  table?: string;
}
export interface PendingImport {
  plan: ImportPlan | null;
}
export interface PrepareParams {
  path: string;
  /**
   * @minItems 1
   */
  sources: string[];
}
export interface Prepared {
  import_id: string;
  /**
   * The job's id, named in its notifications.
   */
  job: string;
}
export interface RunRef {
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
  run_id: string;
}
export interface RunRecord {
  created: string;
  error?: string | null;
  events?: {
    [k: string]: unknown;
  }[];
  finished?: string | null;
  id: string;
  message?: string;
  options: {
    [k: string]: unknown;
  };
  output: string;
  pid?: number | null;
  progress?: number;
  status: "prepared" | "running" | "complete" | "cancelled" | "failed" | "interrupted";
  summary?: {
    [k: string]: unknown;
  };
  total?: number;
  variant: string;
}
export interface CheckParams {
  block?: number;
  end?: string | null;
  fail_fast?: boolean;
  mode?: "run" | "update" | "rebuild";
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
  start?: string | null;
  variant?: string;
}
export interface RunCheck {
  files: {
    [k: string]: number;
  };
  findings: Finding[];
  fits: string[];
  ok: boolean;
  periods: {
    [k: string]: number;
  };
  plan: {
    [k: string]: unknown;
  }[];
  systems: string[];
  token: string;
  update?: UpdatePlan | null;
}
export interface Finding {
  at: string | null;
  message: string;
  rule: string;
  severity: string;
}
export interface UpdatePlan {
  action: "initial" | "update" | "rebuild" | "unchanged";
  added?: number;
  changed?: number;
  output: string;
  previous?: string | null;
  reason: string;
  removed?: number;
  selection_changed?: boolean;
}
export interface FootprintParams {
  month?: string | null;
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
  run_id: string;
}
export interface FootprintView {
  available: boolean;
  models: {
    [k: string]: number;
  };
  months: string[];
  peak: number | null;
  periods: number;
  profile: {
    [k: string]: number;
  };
  reason: string | null;
  sectors: FootprintSector[];
  used: number;
}
export interface FootprintSector {
  from_deg: number;
  peak: number;
  periods: number;
  to_deg: number;
  x50: number;
  x80: number;
  x90: number;
}
export interface RunList {
  runs: RunRecord[];
}
export interface SeriesParams1 {
  /**
   * @minItems 1
   * @maxItems 12
   */
  columns: string[];
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
  run_id: string;
  system?: string | null;
}
export interface SeriesData {
  stride: number;
  times: number[];
  total: number;
  values: {
    [k: string]: (number | null)[];
  };
}
export interface StartRun {
  block?: number;
  end?: string | null;
  fail_fast?: boolean;
  mode?: "run" | "update" | "rebuild";
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
  start?: string | null;
  token: string;
  variant?: string;
}
export interface TableRef {
  columns?: string[];
  limit?: number;
  offset?: number;
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
  run_id: string;
  table?: string;
}
export interface ResultPage {
  columns: string[];
  rows: (string | null)[][];
  selected?: string[];
  tables: string[];
  total: number;
  units: {
    [k: string]: string | null;
  };
}
export interface VariablesView {
  available: boolean;
  end: string | null;
  groups: string[];
  start: string | null;
  step_seconds: number | null;
  systems: string[];
  total: number;
  variables: SeriesVariable[];
}
export interface SeriesVariable {
  description: string;
  group: string;
  name: string;
  qc?: string | null;
  unit: string | null;
  valid: number;
}
export interface SetupCheckpoint {
  draft: {
    [k: string]: unknown;
  };
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
  revision: number;
  station_version: string;
}
export interface SetupReceipt {
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
  revision: number;
}
export interface SetupDiscard {
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
  revision: number;
}
export interface SetupFinish {
  kind: "station" | "processing";
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
  reviewed?: boolean;
  revision: number;
  station_version: string;
  values: {
    [k: string]: unknown;
  };
  variant?: string;
  version: string;
}
export interface SetupDocument {
  configuration: ConfigDocument;
  draft: {
    [k: string]: unknown;
  } | null;
  issues: ConfigIssue[];
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
  required: boolean;
  revision: number;
  stale: boolean;
}
export interface SiteOverview {
  crops: number;
  last_run: SiteRun | null;
  name: string;
  problems: string[];
  root: string;
  site: string | null;
  streams: SiteStream[];
}
export interface SiteRun {
  id: string;
  status: string;
  variant: string;
}
export interface SiteStream {
  first: string | null;
  id: string;
  indexed_files: number;
  last: string | null;
  records: number;
  sampling: string;
  timezone: string;
  unreadable: number;
}
export interface DetectParams {
  path: string;
}
export interface Detected {
  format: string;
}
export interface StreamRef {
  path: string;
  stream_id: string;
}
export interface StreamConfig {
  station_hash: string;
  stream: Stream;
}
export interface Stream {
  /**
   * csv: field separator.
   */
  delimiter?: string;
  /**
   * Explicit file list.
   */
  files?: string[];
  /**
   * ghg_biomet: the biomet stream embedded in LI-COR .ghg archives.
   */
  format: "parquet" | "toa5" | "csv" | "ghg" | "ghg_biomet" | "tob";
  /**
   * csv: a names line (else col_1 … col_N).
   */
  has_header?: boolean;
  /**
   * csv: lines before the names line.
   */
  header_rows?: number;
  id: string;
  /**
   * Tokens read as missing.
   */
  missing?: string[];
  /**
   * Folders or files.
   */
  paths?: string[];
  /**
   * Glob within each path.
   */
  pattern?: string | null;
  /**
   * A frequency ('10 Hz') or an interval ('30 min').
   */
  sampling: string;
  timestamp?: TimestampSpec;
}
export interface TimestampSpec {
  /**
   * Timestamp column.
   */
  column?: string;
  /**
   * strptime format for text timestamps.
   */
  format?: string | null;
  /**
   * What each record's timestamp marks within its interval.
   */
  reference?: "start" | "end" | "middle";
  /**
   * Time zone the timestamps are in.
   */
  timezone?: string;
}
export interface SampleParams {
  path: string;
  rows?: number;
  sample?: string | null;
  station_hash: string;
  stream: Stream;
}
export interface Sample {
  columns: string[];
  format_actual: string;
  issues: SampleIssue[];
  path: string;
  raw_lines: string[];
  records: (string | null)[][];
  token: string | null;
  types: string[];
}
export interface SampleIssue {
  column: string | null;
  message: string;
  raw: string;
  record: number;
}
export interface SaveParams {
  confirmed: boolean;
  create?: boolean;
  path: string;
  rows?: number;
  sample?: string | null;
  station_hash: string;
  stream: Stream;
  token: string;
}
export interface StationVersion {
  station_hash: string;
}
export interface Notifications {
  "job.done": Done;
  "job.progress": Progress;
}
export interface Done {
  cancelled?: boolean;
  error?: string | null;
  job: string;
  ok: boolean;
}
export interface Progress {
  done: number;
  job: string;
  message?: string;
  total: number;
}
