# SPDX-License-Identifier: AGPL-3.0-or-later
"""Copy a uv-managed Python and a non-editable production environment into Tauri resources.

Run with the production environment's Python, never a system interpreter.
The generated overlay is used only for release builds; development needs no bundle.
"""
from __future__ import annotations

import json
import platform
import shutil
import subprocess
import sys
import sysconfig
from importlib.metadata import distributions
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    if sys.prefix == sys.base_prefix:
        raise SystemExit("Run with the production .venv's Python")
    packages = Path(sysconfig.get_path("purelib"))
    for dist in distributions():
        direct = dist.read_text("direct_url.json")
        if direct and json.loads(direct).get("dir_info", {}).get("editable"):
            raise SystemExit("Editable packages cannot ship: use uv sync --no-editable")
    base = Path(sys.base_prefix)
    if not (base / "BUILD").exists():
        raise SystemExit("Use a uv-managed python-build-standalone interpreter")
    runtime = ROOT / "build" / "runtime"
    if runtime.exists():
        raise SystemExit(f"Use a fresh build directory: {runtime}")
    runtime.mkdir(parents=True)
    shutil.copytree(base, runtime / "python", symlinks=False)
    shutil.copytree(packages, runtime / "site-packages", symlinks=False,
                    ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
    manifest = {
        "python": sys.version,
        "platform": platform.platform(),
        "architecture": platform.machine(),
        "packages": {d.metadata["Name"]: d.version for d in distributions()},
        "sources": {},
    }
    for name in ("vortice-ui", "vortice", "tob-conversor"):
        manifest["sources"][name] = subprocess.check_output(
            ["git", "-C", str(ROOT if name == "vortice-ui" else ROOT.parent / name),
             "rev-parse", "HEAD"], text=True).strip()
    (runtime / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    overlay = {"bundle": {"resources": {str(runtime): "runtime/"}}}
    (ROOT / "src-tauri/release-resources.json").write_text(json.dumps(overlay, indent=2) + "\n")
    print(f"Bundled runtime: {runtime} ({platform.machine()})")


if __name__ == "__main__":
    main()
