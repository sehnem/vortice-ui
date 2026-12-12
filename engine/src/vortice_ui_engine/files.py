# SPDX-License-Identifier: AGPL-3.0-or-later
"""Data files: what vortice says about a file, and its columns for plotting.

Plots never receive raw records: a window with more records than twice the plot's
width is reduced to each pixel bucket's minimum and maximum (an envelope that keeps
every spike visible). Timestamps are sent as recorded, as milliseconds on a clock
without a zone; the webview shows them unconverted.
"""

from __future__ import annotations

import threading
from collections import OrderedDict
from datetime import datetime
from pathlib import Path
from typing import Literal

import polars as pl
import vortice
from pydantic import BaseModel, Field
from vortice import Inspection
from vortice.config.station import Stream

from .methods import method
from .project import _locate, _streams, reader_key

_EPOCH = datetime(1970, 1, 1)


class PathParams(BaseModel):
    path: str = Field(description="Absolute path of the file.")
    table: str = "data"
    project: str | None = None
    stream_id: str | None = None


class Fact(BaseModel):
    key: str
    value: str | float
    source: str


class Column(BaseModel):
    name: str
    unit: str | None = Field(description="The unit the file states for it, if any.")


class FileInfo(BaseModel):
    path: str
    name: str
    size_bytes: int
    format: str
    table: str = "data"
    project: str | None = None
    stream_id: str | None = None
    records: int
    first: datetime | None
    last: datetime | None
    step_s: float | None
    timestamp: str
    columns: list[Column]
    facts: list[Fact]


class _Frames:
    """The files last read, with what vortice says about them, kept while their size and
    mtime stay the same: inspecting a file reads it once, and its plots reuse the
    records. The most recent file is always kept; older ones while the total stays
    under `budget` bytes in memory."""

    def __init__(self, budget: int = 4 << 30) -> None:
        self._budget = budget
        self._frames: OrderedDict[str, tuple[tuple[int, int], pl.DataFrame, Inspection]] = (
            OrderedDict()
        )
        self._lock = threading.Lock()
        self._loading: dict[str, threading.Lock] = {}

    def get(
        self, path: Path, table: str = "data", stream: Stream | None = None
    ) -> tuple[pl.DataFrame, Inspection]:
        key = str(path) if table == "data" else f"{path}\0{table}"
        if reader_key(stream):
            key += f"\0{reader_key(stream)}"
        with self._lock:
            loading = self._loading.setdefault(key, threading.Lock())
        with loading:  # one read per file, however many requests ask for it at once
            st = path.stat()
            stamp = (st.st_size, st.st_mtime_ns)
            with self._lock:
                hit = self._frames.get(key)
                if hit is not None and hit[0] == stamp:
                    self._frames.move_to_end(key)
                    return hit[1], hit[2]
            df = vortice.read_file(path, strict=True, table=table, stream=stream)
            info = vortice.inspect(path, df, table=table, stream=stream)
            with self._lock:
                self._frames[key] = (stamp, df, info)
                self._frames.move_to_end(key)
                total = sum(f[1].estimated_size() for f in self._frames.values())
                while len(self._frames) > 1 and total > self._budget:
                    _, (_, old, _) = self._frames.popitem(last=False)
                    total -= old.estimated_size()
            return df, info


FRAMES = _Frames()


def resolve_stream(project: str | None, stream_id: str | None) -> Stream | None:
    if project is None and stream_id is None:
        return None
    if not project or not stream_id:
        raise ValueError("Both project and stream id are required")
    _, station = _locate(Path(project))
    stream = next((s for s in _streams(station)[0] if s.id == stream_id), None)
    if stream is None:
        raise ValueError(f"No stream {stream_id!r}")
    return stream


@method("files.inspect", PathParams, FileInfo)
def inspect(p: PathParams) -> FileInfo:
    """A file's format, columns with their units, time span, step and stated facts."""
    path = Path(p.path)
    _, info = FRAMES.get(path, p.table, resolve_stream(p.project, p.stream_id))
    facts = vortice.read_facts(path, table=p.table)
    units = {
        f.key.removeprefix("column.").removesuffix(".unit_in"): str(f.value)
        for f in facts
        if f.key.startswith("column.") and f.key.endswith(".unit_in")
    }
    return FileInfo(
        path=str(path),
        name=path.name,
        size_bytes=path.stat().st_size,
        format=info.format,
        table=p.table,
        project=p.project,
        stream_id=p.stream_id,
        records=info.records,
        first=info.first,
        last=info.last,
        step_s=info.step_s,
        timestamp=info.timestamp,
        columns=[Column(name=c, unit=units.get(c) or None) for c in info.columns],
        facts=[Fact(key=f.key, value=f.value, source=f.source) for f in facts],
    )


