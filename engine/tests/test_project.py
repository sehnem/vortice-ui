# SPDX-License-Identifier: AGPL-3.0-or-later
import threading
from datetime import datetime, timedelta
from pathlib import Path

import pytest

from vortice_ui_engine import jobs, methods
from vortice_ui_engine.project import (
    CreateParams,
    FilesParams,
    Index,
    ProjectParams,
    create,
    data_files,
    open_project,
    scan_files,
    site_overview,
    stream_files,
)

HEAD = '"TOA5","CS_120","CR3000","1234","CR3000.Std.32","CPU:ec.CR3","5678","ts_data"\n'


def toa5(path: Path, start: datetime, n: int, columns=("Ux", "Uz")) -> Path:
    lines = [HEAD, ",".join(f'"{c}"' for c in ("TIMESTAMP", "RECORD", *columns)) + "\n"]
    lines.append(",".join('"m/s"' if c.startswith("U") else '""' for c in ("TS", "RN", *columns)))
    lines += ["\n", ",".join('""' for _ in range(len(columns) + 2)) + "\n"]
    for i in range(n):
        t = start + timedelta(milliseconds=100 * i)
        vals = ",".join(f"{0.1 * i + k:.2f}" for k in range(len(columns)))
        lines.append(f'"{t.isoformat(sep=" ", timespec="milliseconds")}",{i},{vals}\n')
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(lines))
    return path


T0 = datetime(2025, 1, 15, 10, 0)


@pytest.fixture
def data(tmp_path: Path) -> Path:
    d = tmp_path / "raw" / "hf"
    toa5(d / "a.dat", T0, 50)
    toa5(d / "b.dat", T0 + timedelta(seconds=5), 50)  # continues a.dat
    (d / "README.md").write_text("notes")
    return d


def test_an_empty_project_has_the_layout_a_station_and_a_default_variant(tmp_path: Path):
    info = create(CreateParams(path=str(tmp_path / "p"), name="Fazenda"))
    root = tmp_path / "p"
    for d in ("processing", "series", "fits", "runs", "attachments", ".vortice-ui"):
        assert (root / d).is_dir()
    assert info.site == "Fazenda" and info.variants == ["default"] and info.streams == []
    assert info.problems == [] and info.station == "station.toml"
    assert "TODO" in (root / "station.toml").read_text()


def test_site_overview_only_reads_cached_metadata(tmp_path, data, monkeypatch):
    import vortice

    from vortice_ui_engine import project as project_module

    root = tmp_path / "site"
    create(CreateParams(path=str(root), name="Cached site", sources=[str(data)]))
    scan_files(root, [data / "a.dat", data / "b.dat"])

    def forbidden(*args, **kwargs):
        raise AssertionError("Home must not discover or decode data files")

    monkeypatch.setattr(project_module, "_discover", forbidden)
    monkeypatch.setattr(vortice, "inspect", forbidden)
    summary = site_overview(ProjectParams(path=str(root)))
    assert summary.site == "Cached site"
    assert len(summary.streams) == 1
    assert summary.streams[0].indexed_files == 2
    assert summary.streams[0].records == 100
    assert summary.streams[0].last == T0 + timedelta(seconds=9.9)
    assert summary.last_run is None and summary.crops == 0


def test_a_project_from_data_drafts_its_stream_and_describes_it_after_a_scan(
    tmp_path: Path, data: Path
):
    root = tmp_path / "raw"  # the data inside the project: written relative
    info = create(CreateParams(path=str(root), name="site", sources=[str(data)]))
    assert "hf" in (root / "station.toml").read_text().split("paths")[1].split("\n")[0]
    (s,) = info.streams
    assert s.format == "toa5" and s.files == 2 and s.scanned == 0 and s.sampling == "10 Hz"
    scan_files(root, [data / "a.dat", data / "b.dat"])
    (s,) = open_project(ProjectParams(path=str(root))).streams
    assert (s.scanned, s.records, s.unreadable) == (2, 100, 0)
    assert s.first == T0 and s.last == T0 + timedelta(seconds=9.9)
    assert len(s.coverage) == 1  # contiguous files: one span
    assert [(lay.columns, lay.step_s, lay.files) for lay in s.layouts] == [
        (["RECORD", "Ux", "Uz"], 0.1, 2)
    ]


