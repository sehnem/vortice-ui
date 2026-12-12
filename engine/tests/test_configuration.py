# SPDX-License-Identifier: AGPL-3.0-or-later
"""Station/processing changes are validated, versioned and preserve prior content."""

import shutil
from pathlib import Path

import pytest
import vortice

from vortice_ui_engine.configuration import (
    ConfigEdit,
    ConfigRef,
    CreateVariant,
    create_variant,
    load,
    save,
    validate,
)
from vortice_ui_engine.project import ProjectParams, open_project

SOURCE = Path(__file__).resolve().parents[3] / "vortice/tests/data/ci_cs120"


@pytest.fixture
def configured(tmp_path):
    root = tmp_path / "CS_120"
    shutil.copytree(SOURCE, root)
    (root / "processing").mkdir()
    # The project variant lives a directory below the station.
    (root / "processing/default.toml").write_text(
        (root / "processing.toml")
        .read_text()
        .replace('station = "station.toml"', 'station = "../station.toml"')
    )
    return root


def edit(doc, root):
    return ConfigEdit(
        path=str(root),
        kind=doc.kind,
        variant=doc.variant,
        version=doc.version,
        station_version=doc.station_version,
        values=doc.values,
    )


def test_site_equipment_and_log_save_preserve_data_paths_and_comments(configured):
    station = configured / "station.toml"
    station.write_text(station.read_text() + "\n# installation survey\n")
    doc = load(ConfigRef(path=str(configured), kind="station"))
    request = edit(doc, configured)
    request.values["site"]["notes"] = "Verified against survey"
    request.values["equipment"][0]["serial"] = "instrument register"
    request.values["log"][0]["positions"]["sonic"]["height_m"] = 3.5
    assert validate(request).ok
    assert not list(configured.rglob(".validate-*"))
    saved = save(request)
    assert saved.values["site"]["notes"] == "Verified against survey"
    assert "# installation survey" in station.read_text()
    assert saved.values["streams"] == doc.values["streams"]
    assert len(list((configured / ".vortice-ui/configuration-edits").glob("*.json"))) == 1
    assert open_project(ProjectParams(path=str(configured))).variants == ["default"]


def test_invalid_changes_and_external_edits_cannot_commit(configured):
    doc = load(ConfigRef(path=str(configured), kind="station"))
    request = edit(doc, configured)
    before = (configured / "station.toml").read_bytes()
    request.values["site"]["latitude_deg"] = 100
    result = validate(request)
    assert not result.ok and result.issues[0].path == "site.latitude_deg"
    with pytest.raises(ValueError):
        save(request)
    assert (configured / "station.toml").read_bytes() == before
    (configured / "station.toml").write_text(before.decode() + "\n# external edit\n")
    with pytest.raises(ValueError, match="changed in another editor"):
        save(edit(doc, configured))


def test_variants_preserve_defaults_and_validate_station_references(configured):
    doc = create_variant(CreateVariant(path=str(configured), name="sensitivity", source="default"))
    request = edit(doc, configured)
    request.values["processing"]["rotation"]["method"] = "none"
    saved = save(request)
    assert vortice.load(saved.file).processing.processing.rotation.method == "none"
    assert (
        vortice.load(configured / "processing/default.toml").processing.processing.rotation.method
        != "none"
    )
    request = edit(saved, configured)
    request.values["systems"] = {"not-a-system": {"water": "not-a-variable"}}
    assert not validate(request).ok
    with pytest.raises(ValueError):
        create_variant(CreateVariant(path=str(configured), name="../escape"))


def test_processing_selectors_receive_the_station_references(configured):
    doc = load(ConfigRef(path=str(configured), kind="processing"))
    assert doc.references["gases"] == ["ch4", "co2", "h2o"]
    assert doc.references["water_variables"] == ["h2o"]
    assert doc.references["systems"] == ["ec"]
    assert doc.references["positions"] == ["ch4", "irga", "sonic"]
    assert doc.references["series"] == ["canopy"]
    assert "kPa" in doc.schema_["x-catalogs"]["units"]["pressure"]


