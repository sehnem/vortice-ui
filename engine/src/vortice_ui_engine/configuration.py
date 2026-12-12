# SPDX-License-Identifier: AGPL-3.0-or-later
"""Station/processing forms, authoritative schemas and version-checked saves."""

from __future__ import annotations

import hashlib
import json
import os
import re
import threading
import tomllib
from pathlib import Path
from typing import Any, Literal
from uuid import uuid4

import vortice
from pydantic import BaseModel, ValidationError
from vortice.config.loader import Config
from vortice.config.processing import Processing
from vortice.config.station import SEASON_BOUNDARIES, Station

from .clock import validate_zone
from .methods import method
from .processing_defaults import new_processing_text
from .project import APP_DIR, ProjectParams, _locate

_lock = threading.RLock()


def biomet_references(config: Config) -> dict[str, list[str]]:
    """Mapped source choices under the same eligibility rules as the owner engine."""
    from vortice.data.roles import Role
    from vortice.engine.biomet import ROLE_KEY, _role_name, is_biomet
    from vortice.engine.settings import aux_variable, ec_stream

    if not config.station.streams:
        return {}
    fast = ec_stream(config).id
    out: dict[str, list[str]] = {}
    seen: set[str] = set()
    for state in vortice.station.replay(config.station).states:
        owned = state.profile_owned()
        for variable in state.variables.values():
            if (
                variable.id in seen
                or not variable.stream
                or not variable.column
                or variable.id in owned
                or variable.role is Role.DIAGNOSTIC
                or aux_variable(state, variable, fast)
                or not is_biomet(variable.role, variable.stream, fast)
            ):
                continue
            seen.add(variable.id)
            key = ROLE_KEY.get(variable.role, variable.id)
            out.setdefault(f"biomet.sources.{key}", []).append(variable.id)
            out.setdefault(f"biomet.role.{key}", [variable.role.value])
            out.setdefault(f"biomet.alias.{key}", [_role_name(key)])
            out[f"biomet.label.{variable.id}"] = [
                " · ".join(
                    part
                    for part in (
                        config.station.variable_names.get(variable.id, ""),
                        variable.id,
                        variable.stream,
                        variable.column,
                        variable.units or "",
                        variable.aggregate or "mean",
                    )
                    if part
                )
            ]
    return out


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def atomic_json(path: Path, value: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{uuid4().hex}.tmp")
    tmp.write_text(json.dumps(value, default=str, allow_nan=False), encoding="utf-8")
    os.replace(tmp, path)


def variant_path(root: Path, name: str) -> Path:
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,79}", name):
        raise ValueError("Variant names use letters, digits, hyphens, dots or underscores")
    return root / "processing" / f"{name}.toml"


class ConfigRef(ProjectParams):
    kind: Literal["station", "processing"]
    variant: str = "default"


class DateHint(BaseModel):
    value: str
    kind: Literal["data_start", "data_end", "event", "period_start", "period_end", "observation"]
    source: str
    timezone: str


class ConfigDocument(BaseModel):
    kind: Literal["station", "processing"]
    variant: str
    file: str
    version: str
    station_version: str
    values: dict[str, Any]
    schema_: dict[str, Any]
    columns: dict[str, list[str]]
    references: dict[str, list[str]]
    draft: bool
    timezone: str
    date_hints: list[DateHint]


def _target(p: ConfigRef) -> tuple[Path, Path, Path]:
    root, station = _locate(Path(p.path))
    return root, station, station if p.kind == "station" else variant_path(root, p.variant)


