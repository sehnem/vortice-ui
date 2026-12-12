# SPDX-License-Identifier: AGPL-3.0-or-later
"""Real CS_120 runs, immutable snapshots, cancelled-block resume and paged output."""

import subprocess
import sys
import time
from datetime import datetime

import polars as pl
import pytest
import vortice
from polars.testing import assert_frame_equal
from test_configuration import configured as configured_project  # noqa: F401

from vortice_ui_engine.configuration import ConfigRef, CreateVariant, create_variant, load
from vortice_ui_engine.runs import (
    CheckParams,
    RunRef,
    StartRun,
    TableRef,
    cancel,
    check,
    folder,
    get,
    resume,
    start,
    table,
    verify_sources,
)
from vortice_ui_engine.runtime import physical_cores


@pytest.fixture
def configured(configured_project):  # noqa: F811 (shared pytest fixture)
    return configured_project


def options(root):
    return CheckParams(
        path=str(root),
        start=datetime(2025, 1, 15, 12),
        end=datetime(2025, 1, 15, 13, 30),
        block=1,
    )


def wait_for(root, run_id):
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        record = get(RunRef(path=str(root), run_id=run_id))
        if record.status not in ("prepared", "running"):
            return record
        time.sleep(0.05)
    pytest.fail("Run worker timed out")


@pytest.mark.parametrize("factory_defaults", [False, True])
def test_real_worker_keeps_snapshots_and_matches_direct_processing(configured, factory_defaults):
    p = options(configured)
    if factory_defaults:
        create_variant(CreateVariant(path=str(configured), name="factory"))
        p.variant = "factory"
    report = check(p)
    assert report.ok, report.findings
    record = start(StartRun(**p.model_dump(), token=report.token))
    result = wait_for(configured, record.id)
    assert result.status == "complete", (
        result.error,
        (folder(configured, record.id) / "worker.log").read_text(),
    )
    assert result.summary["ok"] == 4 and result.summary["errors"] == 0
    assert result.options["workers"] == physical_cores()
    actual = pl.read_parquet(folder(configured, record.id) / "output/fluxes.parquet")
    direct = vortice.run(
        vortice.load(configured / f"processing/{p.variant}.toml"),
        periods=vortice.Periods(p.start, p.end),
        block=1,
        output=configured / "direct-comparison",
    )
    assert direct.output is not None
    assert_frame_equal(actual, pl.read_parquet(direct.output / "fluxes.parquet"), check_exact=True)
    page = table(
        TableRef(path=str(configured), run_id=record.id, columns=["period_start", "h"], limit=2)
    )
    assert page.total == 4 and len(page.rows) == 2
    assert "fluxes" in page.tables and "h" in page.columns
    assert page.units["h"] == "W m-2"
    saved = folder(configured, record.id) / "input/station.toml"
    (configured / "station.toml").write_text(
        (configured / "station.toml").read_text() + "\n# later edit\n"
    )
    assert "later edit" not in saved.read_text()


def test_preflight_token_binds_all_run_options(configured):
    p = options(configured)
    report = check(p)
    p.block = 2
    with pytest.raises(ValueError, match="changed after validation"):
        start(StartRun(**p.model_dump(), token=report.token))


def test_cancelled_worker_resumes_its_original_snapshot(configured):
    p = options(configured)
    record = start(StartRun(**p.model_dump(), token=check(p).token))
    ref = RunRef(path=str(configured), run_id=record.id)
    cancel(ref)
    stopped = wait_for(configured, record.id)
    assert stopped.status == "cancelled", stopped.error
    # Old runs can retain a manually chosen count. Resume must replace it.
    from vortice_ui_engine.configuration import atomic_json

    stopped.options["workers"] = 1
    atomic_json(folder(configured, record.id) / "run.json", stopped.model_dump())
    station = configured / "station.toml"
    station.write_text(station.read_text() + "\n# current station differs from frozen run\n")
    resumed = resume(ref)
    result = wait_for(configured, resumed.id)
    assert result.status == "complete", result.error
    assert result.summary["ok"] == 4
    assert result.options["workers"] == physical_cores()
    assert (
        "current station differs"
        not in (folder(configured, record.id) / "input/station.toml").read_text()
    )


