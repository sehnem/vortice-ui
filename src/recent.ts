// SPDX-License-Identifier: AGPL-3.0-or-later
// Recently opened projects, kept in the webview's storage (this machine only).

export interface Recent {
  root: string;
  name: string;
  site: string | null;
  opened: string; // ISO time it was last opened
}

const KEY = "vortice-ui.recent";
const MAX = 12;

export function recentProjects(): Recent[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function remember(p: Omit<Recent, "opened">): Recent[] {
  const list = [
    { ...p, opened: new Date().toISOString() },
    ...recentProjects().filter((r) => r.root !== p.root),
  ].slice(0, MAX);
  localStorage.setItem(KEY, JSON.stringify(list));
  return list;
}

export function forget(root: string): Recent[] {
  const list = recentProjects().filter((r) => r.root !== root);
  localStorage.setItem(KEY, JSON.stringify(list));
  return list;
}