@method("configuration.load", ConfigRef, ConfigDocument)
def load(p: ConfigRef) -> ConfigDocument:
    from .project import open_project

    _, station, file = _target(p)
    with file.open("rb") as f:
        raw = tomllib.load(f)
    model = Station if p.kind == "station" else Processing
    values = model.model_validate(raw).model_dump(mode="json", by_alias=True)
    info = open_project(ProjectParams(path=p.path))
    with station.open("rb") as f:
        station_values = Station.model_validate(tomllib.load(f))
    entries = station_values.log
    positions = {key: value for entry in entries for key, value in entry.positions.items()}
    variables = {key: value for entry in entries for key, value in entry.variables.items()}
    gas_ids = {
        key
        for entry in entries
        for key, value in entry.variables.items()
        if value.role is not None and value.role.value == "gas"
    }
    references = {
        "equipment": [unit.id for unit in station_values.equipment],
        "positions": sorted(positions),
        "variables": sorted(variables),
        "gases": sorted(gas_ids),
        "water_variables": sorted(
            {
                key
                for entry in entries
                for key, value in entry.variables.items()
                if key in gas_ids and (value.species == "h2o" or key == "h2o")
            }
        ),
        "systems": sorted(
            {
                value.system
                for entry in entries
                for value in entry.positions.values()
                if value.system
            }
        ),
        "streams": [stream.id for stream in station_values.streams],
        "series": [series.id for series in station_values.series],
        "season_boundaries": sorted(event.value for event in SEASON_BOUNDARIES),
        "crops": list(station_values.crops),
        **{
            f"crop.label.{key}": [
                " · ".join(part for part in (crop.name, crop.variety, key) if part)
            ]
            for key, crop in station_values.crops.items()
        },
        **{f"variable.name.{key}": [name] for key, name in station_values.variable_names.items()},
    }
    if p.kind == "processing":
        references.update(
            biomet_references(Config(Processing.model_validate(raw), station_values, file, station))
        )
    clocks = {s.id: s.timestamp.timezone for s in station_values.streams}
    hints = [
        DateHint(value=value.isoformat(), kind=kind, source=s.id, timezone=clocks[s.id])
        for s in info.streams
        for kind, value in (("data_start", s.first), ("data_end", s.last))
        if value is not None
    ]
    for entry in entries:
        for value in (entry.at, entry.from_, entry.to):
            if value is not None:
                hints.append(
                    DateHint(
                        value=value.isoformat(),
                        kind="event",
                        source=str(entry.event or "log"),
                        timezone=station_values.site.timezone,
                    )
                )
    if p.kind == "processing":
        for key, kind in (("start", "period_start"), ("end", "period_end")):
            if value := values.get("periods", {}).get(key):
                hints.append(
                    DateHint(
                        value=value,
                        kind=kind,
                        source=p.variant,
                        timezone=station_values.site.timezone,
                    )
                )
    return ConfigDocument(
        kind=p.kind,
        variant=p.variant,
        file=str(file),
        version=digest(file),
        station_version=digest(station),
        values=values,
        schema_=vortice.schema(p.kind),
        columns={
            s.id: sorted({c for layout in s.layouts for c in layout.columns}) for s in info.streams
        },
        references=references,
        draft="TODO" in file.read_text(encoding="utf-8"),
        timezone=station_values.site.timezone,
        date_hints=hints,
    )


class ConfigEdit(ConfigRef):
    version: str
    station_version: str
    values: dict[str, Any]


class ConfigIssue(BaseModel):
    path: str
    message: str
    severity: str = "error"


class ConfigValidation(BaseModel):
    ok: bool
    issues: list[ConfigIssue]


def _check_versions(p: ConfigEdit, station: Path, file: Path) -> None:
    if digest(file) != p.version or digest(station) != p.station_version:
        raise ValueError("Configuration changed in another editor. Reload before saving.")


_DRAFT_COMMENT = re.compile(r"^(?P<head>[^#]*?)\s*#.*\bTODO\b.*$")


def _draft_comment(line: str) -> str | None:
    """The text before a comment that mentions TODO; None when the line has no such comment
    (a `#` inside a quoted value is not a comment)."""
    match = _DRAFT_COMMENT.match(line)
    return match["head"] if match and match["head"].count('"') % 2 == 0 else None


def clear_draft_marks(text: str) -> str:
    """Drops the TODO comments a drafted station carries. A comment after a value goes;
    the value's own text stays (a "TODO" string is still an unfilled value)."""
    lines = []
    for line in text.splitlines():
        head = _draft_comment(line)
        if head is None:
            lines.append(line)
        elif head.strip():
            lines.append(head)
    return "\n".join(lines) + "\n"


def has_draft_marks(text: str) -> bool:
    return '"TODO"' in text or any(_draft_comment(line) is not None for line in text.splitlines())


# The library's wording for a system whose columns are not mapped yet.
_UNMAPPED_SYSTEM = re.compile(r"system '[^']+' has no wind_u variable")


def _plan_check(cfg: Config) -> None:
    """The run's own plan (settings resolved per sensor deployment, no data read): a
    configuration it rejects would fail every period, so the forms may not write it."""
    try:
        vortice.plan(cfg)
    except (ValueError, KeyError, OSError) as e:
        if _UNMAPPED_SYSTEM.fullmatch(str(e)):
            # A sensor just added to a new system is mapped next, from a setup draft that
            # needs it saved; until then the run check (runs.check) refuses to start.
            return
        raise ValueError(f"Processing would fail with this configuration: {e}") from None


