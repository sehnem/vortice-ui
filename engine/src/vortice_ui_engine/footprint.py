# SPDX-License-Identifier: AGPL-3.0-or-later
"""The footprint of a finished run, summarised for drawing: how far the flux comes from, by
wind direction, and along the wind. Only what the output records is used (the distances
that contribute a share of the flux, and the wind direction); nothing is modelled here."""

from __future__ import annotations

import statistics
from pathlib import Path

import polars as pl
from pydantic import BaseModel

from .methods import method
from .project import _locate
from .runs import RunRef, folder

SECTOR_DEG = 10
SHARES = (10, 30, 50, 70, 80, 90)


class FootprintParams(RunRef):
    month: str | None = None  # "YYYY-MM"; unset: every period


class FootprintSector(BaseModel):
    from_deg: int
    to_deg: int
    periods: int
    peak: float
    x50: float
    x80: float
    x90: float


class FootprintView(BaseModel):
    available: bool
    reason: str | None
    models: dict[str, int]
    periods: int  # periods in the table
    used: int  # periods with a footprint and a wind direction
    months: list[str]
    sectors: list[FootprintSector]
    peak: float | None
    profile: dict[str, float]  # share of the flux (%) -> median distance (m)


def _none(reason: str, **given) -> FootprintView:
    return FootprintView(
        available=False,
        reason=reason,
        models=given.get("models", {}),
        periods=given.get("periods", 0),
        used=0,
        months=given.get("months", []),
        sectors=[],
        peak=None,
        profile={},
    )


def _median(values: pl.Series) -> float:
    data: list[float] = values.drop_nulls().drop_nans().to_list()
    return statistics.median(data) if data else float("nan")


@method("runs.footprint", FootprintParams, FootprintView)
def footprint(p: FootprintParams) -> FootprintView:
    root, _ = _locate(Path(p.path))
    dest = folder(root, p.run_id) / "output"
    file = next(iter(sorted(dest.glob("fluxes.*"))), None)
    if file is None:
        return _none("The output has no flux table.")
    frame = pl.read_parquet(file) if file.suffix == ".parquet" else pl.read_csv(file)
    needed = ["period_start", "wind_dir", "footprint_peak", "footprint_model"] + [
        f"footprint_x{s}" for s in SHARES
    ]
    if any(name not in frame.columns for name in needed):
        return _none("This output was made without footprint columns.")
    total = frame.height
    models = {
        str(name): int(n)
        for name, n in frame.filter(pl.col("footprint_model").is_not_null())
        .group_by("footprint_model")
        .len()
        .iter_rows()
        if name and name != "none"
    }
    valid = frame.filter(
        pl.col("footprint_x80").is_finite()
        & pl.col("footprint_x90").is_finite()
        & pl.col("footprint_x50").is_finite()
        & pl.col("footprint_peak").is_finite()
        & pl.col("wind_dir").is_finite()
        & (pl.col("footprint_model") != "none")
    ).with_columns(pl.col("period_start").cast(pl.String).str.slice(0, 7).alias("month"))
    months = sorted(valid["month"].unique().to_list())
    if p.month:
        valid = valid.filter(pl.col("month") == p.month)
    if not valid.height:
        return _none(
            "No period has a footprint: switch a footprint model on in the processing "
            "settings and update the output.",
            periods=total,
            months=months,
            models=models,
        )
    binned = valid.with_columns(
        ((pl.col("wind_dir") % 360.0) // SECTOR_DEG).cast(pl.Int32).alias("sector")
    )
    sectors = [
        FootprintSector(
            from_deg=int(key[0]) * SECTOR_DEG,
            to_deg=(int(key[0]) + 1) * SECTOR_DEG,
            periods=group.height,
            peak=_median(group["footprint_peak"]),
            x50=_median(group["footprint_x50"]),
            x80=_median(group["footprint_x80"]),
            x90=_median(group["footprint_x90"]),
        )
        for key, group in sorted(binned.partition_by("sector", as_dict=True).items())
    ]
    return FootprintView(
        available=True,
        reason=None,
        periods=total,
        used=valid.height,
        months=months,
        models=models,
        sectors=sectors,
        peak=_median(valid["footprint_peak"]),
        profile={str(s): _median(valid[f"footprint_x{s}"]) for s in SHARES},
    )
