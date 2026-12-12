# SPDX-License-Identifier: AGPL-3.0-or-later
"""Resumable sensor-first setup. Drafts never replace recorded station history."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import vortice
from pydantic import Field
from vortice.config.station import Station
from vortice.instruments import model_info

from .configuration import (
    ConfigDocument,
    ConfigEdit,
    ConfigIssue,
    ConfigRef,
    ConfigValidation,
    _lock,
    atomic_json,
    digest,
    load,
    save,
    validate,
)
from .methods import method
from .project import APP_DIR, ProjectParams, _locate


def setup_issues(values: dict[str, Any]) -> list[ConfigIssue]:
    station = Station.model_validate(values)
    issues: list[ConfigIssue] = []
    if not station.equipment:
        issues.append(ConfigIssue(path="equipment", message="Define your sensors first."))
    if not station.streams:
        issues.append(ConfigIssue(path="streams", message="Add a data source."))
    count = 0
    seen: set[tuple[str, str]] = set()
    for state in vortice.station.replay(station).states if station.log else []:
        for variable in state.variables.values():
            if not variable.stream or not variable.column:
                continue
            count += 1
            position = state.positions.get(variable.position or "")
            if position is None or not position.unit or position.unit not in state.equipment:
                key = (variable.id, "position")
                if key not in seen:
                    issues.append(
                        ConfigIssue(
                            path=f"variables.{variable.id}.position",
                            message=f"{variable.id}: assign this measurement to a defined sensor.",
                        )
                    )
                    seen.add(key)
    if not count:
        issues.append(ConfigIssue(path="variables", message="Map source columns to your sensors."))
    return issues


_TUBE = (
    ("length_m", "tube length"),
    ("diameter_m", "tube inner diameter"),
    ("flow_rate_lpm", "flow rate"),
)


def tube_issues(station: Station) -> list[ConfigIssue]:
    """A closed-path analyzer with no tube makes every period fail, so ask for it up front."""
    issues: list[ConfigIssue] = []
    seen: set[str] = set()
    for state in vortice.station.replay(station).states if station.log else []:
        for name, position in state.positions.items():
            unit = state.equipment.get(position.unit or "")
            try:
                closed = unit is not None and model_info(unit.model or "").path_type == "closed"
            except KeyError:
                closed = False
            if not closed or name in seen:
                continue
            missing = [
                label for key, label in _TUBE if (getattr(position.tube, key, None) or 0) <= 0
            ]
            if missing:
                seen.add(name)
                issues.append(
                    ConfigIssue(
                        path=f"positions.{name}.tube",
                        message=(
                            f"{position.unit} is a closed-path analyzer: enter its "
                            f"{', '.join(missing)} (Station settings, Sensors)."
                        ),
                    )
                )
    return issues


@method("setup.review", ConfigEdit, ConfigValidation)
def review_setup(p: ConfigEdit) -> ConfigValidation:
    checked = validate(p)
    if not checked.ok:
        return checked
    issues = setup_issues(p.values)
    return ConfigValidation(ok=not issues, issues=issues)


class SetupDocument(ProjectParams):
    configuration: ConfigDocument
    required: bool
    revision: int
    draft: dict[str, Any] | None
    stale: bool
    issues: list[ConfigIssue]


def _read(root: Path) -> dict[str, Any]:
    file = root / APP_DIR / "setup.json"
    return json.loads(file.read_text()) if file.exists() else {"revision": 0}


@method("setup.load", ProjectParams, SetupDocument)
def load_setup(p: ProjectParams) -> SetupDocument:
    root, _ = _locate(Path(p.path))
    with _lock:
        config = load(ConfigRef(path=p.path, kind="station"))
        record = _read(root)
        issues = setup_issues(config.values)
        draft = record.get("draft")
        return SetupDocument(
            path=str(root),
            configuration=config,
            required=bool(issues) or draft is not None,
            revision=record["revision"],
            draft=draft,
            stale=draft is not None and record.get("station_version") != config.version,
            issues=issues,
        )


class SetupCheckpoint(ProjectParams):
    revision: int = Field(ge=0)
    station_version: str
    draft: dict[str, Any]


class SetupReceipt(ProjectParams):
    revision: int


@method("setup.checkpoint", SetupCheckpoint, SetupReceipt)
def checkpoint(p: SetupCheckpoint) -> SetupReceipt:
    root, station = _locate(Path(p.path))
    with _lock:
        record = _read(root)
        if record["revision"] != p.revision:
            raise ValueError("Setup changed in another window. Reopen the project to resume it.")
        if digest(station) != p.station_version:
            raise ValueError("Station changed outside setup. Reload before continuing.")
        # Retain the preceding checkpoint when explicitly rebasing after an import
        # or an external edit, so even replaced drafts remain recoverable.
        if record.get("draft") and record.get("station_version") != p.station_version:
            atomic_json(root / APP_DIR / "setup-history" / f"{p.revision}.json", record)
        revision = p.revision + 1
        atomic_json(
            root / APP_DIR / "setup.json",
            {
                "revision": revision,
                "station_version": p.station_version,
                "draft": p.draft,
            },
        )
    return SetupReceipt(path=str(root), revision=revision)


class SetupDiscard(ProjectParams):
    revision: int = Field(ge=0)


@method("setup.discard", SetupDiscard, SetupReceipt)
def discard(p: SetupDiscard) -> SetupReceipt:
    """Drop the unfinished changes and keep the saved station. The draft goes to history."""
    root, _ = _locate(Path(p.path))
    with _lock:
        record = _read(root)
        if record["revision"] != p.revision:
            raise ValueError("Setup changed in another window. Reopen the project.")
        if record.get("draft"):
            atomic_json(root / APP_DIR / "setup-history" / f"{p.revision}.json", record)
        revision = p.revision + 1
        atomic_json(
            root / APP_DIR / "setup.json",
            {
                "revision": revision,
                "station_version": record.get("station_version"),
                "draft": None,
            },
        )
    return SetupReceipt(path=str(root), revision=revision)


class SetupFinish(ConfigEdit):
    revision: int
    # Finishing setup is the user's review of every value: draft markers are cleared.
    reviewed: bool = True


@method("setup.finish", SetupFinish, ConfigDocument)
def finish(p: SetupFinish) -> ConfigDocument:
    if p.kind != "station":
        raise ValueError("Setup edits the station configuration.")
    root, _ = _locate(Path(p.path))
    with _lock:
        record = _read(root)
        if record["revision"] != p.revision:
            raise ValueError("Setup changed in another window. Reopen the project.")
        issues = setup_issues(p.values)
        if issues:
            raise ValueError("; ".join(issue.message for issue in issues))
        document = save(p)
        if record.get("draft"):
            atomic_json(root / APP_DIR / "setup-history" / f"{p.revision}.json", record)
        atomic_json(
            root / APP_DIR / "setup.json",
            {
                "revision": p.revision + 1,
                "station_version": document.version,
                "draft": None,
            },
        )
        return document
