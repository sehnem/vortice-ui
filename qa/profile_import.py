# SPDX-License-Identifier: AGPL-3.0-or-later
"""Time a direct import of an existing project's sources in a new /tmp project."""

import hashlib
import json
import sys
import tempfile
import threading
import time
from pathlib import Path

from vortice_ui_engine import methods
from vortice_ui_engine.imports import (
    ApplyParams,
    ImportRef,
    PrepareParams,
    Selection,
    apply,
    import_plan,
    prepare,
)
from vortice_ui_engine.project import (
    CreateParams,
    ProjectParams,
    _discover,
    _locate,
    _streams,
    create,
    open_project,
)

source, station = _locate(Path(sys.argv[1]))
before = hashlib.sha256(station.read_bytes()).hexdigest()
streams, _, problems = _streams(station)
assert not problems, problems
files = list(dict.fromkeys(str(f) for s in streams for f in _discover(s, station.parent)[0]))
root = Path(tempfile.mkdtemp(prefix="vortice-import-profile-"))
create(CreateParams(path=str(root), name="Import performance check"))


def measure(start):
    finished = threading.Event()
    outcome = {}

    def sender(message):
        if message["method"] == "job.done":
            outcome.update(message["params"])
            finished.set()

    methods.set_sender(sender)
    started = time.monotonic()
    try:
        result = start()
        assert finished.wait(600), "Import benchmark timed out"
        assert outcome["ok"], outcome
        return result, round(time.monotonic() - started, 3)
    finally:
        methods.set_sender(None)


prepared, review_s = measure(lambda: prepare(PrepareParams(path=str(root), sources=files)))
plan = import_plan(ImportRef(path=str(root), import_id=prepared.import_id))
_, attach_s = measure(
    lambda: apply(
        ApplyParams(
            path=str(root),
            import_id=plan.id,
            mode="direct",
            confirmed=True,
            selections=[
                Selection(id=g.id, sampling=g.sampling, timezone="UTC") for g in plan.groups
            ],
        )
    )
)
info = open_project(ProjectParams(path=str(root)))
assert hashlib.sha256(station.read_bytes()).hexdigest() == before
report = {
    "source_project": str(source),
    "source_station_sha256": before,
    "temporary_project": str(root),
    "files": len(files),
    "review_s": review_s,
    "attach_and_index_s": attach_s,
    "total_s": round(review_s + attach_s, 3),
    "records": sum(s.records for s in info.streams),
    "excluded": len(plan.excluded),
}
(root / "benchmark.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
print(json.dumps(report, indent=2), flush=True)
