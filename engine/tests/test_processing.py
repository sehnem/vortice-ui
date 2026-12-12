# SPDX-License-Identifier: AGPL-3.0-or-later
"""A configuration has one current cumulative output, published atomically."""

import json
from datetime import datetime

import polars as pl
import pytest
import vortice
from polars.testing import assert_frame_equal
from test_configuration import configured as configured_project  # noqa: F401
from test_runs import wait_for

from vortice_ui_engine.processing import location, overview, plan, published
from vortice_ui_engine.project import ProjectParams
from vortice_ui_engine.runs import CheckParams, StartRun, _sources, check, folder, start


def configure(root):
    proc = vortice.processing.load(root / "processing/default.toml")
    window = proc.processing.periods.model_copy(
        update={"start": datetime(2025, 1, 15, 12), "end": datetime(2025, 1, 15, 13, 30)}
    )
    proc.update(proc.processing.model_copy(update={"periods": window})).write(
        root / "processing/default.toml"
    )


def run_update(root, mode="update"):
    options = CheckParams(path=str(root), variant="default", mode=mode, block=1)
    report = check(options)
    assert report.ok, report.findings
    record = start(StartRun(**options.model_dump(), token=report.token))
    result = wait_for(root, record.id)
    assert result.status == "complete", result.error
    return result, report


def test_cumulative_append_unchanged_and_rebuild(configured_project):  # noqa: F811
    root = configured_project
    configure(root)
    station = vortice.station.load(root / "station.toml")
    stream = station.station.streams[0]
    from vortice.io.stream import discover

    file = discover(stream, lambda p: root / p)[0]
    original = pl.read_parquet(file)
    early, later = root / "early.parquet", root / "later.parquet"
    original.filter(pl.col("TIMESTAMP") <= datetime(2025, 1, 15, 13)).write_parquet(early)
    original.filter(pl.col("TIMESTAMP") > datetime(2025, 1, 15, 13)).write_parquet(later)

    def sources(files):
        updated = stream.model_copy(
            update={"files": [str(p) for p in files], "paths": [], "pattern": None}
        )
        station.update(station.station.model_copy(update={"streams": [updated]})).write(
            root / "station.toml"
        )

    sources([early])
    first, report = run_update(root)
    assert report.update.action == "initial"
    assert published(root, "default")["run_id"] == first.id
    sources([early, later])
    second, report = run_update(root)
    assert report.update.action == "update" and report.update.added == 1
    assert second.summary["reused"] >= 1
    assert second.summary["ok"] == 4
    old_path = location(root, "default") / "current.json"
    assert json.loads(old_path.read_text())["run_id"] == second.id
    direct = vortice.run(
        vortice.load(root / "processing/default.toml"), output=root / "fresh", block=1
    )
    assert_frame_equal(
        pl.read_parquet(folder(root, second.id) / "output/fluxes.parquet"),
        pl.read_parquet(direct.output / "fluxes.parquet"),
        check_exact=True,
    )
    report = check(CheckParams(path=str(root), mode="update", block=1))
    assert report.update.action == "unchanged"
    with pytest.raises(ValueError, match="up to date"):
        start(StartRun(path=str(root), mode="update", block=1, token=report.token))
    rebuilt, report = run_update(root, "rebuild")
    assert report.update.action == "rebuild" and rebuilt.summary["reused"] == 0
    assert published(root, "default")["run_id"] == rebuilt.id
    assert (folder(root, first.id) / "output/fluxes.parquet").exists()
    assert overview(ProjectParams(path=str(root))).configurations[0].run_id == rebuilt.id
    # Simulate a crash after publishing but before saving the final worker status.
    record_path = folder(root, rebuilt.id) / "run.json"
    crashed = json.loads(record_path.read_text())
    crashed.update(status="running", pid=None)
    record_path.write_text(json.dumps(crashed))
    from vortice_ui_engine.runs import RunRef, get

    recovered = get(RunRef(path=str(root), run_id=rebuilt.id))
    assert recovered.status == "complete" and recovered.summary["ok"] == 4


