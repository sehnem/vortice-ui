// SPDX-License-Identifier: AGPL-3.0-or-later
// Generated from the engine's models by scripts/gen-contract.mjs: do not edit.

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
