# SPDX-License-Identifier: AGPL-3.0-or-later
"""Independent run worker; configuration snapshots and outputs survive UI closure."""

from __future__ import annotations

import json
import sys
import threading
from dataclasses import asdict
from datetime import datetime
from pathlib import Path

import vortice

from .configuration import atomic_json
from .runs import RunRecord, folder, project_lock, verify_sources
from .runtime import physical_cores


def execute(root: Path, run_id: str, *, resume: bool = False) -> None:
    dest = folder(root, run_id)
    path = dest / "run.json"
    with project_lock(root):
        record = RunRecord.model_validate_json(path.read_text(encoding="utf-8"))
        record.status = "running"
        record.message = "Validating input snapshots"
        token = vortice.CancelToken()
        finished = threading.Event()

        def save() -> None:
            atomic_json(path, record.model_dump())

        def poll_cancel() -> None:
            while not finished.wait(0.2):
                if json.loads((dest / "cancel.json").read_text())["requested"]:
                    token.cancel()
                    return

        threading.Thread(target=poll_cancel, daemon=True).start()

        def event(e) -> None:
            kind = type(e).__name__
            data = json.loads(json.dumps(asdict(e), default=str))
            record.events = [*record.events[-198:], {"kind": kind, **data}]
            with (dest / "events.jsonl").open("a", encoding="utf-8") as f:
                f.write(json.dumps({"kind": kind, **data}) + "\n")
            if isinstance(e, vortice.PlanReady):
                record.total += e.periods
                record.message = f"{e.system}: {e.periods} periods, {e.blocks} blocks"
            elif isinstance(e, vortice.PeriodFinished):
                record.progress += 1
                record.message = f"{e.system} {e.period}: {e.status}" + (
                    f" · {e.reason}" if e.reason else ""
                )
            elif isinstance(e, (vortice.FitStarted, vortice.FitFinished)):
                record.message = f"{kind}: {e.system} · {e.kind}"
            elif isinstance(e, vortice.Warning):
                record.message = f"{e.code}: {e.message}"
            if isinstance(e, vortice.BlockReused):
                record.summary["reused"] = int(record.summary.get("reused", 0)) + e.periods
            save()

        try:
            verify_sources(dest / "input")
            # Re-detect in the actual worker: resumes and old records must follow
            # the same policy, even after moving to another machine.
            record.options["workers"] = physical_cores()
            record.total = record.progress = 0
            record.summary = {}
            save()
            options = record.options
            periods = (
                vortice.Periods(
                    datetime.fromisoformat(options["start"]) if options["start"] else None,
                    datetime.fromisoformat(options["end"]) if options["end"] else None,
                )
                if options["start"] or options["end"]
                else None
            )
            result = vortice.run(
                vortice.load(dest / "input" / "processing.toml"),
                periods=periods,
                workers=options["workers"],
                block=options["block"],
                fail_fast=options["fail_fast"],
                resume=resume,
                reuse=options.get("cache"),
                output=dest / "output",
                cancel=token,
                on_event=event,
            )
            verify_sources(dest / "input")
            reused = record.summary.get("reused", 0)
            record.summary = {**asdict(result.summary), "reused": reused}
            record.status = "cancelled" if result.summary.cancelled else "complete"
            if options.get("mode", "run") != "run" and result.summary.periods == 0:
                record.status = "failed"
                record.error = "No periods were produced; the published output was retained."
            record.message = (
                f"{result.summary.ok} periods OK, {result.summary.skipped} skipped, "
                f"{result.summary.errors} errors"
            )
        except Exception as e:
            import traceback

            traceback.print_exc()
            record.status, record.error = "failed", str(e)
        finally:
            finished.set()
            record.finished = datetime.now().astimezone().isoformat()
            if (
                record.status == "complete"
                and not record.summary.get("errors")
                and record.options.get("mode", "run") != "run"
            ):
                # Stay active until the current-output pointer is durable. Readers
                # must not observe success before publication has finished.
                record.status = "running"
                save()
                try:
                    from .processing import publish

                    publish(root, record)
                    record.status = "complete"
                except Exception as e:
                    record.status, record.error = "failed", f"Publishing output: {e}"
            save()


if __name__ == "__main__":
    execute(Path(sys.argv[1]), sys.argv[2], resume="--resume" in sys.argv)
