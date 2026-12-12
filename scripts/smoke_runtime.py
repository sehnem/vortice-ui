# SPDX-License-Identifier: AGPL-3.0-or-later
"""Verify the relocated interpreter, native extensions, spawned workers and RPC."""
from __future__ import annotations

import json
import os
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    runtime = ROOT / "build/runtime"
    relocated = ROOT / "build/relocated runtime é"
    runtime.rename(relocated)
    try:
        python = relocated / ("python/python.exe" if os.name == "nt" else "python/bin/python3")
        env = {**os.environ, "PYTHONPATH": str(relocated / "site-packages"),
               "PYTHONNOUSERSITE": "1", "PYTHONDONTWRITEBYTECODE": "1"}
        for key in ("VIRTUAL_ENV", "PYTHONHOME"):
            env.pop(key, None)
        with tempfile.TemporaryDirectory() as cwd:
            subprocess.run([str(python), "-s", "-B", "-c", """
import concurrent.futures, importlib.util, multiprocessing, pathlib, struct, vortice, tob, polars, pydantic, numpy, psutil
from zoneinfo import ZoneInfo
assert ZoneInfo('America/Sao_Paulo')
# Only tob's Polars engine is used: its optional pandas, PyArrow and DuckDB extras (about
# 275 MB) must not come back into the bundle through a dependency.
extras = [m for m in ('pyarrow', 'pandas', 'duckdb') if importlib.util.find_spec(m)]
assert not extras, f'unexpected in the bundle: {extras}'
for module in (vortice, tob, polars, pydantic):
    assert pathlib.Path(importlib.util.cache_from_source(module.__file__)).exists(), f'no bytecode shipped for {module.__name__}'
head = '\\n'.join(['"TOB1","ST","CR1000X","1","OS","PROG","SIG","t"', '"SECONDS","NANOSECONDS","RECORD","x"',
                   '"","","",""', '"","","","Smp"', '"ULONG","ULONG","ULONG","IEEE4"', '']).encode()
rows = b''.join(struct.pack('<IIIf', 1_000_000_000 + i, 0, i, 1.5 * i) for i in range(3))
open('t.dat', 'wb').write(head + rows)
frame = tob.read_tob('t.dat', engine='polars')
assert frame.shape == (3, 2) and frame['x'].to_list() == [0.0, 1.5, 3.0], frame
with concurrent.futures.ProcessPoolExecutor(max_workers=2, mp_context=multiprocessing.get_context('spawn')) as pool:
    assert pool.submit(eval, "__import__('polars').DataFrame({'x':[1,2]}).select(__import__('polars').col('x').sum()).item()").result() == 3
print('Relocated native imports and spawned workers passed')
"""], env=env, cwd=cwd, check=True, timeout=120)
            payload = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "app.hello", "params": {}}).encode()
            frame = len(payload).to_bytes(4, "big") + b"J" + payload
            process = subprocess.run([str(python), "-s", "-B", "-m", "vortice_ui_engine"],
                                     input=frame, capture_output=True, env=env, cwd=cwd, timeout=30,
                                     check=True)
            assert process.stdout[4:5] == b"J", process.stderr.decode(errors="replace")
            size = int.from_bytes(process.stdout[:4], "big")
            reply = json.loads(process.stdout[5:5 + size])
            assert reply["result"]["engine"] and reply["result"]["tob"], reply
            print("Bundled engine RPC passed")
    finally:
        relocated.rename(runtime)


if __name__ == "__main__":
    main()
