# SPDX-License-Identifier: AGPL-3.0-or-later
"""The contract: every method's params and result, and every notification's params,
as one JSON Schema.

    python -m vortice_ui_engine.contract > contract.json

`scripts/gen-contract.mjs` turns it into the webview's TypeScript types; CI fails
when the committed types differ from the engine's models.
"""

from __future__ import annotations

import json
import sys
from typing import Any

from pydantic.json_schema import models_json_schema

from . import (  # noqa: F401  (register their methods)
    ancillary,
    canopy,
    columns,
    configuration,
    files,
    footprint,
    imports,
    jobs,
    project,
    runs,
    series,
    setup,
    streams,
)
from .methods import METHODS, NOTIFICATIONS


def _object(title: str, props: dict[str, Any]) -> dict[str, Any]:
    return {
        "title": title,
        "type": "object",
        "properties": props,
        "required": sorted(props),
        "additionalProperties": False,
    }


def contract() -> dict[str, Any]:
    models = {m for meth in METHODS.values() for m in (meth.params, meth.result)}
    models |= set(NOTIFICATIONS.values())
    keys, schema = models_json_schema(
        [(m, "serialization") for m in sorted(models, key=lambda m: m.__name__)],
        ref_template="#/$defs/{model}",
    )
    methods = {
        name: {
            "type": "object",
            "properties": {
                "params": keys[(meth.params, "serialization")],
                "result": keys[(meth.result, "serialization")],
            },
            "required": ["params", "result"],
            "additionalProperties": False,
        }
        for name, meth in sorted(METHODS.items())
    }
    notifications = {
        name: keys[(model, "serialization")] for name, model in sorted(NOTIFICATIONS.items())
    }
    defs = schema.get("$defs", {})
    defs["Methods"] = _object("Methods", methods)
    defs["Notifications"] = _object("Notifications", notifications)
    return {
        **_object(
            "Contract",
            {
                "methods": {"$ref": "#/$defs/Methods"},
                "notifications": {"$ref": "#/$defs/Notifications"},
            },
        ),
        "$defs": defs,
    }


if __name__ == "__main__":
    json.dump(contract(), sys.stdout, indent=1, sort_keys=True)
    sys.stdout.write("\n")