def test_crop_registry_roundtrips_without_creating_field_history_or_processing_defaults(configured):
    original = vortice.station.load(configured / "station.toml").station
    processing = (configured / "processing/default.toml").read_bytes()
    doc = load(ConfigRef(path=str(configured), kind="station"))
    doc.values["crops"] = {
        "protocol_crop": {
            "name": "Protocol crop",
            "variety": "Recorded cultivar",
            "source": "Synthetic metadata control, not field observations",
        }
    }
    saved = save(edit(doc, configured))
    station = vortice.station.load(configured / "station.toml").station
    assert station.log == original.log and station.series == original.series
    assert station.crops["protocol_crop"].variety == "Recorded cultivar"
    assert saved.references["crops"] == ["protocol_crop"]
    assert saved.references["crop.label.protocol_crop"] == [
        "Protocol crop · Recorded cultivar · protocol_crop"
    ]
    assert (configured / "processing/default.toml").read_bytes() == processing
    assert [s.digest for s in vortice.station.replay(station).states] == [
        s.digest for s in vortice.station.replay(original).states
    ]


def test_measurement_names_roundtrip_without_editing_bindings_or_deployments(configured):
    original = vortice.station.load(configured / "station.toml").station
    doc = load(ConfigRef(path=str(configured), kind="station"))
    doc.values["variable_names"] = {"co2": "Tower CO₂", "h2o": "Water vapor"}
    saved = save(
        ConfigEdit(
            path=str(configured),
            kind="station",
            variant="default",
            values=doc.values,
            version=doc.version,
            station_version=doc.station_version,
        )
    )
    updated = vortice.station.load(configured / "station.toml").station
    assert updated.variable_names == {"co2": "Tower CO₂", "h2o": "Water vapor"}
    assert updated.log == original.log and updated.streams == original.streams
    assert [s.digest for s in vortice.station.replay(updated).states] == [
        s.digest for s in vortice.station.replay(original).states
    ]
    assert saved.values["variable_names"] == updated.variable_names
    processing = load(ConfigRef(path=str(configured), kind="processing"))
    assert processing.references["variable.name.co2"] == ["Tower CO₂"]


def test_low_frequency_source_choices_follow_the_owner_engine(configured):
    from vortice.config.station import Stream, TimestampSpec, VariableUpdate
    from vortice.engine.biomet import variables
    from vortice.engine.settings import ec_stream

    source = configured / "synthetic-biomet-protocol-control.csv"
    source.write_text("TIMESTAMP,Ta,Rain,Diag\n2025-01-15 12:00:00,290,0.2,0\n")
    editor = vortice.station.load(configured / "station.toml")
    station = editor.station
    slow = Stream(
        id="slow",
        format="csv",
        files=[str(source)],
        sampling="60 s",
        timestamp=TimestampSpec(timezone=station.site.timezone),
    )
    entry = station.log[0].model_copy(
        update={
            "variables": {
                **station.log[0].variables,
                "weather_ta": VariableUpdate(
                    stream="slow", column="Ta", role="air_temperature", units="K"
                ),
                "weather_backup": VariableUpdate(
                    stream="slow", column="Ta", role="air_temperature", units="K"
                ),
                "rain": VariableUpdate(
                    stream="slow", column="Rain", role="precipitation", units="mm", aggregate="sum"
                ),
                "logger_diag": VariableUpdate(stream="slow", column="Diag", role="diagnostic"),
            }
        }
    )
    editor.update(
        station.model_copy(
            update={"streams": [*station.streams, slow], "log": [entry, *station.log[1:]]}
        )
    ).write(configured / "station.toml")
    doc = load(ConfigRef(path=str(configured), kind="processing"))
    assert set(doc.references["biomet.sources.ta"]) == {"weather_ta", "weather_backup"}
    assert doc.references["biomet.role.ta"] == ["air_temperature"]
    assert doc.references["biomet.sources.rain"] == ["rain"]
    assert not any(
        "logger_diag" in choices
        for key, choices in doc.references.items()
        if key.startswith("biomet.sources.")
    )
    config = vortice.load(configured / "processing/default.toml")
    for variable in variables(config, vortice.station.replay(config.station), ec_stream(config).id):
        assert variable.id == doc.references[f"biomet.sources.{variable.key}"][0]


def test_date_hints_use_indexed_recorded_bounds_and_keep_each_clock(configured):
    from test_imports import run

    from vortice_ui_engine.project import scan

    assert run(lambda: scan(ProjectParams(path=str(configured))))[1]["ok"]
    doc = load(ConfigRef(path=str(configured), kind="station"))
    station = vortice.station.load(configured / "station.toml").station
    assert doc.timezone == station.site.timezone
    data = [h for h in doc.date_hints if h.kind.startswith("data_")]
    assert len(data) == 2
    import polars as pl

    observed = pl.read_parquet(SOURCE / "hf/cs120_2025-01-15.parquet")["TIMESTAMP"]
    assert data[0].value == observed.min().isoformat()
    assert data[1].value == observed.max().isoformat()
    assert data[0].timezone == station.streams[0].timestamp.timezone
    assert any(h.kind == "event" for h in doc.date_hints)


