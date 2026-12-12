# SPDX-License-Identifier: AGPL-3.0-or-later
"""Factory-method compatibility and preservation of saved analyst choices."""

import tomllib

from vortice.config.processing import Processing

from vortice_ui_engine.configuration import ConfigRef, CreateVariant, create_variant, load
from vortice_ui_engine.project import CreateParams, ProjectParams, create, open_project


def read(path):
    return Processing.model_validate(tomllib.loads(path.read_text()))


def test_new_sites_and_blank_variants_share_factory_methods(tmp_path):
    root = tmp_path / "site"
    create(CreateParams(path=str(root), name="Factory defaults"))
    original = root / "processing/default.toml"
    baseline = read(original)
    assert baseline.processing.wpl == "point_by_point"
    create_variant(CreateVariant(path=str(root), name="fresh"))
    assert read(root / "processing/fresh.toml") == baseline


def test_factory_methods_and_active_thresholds_match_the_reviewed_reference(tmp_path):
    root = tmp_path / "site"
    create(CreateParams(path=str(root), name="Method comparison"))
    model = read(root / "processing/default.toml")
    processing = model.processing
    assert (processing.averaging, processing.max_missing_pct, processing.missing_samples) == (
        "30 min",
        10.0,
        "records",
    )
    assert processing.rotation.method == "double"
    assert processing.detrending.method == "block_average"
    assert (processing.timelag.method, processing.timelag.fallback) == ("covariance_max", "nominal")
    assert processing.sonic.model_dump() == {
        "cross_wind": "auto",
        "angle_of_attack": "none",
        "humidity": "van_dijk_04",
    }
    assert processing.wpl == "point_by_point"
    assert processing.footprint.model == "kljun_04"
    assert processing.storage.method == "single_point"
    assert processing.random_uncertainty.method == "none"
    assert model.spectral.high_frequency == "moncrieff_97"
    assert model.spectral.low_frequency == "analytic"
    assert model.spectral.correct_ghg_block_average is False
    assert model.spectral.correct_ghg_zero_order_hold is False
    assert model.qc.scheme == "mauder_foken_04"
    assert model.qc.detection_limit.enabled is False
    tests = model.qc.tests.model_dump()
    assert {name for name, value in tests.items() if value["enabled"]} == {
        "absolute_limits",
        "spikes",
        "amplitude_resolution",
        "dropouts",
        "skewness_kurtosis",
    }
    assert tests["absolute_limits"] == {
        "enabled": True,
        "filter": True,
        "u": {"max": 30.0},
        "w": {"max": 5.0},
        "ts": {"min": -40.0, "max": 50.0},
        "co2": {"min": 200.0, "max": 900.0},
        "h2o": {"min": 0.0, "max": 40.0},
        "ch4": {"min": 0.17, "max": 1000.0},
        "n2o": {"min": 0.032, "max": 1000.0},
    }
    assert tests["spikes"] == {
        "enabled": True,
        "filter": True,
        "method": "vickers_mahrt_97",
        "mad_threshold": 7.0,
        "max_consecutive": 3,
        "hard_flag_pct": 1.0,
        "threshold_sd": {"default": 3.5, "w": 5.0, "co2": 3.5, "h2o": 3.5, "ch4": 8.0, "n2o": 8.0},
    }
    assert tests["amplitude_resolution"] == {
        "enabled": True,
        "range_sd": 7.0,
        "bins": 100,
        "hard_flag_empty_bins_pct": 70.0,
    }
    assert tests["dropouts"] == {
        "enabled": True,
        "extreme_bins_pct": 10.0,
        "hard_flag_central_pct": 10.0,
        "hard_flag_extreme_pct": 6.0,
    }
    assert tests["skewness_kurtosis"] == {
        "enabled": True,
        "hard": {
            "skewness_min": -2.0,
            "skewness_max": 2.0,
            "kurtosis_min": 1.0,
            "kurtosis_max": 8.0,
        },
        "soft": {
            "skewness_min": -1.0,
            "skewness_max": 1.0,
            "kurtosis_min": 2.0,
            "kurtosis_max": 5.0,
        },
    }


def test_opening_and_copying_saved_variants_preserves_all_existing_choices(tmp_path):
    root = tmp_path / "site"
    create(CreateParams(path=str(root), name="Saved choices"))
    existing = root / "processing/default.toml"
    # An older file that relies on library defaults must keep that meaning too.
    text = 'schema_version = 1\nkind = "processing"\nstation = "../station.toml"\n'
    existing.write_text(text)
    before = read(existing)
    assert before.processing.wpl == "none"
    open_project(ProjectParams(path=str(root)))
    loaded = load(ConfigRef(path=str(root), kind="processing"))
    copied = create_variant(CreateVariant(path=str(root), name="copy", source="default"))
    assert loaded.values == copied.values == before.model_dump(mode="json", by_alias=True)
    assert existing.read_text() == text
    assert (root / "processing/copy.toml").read_text() == text
