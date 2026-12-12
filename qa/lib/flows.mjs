// SPDX-License-Identifier: AGPL-3.0-or-later
// The steps of the guided setup, as a person takes them. Scenarios compose these.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

/** From the site list: create a site and arrive at "Define your sensors". */
export async function createSite(app, folder, name) {
  await app.click("New site");
  await app.fill("Project folder", folder);
  await app.fill("Site name", name);
  await app.click("Create");
  await app.waitText("Define your sensors");
}

/** Save one sensor on the first setup step. `system` is set only for a second set. */
export async function saveSensor(app, { model, name, height = "3", system }) {
  await app.choose("Sensor model", model);
  await app.fill("Sensor name", name);
  await app.fill("Measured height (m)", height);
  if (system) {
    await app.click("Serial number and mounting details");
    await app.fill("Measurement system", system);
  }
  await app.click("Save sensor");
  await app.wait(async () => !(await app.has("Save sensor")), `${name} to be saved`);
}

/** Attach a file as a new stream on the data step. Needs the clock confirmed. */
export async function attachData(app, files, timezone = "UTC-03:00") {
  await app.click("Continue to data");
  await app.click("Add data");
  await app.pick(files, "Add files…");
  await app.waitText("Data storage", 120_000);
  await app.search("Recorded clock timezone", timezone.slice(0, 6), timezone);
  await app.click("Add to site");
  await app.waitText("ATTACHED", 120_000);
}

/** Choose columns for the sensor on screen, by the accessible name of each selector. */
export async function chooseColumns(app, columns) {
  for (const [measurement, column] of Object.entries(columns))
    await app.choose(`Column for ${measurement}`, column);
}

/** Say where the site is and finish; ends on the Process data tab. */
export async function finishSetup(app, { latitude, longitude, altitude }) {
  await app.waitText("Review your setup");
  // A site that is being reconfigured already knows where it is, and shows that folded away.
  if (!(await app.value("Latitude (°N)"))) {
    await app.fill("Latitude (°N)", latitude);
    await app.fill("Longitude (°E)", longitude);
    await app.fill("Altitude (m)", altitude);
  }
  await app.wait(async () => !(await app.isDisabled("Finish setup")), "Finish setup to enable");
  await app.click("Finish setup");
  await app.waitText("Processing output", 60_000);
}

/**
 * Update from the Process data tab, which checks by itself, and wait for the published result; returns the summary line. `site` is the
 * project folder: a new run folder is how a finished update is told from the previous summary.
 */
export async function processAll(app, site) {
  const runs = async () => (await fs.readdir(path.join(site, "runs")).catch(() => [])).length;
  const before = await runs();
  // New data offers an update; a changed configuration offers a rebuild.
  await app.wait(
    async () => (await app.canClick("Update output")) || (await app.canClick("Rebuild output")),
    "an update or a rebuild to be offered",
    60_000,
  );
  await app.click((await app.canClick("Update output")) ? "Update output" : "Rebuild output");
  await app.wait(async () => (await runs()) > before, "the run to start", 30_000);
  // The run record is the engine's own word on how it ended; the screen must then say the same.
  let record;
  await app.wait(
    async () => {
      const dirs = await fs.readdir(path.join(site, "runs"));
      const all = await Promise.all(
        dirs.map((d) =>
          fs
            .readFile(path.join(site, "runs", d, "run.json"), "utf8")
            .then(JSON.parse)
            .catch(() => null),
        ),
      );
      record = all.filter(Boolean).sort((a, b) => a.created.localeCompare(b.created)).at(-1);
      return record && !["prepared", "running"].includes(record.status);
    },
    "the run to finish",
    300_000,
  );
  assert(record.message, `the run ended without a summary (${record.status}: ${record.error})`);
  await app.waitText(record.message);
  return record.message;
}

/** One sonic and one open-path analyzer on one stream, ready to process. */
export async function quickSetup(app, folder, name, file, where) {
  await createSite(app, folder, name);
  await saveSensor(app, { model: "csat3", name: "Sonic" });
  await app.click("Add another sensor");
  await saveSensor(app, { model: "li7500", name: "IRGA" });
  await attachData(app, [file]);
  await app.click("Continue to mapping");
  await app.waitText("Map columns to each sensor");
  await app.click("Confirm and next sensor");
  await app.waitText("CO₂");
  await app.click("Confirm and review");
  await finishSetup(app, where);
}

/** Pick a date and time in a recorded-clock field: `day` is YYYY-MM-DD. */
export async function pickDate(app, label, day, hour, minute) {
  await app.click(`Choose ${label}`);
  await app.click(day);
  await app.choose("Hour", hour);
  await app.choose("Minute", minute);
  await app.click("Done");
}

/** The project's sensor inventory, from any of its tabs. */
export async function sensorsTab(app) {
  await app.click("Sensors");
  await app.waitText("registered sensors");
}
