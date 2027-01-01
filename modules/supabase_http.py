"""Shared keep-alive HTTP client for Supabase (GoTrue / PostgREST) calls.

Bare ``requests.get/post/...`` builds a throwaway ``Session`` and opens a fresh TCP + TLS connection on
every call. These wrappers reuse one pooled ``requests.Session`` per process instead.

Deliberately NOT done here: no session-level auth, headers, or cookies (the per-user Bearer token must
stay in each call's own ``headers=``), and no automatic retries (adapter ``max_retries`` is 0, matching
the bare ``requests`` default). The wrappers have the same signature and behavior as ``requests.<verb>``;
callers keep passing their own ``timeout=``.

The session is created lazily on first use (never at import), so each uvicorn worker process builds its
own after fork. ``_reset_after_fork`` also drops an inherited session in a forked child.
"""

from __future__ import annotations

import os
import threading
from typing import Any

import requests
from requests.adapters import HTTPAdapter

_SESSION: requests.Session | None = None
_SESSION_LOCK = threading.Lock()


def _session() -> requests.Session:
    global _SESSION
    if _SESSION is None:
        with _SESSION_LOCK:
            if _SESSION is None:
                session = requests.Session()
                adapter = HTTPAdapter(pool_connections=4, pool_maxsize=100, max_retries=0)  # one per request thread (REQUEST_THREADS)
                session.mount("https://", adapter)
                session.mount("http://", adapter)
                _SESSION = session
    return _SESSION


def _reset_after_fork() -> None:
    global _SESSION, _SESSION_LOCK
    _SESSION = None
    _SESSION_LOCK = threading.Lock()


if hasattr(os, "register_at_fork"):
    os.register_at_fork(after_in_child=_reset_after_fork)


def _request(method: str, url: str, **kwargs: Any) -> requests.Response:
    session = _session()
    try:
        return session.request(method, url, **kwargs)
    finally:
        # Connection pooling is the point; cookie state is not. Never let Set-Cookie leak across callers.
        session.cookies.clear()


def get(url: str, params: Any = None, **kwargs: Any) -> requests.Response:
    kwargs.setdefault("allow_redirects", True)
    return _request("GET", url, params=params, **kwargs)


def post(url: str, data: Any = None, json: Any = None, **kwargs: Any) -> requests.Response:
    return _request("POST", url, data=data, json=json, **kwargs)


def put(url: str, data: Any = None, **kwargs: Any) -> requests.Response:
    return _request("PUT", url, data=data, **kwargs)


def patch(url: str, data: Any = None, **kwargs: Any) -> requests.Response:
    return _request("PATCH", url, data=data, **kwargs)


def delete(url: str, **kwargs: Any) -> requests.Response:
    return _request("DELETE", url, **kwargs)
