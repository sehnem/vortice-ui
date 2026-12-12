// SPDX-License-Identifier: AGPL-3.0-or-later
import { beforeEach, expect, it } from "vitest";
import { forget, recentProjects, remember } from "./recent";

beforeEach(() => localStorage.clear());
it("never evicts a site when more are opened", () => {
  localStorage.setItem(
    "vortice-ui.sites",
    JSON.stringify([{ root: "/first", name: "First", site: "First", opened: "2025-01-01" }]),
  );
  for (let n = 0; n < 15; n++)
    remember({ root: `/site-${n}`, name: `Site ${n}`, site: `Site ${n}` });
  expect(recentProjects()).toHaveLength(16);
  expect(recentProjects()[0]?.root).toBe("/first");
  remember({ root: "/first", name: "Renamed", site: "First" });
  expect(recentProjects()).toHaveLength(16);
  expect(recentProjects()[0]?.name).toBe("Renamed");
  expect(forget("/first")).toHaveLength(15);
});
