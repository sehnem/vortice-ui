# SPDX-License-Identifier: AGPL-3.0-or-later
"""Observed station points and previews through Vortice's season-aware series model.

Manual edits create immutable CSV revisions. The station draft references a
revision only when the user applies it; the normal configuration save publishes
that reference. Original files are never overwritten, including on cancellation.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import math
import os
from bisect import bisect_right
from datetime import datetime, timedelta
from pathlib import Path
from typing import Literal
from uuid import uuid4

import vortice
from pydantic import BaseModel, Field, field_validator
from vortice.config.processing import Processing, SeriesMethod
from vortice.config.station import SEASON_BOUNDARIES, Series, Station
from vortice.station.series import SeriesModel, SeriesPoints

from .configuration import (
    ConfigEdit,
    ConfigRef,
    atomic_json,
    digest,
    load,
    save,
    variant_path,
)
from .methods import method
from .project import APP_DIR, ProjectParams, _locate

MAX_POINTS = 5000
_FACTORS = {"m": 1.0, "cm": 0.01, "mm": 0.001, "1": 1.0, "native": 1.0}


def recorded_date(value: str) -> datetime:
    result = datetime.fromisoformat(value)
    if result.tzinfo is not None:
        raise ValueError("Use the station's recorded clock without an offset; no time is shifted")
    return result


class Observation(BaseModel):
    at: str
    value: float = Field(allow_inf_nan=False)
    unit: Literal["m", "cm", "mm", "1", "native"] = "m"
    note: str = ""
    source: str = ""
    extra: dict[str, str] = Field(default_factory=dict)

    @field_validator("at")
    @classmethod
    def valid_date(cls, value: str) -> str:
        recorded_date(value)
        return value

    def canonical(self) -> float:
        return self.value * _FACTORS[self.unit]


class AncillarySeries(Series):
    """The canonical station series definition (distinct contract name from plots)."""


class AncillaryRef(ProjectParams):
    station_version: str
    series: AncillarySeries


class Observations(BaseModel):
    points: list[Observation]
    file: str | None = None
    sha256: str | None = None


def _station(p: AncillaryRef) -> tuple[Path, Path]:
    root, station = _locate(Path(p.path))
    if digest(station) != p.station_version:
        raise ValueError("Station changed. Reload the station configuration.")
    return root, station


def _validate(points: list[Observation], quantity: str) -> None:
    if not points:
        raise ValueError("Add at least one dated observation")
    seen = set()
    for i, point in enumerate(points, start=1):
        at = recorded_date(point.at)
        if at in seen:
            raise ValueError(f"Observation {i}: duplicate date/time {point.at}")
        seen.add(at)
        allowed = (
            {"1"} if quantity == "lai" else {"native"} if quantity == "other" else {"m", "cm", "mm"}
        )
        if point.unit not in allowed:
            raise ValueError(f"Observation {i}: {point.unit!r} is not a unit for {quantity}")


def _csv(text: str, quantity: str, delimiter: str = ",") -> list[Observation]:
    reader = csv.DictReader(io.StringIO(text), delimiter=delimiter, strict=True)
    fields = reader.fieldnames or []
    if len(fields) != len(set(fields)) or any(not name for name in fields):
        raise ValueError("CSV header contains empty or duplicate column names")
    if not {"at", "value"}.issubset(reader.fieldnames or []):
        raise ValueError("The table needs columns named at,value (optional note,source)")
    points = []
    default_unit = "1" if quantity == "lai" else "native" if quantity == "other" else "m"
    known = {"at", "value", "note", "source", "recorded_value", "recorded_unit"}
    for row in reader:
        if len(points) >= MAX_POINTS:
            raise ValueError(f"More than {MAX_POINTS} observations; edit this file externally")
        if None in row or any(v is None for v in row.values()):
            raise ValueError(f"Line {reader.line_num}: wrong number of fields")
        try:
            canonical = float(row["value"])
            point = Observation.model_validate(
                {
                    "at": row["at"],
                    "value": float(row.get("recorded_value") or row["value"]),
                    "unit": row.get("recorded_unit") or default_unit,
                    "note": row.get("note", ""),
                    "source": row.get("source", ""),
                    "extra": {k: v for k, v in row.items() if k not in known},
                }
            )
            if not math.isfinite(canonical) or point.canonical() != canonical:
                raise ValueError("recorded value/unit disagree with the canonical value")
            points.append(point)
        except Exception as e:
            raise ValueError(f"Line {reader.line_num}: {e}") from e
    _validate(points, quantity)
    return points


@method("ancillary.read", AncillaryRef, Observations)
def read(p: AncillaryRef) -> Observations:
    _, station = _station(p)
    if not p.series.file:
        return Observations(points=[])
    path = (station.parent / Path(p.series.file).expanduser()).resolve()
    # Bounded input even if someone selects a multi-GB CSV by mistake.
    with path.open("rb") as f:
        raw = f.read(8 * 1024 * 1024 + 1)
    if len(raw) > 8 * 1024 * 1024:
        raise ValueError("Point table exceeds 8 MiB; edit it externally")
    points = _csv(raw.decode("utf-8-sig"), p.series.quantity)
    return Observations(points=points, file=str(path), sha256=hashlib.sha256(raw).hexdigest())


class StagePoints(AncillaryRef):
    points: list[Observation] = Field(max_length=MAX_POINTS)
    source_hash: str | None = None


@method("ancillary.stage", StagePoints, Observations)
def stage(p: StagePoints) -> Observations:
    root, _ = _station(p)
    _validate(p.points, p.series.quantity)
    if p.source_hash and read(p).sha256 != p.source_hash:
        raise ValueError("The point file changed. Reload observations before editing it.")
    extra = sorted({key for point in p.points for key in point.extra})
    reserved = {"at", "value", "note", "source", "recorded_value", "recorded_unit"}
    if reserved.intersection(extra):
        raise ValueError("Extra columns cannot replace observation fields")
    buffer = io.StringIO(newline="")
    writer = csv.DictWriter(
        buffer,
        fieldnames=["at", "value", "note", "source", "recorded_value", "recorded_unit", *extra],
    )
    writer.writeheader()
    # Keep entry order and the exact recorded-clock text, including subseconds.
    for point in p.points:
        writer.writerow(
            {
                "at": point.at,
                "value": point.canonical(),
                "note": point.note,
                "source": point.source,
                "recorded_value": point.value,
                "recorded_unit": point.unit,
                **point.extra,
            }
        )
    raw = buffer.getvalue().encode("utf-8")
    sha = hashlib.sha256(raw).hexdigest()
    file = root / "series" / "observations" / f"{sha}.csv"
    operation = hashlib.sha256(
        json.dumps(
            [p.series.model_dump(), p.source_hash, p.station_version], sort_keys=True
        ).encode()
    ).hexdigest()[:16]
    receipt = root / APP_DIR / "ancillary-edits" / f"{sha}-{operation}.json"
    atomic_json(
        receipt,
        {
            "status": "prepared",
            "series": p.series.id,
            "sha256": sha,
            "file": str(file),
            "station_version": p.station_version,
            "source_file": p.series.file,
            "source_sha256": p.source_hash,
        },
    )
    file.parent.mkdir(parents=True, exist_ok=True)
    if file.exists():
        if file.read_bytes() != raw:
            raise ValueError("An existing observation revision has different bytes")
    else:
        tmp = file.with_name(f".{sha}.{uuid4().hex}.tmp")
        with tmp.open("xb") as f:
            f.write(raw)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, file)
    atomic_json(
        receipt,
        {
            "status": "ready",
            "series": p.series.id,
            "sha256": sha,
            "file": str(file),
            "station_version": p.station_version,
            "source_file": p.series.file,
            "source_sha256": p.source_hash,
        },
    )
    _station(p)
    return Observations(points=p.points, file=str(file.relative_to(root)), sha256=sha)


class PastePoints(BaseModel):
    text: str = Field(max_length=8 * 1024 * 1024)
    quantity: Literal["canopy_height", "lai", "displacement_height", "roughness_length", "other"]
    delimiter: Literal[",", "\t"] = ","
    input_unit: Literal["m", "cm", "mm", "1", "native"] | None = None


@method("ancillary.parse", PastePoints, Observations)
def parse(p: PastePoints) -> Observations:
    points = _csv(p.text, p.quantity, p.delimiter)
    header = next(csv.reader(io.StringIO(p.text), delimiter=p.delimiter), [])
    if p.input_unit and "recorded_unit" not in header:
        points = [point.model_copy(update={"unit": p.input_unit}) for point in points]
        _validate(points, p.quantity)
    return Observations(points=points)


class InterpolationRef(AncillaryRef):
    variant: str


class InterpolationChoice(BaseModel):
    settings: SeriesMethod
    version: str
    inherited_from: str | None
    season_events: list[str] = Field(
        default_factory=lambda: sorted(str(e) for e in SEASON_BOUNDARIES)
    )


@method("ancillary.method", InterpolationRef, InterpolationChoice)
def choice(p: InterpolationRef) -> InterpolationChoice:
    import tomllib

    root, _ = _station(p)
    file = variant_path(root, p.variant)
    proc = Processing.model_validate(tomllib.loads(file.read_text())).processing
    aliases = [p.series.id, p.series.quantity] + (
        ["canopy"] if p.series.quantity == "canopy_height" else []
    )
    key = next((a for a in aliases if a in proc.series), None)
    return InterpolationChoice(
        settings=proc.series[key] if key else SeriesMethod(),
        version=digest(file),
        inherited_from=key,
    )


class SetInterpolation(InterpolationRef):
    version: str
    settings: SeriesMethod


@method("ancillary.set_method", SetInterpolation, InterpolationChoice)
def set_choice(p: SetInterpolation) -> InterpolationChoice:
    _, station = _station(p)
    st = vortice.station.load(station).station
    if not any(s.model_dump() == p.series.model_dump() for s in st.series):
        raise ValueError("Save this series in the station before applying interpolation")
    doc = load(ConfigRef(path=p.path, kind="processing", variant=p.variant))
    if doc.version != p.version:
        raise ValueError("Processing changed. Reload interpolation settings.")
    proc = doc.values["processing"]
    proc["series"][p.series.id] = p.settings.model_dump(mode="json")
    save(
        ConfigEdit(
            path=p.path,
            kind="processing",
            variant=p.variant,
            version=p.version,
            station_version=p.station_version,
            values=doc.values,
        )
    )
    return choice(p)


class PreviewPoints(StagePoints):
    settings: SeriesMethod
    station_values: dict
    start: str | None = None
    end: str | None = None
    query: str | None = None


class CurveSample(BaseModel):
    at: str
    value: float | None
    origin: str
    season: int
    observed: float | None = None


class AncillaryPreview(BaseModel):
    start: str
    end: str
    curve: list[CurveSample]
    boundaries: list[str]
    query: CurveSample | None


@method("ancillary.preview", PreviewPoints, AncillaryPreview)
def preview(p: PreviewPoints) -> AncillaryPreview:
    _station(p)
    _validate(p.points, p.series.quantity)
    ordered = sorted(p.points, key=lambda point: recorded_date(point.at))
    start = recorded_date(p.start or ordered[0].at)
    last = recorded_date(ordered[-1].at)
    end = recorded_date(p.end) if p.end else last if last > start else start + timedelta(days=1)
    if end < start:
        raise ValueError("Preview end must follow its start")
    if p.settings.method == "thermal_time":
        raise ValueError(
            "Thermal-time preview requires biomet temperatures and crop settings; "
            "inspect this method through a configured run"
        )
    station = Station.model_validate(p.station_values)
    boundaries = sorted(
        {e.time for e in station.log if e.event in SEASON_BOUNDARIES and e.from_ is None}
    )
    observed = {recorded_date(point.at): point.canonical() for point in ordered}
    model = SeriesModel(
        SeriesPoints(list(observed), list(observed.values())),
        boundaries,
        p.settings.method or "step",
        p.settings.default,
    )
    times = {start + (end - start) * (i / 160) for i in range(161)}
    times.update(t for t in observed if start <= t <= end)
    for boundary in boundaries:
        for t in (boundary - timedelta(microseconds=1), boundary):
            if start <= t <= end:
                times.add(t)

    def sample(t: datetime) -> CurveSample:
        value, origin = model.value(t)
        return CurveSample(
            at=t.isoformat(),
            value=value if math.isfinite(value) else None,
            origin=origin,
            season=bisect_right(boundaries, t),
            observed=observed.get(t),
        )

    return AncillaryPreview(
        start=start.isoformat(),
        end=end.isoformat(),
        curve=[sample(t) for t in sorted(times)],
        boundaries=[t.isoformat() for t in boundaries if start <= t <= end],
        query=sample(recorded_date(p.query)) if p.query else None,
    )
