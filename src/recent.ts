// SPDX-License-Identifier: AGPL-3.0-or-later
// The site list belongs to this machine. Opening another site never evicts one.

export interface Recent {
  root: string;
  name: string;
  site: string | null;
  opened: string; // ISO time it was last opened
}

const KEY = "vortice-ui.sites";

export function recentProjects(): Recent[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(v)) return [];
    const seen = new Set<string>();
    return v.filter((r): r is Recent => {
      if (
        !r ||
        typeof r !== "object" ||
        typeof r.root !== "string" ||
        typeof r.name !== "string" ||
        seen.has(r.root)
      )
        return false;
      seen.add(r.root);
      return true;
    });
  } catch {
    return [];
  }
}

export function remember(p: Omit<Recent, "opened">): Recent[] {
  const list = recentProjects();
  const entry = { ...p, opened: new Date().toISOString() };
  const index = list.findIndex((r) => r.root === p.root);
  if (index < 0) list.push(entry);
  else list[index] = entry;
  localStorage.setItem(KEY, JSON.stringify(list));
  return list;
}

export function forget(root: string): Recent[] {
  const list = recentProjects().filter((r) => r.root !== root);
  localStorage.setItem(KEY, JSON.stringify(list));
  return list;
}
