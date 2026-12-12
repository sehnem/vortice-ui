# SPDX-License-Identifier: AGPL-3.0-or-later
"""Setup checkpoints survive restarts without mutating recorded station/data."""

import shutil
from pathlib import Path

import pytest
from vortice.config.station import Station

from vortice_ui_engine.configuration import clear_draft_marks, has_draft_marks
from vortice_ui_engine.project import CreateParams, ProjectParams, create
from vortice_ui_engine.setup import (
    SetupCheckpoint,
    SetupDiscard,
    SetupFinish,
    checkpoint,
    discard,
    finish,
    load_setup,
    setup_issues,
    tube_issues,
)

SOURCE = Path(__file__).resolve().parents[3] / "vortice/tests/data/ci_cs120"


def test_empty_project_requires_sensors_and_resumes_checkpoint(tmp_path):
    create(CreateParams(path=str(tmp_path), name="Protocol control", sources=[]))
    before = (tmp_path / "station.toml").read_bytes()
    initial = load_setup(ProjectParams(path=str(tmp_path)))
    assert initial.required and initial.issues[0].path == "equipment"
    saved = checkpoint(
        SetupCheckpoint(
            path=str(tmp_path),
            revision=0,
            station_version=initial.configuration.version,
            draft={"version": 1, "step": 0, "values": initial.configuration.values},
        )
    )
    restored = load_setup(ProjectParams(path=str(tmp_path)))
    assert saved.revision == restored.revision == 1
    assert restored.draft["step"] == 0 and not restored.stale
    assert (tmp_path / "station.toml").read_bytes() == before
    with pytest.raises(ValueError, match="another window"):
        checkpoint(
            SetupCheckpoint(
                path=str(tmp_path),
                revision=0,
                station_version=initial.configuration.version,
                draft={},
            )
        )
    with pytest.raises(ValueError, match="sensors first"):
        finish(
            SetupFinish(
                path=str(tmp_path),
                kind="station",
                revision=1,
                version=initial.configuration.version,
                station_version=initial.configuration.version,
                values=initial.configuration.values,
            )
        )


def test_complete_reference_opens_directly_and_orphan_bindings_need_repair(tmp_path):
    shutil.copytree(SOURCE, tmp_path, dirs_exist_ok=True)
    status = load_setup(ProjectParams(path=str(tmp_path)))
    assert not status.required
    values = status.configuration.values
    key = next(iter(values["log"][0]["variables"]))
    values["log"][0]["variables"][key]["position"] = None
    assert any(i.path == f"variables.{key}.position" for i in setup_issues(values))


def test_external_edits_invalidate_draft_and_rebase_retains_it(tmp_path):
    create(CreateParams(path=str(tmp_path), name="Protocol control", sources=[]))
    initial = load_setup(ProjectParams(path=str(tmp_path)))
    checkpoint(
        SetupCheckpoint(
            path=str(tmp_path),
            revision=0,
            station_version=initial.configuration.version,
            draft={"version": 1, "step": 0},
        )
    )
    station = tmp_path / "station.toml"
    station.write_text(station.read_text() + "\n# external survey note\n")
    current = load_setup(ProjectParams(path=str(tmp_path)))
    assert current.stale and current.draft["step"] == 0
    with pytest.raises(ValueError, match="outside setup"):
        checkpoint(
            SetupCheckpoint(
                path=str(tmp_path),
                revision=1,
                station_version=initial.configuration.version,
                draft={},
            )
        )
    checkpoint(
        SetupCheckpoint(
            path=str(tmp_path),
            revision=1,
            station_version=current.configuration.version,
            draft={"version": 1, "step": 1},
        )
    )
    assert (tmp_path / ".vortice-ui/setup-history/1.json").exists()
    assert not load_setup(ProjectParams(path=str(tmp_path))).stale


