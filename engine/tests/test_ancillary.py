# SPDX-License-Identifier: AGPL-3.0-or-later
"""Observed points are immutable; preview and processing use the same series model."""

from pathlib import Path

import pytest
from test_configuration import configured, edit  # noqa: F401

from vortice_ui_engine.ancillary import (
    AncillaryRef,
    InterpolationRef,
    Observation,
    PastePoints,
    PreviewPoints,
    SetInterpolation,
    StagePoints,
    choice,
    parse,
    preview,
    read,
    set_choice,
    stage,
)
from vortice_ui_engine.configuration import ConfigRef, load, save


@pytest.fixture
def reference(configured):  # noqa: F811
    doc = load(ConfigRef(path=str(configured), kind="station"))
    return AncillaryRef(
        path=str(configured), station_version=doc.version, series=doc.values["series"][0]
    )


def test_real_observation_metadata_roundtrips_without_overwriting_source(reference):
    original = read(reference)
    source = Path(original.file)
    before = source.read_bytes()
    points = [
        p.model_copy(update={"value": p.value * 100, "unit": "cm", "source": "field notebook"})
        for p in original.points
    ]
    request = StagePoints(**reference.model_dump(), points=points, source_hash=original.sha256)
    revised = stage(request)
    assert source.read_bytes() == before
    assert revised.file != reference.series.file and revised.points == points
    reread = read(
        reference.model_copy(
            update={"series": reference.series.model_copy(update={"file": revised.file})}
        )
    )
    assert reread.points == points
    assert reread.points[0].canonical() == original.points[0].canonical()
    assert stage(request).sha256 == revised.sha256  # resumable, no extra revision


def test_duplicate_dates_offsets_nonfinite_values_and_wrong_units_are_rejected(reference):
    point = Observation(at="2025-01-01", value=0.3)
    with pytest.raises(ValueError, match="duplicate date"):
        stage(StagePoints(**reference.model_dump(), points=[point, point]))
    with pytest.raises(ValueError, match="no time is shifted"):
        Observation(at="2025-01-01T00:00:00-03:00", value=1)
    with pytest.raises(ValueError):
        Observation(at="2025-01-01", value=float("nan"))
    with pytest.raises(ValueError, match="not a unit"):
        stage(
            StagePoints(**reference.model_dump(), points=[point.model_copy(update={"unit": "1"})])
        )


def test_stale_source_and_station_never_publish_a_revision(reference):
    observed = read(reference)
    source = Path(observed.file)
    source.write_text(source.read_text() + "\n")
    with pytest.raises(ValueError, match="point file changed"):
        stage(
            StagePoints(
                **reference.model_dump(), points=observed.points, source_hash=observed.sha256
            )
        )
    station = Path(reference.path) / "station.toml"
    station.write_text(station.read_text() + "\n# external change\n")
    with pytest.raises(ValueError, match="Station changed"):
        stage(StagePoints(**reference.model_dump(), points=observed.points))


def test_paste_is_strict_and_preserves_notes_sources_and_entered_units():
    points = parse(
        PastePoints(
            text="at\tvalue\tnote\tsource\n2025-01-01\t30\tmeasured\tbook A\n",
            quantity="canopy_height",
            delimiter="\t",
            input_unit="cm",
        )
    ).points
    assert points[0].value == 30 and points[0].canonical() == 0.3
    assert points[0].note == "measured" and points[0].source == "book A"
    with pytest.raises(ValueError, match="wrong number of fields"):
        parse(PastePoints(text="at,value\n2025-01-01,1,broken\n", quantity="canopy_height"))
    with pytest.raises(ValueError, match="Line 2"):
        parse(PastePoints(text="at,value\ninvalid,1\n", quantity="canopy_height"))
    with pytest.raises(ValueError, match="duplicate column"):
        parse(PastePoints(text="at,value,value\n2025-01-01,1,2\n", quantity="canopy_height"))
    annotated = parse(
        PastePoints(
            text="at,value,recorded_value,recorded_unit\n2025-01-01,0.3,30,cm\n",
            quantity="canopy_height",
            input_unit="m",
        )
    )
    assert annotated.points[0].value == 30 and annotated.points[0].unit == "cm"
    assert annotated.points[0].canonical() == 0.3


def test_preview_uses_core_origins_and_never_bridges_a_cut(reference):
    doc = load(ConfigRef(path=reference.path, kind="station"))
    points = [Observation(at="2025-01-01", value=1), Observation(at="2025-01-03", value=3)]
    p = PreviewPoints(
        **reference.model_dump(),
        points=points,
        settings={"method": "linear"},
        station_values=doc.values,
        query="2025-01-02",
    )
    interpolated = preview(p)
    assert interpolated.query.value == 2 and interpolated.query.origin == "interpolated:linear"
    assert any(c.observed == 1 for c in interpolated.curve)
    doc.values["log"].append({"at": "2025-01-02", "event": "cutting"})
    result = preview(p)
    assert result.query.value == 3 and result.query.origin == "extrapolated"
    assert result.boundaries == ["2025-01-02T00:00:00"]
    doc.values["log"].append({"at": "2025-01-04", "event": "cutting"})
    p.query = "2025-01-05"
    assert preview(p).query.value is None and preview(p).query.origin == "missing"


def test_interpolation_is_saved_only_in_the_selected_variant(reference):
    import shutil

    root = Path(reference.path)
    shutil.copy(root / "processing/default.toml", root / "processing/alternate.toml")
    station_before = (root / "station.toml").read_bytes()
    alternate_before = (root / "processing/alternate.toml").read_bytes()
    p = InterpolationRef(**reference.model_dump(), variant="default")
    current = choice(p)
    changed = set_choice(
        SetInterpolation(**p.model_dump(), version=current.version, settings={"method": "pchip"})
    )
    assert changed.settings.method == "pchip"
    assert (root / "station.toml").read_bytes() == station_before
    assert (root / "processing/alternate.toml").read_bytes() == alternate_before
    with pytest.raises(ValueError, match="Processing changed"):
        set_choice(
            SetInterpolation(
                **p.model_dump(), version=current.version, settings={"method": "linear"}
            )
        )


def test_revision_is_used_by_normal_station_and_processing_apis(reference):
    doc = load(ConfigRef(path=reference.path, kind="station"))
    original = read(reference)
    revised = stage(StagePoints(**reference.model_dump(), points=original.points))
    doc.values["series"][0]["file"] = revised.file
    saved = save(edit(doc, reference.path))
    assert saved.values["series"][0]["file"] == revised.file