def test_layout_changes_gaps_and_unreadable_files_are_shown(tmp_path: Path, data: Path):
    toa5(data / "c.dat", T0 + timedelta(hours=1), 20, columns=("Ux", "Uz", "Ts"))
    (data / "d.dat").write_text('"TOA5","x"\nbroken')
    root = tmp_path / "p"
    create(CreateParams(path=str(root), name="site", sources=[str(data)]))
    page = stream_files(FilesParams(path=str(root), stream="hf"))
    scan_files(root, [Path(f.path) for f in page.files])
    (s,) = open_project(ProjectParams(path=str(root))).streams
    assert s.files == 4 and s.unreadable == 1 and any("d.dat" in i for i in s.issues)
    assert len(s.coverage) == 2  # an hour without data
    assert [lay.files for lay in s.layouts] == [2, 1]
    assert s.layouts[1].columns[-1] == "Ts" and s.layouts[1].since == T0 + timedelta(hours=1)
    names = [f.name for f in stream_files(FilesParams(path=str(root), stream="hf")).files]
    assert names == ["a.dat", "b.dat", "c.dat", "d.dat"]  # time order; unreadable last


def test_a_changed_file_is_read_again(tmp_path: Path, data: Path):
    root = tmp_path / "p"
    create(CreateParams(path=str(root), name="site", sources=[str(data)]))
    scan_files(root, [data / "a.dat", data / "b.dat"])
    toa5(data / "b.dat", T0 + timedelta(seconds=5), 80)
    assert open_project(ProjectParams(path=str(root))).streams[0].scanned == 1
    scan_files(root, [data / "a.dat", data / "b.dat"])
    s = open_project(ProjectParams(path=str(root))).streams[0]
    assert (s.scanned, s.records) == (2, 130)
    assert len(Index(root).rows) == 2


def test_a_missing_data_folder_is_named(tmp_path: Path, data: Path):
    root = tmp_path / "p"
    create(CreateParams(path=str(root), name="site", sources=[str(data)]))
    for f in data.iterdir():
        f.unlink()
    data.rmdir()
    (s,) = open_project(ProjectParams(path=str(root))).streams
    assert s.files == 0 and s.missing == [str(data)]


def test_a_project_opens_from_its_folder_station_or_variant(tmp_path: Path):
    root = tmp_path / "p"
    create(CreateParams(path=str(root), name="site"))
    for p in (root, root / "station.toml", root / "processing" / "default.toml"):
        assert open_project(ProjectParams(path=str(p))).root == str(root)
    with pytest.raises(ValueError, match="not a project"):
        open_project(ProjectParams(path=str(tmp_path)))
    with pytest.raises(ValueError, match="already holds a station"):
        create(CreateParams(path=str(root), name="again"))


def test_a_station_that_does_not_load_still_lists_its_streams(tmp_path: Path, data: Path):
    root = tmp_path / "p"
    create(CreateParams(path=str(root), name="site", sources=[str(data)]))
    st = root / "station.toml"
    st.write_text(st.read_text().replace("latitude_deg = 0.0", "latitude_deg = 123.0"))
    info = open_project(ProjectParams(path=str(root)))
    assert info.problems and "latitude" in info.problems[0] and len(info.streams) == 1


def test_adding_a_folder_takes_its_data_files_only(data: Path):
    (data / ".hidden.dat").write_text("x")
    (data / ".git").mkdir()
    toa5(data / ".git" / "x.dat", T0, 3)
    assert [f.name for f in data_files([str(data)])] == ["a.dat", "b.dat"]


def test_the_scan_job_reports_progress_and_done(tmp_path: Path, data: Path):
    root = tmp_path / "p"
    create(CreateParams(path=str(root), name="site", sources=[str(data)]))
    sent: list[dict] = []
    finished = threading.Event()

    def send(msg: dict) -> None:
        sent.append(msg)
        if msg["method"] == "job.done":
            finished.set()

    methods.set_sender(send)
    try:
        from vortice_ui_engine.project import scan

        job = scan(ProjectParams(path=str(root))).job
        assert finished.wait(30)
    finally:
        methods.set_sender(None)
    progress = [m["params"] for m in sent if m["method"] == "job.progress"]
    done = [m["params"] for m in sent if m["method"] == "job.done"]
    assert progress[0] == {"job": job, "done": 0, "total": 2, "message": ""}
    assert progress[-1]["done"] == 2
    assert done == [{"job": job, "ok": True, "cancelled": False, "error": None}]
    assert open_project(ProjectParams(path=str(root))).streams[0].scanned == 2


def test_one_job_per_key_and_cancel_stops_it():
    release = threading.Event()
    stopped = threading.Event()

    def work(ctx: jobs.Context) -> None:
        while not ctx.cancel.cancelled and not release.is_set():
            release.wait(0.01)
        stopped.set()

    job = jobs.start("scan:/x", work)
    with pytest.raises(jobs.Busy, match="already being worked on"):
        jobs.start("scan:/x", work)
    assert jobs.cancel(job).ok
    assert stopped.wait(5)
    release.set()


def test_the_name_given_wins_over_the_one_the_files_state(tmp_path: Path, data: Path):
    info = create(CreateParams(path=str(tmp_path / "p"), name="Fazenda", sources=[str(data)]))
    text = (tmp_path / "p" / "station.toml").read_text()
    assert info.site == "Fazenda"
    assert 'name = "Fazenda"' in text
