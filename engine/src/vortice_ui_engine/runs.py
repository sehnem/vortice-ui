# SPDX-License-Identifier: AGPL-3.0-or-later
"""Durable local runs: frozen inputs, independent workers, history and table pages."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from typing import Any, Literal
from uuid import uuid4

import polars as pl
import vortice
from pydantic import BaseModel, Field
from vortice.config.station import Station

from .configuration import atomic_json, digest, has_draft_marks, variant_path
from .methods import method
from .processing import UpdatePlan
from .project import APP_DIR, ProjectParams, _locate
from .runtime import physical_cores, worker_environment


class RunOptions(ProjectParams):
    variant: str = "default"
    start: datetime | None = None
    end: datetime | None = None
    block: int = Field(48, ge=1, le=10000)
    fail_fast: bool = False
    mode: Literal["run", "update", "rebuild"] = "run"


class CheckParams(RunOptions):
    pass


class Finding(BaseModel):
    rule: str
    severity: str
    at: str | None
    message: str


class RunCheck(BaseModel):
    ok: bool
    token: str
    files: dict[str, int]
    periods: dict[str, int]
    systems: list[str]
    fits: list[str]
    findings: list[Finding]
    plan: list[dict[str, Any]]
    update: UpdatePlan | None = None


def _window(p: RunOptions) -> None:
    for t in (p.start, p.end):
        if t is not None and t.tzinfo is not None:
            raise ValueError("Use recorded site-clock times without a UTC suffix or offset")
    if p.start and p.end and p.start > p.end:
        raise ValueError("The first period must not be after the last period")


def _token(p: RunOptions, station: Path, processing: Path) -> str:
    import hashlib

    return hashlib.sha256(
        json.dumps(
            [
                digest(station),
                digest(processing),
                p.model_dump(mode="json"),
                _sources(vortice.load(processing)),
            ],
            sort_keys=True,
        ).encode()
    ).hexdigest()


def _sources(cfg) -> dict[str, dict[str, int]]:
    from vortice.io.stream import discover

    paths = {p.resolve() for stream in cfg.station.streams for p in discover(stream, cfg.resolve)}
    paths.update(cfg.resolve(s.file).resolve() for s in cfg.station.series if s.file)

    def files(value: Any) -> None:
        if isinstance(value, dict):
            for key, item in value.items():
                if key == "file" and isinstance(item, str):
                    paths.add(cfg.resolve(item, from_station=False).resolve())
                else:
                    files(item)
        elif isinstance(value, list):
            for item in value:
                files(item)

    files(cfg.processing.model_dump())
    return {
        str(p): {"size": p.stat().st_size, "mtime_ns": p.stat().st_mtime_ns} for p in sorted(paths)
    }


@method("runs.check", CheckParams, RunCheck)
def check(p: CheckParams) -> RunCheck:
    from dataclasses import replace

    _window(p)
    if p.mode != "run" and (p.start is not None or p.end is not None):
        raise ValueError("Cumulative updates use the saved configuration period limits")
    root, station = _locate(Path(p.path))
    file = variant_path(root, p.variant)
    token = _token(p, station, file)
    cfg = vortice.load(file)
    from .setup import setup_issues, tube_issues

    pending_setup = setup_issues(cfg.station.model_dump(mode="json", by_alias=True))
    if pending_setup:
        return RunCheck(
            ok=False,
            token=token,
            files={},
            periods={},
            systems=[],
            fits=[],
            plan=[],
            findings=[
                Finding(rule="sensor_setup", severity="error", at=None, message=i.message)
                for i in pending_setup
            ],
        )
    if p.start is not None or p.end is not None:
        periods = cfg.processing.periods.model_copy(update={"start": p.start, "end": p.end})
        cfg = replace(cfg, processing=cfg.processing.model_copy(update={"periods": periods}))
    try:
        report = vortice.check(cfg, data=True)
    except (ValueError, KeyError) as e:
        return RunCheck(
            ok=False,
            token=token,
            files={},
            periods={},
            systems=[],
            fits=[],
            findings=[Finding(rule="station", severity="error", at=None, message=str(e))],
            plan=[],
        )
    findings = [
        Finding(
            rule=f.rule,
            severity=f.severity,
            at=f.at.isoformat() if f.at else None,
            message=f.message,
        )
        for f in report.findings
    ]
    if not report.systems:
        findings.append(
            Finding(
                rule="systems",
                severity="error",
                at=None,
                message=(
                    "No EC system is configured. Add instrument positions and "
                    "variable roles in the station log."
                ),
            )
        )
    if not sum(report.periods.values()):
        findings.append(
            Finding(
                rule="periods",
                severity="error",
                at=None,
                message=(
                    "No input periods fall within the saved processing window. "
                    "Review the period limits in Processing or add data for those dates."
                ),
            )
        )
    findings += [
        Finding(rule="closed_path_tube", severity="error", at=None, message=i.message)
        for i in tube_issues(cfg.station)
    ]
    if has_draft_marks(station.read_text(encoding="utf-8")):
        findings.append(
            Finding(
                rule="draft",
                severity="warning",
                at=None,
                message=(
                    "Station file contains draft TODO comments. "
                    "Verify site and instrument metadata before processing."
                ),
            )
        )
    plans = []
    try:
        for item in vortice.plan(cfg):
            plans.append(
                {
                    "system": item.system,
                    "deployment": item.deployment,
                    "start": item.start.isoformat(),
                    "stages": list(item.stages),
                }
            )
    except (ValueError, KeyError) as e:
        findings.append(Finding(rule="plan", severity="error", at=None, message=str(e)))
    if _token(p, station, file) != token:
        raise ValueError("Configuration changed during validation. Check again.")
    return RunCheck(
        ok=not any(f.severity == "error" for f in findings),
        token=token,
        files=report.files,
        periods=report.periods,
        systems=list(report.systems),
        fits=list(report.fits),
        findings=findings,
        plan=plans,
        update=_update_plan(root, p) if p.mode != "run" else None,
    )


def _update_plan(root: Path, p: RunOptions) -> UpdatePlan:
    from .processing import plan

    return plan(
        root,
        p.variant,
        _sources(vortice.load(variant_path(root, p.variant))),
        rebuild=p.mode == "rebuild",
    )


class StartRun(RunOptions):
    token: str


class RunRef(ProjectParams):
    run_id: str


class RunRecord(BaseModel):
    id: str
    variant: str
    status: Literal["prepared", "running", "complete", "cancelled", "failed", "interrupted"]
    created: str
    finished: str | None = None
    pid: int | None = None
    options: dict[str, Any]
    summary: dict[str, Any] = Field(default_factory=dict)
    message: str = ""
    error: str | None = None
    progress: int = 0
    total: int = 0
    output: str
    events: list[dict[str, Any]] = Field(default_factory=list)


class RunList(BaseModel):
    runs: list[RunRecord]


def folder(root: Path, run_id: str) -> Path:
    if not re_id(run_id):
        raise ValueError("Invalid run id")
    return root / "runs" / run_id


def re_id(value: str) -> bool:
    import re

    return re.fullmatch(r"[0-9a-f]{32}", value) is not None


@contextmanager
def project_lock(root: Path, *, blocking: bool = True):
    path = root / APP_DIR / "run.lock"
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a+b") as f:
        if os.name == "nt":
            import msvcrt

            f.seek(0)
            f.write(b"0")
            f.flush()
            f.seek(0)
            try:
                msvcrt.locking(f.fileno(), msvcrt.LK_LOCK if blocking else msvcrt.LK_NBLCK, 1)
            except OSError:
                raise ValueError("A run is already active for this project") from None
            try:
                yield
            finally:
                f.seek(0)
                msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)
            return
        import fcntl

        try:
            fcntl.flock(f, fcntl.LOCK_EX | (0 if blocking else fcntl.LOCK_NB))
        except BlockingIOError:
            raise ValueError("A run is already active for this project") from None
        try:
            yield
        finally:
            fcntl.flock(f, fcntl.LOCK_UN)


def alive(record: RunRecord) -> bool:
    if not record.pid:
        return False
    if record.status == "prepared" and record.pid == os.getpid():
        return True
    try:
        if not sys.platform.startswith("linux"):
            os.kill(record.pid, 0)
            return True
        command = Path(f"/proc/{record.pid}/cmdline").read_bytes()
        if record.status == "prepared" and b"vortice_ui_engine" in command:
            return True
        return b"vortice_ui_engine.runner" in command and record.id.encode() in command
    except OSError:
        return False


def read_record(root: Path, run_id: str) -> RunRecord:
    path = folder(root, run_id) / "run.json"
    record = RunRecord.model_validate_json(path.read_text(encoding="utf-8"))
    if record.status in ("prepared", "running") and not alive(record):
        from .processing import published

        current = (
            published(root, record.variant) if record.options.get("mode", "run") != "run" else {}
        )
        if current.get("run_id") == record.id:
            # A crash after the atomic publish but before the final status save.
            record.status = "complete"
            record.finished = current.get("updated")
            record.summary = current.get("summary", record.summary)
        else:
            record.status = "interrupted"
            record.message = "Worker interrupted; completed blocks are retained."
        atomic_json(path, record.model_dump())
    return record


@method("runs.list", ProjectParams, RunList)
def list_runs(p: ProjectParams) -> RunList:
    root, _ = _locate(Path(p.path))
    records = [read_record(root, f.parent.name) for f in (root / "runs").glob("*/run.json")]
    return RunList(runs=sorted(records, key=lambda r: r.created, reverse=True))


@method("runs.get", RunRef, RunRecord)
def get(p: RunRef) -> RunRecord:
    root, _ = _locate(Path(p.path))
    return read_record(root, p.run_id)


def _absolute_paths(value: Any, base: Path) -> Any:
    if isinstance(value, dict):
        return {
            k: str((base / v).resolve())
            if k == "file" and isinstance(v, str)
            else _absolute_paths(v, base)
            for k, v in value.items()
        }
    if isinstance(value, list):
        return [_absolute_paths(v, base) for v in value]
    return value


def _snapshot(root: Path, station: Path, file: Path, dest: Path) -> None:
    from vortice.config.processing import Processing
    from vortice.io.stream import discover

    st = vortice.station.load(station)
    raw = _absolute_paths(st.station.model_dump(), station.parent)
    sources = _sources(vortice.load(file))
    for stream in raw["streams"]:
        original = next(s for s in st.station.streams if s.id == stream["id"])
        files = discover(original, lambda name: (station.parent / name).resolve())
        stream["files"] = [str(p.resolve()) for p in files]
        stream["paths"], stream["pattern"] = [], None
        for p in files:
            stat = p.stat()
            sources[str(p.resolve())] = {"size": stat.st_size, "mtime_ns": stat.st_mtime_ns}
    for series in raw["series"]:
        if series.get("file"):
            path = Path(series["file"])
            stat = path.stat()
            sources[str(path)] = {"size": stat.st_size, "mtime_ns": stat.st_mtime_ns}
    dest.mkdir(parents=True, exist_ok=True)
    st.update(Station.model_validate(raw)).write(dest / "station.toml")
    proc = vortice.processing.load(file)
    values = _absolute_paths(proc.processing.model_dump(), file.parent)
    values["station"] = "station.toml"
    values["output"]["path"] = str(dest.parent / "output")
    proc.update(Processing.model_validate(values)).write(dest / "processing.toml")
    atomic_json(dest / "sources.json", sources)


def verify_sources(dest: Path) -> None:
    sources = json.loads((dest / "sources.json").read_text(encoding="utf-8"))
    for name, expected in sources.items():
        stat = Path(name).stat()
        if stat.st_size != expected["size"] or stat.st_mtime_ns != expected["mtime_ns"]:
            raise ValueError(f"Input changed since the run was prepared: {name}")


def launch(root: Path, record: RunRecord, *, resume: bool) -> RunRecord:
    dest = folder(root, record.id)
    verify_sources(dest / "input")
    record.options["workers"] = physical_cores()
    record.status, record.error, record.finished = "prepared", None, None
    atomic_json(dest / "cancel.json", {"requested": False})
    atomic_json(dest / "run.json", record.model_dump())
    with (dest / "worker.log").open("a") as log:
        process = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "vortice_ui_engine.runner",
                str(root),
                record.id,
                *(["--resume"] if resume else []),
            ],
            stdin=subprocess.DEVNULL,
            stdout=log,
            stderr=subprocess.STDOUT,
            start_new_session=True,
            close_fds=True,
            env=worker_environment(),
        )
    record.pid = process.pid
    atomic_json(dest / "run.json", record.model_dump())
    return record


@method("runs.start", StartRun, RunRecord)
def start(p: StartRun) -> RunRecord:
    _window(p)
    root, station = _locate(Path(p.path))
    file = variant_path(root, p.variant)
    options = RunOptions(**p.model_dump(exclude={"token"}))
    if _token(options, station, file) != p.token:
        raise ValueError("Run settings changed after validation. Check again.")
    with project_lock(root, blocking=False):
        if any(
            r.status in ("running", "prepared")
            for r in list_runs(ProjectParams(path=str(root))).runs
        ):
            raise ValueError("A run is already active for this project")
        if shutil.disk_usage(root).free < 1 << 30:
            raise ValueError("Less than 1 GiB free space for run outputs")
        # Validate on the server as well; the token is an identity, not permission
        # to bypass station/data checks.
        report = check(CheckParams(**options.model_dump()))
        if not report.ok:
            raise ValueError(
                "Run validation failed: "
                + "; ".join(f.message for f in report.findings if f.severity == "error")
            )
        run_id = uuid4().hex
        dest = folder(root, run_id)
        record = RunRecord(
            id=run_id,
            variant=p.variant,
            status="prepared",
            pid=os.getpid(),
            created=datetime.now().astimezone().isoformat(),
            options={**options.model_dump(mode="json"), "workers": physical_cores()},
            output=str(dest / "output"),
        )
        if p.mode != "run":
            from .processing import published, selection, settings

            old = published(root, p.variant)
            change = _update_plan(root, p)
            if change.action == "unchanged":
                raise ValueError("Output is up to date. Request a full rebuild to recalculate it.")
            cache = old.get("cache") if change.action == "update" else None
            if cache and not Path(cache).resolve().is_relative_to(
                (root / APP_DIR / "processing-cache" / p.variant).resolve()
            ):
                raise ValueError("The results' cache path is outside this configuration's cache")
            record.options.update(
                {
                    "settings": settings(root, p.variant),
                    "selection": selection(root, p.variant),
                    "cache": cache or str(root / APP_DIR / "processing-cache" / p.variant / run_id),
                    "update": change.model_dump(),
                }
            )
        atomic_json(dest / "run.json", record.model_dump())
        try:
            _snapshot(root, station, file, dest / "input")
        except Exception as e:
            record.status, record.error = "failed", str(e)
            atomic_json(dest / "run.json", record.model_dump())
            raise
        if _token(options, station, file) != p.token:
            record.status, record.error = "failed", "Configuration changed during run preparation"
            atomic_json(dest / "run.json", record.model_dump())
            raise ValueError(record.error)
        return launch(root, record, resume=False)


@method("runs.resume", RunRef, RunRecord)
def resume(p: RunRef) -> RunRecord:
    root, _ = _locate(Path(p.path))
    with project_lock(root, blocking=False):
        record = read_record(root, p.run_id)
        if record.status not in ("cancelled", "interrupted", "failed"):
            raise ValueError("Only a stopped or failed run can resume")
        return launch(root, record, resume=True)


@method("runs.cancel", RunRef, RunRecord)
def cancel(p: RunRef) -> RunRecord:
    root, _ = _locate(Path(p.path))
    record = read_record(root, p.run_id)
    if record.status not in ("prepared", "running"):
        raise ValueError("This run is not active")
    atomic_json(folder(root, p.run_id) / "cancel.json", {"requested": True})
    return record


class TableRef(RunRef):
    table: str = "fluxes"
    columns: list[str] = Field(default_factory=list)
    offset: int = Field(0, ge=0)
    limit: int = Field(100, ge=1, le=500)


class ResultPage(BaseModel):
    tables: list[str]
    columns: list[str]
    units: dict[str, str | None]
    rows: list[list[str | None]]
    total: int
    selected: list[str] = Field(default_factory=list)


def _biomet_units(snapshot: Path) -> dict[str, str | None]:
    from vortice.data.roles import ROLES
    from vortice.data.units import Dimension
    from vortice.engine import biomet
    from vortice.engine.settings import ec_stream
    from vortice.station.state import replay

    cfg = vortice.load(snapshot / "processing.toml")
    canonical = {
        Dimension.TEMPERATURE: "K",
        Dimension.PRESSURE: "Pa",
        Dimension.VELOCITY: "m s-1",
        Dimension.FLOW_RATE: "m3 s-1",
    }
    out: dict[str, str | None] = {}
    for variable in biomet.variables(cfg, replay(cfg.station), ec_stream(cfg).id):
        dimension = ROLES[variable.role].dimension
        out[variable.key] = (
            (variable.units if dimension is None else canonical.get(dimension))
            if variable.units
            else None
        )
    return out


@method("runs.table", TableRef, ResultPage)
def table(p: TableRef) -> ResultPage:
    root, _ = _locate(Path(p.path))
    dest = folder(root, p.run_id) / "output"
    paths = {f.stem: f for f in dest.glob("*.parquet")}
    paths.update({f.stem: f for f in dest.glob("*.csv") if f.stem not in paths})
    if p.table not in paths:
        return ResultPage(tables=sorted(paths), columns=[], units={}, rows=[], total=0)
    file = paths[p.table]
    frame = pl.scan_parquet(file) if file.suffix == ".parquet" else pl.scan_csv(file)
    columns = frame.collect_schema().names()
    if p.columns:
        selected = p.columns
    elif p.table == "periods":
        useful = [
            "period_start",
            "system",
            "status",
            "reason",
            "records_expected",
            "records_read",
            "records_used",
            "ambient_temperature_source",
            "ambient_pressure_source",
            "storage_method",
            "not_deployed",
        ]
        selected = [name for name in useful if name in columns] or columns[:12]
    elif p.table == "biomet":
        values = [
            name
            for name in columns
            if name not in ("period_start", "system") and not name.startswith("coverage_")
        ]
        ordered = list(dict.fromkeys(["ta", "pa", "rh", "rain", *values]))
        useful = [
            "period_start",
            "system",
            *[col for name in ordered if name in values for col in (name, f"coverage_{name}")],
        ]
        selected = [name for name in useful if name in columns][:12]
    else:
        selected = columns[:12]
    if any(c not in columns for c in selected):
        raise ValueError("Unknown result column")
    total = frame.select(pl.len()).collect().item()
    rows = frame.select(selected).slice(p.offset, p.limit).collect()
    units = {}
    registry = dest / "columns.json"
    if registry.exists():
        data = json.loads(registry.read_text(encoding="utf-8"))
        # Registry layout is owned by vortice; tables remain readable if a newer
        # version adds metadata fields.
        if isinstance(data, list):
            units = {
                entry["name"]: entry.get("unit")
                for entry in data
                if isinstance(entry, dict) and entry.get("table") == p.table
            }
    # A column the registry describes by template (a biomet or user variable) carries a
    # generic unit placeholder in the data dictionary; resolve it from the registry, and
    # for biomet columns from the frozen source below.
    from vortice.outputs.columns import describe

    for name in columns:
        if units.get(name) == "unit of the variable":
            specific = describe(p.table, name).unit
            units[name] = specific if specific != "unit of the variable" else None
    if p.table == "biomet":
        units.update(_biomet_units(folder(root, p.run_id) / "input"))
    return ResultPage(
        tables=sorted(paths),
        columns=columns,
        units=units,
        rows=[[None if v is None else str(v) for v in row] for row in rows.iter_rows()],
        total=total,
        selected=selected,
    )
