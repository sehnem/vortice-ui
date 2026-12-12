# SPDX-License-Identifier: AGPL-3.0-or-later
"""Explicit factory methods for newly created desktop configurations."""

import tomlkit
from vortice.config.fmt import fmt
from vortice.config.processing import Processing


def new_processing_text(station: str) -> str:
    """Freeze the reviewed methods without changing the library or saved projects."""
    # Source and method-code mappings are recorded in qa/PROCESSING_DEFAULTS.md.
    profile = Processing.model_validate(
        {
            "station": station,
            "processing": {
                "averaging": "30 min",
                "max_missing_pct": 10.0,
                "missing_samples": "records",
                "rotation": {"method": "double"},
                "detrending": {"method": "block_average"},
                "timelag": {"method": "covariance_max", "fallback": "nominal"},
                "sonic": {
                    "cross_wind": "auto",
                    "angle_of_attack": "none",
                    "humidity": "van_dijk_04",
                },
                "wpl": "point_by_point",
                "footprint": {"model": "kljun_04"},
                "random_uncertainty": {"method": "none"},
                "storage": {"method": "single_point"},
            },
            "qc": {
                "scheme": "mauder_foken_04",
                "tests": {
                    "absolute_limits": {"enabled": True, "filter": True},
                    "spikes": {"enabled": True, "method": "vickers_mahrt_97", "filter": True},
                    "amplitude_resolution": {"enabled": True},
                    "dropouts": {"enabled": True},
                    "skewness_kurtosis": {"enabled": True},
                    "discontinuities": {"enabled": False},
                    "timelag": {"enabled": False},
                    "attack_angle": {"enabled": False},
                    "non_steady_wind": {"enabled": False},
                    "kurtosis_index": {"enabled": False},
                    "longest_gap": {"enabled": False},
                    "repeated_values": {"enabled": False},
                },
                "detection_limit": {"enabled": False},
            },
            "spectral": {
                "high_frequency": "moncrieff_97",
                "low_frequency": "analytic",
                # The reference engine disables these despite the GUI's saved switches.
                "correct_ghg_block_average": False,
                "correct_ghg_zero_order_hold": False,
            },
        }
    )
    values = profile.model_dump(mode="json", by_alias=True, exclude_none=True)
    return "# Factory methods; reviewed 2026-12-09.\n" + fmt(tomlkit.dumps(values))
