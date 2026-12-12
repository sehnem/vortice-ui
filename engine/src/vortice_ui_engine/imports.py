# SPDX-License-Identifier: AGPL-3.0-or-later
"""Reviewed, resumable data imports. Values and station editing belong to vortice."""

from __future__ import annotations

import hashlib
import os
import shutil
import time
from pathlib import Path
from typing import Literal
from uuid import uuid4

import polars as pl
import vortice
from pydantic import BaseModel, ConfigDict, Field
from vortice.config.station import Stream, TimestampSpec
from vortice.io.facts import sniff
from vortice.io.timing import interval_us

from . import jobs
from .clock import validate_zone
from .methods import method
from .project import (
    APP_DIR,
    Index,
    ProjectParams,
    _discover,
    _locate,
    _relative,
    _streams,
    reader_key,
    scan_files,
)


class Source(BaseModel):
    path: str
    table: str = "data"
    size: int
    mtime_ns: int
    records: int
    outputs: list[str] = Field(default_factory=list)
    output_hashes: dict[str, str] = Field(default_factory=dict)
    digest: str | None = None


class ImportGroup(BaseModel):
    id: str
    format: str
    columns: list[str]
    timestamp: str
    step_s: float | None
    sampling: str
    identity: list[str]
    files: list[Source]


class Excluded(BaseModel):
    path: str
    reason: str
    status: Literal["quarantined", "not_data", "already_attached"] = "quarantined"


