# SPDX-License-Identifier: AGPL-3.0-or-later
"""Jobs: work that takes long (scanning a project's files, later checks, fits and
exports). A method starts one and answers at once with its id; the job reports
`job.progress` while it works and `job.done` once, and `jobs.cancel` asks it to stop
between items. Two jobs never share a key (one scan per project at a time)."""

from __future__ import annotations

import itertools
import threading
import traceback
from collections.abc import Callable

import vortice
from pydantic import BaseModel, Field

from .methods import method, notification, notify


class Job(BaseModel):
    job: str = Field(description="The job's id, named in its notifications.")


class Progress(BaseModel):
    job: str
    done: int
    total: int
    message: str = ""


class Done(BaseModel):
    job: str
    ok: bool
    cancelled: bool = False
    error: str | None = None


class Ok(BaseModel):
    ok: bool


notification("job.progress", Progress)
notification("job.done", Done)


class Context:
    """What a job's function gets: its id, a cancel token and a progress reporter."""

    def __init__(self, job: str) -> None:
        self.job = job
        self.cancel = vortice.CancelToken()

    def progress(self, done: int, total: int, message: str = "") -> None:
        notify("job.progress", Progress(job=self.job, done=done, total=total, message=message))


_ids = itertools.count(1)
_lock = threading.Lock()
_running: dict[str, tuple[str, Context]] = {}  # job id -> (key, context)


class Busy(RuntimeError):
    pass


def start(key: str, work: Callable[[Context], None]) -> Job:
    """Runs `work` on its own thread. `key` names what it works on: a second job with
    the same key while one runs is refused (Busy, naming the running job)."""
    with _lock:
        for jid, (k, _) in _running.items():
            if k == key:
                raise Busy(f"{key} is already being worked on (job {jid})")
        ctx = Context(f"j{next(_ids)}")
        _running[ctx.job] = (key, ctx)

    def body() -> None:
        try:
            work(ctx)
            done = Done(job=ctx.job, ok=not ctx.cancel.cancelled, cancelled=ctx.cancel.cancelled)
        except Exception as e:
            traceback.print_exc()  # stderr: the app's log
            done = Done(job=ctx.job, ok=False, error=str(e) or type(e).__name__)
        with _lock:
            _running.pop(ctx.job, None)
        notify("job.done", done)

    threading.Thread(target=body, name=f"job-{ctx.job}", daemon=True).start()
    return Job(job=ctx.job)


@method("jobs.cancel", Job, Ok)
def cancel(p: Job) -> Ok:
    """Asks a job to stop; it stops between items and reports `job.done` cancelled.
    False when no such job runs (it already finished)."""
    with _lock:
        hit = _running.get(p.job)
    if hit is None:
        return Ok(ok=False)
    hit[1].cancel.cancel()
    return Ok(ok=True)
