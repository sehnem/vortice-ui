# SPDX-License-Identifier: AGPL-3.0-or-later
"""Automatic process parallelism, independent of saved processing settings."""

from __future__ import annotations

import os
import sys
from pathlib import Path

import psutil
from vortice._threads import THREAD_VARS


def _linux_cores(cpus: set[int], root: Path = Path("/sys/devices/system/cpu")) -> int:
    # SMT siblings describe the same physical core. Intersect with the process's
    # allowed CPUs so a restricted process does not allocate inaccessible cores.
    siblings = {
        (root / f"cpu{cpu}" / "topology/thread_siblings_list").read_text().strip() for cpu in cpus
    }
    if not siblings or "" in siblings:
        raise ValueError("CPU topology is unavailable")
    return len(siblings)


def physical_cores() -> int:
    """All physical cores; never substitute the logical/hyperthread count."""
    if sys.platform.startswith("linux"):
        try:
            return _linux_cores(os.sched_getaffinity(0))
        except (OSError, ValueError, AttributeError):
            pass
    count = psutil.cpu_count(logical=False)
    if count is None or count < 1:
        raise ValueError("Could not detect physical CPU cores on this system")
    return count


def worker_environment() -> dict[str, str]:
    """Pin compute libraries before the independent worker imports them."""
    return {**os.environ, **dict.fromkeys(THREAD_VARS, "1")}