class ImportPlan(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    id: str
    station_hash: str
    status: Literal["preparing", "ready", "importing", "cancelled", "failed", "complete"]
    groups: list[ImportGroup] = Field(default_factory=list)
    excluded: list[Excluded] = Field(default_factory=list)
    current: str = ""
    error: str | None = None
    mode: Literal["direct", "managed"] | None = None
    selections: list[Selection] = Field(default_factory=list)
    station_after: str | None = None


class Selection(BaseModel):
    id: str
    sampling: str = Field(min_length=1)
    timezone: str = Field(min_length=1)
    reference: Literal["start", "middle", "end"] = Field(
        "end", description="What each timestamp marks within its recorded interval."
    )
    target: str | None = Field(
        None, description="Existing stream to extend; null creates a stream."
    )


class PrepareParams(BaseModel):
    path: str
    sources: list[str] = Field(min_length=1)


class ImportRef(BaseModel):
    path: str
    import_id: str = Field(pattern=r"^[a-f0-9]{32}$")


class Prepared(jobs.Job):
    import_id: str


class ApplyParams(ImportRef):
    mode: Literal["direct", "managed"]
    selections: list[Selection] = Field(min_length=1)
    confirmed: bool = Field(
        description="User confirmed sampling, timestamp convention and recorded-clock timezone."
    )


class PendingImport(BaseModel):
    plan: ImportPlan | None


@method("project.pending_import", ProjectParams, PendingImport)
def pending(p: ProjectParams) -> PendingImport:
    root, station = _locate(Path(p.path))
    current = _hash(station)
    for file in sorted(
        (root / APP_DIR / "imports").glob("*.json"),
        key=lambda f: f.stat().st_mtime_ns,
        reverse=True,
    ):
        plan = ImportPlan.model_validate_json(file.read_text(encoding="utf-8"))
        if (
            plan.status != "complete"
            and plan.groups
            and current in {plan.station_hash, plan.station_after}
        ):
            return PendingImport(plan=plan)
    return PendingImport(plan=None)


def _hash(path: Path, cancel: vortice.CancelToken | None = None) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as f:
        while chunk := f.read(8 << 20):
            if cancel and cancel.cancelled:
                raise RuntimeError("Import cancelled while checking file identity")
            digest.update(chunk)
    return digest.hexdigest()


def _file(root: Path, id_: str) -> Path:
    return root / APP_DIR / "imports" / f"{id_}.json"


def _save(root: Path, plan: ImportPlan) -> None:
    target = _file(root, plan.id)
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(".json.tmp")
    tmp.write_text(plan.model_dump_json(), encoding="utf-8")
    os.replace(tmp, target)


class _Journal:
    """Saves a plan every couple of seconds while many files go by. It lists every
    file, so rewriting it after each of thousands of them costs gigabytes."""

    def __init__(self, root: Path, plan: ImportPlan) -> None:
        self.root, self.plan, self.saved = root, plan, time.monotonic()

    def note(self) -> None:
        if time.monotonic() - self.saved >= 2:
            _save(self.root, self.plan)
            self.saved = time.monotonic()


def _candidates(sources: list[Path], ctx: jobs.Context) -> list[Path]:
    """Every file under the sources once, hidden entries skipped."""
    found: dict[Path, None] = {}
    for source in sources:
        for path in [source] if source.is_file() else source.rglob("*"):
            if ctx.cancel.cancelled:
                return []
            if path.is_file() and not any(
                x.startswith(".") for x in path.relative_to(source.parent).parts
            ):
                found[path.resolve()] = None
    return list(found)


def _known(root: Path, station: Path) -> tuple[set[tuple[str, str]], set[str]]:
    streams, _, _ = _streams(station)
    tables = {
        (str(p.resolve()), "biomet" if s.format == "ghg_biomet" else "data")
        for s in streams
        for p in _discover(s, station.parent)[0]
    }
    hashes: set[str] = set()
    for f in (root / APP_DIR / "imports").glob("*.json"):
        old = ImportPlan.model_validate_json(f.read_text(encoding="utf-8"))
        # Only attached outputs count: cancelled imports remain resumable.
        for g in old.groups:
            for source in g.files:
                output_table = "data" if old.mode == "managed" else source.table
                if source.outputs and all((p, output_table) in tables for p in source.outputs):
                    tables.add((source.path, source.table))
                    if source.digest:
                        hashes.add(f"{source.digest}:{source.table}")
    return tables, hashes


@method("project.import_plan", ImportRef, ImportPlan)
def import_plan(p: ImportRef) -> ImportPlan:
    root, _ = _locate(Path(p.path))
    return ImportPlan.model_validate_json(_file(root, p.import_id).read_text(encoding="utf-8"))


def _review_reader(group: ImportGroup, path: Path) -> Stream:
    return Stream.model_validate(
        {
            "id": "review",
            "format": group.format,
            "files": [str(path)],
            "sampling": "1 s",
            "timestamp": TimestampSpec(column=group.timestamp),
        }
    )


@method("project.prepare_import", PrepareParams, Prepared)
def prepare(p: PrepareParams) -> Prepared:
    root, station = _locate(Path(p.path))
    sources = [Path(s).expanduser().resolve() for s in p.sources]
    for source in sources:
        if not source.exists():
            raise ValueError(f"{source} does not exist")
    plan = ImportPlan(id=uuid4().hex, station_hash=_hash(station), status="preparing")

    def work(ctx: jobs.Context) -> None:
        _save(root, plan)
        known, _ = _known(root, station)
        signatures: dict[tuple, ImportGroup] = {}
        index = Index(root)
        journal = _Journal(root, plan)
        try:
            candidates = _candidates(sources, ctx)
            for number, path in enumerate(candidates):
                if ctx.cancel.cancelled:
                    break
                plan.current = str(path)
                journal.note()
                ctx.progress(number, len(candidates), path.name)
                try:
                    kind = sniff(path)
                    tables = vortice.file_tables(path)
                    if tables and all((str(path), table) in known for table in tables):
                        plan.excluded.append(
                            Excluded(
                                path=str(path),
                                reason="Already attached to this station",
                                status="already_attached",
                            )
                        )
                        continue
                    if kind == "csv" and path.suffix.lower() not in {".csv", ".dat", ".txt"}:
                        plan.excluded.append(
                            Excluded(
                                path=str(path),
                                reason="Not a supported data file",
                                status="not_data",
                            )
                        )
                        continue
                    stamp = path.stat()
                    info = vortice.inspect(path, strict=True)
                    if not info.records or info.first is None:
                        raise ValueError("No timestamped data records")
                    facts = vortice.read_facts(path)
                    identity = [
                        f"{f.key}: {f.value}"
                        for f in facts
                        if f.key
                        in {
                            "station.name",
                            "site.name",
                            "logger.id",
                            "logger.model",
                            "logger.serial",
                            "logger.program",
                            "logger.table",
                        }
                    ]
                    units = tuple(
                        (f.key, str(f.value)) for f in facts if f.key.startswith("column.")
                    )
                    key = (
                        kind,
                        info.columns,
                        info.timestamp,
                        info.step_s,
                        tuple(identity),
                        units,
                    )
                    group = signatures.get(key)
                    if group is None:
                        n = len(plan.groups) + 1
                        ids = {s.id for s in _streams(station)[0]} | {g.id for g in plan.groups}
                        while f"import_{n}" in ids:
                            n += 1
                        step = info.step_s
                        sampling = (
                            f"{1 / step:g} Hz"
                            if step and step <= 1
                            else f"{step:g} s"
                            if step
                            else ""
                        )
                        group = ImportGroup(
                            id=f"import_{n}",
                            format=kind,
                            columns=list(info.columns),
                            timestamp=info.timestamp,
                            step_s=step,
                            sampling=sampling,
                            identity=identity,
                            files=[],
                        )
                        signatures[key] = group
                        plan.groups.append(group)
                    after = path.stat()
                    if (stamp.st_size, stamp.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
                        raise ValueError("Source changed during inspection; review it again")
                    if (str(path), "data") not in known:
                        index.remember(
                            info, stamp.st_size, stamp.st_mtime_ns, _review_reader(group, path)
                        )
                        group.files.append(
                            Source(
                                path=str(path),
                                size=stamp.st_size,
                                mtime_ns=stamp.st_mtime_ns,
                                records=info.records,
                            )
                        )
                    if "biomet" in vortice.file_tables(path):
                        bio = vortice.inspect(path, strict=True, table="biomet")
                        bio_units = tuple(
                            (f.key, str(f.value)) for f in vortice.read_facts(path, table="biomet")
                        )
                        bio_key = (
                            "ghg_biomet",
                            bio.columns,
                            bio.step_s,
                            tuple(identity),
                            bio_units,
                        )
                        bio_group = signatures.get(bio_key)
                        if bio_group is None:
                            n = len(plan.groups) + 1
                            ids = {s.id for s in _streams(station)[0]} | {g.id for g in plan.groups}
                            while f"import_{n}" in ids:
                                n += 1
                            bio_group = ImportGroup(
                                id=f"import_{n}",
                                format="ghg_biomet",
                                columns=list(bio.columns),
                                timestamp=bio.timestamp,
                                step_s=bio.step_s,
                                sampling=f"{bio.step_s:g} s" if bio.step_s else "",
                                identity=identity,
                                files=[],
                            )
                            signatures[bio_key] = bio_group
                            plan.groups.append(bio_group)
                        if (str(path), "biomet") not in known:
                            index.remember(
                                bio,
                                stamp.st_size,
                                stamp.st_mtime_ns,
                                _review_reader(bio_group, path),
                            )
                            bio_group.files.append(
                                Source(
                                    path=str(path),
                                    table="biomet",
                                    size=stamp.st_size,
                                    mtime_ns=stamp.st_mtime_ns,
                                    records=bio.records,
                                )
                            )
                except Exception as e:
                    plan.excluded.append(
                        Excluded(path=str(path), reason=str(e) or type(e).__name__)
                    )
                journal.note()
                if number % 200 == 199:
                    index.save()
            if ctx.cancel.cancelled:
                plan.status = "cancelled"
                return
            # One GHG archive can be attached as high frequency data first and
            # biomet later (or vice versa). A source path alone is not its identity.
            plan.groups = [group for group in plan.groups if group.files]
            plan.status = "ready"
        except Exception as e:
            plan.status, plan.error = "failed", str(e)
            raise
        finally:
            index.save()
            _save(root, plan)

    job = jobs.start(f"project:{root}", work)
    return Prepared(job=job.job, import_id=plan.id)


def _unchanged(source: Source) -> None:
    stamp = Path(source.path).stat()
    if (stamp.st_size, stamp.st_mtime_ns) != (source.size, source.mtime_ns):
        raise ValueError(f"Source changed since review: {source.path}. Review the sources again.")


def _verified_copy(source: Source, selection: Selection) -> bool:
    if not source.outputs or not source.output_hashes:
        return False
    records = 0
    for name in source.outputs:
        output = Path(name)
        if not output.is_file() or _hash(output) != source.output_hashes.get(name):
            raise ValueError(f"A verified import copy changed or is missing: {output}")
        meta = pl.read_parquet_metadata(output)
        if (
            meta.get("vortice.source.sha256") != source.digest
            or meta.get("vortice.source.table") != source.table
            or meta.get("vortice.timestamp.timezone") != selection.timezone
        ):
            raise ValueError(f"A verified import copy has different provenance: {output}")
        records += pl.scan_parquet(output).select(pl.len()).collect().item()
    if records != source.records:
        raise ValueError(f"Verified record count changed: {source.path}")
    return True


@method("project.import_data", ApplyParams, jobs.Job)
def apply(p: ApplyParams) -> jobs.Job:
    root, station = _locate(Path(p.path))
    plan = import_plan(p)
    if plan.status not in {"ready", "cancelled", "failed", "importing", "complete"}:
        raise ValueError("Wait for source inspection to finish")
    if not p.confirmed:
        raise ValueError("Confirm sampling and timestamp timezone before adding data")
    selected = {s.id: s for s in p.selections}
    if len(selected) != len(p.selections) or not set(selected) <= {g.id for g in plan.groups}:
        raise ValueError("Invalid stream selection")
    for selection in selected.values():
        validate_zone(selection.timezone)
        if interval_us(selection.sampling) <= 0:
            raise ValueError("Sampling interval must be positive")
    editor = vortice.station.load(station)
    existing = {s.id: s for s in editor.station.streams}
    from .project import open_project

    layouts = {
        s.id: [set(layout.columns) for layout in s.layouts]
        for s in open_project(ProjectParams(path=str(root))).streams
    }
    for group in plan.groups:
        selection = selected.get(group.id)
        if selection is None or selection.target is None:
            continue
        target = existing.get(selection.target)
        if target is None:
            raise ValueError(f"Unknown target stream: {selection.target}")
        expected_format = "parquet" if p.mode == "managed" else group.format
        if target.format != expected_format or set(group.columns) not in layouts.get(target.id, []):
            raise ValueError(
                "Stream format/columns differ. Create a new stream and review mappings."
            )
        if (
            interval_us(target.sampling) != interval_us(selection.sampling)
            or (
                group.step_s is not None
                and interval_us(target.sampling) != round(group.step_s * 1_000_000)
            )
            or target.timestamp.timezone != selection.timezone
            or target.timestamp.column != group.timestamp
            or target.timestamp.reference != selection.reference
            or target.timestamp.format is not None
            or target.missing
            or (
                p.mode == "direct"
                and (target.delimiter != "," or target.header_rows != 0 or not target.has_header)
            )
        ):
            raise ValueError(
                "Stream reader, sampling or recorded clock differs. Review as a new stream."
            )
    if plan.mode is not None and (plan.mode != p.mode or plan.selections != p.selections):
        raise ValueError("To change a started import's settings, review the sources again")

    def work(ctx: jobs.Context) -> None:
        if plan.status == "complete":
            return
        # A crash after the atomic station write can be recognized safely.
        if plan.station_after and _hash(station) == plan.station_after:
            plan.status = "complete"
            _save(root, plan)
            return
        if _hash(station) != plan.station_hash:
            raise ValueError("Station changed since review; review the sources again")
        plan.mode, plan.selections, plan.status, plan.error = (
            p.mode,
            p.selections,
            "importing",
            None,
        )
        _save(root, plan)
        _, hashes = _known(root, station)
        index = Index(root)
        streams: list[Stream] = []
        additions: dict[str, list[str]] = {}
        total = sum(len(g.files) for g in plan.groups if g.id in selected)
        done = 0
        journal = _Journal(root, plan)

        def receipt() -> None:
            if p.mode == "managed":
                _save(root, plan)
            else:
                journal.note()

        try:
            for group in plan.groups:
                selection = selected.get(group.id)
                if selection is None:
                    continue
                outputs: list[str] = []
                for source in group.files:
                    if ctx.cancel.cancelled:
                        plan.status = "cancelled"
                        return
                    plan.current = source.path
                    receipt()
                    ctx.progress(done, total, Path(source.path).name)
                    _unchanged(source)
                    if p.mode == "managed":
                        if shutil.disk_usage(root).free < max(5 << 30, source.size * 4):
                            raise ValueError("Insufficient free disk space for a verified import")
                        if not source.digest:
                            source.digest = _hash(Path(source.path), ctx.cancel)
                        if f"{source.digest}:{source.table}" in hashes:
                            plan.excluded.append(
                                Excluded(
                                    path=source.path,
                                    reason="Identical source content already imported",
                                    status="already_attached",
                                )
                            )
                            done += 1
                            ctx.progress(done, total, Path(source.path).name)
                            continue
                        if _verified_copy(source, selection):
                            ctx.progress(
                                done, total, f"Reusing verified copy: {Path(source.path).name}"
                            )
                        else:
                            result = vortice.convert_file(
                                source.path,
                                root / "data" / group.id / plan.id,
                                timezone=selection.timezone,
                                table=source.table,
                                cancel=ctx.cancel,
                            )
                            if (
                                result.records != source.records
                                or result.source_hash != source.digest
                            ):
                                raise ValueError(f"Source changed since review: {source.path}")
                            source.outputs = [str(f.resolve()) for f in result.files]
                            # Finish the receipt of an already verified source even
                            # when stop was requested just after conversion returned.
                            source.output_hashes = {f: _hash(Path(f)) for f in source.outputs}
                        hashes.add(f"{source.digest}:{source.table}")
                    else:
                        source.outputs = [source.path]
                        # Review used the same decoder defaults. Timezone belief,
                        # interval convention and sampling do not alter recorded
                        # values or the exact summary, so reuse it under this reader.
                        target = existing.get(selection.target or "") or Stream(
                            id=group.id,
                            format=group.format,
                            files=[source.path],
                            sampling=selection.sampling,
                            timestamp=TimestampSpec(
                                column=group.timestamp,
                                timezone=selection.timezone,
                                reference=selection.reference,
                            ),
                        )
                        cached = index.fresh(
                            Path(source.path),
                            source.table,
                            _review_reader(group, Path(source.path)),
                        )
                        if cached is not None:
                            key = reader_key(target)
                            index.rows[index.key(Path(source.path), source.table, key)] = {
                                **cached,
                                "reader": key,
                            }
                    outputs.extend(source.outputs)
                    done += 1
                    receipt()
                    ctx.progress(done, total, Path(source.path).name)
                if outputs:
                    if selection.target is not None:
                        additions.setdefault(selection.target, []).extend(outputs)
                        continue
                    streams.append(
                        Stream(
                            id=group.id,
                            format="parquet" if p.mode == "managed" else group.format,
                            files=[
                                _relative(Path(f), station.parent) for f in dict.fromkeys(outputs)
                            ],
                            sampling=selection.sampling,
                            timestamp=TimestampSpec(
                                column=group.timestamp,
                                timezone=selection.timezone,
                                reference=selection.reference,
                            ),
                        )
                    )
            if ctx.cancel.cancelled:
                plan.status = "cancelled"
                return
            if _hash(station) != plan.station_hash:
                raise ValueError("Station changed during import; review the sources again")
            # No partially converted streams are ever attached. The candidate is
            # written through vortice and atomically becomes the station.
            candidate = _file(root, plan.id).with_suffix(".station.toml")
            updated = vortice.station.load(station).add_streams(streams)
            for ident, files in additions.items():
                stream = existing[ident]
                extended = stream.model_copy(
                    update={
                        "files": list(
                            dict.fromkeys(
                                [
                                    *stream.files,
                                    *(_relative(Path(f), station.parent) for f in files),
                                ]
                            )
                        )
                    }
                )
                updated = updated.update_stream(extended)
            updated.write(candidate)
            index.save()
            plan.station_after = _hash(candidate)
            _save(root, plan)
            os.replace(candidate, station)
            plan.status = "complete"
            _save(root, plan)
            attached = _streams(station)[0]
            scan_files(
                root,
                [],
                ctx,
                readers=[
                    (f, s)
                    for s in attached
                    if s.id in {selection.target or selection.id for selection in selected.values()}
                    for f in _discover(s, station.parent)[0]
                ],
            )
        except Exception as e:
            if ctx.cancel.cancelled:
                plan.status = "cancelled"
                return
            plan.status, plan.error = "failed", str(e) or type(e).__name__
            raise
        finally:
            _save(root, plan)

    return jobs.start(f"project:{root}", work)
