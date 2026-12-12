# SPDX-License-Identifier: AGPL-3.0-or-later
"""Profile a real TOB preview, exact summary and verified batch conversion."""

import json
import resource
import sys
import tempfile
import time
from pathlib import Path

import polars as pl
import vortice
from vortice.config.station import Stream

source = Path(sys.argv[1]).resolve()
folder = Path(tempfile.mkdtemp(prefix="vortice-tob-profile-", dir="/tmp"))
stream = Stream(id="profile", format="tob", files=[str(source)], sampling="10 Hz")
measurements = {}


def measure(name, action):
    started = time.monotonic()
    result = action()
    measurements[name] = {
        "seconds": round(time.monotonic() - started, 3),
        "peak_rss_mib": round(
            resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024, 1
        ),
    }
    print(name, measurements[name], flush=True)
    return result


sample = measure("preview_20", lambda: vortice.preview_stream(source, stream))
assert not sample.issues and sample.frame is not None and sample.frame.height == 20
summary = measure("inspect", lambda: vortice.inspect(source, strict=True))
converted = measure(
    "convert", lambda: vortice.convert_file(source, folder / "data", timezone="UTC")
)
assert converted.records == summary.records
assert (
    sum(pl.scan_parquet(p).select(pl.len()).collect().item() for p in converted.files)
    == summary.records
)
report = {
    "source": str(source),
    "source_bytes": source.stat().st_size,
    "source_sha256": converted.source_hash,
    "records": converted.records,
    "first": str(summary.first),
    "last": str(summary.last),
    "step_s": summary.step_s,
    "files": len(converted.files),
    "output_bytes": sum(p.stat().st_size for p in converted.files),
    "measurements": measurements,
}
(folder / "report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
print(json.dumps(report, indent=2), flush=True)
print(f"Artifacts: {folder}", flush=True)
