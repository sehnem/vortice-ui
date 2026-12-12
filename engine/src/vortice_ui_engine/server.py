# SPDX-License-Identifier: AGPL-3.0-or-later
"""The JSON-RPC 2.0 loop: read a request frame, call its method, write the response."""

from __future__ import annotations

import json
import traceback
from concurrent.futures import ThreadPoolExecutor
from typing import Any, BinaryIO

from pydantic import ValidationError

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
from .methods import METHODS, set_sender
from .protocol import JSON, ProtocolError, Writer, read_frame

PARSE_ERROR = -32700
INVALID_REQUEST = -32600
METHOD_NOT_FOUND = -32601
INVALID_PARAMS = -32602
INTERNAL_ERROR = -32603


def _error(id_: Any, code: int, message: str, data: Any = None) -> dict[str, Any]:
    err: dict[str, Any] = {"code": code, "message": message}
    if data is not None:
        err["data"] = data
    return {"jsonrpc": "2.0", "id": id_, "error": err}


def handle(msg: Any) -> dict[str, Any] | None:
    """The response to one message (None for a notification)."""
    if not isinstance(msg, dict) or msg.get("jsonrpc") != "2.0" or "method" not in msg:
        return _error(None, INVALID_REQUEST, "not a JSON-RPC 2.0 request")
    id_ = msg.get("id")
    m = METHODS.get(msg["method"])
    if m is None:
        return _error(id_, METHOD_NOT_FOUND, f"no method {msg['method']!r}")
    try:
        params = m.params.model_validate(msg.get("params") or {})
    except ValidationError as e:
        return _error(id_, INVALID_PARAMS, "invalid params", e.errors(include_url=False))
    try:
        result = m.call(params)
    except Exception as e:
        return _error(id_, INTERNAL_ERROR, str(e) or type(e).__name__, traceback.format_exc())
    if id_ is None:
        return None
    return {"jsonrpc": "2.0", "id": id_, "result": result.model_dump(mode="json")}


def serve(inp: BinaryIO, out: BinaryIO, workers: int = 8) -> None:
    """Answer requests until the input ends. Requests run concurrently, so a slow one
    (reading a large file) never holds up the others; responses carry their id."""
    writer = Writer(out)
    set_sender(writer.message)

    def answer(msg: Any) -> None:
        response = handle(msg)
        if response is not None:
            writer.message(response)

    with ThreadPoolExecutor(max_workers=workers, thread_name_prefix="engine") as pool:
        while True:
            try:
                frame = read_frame(inp)
            except ProtocolError as e:
                writer.message(_error(None, PARSE_ERROR, str(e)))
                return
            if frame is None:
                return
            kind, payload = frame
            if kind != JSON:
                writer.message(_error(None, INVALID_REQUEST, "a binary frame without a request"))
                continue
            try:
                msg = json.loads(payload)
            except ValueError as e:
                writer.message(_error(None, PARSE_ERROR, f"invalid JSON: {e}"))
                continue
            pool.submit(answer, msg)