def _plan_with_station(station: Path, variant: Path) -> None:
    """The processing variant planned against a candidate station, written beside it."""
    if not variant.exists():
        return  # a project still being set up has nothing to plan yet
    text = variant.read_text(encoding="utf-8")
    points_at = os.path.relpath(station, variant.parent)
    temporary = variant.with_name(f".validate-plan-{uuid4().hex}.toml")
    try:
        temporary.write_text(
            re.sub(
                r'(?m)^station\s*=\s*".*"$', f"station = {json.dumps(points_at)}", text, count=1
            ),
            encoding="utf-8",
        )
        _plan_check(vortice.load(temporary))
    finally:
        temporary.unlink(missing_ok=True)


def _candidate(p: ConfigEdit, station: Path, file: Path, candidate: Path) -> None:
    if p.kind == "station":
        value = Station.model_validate(p.values)
        validate_zone(value.site.timezone)
        for stream in value.streams:
            validate_zone(stream.timestamp.timezone)
        try:
            current = vortice.station.load(station)
        except ValueError:
            # An invalid model/quantity in an existing file must still be fixable
            # by the forms. Validate the replacement with vortice before writing.
            text = station.read_text(encoding="utf-8")
            current = vortice.station.StationFile(
                Station.model_validate(tomllib.loads(text)), text, station
            )
        current.update(value).write(candidate)
        if getattr(p, "reviewed", False):
            candidate.write_text(
                clear_draft_marks(candidate.read_text(encoding="utf-8")), encoding="utf-8"
            )
        vortice.station.load(candidate)
        _plan_with_station(candidate, variant_path(station.parent, p.variant))
    else:
        value = Processing.model_validate(p.values)
        # A variant always belongs to this station, not a path supplied by a form.
        expected = os.path.relpath(station, file.parent)
        if (file.parent / value.station).resolve() != station:
            raise ValueError(f"The processing variant must reference {expected}")
        from vortice.processing import ProcessingFile

        with file.open("rb") as f:
            original = Processing.model_validate(tomllib.load(f))
        ProcessingFile(original, file.read_text(encoding="utf-8"), file).update(value).write(
            candidate
        )
        _plan_check(vortice.load(candidate))


def _issues(error: Exception) -> list[ConfigIssue]:
    if isinstance(error, ValidationError):
        return [
            ConfigIssue(path=".".join(str(x) for x in e["loc"]), message=e["msg"])
            for e in error.errors()
        ]
    return [ConfigIssue(path="", message=str(error))]


@method("configuration.validate", ConfigEdit, ConfigValidation)
def validate(p: ConfigEdit) -> ConfigValidation:
    _, station, file = _target(p)
    # Relative paths in processing are resolved alongside the original file.
    candidate = file.with_name(f".validate-{file.name}")
    try:
        with _lock:
            _check_versions(p, station, file)
            _candidate(p, station, file, candidate)
    except Exception as e:
        return ConfigValidation(ok=False, issues=_issues(e))
    finally:
        candidate.unlink(missing_ok=True)  # only validated, never kept
    return ConfigValidation(ok=True, issues=[])


@method("configuration.save", ConfigEdit, ConfigDocument)
def save(p: ConfigEdit) -> ConfigDocument:
    root, station, file = _target(p)
    with _lock:
        _check_versions(p, station, file)
        candidate = file.with_name(f".edit-{uuid4().hex}.toml")
        _candidate(p, station, file, candidate)
        receipt = root / APP_DIR / "configuration-edits" / f"{uuid4().hex}.json"
        record = {
            "file": str(file),
            "before": p.version,
            "after": digest(candidate),
            "status": "prepared",
            "before_text": file.read_text(encoding="utf-8"),
            "after_text": candidate.read_text(encoding="utf-8"),
        }
        atomic_json(receipt, record)
        _check_versions(p, station, file)
        os.replace(candidate, file)
        record["status"] = "committed"
        atomic_json(receipt, record)
    return load(p)


class CreateVariant(ProjectParams):
    name: str
    source: str | None = None


@method("configuration.create_variant", CreateVariant, ConfigDocument)
def create_variant(p: CreateVariant) -> ConfigDocument:
    root, station = _locate(Path(p.path))
    target = variant_path(root, p.name)
    target.parent.mkdir(parents=True, exist_ok=True)
    with _lock:
        if p.source:
            text = variant_path(root, p.source).read_text(encoding="utf-8")
        else:
            text = new_processing_text(os.path.relpath(station, target.parent))
        with target.open("x", encoding="utf-8") as f:
            f.write(text)
    return load(ConfigRef(path=p.path, kind="processing", variant=p.name))
