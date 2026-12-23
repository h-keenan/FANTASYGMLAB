"""modules.supabase_http: one pooled Session per process, same behavior as bare requests.<verb>."""

from __future__ import annotations

import re
import threading
from pathlib import Path
from unittest.mock import Mock, patch

import pytest
import requests

from modules import supabase_http

ROOT = Path(__file__).resolve().parents[1]
MIGRATED = ("modules/auth_supabase.py", "modules/account_store.py")


@pytest.fixture(autouse=True)
def _fresh_session():
    supabase_http._SESSION = None
    yield
    supabase_http._SESSION = None


def test_session_is_created_lazily_once_and_reused():
    assert supabase_http._SESSION is None
    first = supabase_http._session()
    assert supabase_http._session() is first
    adapter = first.get_adapter("https://example.supabase.co")
    assert adapter._pool_connections == 4
    assert adapter._pool_maxsize == 32
    assert adapter.max_retries.total == 0


def test_session_creation_is_single_under_threads():
    seen = []
    barrier = threading.Barrier(8)

    def grab():
        barrier.wait()
        seen.append(supabase_http._session())

    threads = [threading.Thread(target=grab) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len({id(s) for s in seen}) == 1


def test_session_carries_no_auth_or_cookie_state():
    session = supabase_http._session()
    assert session.auth is None
    assert "Authorization" not in session.headers
    assert len(session.cookies) == 0


@pytest.mark.parametrize("verb", ["get", "post", "put", "patch", "delete"])
def test_wrappers_forward_args_and_return_response_untouched(verb):
    response = Mock(name="response")
    with patch.object(requests.Session, "request", return_value=response) as request:
        out = getattr(supabase_http, verb)(
            "https://x.supabase.co/rest/v1/t", headers={"a": "b"}, timeout=7
        )
    assert out is response
    args, kwargs = request.call_args
    assert args == (verb.upper(), "https://x.supabase.co/rest/v1/t")
    assert kwargs["headers"] == {"a": "b"}
    assert kwargs["timeout"] == 7


def test_json_params_and_data_are_forwarded():
    with patch.object(requests.Session, "request", return_value=Mock()) as request:
        supabase_http.post("https://x/y", json={"k": 1}, params={"p": "q"}, timeout=3)
        supabase_http.get("https://x/y", params={"p": "q"}, timeout=3)
    post_kwargs = request.call_args_list[0].kwargs
    assert post_kwargs["json"] == {"k": 1} and post_kwargs["params"] == {"p": "q"}
    assert request.call_args_list[1].kwargs["params"] == {"p": "q"}


def test_no_authorization_or_cookie_leaks_between_calls():
    sent = []

    def fake_send(self, prepared, **kwargs):
        sent.append(dict(prepared.headers))
        resp = requests.Response()
        resp.status_code = 200
        resp._content = b"{}"
        resp.headers["Set-Cookie"] = "sb=secret"
        resp.url = prepared.url
        return resp

    with patch.object(requests.adapters.HTTPAdapter, "send", fake_send):
        supabase_http.get("https://x.supabase.co/auth/v1/user", headers={"Authorization": "Bearer A"}, timeout=5)
        supabase_http.get("https://x.supabase.co/auth/v1/user", headers={"Authorization": "Bearer B"}, timeout=5)
        supabase_http.get("https://x.supabase.co/auth/v1/user", timeout=5)
    assert sent[0]["Authorization"] == "Bearer A"
    assert sent[1]["Authorization"] == "Bearer B"
    assert "Authorization" not in sent[2]
    assert "Cookie" not in sent[2]
    assert len(supabase_http._session().cookies) == 0


@pytest.mark.parametrize("exc", [requests.ConnectionError("down"), requests.Timeout("slow"), requests.HTTPError("bad")])
def test_requests_exceptions_propagate_unchanged(exc):
    with patch.object(requests.Session, "request", side_effect=exc):
        with pytest.raises(type(exc)) as caught:
            supabase_http.get("https://x/y", timeout=1)
    assert caught.value is exc


def test_migrated_modules_make_no_bare_requests_http_calls():
    pattern = re.compile(r"\brequests\.(get|post|put|patch|delete)\(")
    for rel in MIGRATED:
        text = (ROOT / rel).read_text(encoding="utf-8")
        assert not pattern.search(text), f"{rel} must call modules.supabase_http, not bare requests.<verb>"
        assert "supabase_http" in text
