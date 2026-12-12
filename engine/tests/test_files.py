# SPDX-License-Identifier: AGPL-3.0-or-later
from datetime import datetime
from pathlib import Path

import pytest
import vortice

from vortice_ui_engine import files
from vortice_ui_engine.files import PathParams, SeriesParams, _Frames, inspect, series
from vortice_ui_engine.server import INTERNAL_ERROR, handle

CS120 = (
    Path(__file__).resolve().parents[3] / "vortice/tests/data/ci_cs120/hf/cs120_2025-01-15.parquet"
)


@pytest.fixture
def toa5(tmp_path: Path) -> Path:
    p = tmp_path / "ts_data.dat"
    rows = "".join(
        f'"2024-01-01 10:00:{i // 10:02d}.{i % 10}",{i},{(i % 7) - 3.0},"x{i}"\n'
        for i in range(200)
    )
    p.write_text(
        '"TOA5","CS_120","CR3000","1234","CR3000.Std.32","CPU:ec.CR3","5678","ts_data"\n'
        '"TIMESTAMP","RECORD","Ux","Label"\n"TS","RN","m/s",""\n"","","Smp","Smp"\n' + rows
    )
    return p


def test_inspect_gives_format_span_units_and_facts(toa5: Path):
    info = inspect(PathParams(path=str(toa5)))
    assert (info.format, info.records, info.timestamp) == ("toa5", 200, "TIMESTAMP")
    assert info.first == datetime(2024, 1, 1, 10, 0, 0) and info.step_s == 0.1
    units = {c.name: c.unit for c in info.columns}
    assert units["Ux"] == "m/s"
    assert {f.key: f.value for f in info.facts}["logger.serial"] == "1234"


def test_a_small_window_is_sent_exactly(toa5: Path):
    s = series(SeriesParams(path=str(toa5), columns=["Ux", "Label", "nope"], pixels=200))
    assert s.mode == "exact" and s.records == 200 and len(s.x) == 200
    assert s.traces[0].values[:4] == [-3.0, -2.0, -1.0, 0.0]
    assert s.skipped == {"Label": "not numeric (text)", "nope": "not in the file"}
    assert s.x[1] - s.x[0] == pytest.approx(100.0)  # ms, as recorded


def test_a_large_window_becomes_an_envelope_that_keeps_the_extremes():
    raw = vortice.read_file(CS120, ["w"])["w"].fill_nan(None).drop_nulls()
    s = series(SeriesParams(path=str(CS120), columns=["w"], pixels=100))
    assert s.mode == "envelope" and s.records == 90000
    assert len(s.x) == len(s.traces[0].values) <= 200 and s.x == sorted(s.x)
    kept = [v for v in s.traces[0].values if v is not None]
    assert max(kept) == raw.max() and min(kept) == raw.min()


def test_a_window_selects_records(toa5: Path):
    s = series(
        SeriesParams(
            path=str(toa5),
            columns=["Ux"],
            start=datetime(2024, 1, 1, 10, 0, 1),
            end=datetime(2024, 1, 1, 10, 0, 2),
        )
    )
    assert s.records == 11 and s.traces[0].values[0] == (10 % 7) - 3.0


def test_a_changed_file_is_read_again(toa5: Path):
    series(SeriesParams(path=str(toa5), columns=["Ux"]))
    with toa5.open("a") as f:
        f.write('"2024-01-01 10:00:20.0",200,9.0,"x"\n')
    assert series(SeriesParams(path=str(toa5), columns=["Ux"])).records == 201


def test_frames_keep_the_latest_file_and_older_ones_within_the_budget(toa5: Path):
    frames = _Frames(budget=1)
    frames.get(toa5)
    frames.get(CS120)
    assert list(frames._frames) == [str(CS120)]
    roomy = _Frames()
    roomy.get(toa5)
    roomy.get(CS120)
    assert list(roomy._frames) == [str(toa5), str(CS120)]


def test_a_file_is_read_once_for_its_inspection_and_its_plots(toa5: Path, monkeypatch):
    reads = []
    real = vortice.read_file
    monkeypatch.setattr(
        vortice, "read_file", lambda p, *a, **kw: reads.append(p) or real(p, *a, **kw)
    )
    frames = _Frames()
    monkeypatch.setattr(files, "FRAMES", frames)
    inspect(PathParams(path=str(toa5)))
    series(SeriesParams(path=str(toa5), columns=["Ux"]))
    assert len(reads) == 1


def test_an_unreadable_file_is_an_error_with_the_reason(tmp_path: Path):
    r = handle(
        {
            "jsonrpc": "2.0",
            "id": 9,
            "method": "files.inspect",
            "params": {"path": str(tmp_path / "x")},
        }
    )
    assert r is not None and r["error"]["code"] == INTERNAL_ERROR and "x" in r["error"]["message"]
