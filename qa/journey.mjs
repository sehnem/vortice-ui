// SPDX-License-Identifier: AGPL-3.0-or-later
// A beginner's first hour, through the real window. Nothing is configured beyond what the
// screens ask for.
//
//   QA_DRIVER=http://127.0.0.1:4444 node qa/journey.mjs [J1|J2|...]
//
// J1  one sonic and one gas analyzer, from a new site to published fluxes
// J3  the gas analyzer is replaced half way through the record (a dated sensor change)
// J4  later data arrives for a site that is already processing
// J5  a second sonic goes up later and is mapped from the Sensors tab
// J6  a crop is recorded on a processed site and the rebuilt output follows its height
// J7  an integrated sonic (IRGASON) is refused until its analyzer head is declared
// J9  the same with a healthy methane word: CO₂ and CH₄ fluxes both publish
// J8  CO₂ and CH₄ together: sonic, CO₂/H₂O analyzer and CH₄ analyzer, each with its status word
// J2  two sonic/analyzer sets in two systems (set B's columns are a copy of set A's: a
//     synthetic control, so both systems must publish identical fluxes)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { App, repo } from "./lib/app.mjs";
import {
  attachData,
  chooseColumns,
  createSite,
  finishSetup,
  pickDate,
  processAll,
  quickSetup,
  saveSensor,
  sensorsTab,
} from "./lib/flows.mjs";

const out = await fs.mkdtemp("/tmp/vortice-journey-");
const python = path.join(repo, "engine/.venv/bin/python");
const reference = path.join(repo, "examples/cs120-reference/source/hf.parquet");
const only = process.argv[2];
const app = new App({ out });
const where = { latitude: "-30.431944", longitude: "-53.1825", altitude: "83" };

const WIND = {
  u: "Wind velocity (u)",
  v: "Wind velocity (v)",
  w: "Wind velocity (w)",
  TS: "Sonic temperature",
};
const sonicColumns = (suffix) =>
  Object.fromEntries(Object.entries(WIND).map(([column, name]) => [name, column + suffix]));

/** What the newest run of a project published, per system. */
function fluxes(site) {
  return JSON.parse(
    execFileSync(
      python,
      [
        "-c",
        `
import sys, json, polars as pl
from pathlib import Path
runs = sorted(Path(sys.argv[1], "runs").glob("*/output/fluxes.parquet"), key=lambda p: p.stat().st_mtime)
df = pl.read_parquet(runs[-1])
numeric = [c for c in df.columns if df[c].dtype in (pl.Float64, pl.Float32)]
by_system = {s: df.filter(pl.col("system") == s).sort("period_start") for s in df["system"].unique().to_list()}
names = sorted(by_system)
print(json.dumps({
  "systems": names,
  "periods": {s: by_system[s].height for s in names},
  "columns": len(numeric),
  "max_difference": max(
    (by_system[names[0]][c] - by_system[names[1]][c]).abs().max() or 0
    for c in numeric if by_system[names[0]][c].null_count() < by_system[names[0]].height
  ) if len(names) == 2 else None,
}))`,
        site,
      ],
      { encoding: "utf8" },
    ),
  );
}

/** How many periods of the newest run have a value, for each CO₂, CH₄, AGC and diagnostic column. */
function valueCounts(site) {
  return JSON.parse(
    execFileSync(
      python,
      [
        "-c",
        `
import sys, json, polars as pl
from pathlib import Path
runs = sorted(Path(sys.argv[1], "runs").glob("*/output/fluxes.parquet"), key=lambda p: p.stat().st_mtime)
df = pl.read_parquet(runs[-1])
print(json.dumps({c: df[c].drop_nulls().len() for c in df.columns if any(k in c.lower() for k in ("ch4", "co2", "agc", "diag"))}))`,
        site,
      ],
      { encoding: "utf8" },
    ),
  );
}

