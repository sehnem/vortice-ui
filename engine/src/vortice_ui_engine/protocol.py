# SPDX-License-Identifier: LicenseRef-Proprietary
"""Frames on the sidecar's stdio.

Each frame is a 4-byte big-endian payload length, one kind byte, then the payload:
``J`` for a JSON-RPC 2.0 message (UTF-8), ``B`` for a binary payload (Arrow IPC)
that a JSON message refers to by id. Length-prefixed frames keep binary data out of
JSON and never depend on line endings.
"""

from __future__ import annotations

import json
import struct
import threading
from typing import Any, BinaryIO

HEADER = struct.Struct(">IB")
JSON = ord("J")
BINARY = ord("B")
MAX_FRAME = 1 << 31


class ProtocolError(Exception):
    """A malformed frame: the stream cannot be trusted any further."""


def read_frame(stream: BinaryIO) -> tuple[int, bytes] | None:
    """The next frame, or None at a clean end of the stream."""
    head = stream.read(HEADER.size)
    if not head:
        return None
    if len(head) < HEADER.size:
        raise ProtocolError("the stream ended inside a frame header")
    size, kind = HEADER.unpack(head)
    if kind not in (JSON, BINARY):
        raise ProtocolError(f"unknown frame kind {kind:#x}")
    if size > MAX_FRAME:
        raise ProtocolError(f"frame of {size} bytes exceeds the limit")
    payload = stream.read(size)
    if len(payload) < size:
        raise ProtocolError("the stream ended inside a frame")
    return kind, payload


class Writer:
    """Writes whole frames; safe to share between threads (job events, responses)."""

    def __init__(self, stream: BinaryIO) -> None:
        self._stream = stream
        self._lock = threading.Lock()

    def frame(self, kind: int, payload: bytes) -> None:
        with self._lock:
            self._stream.write(HEADER.pack(len(payload), kind) + payload)
            self._stream.flush()

    def message(self, msg: dict[str, Any]) -> None:
        self.frame(JSON, json.dumps(msg, separators=(",", ":"), default=str).encode())
