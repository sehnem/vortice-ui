# SPDX-License-Identifier: AGPL-3.0-or-later
"""The crop canopy preview and its method choice."""

from test_configuration import configured  # noqa: F401

from vortice_ui_engine import canopy
from vortice_ui_engine.configuration import ConfigRef, load


def station(**plantings):
    return {
        "site": {"name": "T", "latitude_deg": 0, "longitude_deg": 0, "altitude_m": 0},
        "crops": {"soy": {"name": "Soybean"}},
        "plantings": [
            {
                "id": "soy",
                "crop": "soy",
                "planted": "2025-01-01",
                "harvested": "2025-04-01",
                "heights": [{"at": "2025-02-01", "height_m": 0.62}],
                **plantings,
            }
        ],
        "log": [{"at": "2024-01-01", "event": "installation"}],
    }


def preview(**values):
    return canopy.preview(canopy.CanopyDraft(station_values=station(**values)))


def test_preview_runs_the_processing_model():
    curve = {s.at: s for s in preview().curve}
    assert curve["2025-02-01T00:00:00"].height == 0.62
    assert curve["2025-02-01T00:00:00"].planting == "soy"
    assert curve["2025-04-01T00:00:01"].origin == "bare"
    assert curve["2025-04-01T00:00:01"].height == 0


def test_preview_leaves_a_gap_for_a_crop_without_heights_and_explains_bad_drafts():
    curve = preview(heights=[]).curve
    assert any(s.height is None and s.origin == "missing" for s in curve)
    bad = preview(harvested="2024-01-01")
    assert bad.curve == [] and "after `planted`" in bad.note


def test_the_method_is_read_and_saved_per_variant(configured):  # noqa: F811
    path = str(configured)
    ref = canopy.CanopyRef(path=path, variant="default")
    before = canopy.choice(ref)
    after = canopy.set_choice(
        canopy.SetCanopyMethod(
            path=path,
            variant="default",
            version=before.version,
            station_version=load(ConfigRef(path=path, kind="station")).version,
            method="pchip",
        )
    )
    assert after.method == "pchip" and canopy.choice(ref).method == "pchip"
