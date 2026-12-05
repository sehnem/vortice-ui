# SPDX-License-Identifier: AGPL-3.0-or-later
"""The contract: every method's params and result as one JSON Schema.

    python -m vortice_ui_engine.contract > contract.json

`scripts/gen-contract.mjs` turns it into the webview's TypeScript types; CI fails
when the committed types differ from the engine's models.
"""

from __future__ import annotations

import json
import sys
from typing import Any

from pydantic.json_schema import models_json_schema

from . import files  # noqa: F401  (registers its methods)
from .methods import METHODS


def contract() -> dict[str, Any]:
    models = {m for meth in METHODS.values() for m in (meth.params, meth.result)}
    keys, schema = models_json_schema(
        [(m, "serialization") for m in sorted(models, key=lambda m: m.__name__)],
        ref_template="#/$defs/{model}",
    )
    props = {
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
    return {
        "title": "Methods",
        "type": "object",
        "properties": props,
        "required": sorted(props),
        "additionalProperties": False,
        "$defs": schema.get("$defs", {}),
    }


if __name__ == "__main__":
    json.dump(contract(), sys.stdout, indent=1, sort_keys=True)
    sys.stdout.write("\n")
