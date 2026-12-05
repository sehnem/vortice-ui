// SPDX-License-Identifier: AGPL-3.0-or-later
// The engine's methods, called through the Tauri shell. Their types are generated from
// the engine's models (src/contract.ts, `npm run gen:contract`).
import { invoke } from "@tauri-apps/api/core";
import type { Methods } from "./contract";

export type * from "./contract";

export interface EngineError {
  code: number;
  message: string;
  data?: unknown;
}

export function call<M extends keyof Methods>(
  method: M,
  params: Methods[M]["params"],
): Promise<Methods[M]["result"]> {
  return invoke<Methods[M]["result"]>("engine_call", { method, params });
}

/** The message of a failed call: the engine's error, or why the engine is unavailable. */
export function errorMessage(e: unknown): string {
  if (typeof e === "string") return e;
  if (e && typeof e === "object" && "message" in e) return String((e as EngineError).message);
  return String(e);
}
