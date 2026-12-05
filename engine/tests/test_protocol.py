# SPDX-License-Identifier: AGPL-3.0-or-later
import io
import json
import subprocess
import sys

import pytest
import vortice

from vortice_ui_engine.protocol import BINARY, HEADER, JSON, ProtocolError, Writer, read_frame
from vortice_ui_engine.server import INVALID_REQUEST, METHOD_NOT_FOUND, serve


def _request(id_, method, params=None) -> bytes:
    payload = json.dumps({"jsonrpc": "2.0", "id": id_, "method": method, "params": params or {}})
    return HEADER.pack(len(payload), JSON) + payload.encode()


def _responses(raw: bytes) -> list[dict]:
    stream, out = io.BytesIO(raw), []
    while (frame := read_frame(stream)) is not None:
        assert frame[0] == JSON
        out.append(json.loads(frame[1]))
    return out


def _serve(data: bytes) -> list[dict]:
    out = io.BytesIO()
    serve(io.BytesIO(data), out)
    return _responses(out.getvalue())


def test_frames_round_trip_both_kinds():
    buf = io.BytesIO()
    w = Writer(buf)
    w.message({"a": 1})
    w.frame(BINARY, b"\x00\x01\x02")
    buf.seek(0)
    assert read_frame(buf) == (JSON, b'{"a":1}')
    assert read_frame(buf) == (BINARY, b"\x00\x01\x02")
    assert read_frame(buf) is None


@pytest.mark.parametrize(
    "raw",
    [HEADER.pack(10, JSON)[:3], HEADER.pack(10, JSON) + b"short", HEADER.pack(1, ord("X")) + b"x"],
)
def test_a_truncated_or_unknown_frame_is_an_error(raw: bytes):
    with pytest.raises(ProtocolError):
        read_frame(io.BytesIO(raw))


def test_hello_reports_the_versions():
    (r,) = _serve(_request(1, "app.hello"))
    assert r["id"] == 1 and r["result"]["vortice"] == vortice.__version__
    assert r["result"]["tob"], "tob is a dependency: TOB binaries always open"


def test_errors_keep_the_loop_going():
    bad = b"not json"
    data = HEADER.pack(len(bad), JSON) + bad + _request(2, "nope") + _request(3, "app.hello")
    a, b, c = _serve(data)
    assert a["error"]["code"] == -32700
    assert b["id"] == 2 and b["error"]["code"] == METHOD_NOT_FOUND
    assert c["id"] == 3 and "result" in c


def test_a_request_without_a_method_is_invalid():
    payload = b'{"jsonrpc": "2.0", "id": 4}'
    (r,) = _serve(HEADER.pack(len(payload), JSON) + payload)
    assert r["error"]["code"] == INVALID_REQUEST


def test_stdout_noise_never_reaches_the_protocol():
    """A library printing to stdout must not corrupt the frames."""
    code = (
        "import vortice_ui_engine.methods as m, vortice_ui_engine.__main__ as e\n"
        "orig = m.hello\n"
        "def noisy(p):\n"
        "    print('noise from a library')\n"
        "    return orig(p)\n"
        "m.METHODS['app.hello'] = m.Method('app.hello', m.NoParams, m.Hello, noisy)\n"
        "e.main()\n"
    )
    proc = subprocess.run(
        [sys.executable, "-c", code],
        input=_request(1, "app.hello"),
        capture_output=True,
        check=True,
    )
    (r,) = _responses(proc.stdout)
    assert r["result"]["engine"]
    assert b"noise from a library" in proc.stderr


def test_requests_run_concurrently_and_answer_by_id():
    """A slow call does not hold up a quick one sent after it."""
    import threading

    from vortice_ui_engine import methods as m

    release = threading.Event()

    def slow(_):
        release.wait(5)
        return m.Hello(engine="slow", vortice="", tob=None, python="")

    def quick(_):
        release.set()
        return m.Hello(engine="quick", vortice="", tob=None, python="")

    m.METHODS["t.slow"] = m.Method("t.slow", m.NoParams, m.Hello, slow)
    m.METHODS["t.quick"] = m.Method("t.quick", m.NoParams, m.Hello, quick)
    try:
        a, b = _serve(_request(1, "t.slow") + _request(2, "t.quick"))
    finally:
        del m.METHODS["t.slow"], m.METHODS["t.quick"]
    assert (a["id"], b["id"]) == (2, 1)  # the quick answer came first
