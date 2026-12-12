# SPDX-License-Identifier: AGPL-3.0-or-later
"""Projects (plan §5): a folder holding `station.toml`, `processing/<variant>.toml`,
`series/`, `fits/`, `runs/`, `attachments/` and the app's own `.vortice-ui/`.

Data stay where they are. The file index (`.vortice-ui/index.parquet`) holds, per
data file, the size and mtime that say when to read it again, and what vortice reads
from it: format, span, records, step and column layout. The `project.scan` job fills
it incrementally and in parallel; `project.open` describes each stream from it
without reading a data file.
"""

from __future__ import annotations

import fnmatch
import hashlib
import json
import os
import statistics
import threading
import time
import tomllib
from concurrent.futures import Future, ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from typing import Any

import polars as pl
import tomlkit
import vortice
from pydantic import BaseModel, Field
from vortice.config.station import Stream
from vortice.io.facts import sniff

from . import jobs
from .methods import method
from .processing_defaults import new_processing_text

APP_DIR = ".vortice-ui"
FOLDERS = ("processing", "series", "fits", "runs", "attachments", APP_DIR)
_EPOCH = datetime(1970, 1, 1)
_DATA_SUFFIXES = {".csv", ".dat", ".txt"}  # text files taken as data when adding a folder


# The project and its streams


class ProjectParams(BaseModel):
    path: str = Field(description="The project folder, or a station or processing file in it.")


class Layout(BaseModel):
    since: datetime | None = Field(description="First record of the first file laid out so.")
    columns: list[str]
    step_s: float | None
    files: int


class StreamInfo(BaseModel):
    id: str
    format: str
    sampling: str
    sources: list[str] = Field(description="The stream's paths or files, as written.")
    pattern: str | None
    missing: list[str] = Field(description="Sources that do not exist on this machine.")
    files: int = Field(description="Files the stream's sources find now.")
    scanned: int = Field(description="Of those, files the index describes as they are now.")
    unreadable: int
    records: int
    first: datetime | None
    last: datetime | None
    coverage: list[list[float]] = Field(
        description="Spans with data, [start, end] in ms as recorded; gaps between them."
    )
    layouts: list[Layout] = Field(description="Column layout and step changes, in time order.")
    issues: list[str]


class ProjectInfo(BaseModel):
    root: str
    name: str
    station: str = Field(description="The station file, relative to the root when inside it.")
    site: str | None
    variants: list[str] = Field(description="Processing configs in processing/, by name.")
    problems: list[str] = Field(description="Why the station file does not load, if it does not.")
    streams: list[StreamInfo]


class SiteStream(BaseModel):
    id: str
    timezone: str
    sampling: str
    indexed_files: int
    records: int
    first: datetime | None
    last: datetime | None
    unreadable: int


class SiteRun(BaseModel):
    id: str
    variant: str
    status: str


class SiteOverview(BaseModel):
    root: str
    name: str
    site: str | None
    streams: list[SiteStream]
    crops: int
    last_run: SiteRun | None
    problems: list[str]


def _locate(path: Path) -> tuple[Path, Path]:
    """The project root and its station file, from the folder or a file in it."""
    path = path.expanduser().resolve()
    if path.is_dir():
        station = path / "station.toml"
        if not station.is_file():
            raise ValueError(f"{path} has no station.toml: not a project (New project makes one)")
        return path, station
    if not path.is_file():
        raise ValueError(f"{path} does not exist")
    with path.open("rb") as f:
        kind = tomllib.load(f).get("kind")
    if kind == "station":
        return path.parent, path
    if kind == "processing":
        with path.open("rb") as f:
            station = (path.parent / tomllib.load(f)["station"]).resolve()
        root = path.parent.parent if path.parent.name == "processing" else station.parent
        return root, station
    raise ValueError(f"{path} is neither a station nor a processing file (kind {kind!r})")