def test_snapshot_changes_refuse_resume(configured):
    p = options(configured)
    record = start(StartRun(**p.model_dump(), token=check(p).token))
    assert wait_for(configured, record.id).status == "complete"
    source = configured / "canopy.csv"
    source.write_text(source.read_text() + "\n")
    with pytest.raises(ValueError, match="Input changed"):
        verify_sources(folder(configured, record.id) / "input")


def test_worker_continues_after_the_starting_process_exits(configured):
    code = """import sys
from datetime import datetime
from vortice_ui_engine.runs import CheckParams, StartRun, check, start
p = CheckParams(path=sys.argv[1], start=datetime(2025,1,15,12),
                end=datetime(2025,1,15,13,30), block=1)
print(start(StartRun(**p.model_dump(), token=check(p).token)).id, flush=True)
"""
    parent = subprocess.run(
        [sys.executable, "-c", code, str(configured)],
        capture_output=True,
        text=True,
        check=True,
        timeout=30,
    )
    record = wait_for(configured, parent.stdout.strip())
    assert record.status == "complete", record.error
    assert record.summary["ok"] == 4


def test_preflight_identity_includes_source_files(configured):
    p = options(configured)
    report = check(p)
    source = configured / "canopy.csv"
    source.write_text(source.read_text() + "\n")
    with pytest.raises(ValueError, match="changed after validation"):
        start(StartRun(**p.model_dump(), token=report.token))


def test_empty_run_window_uses_the_limits_saved_in_the_variant(configured):
    from vortice_ui_engine.configuration import ConfigEdit, save

    doc = load(ConfigRef(path=str(configured), kind="processing"))
    doc.values["periods"] = {"start": "2025-01-15T13:00:00", "end": "2025-01-15T13:30:00"}
    save(
        ConfigEdit(
            path=str(configured),
            kind="processing",
            version=doc.version,
            station_version=doc.station_version,
            values=doc.values,
        )
    )
    p = CheckParams(path=str(configured), block=1)
    record = start(StartRun(**p.model_dump(), token=check(p).token))
    result = wait_for(configured, record.id)
    assert result.status == "complete", result.error
    assert result.summary["ok"] == 2


def test_no_system_and_invalid_period_window_are_reported(configured):
    station = configured / "station.toml"
    doc = load(ConfigRef(path=str(configured), kind="station"))
    doc.values["log"] = []
    from vortice.config.station import Station

    vortice.station.load(station).update(Station.model_validate(doc.values)).write()
    assert not check(options(configured)).ok
    p = options(configured)
    p.end = datetime(2024, 1, 1)
    with pytest.raises(ValueError, match="must not be after"):
        check(p)


def test_biomet_output_units_use_frozen_conversion_and_preserve_unknown_units(
    configured, monkeypatch
):
    from types import SimpleNamespace

    from vortice.data.roles import Role
    from vortice.engine import biomet

    from vortice_ui_engine.runs import _biomet_units

    variables = [
        SimpleNamespace(key="ta", units="degC", role=Role.AIR_TEMPERATURE),
        SimpleNamespace(key="pa", units="kPa", role=Role.AIR_PRESSURE),
        SimpleNamespace(key="rh", units=None, role=Role.RELATIVE_HUMIDITY),
        SimpleNamespace(key="rain", units="mm", role=Role.USER),
        SimpleNamespace(key="unlabelled", units=None, role=Role.USER),
    ]
    monkeypatch.setattr(biomet, "variables", lambda *args: variables)
    assert _biomet_units(configured) == {
        "ta": "K",
        "pa": "Pa",
        "rh": None,
        "rain": "mm",
        "unlabelled": None,
    }
