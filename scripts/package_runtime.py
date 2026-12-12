# SPDX-License-Identifier: AGPL-3.0-or-later
"""Copy a uv-managed Python and a non-editable production environment into Tauri resources.

Run with the production environment's Python, never a system interpreter.
The generated overlay is used only for release builds; development needs no bundle.
"""
from __future__ import annotations

import compileall
import json
import platform
import py_compile
import shutil
import subprocess
import sys
import sysconfig
import tempfile
from importlib.metadata import distributions
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

_VER = f"{sys.version_info.major}.{sys.version_info.minor}"
# What the app never runs, relative to the copied interpreter. The shell starts
# python/bin/python3 (python/python.exe on Windows), so the other names are dropped:
# copying with symlinks=False made each alias a full copy of the interpreter, and
# libpython twice. The rest is Tcl/Tk (no GUI is used), pip, the 2to3/IDLE/pydoc
# scripts, headers and the stdlib packages nothing imports.
#
# The layouts differ and the patterns must not cross: Windows and macOS paths are
# case-insensitive, so a Unix pattern such as lib/thread* (Tcl's thread extension) would
# match Windows' Lib/threading.py. Each platform gets only its own list.
_STDLIB_UNUSED = ("tkinter", "idlelib", "turtledemo", "ensurepip", "lib2to3", "test", "site-packages")
PRUNE_UNIX = (
    "bin/python", f"bin/python{_VER}", f"bin/python{_VER}-config", "bin/python3-config",
    "bin/2to3*", "bin/idle3*", "bin/pip*", "bin/pydoc3*",
    f"lib/libpython{_VER}.so", "lib/libtcl*", "lib/libtk*", "lib/tcl[0-9]*", "lib/tk[0-9]*",
    "lib/itcl[0-9]*", "lib/thread[0-9]*", "lib/pkgconfig", "include", "share",
    *(f"lib/python{_VER}/{name}" for name in _STDLIB_UNUSED),
    f"lib/python{_VER}/lib-dynload/_tkinter*", f"lib/python{_VER}/config-{_VER}-*",
)
PRUNE_WINDOWS = (
    *(f"Lib/{name}" for name in _STDLIB_UNUSED),
    "tcl", "libs", "include", "DLLs/_tkinter.pyd", "DLLs/tcl[0-9]*.dll", "DLLs/tk[0-9]*.dll",
)
PRUNE_PYTHON = PRUNE_WINDOWS if sys.platform == "win32" else PRUNE_UNIX
# numpy ships its own test suites inside the wheel.
PRUNE_SITE_PACKAGES = ("numpy/**/tests", "numpy/_core/include")


def prune(root: Path, patterns: tuple[str, ...]) -> int:
    """Delete what the patterns match under root; return the bytes freed."""
    freed = 0
    for pattern in patterns:
        for path in sorted(root.glob(pattern)):
            if path.is_dir():
                freed += sum(f.stat().st_size for f in path.rglob("*") if f.is_file())
                shutil.rmtree(path)
            elif path.exists():
                freed += path.stat().st_size
                path.unlink()
    return freed


def drop_shared_libpython(python: Path) -> int:
    """Linux: remove libpython's shared copy (32 MB) when the interpreter does not use it.

    The python-build-standalone interpreter is linked statically, so the shared library is
    only there for embedders. Rather than assume it, run the interpreter without it and
    put it back if that fails. Returns the bytes freed.
    """
    if not sys.platform.startswith("linux"):
        return 0
    libs = [path for pattern in (f"libpython{_VER}.so*", "libpython3.so")
            for path in sorted((python / "lib").glob(pattern))]
    if not libs:
        return 0
    with tempfile.TemporaryDirectory() as holding:
        for lib in libs:
            shutil.move(lib, Path(holding) / lib.name)
        probe = subprocess.run(
            [str(python / "bin" / "python3"), "-I", "-S", "-c",
             "import sys, ctypes, ssl, decimal, zlib, sqlite3, multiprocessing"],
            capture_output=True, check=False)
        if probe.returncode == 0:
            return sum(f.stat().st_size for f in Path(holding).iterdir())
        for lib in libs:
            shutil.move(Path(holding) / lib.name, lib)
    print("The interpreter needs libpython's shared library: kept")
    return 0


def precompile(runtime: Path) -> None:
    """Ship bytecode, so no launch compiles the dependency tree again.

    The installed app is read-only, so Python cannot cache bytecode there and would compile
    every module on each start, in the engine and in every worker it spawns (1.5 s against
    0.5 s to import the engine). The bundle never changes, so the cached files skip the
    check against their source; file names are stored relative, as the tree is relocated.
    """
    site = runtime / "site-packages"
    compileall.compile_dir(
        site, quiet=1, workers=0, force=True, stripdir=str(site),
        invalidation_mode=py_compile.PycInvalidationMode.UNCHECKED_HASH)
    stdlib = next((runtime / "python").glob("lib/python3*"), runtime / "python" / "Lib")
    compileall.compile_dir(stdlib, quiet=1, workers=0)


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
    freed = prune(runtime / "python", PRUNE_PYTHON) + prune(runtime / "site-packages", PRUNE_SITE_PACKAGES)
    freed += drop_shared_libpython(runtime / "python")
    print(f"Pruned {freed / 2**20:.0f} MiB the app never runs")
    precompile(runtime)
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
