# SPDX-License-Identifier: AGPL-3.0-or-later
"""Import acceptance: recorded values, review, interrupted work and repeat inputs."""

import shutil
import threading
from datetime import datetime, timedelta
from pathlib import Path

import polars as pl
import pytest
import vortice
from polars.testing import assert_frame_equal
from test_project import T0, toa5

from vortice_ui_engine import jobs, methods
from vortice_ui_engine.imports import (
    ApplyParams,
    ImportRef,
    PrepareParams,
    Selection,
    apply,
    import_plan,
    pending,
    prepare,
)
from vortice_ui_engine.project import CreateParams, ProjectParams, create, open_project


@pytest.fixture
def project(tmp_path):
    root = tmp_path / "station"
    create(CreateParams(path=str(root), name="Import test"))
    return root


def run(start):
    finished = threading.Event()
    notes = []

    def send(msg):
        notes.append(msg)
        if msg["method"] == "job.done":
            finished.set()

    methods.set_sender(send)
    try:
        result = start()
        assert finished.wait(30), "import did not finish"
        done = notes[-1]["params"]
        assert done["job"] == result.job
        return result, done
    finally:
        methods.set_sender(None)


def review(root, sources):
    result, done = run(
        lambda: prepare(PrepareParams(path=str(root), sources=list(map(str, sources))))
    )
    assert done["ok"], done
    return import_plan(ImportRef(path=str(root), import_id=result.import_id))


def params(root, plan, mode="managed"):
    return ApplyParams(
        path=str(root),
        import_id=plan.id,
        mode=mode,
        confirmed=True,
        selections=[
            Selection(id=g.id, sampling=g.sampling, timezone="America/Sao_Paulo")
            for g in plan.groups
        ],
    )


@pytest.mark.parametrize("mode", ["managed", "direct"])
def test_low_frequency_intervals_keep_recorded_timestamps_and_support_later_batches(
    project, tmp_path, mode
):
    from vortice.data.roles import Role
    from vortice.engine.biomet import BiometVariable, period, series_of
    from vortice.io.readers import reader_for

    # Explicit protocol control, not field observations. Start-stamped totals
    # distinguish interval interpretation from rewriting the recorded timestamp.
    source = tmp_path / "synthetic-biomet-control.csv"
    source.write_text(
        "TIMESTAMP,Ta,Rain\n"
        "2025-01-01 00:00:00,290,0.2\n"
        "2025-01-01 00:10:00,292,0\n"
        "2025-01-01 00:20:00,294,0.4\n"
    )
    original = source.read_bytes()
    plan = review(project, [source])
    request = params(project, plan, mode)
    request.selections[0].reference = "start"
    _, done = run(lambda: apply(request))
    assert done["ok"], done
    stream = vortice.station.load(project / "station.toml").station.streams[0]
    assert stream.timestamp.reference == "start"
    assert stream.sampling == "600 s"
    file = project / stream.files[0]
    frame = reader_for(stream).read(file, ["Ta", "Rain"])
    assert frame["TIMESTAMP"].to_list() == [datetime(2025, 1, 1, 0, n) for n in (0, 10, 20)]
    variables = [
        BiometVariable(
            "ta", "ta", stream.id, "Ta", "K", None, Role.AIR_TEMPERATURE, "mean", 20, True
        ),
        BiometVariable(
            "p", "p", stream.id, "Rain", "mm", None, Role.PRECIPITATION, "sum", 100, False
        ),
    ]
    series = series_of(frame, "TIMESTAMP", 600, stream.timestamp.reference, variables, stream.id)
    result = period(
        {stream.id: series}, variables, datetime(2025, 1, 1), datetime(2025, 1, 1, 0, 30)
    )
    assert result.get("ta") == 292
    assert result.get("p") == pytest.approx(0.6)
    assert result.coverage == {"ta": 100, "p": 100}
    later = tmp_path / "synthetic-biomet-later.csv"
    later.write_text(
        source.read_text()
        .replace("00:00", "00:30", 1)
        .replace("00:10", "00:40")
        .replace("00:20", "00:50")
    )
    next_plan = review(project, [later])
    next_request = params(project, next_plan, mode)
    next_request.selections[0].target = stream.id
    with pytest.raises(ValueError, match="clock differs"):
        apply(next_request)  # end-stamped cannot silently extend start-stamped
    next_request.selections[0].reference = "start"
    _, done = run(lambda: apply(next_request))
    assert done["ok"], done
    updated = vortice.station.load(project / "station.toml").station.streams[0]
    assert len(updated.files) == 2 and updated.timestamp.reference == "start"
    assert source.read_bytes() == original


