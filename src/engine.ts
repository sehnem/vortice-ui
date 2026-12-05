// SPDX-License-Identifier: LicenseRef-Proprietary
// The engine's methods, called through the Tauri shell. Types mirror the engine's
// pydantic models (generated from their JSON Schema from M1 on).
import { invoke } from "@tauri-apps/api/core";

export interface Hello {
  engine: string;
  vortice: string;
  tob: string | null;
  python: string;
}

export interface EngineError {
  code: number;
  message: string;
  data?: unknown;
}

export interface Methods {
  "app.hello": { params: Record<string, never>; result: Hello };
}

export function call<M extends keyof Methods>(
  method: M,
  params: Methods[M]["params"],
): Promise<Methods[M]["result"]> {
  return invoke<Methods[M]["result"]>("engine_call", { method, params });
}
