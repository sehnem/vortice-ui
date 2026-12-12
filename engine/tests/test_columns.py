# SPDX-License-Identifier: AGPL-3.0-or-later
"""Column review must stay bounded, preserve evidence and reject stale readers."""

from pathlib import Path

import pytest
import vortice
from test_configuration import configured, edit  # noqa: F401
from test_project import T0, toa5

from vortice_ui_engine import columns
from vortice_ui_engine.columns import ColumnReviewParams, review
from vortice_ui_engine.configuration import ConfigRef, load, save
from vortice_ui_engine.project import CreateParams, create
from vortice_ui_engine.streams import DetectParams, version


def request(tmp_path, files):
    root = tmp_path / "project"
    create(CreateParams(path=str(root), name="Header test", sources=[str(f) for f in files]))
    station = root / "station.toml"
    source = vortice.station.load(station)
    source.update_stream(
        source.station.streams[0].model_copy(update={"files": [str(f) for f in files], "paths": []})
    ).write(station)
    return ColumnReviewParams(
        path=str(root),
        stream_id="hf",
        version=version(DetectParams(path=str(root))).station_hash,
        limit=1,
    )


def test_header_review_pages_and_preserves_conflicting_units(tmp_path, monkeypatch):
    a = toa5(tmp_path / "a.dat", T0, 4)
    b = toa5(tmp_path / "b.dat", T0, 4)
    b.write_text(b.read_text().replace('"m/s"', '"cm/s"'))
    p = request(tmp_path, [a, b])
    first = review(p)

    def repeated_discovery(*args):
        raise AssertionError("File inventory must not be listed again for every page")

    monkeypatch.setattr(columns, "_discover", repeated_discovery)
    second = review(
        p.model_copy(update={"offset": first.next_offset, "review_id": first.review_id})
    )
    assert (first.total, first.next_offset, second.next_offset) == (2, 1, 2)
    assert next(c for c in first.headers[0].columns if c.name == "Ux").unit == "m/s"
    unit = next(c for c in second.headers[0].columns if c.name == "Ux")
    assert unit.unit == "cm/s" and "units row" in unit.source
    station = Path(p.path) / "station.toml"
    station.write_text(station.read_text() + "\n# changed during paging\n")
    with pytest.raises(ValueError, match="Station changed"):
        review(p.model_copy(update={"review_id": first.review_id, "offset": 1}))


def test_cache_avoids_decoding_again_but_changed_files_invalidate_it(tmp_path, monkeypatch):
    source = toa5(tmp_path / "a.dat", T0, 4)
    p = request(tmp_path, [source])
    original = source.read_bytes()
    result = review(p)
    assert result.headers[0].error is None

    def blocked(*args, **kwargs):
        raise AssertionError("Decoded instead of using the header cache")

    monkeypatch.setattr(columns.vortice, "preview_stream", blocked)
    assert review(p).headers == result.headers
    assert source.read_bytes() == original
    source.write_bytes(original + b"\n")
    assert "Decoded instead" in review(p).headers[0].error


def test_missing_broken_and_changed_station_are_explicit(tmp_path):
    source = toa5(tmp_path / "a.dat", T0, 4)
    p = request(tmp_path, [source])
    source.write_text('"TOA5","broken"\n')
    assert review(p).headers[0].error
    source.rename(tmp_path / "moved.dat")
    assert review(p).missing == [str(source)]
    station = Path(p.path) / "station.toml"
    station.write_text(station.read_text() + "\n# concurrent edit\n")
    with pytest.raises(ValueError, match="Station changed"):
        review(p)


def test_column_first_mapping_can_be_saved_before_equipment_linking(configured):  # noqa: F811
    doc = load(ConfigRef(path=str(configured), kind="station"))
    original = doc.values["log"][0]["variables"]["u"]
    doc.values["log"] = [
        {
            "at": doc.values["log"][0]["at"],
            "variables": {"u": {**original, "position": None}},
        }
    ]
    doc.values["equipment"] = []
    saved = save(edit(doc, configured))
    assert saved.values["log"][0]["variables"]["u"]["position"] is None