def test_review_separates_schema_program_and_sampling_and_quarantines_broken_files(
    project, tmp_path
):
    data = tmp_path / "raw"
    a = toa5(data / "a.dat", T0, 10)
    toa5(data / "b.dat", T0 + timedelta(seconds=1), 10)
    toa5(data / "extra.dat", T0, 10, columns=("Ux", "Uz", "Ts"))
    slow = toa5(data / "slow.dat", T0, 10)
    slow.write_text(slow.read_text().replace("00.100", "01.000").replace("00.200", "02.000"))
    changed = toa5(data / "program.dat", T0, 10)
    changed.write_text(changed.read_text().replace("CPU:ec.CR3", "CPU:other.CR3"))
    (data / "notes.txt").write_text("maintenance notes\nno data here\n")
    damaged = data / "damaged.dat"
    damaged.write_text(a.read_text() + '"2025-01-15 10:00:01.000",broken\n')
    (data / ".DS_Store").write_bytes(b"metadata")
    plan = review(project, [data, a])
    assert sorted(len(g.files) for g in plan.groups) == [1, 1, 3]
    assert len(plan.excluded) == 2
    assert any("malformed" in e.reason for e in plan.excluded)
    assert any(Path(e.path).name == "notes.txt" for e in plan.excluded)
    assert open_project(ProjectParams(path=str(project))).streams == []


@pytest.mark.parametrize("mode", ["managed", "direct"])
def test_import_attaches_verified_data_and_is_idempotent(project, tmp_path, mode):
    source = toa5(tmp_path / "a.dat", T0, 25)
    original = source.read_bytes()
    plan = review(project, [source])
    request = params(project, plan, mode)
    _, done = run(lambda: apply(request))
    assert done["ok"], done
    station = vortice.station.load(project / "station.toml").station
    assert len(station.streams) == 1
    stream = station.streams[0]
    assert stream.timestamp.timezone == "America/Sao_Paulo"
    assert stream.format == ("parquet" if mode == "managed" else "toa5")
    assert source.read_bytes() == original
    assert open_project(ProjectParams(path=str(project))).streams[0].records == 25
    if mode == "managed":
        output = project / stream.files[0]
        assert_frame_equal(vortice.read_file(source), vortice.read_file(output), check_exact=True)
        metadata = pl.read_parquet_metadata(output)
        assert metadata["vortice.timestamp.policy"] == "as_recorded"
        assert "column.Ux.unit_in" in metadata["vortice.source.facts"]
    _, done = run(lambda: apply(request))
    assert done["ok"] and len(vortice.station.load(project / "station.toml").station.streams) == 1
    again = review(project, [source])
    assert not again.groups and "Already attached" in again.excluded[0].reason


def test_direct_import_reuses_exact_review_with_selected_clock_and_interval(
    project, tmp_path, monkeypatch
):
    source = toa5(tmp_path / "a.dat", T0, 12)
    original = source.read_bytes()
    plan = review(project, [source])

    def forbidden(*args, **kwargs):
        raise AssertionError("Direct attachment must not decode an unchanged reviewed file again")

    monkeypatch.setattr(vortice, "inspect", forbidden)
    request = params(project, plan, "direct")
    request.selections[0].reference = "start"
    _, done = run(lambda: apply(request))
    assert done["ok"], done
    info = open_project(ProjectParams(path=str(project))).streams[0]
    assert info.records == 12 and info.scanned == 1 and info.unreadable == 0
    assert info.first == T0
    assert source.read_bytes() == original