def test_finish_uses_versioned_station_save_and_keeps_history(tmp_path):
    shutil.copytree(SOURCE, tmp_path, dirs_exist_ok=True)
    initial = load_setup(ProjectParams(path=str(tmp_path)))
    checkpoint(
        SetupCheckpoint(
            path=str(tmp_path),
            revision=0,
            station_version=initial.configuration.version,
            draft={"version": 1, "step": 3},
        )
    )
    saved = finish(
        SetupFinish(
            path=str(tmp_path),
            kind="station",
            revision=1,
            version=initial.configuration.version,
            station_version=initial.configuration.version,
            values=initial.configuration.values,
        )
    )
    assert saved.values == initial.configuration.values
    assert not load_setup(ProjectParams(path=str(tmp_path))).required
    assert (tmp_path / ".vortice-ui/setup-history/1.json").exists()


def test_discarding_unfinished_changes_keeps_the_saved_station(tmp_path):
    shutil.copytree(SOURCE, tmp_path, dirs_exist_ok=True)
    initial = load_setup(ProjectParams(path=str(tmp_path)))
    checkpoint(
        SetupCheckpoint(
            path=str(tmp_path),
            revision=0,
            station_version=initial.configuration.version,
            draft={"version": 1, "step": 2},
        )
    )
    assert load_setup(ProjectParams(path=str(tmp_path))).required
    station = (tmp_path / "station.toml").read_bytes()
    with pytest.raises(ValueError, match="another window"):
        discard(SetupDiscard(path=str(tmp_path), revision=0))
    discard(SetupDiscard(path=str(tmp_path), revision=1))
    after = load_setup(ProjectParams(path=str(tmp_path)))
    assert not after.required and after.draft is None
    assert (tmp_path / "station.toml").read_bytes() == station
    assert (tmp_path / ".vortice-ui/setup-history/1.json").exists()


def test_finishing_setup_clears_draft_marks_but_not_unfilled_values(tmp_path):
    shutil.copytree(SOURCE, tmp_path, dirs_exist_ok=True)
    station = tmp_path / "station.toml"
    drafted = station.read_text().replace("latitude_deg =", "latitude_deg =", 1)
    lines = drafted.splitlines()
    index = next(i for i, line in enumerate(lines) if line.startswith("latitude_deg"))
    lines[index] += " # TODO"
    station.write_text("\n".join(["# Draft: fill every TODO.", *lines]) + "\n")
    assert has_draft_marks(station.read_text())
    initial = load_setup(ProjectParams(path=str(tmp_path)))
    finish(
        SetupFinish(
            path=str(tmp_path),
            kind="station",
            revision=0,
            version=initial.configuration.version,
            station_version=initial.configuration.version,
            values=initial.configuration.values,
        )
    )
    text = station.read_text()
    assert not has_draft_marks(text) and "TODO" not in text
    assert lines[index].split(" #")[0] in text


def test_draft_marks_are_comments_or_unfilled_values_only():
    assert has_draft_marks("latitude_deg = 1.0 # TODO\n")
    assert has_draft_marks('sampling = "TODO"\n')
    assert not has_draft_marks('notes = "remember to # TODO later"\n')
    assert clear_draft_marks('a = 1 # TODO: x\n# fill every TODO.\nb = "# TODO"\n# keep\n') == (
        'a = 1\nb = "# TODO"\n# keep\n'
    )


def test_a_closed_path_analyzer_needs_its_tube_before_processing(tmp_path):
    shutil.copytree(SOURCE, tmp_path, dirs_exist_ok=True)
    values = load_setup(ProjectParams(path=str(tmp_path))).configuration.values
    analyzer = next(e for e in values["equipment"] if e["kind"] == "gas_analyzer")
    analyzer["model"] = "li7200"
    position = next(
        (name, p)
        for entry in values["log"]
        for name, p in entry["positions"].items()
        if p.get("unit") == analyzer["id"]
    )
    tubes = lambda: tube_issues(Station.model_validate(values))  # noqa: E731
    assert not setup_issues(values), "a missing tube is a run problem, not an unfinished setup"
    issues = tubes()
    assert [i.path for i in issues] == [f"positions.{position[0]}.tube"]
    assert "tube length, tube inner diameter, flow rate" in issues[0].message
    position[1]["tube"] = {"length_m": 0.7, "diameter_m": 0.004, "flow_rate_lpm": 12.0}
    assert not tubes()