def test_settings_changes_and_failed_updates_keep_published_output(configured_project, monkeypatch):  # noqa: F811
    root = configured_project
    configure(root)
    first, _ = run_update(root)
    before = (location(root, "default") / "current.json").read_bytes()
    proc = vortice.processing.load(root / "processing/default.toml")
    proc.update(
        proc.processing.model_copy(
            update={
                "processing": proc.processing.processing.model_copy(update={"max_missing_pct": 11})
            }
        )
    ).write(root / "processing/default.toml")
    cfg = vortice.load(root / "processing/default.toml")
    assert plan(root, "default", _sources(cfg)).action == "rebuild"
    assert overview(ProjectParams(path=str(root))).configurations[0].settings_changed
    import vortice_ui_engine.runner as worker
    import vortice_ui_engine.runs as runs

    monkeypatch.setattr(runs, "launch", lambda root, record, resume: record)
    options = CheckParams(path=str(root), mode="update", block=1)
    record = start(StartRun(**options.model_dump(), token=check(options).token))

    def failed(*args, **kwargs):
        raise RuntimeError("Explicit failure control; no output published")

    monkeypatch.setattr(worker.vortice, "run", failed)
    worker.execute(root, record.id)
    assert (location(root, "default") / "current.json").read_bytes() == before
    assert published(root, "default")["run_id"] == first.id


def test_cumulative_updates_reject_ad_hoc_period_overrides(configured_project):  # noqa: F811
    with pytest.raises(ValueError, match="saved configuration"):
        check(
            CheckParams(
                path=str(configured_project), mode="update", start=datetime(2025, 1, 15, 12)
            )
        )


def test_source_order_changes_trigger_an_update(configured_project):  # noqa: F811
    from shutil import copyfile

    from vortice.io.stream import discover

    root = configured_project
    configure(root)
    station = vortice.station.load(root / "station.toml")
    stream = station.station.streams[0]
    original = discover(stream, lambda p: root / p)[0]
    duplicate = root / "same-records-second-source.parquet"
    copyfile(original, duplicate)

    def sources(files):
        updated = stream.model_copy(update={"files": files, "paths": [], "pattern": None})
        station.update(station.station.model_copy(update={"streams": [updated]})).write(
            root / "station.toml"
        )

    sources([str(original), str(duplicate)])
    first, _ = run_update(root)
    sources([str(duplicate), str(original)])
    report = check(CheckParams(path=str(root), mode="update", block=1))
    assert report.update.action == "update"
    assert report.update.added == report.update.changed == report.update.removed == 0
    second, _ = run_update(root)
    assert second.id != first.id
    assert second.summary["reused"] == 0


def test_empty_saved_window_cannot_replace_published_output(configured_project):  # noqa: F811
    root = configured_project
    configure(root)
    first, _ = run_update(root)
    before = (location(root, "default") / "current.json").read_bytes()
    proc = vortice.processing.load(root / "processing/default.toml")
    window = proc.processing.periods.model_copy(
        update={"start": datetime(2030, 1, 1), "end": datetime(2030, 1, 2)}
    )
    proc.update(proc.processing.model_copy(update={"periods": window})).write(
        root / "processing/default.toml"
    )
    options = CheckParams(path=str(root), mode="update", block=1)
    report = check(options)
    assert not report.ok
    assert report.periods == {"ec": 0}
    with pytest.raises(ValueError, match="validation failed"):
        start(StartRun(**options.model_dump(), token=report.token))
    assert (location(root, "default") / "current.json").read_bytes() == before
    assert published(root, "default")["run_id"] == first.id


def test_invalid_configuration_does_not_hide_other_published_outputs(configured_project):  # noqa: F811
    root = configured_project
    configure(root)
    first, _ = run_update(root)
    (root / "processing/broken.toml").write_text("[processing\n")
    outputs = {
        item.variant: item for item in overview(ProjectParams(path=str(root))).configurations
    }
    assert outputs["default"].run_id == first.id
    assert outputs["default"].first_period == "2025-01-15T12:00:00"
    assert outputs["default"].timezone == "UTC-03:00"
    assert outputs["broken"].problem
    assert outputs["broken"].run_id is None
