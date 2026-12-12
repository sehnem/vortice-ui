# SPDX-License-Identifier: AGPL-3.0-or-later
"""One published cumulative output per saved configuration; executions are revisions."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Literal

import vortice
from pydantic import BaseModel

from .configuration import atomic_json, variant_path
from .methods import method
from .project import ProjectParams, _locate


class UpdatePlan(BaseModel):
    action: Literal["initial", "update", "rebuild", "unchanged"]
    reason: str
    added: int = 0
    changed: int = 0
    removed: int = 0
    selection_changed: bool = False
    previous: str | None = None
    output: str


class ConfigurationOutput(BaseModel):
    variant: str
    run_id: str | None = None
    updated: str | None = None
    output: str
    settings_changed: bool = False
    first_period: str | None = None
    last_period: str | None = None
    timezone: str = ""
    averaging: str = ""
    problem: str | None = None
    summary: dict[str, int | float | bool] = {}


class ProcessingOverview(BaseModel):
    configurations: list[ConfigurationOutput]


def location(root: Path, variant: str) -> Path:
    variant_path(root, variant)  # validate before constructing any path
    return root / "processed" / variant


def published(root: Path, variant: str) -> dict:
    file = location(root, variant) / "current.json"
    if not file.exists():
        return {}
    value = json.loads(file.read_text())
    from .runs import re_id

    if not isinstance(value, dict) or not re_id(str(value.get("run_id", ""))):
        raise ValueError("Invalid published output manifest")
    return value


def settings(root: Path, variant: str) -> str:
    import hashlib

    cfg = vortice.load(variant_path(root, variant))
    station = cfg.station.model_dump(mode="json")
    # File inventory changes are data updates, not a new scientific configuration.
    for stream in station["streams"]:
        stream["files"], stream["paths"], stream["pattern"] = [], [], None
    processing = cfg.processing.model_dump(mode="json")
    processing["resolved"] = None
    return hashlib.sha256(
        json.dumps([vortice.__version__, station, processing], sort_keys=True).encode()
    ).hexdigest()


def selection(root: Path, variant: str) -> dict[str, list[str]]:
    """Discovery order matters when overlapping records compete for a sample slot."""
    from vortice.io.stream import discover

    cfg = vortice.load(variant_path(root, variant))
    return {
        stream.id: [str(p.resolve()) for p in discover(stream, cfg.resolve)]
        for stream in cfg.station.streams
    }


def plan(root: Path, variant: str, sources: dict, *, rebuild: bool = False) -> UpdatePlan:
    old = published(root, variant)
    before = old.get("sources", {})
    added = len(sources.keys() - before.keys())
    removed = len(before.keys() - sources.keys())
    changed = sum(value != before[name] for name, value in sources.items() if name in before)
    selection_changed = bool(old) and selection(root, variant) != old.get("selection")
    if not old:
        action, reason = "initial", "No output has been published for this configuration."
    elif rebuild or settings(root, variant) != old.get("settings"):
        action, reason = (
            "rebuild",
            "Settings changed or a full rebuild was requested; "
            "all configured periods will be recalculated.",
        )
    elif added or changed or removed or selection_changed:
        action, reason = (
            "update",
            "Inputs changed. Reuse matching blocks and recalculate affected blocks; "
            "shared scientific dependencies may require a wider rebuild.",
        )
    else:
        action, reason = (
            "unchanged",
            "No source or configuration changes since the last published output "
            "(size and modification time).",
        )
    return UpdatePlan(
        action=action,
        reason=reason,
        added=added,
        removed=removed,
        changed=changed,
        selection_changed=selection_changed,
        previous=old.get("run_id"),
        output=str(location(root, variant)),
    )


def publish(root: Path, record) -> None:
    """Atomically change the current revision only after successful finalization."""
    from .runs import folder

    dest = folder(root, record.id)
    sources = json.loads((dest / "input/sources.json").read_text())
    atomic_json(
        location(root, record.variant) / "current.json",
        {
            "run_id": record.id,
            "updated": record.finished,
            "output": record.output,
            "summary": record.summary,
            "settings": record.options["settings"],
            "sources": sources,
            "selection": record.options["selection"],
            "cache": record.options["cache"],
        },
    )


@method("processing.overview", ProjectParams, ProcessingOverview)
def overview(p: ProjectParams) -> ProcessingOverview:
    root, _ = _locate(Path(p.path))
    outputs = []
    for file in sorted((root / "processing").glob("*.toml")):
        if file.name.startswith("."):
            continue
        old = published(root, file.stem)
        cfg = None
        problem = None
        try:
            cfg = vortice.load(file)
            changed = bool(old) and settings(root, file.stem) != old.get("settings")
        except (ValueError, OSError) as error:
            changed = bool(old)
            problem = str(error)
        outputs.append(
            ConfigurationOutput(
                variant=file.stem,
                run_id=old.get("run_id"),
                updated=old.get("updated"),
                output=str(location(root, file.stem)),
                settings_changed=changed,
                summary=old.get("summary", {}),
                first_period=cfg.processing.periods.start.isoformat()
                if cfg and cfg.processing.periods.start
                else None,
                last_period=cfg.processing.periods.end.isoformat()
                if cfg and cfg.processing.periods.end
                else None,
                timezone=cfg.station.site.timezone if cfg else "",
                averaging=cfg.processing.processing.averaging if cfg else "",
                problem=problem,
            )
        )
    return ProcessingOverview(configurations=outputs)
