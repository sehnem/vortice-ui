# SPDX-License-Identifier: AGPL-3.0-or-later
"""The numbers of a finished run's flux table, for charts: which variables can be drawn (with
their unit, group and quality-flag partner) and their values against the recorded clock.
Nothing is computed here beyond picking rows; values are the output's own."""

from __future__ import annotations

import json
import re
import statistics
from pathlib import Path

import polars as pl
from pydantic import BaseModel, Field

from .methods import method
from .project import _locate
from .runs import RunRef, folder

# Above this many periods a series is thinned by taking every n-th one (and says so).
MAX_POINTS = 150_000
MAX_COLUMNS = 12

_NOT_VARIABLES = {"period_start", "period_end"}
_FLUX = re.compile(r"^(h|le|et|tau)$|_flux$")
_TURBULENCE = re.compile(
    r"^(ustar|tstar|zeta|monin_obukhov_length|tke|bowen_ratio|wind_.*|max_wind_speed|[uvw]_(un)?rot|"
    r"[uvw]_unrot|yaw|pitch|roll)$"
)
_METEOROLOGY = re.compile(
    r"^(air_.*|rh|vpd|e|es|dew_point|water_vapor_density|specific_humidity|sonic_temperature|"
    r"rho_cp|latent_heat_vaporization)$|_(mole_fraction|mixing_ratio|molar_density)$"
)
_CANOPY = re.compile(
    r"^(canopy_height|displacement_height|roughness_length|measurement_height|"
    r"leaf_area_index|v_sigma)$"
)
_ENERGY = re.compile(
    r"^(net_radiation|soil_heat_flux|available_energy|h_plus_le|energy_balance_.*)$"
)
_STORAGE = re.compile(r"_strg$")
_CORRECTIONS = re.compile(r"(spectral_factor|time_lag|_v_adv|_noise_sd|_lod$|ogive|vitale)")
GROUPS = (
    "Fluxes",
    "Turbulence and wind",
    "Meteorology",
    "Energy balance",
    "Canopy and roughness",
    "Footprint",
    "Storage",
    "Corrections and diagnostics",
    "Other",
)


def group_of(name: str) -> str:
    if _FLUX.search(name):
        return "Fluxes"
    if name.startswith("footprint_"):
        return "Footprint"
    if _STORAGE.search(name):
        return "Storage"
    if _CORRECTIONS.search(name):
        return "Corrections and diagnostics"
    if _TURBULENCE.match(name):
        return "Turbulence and wind"
    if _METEOROLOGY.search(name):
        return "Meteorology"
    if _ENERGY.match(name):
        return "Energy balance"
    if _CANOPY.match(name):
        return "Canopy and roughness"
    return "Other"


def quality_partner(name: str, columns: set[str]) -> str | None:
    """The quality flag that goes with a variable: its own `qc_<name>`, or that of the flux
    it derives from (u* from the momentum flux, evapotranspiration from LE)."""
    for candidate in (f"qc_{name}", {"ustar": "qc_tau", "et": "qc_le"}.get(name, "")):
        if candidate and candidate in columns:
            return candidate
    return None


class SeriesVariable(BaseModel):
    name: str
    unit: str | None
    description: str
    group: str
    valid: int  # periods with a value
    qc: str | None = None  # the quality-flag column that goes with it


class VariablesView(BaseModel):
    available: bool
    systems: list[str]
    total: int  # periods in the flux table
    start: str | None  # first and last period start, as recorded
    end: str | None
    step_seconds: int | None  # the averaging period
    variables: list[SeriesVariable]
    groups: list[str]


class SeriesParams(RunRef):
    columns: list[str] = Field(min_length=1, max_length=MAX_COLUMNS)
    system: str | None = None


class SeriesData(BaseModel):
    times: list[int]  # seconds since 1970 of the recorded clock (no zone applied)
    values: dict[str, list[float | None]]
    total: int  # periods of this system before any thinning
    stride: int  # 1, or every n-th period was kept


def _file(p: RunRef) -> Path | None:
    root, _ = _locate(Path(p.path))
    dest = folder(root, p.run_id) / "output"
    return next(iter(sorted(dest.glob("fluxes.parquet"))), None)


def _registry(file: Path) -> dict[str, dict]:
    registry = file.parent / "columns.json"
    if not registry.exists():
        return {}
    data = json.loads(registry.read_text(encoding="utf-8"))
    if not isinstance(data, list):
        return {}
    return {
        entry["name"]: entry
        for entry in data
        if isinstance(entry, dict) and entry.get("table") == "fluxes" and "name" in entry
    }


@method("runs.variables", RunRef, VariablesView)
def variables(p: RunRef) -> VariablesView:
    file = _file(p)
    if file is None:
        return VariablesView(
            available=False,
            systems=[],
            total=0,
            start=None,
            end=None,
            step_seconds=None,
            variables=[],
            groups=[],
        )
    frame = pl.read_parquet(file)
    columns = set(frame.columns)
    registry = _registry(file)
    numeric = [
        name
        for name, dtype in frame.schema.items()
        if dtype.is_numeric() and name not in _NOT_VARIABLES and not name.startswith("qc_")
    ]
    valid = frame.select(
        [pl.col(name).cast(pl.Float64).is_finite().sum().alias(name) for name in numeric]
    ).row(0, named=True)
    found = [
        SeriesVariable(
            name=name,
            unit=(registry.get(name, {}).get("unit") or None),
            description=str(registry.get(name, {}).get("description") or ""),
            group=group_of(name),
            valid=int(valid[name] or 0),
            qc=quality_partner(name, columns),
        )
        for name in numeric
        if valid[name]
    ]
    found.sort(key=lambda v: (GROUPS.index(v.group), numeric.index(v.name)))
    starts = frame["period_start"] if "period_start" in columns else None
    step = None
    if "period_end" in columns and starts is not None and frame.height:
        lengths = (frame["period_end"] - starts).dt.total_seconds().drop_nulls().to_list()
        step = int(statistics.median(lengths)) if lengths else None
    return VariablesView(
        available=True,
        systems=sorted(frame["system"].drop_nulls().unique().to_list())
        if "system" in columns
        else [],
        total=frame.height,
        start=str(starts.min()) if starts is not None and frame.height else None,
        end=str(starts.max()) if starts is not None and frame.height else None,
        step_seconds=step,
        variables=found,
        groups=[g for g in GROUPS if any(v.group == g for v in found)],
    )


@method("runs.series", SeriesParams, SeriesData)
def series(p: SeriesParams) -> SeriesData:
    file = _file(p)
    if file is None:
        raise ValueError("The output has no flux table.")
    lazy = pl.scan_parquet(file)
    names = lazy.collect_schema().names()
    unknown = [c for c in p.columns if c not in names]
    if unknown:
        raise ValueError(f"Unknown output column: {unknown[0]}")
    if p.system is not None and "system" in names:
        lazy = lazy.filter(pl.col("system") == p.system)
    frame = (
        lazy.select(
            pl.col("period_start").dt.epoch("s").alias("__t"),
            *[pl.col(c).cast(pl.Float64).fill_nan(None) for c in p.columns],
        )
        .sort("__t")
        .collect()
    )
    total = frame.height
    stride = max(1, -(-total // MAX_POINTS))
    if stride > 1:
        frame = frame.gather_every(stride)
    return SeriesData(
        times=frame["__t"].to_list(),
        values={c: frame[c].to_list() for c in p.columns},
        total=total,
        stride=stride,
    )
