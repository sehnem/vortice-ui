# SPDX-License-Identifier: AGPL-3.0-or-later
"""Stream editor acceptance: strict samples, stale saves and shared reader settings."""

from pathlib import Path

import polars as pl
import pytest
from test_imports import run
from vortice.config.station import Stream, TimestampSpec

from vortice_ui_engine.clock import validate_zone
from vortice_ui_engine.files import PathParams, SeriesParams, inspect, series
from vortice_ui_engine.project import CreateParams, ProjectParams, create, open_project
from vortice_ui_engine.streams import (
    DetectParams,
    SampleParams,
    SaveParams,
    StreamRef,
    get,
    preview,
    save,
    version,
)

REFERENCE = (
    Path(__file__).resolve().parents[3] / "vortice/tests/data/ci_cs120/hf/cs120_2025-01-15.parquet"
)


@pytest.fixture
def draft(tmp_path):
    root = tmp_path / "project"
    create(CreateParams(path=str(root), name="Station"))
    source = tmp_path / "semicolon.csv"
    with source.open("w") as f:
        f.write("# Exported recorded reference values\n")
        pl.read_parquet(REFERENCE).head(30).write_csv(f, separator=";")
    stream = Stream(
        id="hf",
        format="csv",
        files=[str(source)],
        sampling="10 Hz",
        delimiter=";",
        header_rows=1,
        timestamp=TimestampSpec(timezone="UTC-03:00"),
    )
    return SampleParams(
        path=str(root),
        station_hash=version(DetectParams(path=str(root))).station_hash,
        stream=stream,
    )


def request(p, result, create=True):
    return SaveParams(**p.model_dump(), token=result.token or "", confirmed=True, create=create)


def test_saved_reader_is_used_by_the_index_inspector_and_plots(draft):
    result = preview(draft)
    assert not result.issues and len(result.records) == 20
    _, done = run(lambda: save(request(draft, result)))
    assert done["ok"], done
    info = open_project(ProjectParams(path=draft.path))
    assert info.streams[0].records == 30 and info.streams[0].scanned == 1
    config = get(StreamRef(path=draft.path, stream_id="hf"))
    assert config.stream.delimiter == ";" and config.stream.header_rows == 1
    inspected = inspect(PathParams(path=draft.stream.files[0], project=draft.path, stream_id="hf"))
    assert inspected.records == 30
    plotted = series(
        SeriesParams(path=draft.stream.files[0], project=draft.path, stream_id="hf", columns=["u"])
    )
    assert plotted.records == 30 and plotted.traces[0].name == "u"


def test_a_changed_setting_invalidates_the_preview_and_cannot_write(draft):
    result = preview(draft)
    station = Path(draft.path) / "station.toml"
    before = station.read_bytes()
    broken = draft.model_copy(update={"stream": draft.stream.model_copy(update={"delimiter": ","})})
    sampled = preview(broken)
    assert sampled.issues and sampled.token is None
    with pytest.raises(ValueError, match="stale or has parse errors"):
        save(request(broken, result))
    assert station.read_bytes() == before


def test_station_and_source_edits_refuse_stale_saves(draft):
    result = preview(draft)
    source = Path(draft.stream.files[0])
    source.write_text(source.read_text() + "\n")
    with pytest.raises(ValueError, match="stale or has parse errors"):
        save(request(draft, result))
    result = preview(draft)
    station = Path(draft.path) / "station.toml"
    station.write_text(station.read_text() + "\n# external change\n")
    with pytest.raises(ValueError, match="Station changed"):
        save(request(draft, result))
    assert "external change" in station.read_text()


def test_bad_records_after_the_sample_are_reported_by_the_full_scan(draft):
    source = Path(draft.stream.files[0])
    source.write_text(source.read_text() + '"2025-01-15 13:00:00";truncated\n')
    result = preview(draft)
    assert result.token and not result.issues
    _, done = run(lambda: save(request(draft, result)))
    assert done["ok"], done
    stream = open_project(ProjectParams(path=draft.path)).streams[0]
    assert stream.unreadable == 1 and stream.records == 0
    assert "malformed" in stream.issues[0]


def test_a_sample_must_belong_to_the_declared_sources(draft, tmp_path):
    other = tmp_path / "other.csv"
    other.write_bytes(Path(draft.stream.files[0]).read_bytes())
    with pytest.raises(ValueError, match="must belong"):
        preview(draft.model_copy(update={"sample": str(other)}))


def test_editing_invalidates_only_that_readers_index(draft):
    result = preview(draft)
    assert run(lambda: save(request(draft, result)))[1]["ok"]
    config = get(StreamRef(path=draft.path, stream_id="hf"))
    changed = config.stream.model_copy(update={"missing": ["MISSING"]})
    p = SampleParams(path=draft.path, station_hash=config.station_hash, stream=changed)
    assert run(lambda: save(request(p, preview(p), create=False)))[1]["ok"]
    assert open_project(ProjectParams(path=draft.path)).streams[0].records == 30


@pytest.mark.parametrize("zone", ["UTC", "America/Sao_Paulo", "UTC-03:00", "UTC+05:45"])
def test_region_and_fixed_clock_beliefs_are_accepted(zone):
    validate_zone(zone)


@pytest.mark.parametrize("zone", ["UTC-24:00", "UTC+03:60", "Not/AZone"])
def test_invalid_clock_beliefs_are_rejected(zone):
    with pytest.raises((ValueError, KeyError)):
        validate_zone(zone)