class SeriesParams(BaseModel):
    path: str
    table: str = "data"
    project: str | None = None
    stream_id: str | None = None
    columns: list[str] = Field(min_length=1, max_length=16)
    start: datetime | None = Field(
        None, description="Window start, as recorded; unset: the first record."
    )
    end: datetime | None = Field(
        None, description="Window end, as recorded; unset: the last record."
    )
    pixels: int = Field(
        1200, ge=10, le=20000, description="Plot width: the buckets of an envelope."
    )


class Trace(BaseModel):
    name: str
    values: list[float | None]


class Series(BaseModel):
    mode: Literal["exact", "envelope"] = Field(
        description="exact: every record; envelope: per bucket its minimum then its maximum."
    )
    records: int = Field(description="Records in the window.")
    x: list[float] = Field(description="Milliseconds since 1970-01-01, as recorded (no zone).")
    traces: list[Trace]
    skipped: dict[str, str] = Field(description="Columns not plotted, with the reason.")


def _ms(t: datetime) -> float:
    return (t.replace(tzinfo=None) - _EPOCH).total_seconds() * 1000.0


@method("files.series", SeriesParams, Series)
def series(p: SeriesParams) -> Series:
    """Columns of a file over a window, reduced to the plot's width."""
    df, info = FRAMES.get(Path(p.path), p.table, resolve_stream(p.project, p.stream_id))
    ts = info.timestamp
    skipped: dict[str, str] = {}
    cols = []
    for c in p.columns:
        if c not in df.columns:
            skipped[c] = "not in the file"
        elif df.schema[c] == pl.String:
            skipped[c] = "not numeric (text)"
        elif not df.schema[c].is_numeric():
            skipped[c] = f"not numeric ({df.schema[c]})"
        else:
            cols.append(c)
    t = pl.col(ts).dt.epoch("us").cast(pl.Float64) / 1000.0
    frame = df.select(t.alias("_x"), *[pl.col(c).cast(pl.Float64).fill_nan(None) for c in cols])
    frame = frame.drop_nulls("_x")
    if p.start is not None:
        frame = frame.filter(pl.col("_x") >= _ms(p.start))
    if p.end is not None:
        frame = frame.filter(pl.col("_x") <= _ms(p.end))
    frame = frame.sort("_x")
    n = frame.height
    if n <= 2 * p.pixels or not cols:
        return Series(
            mode="exact",
            records=n,
            x=frame["_x"].to_list(),
            traces=[Trace(name=c, values=frame[c].to_list()) for c in cols],
            skipped=skipped,
        )
    x0, x1 = frame["_x"][0], frame["_x"][-1]
    width = (x1 - x0) / p.pixels or 1.0
    buckets = (
        frame.with_columns(
            ((pl.col("_x") - x0) / width).floor().clip(0, p.pixels - 1).cast(pl.Int32).alias("_b")
        )
        .group_by("_b")
        .agg(
            pl.col("_x").min().alias("_x"),
            *[pl.col(c).min().alias(f"{c}\x00min") for c in cols],
            *[pl.col(c).max().alias(f"{c}\x00max") for c in cols],
        )
        .sort("_b")
    )
    # Each bucket becomes two points: its minimum at the bucket's first record, its
    # maximum half a bucket later, so the line sweeps the whole envelope.
    xs = buckets["_x"].to_list()
    x = [v for a in xs for v in (a, a + width / 2)]
    traces = []
    for c in cols:
        lo, hi = buckets[f"{c}\x00min"].to_list(), buckets[f"{c}\x00max"].to_list()
        traces.append(Trace(name=c, values=[v for pair in zip(lo, hi, strict=True) for v in pair]))
    return Series(mode="envelope", records=n, x=x, traces=traces, skipped=skipped)
