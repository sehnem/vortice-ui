# SPDX-License-Identifier: AGPL-3.0-or-later
"""The variables and values of a run's flux table, as the charts read them."""

import json
from datetime import datetime, timedelta

import polars as pl
import pytest

from vortice_ui_engine import series

RUN = "0123456789abcdef0123456789abcdef"


@pytest.fixture
def run(tmp_path):
    (tmp_path / "station.toml").write_text('kind = "station"\n')
    out = tmp_path / "runs" / RUN / "output"
    out.mkdir(parents=True)
    start = datetime(2025, 1, 15, 0, 0)
    n = 6
    frame = pl.DataFrame(
        {
            "period_start": [start + timedelta(minutes=30 * i) for i in range(n)],
            "period_end": [start + timedelta(minutes=30 * (i + 1)) for i in range(n)],
            "system": ["ec"] * 4 + ["ec2"] * 2,
            "h": [10.0, None, float("nan"), 30.0, 5.0, 6.0],
            "qc_h": [0, 1, 2, 0, 0, 0],
            "tau": [0.1] * n,
            "qc_tau": [0] * n,
            "ustar": [0.2, 0.3, 0.4, 0.5, 0.6, 0.7],
            "CO2_flux": [-1.0, -2.0, -3.0, -4.0, -5.0, -6.0],
            "qc_CO2_flux": [0] * n,
            "air_temperature": [290.0 + i for i in range(n)],
            "footprint_peak": [10.0] * n,
            "rand_err_h": pl.Series([None] * n, dtype=pl.Null),
            "footprint_model": ["kljun_04"] * n,
        }
    )
    frame.write_parquet(out / "fluxes.parquet")
    (out / "columns.json").write_text(
        json.dumps(
            [
                {"name": "h", "table": "fluxes", "unit": "W m-2", "description": "Sensible heat."},
                {"name": "ustar", "table": "fluxes", "unit": "m s-1", "description": "u*."},
            ]
        )
    )
    return series.SeriesParams(path=str(tmp_path), run_id=RUN, columns=["h"])


def test_variables_carry_unit_group_and_their_quality_flag(run):
    view = series.variables(run)
    by_name = {v.name: v for v in view.variables}
    assert view.available and view.systems == ["ec", "ec2"] and view.total == 6
    assert view.step_seconds == 1800
    assert (view.start, view.end) == ("2025-01-15 00:00:00", "2025-01-15 02:30:00")
    assert by_name["h"].unit == "W m-2" and by_name["h"].qc == "qc_h"
    assert by_name["h"].valid == 4  # a missing value and a NaN do not count
    assert by_name["ustar"].qc == "qc_tau" and by_name["ustar"].group == "Turbulence and wind"
    assert by_name["CO2_flux"].group == "Fluxes" and by_name["CO2_flux"].qc == "qc_CO2_flux"
    assert by_name["air_temperature"].group == "Meteorology"
    assert by_name["footprint_peak"].group == "Footprint"


def test_flags_text_and_columns_without_values_are_not_variables(run):
    names = {v.name for v in series.variables(run).variables}
    assert not names & {"qc_h", "rand_err_h", "footprint_model", "period_start", "system"}


def test_groups_follow_a_fixed_order_and_list_only_those_present(run):
    view = series.variables(run)
    assert view.groups == ["Fluxes", "Turbulence and wind", "Meteorology", "Footprint"]
    assert [v.group for v in view.variables] == sorted(
        (v.group for v in view.variables), key=series.GROUPS.index
    )


def test_series_returns_the_recorded_clock_and_missing_values_as_none(run):
    run.columns = ["h", "qc_h"]
    data = series.series(run)
    assert data.times == sorted(data.times) and len(data.times) == 6
    assert data.values["h"] == [10.0, None, None, 30.0, 5.0, 6.0]
    assert data.values["qc_h"] == [0.0, 1.0, 2.0, 0.0, 0.0, 0.0]
    assert (data.total, data.stride) == (6, 1)


def test_a_clock_is_not_converted_to_any_zone(run):
    data = series.series(run)
    epoch = (datetime(2025, 1, 15) - datetime(1970, 1, 1)).total_seconds()
    assert data.times[0] == epoch


def test_one_system_is_selected(run):
    run.system = "ec2"
    assert series.series(run).values["h"] == [5.0, 6.0]


def test_a_long_series_is_thinned_and_says_so(run, monkeypatch):
    monkeypatch.setattr(series, "MAX_POINTS", 2)
    data = series.series(run)
    assert data.stride == 3 and len(data.times) == 2 and data.total == 6


def test_an_unknown_column_is_refused(run):
    run.columns = ["nope"]
    with pytest.raises(ValueError, match="Unknown output column"):
        series.series(run)


def test_a_run_without_a_flux_table_has_nothing_to_chart(tmp_path):
    (tmp_path / "station.toml").write_text('kind = "station"\n')
    (tmp_path / "runs" / RUN / "output").mkdir(parents=True)
    view = series.variables(series.SeriesParams(path=str(tmp_path), run_id=RUN, columns=["h"]))
    assert not view.available and view.variables == []