def test_identical_content_at_another_path_is_not_imported_twice(project, tmp_path):
    source = toa5(tmp_path / "a.dat", T0, 12)
    plan = review(project, [source])
    assert run(lambda: apply(params(project, plan)))[1]["ok"]
    copy = tmp_path / "copy.dat"
    shutil.copyfile(source, copy)
    plan = review(project, [copy])
    assert run(lambda: apply(params(project, plan)))[1]["ok"]
    assert len(open_project(ProjectParams(path=str(project))).streams) == 1
    plan = import_plan(ImportRef(path=str(project), import_id=plan.id))
    assert "Identical source" in plan.excluded[0].reason


def test_source_changes_and_station_edits_are_refused(project, tmp_path):
    source = toa5(tmp_path / "a.dat", T0, 12)
    plan = review(project, [source])
    toa5(source, T0, 13)
    _, done = run(lambda: apply(params(project, plan)))
    assert not done["ok"] and "Source changed" in done["error"]
    assert not open_project(ProjectParams(path=str(project))).streams
    plan = review(project, [source])
    station = project / "station.toml"
    station.write_text(station.read_text() + "\n# external editor\n")
    _, done = run(lambda: apply(params(project, plan)))
    assert not done["ok"] and "Station changed" in done["error"]
    assert "external editor" in station.read_text()


def test_cancel_between_files_leaves_no_partial_station_and_can_resume(
    project, tmp_path, monkeypatch
):
    files = [toa5(tmp_path / f"{i}.dat", T0 + timedelta(seconds=i), 10) for i in range(3)]
    plan = review(project, files)
    real = vortice.convert_file
    calls = []

    def convert(*args, **kwargs):
        result = real(*args, **kwargs)
        calls.append(result)
        with jobs._lock:
            for _, (_, ctx) in jobs._running.items():
                ctx.cancel.cancel()
        return result

    monkeypatch.setattr(vortice, "convert_file", convert)
    _, done = run(lambda: apply(params(project, plan)))
    assert done["cancelled"] and len(calls) == 1
    assert not open_project(ProjectParams(path=str(project))).streams
    assert pending(ProjectParams(path=str(project))).plan.status == "cancelled"
    resumed = []

    def resumed_convert(*args, **kwargs):
        resumed.append(args[0])
        return real(*args, **kwargs)

    monkeypatch.setattr(vortice, "convert_file", resumed_convert)
    _, done = run(lambda: apply(params(project, plan)))
    assert done["ok"], done
    assert open_project(ProjectParams(path=str(project))).streams[0].records == 30
    assert len(resumed) == 2  # the first verified source is reused without decoding


def test_clock_confirmation_is_required_and_sampling_is_validated(project, tmp_path):
    plan = review(project, [toa5(tmp_path / "a.dat", T0, 5)])
    request = params(project, plan)
    with pytest.raises(ValueError, match="Confirm sampling"):
        apply(request.model_copy(update={"confirmed": False}))
    request.selections[0].sampling = "0 s"
    with pytest.raises(ValueError, match="positive"):
        apply(request)


