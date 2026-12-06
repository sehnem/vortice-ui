// SPDX-License-Identifier: AGPL-3.0-or-later
// Generated from the engine's models by scripts/gen-contract.mjs: do not edit.

export interface Contract {
  methods: Methods;
  notifications: Notifications;
}
export interface Methods {
  "app.hello": {
    params: NoParams;
    result: Hello;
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
  "project.create": {
    params: CreateParams;
    result: ProjectInfo;
  };
  "project.files": {
    params: FilesParams;
    result: FilePage;
  };
  "project.open": {
    params: ProjectParams;
    result: ProjectInfo;
  };
  "project.scan": {
    params: ProjectParams;
    result: Job;
  };
}
export type NoParams = Record<string, never>;
export interface Hello {
  engine: string;
  python: string;
  tob: string | null;
  vortice: string;
}
export interface PathParams {
  /**
   * Absolute path of the file.
   */
  path: string;
}
export interface FileInfo {
  columns: Column[];
  facts: Fact[];
  first: string | null;
  format: string;
  last: string | null;
  name: string;
  path: string;
  records: number;
  size_bytes: number;
  step_s: number | null;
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
  /**
   * Window start, as recorded; unset: the first record.
   */
  start?: string | null;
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
}
export interface ProjectParams {
  /**
   * The project folder, or a station or processing file in it.
   */
  path: string;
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
