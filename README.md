# vortice-ui

A desktop app for [vortice](https://github.com/sehnem/vortice), the eddy-covariance
processing library. Describe a station, process its data and look at the results,
without writing TOML and without hiding what the TOML says.

- **Set up a station:** sensors and their mounting, data files, column mapping with
  units, location and crop or canopy records, all in a guided flow that keeps a dated
  history of every change.
- **Read your data as it is:** Campbell TOA5 and TOB1/2/3, CSV, LI-COR GHG and Parquet
  files are inspected in place, with their columns, units, sampling and coverage.
- **Process it:** configure the processing methods and quality control, then update or
  rebuild one cumulative output per configuration. Runs continue outside the window and
  can be stopped and resumed.
- **Look at the output:** fluxes as time series coloured by quality flag, a day-by-time
  fingerprint, the typical day and relationships between variables, plus the full tables
  and footprints.
- **Cannot run a bad configuration:** every save is planned by the same planner the run
  uses, so the forms and the run never disagree.

The detail of each part is in [docs/FEATURES.md](docs/FEATURES.md).

## Install

Installers for Linux (AppImage, `.deb`), macOS on Apple silicon (`.dmg`) and Windows (setup `.exe`) are
attached to each [release](https://github.com/sehnem/vortice-ui/releases). They are not
signed or notarized yet, so macOS and Windows warn on first launch.

To try it, open `examples/cs120-reference`, a configured project built from the
committed CS_120 fixture, including recorded data and canopy height.

## Develop

You need Node 24+, a Rust toolchain, [uv](https://docs.astral.sh/uv/), the
[Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your system, and the
vortice and tob-conversor repositories checked out next to this one (`../vortice`,
`../tob-conversor`). The engine installs both from there, editable.

```bash
make setup        # npm packages and the engine environment (builds vortice)
make dev          # the app with hot reload
make check        # everything CI runs, except the installers
make fmt          # format Python, TypeScript and Rust
pre-commit install
```

### Layout

| Path | What |
|---|---|
| `src/` | the webview: React, TypeScript, Mantine |
| `src-tauri/` | the desktop shell (Tauri v2, Rust): window, engine sidecar, commands |
| `engine/` | the engine (Python): vortice's API as JSON-RPC methods on the sidecar's stdio |
| `qa/` | native user-flow tests and real-data scenarios, see [qa/README.md](qa/README.md) |
| `examples/` | the CS_120 example project |
| `scripts/` | repository checks, the version tool and the installer build |
| `brand/` | the icon source |

The engine speaks JSON-RPC 2.0 over the sidecar's stdio in length-prefixed frames (see
`engine/src/vortice_ui_engine/protocol.py`). The webview's types for its methods
(`src/contract.ts`) are generated from the engine's models: run `make contract` after
changing them, since CI fails when the file is stale. `VORTICE_UI_ENGINE` overrides how
the shell starts the engine, as a JSON array of the program and its arguments.

## Installers and releases

`make installer` builds this machine's installers exactly as CI does: a standalone Python
and the production engine are packaged into the app, the relocated runtime is
smoke-tested, then Tauri bundles it. The result is in
`src-tauri/target/<target>/release/bundle/`. Cross-building is not possible; each
platform is built on its own runner.

| Workflow | When | What |
|---|---|---|
| `ci.yml` | every push and pull request | webview, engine and shell checks; on `main` and by hand also the installers |
| `installers.yml` | called by the other two | Linux x64 and arm64, macOS arm64, Windows x64 |
| `release.yml` | a `v*` tag | checks the tag against the app's version, builds every platform and opens a draft release with the installers and `SHA256SUMS` |

To build only some installers by hand, run `ci.yml` from the Actions tab and name them in
`platforms` (for example `macos-arm64 windows-x64`). The `VORTICE_REF` repository variable
selects the vortice branch CI builds against (default `main`).

To release:

```bash
node scripts/version.mjs set 0.2.0      # webview, Tauri, crate, engine and the lock files
git commit -am "Release 0.2.0"
git tag v0.2.0 && git push && git push --tags
```

Review the draft on GitHub and publish it by hand; nothing is public before that. A tag
with a suffix (`v0.2.0-rc.1`) becomes a prerelease.

## License

AGPL-3.0-or-later, see [LICENSE](LICENSE). Font licenses are in `public/fonts/`.