/** The newest run's periods (when each starts, its H) and the sensor installations it saw. */
function periods(site) {
  return JSON.parse(
    execFileSync(
      python,
      [
        "-c",
        `
import sys, json, polars as pl
from pathlib import Path
runs = sorted(Path(sys.argv[1], "runs").glob("*/output/fluxes.parquet"), key=lambda p: p.stat().st_mtime)
df = pl.read_parquet(runs[-1]).sort("period_start")
inst = pl.read_parquet(runs[-1].parent / "station_installations.parquet").sort("from")
fmt = lambda t: None if t is None else t.strftime("%H:%M")
print(json.dumps({
  "periods": [{"start": r["period_start"].strftime("%H:%M"), "h": r["h"], "le": r["le"], "co2_lag": r["CO2_time_lag"]} for r in df.iter_rows(named=True)],
  "installations": [[r["unit"], fmt(r["from"]), fmt(r["to"])] for r in inst.iter_rows(named=True)],
}))`,
        site,
      ],
      { encoding: "utf8" },
    ),
  );
}

/** The reference file with a second copy of every column, suffixed `_b`. */
function widen(target) {
  execFileSync(
    python,
    [
      "-c",
      `
import sys, polars as pl
df = pl.read_parquet(sys.argv[1])
copy = df.select([c for c in df.columns if c != "TIMESTAMP"]).rename({c: c + "_b" for c in df.columns if c != "TIMESTAMP"})
pl.concat([df, copy], how="horizontal").write_parquet(sys.argv[2])`,
      reference,
      target,
    ],
    { encoding: "utf8" },
  );
}

async function run(name, steps) {
  if (only && !name.startsWith(only)) return;
  await app.scenario(name, steps);
}

