# SPDX-License-Identifier: AGPL-3.0-or-later
"""Bounded, resumable source-column review. Never decodes an entire data file.

Each request reads at most 20 headers/previews. A separate fingerprinted cache
does not contend with the project's full-data index or modify source files.
"""

from __future__ import annotations

import hashlib
import json
import threading
import time
from collections import OrderedDict
from dataclasses import dataclass
from pathlib import Path
from uuid import uuid4

import vortice
from pydantic import BaseModel, Field
from vortice.config.station import Stream

from .configuration import atomic_json, digest
from .files import resolve_stream
from .methods import method
from .project import APP_DIR, _discover, _locate
from .streams import StreamRef


class ColumnReviewParams(StreamRef):
    version: str
    offset: int = Field(0, ge=0)
    limit: int = Field(20, ge=1, le=20)
    review_id: str | None = None


class HeaderColumn(BaseModel):
    name: str
    unit: str | None = None
    source: str | None = None


class ColumnHeader(BaseModel):
    path: str
    columns: list[HeaderColumn] = []
    error: str | None = None


class ColumnReview(BaseModel):
    review_id: str
    total: int
    next_offset: int
    missing: list[str]
    headers: list[ColumnHeader]


@dataclass
class _Snapshot:
    key: tuple[str, str, str]
    stream: Stream
    reader: str
    paths: list[Path]
    missing: list[str]
    station_stat: tuple[int, int]
    touched: float


_snapshots: OrderedDict[str, _Snapshot] = OrderedDict()
_lock = threading.Lock()


def _stat(path: Path) -> tuple[int, int]:
    stat = path.stat()
    return stat.st_size, stat.st_mtime_ns


def _snapshot(p: ColumnReviewParams, root: Path, station: Path) -> tuple[str, _Snapshot]:
    key = (str(root), p.stream_id, p.version)
    with _lock:
        if p.review_id:
            snapshot = _snapshots.get(p.review_id)
            if snapshot is None or snapshot.key != key:
                raise ValueError("Header review expired. Review headers again.")
            if snapshot.station_stat != _stat(station):
                raise ValueError("Station changed. Reload the column mapping page.")
            snapshot.touched = time.monotonic()
            _snapshots.move_to_end(p.review_id)
            return p.review_id, snapshot
    before = _stat(station)
    if digest(station) != p.version:
        raise ValueError("Station changed. Reload the column mapping page.")
    stream = resolve_stream(p.path, p.stream_id)
    assert stream is not None
    paths, missing = _discover(stream, station.parent)
    if before != _stat(station):
        raise ValueError("Station changed during discovery. Reload column mapping.")
    # Source paths do not affect decoding; exclude them from each file's cache key.
    reader = stream.model_dump_json(exclude={"files", "paths", "pattern", "id"})
    snapshot = _Snapshot(key, stream, reader, paths, missing, before, time.monotonic())
    ident = uuid4().hex
    with _lock:
        for old_id, old in list(_snapshots.items()):
            if time.monotonic() - old.touched > 600:
                _snapshots.pop(old_id)
        while len(_snapshots) >= 4:
            _snapshots.popitem(last=False)
        _snapshots[ident] = snapshot
    return ident, snapshot


def _fingerprint(path: Path, reader: str) -> str:
    stat = path.stat()
    return hashlib.sha256(
        json.dumps([1, str(path), stat.st_size, stat.st_mtime_ns, reader]).encode()
    ).hexdigest()


@method("columns.review", ColumnReviewParams, ColumnReview)
def review(p: ColumnReviewParams) -> ColumnReview:
    root, station = _locate(Path(p.path))
    ident, snapshot = _snapshot(p, root, station)
    stream, paths, reader = snapshot.stream, snapshot.paths, snapshot.reader
    headers = []
    for path in paths[p.offset : p.offset + p.limit]:
        try:
            fingerprint = _fingerprint(path, reader)
            cache = root / APP_DIR / "column-headers" / f"{fingerprint}.json"
            if cache.is_file():
                header = ColumnHeader.model_validate_json(cache.read_text())
            else:
                # The public reader confirms format from bytes and applies the
                # same column names/timestamp rules used during processing.
                sample = vortice.preview_stream(path, stream, rows=1)
                if sample.issues or sample.frame is None:
                    raise ValueError("; ".join(i.message for i in sample.issues) or "No columns")
                table = "biomet" if stream.format == "ghg_biomet" else "data"
                facts = vortice.read_facts(path, table=table)
                variables = {
                    f.key.removeprefix("column.").removesuffix(".variable"): str(f.value)
                    for f in facts
                    if f.key.startswith("column.") and f.key.endswith(".variable")
                }
                units = {}
                for fact in facts:
                    if fact.key.startswith("column.") and fact.key.endswith(".unit_in"):
                        key = fact.key.removeprefix("column.").removesuffix(".unit_in")
                        units[variables.get(key, key)] = (str(fact.value), fact.source)
                header = ColumnHeader(
                    path=str(path),
                    columns=[
                        HeaderColumn(
                            name=name,
                            unit=units[name][0] if name in units else None,
                            source=units[name][1] if name in units else None,
                        )
                        for name in sample.frame.columns
                    ],
                )
                if _fingerprint(path, reader) != fingerprint:
                    raise ValueError("File changed during header review; review it again")
                atomic_json(cache, header.model_dump())
            if _fingerprint(path, reader) != fingerprint:
                raise ValueError("File changed during header review; review it again")
            headers.append(header)
        except Exception as e:
            # A broken file remains visible and prevents consensus autofill.
            headers.append(ColumnHeader(path=str(path), error=str(e)))
    if snapshot.station_stat != _stat(station):
        raise ValueError("Station changed during header review. Reload column mapping.")
    return ColumnReview(
        review_id=ident,
        total=len(paths),
        next_offset=min(p.offset + p.limit, len(paths)),
        missing=snapshot.missing,
        headers=headers,
    )
