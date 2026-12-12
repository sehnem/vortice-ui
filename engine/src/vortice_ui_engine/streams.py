# SPDX-License-Identifier: AGPL-3.0-or-later
"""Station stream editing, bounded reader previews and optimistic saves (UI-M1)."""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
from uuid import uuid4

import vortice
from pydantic import BaseModel, Field
from vortice.config.station import Stream
from vortice.io.facts import sniff
from vortice.io.timing import interval_us

from . import jobs
from .clock import validate_zone
from .files import resolve_stream
from .methods import method
from .project import APP_DIR, _discover, _locate, scan_files


def _digest(station: Path) -> str:
    return hashlib.sha256(station.read_bytes()).hexdigest()


class StreamRef(BaseModel):
    path: str
    stream_id: str


class StreamConfig(BaseModel):
    station_hash: str
    stream: Stream


class SampleParams(BaseModel):
    path: str
    station_hash: str
    stream: Stream
    sample: str | None = None
    rows: int = Field(20, ge=1, le=200)


class SampleIssue(BaseModel):
    record: int
    column: str | None
    raw: str
    message: str


class Sample(BaseModel):
    path: str
    format_actual: str
    columns: list[str]
    types: list[str]
    records: list[list[str | None]]
    raw_lines: list[str]
    issues: list[SampleIssue]
    token: str | None


class SaveParams(SampleParams):
    token: str
    create: bool = False
    confirmed: bool


class DetectParams(BaseModel):
    path: str


class Detected(BaseModel):
    format: str


@method("streams.detect", DetectParams, Detected)
def detect(p: DetectParams) -> Detected:
    return Detected(format=sniff(Path(p.path).expanduser()))


@method("streams.get", StreamRef, StreamConfig)
def get(p: StreamRef) -> StreamConfig:
    _, station = _locate(Path(p.path))
    stream = resolve_stream(p.path, p.stream_id)
    assert stream is not None
    return StreamConfig(station_hash=_digest(station), stream=stream)


class StationVersion(BaseModel):
    station_hash: str


@method("streams.version", DetectParams, StationVersion)
def version(p: DetectParams) -> StationVersion:
    _, station = _locate(Path(p.path))
    return StationVersion(station_hash=_digest(station))


def _sample_path(stream: Stream, base: Path, sample: str | None) -> Path:
    def resolve(name: str) -> Path:
        p = Path(name).expanduser()
        return p.resolve() if p.is_absolute() else (base / p).resolve()

    explicit = [resolve(f) for f in stream.files]
    if sample:
        chosen = resolve(sample)
        if explicit and chosen in explicit:
            return chosen
        for name in stream.paths:
            root = resolve(name)
            if not stream.pattern and root == chosen:
                return chosen
            if (
                stream.pattern
                and chosen.is_relative_to(root)
                and chosen.relative_to(root).match(stream.pattern)
            ):
                return chosen
        raise ValueError("The sample file must belong to the stream's sources")
    if explicit:
        found = next((p for p in explicit if p.is_file()), None)
        if found:
            return found
    for name in stream.paths:
        root = resolve(name)
        if stream.pattern and root.is_dir():
            found = next(
                (
                    p
                    for p in root.glob(stream.pattern)
                    if p.is_file()
                    and not any(part.startswith(".") for part in p.relative_to(root).parts)
                ),
                None,
            )
            if found:
                return found.resolve()
        elif root.is_file():
            return root
    raise ValueError("No existing data file matches these sources")


def _token(p: SampleParams, path: Path) -> str:
    st = path.stat()
    text = json.dumps(
        [p.station_hash, p.stream.model_dump(), str(path), st.st_size, st.st_mtime_ns, p.rows],
        sort_keys=True,
    )
    return hashlib.sha256(text.encode()).hexdigest()


@method("streams.preview", SampleParams, Sample)
def preview(p: SampleParams) -> Sample:
    _, station = _locate(Path(p.path))
    if _digest(station) != p.station_hash:
        raise ValueError("Station changed in another editor. Reopen the stream editor.")
    if p.stream.sampling and interval_us(p.stream.sampling) <= 0:
        raise ValueError("Sampling must be positive")
    path = _sample_path(p.stream, station.parent, p.sample)
    token = _token(p, path)
    sample = vortice.preview_stream(path, p.stream, rows=p.rows)
    if _token(p, path) != token:
        raise ValueError("Source changed during preview. Preview it again.")
    frame = sample.frame
    return Sample(
        path=str(path),
        format_actual=sample.format_actual,
        columns=frame.columns if frame is not None else [],
        types=[str(t) for t in frame.schema.values()] if frame is not None else [],
        records=[
            [None if value is None else str(value) for value in row] for row in frame.iter_rows()
        ]
        if frame is not None
        else [],
        raw_lines=list(sample.raw_lines),
        issues=[
            SampleIssue(record=i.record, column=i.column, raw=i.raw, message=i.message)
            for i in sample.issues
        ],
        token=token if not sample.issues else None,
    )


@method("streams.save", SaveParams, jobs.Job)
def save(p: SaveParams) -> jobs.Job:
    root, station = _locate(Path(p.path))
    if not p.confirmed:
        raise ValueError("Confirm the preview and reader settings before saving")
    validate_zone(p.stream.timestamp.timezone)
    if interval_us(p.stream.sampling) <= 0:
        raise ValueError("Sampling must be positive")
    result = preview(p)
    if not result.token or result.token != p.token:
        raise ValueError("Preview is stale or has parse errors. Preview these settings again.")

    def work(ctx: jobs.Context) -> None:
        if ctx.cancel.cancelled:
            return
        current = vortice.station.load(station)
        if _digest(station) != p.station_hash:
            raise ValueError("Station changed before save. Reopen the stream editor.")
        edited = current.add_streams([p.stream]) if p.create else current.update_stream(p.stream)
        folder = root / APP_DIR / "stream-edits"
        folder.mkdir(parents=True, exist_ok=True)
        ticket = folder / f"{uuid4().hex}.json"
        candidate = ticket.with_suffix(".toml")
        edited.write(candidate)
        old_stream = next((s for s in current.station.streams if s.id == p.stream.id), None)
        receipt = {
            "before": p.station_hash,
            "after": _digest(candidate),
            "stream": p.stream.id,
            "status": "prepared",
            "before_stream": old_stream.model_dump() if old_stream else None,
            "after_stream": p.stream.model_dump(),
        }

        def record() -> None:
            tmp = ticket.with_suffix(".json.tmp")
            tmp.write_text(json.dumps(receipt), encoding="utf-8")
            os.replace(tmp, ticket)

        # This record precedes the atomic commit and remains as the edit's receipt.
        record()
        if _digest(station) != p.station_hash or _token(p, Path(result.path)) != p.token:
            raise ValueError("Station or sample changed during save. Preview again.")
        os.replace(candidate, station)
        receipt["status"] = "committed"
        record()
        scan_files(
            root, [], ctx, readers=[(f, p.stream) for f in _discover(p.stream, station.parent)[0]]
        )

    return jobs.start(f"project:{root}", work)