def _streams(station: Path) -> tuple[list[Stream], str | None, list[str]]:
    """The station's streams and site name, and why it does not load if it does not
    (then each stream that validates on its own is still listed)."""
    try:
        st = vortice.station.load(station).station
        return list(st.streams), st.site.name, []
    except Exception as e:
        problems = [str(e)]
    with station.open("rb") as f:
        raw = tomllib.load(f)
    streams = []
    for s in raw.get("streams", []):
        try:
            streams.append(Stream.model_validate(s))
        except Exception as e:
            problems.append(f"stream {s.get('id', '?')}: {e}")
    site = raw.get("site", {}).get("name")
    return streams, site if isinstance(site, str) else None, problems


def _discover(stream: Stream, base: Path) -> tuple[list[Path], list[str]]:
    """The stream's files as vortice finds them (explicit files, or each path globbed
    with the pattern), and the sources that do not exist."""

    def resolve(s: str) -> Path:
        p = Path(s).expanduser()
        return p if p.is_absolute() else (base / p).resolve()

    missing: list[str] = []
    if stream.files:
        found = [resolve(f) for f in stream.files]
        missing = [str(p) for p in found if not p.exists()]
        return [p for p in found if p.exists()], missing
    out: list[Path] = []
    for s in stream.paths:
        root = resolve(s)
        if not root.exists():
            missing.append(str(root))
            continue
        out += (
            [
                f
                for f in sorted(root.glob(stream.pattern))
                if f.is_file()
                and not any(part.startswith(".") for part in f.relative_to(root).parts)
            ]
            if stream.pattern
            else [root]
        )
    return out, missing


# The index


_SCHEMA = {
    "path": pl.String,
    "table": pl.String,
    "reader": pl.String,
    "size": pl.Int64,
    "mtime_ns": pl.Int64,
    "format": pl.String,
    "first": pl.Datetime("us"),
    "last": pl.Datetime("us"),
    "records": pl.Int64,
    "step_s": pl.Float64,
    "columns": pl.List(pl.String),
    "error": pl.String,
}


class Index:
    """The file index of a project: one row per data file, keyed by path."""

    def __init__(self, root: Path) -> None:
        self.file = root / APP_DIR / "index.parquet"
        self.rows: dict[str, dict[str, Any]] = {}
        if self.file.is_file():
            for r in pl.read_parquet(self.file).iter_rows(named=True):
                r.setdefault("table", "data")
                r.setdefault("reader", "")
                self.rows[self.key(Path(r["path"]), r["table"], r["reader"])] = r

    @staticmethod
    def key(path: Path, table: str = "data", reader: str = "") -> str:
        base = str(path) if table == "data" else f"{path}\0{table}"
        return f"{base}\0{reader}" if reader else base

    def fresh(
        self, path: Path, table: str = "data", stream: Stream | None = None
    ) -> dict[str, Any] | None:
        """The row for the file as it is now (same size and mtime), else None."""
        r = self.rows.get(self.key(path, table, reader_key(stream)))
        if r is None:
            return None
        try:
            st = path.stat()
        except OSError:
            return None
        return r if (r["size"], r["mtime_ns"]) == (st.st_size, st.st_mtime_ns) else None

    def save(self) -> None:
        self.file.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.file.with_suffix(".parquet.tmp")
        pl.DataFrame(list(self.rows.values()), schema=_SCHEMA).write_parquet(tmp)
        os.replace(tmp, self.file)  # a crash never leaves half an index

    def remember(self, info: vortice.Inspection, size: int, mtime_ns: int, stream: Stream) -> None:
        """Cache an exact review only if its source still has the reviewed fingerprint."""
        stamp = info.path.stat()
        if (stamp.st_size, stamp.st_mtime_ns) != (size, mtime_ns):
            raise ValueError(f"Source changed during inspection: {info.path}")
        table = "biomet" if stream.format == "ghg_biomet" else "data"
        self.rows[self.key(info.path, table, reader_key(stream))] = {
            "path": str(info.path),
            "table": table,
            "reader": reader_key(stream),
            "size": size,
            "mtime_ns": mtime_ns,
            "format": info.format,
            "first": info.first,
            "last": info.last,
            "records": info.records,
            "step_s": info.step_s,
            "columns": list(info.columns),
            "error": None,
        }


