# SPDX-License-Identifier: AGPL-3.0-or-later
"""The footprint of a run, by wind direction, from the distances its output records."""

from datetime import datetime

import polars as pl

from vortice_ui_engine import footprint

RUN = "0123456789abcdef0123456789abcdef"


def run_with(tmp_path, rows):
    (tmp_path / "station.toml").write_text('kind = "station"\n')
    out = tmp_path / "runs" / RUN / "output"
    out.mkdir(parents=True)
    names = ["period_start", "wind_dir", "footprint_peak", "footprint_model"] + [
        f"footprint_x{s}" for s in footprint.SHARES
    ]
    pl.DataFrame(rows, schema=names, orient="row").write_parquet(out / "fluxes.parquet")
    return footprint.FootprintParams(path=str(tmp_path), run_id=RUN)


def row(day, wind, peak, scale, model="kljun_04"):
    return [
        datetime(2025, 1, day, 12),
        wind,
        peak,
        model,
        *[scale * s / 10 for s in footprint.SHARES],
    ]


def test_periods_are_grouped_by_the_sector_the_wind_comes_from(tmp_path):
    view = footprint.footprint(
        run_with(
            tmp_path,
            [row(1, 91.0, 20.0, 10), row(2, 95.0, 30.0, 20), row(3, 271.0, 40.0, 30)],
        )
    )
    assert view.available and view.used == 3
    east, west = view.sectors
    assert (east.from_deg, east.to_deg, east.periods) == (90, 100, 2)
    assert east.x80 == 120.0 and east.x50 == 75.0
    assert east.peak == 25.0
    assert (west.from_deg, west.periods) == (270, 1)
    assert view.profile["50"] == 100.0 and view.months == ["2025-01"]


def test_periods_without_a_footprint_are_left_out_and_counted(tmp_path):
    nan = float("nan")
    params = run_with(
        tmp_path,
        [row(1, 91.0, 20.0, 10), row(2, 91.0, nan, nan), row(3, 91.0, 20.0, 10, model="none")],
    )
    view = footprint.footprint(params)
    assert (view.periods, view.used) == (3, 1)
    assert view.models == {"kljun_04": 2}


def test_an_output_without_footprints_says_how_to_get_them(tmp_path):
    view = footprint.footprint(run_with(tmp_path, [row(1, 91.0, 20.0, 10, model="none")]))
    assert not view.available and "footprint model" in (view.reason or "")