def test_reviewing_cancelled_sources_with_another_clock_uses_a_fresh_destination(
    project, tmp_path, monkeypatch
):
    files = [toa5(tmp_path / f"{i}.dat", T0 + timedelta(seconds=i), 10) for i in range(2)]
    original = review(project, files)
    real = vortice.convert_file

    def stop(*args, **kwargs):
        result = real(*args, **kwargs)
        with jobs._lock:
            for _, (_, ctx) in jobs._running.items():
                ctx.cancel.cancel()
        return result

    monkeypatch.setattr(vortice, "convert_file", stop)
    assert run(lambda: apply(params(project, original)))[1]["cancelled"]
    old = import_plan(ImportRef(path=str(project), import_id=original.id))
    old_files = [Path(p) for g in old.groups for s in g.files for p in s.outputs]
    assert old_files
    monkeypatch.setattr(vortice, "convert_file", real)
    revised = review(project, files)
    request = params(project, revised)
    for selection in request.selections:
        selection.timezone = "UTC"
    assert run(lambda: apply(request))[1]["ok"]
    new = import_plan(ImportRef(path=str(project), import_id=revised.id))
    new_files = [Path(p) for g in new.groups for s in g.files for p in s.outputs]
    assert set(old_files).isdisjoint(new_files)
    assert all(p.is_file() for p in old_files)
    assert all(
        pl.read_parquet_metadata(p)["vortice.timestamp.timezone"] == "UTC" for p in new_files
    )
    assert pending(ProjectParams(path=str(project))).plan is None


@pytest.mark.parametrize("mode", ["direct", "managed"])
def test_real_ghg_keeps_high_frequency_and_biomet_tables_separate(project, mode):
    source = (
        Path(__file__).resolve().parents[4]
        / "warehouse/raw_cache/vortice_fixtures/ghg_sites/2026-08-21T163000_smart3-01345.ghg"
    )
    if not source.exists():
        pytest.skip("real GHG fixture is not installed")
    plan = review(project, [source])
    assert [(g.format, sum(f.records for f in g.files)) for g in plan.groups] == [
        ("ghg", 3151),
        ("ghg_biomet", 6),
    ]
    _, done = run(lambda: apply(params(project, plan, mode)))
    assert done["ok"], done
    streams = open_project(ProjectParams(path=str(project))).streams
    assert [s.records for s in streams] == [3151, 6]
    assert streams[1].layouts[0].columns[0] == "ALB_1_1_1"
    from vortice_ui_engine.files import PathParams, inspect

    station = vortice.station.load(project / "station.toml").station
    biomet = station.streams[1]
    target = Path(biomet.files[0])
    target = target if target.is_absolute() else project / target
    info = inspect(PathParams(path=str(target), table="biomet" if mode == "direct" else "data"))
    assert info.records == 6
    assert any(c.name == "TA_1_1_1" and c.unit == "C" for c in info.columns)


REFERENCE = Path(__file__).resolve().parents[3] / "vortice/tests/data/ci_cs120"


@pytest.mark.parametrize("mode", ["managed", "direct"])
@pytest.mark.parametrize("first_format", ["ghg", "ghg_biomet"])
def test_an_existing_ghg_table_does_not_hide_the_other_table(project, mode, first_format):
    source = (
        Path(__file__).resolve().parents[4]
        / "warehouse/raw_cache/vortice_fixtures/ghg_sites/2026-08-21T163000_smart3-01345.ghg"
    )
    if not source.exists():
        pytest.skip("real GHG fixture is not installed")
    original = source.read_bytes()
    plan = review(project, [source])
    first = params(project, plan, mode)
    first.selections = [
        s
        for s in first.selections
        if next(g for g in plan.groups if g.id == s.id).format == first_format
    ]
    _, done = run(lambda: apply(first))
    assert done["ok"], done
    remaining = review(project, [source])
    assert len(remaining.groups) == 1
    assert remaining.groups[0].format != first_format
    _, done = run(lambda: apply(params(project, remaining, mode)))
    assert done["ok"], done
    streams = open_project(ProjectParams(path=str(project))).streams
    assert sorted(s.records for s in streams) == [6, 3151]
    repeated = review(project, [source])
    assert repeated.groups == [] and repeated.excluded[0].status == "already_attached"
    assert source.read_bytes() == original