def reader_key(stream: Stream | None) -> str:
    if stream is None:
        return ""
    data = stream.model_dump(
        include={"timestamp", "missing", "delimiter", "header_rows", "has_header"},
        exclude_defaults=True,
    )
    if not data:
        return ""
    return hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()[:24]


def describe(path: Path, table: str = "data", stream: Stream | None = None) -> dict[str, Any]:
    """An index row: what vortice reads from the file, or why it cannot read it."""
    st = path.stat()
    row: dict[str, Any] = dict.fromkeys(_SCHEMA)
    row |= {
        "path": str(path),
        "table": table,
        "reader": reader_key(stream),
        "size": st.st_size,
        "mtime_ns": st.st_mtime_ns,
    }
    try:
        info = vortice.inspect(path, table=table, strict=True, stream=stream)
    except Exception as e:
        row["error"] = str(e) or type(e).__name__
        return row
    row |= {
        "format": info.format,
        "first": info.first,
        "last": info.last,
        "records": info.records,
        "step_s": info.step_s,
        "columns": list(info.columns),
    }
    return row


def _ms(t: datetime) -> float:
    return (t - _EPOCH).total_seconds() * 1000.0


def _summary(stream: Stream, base: Path, index: Index) -> tuple[StreamInfo, list[dict[str, Any]]]:
    files, missing = _discover(stream, base)
    table = "biomet" if stream.format == "ghg_biomet" else "data"
    rows = [r for r in (index.fresh(p, table, stream) for p in files) if r is not None]
    good = sorted((r for r in rows if not r["error"] and r["first"]), key=lambda r: r["first"])
    bad = [r for r in rows if r["error"]]
    issues = [f"{Path(r['path']).name}: {r['error']}" for r in bad[:20]]
    if len(bad) > 20:
        issues.append(f"… and {len(bad) - 20} more unreadable files")
    empty = [r for r in rows if not r["error"] and not r["records"]]
    if empty:
        issues.append(f"{len(empty)} file(s) without records")
    steps = [r["step_s"] for r in good if r["step_s"]]
    tol = 2000.0 * statistics.median(steps) if steps else 1000.0
    coverage: list[list[float]] = []
    overlaps = 0
    for r in good:
        a, b = _ms(r["first"]), _ms(r["last"])
        if coverage and a < coverage[-1][1]:
            overlaps += 1
        if coverage and a - coverage[-1][1] <= tol:
            coverage[-1][1] = max(coverage[-1][1], b)
        else:
            coverage.append([a, b])
    if overlaps:
        issues.append(
            f"{overlaps} file(s) start before the previous file ends (overlapping records). "
            "Where two files hold the same time, processing keeps the record of the file "
            "that starts first, unless the configuration says otherwise."
        )
    # A ghg_biomet stream reads the biomet table of archives vortice inspects for their
    # high-frequency data: their span is the archive's, their columns are not.
    layouts: list[Layout] = []
    for r in good:
        cols = list(r["columns"] or [])
        step = round(r["step_s"], 9) if r["step_s"] else None
        if (
            layouts
            and layouts[-1].columns == cols
            and (layouts[-1].step_s == step or step is None or layouts[-1].step_s is None)
        ):
            layouts[-1].files += 1
            if layouts[-1].step_s is None:
                layouts[-1].step_s = step
        else:
            layouts.append(Layout(since=r["first"], columns=cols, step_s=step, files=1))
    info = StreamInfo(
        id=stream.id,
        format=stream.format,
        sampling=stream.sampling,
        sources=list(stream.files or stream.paths),
        pattern=stream.pattern,
        missing=missing,
        files=len(files),
        scanned=len(rows),
        unreadable=len(bad),
        records=sum(r["records"] or 0 for r in good),
        first=good[0]["first"] if good else None,
        last=max(r["last"] for r in good) if good else None,
        coverage=coverage,
        layouts=layouts,
        issues=issues,
    )
    return info, rows


def _relative(path: Path, root: Path) -> str:
    try:
        return str(path.relative_to(root))
    except ValueError:
        return str(path)


