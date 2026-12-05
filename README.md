# vortice-ui

The desktop app for [vortice](https://github.com/sehnem/vortice): describe an
eddy-covariance station, process it, and understand the results, without writing
TOML and without hiding what the TOML says.

Licensed under AGPL-3.0-or-later; see [LICENSE](LICENSE).

**Status:** milestone M1 under way. The shell, the webview and the engine sidecar
start and shake hands; **Tools → File inspector** opens any file vortice reads (TOA5,
TOB1/2/3, CSV, GHG, Parquet) from a dialog or by drop, shows its format, records,
span, sampling, columns with units and stated facts, and plots columns on a shared
time axis (drag to zoom, double-click for the whole file). Projects come next.

## Layout

| Path | What |
|---|---|
| `src/` | the webview: React, TypeScript, Mantine |
| `src-tauri/` | the desktop shell (Tauri v2, Rust): window, engine sidecar, commands |
| `engine/` | the engine (Python): vortice's API as JSON-RPC methods on the sidecar's stdio |
| `scripts/` | repository checks |
| `brand/` | the icon source (`npx tauri icon brand/icon.png -o src-tauri/icons`) |

The engine speaks JSON-RPC 2.0 in length-prefixed frames (4-byte big-endian length,
one kind byte `J` or `B`, the payload); see `engine/src/vortice_ui_engine/protocol.py`.

## Develop

You need Node 24+, a Rust toolchain, [uv](https://docs.astral.sh/uv/), the
[Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your system, and
the vortice and tob-conversor repositories checked out next to this one
(`../vortice`, `../tob-conversor`): the engine installs vortice and tob from there,
editable. tob is always installed, so Campbell TOB1/TOB2/TOB3 files open out of the
box.

```bash
make setup        # npm packages and the engine environment (builds vortice)
make dev          # the app with hot reload
make check        # everything CI runs, except the installers
make fmt          # format Python, TypeScript and Rust
pre-commit install
```

The webview's types for the engine's methods (`src/contract.ts`) are generated from
the engine's models: `make contract` after changing them (CI fails when the file is
stale).

`VORTICE_UI_ENGINE` overrides how the shell starts the engine: a JSON array of the
program and its arguments.

CI reads the private vortice repository with the `VORTICE_TOKEN` secret (a
fine-grained token with read access to its contents); without it, the engine and
shell jobs are skipped with a warning.

Plans live in `plans/`, kept locally and not versioned.
