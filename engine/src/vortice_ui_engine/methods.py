# SPDX-License-Identifier: AGPL-3.0-or-later
"""The engine's methods. Each takes a pydantic params model and returns a pydantic
result model; together they are the contract the webview's types are generated from."""

from __future__ import annotations

import platform
from collections.abc import Callable
from dataclasses import dataclass
from importlib.metadata import PackageNotFoundError, version

import vortice
from pydantic import BaseModel

from . import __version__


class NoParams(BaseModel):
    pass


@dataclass(frozen=True)
class Method:
    name: str
    params: type[BaseModel]
    result: type[BaseModel]
    call: Callable[[BaseModel], BaseModel]


METHODS: dict[str, Method] = {}

# Notifications the engine sends (no id, no answer): their name and params model.
NOTIFICATIONS: dict[str, type[BaseModel]] = {}
_send: Callable[[dict], None] | None = None


def notification(name: str, params: type[BaseModel]) -> None:
    NOTIFICATIONS[name] = params


def set_sender(send: Callable[[dict], None] | None) -> None:
    """Where notifications go: the server's writer (unset: dropped, as in tests)."""
    global _send
    _send = send


def notify(name: str, params: BaseModel) -> None:
    assert name in NOTIFICATIONS, name
    if _send is not None:
        _send({"jsonrpc": "2.0", "method": name, "params": params.model_dump(mode="json")})


def method[P: BaseModel, R: BaseModel](name: str, params: type[P], result: type[R]):
    def register(fn: Callable[[P], R]) -> Callable[[P], R]:
        METHODS[name] = Method(name, params, result, fn)  # ty: ignore[invalid-argument-type]
        return fn

    return register


class Hello(BaseModel):
    engine: str
    vortice: str
    tob: str | None
    python: str


def _tob() -> str | None:
    try:
        return version("tob")
    except PackageNotFoundError:
        return None


@method("app.hello", NoParams, Hello)
def hello(_: NoParams) -> Hello:
    """The versions the app runs with; the first call after the engine starts."""
    return Hello(
        engine=__version__,
        vortice=vortice.__version__,
        tob=_tob(),
        python=platform.python_version(),
    )