def test_custom_closed_path_model_and_tube_are_saved_without_changing_inputs(configured):
    doc = load(ConfigRef(path=str(configured), kind="station"))
    request = edit(doc, configured)
    request.values["instrument_models"] = [{"id": "qa_li7200_variant", "base": "li7200"}]
    request.values["equipment"].append(
        {"id": "qa_closed_analyzer", "kind": "gas_analyzer", "model": "qa_li7200_variant"}
    )
    # Geometry from Vortice's documented Massman test case, not a measured site claim.
    request.values["log"].append(
        {
            "at": "2025-01-15T12:00:00",
            "event": "installation",
            "positions": {
                "qa_closed": {
                    "unit": "qa_closed_analyzer",
                    "system": "qa",
                    "tube": {"length_m": 0.71, "diameter_m": 0.0053, "flow_rate_lpm": 15},
                }
            },
        }
    )
    assert validate(request).ok
    saved = save(request)
    tube = saved.values["log"][-1]["positions"]["qa_closed"]["tube"]
    assert tube == {"length_m": 0.71, "diameter_m": 0.0053, "flow_rate_lpm": 15}
    assert saved.values["streams"] == doc.values["streams"]
    assert vortice.instruments.model_info("qa_li7200_variant").path_type == "closed"


def test_a_processing_change_the_run_would_reject_cannot_be_saved(configured):
    """The form may not write a setting that makes every period fail: the run's own
    plan decides, so the editor and the run can never disagree."""
    doc = load(ConfigRef(path=str(configured), kind="processing"))
    before = (configured / "processing/default.toml").read_bytes()
    request = edit(doc, configured)
    request.values["processing"]["sonic"]["angle_of_attack"] = "nakai_06"  # not a CSAT3 correction
    result = validate(request)
    assert not result.ok
    assert "does not apply to a csat3 sonic" in result.issues[0].message
    with pytest.raises(ValueError, match="Processing would fail"):
        save(request)
    assert (configured / "processing/default.toml").read_bytes() == before
    request.values["processing"]["sonic"]["angle_of_attack"] = "auto"
    assert validate(request).ok


def test_an_integrated_sonic_needs_its_analyzer_optics_before_it_can_be_saved(configured):
    doc = load(ConfigRef(path=str(configured), kind="station"))
    before = (configured / "station.toml").read_bytes()
    request = edit(doc, configured)
    request.values["equipment"].append({"id": "ec", "kind": "sonic", "model": "irgason"})
    result = validate(request)
    assert not result.ok
    assert "gas analyzer head 'irgason_ga'" in result.issues[0].message
    with pytest.raises(ValueError, match="gas analyzer head"):
        save(request)
    assert (configured / "station.toml").read_bytes() == before
    request.values["instrument_models"] = [
        {
            "id": "qa_irgason_head",
            "base": "irgason_ga",
            "path_length_vertical_m": 0.1537,
            "path_length_horizontal_m": 0.0095,
            "time_constant_s": 0.1,
        },
        {"id": "qa_irgason", "base": "irgason", "gas_head": "qa_irgason_head"},
    ]
    request.values["equipment"][-1]["model"] = "qa_irgason"
    assert validate(request).ok


def test_a_new_system_still_to_be_mapped_is_saved_but_cannot_be_run(configured):
    """A sensor added to a new system is mapped next, from a draft that needs it saved:
    the save accepts it, and the run's own check refuses until its columns are mapped."""
    from vortice_ui_engine.runs import CheckParams, check

    doc = load(ConfigRef(path=str(configured), kind="station"))
    request = edit(doc, configured)
    request.values["equipment"].append({"id": "qa_sonic", "kind": "sonic", "model": "csat3"})
    request.values["log"].append(
        {
            "at": "2025-01-15T12:00:00",
            "event": "installation",
            "positions": {"qa2": {"unit": "qa_sonic", "system": "qa2", "height_m": 5}},
        }
    )
    assert validate(request).ok
    save(request)
    result = check(CheckParams(path=str(configured)))
    assert not result.ok
    assert any("qa2" in f.message and f.severity == "error" for f in result.findings)