try {
  await app.start();

  const single = path.join(out, "Beginner site");
  await run("J1.1: a new site opens straight into a guided setup", async () => {
    await createSite(app, single, "Beginner site");
    assert(await app.isDisabled("Continue to data"), "cannot continue before a sensor is saved");
    await app.shot("j1-1-first-screen");
  });
  await run("J1.2: a sonic and a gas analyzer are saved, the clock is confirmed", async () => {
    await saveSensor(app, { model: "csat3", name: "Sonic" });
    await app.click("Add another sensor");
    await saveSensor(app, { model: "li7500", name: "IRGA" });
    await attachData(app, [reference]);
    await app.shot("j1-2-attached");
  });
  await run("J1.3: both sensors arrive with suggested columns and units", async () => {
    await app.click("Continue to mapping");
    await app.waitText("Map columns to each sensor");
    const values = await app.js(
      "return [...document.querySelectorAll('input')].map((i) => i.value)",
    );
    for (const column of ["u", "v", "w", "TS"])
      assert(values.includes(column), `${column} is suggested`);
    await app.click("Confirm and next sensor");
    await app.waitText("CO₂");
    await app.click("Confirm and review");
  });
  await run("J1.4: location is required, then setup finishes with no draft markers", async () => {
    await app.waitText("Review your setup");
    assert(await app.isDisabled("Finish setup"), "location is required");
    await finishSetup(app, where);
    const station = await fs.readFile(path.join(single, "station.toml"), "utf8");
    assert(!/TODO/.test(station), "no draft markers remain once the user has reviewed the values");
  });
  await run("J1.5: the check finds five periods and the update publishes them", async () => {
    await app.waitText("Ready to update");
    const text = await app.text();
    assert(text.includes("Available periods: 5"));
    assert(!text.includes("draft TODO"), "a reviewed station is not called a draft");
    assert.equal(await processAll(app, single), "5 periods OK, 0 skipped, 0 errors");
    await app.shot("j1-5-published");
    await app.noPageErrors();
  });
  await run("J1.6: the published output opens as charts", async () => {
    const plots = () => app.js("return document.querySelectorAll('.u-over').length");
    await app.click("View output");
    await app.waitText("Time series");
    await app.wait(async () => (await plots()) >= 1, "the flux time series");
    assert(await app.has("QC 0"), "the quality flags are named");
    await app.shot("j1-6-time-series");
    await app.click("Fingerprint");
    await app.wait(() => app.js("return !!document.querySelector('.fingerprint canvas')"), "the fingerprint");
    await app.click("Typical day");
    await app.wait(async () => (await plots()) >= 1, "the typical day");
    await app.click("Relationship");
    await app.wait(() => app.js("return !!document.querySelector('.scatter canvas')"), "the scatter");
    await app.click("Tables");
    await app.waitText("Output table");
    await app.js("document.querySelector('.mantine-Drawer-close').click()");
    await app.wait(() => app.js("return !document.querySelector('.mantine-Drawer-content')"), "the output viewer closes");
    await app.noPageErrors();
  });

  const double = path.join(out, "Two sets");
  const twoSets = path.join(out, "two-sets.parquet");
  await run("J2.1: four sensors in two systems are saved", async () => {
    widen(twoSets);
    await app.click("← Sites");
    await createSite(app, double, "Two sets");
    await saveSensor(app, { model: "csat3", name: "Sonic A", system: "ec" });
    await app.click("Add another sensor");
    await saveSensor(app, { model: "li7500", name: "IRGA A", system: "ec" });
    await app.click("Add another sensor");
    await saveSensor(app, { model: "csat3", name: "Sonic B", system: "ec2" });
    await app.click("Add another sensor");
    await saveSensor(app, { model: "li7500", name: "IRGA B", system: "ec2" });
    await attachData(app, [twoSets]);
  });
  await run("J2.2: set B is never silently given set A's columns", async () => {
    await app.click("Continue to mapping");
    await app.waitText("Map columns to each sensor");
    await app.click("Confirm and next sensor"); // Sonic A as suggested
    await app.waitText("CO₂");
    await app.click("Confirm and next sensor"); // IRGA A
    await app.waitText("Wind velocity (u)");
    const mapped = await app.js(
      "return [...document.querySelectorAll('input')].map((i) => i.value)",
    );
    assert(!mapped.includes("u"), "Sonic B does not start on set A's u column");
    assert(await app.isDisabled("Confirm and next sensor"), "and cannot be confirmed empty");
  });
  await run("J2.3: set B is mapped by hand and both systems publish", async () => {
    await chooseColumns(app, sonicColumns("_b"));
    await app.click("Confirm and next sensor");
    await app.waitText("CO₂");
    await chooseColumns(app, { "CO₂": "CO2_b", "H₂O": "H2O_b" });
    await app.click("Confirm and review");
    await finishSetup(app, where);
    assert.equal(await processAll(app, double), "10 periods OK, 0 skipped, 0 errors");
    const result = fluxes(double);
    assert.deepEqual(result.systems, ["ec", "ec2"]);
    assert.deepEqual(result.periods, { ec: 5, ec2: 5 });
    assert.equal(result.max_difference, 0, "identical inputs give identical fluxes in both systems");
    await app.shot("j2-3-published");
    await app.noPageErrors();
  });

  const changing = path.join(out, "Analyzer swap");
  let before;
  await run("J3.1: a finished site is processed with its first analyzer", async () => {
    if (!only?.startsWith("J3")) await app.click("← Sites");
    await quickSetup(app, changing, "Analyzer swap", reference, where);
    assert.equal(await processAll(app, changing), "5 periods OK, 0 skipped, 0 errors");
    before = periods(changing);
    assert.deepEqual(before.installations.map((i) => i[0]).sort(), ["IRGA", "Sonic"]);
  });
  await run("J3.2: the analyzer is replaced by a closed-path one at 12:30", async () => {
    await sensorsTab(app);
    await app.click("Open sensor IRGA");
    await app.click("Replace sensor");
    await pickDate(app, "Effective date and time", "2025-01-15", "12", "30");
    await app.choose("Instrument model", "li7200");
    await app.fill("Sensor ID", "IRGA2");
    await app.click("Replace sensor"); // the dialog's button
    await app.waitText("sampling tube");
    await app.fill("Tube length", "0.7");
    await app.fill("Tube inner diameter", "4");
    await app.fill("Flow rate (L/min)", "12");
    await app.shot("j3-2-replace");
    await app.click("Replace sensor");
    await app.waitText("UNSAVED CHANGES");
    await app.js("document.querySelector('.mantine-Drawer-close')?.click()");
    await app.waitGone("Sensor details");
    await app.click("Save configuration");
    await app.waitText("Configuration saved");
    await app.shot("j3-2-replaced");
  });
  await run("J3.3: the record is split between the two analyzers", async () => {
    await app.click("Process data");
    assert.equal(await processAll(app, changing), "5 periods OK, 0 skipped, 0 errors");
    const after = periods(changing);
    assert.deepEqual(after.installations.map((i) => i.slice(0, 3)).sort((a, b) => a[0].localeCompare(b[0])), [
      ["IRGA", "11:30", "12:30"],
      ["IRGA2", "12:30", null],
      ["Sonic", "11:30", null],
    ]);
    // The two periods recorded before the swap, the one ending at it included, must come out
    // exactly as they did with the first analyzer alone.
    assert.deepEqual(after.periods.slice(0, 2), before.periods.slice(0, 2));
    assert.notEqual(after.periods[1].co2_lag, null, "the period ending at the swap has its lag");
    await app.shot("j3-3-published");
    await app.noPageErrors();
  });

  const growing = path.join(out, "Growing site");
  const first = path.join(out, "first.parquet");
  const later = path.join(out, "later.parquet");
  let early;
  await run("J4.1: a site is processed with the data it has so far", async () => {
    execFileSync(
      python,
      [
        "-c",
        `
import sys, polars as pl
from datetime import datetime
df = pl.read_parquet(sys.argv[1]).sort("TIMESTAMP")
cut = pl.col("TIMESTAMP") <= datetime(2025, 1, 15, 13, 0)
df.filter(cut).write_parquet(sys.argv[2])
df.filter(~cut).write_parquet(sys.argv[3])`,
        reference,
        first,
        later,
      ],
      { encoding: "utf8" },
    );
    if (!only?.startsWith("J4")) await app.click("← Sites");
    await quickSetup(app, growing, "Growing site", first, where);
    assert.equal(await processAll(app, growing), "3 periods OK, 0 skipped, 0 errors");
    early = periods(growing);
  });
  await run("J4.2: a later file continues the stream without being asked anything", async () => {
    await app.click("Data");
    await app.click("Add data");
    await app.pick([later], "Add files…");
    await app.waitText("Continues this stream", 120_000);
    await app.shot("j4-2-append");
    await app.click("Add to site");
    await app.waitText("Ready to update", 120_000);
  });
  await run("J4.3: the update adds the new periods and keeps the old ones", async () => {
    assert.equal(await processAll(app, growing), "5 periods OK, 0 skipped, 0 errors");
    assert.deepEqual(periods(growing).periods.slice(0, 3), early.periods);
    await app.shot("j4-3-published");
    await app.noPageErrors();
  });

  const extended = path.join(out, "Second sonic");
  const wide = path.join(out, "wide.parquet");
  const station = () => fs.readFile(path.join(extended, "station.toml"), "utf8");
  const mapSecond = async () => {
    await app.click("Map columns for csat3");
    await app.waitText("Map columns to each sensor");
    await chooseColumns(app, sonicColumns("_b"));
  };
  await run("J5.1: a second sonic is added to a working site", async () => {
    widen(wide);
    if (!only?.startsWith("J5")) await app.click("← Sites");
    await quickSetup(app, extended, "Second sonic", wide, where);
    await sensorsTab(app);
    await app.click("Add sensor");
    await app.choose("Instrument model", "csat3");
    await app.click("Continue");
    await pickDate(app, "Effective date and time", "2025-01-15", "11", "00");
    await app.fill("Measurement system", "ec2");
    await app.fill("Height (m)", "5");
    await app.click("Add sensor");
    await app.waitText("UNSAVED CHANGES");
    // Saved so that its columns can be mapped next; the run refuses until they are.
    await app.click("Save configuration");
    await app.waitText("Configuration saved");
  });
  await run("J5.2: backing out of its mapping leaves the site as it was", async () => {
    const before = await station();
    await mapSecond();
    assert(await app.has("← Back to sensors"), "the mapping stays inside the Sensors tab");
    await app.shot("j5-2-mapping");
    await app.click("← Back to sensors");
    await app.waitText("Discard the unsaved");
    await app.click("Discard changes");
    await app.waitText("registered sensors");
    assert.equal(await station(), before);
    await app.click("Data");
    await app.waitText("Data streams");
    assert(!(await app.has("PROJECT SETUP")), "no unfinished setup is left behind");
  });
  await run("J5.3: mapping it publishes a second system", async () => {
    await sensorsTab(app);
    await mapSecond();
    await app.click("Confirm and review");
    await finishSetup(app, where);
    await processAll(app, extended);
    assert.deepEqual(fluxes(extended).systems, ["ec", "ec2"]);
    await app.shot("j5-3-published");
    await app.noPageErrors();
  });

  const cropped = path.join(out, "Crop site");
  await run("J6.1: a crop with its heights, harvest and stubble is recorded", async () => {
    if (!only?.startsWith("J6")) await app.click("← Sites");
    await quickSetup(app, cropped, "Crop site", reference, where);
    assert.equal(await processAll(app, cropped), "5 periods OK, 0 skipped, 0 errors");
    await app.click("Station settings");
    await app.click("Crop and canopy");
    await app.waitText("No crops yet");
    await app.click("Add crop");
    await app.fill("Crop", "Soybean");
    await pickDate(app, "Planting date", "2025-01-14", "00", "00");
    await app.click("Add height");
    await app.click("Choose Date 1");
    await app.click("2025-01-15");
    await app.click("Done");
    await app.fill("Height 1", "100");
    await pickDate(app, "Harvest date", "2025-01-15", "13", "00");
    await app.fill("Height left after harvest (optional)", "10");
    await app.shot("j6-1-dialog");
    await app.click("Apply to draft");
    await app.waitText("1 heights · latest 100 cm");
    await app.wait(
      () => app.js("return !!document.querySelector('[data-testid=canopy-chart] path')"),
      "the canopy chart",
    );
    await app.shot("j6-1-crop");
    await app.noHorizontalOverflow("crop page");
    await app.click("Save configuration");
    await app.waitText("Configuration saved");
  });
  await run("J6.2: the rebuilt output uses the height of each period", async () => {
    await app.click("Process data");
    assert.equal(await processAll(app, cropped), "5 periods OK, 0 skipped, 0 errors");
    const heights = JSON.parse(
      execFileSync(
        python,
        [
          "-c",
          `
import sys, json, polars as pl
from pathlib import Path
runs = sorted(Path(sys.argv[1], "runs").glob("*/output/fluxes.parquet"), key=lambda p: p.stat().st_mtime)
print(json.dumps(pl.read_parquet(runs[-1]).sort("period_start")["canopy_height"].to_list()))`,
          cropped,
        ],
        { encoding: "utf8" },
      ),
    );
    assert.deepEqual(heights, [1, 1, 1, 0.1, 0.1]);
    await app.noPageErrors();
  });

  // A configuration the run would reject cannot be written by the screens.
  await run("J7.1: an integrated sonic without its analyzer's optics cannot be saved", async () => {
    if (!only?.startsWith("J7")) await app.click("← Sites");
    await createSite(app, path.join(out, "irgason-site"), "IRGASON site");
    await app.choose("Sensor model", "irgason");
    await app.fill("Sensor name", "IRGASON");
    await app.fill("Measured height (m)", "3");
    assert(await app.has("This model needs its specifications"), "the missing optics are named");
    assert(await app.isDisabled("Save sensor"), "the sensor cannot be saved as it is");
    await app.shot("j7-1-blocked");
  });
  await run("J7.2: declaring the analyzer head and the sonic model unblocks it", async () => {
    await app.click("Define a custom model");
    await app.fill("Model ID", "qa_head");
    await app.search("Based on supported model", "irgason_ga", "irgason_ga");
    await app.fill("Vertical path length (m)", "0.1537");
    await app.fill("Horizontal path length (m)", "0.0095");
    await app.fill("Response time (s)", "0.1");
    await app.click("Add model definition");
    await app.click("Define a custom model");
    await app.fill("Model ID", "qa_irgason");
    await app.search("Based on supported model", "irgason", "irgason");
    await app.click("Coordinates, diagnostics and other model settings");
    await app.fill("Gas head", "qa_head");
    await app.click("Add model definition");
    await app.choose("Sensor model", "qa_irgason");
    assert(!(await app.has("This model needs its specifications")), "nothing is missing now");
    await app.click("Save sensor");
    await app.wait(async () => !(await app.has("Save sensor")), "the sensor to be saved");
    await app.noPageErrors();
  });

  // CO₂ and CH₄ together: a sonic, an open-path CO₂/H₂O analyzer and a methane analyzer, each
  // with its own status word among the file's columns.
  const methane = path.join(out, "Methane site");
  const inputs = () => app.js("return [...document.querySelectorAll('input')].map((i) => i.value)");
  await run("J8.1: a sonic, a CO₂ analyzer and a CH₄ analyzer are saved", async () => {
    // J7 ends inside a setup, whose way back is plain "Sites".
    if (!only?.startsWith("J8")) await app.click((await app.canClick("← Sites")) ? "← Sites" : "Sites");
    await createSite(app, methane, "Methane site");
    await saveSensor(app, { model: "csat3", name: "Sonic" });
    await app.click("Add another sensor");
    await saveSensor(app, { model: "li7500", name: "IRGA" });
    await app.click("Add another sensor");
    await saveSensor(app, { model: "li7700", name: "Methane" });
    await attachData(app, [reference]);
  });
  await run("J8.2: each sensor is offered its own status word, found by name", async () => {
    await app.click("Continue to mapping");
    await app.waitText("Map columns to each sensor");
    let values = await inputs();
    for (const column of ["u", "v", "w", "TS", "diag_CSAT"])
      assert(values.includes(column), `${column} is suggested for the sonic`);
    assert(!values.includes("Diag_LI7500"), "an analyzer's word is not the sonic's");
    await app.click("Confirm and next sensor");
    await app.waitText("CO₂");
    values = await inputs();
    for (const column of ["CO2", "H2O", "Diag_LI7500"])
      assert(values.includes(column), `${column} is suggested for the CO₂ analyzer`);
    assert(!values.includes("Diag_LI7700"), "the methane word is not the CO₂ analyzer's");
    await app.click("Confirm and next sensor");
    await app.choose("Recorded sensor output", "CH₄ density");
    await app.wait(async () => (await inputs()).includes("Diag_LI7700"), "the methane word");
    values = await inputs();
    assert(values.includes("CH4"), "CH4 is suggested for the methane analyzer");
    assert(!values.includes("CH4_mole_fraction"), "the mole fraction is not the density");
    await app.shot("j8-2-methane-mapping");
    await app.click("Confirm and review");
    await finishSetup(app, where);
    const station = await fs.readFile(path.join(methane, "station.toml"), "utf8");
    assert.equal((station.match(/role = "diagnostic"/g) ?? []).length, 3, "three status words");
    assert(/species = "ch4"/.test(station), "CH₄ is mapped");
  });
  await run("J8.3: the check names the methane word that removes most records, and CO₂ publishes", async () => {
    // The reference file's methane word says "no sample signal" for 96% of its records:
    // the check names it before the run instead of leaving an empty CH₄ column unexplained.
    await app.waitText("of the sampled records", 60_000);
    assert(await app.has("Diag_LI7700"), "the warning names the methane word's column");
    const summary = await processAll(app, methane);
    assert.match(summary, /periods OK, 0 skipped, 0 errors/);
    const columns = valueCounts(methane);
    console.log(`  output columns with values: ${JSON.stringify(columns)}`);
    assert(Object.keys(columns).some((c) => /co2_flux/i.test(c) && columns[c] > 0), "a CO₂ flux");
    assert("CH4_flux" in columns, "a CH₄ flux column");
    assert.equal(columns.CH4_flux, 0, "its flagged records are removed, so no CH₄ flux");
    await app.shot("j8-3-published");
    await app.noPageErrors();
  });

  // The same station when the methane analyzer's word reports a healthy instrument.
  const healthy = path.join(out, "Healthy methane site");
  await run("J9: with a healthy methane word, CO₂ and CH₄ fluxes both publish", async () => {
    const file = path.join(out, "healthy-methane.parquet");
    execFileSync(
      python,
      [
        "-c",
        `
import sys, polars as pl
df = pl.read_parquet(sys.argv[1])
# 1 = "7550 connected" and nothing else: a methane analyzer with a sample signal.
df.with_columns(pl.when(pl.col("Diag_LI7700").is_not_null()).then(1).otherwise(None).cast(pl.Int32).alias("Diag_LI7700")).write_parquet(sys.argv[2])`,
        reference,
        file,
      ],
      { encoding: "utf8" },
    );
    if (!only?.startsWith("J9")) await app.click((await app.canClick("← Sites")) ? "← Sites" : "Sites");
    await createSite(app, healthy, "Healthy methane site");
    for (const [model, name] of [["csat3", "Sonic"], ["li7500", "IRGA"], ["li7700", "Methane"]]) {
      await saveSensor(app, { model, name });
      if (model !== "li7700") await app.click("Add another sensor");
    }
    await attachData(app, [file]);
    await app.click("Continue to mapping");
    await app.waitText("Map columns to each sensor");
    await app.click("Confirm and next sensor");
    await app.waitText("CO₂");
    await app.click("Confirm and next sensor");
    await app.choose("Recorded sensor output", "CH₄ density");
    await app.wait(async () => (await inputs()).includes("Diag_LI7700"), "the methane word");
    await app.click("Confirm and review");
    await finishSetup(app, where);
    assert(!(await app.has("of the sampled records")), "a healthy word raises no warning");
    assert.match(await processAll(app, healthy), /periods OK, 0 skipped, 0 errors/);
    const columns = valueCounts(healthy);
    console.log(`  output columns with values: ${JSON.stringify(columns)}`);
    for (const flux of ["CO2_flux", "CH4_flux", "qc_CO2_flux", "qc_CH4_flux"])
      assert(columns[flux] > 0, `${flux} has values`);
    await app.shot("j9-published");
    await app.noPageErrors();
  });

  await fs.writeFile(path.join(out, "results.json"), JSON.stringify(app.results, null, 2));
  console.log(`All journey scenarios passed. Artifacts: ${out}`);
} catch (error) {
  console.error(error);
  await app.shot("failure").catch(() => {});
  const alerts = await app
    .js("return [...document.querySelectorAll('[role=alert]')].map((e) => e.innerText).join('\\n---\\n')")
    .catch(() => "");
  if (alerts) console.error(`Alerts on screen:\n${alerts}`);
  await fs.writeFile(path.join(out, "results.json"), JSON.stringify(app.results, null, 2));
  console.error(`Artifacts: ${out}`);
  process.exitCode = 1;
} finally {
  await app.stop();
}
