// SPDX-License-Identifier: AGPL-3.0-or-later
// The engine's methods, called through the Tauri shell. Their types are generated from
// the engine's models (src/contract.ts, `npm run gen:contract`).
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Done, Methods, Notifications, Progress } from "./contract";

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

/** One notification from the engine, typed by its method. */
export type Note = {
  [N in keyof Notifications]: { method: N; params: Notifications[N] };
}[keyof Notifications];

/** Every notification the engine sends (the shell emits them as the `engine` event). */
export function onNotification(handler: (n: Note) => void): Promise<() => void> {
  return listen<Note>("engine", (e) => handler(e.payload));
}

/**
 * Starts a job and resolves when it is done. It listens before starting, so a job
 * that finishes at once is never missed; `started` receives the id (to cancel it).
 */
export async function runJob(
  start: () => Promise<{ job: string }>,
  onProgress?: (p: Progress) => void,
  started?: (job: string) => void,
): Promise<Done> {
  const early: Note[] = [];
  let id: string | null = null;
  let finish: (d: Done) => void = () => {};
  const done = new Promise<Done>((resolve) => {
    finish = resolve;
  });
  const handle = (n: Note) => {
    if (id === null) {
      early.push(n);
      return;
    }
    if (n.params.job !== id) return;
    if (n.method === "job.progress") onProgress?.(n.params);
    else finish(n.params);
  };
  const unlisten = await onNotification(handle);
  try {
    id = (await start()).job;
    started?.(id);
    for (const n of early.splice(0)) handle(n);
    return await done;
  } finally {
    unlisten();
  }
}
