# Native UI acceptance

These scripts drive the real Linux Tauri executable through WebKitWebDriver: the
webview, the Rust bridge and the Python engine are all real, and only the file
dialog's answer is supplied by the harness. Build with
`npx tauri build --debug --no-bundle` (the frontend is embedded, so rebuild after a
frontend change) and start the driver with automation enabled in *its* environment.
Give it its own data folder, or the test sites are added to your own site list:

```sh
XDG_DATA_HOME=/tmp/vortice-qa-data TAURI_WEBVIEW_AUTOMATION=true WebKitWebDriver --port=4444
```

## Beginner journeys

`node qa/journey.mjs [J1|J2|J3|J4|J5|J6|J7|J8|J9]` acts as a first-time user and checks what the engine
actually published, not only what the screen says. It uses the shared harness in
`qa/lib/` (`app.mjs`: driver, accessible-name lookups, file-dialog stub, popover-aware
scoping; `flows.mjs`: the steps a person takes: create a site, save a sensor, attach data,
map columns, pick a date, finish setup, process).

```sh
QA_DRIVER=http://127.0.0.1:4444 node qa/journey.mjs
```

`QA_BINARY` runs them against another executable, such as the built AppImage.

| Scenario | What a beginner does, and what must hold |
|---|---|
| J1 | One sonic and one gas analyzer, from a new site to published fluxes. The location is required, no draft markers remain once the user has reviewed the values, five periods publish, and the output opens as charts (time series, fingerprint, typical day, relationship). |
| J2 | Two sonic/analyzer sets in two systems (set B is a column copy of set A, so both systems must publish identical fluxes). Set B is never silently given set A's columns. |
| J3 | The gas analyzer is replaced half way through the record with **Replace sensor**, by a closed-path one at 12:30. The dialog asks for its tube; the column mappings stay; five periods publish, the two recorded before the swap are identical to the first run, and the run's installations table shows the swap. |
| J4 | A later file arrives for a site that already publishes. It continues the stream without questions, lands on Process data, and the update adds the new periods while the old ones stay identical. |
| J5 | A second sonic goes up later in its own system, is saved, then mapped from the Sensors tab (the run refuses until its columns are mapped). Backing out halfway leaves `station.toml` untouched and no unfinished setup; finishing publishes both systems. |
| J6 | A crop with its heights, harvest and stubble is recorded on a processed site; the rebuilt output uses the canopy height of each period. |
| J7 | An integrated sonic (IRGASON) cannot be saved until its analyzer head is declared with its optics and the sonic model points at it; then it saves. |
| J8 | CO₂ and CH₄ together: a sonic, an open-path CO₂/H₂O analyzer and a methane analyzer each get their own status word suggested by name (never another instrument's), and the CO₂ and CH₄ fluxes publish. |
| J9 | The same station with a healthy methane word: the CO₂ and CH₄ fluxes (and their quality flags) both publish. |

Completion is read from the run record (`runs/*/run.json`), never from text left over on
the page from the previous run.

## Processing settings

`node qa/processing-tabs.mjs` copies the local CS120 reference project (`examples/cs120-reference`, not in the repository) to a temporary
site, browses every processing section at desktop and 960 × 720 sizes, checks for
horizontal overflow, edits, saves and restores a spike threshold, and compares the
whole configuration through the library's model. With `--factory-defaults` it does
the same on a new blank variant and checks its factory methods
([PROCESSING_DEFAULTS.md](PROCESSING_DEFAULTS.md)). `QA_DRIVER` and `QA_BINARY`
select the driver and the executable.

## Profiling

```sh
engine/.venv/bin/python qa/profile_tob.py /absolute/path/to/CS_120.dat
engine/.venv/bin/python qa/profile_import.py /absolute/path/to/project
```

The first records the peak memory of preview, inspection and conversion of a real
card image; the second times attaching an existing project's sources in a new
temporary project. Both leave the originals unchanged.

Engine tests cover cancellation and resume, source changes after review, external
station edits, duplicate sources, preserved values and provenance, and rejection of
malformed rows.
