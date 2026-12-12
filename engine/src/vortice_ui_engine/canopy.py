# SPDX-License-Identifier: AGPL-3.0-or-later
"""The canopy height over time from the draft station's crops, computed by the same
model the processing runs (`vortice.station.canopy`), and how it fills the time between
measured heights."""

from __future__ import annotations

import math
import tomllib
from datetime import datetime, timedelta
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ValidationError
from vortice.config.processing import Processing
from vortice.config.station import Station
from vortice.station.canopy import Canopy

from .configuration import ConfigEdit, ConfigRef, digest, load, save, variant_path
from .methods import method
from .project import ProjectParams, _locate

# `thermal_time` needs base temperatures and air temperature: set in processing only.
CanopyMethod = Literal["step", "linear", "pchip", "logistic", "thermal_time"]
SAMPLES = 480


class CanopyDraft(BaseModel):
    station_values: dict
    method: CanopyMethod = "linear"
    default: float | None = None


class CanopySample(BaseModel):
    at: str
    height: float | None
    origin: str
    planting: str | None


class CanopyCurve(BaseModel):
    curve: list[CanopySample]
    note: str = ""


def _span(station: Station) -> tuple[datetime, datetime] | None:
    marks = [t for t, _, _ in station.crop_events()]
    marks += [h.time for p in station.plantings for h in p.heights]
    if not marks:
        return None
    start, end = min(marks), max(marks)
    margin = max((end - start) * 0.03, timedelta(days=10))
    # A standing crop goes on past its last record.
    if any(p.end is None for p in station.plantings):
        end += max((end - start) * 0.1, timedelta(days=30))
    return start - margin, end + margin


@method("canopy.preview", CanopyDraft, CanopyCurve)
def preview(p: CanopyDraft) -> CanopyCurve:
    try:
        station = Station.model_validate(p.station_values)
    except ValidationError as e:
        return CanopyCurve(curve=[], note=e.errors()[0]["msg"])
    span = _span(station)
    if span is None:
        return CanopyCurve(curve=[])
    if p.method == "thermal_time":
        return CanopyCurve(
            curve=[],
            note="Growth by temperature needs the air temperature record: "
            "check the heights in a processing run.",
        )
    start, end = span
    times = {start + (end - start) * (i / SAMPLES) for i in range(SAMPLES + 1)}
    marks = [t for t, _, _ in station.crop_events()]
    marks += [e.time for e in station.log if e.event is not None]
    marks += [h.time for planting in station.plantings for h in planting.heights]
    for t in marks:
        if start <= t <= end:
            times.update((t, t + timedelta(seconds=1)))
    canopy = Canopy(station.plantings, station.log, p.method, p.default)
    curve = []
    try:
        for t in sorted(times):
            value = canopy.at(t)
            curve.append(
                CanopySample(
                    at=t.isoformat(timespec="seconds"),
                    height=value.height if math.isfinite(value.height) else None,
                    origin=value.origin,
                    planting=value.planting,
                )
            )
    except ValueError as e:  # a method that cannot apply, e.g. too few points
        return CanopyCurve(curve=[], note=str(e))
    return CanopyCurve(curve=curve)


class CanopyRef(ProjectParams):
    variant: str


class CanopyChoice(BaseModel):
    method: CanopyMethod
    default: float | None
    version: str


def _processing(p: CanopyRef) -> tuple[Path, Processing]:
    root, _ = _locate(Path(p.path))
    file = variant_path(root, p.variant)
    return file, Processing.model_validate(tomllib.loads(file.read_text()))


def _key(processing: Processing) -> str:
    series = processing.processing.series
    return next((k for k in ("canopy", "canopy_height") if k in series), "canopy")


@method("canopy.method", CanopyRef, CanopyChoice)
def choice(p: CanopyRef) -> CanopyChoice:
    file, processing = _processing(p)
    settings = processing.processing.series.get(_key(processing))
    return CanopyChoice(
        method=(settings.method if settings else None) or "linear",
        default=settings.default if settings else None,
        version=digest(file),
    )


class SetCanopyMethod(CanopyRef):
    version: str
    station_version: str
    method: CanopyMethod


@method("canopy.set_method", SetCanopyMethod, CanopyChoice)
def set_choice(p: SetCanopyMethod) -> CanopyChoice:
    doc = load(ConfigRef(path=p.path, kind="processing", variant=p.variant))
    if doc.version != p.version:
        raise ValueError("Processing changed. Reload before choosing the method.")
    _, processing = _processing(p)
    series = doc.values["processing"].setdefault("series", {})
    series.setdefault(_key(processing), {})["method"] = p.method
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