@method("project.open", ProjectParams, ProjectInfo)
def open_project(p: ProjectParams) -> ProjectInfo:
    """A project's station, variants and streams, described from the file index."""
    root, station = _locate(Path(p.path))
    streams, site, problems = _streams(station)
    index = Index(root)
    base = station.parent
    variants = sorted(
        f.stem for f in (root / "processing").glob("*.toml") if not f.name.startswith(".")
    )
    return ProjectInfo(
        root=str(root),
        name=root.name,
        station=_relative(station, root),
        site=site,
        variants=variants,
        problems=problems,
        streams=[_summary(s, base, index)[0] for s in streams],
    )


@method("sites.overview", ProjectParams, SiteOverview)
def site_overview(p: ProjectParams) -> SiteOverview:
    """Local metadata only: never walk folders or read data contents on Home."""
    root, station = _locate(Path(p.path))
    streams, site, problems = _streams(station)
    index = root / APP_DIR / "index.parquet"
    cached: pl.DataFrame | None = None
    if index.is_file():
        try:
            scan = pl.scan_parquet(index)
            available = scan.collect_schema().names()
            cached = scan.select(
                [
                    c
                    for c in ("path", "reader", "table", "records", "first", "last", "error")
                    if c in available
                ]
            ).collect()
            if "reader" not in cached.columns:
                cached = cached.with_columns(pl.lit("").alias("reader"))
            if "table" not in cached.columns:
                cached = cached.with_columns(pl.lit("data").alias("table"))
        except (OSError, pl.exceptions.PolarsError) as e:
            problems.append(f"Cached file index: {e}")
    summaries: list[SiteStream] = []
    for stream in streams:
        selected = None
        if cached is not None:
            mask = pl.lit(False)
            if stream.files:
                mask = pl.col("path").is_in(
                    [os.path.abspath(station.parent / Path(f).expanduser()) for f in stream.files]
                )
            else:
                for source in stream.paths:
                    path = os.path.abspath(station.parent / Path(source).expanduser())
                    pattern = fnmatch.translate(str(Path(path) / (stream.pattern or "*"))).replace(
                        "\\Z", "\\z"
                    )
                    mask |= (pl.col("path") == path) | pl.col("path").str.contains(pattern)
            selected = cached.filter(
                mask
                & (pl.col("reader") == reader_key(stream))
                & (pl.col("table") == ("biomet" if stream.format == "ghg_biomet" else "data"))
            )
        first = None if selected is None else selected["first"].min()
        last = None if selected is None else selected["last"].max()
        if first is not None and not isinstance(first, datetime):
            raise ValueError("Cached index has a non-datetime first record")
        if last is not None and not isinstance(last, datetime):
            raise ValueError("Cached index has a non-datetime last record")
        summaries.append(
            SiteStream(
                id=stream.id,
                timezone=stream.timestamp.timezone,
                sampling=stream.sampling,
                indexed_files=0 if selected is None else selected.height,
                records=0 if selected is None else int(selected["records"].sum() or 0),
                first=first,
                last=last,
                unreadable=0 if selected is None else selected["error"].is_not_null().sum(),
            )
        )
    last_run = None
    run_files = list((root / "runs").glob("*/run.json"))
    if run_files:
        try:
            latest = max(run_files, key=lambda f: f.stat().st_mtime_ns)
            record = json.loads(latest.read_text(encoding="utf-8"))
            last_run = SiteRun(id=record["id"], variant=record["variant"], status=record["status"])
        except (OSError, ValueError, KeyError, TypeError) as e:
            problems.append(f"Last run metadata: {e}")
    with station.open("rb") as f:
        raw = tomllib.load(f)
    return SiteOverview(
        root=str(root),
        name=root.name,
        site=site,
        streams=summaries,
        crops=len({p["crop"] for p in raw.get("plantings", [])}),
        last_run=last_run,
        problems=problems,
    )


# Files of a stream


class FilesParams(BaseModel):
    path: str = Field(description="The project folder, or a station or processing file in it.")
    stream: str
    offset: int = Field(0, ge=0)
    limit: int = Field(200, ge=1, le=5000)