@pytest.mark.parametrize("mode", ["managed", "direct"])
def test_later_recorded_batch_extends_stream_and_keeps_sensor_mappings(project, tmp_path, mode):
    original = pl.read_parquet(REFERENCE / "hf/cs120_2025-01-15.parquet")
    first, later = tmp_path / "first.parquet", tmp_path / "later.parquet"
    original.head(45000).write_parquet(first)
    original.slice(45000).write_parquet(later)
    plan = review(project, [first])
    assert run(lambda: apply(params(project, plan, mode)))[1]["ok"]
    current = vortice.station.load(project / "station.toml")
    target = current.station.streams[0].id
    recorded = vortice.station.load(REFERENCE / "station.toml").station
    configured = recorded.model_copy(
        update={
            "streams": current.station.streams,
            "series": [
                s.model_copy(update={"file": str(REFERENCE / "canopy.csv")})
                for s in recorded.series
            ],
            "log": [
                e.model_copy(
                    update={
                        "variables": {
                            key: value.model_copy(update={"stream": target})
                            for key, value in e.variables.items()
                        }
                    }
                )
                for e in recorded.log
            ],
        }
    )
    current.update(configured).write()
    before = vortice.station.load(project / "station.toml").station
    plan = review(project, [later])
    request = params(project, plan, mode)
    request.selections[0].target = target
    assert run(lambda: apply(request))[1]["ok"]
    after = vortice.station.load(project / "station.toml").station
    assert len(after.streams) == 1
    assert after.equipment == before.equipment and after.log == before.log
    assert after.series == before.series and after.site == before.site
    info = open_project(ProjectParams(path=str(project)))
    assert info.streams[0].records == original.height
    assert info.streams[0].files == 2
    actual = pl.concat([vortice.read_file(project / f) for f in after.streams[0].files])
    assert_frame_equal(actual, original, check_exact=True)
    assert not review(project, [later]).groups


@pytest.mark.parametrize("change", ["columns", "sampling", "timezone", "target"])
def test_extend_rejects_changed_layout_clock_sampling_and_unknown_target(project, tmp_path, change):
    first = toa5(tmp_path / "first.dat", T0, 10)
    initial = review(project, [first])
    assert run(lambda: apply(params(project, initial, "direct")))[1]["ok"]
    target = vortice.station.load(project / "station.toml").station.streams[0].id
    later = toa5(
        tmp_path / "later.dat",
        T0 + timedelta(seconds=1),
        10,
        columns=("Ux", "Uz", "Ts") if change == "columns" else ("Ux", "Uz"),
    )
    plan = review(project, [later])
    request = params(project, plan, "direct")
    selection = request.selections[0]
    selection.target = "unknown" if change == "target" else target
    if change == "sampling":
        selection.sampling = "20 Hz"
    if change == "timezone":
        selection.timezone = "UTC"
    before = (project / "station.toml").read_bytes()
    with pytest.raises(ValueError, match=r"differ|Unknown target"):
        apply(request)
    assert (project / "station.toml").read_bytes() == before


def test_extend_refuses_measured_sampling_change_even_when_old_setting_was_selected(
    project, tmp_path
):
    recorded = pl.read_parquet(REFERENCE / "hf/cs120_2025-01-15.parquet")
    first, later = tmp_path / "first.parquet", tmp_path / "slower.parquet"
    recorded.head(20).write_parquet(first)
    recorded.slice(20, 40).gather_every(2).write_parquet(later)
    initial = review(project, [first])
    assert run(lambda: apply(params(project, initial, "direct")))[1]["ok"]
    target = vortice.station.load(project / "station.toml").station.streams[0].id
    plan = review(project, [later])
    assert plan.groups[0].step_s == 0.2
    request = params(project, plan, "direct")
    request.selections[0].target = target
    request.selections[0].sampling = "10 Hz"
    with pytest.raises(ValueError, match="sampling or recorded clock differs"):
        apply(request)
