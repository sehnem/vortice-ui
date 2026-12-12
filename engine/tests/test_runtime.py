# SPDX-License-Identifier: AGPL-3.0-or-later
"""Physical topology and enforced process/thread policy."""

import pytest
from vortice._threads import THREAD_VARS

from vortice_ui_engine import runtime
from vortice_ui_engine.runs import CheckParams, StartRun


def test_smt_siblings_and_restricted_affinity_count_each_physical_core_once(tmp_path):
    for cpu, siblings in {0: "0,4", 4: "0,4", 1: "1,5", 5: "1,5"}.items():
        folder = tmp_path / f"cpu{cpu}" / "topology"
        folder.mkdir(parents=True)
        (folder / "thread_siblings_list").write_text(siblings)
    assert runtime._linux_cores({0, 1, 4, 5}, tmp_path) == 2
    assert runtime._linux_cores({4, 5}, tmp_path) == 2
    assert runtime._linux_cores({0, 4}, tmp_path) == 1


def test_linux_uses_available_physical_topology(monkeypatch):
    monkeypatch.setattr(runtime.sys, "platform", "linux")
    monkeypatch.setattr(runtime.os, "sched_getaffinity", lambda pid: {2, 6}, raising=False)

    def topology(cpus):
        assert cpus == {2, 6}
        return 1

    monkeypatch.setattr(runtime, "_linux_cores", topology)
    monkeypatch.setattr(runtime.psutil, "cpu_count", lambda **kwargs: pytest.fail("used fallback"))
    assert runtime.physical_cores() == 1


@pytest.mark.parametrize("platform", ["darwin", "win32", "linux"])
@pytest.mark.parametrize("count", [1, 8, 64])
def test_physical_count_has_no_32_core_cap_or_smt_multiplier(monkeypatch, platform, count):
    monkeypatch.setattr(runtime.sys, "platform", platform)

    def unavailable(*args):
        raise OSError("no sysfs")

    def detected(*, logical):
        assert logical is False
        return count

    monkeypatch.setattr(runtime, "_linux_cores", unavailable)
    monkeypatch.setattr(runtime.psutil, "cpu_count", detected)
    assert runtime.physical_cores() == count


def test_unknown_topology_does_not_silently_use_logical_threads(monkeypatch):
    monkeypatch.setattr(runtime.sys, "platform", "darwin")
    monkeypatch.setattr(runtime.psutil, "cpu_count", lambda **kwargs: None)
    with pytest.raises(ValueError, match="physical CPU cores"):
        runtime.physical_cores()


def test_worker_libraries_use_one_compute_thread_even_with_inherited_overrides(monkeypatch):
    for name in THREAD_VARS:
        monkeypatch.setenv(name, "16")
    monkeypatch.setenv("VORTICE_RUNTIME_TEST", "retained")
    env = runtime.worker_environment()
    assert all(env[name] == "1" for name in THREAD_VARS)
    assert env["VORTICE_RUNTIME_TEST"] == "retained"
    assert all(runtime.os.environ[name] == "16" for name in THREAD_VARS)


def test_workers_are_not_a_public_execution_option():
    for model in (CheckParams, StartRun):
        assert "workers" not in model.model_json_schema()["properties"]
    legacy = CheckParams.model_validate({"path": "/site", "workers": 1})
    assert "workers" not in legacy.model_dump()