class FileRow(BaseModel):
    path: str
    name: str
    table: str = "data"
    size_bytes: int | None
    scanned: bool
    first: datetime | None
    last: datetime | None
    records: int | None
    step_s: float | None
    error: str | None


class FilePage(BaseModel):
    total: int
    files: list[FileRow]


@method("project.files", FilesParams, FilePage)
def stream_files(p: FilesParams) -> FilePage:
    """A page of a stream's files in time order (files not scanned yet last)."""
    root, station = _locate(Path(p.path))
    streams, _, _ = _streams(station)
    stream = next((s for s in streams if s.id == p.stream), None)
    if stream is None:
        raise ValueError(f"no stream {p.stream!r} in {station}")
    index = Index(root)
    files, _ = _discover(stream, station.parent)
    rows = []
    for f in files:
        r = index.fresh(f, "biomet" if stream.format == "ghg_biomet" else "data", stream)
        rows.append(
            FileRow(
                path=str(f),
                name=f.name,
                table="biomet" if stream.format == "ghg_biomet" else "data",
                size_bytes=r["size"] if r else None,
                scanned=r is not None,
                first=r["first"] if r else None,
                last=r["last"] if r else None,
                records=r["records"] if r else None,
                step_s=r["step_s"] if r else None,
                error=r["error"] if r else None,
            )
        )
    rows.sort(key=lambda r: (r.first is None, r.first or _EPOCH, r.name))
    return FilePage(total=len(rows), files=rows[p.offset : p.offset + p.limit])


# Scanning


class _Budget:
    """At most `limit` bytes of files being read at once (one larger file alone)."""

    def __init__(self, limit: int) -> None:
        self._limit = limit
        self._used = 0
        self._cv = threading.Condition()

    def take(self, n: int) -> None:
        with self._cv:
            while self._used and self._used + n > self._limit:
                self._cv.wait()
            self._used += n

    def give(self, n: int) -> None:
        with self._cv:
            self._used -= n
            self._cv.notify_all()


def scan_files(
    root: Path,
    files: list[Path],
    ctx: jobs.Context | None = None,
    workers: int = 4,
    budget: int = 1 << 30,
    biomet_files: list[Path] | None = None,
    readers: list[tuple[Path, Stream]] | None = None,
) -> Index:
    """Reads every file the index does not describe as it is now; saves as it goes
    (every 200 files and at the end), so a killed scan resumes where it was."""
    index = Index(root)
    pairs = [(f, "data", None) for f in files] + [(f, "biomet", None) for f in biomet_files or []]
    if readers is not None:
        pairs = [(f, "biomet" if s.format == "ghg_biomet" else "data", s) for f, s in readers]
    unique = {index.key(f, table, reader_key(s)): (f, table, s) for f, table, s in pairs}
    todo = [(f, table, s) for f, table, s in unique.values() if index.fresh(f, table, s) is None]
    total = len(todo)
    if ctx:
        ctx.progress(0, total, "")
    if not todo:
        index.save()
        return index
    gate = _Budget(budget)
    done = 0
    last_note = 0.0
    lock = threading.Lock()

    def one(f: Path, size: int, table: str, stream: Stream | None) -> None:
        nonlocal done, last_note
        try:
            row = describe(f, table, stream)
        except OSError as e:  # gone or unreadable since it was found
            row = dict.fromkeys(_SCHEMA) | {
                "path": str(f),
                "table": table,
                "size": -1,
                "mtime_ns": -1,
            }
            row["error"] = str(e)
        finally:
            gate.give(size)
        with lock:
            index.rows[index.key(f, table, reader_key(stream))] = row
            done += 1
            if done % 200 == 0:
                index.save()
            now = time.monotonic()
            if ctx and (now - last_note > 0.25 or done == total):
                last_note = now
                ctx.progress(done, total, f.name)

    futures: list[Future] = []
    with ThreadPoolExecutor(max_workers=workers, thread_name_prefix="scan") as pool:
        for f, table, stream in todo:
            if ctx and ctx.cancel.cancelled:
                break
            try:
                size = f.stat().st_size
            except OSError:
                size = 0
            gate.take(size)
            futures.append(pool.submit(one, f, size, table, stream))
    for fut in futures:
        fut.result()
    with lock:
        index.save()
    return index


@method("project.scan", ProjectParams, jobs.Job)
def scan(p: ProjectParams) -> jobs.Job:
    """Starts the job that brings the project's file index up to date."""
    root, station = _locate(Path(p.path))

    def work(ctx: jobs.Context) -> None:
        streams, _, _ = _streams(station)
        scan_files(
            root,
            [],
            ctx,
            workers=min(4, os.cpu_count() or 1),
            readers=[(f, s) for s in streams for f in _discover(s, station.parent)[0]],
        )

    return jobs.start(f"project:{root}", work)


# Creating


class CreateParams(BaseModel):
    path: str = Field(description="The new project's folder (made if missing).")
    name: str = Field(min_length=1, description="The site's name.")
    sources: list[str] = Field(
        default_factory=list,
        description="Data files or folders to draft the station from; empty: an empty station.",
    )


def data_files(sources: list[str]) -> list[Path]:
    """The data files in the given files and folders (folders searched recursively,
    hidden entries skipped): TOA5, TOB, GHG and Parquet by their bytes, delimited text
    by its name (.csv, .dat, .txt)."""
    out: list[Path] = []
    for s in sources:
        p = Path(s).expanduser()
        if p.is_file():
            out.append(p.resolve())
            continue
        if not p.is_dir():
            raise ValueError(f"{p} does not exist")
        for dirpath, dirnames, filenames in os.walk(p):
            dirnames[:] = sorted(d for d in dirnames if not d.startswith("."))
            for name in sorted(filenames):
                f = Path(dirpath) / name
                if name.startswith("."):
                    continue
                kind = sniff(f)
                if kind != "csv" or f.suffix.lower() in _DATA_SUFFIXES:
                    out.append(f.resolve())
    return out


def _empty_station(name: str) -> str:
    doc = tomlkit.document()
    doc.add(tomlkit.comment("A new station: fill in the site, then add its data."))
    doc["schema_version"] = 1
    doc["kind"] = "station"
    site = tomlkit.table()
    site["name"] = name
    for key in ("latitude_deg", "longitude_deg", "altitude_m"):
        site[key] = 0.0
        site[key].comment("TODO")
    site["timezone"] = "UTC"
    site["timezone"].comment("TODO: the zone the data timestamps are in")
    doc["site"] = site
    return tomlkit.dumps(doc)


def _finish_draft(text: str, root: Path, name: str) -> str:
    """The name the user gave wins over one the files state (kept as a comment), and
    stream paths inside the project are written relative to it, so the project moves."""
    doc = tomlkit.parse(text)
    site = doc["site"]
    stated = site.get("name")
    if stated != name:
        site["name"] = name
        if stated:
            site["name"].comment(f"the files state {str(stated)!r}")
    for s in doc.get("streams", []):
        for key in ("paths", "files"):
            if key in s:
                s[key] = [_relative(Path(v), root) for v in s[key]]
    return tomlkit.dumps(doc)


@method("project.create", CreateParams, ProjectInfo)
def create(p: CreateParams) -> ProjectInfo:
    """Makes a project folder: the layout, a station (drafted from the data given,
    with a TODO for every value the files do not state) and a default processing
    config. Data files stay where they are."""
    from vortice.station.draft import from_files

    root = Path(p.path).expanduser().resolve()
    if (root / "station.toml").exists():
        raise ValueError(f"{root} already holds a station.toml: open it instead")
    files = data_files(p.sources) if p.sources else []
    if p.sources and not files:
        raise ValueError("no data files in " + ", ".join(p.sources))
    text = (
        _finish_draft(from_files(files, p.name), root, p.name) if files else _empty_station(p.name)
    )
    root.mkdir(parents=True, exist_ok=True)
    for d in FOLDERS:
        (root / d).mkdir(exist_ok=True)
    (root / "station.toml").write_text(text, encoding="utf-8")
    default = root / "processing" / "default.toml"
    if not default.exists():
        default.write_text(
            new_processing_text("../station.toml"),
            encoding="utf-8",
        )
    return open_project(ProjectParams(path=str(root)))
