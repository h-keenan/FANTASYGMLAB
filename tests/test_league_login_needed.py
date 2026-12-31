"""A saved Yahoo / private ESPN league whose login is missing, expired or refused is not "League not found".

The league routes answer 409 with the platform's own stable reason (reconnect_needed, private_league, espn_login_rejected) so
the apps can offer "Reconnect Yahoo" / "Sign in to ESPN". Other failures stay 404 / unchanged, and the reason is only ever read
from the caller's own request (no network, no other user's connection state).
"""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from cryptography.fernet import Fernet

from modules import espn_credentials, espn_leagues, external_leagues, yahoo_connect, yahoo_leagues
from modules.external_league_common import ExternalLeagueError

YAHOO_KEY = "yahoo:461.l.12345:2026"
ESPN_KEY = "espn:42654852:2026"
USER = {"id": "user-1", "_access_token": "token-a", "email": "gm@example.com"}


@pytest.fixture
def api(monkeypatch):
    pytest.importorskip("httpx")
    from fastapi.testclient import TestClient

    from services import mobile_api_service as svc

    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon-key-for-tests")
    monkeypatch.setenv("YAHOO_CLIENT_ID", "client-id-test")
    monkeypatch.setenv("YAHOO_CLIENT_SECRET", "client-secret-test")
    monkeypatch.setenv("ESPN_CREDENTIAL_KEY", Fernet.generate_key().decode())
    monkeypatch.delenv("YAHOO_CREDENTIAL_KEY", raising=False)
    monkeypatch.setitem(svc.app.dependency_overrides, svc.require_user, lambda: USER)
    monkeypatch.setattr(svc.auth_supabase, "is_configured", lambda *a, **k: True)
    monkeypatch.setattr(svc.auth_supabase, "fetch_auth_user_cached", lambda config, token: ({"id": f"user-of-{token}"}, ""))
    svc._YAHOO_LOGIN_MEMO.clear()
    svc._YAHOO_LOGIN_REASON.clear()
    svc._ESPN_LOGIN_MEMO.clear()
    external_leagues.clear_snapshot_caches()
    yield SimpleNamespace(client=TestClient(svc.app), svc=svc, mp=monkeypatch)
    external_leagues.clear_snapshot_caches()
    svc._YAHOO_LOGIN_MEMO.clear()
    svc._YAHOO_LOGIN_REASON.clear()
    svc._ESPN_LOGIN_MEMO.clear()


def _auth(token: str = "token-a") -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _no_network(*_a, **_k):
    raise AssertionError("a failed read must not touch the network again")


# --- Yahoo ------------------------------------------------------------------------------------


@pytest.mark.parametrize("why", ["not_connected", "reconnect_needed"])
def test_yahoo_league_without_a_working_login_says_reconnect(api, why):
    api.mp.setattr(yahoo_connect, "get_access_token", lambda *a, **k: (None, why))
    api.mp.setattr(yahoo_leagues, "fetch_provider", _no_network)
    for path in (f"/v1/leagues/{YAHOO_KEY}", f"/v1/leagues/{YAHOO_KEY}/rosters"):
        response = api.client.get(path, headers=_auth())
        body = response.json()
        assert response.status_code == 409, path
        assert body["reason"] == "reconnect_needed" and body["retryable"] is False
        assert body["error"] == yahoo_leagues.ERROR_MESSAGES["reconnect_needed"]
        assert "Retry-After" not in response.headers


def test_yahoo_refused_token_at_read_time_says_reconnect(api):
    api.mp.setattr(yahoo_connect, "get_access_token", lambda *a, **k: ("yahoo-access", ""))

    def refused(path, token):
        raise ExternalLeagueError("reconnect_needed", yahoo_leagues.ERROR_MESSAGES["reconnect_needed"])

    api.mp.setattr(yahoo_leagues, "fetch_provider", refused)
    response = api.client.get(f"/v1/leagues/{YAHOO_KEY}", headers=_auth())
    assert response.status_code == 409 and response.json()["reason"] == "reconnect_needed"


def test_yahoo_outage_is_not_reported_as_a_login_problem(api):
    # Yahoo down while refreshing the token, and Yahoo down at read time: neither is "reconnect".
    api.mp.setattr(yahoo_connect, "get_access_token", lambda *a, **k: (None, "yahoo_unavailable"))
    assert api.client.get(f"/v1/leagues/{YAHOO_KEY}", headers=_auth()).status_code == 404
    api.svc._YAHOO_LOGIN_MEMO.clear()
    api.svc._YAHOO_LOGIN_REASON.clear()
    api.mp.setattr(yahoo_connect, "get_access_token", lambda *a, **k: ("yahoo-access", ""))

    def down(path, token):
        raise ExternalLeagueError("yahoo_unavailable", "down")

    api.mp.setattr(yahoo_leagues, "fetch_provider", down)
    assert api.client.get(f"/v1/leagues/{YAHOO_KEY}", headers=_auth()).status_code == 404


def test_yahoo_login_state_never_leaks_to_another_request(api):
    tokens = {"token-a": (None, "reconnect_needed"), "token-b": ("yahoo-b", "")}
    api.mp.setattr(yahoo_connect, "get_access_token", lambda config, token, **k: tokens[token])

    def down(path, token):
        raise ExternalLeagueError("league_not_found", "gone")

    api.mp.setattr(yahoo_leagues, "fetch_provider", down)
    assert api.client.get(f"/v1/leagues/{YAHOO_KEY}", headers=_auth("token-a")).status_code == 409
    # The next caller has a login and a league that really is gone: plain 404, not user A's reconnect.
    assert api.client.get(f"/v1/leagues/{YAHOO_KEY}", headers=_auth("token-b")).status_code == 404
    # And a request that carries no bearer token binds nothing, so nothing is reported.
    assert api.client.get(f"/v1/leagues/{YAHOO_KEY}").status_code == 404


def test_missing_error_is_unchanged_for_sleeper_and_unknown_ids(api):
    from fastapi import HTTPException

    for league_id in ("never-fetched", "espn:1:2026", "mfl:1:2026"):
        err = api.svc._league_missing_error(league_id)
        assert isinstance(err, HTTPException) and err.status_code == 404 and err.detail == "League not found."


# --- ESPN -------------------------------------------------------------------------------------


def _private_factory(calls, *, accept_login=False):
    class ESPNAccessDenied(Exception):
        pass

    def factory(**kwargs):
        calls.append(kwargs)
        if accept_login and kwargs.get("espn_s2"):
            raise AssertionError("not used")
        raise ESPNAccessDenied("private")

    return factory


def test_private_espn_league_with_the_login_removed_says_private_league(api):
    calls: list[dict] = []
    api.mp.setattr(espn_leagues, "league_factory_provider", lambda: _private_factory(calls))
    api.mp.setattr(api.svc, "_resolve_espn_login", lambda token: None)
    for path in (f"/v1/leagues/{ESPN_KEY}", f"/v1/leagues/{ESPN_KEY}/rosters"):
        response = api.client.get(path, headers=_auth())
        body = response.json()
        assert response.status_code == 409, path
        assert body["reason"] == "private_league" and body["retryable"] is False
        assert body["error"] == espn_leagues.ERROR_MESSAGES["private_league"]
    # The first read learned the league is private; the second must not go back to ESPN.
    first = len(calls)
    api.client.get(f"/v1/leagues/{ESPN_KEY}", headers=_auth())
    assert len(calls) == first


def test_player_search_of_a_private_espn_league_needs_the_callers_own_login(api):
    """Search answers a private imported league only through the caller's own login binding: somebody else's private league
    (no saved login here) is the same 409 as every other league route, with no players in it."""

    calls: list[dict] = []
    api.mp.setattr(espn_leagues, "league_factory_provider", lambda: _private_factory(calls))
    api.mp.setattr(api.svc, "_resolve_espn_login", lambda token: None)
    for query in ("q=anyone", "ids=9221", "q=anyone&available_only=true"):
        response = api.client.get(f"/v1/leagues/{ESPN_KEY}/players/search?{query}", headers=_auth())
        body = response.json()
        assert response.status_code == 409, query
        assert body["reason"] == "private_league" and "players" not in body


def test_private_espn_league_with_a_rejected_login_says_so(api):
    calls: list[dict] = []
    creds = espn_credentials.normalize("AEB" + "x" * 60 + "%2Fabc", "{12345678-ABCD-4EF0-9876-0123456789AB}")

    class ESPNAccessDenied(Exception):
        pass

    def factory(**kwargs):
        calls.append(kwargs)
        raise ESPNAccessDenied("denied")

    api.mp.setattr(espn_leagues, "league_factory_provider", lambda: factory)
    api.mp.setattr(api.svc, "_resolve_espn_login", lambda token: ("user-a", creds))
    response = api.client.get(f"/v1/leagues/{ESPN_KEY}", headers=_auth())
    assert response.status_code == 409 and response.json()["reason"] == "espn_login_rejected"


def test_missing_or_down_espn_league_stays_404(api):
    class ESPNInvalidLeague(Exception):
        pass

    def gone(**kwargs):
        raise ESPNInvalidLeague("no such league")

    api.mp.setattr(espn_leagues, "league_factory_provider", lambda: gone)
    api.mp.setattr(api.svc, "_resolve_espn_login", lambda token: None)
    assert api.client.get(f"/v1/leagues/{ESPN_KEY}", headers=_auth()).status_code == 404

    def down(**kwargs):
        raise ConnectionError("timeout")

    espn_leagues._SNAPSHOT_CACHE.clear()
    api.mp.setattr(espn_leagues, "league_factory_provider", lambda: down)
    assert api.client.get(f"/v1/leagues/{ESPN_KEY}", headers=_auth()).status_code == 404


def test_espn_login_state_never_leaks_to_another_user(api):
    calls: list[dict] = []
    api.mp.setattr(espn_leagues, "league_factory_provider", lambda: _private_factory(calls))
    api.mp.setattr(api.svc, "_resolve_espn_login", lambda token: None)
    assert api.client.get(f"/v1/leagues/{ESPN_KEY}", headers=_auth("token-a")).status_code == 409
    # No bearer token on the next request: nothing is bound, so nothing is reported from the earlier one.
    assert api.client.get(f"/v1/leagues/{ESPN_KEY}").status_code == 404


# --- A new login takes effect right away (each worker process remembers logins on its own) ------


def test_no_login_is_only_remembered_for_one_page_load(api):
    fresh = api.svc._login_memo_fresh
    now = api.svc.time.time()
    assert fresh((now - 1, None), 60) and not fresh((now - 6, None), 60)
    assert fresh((now - 30, ("user", "login")), 60) and not fresh((now - 61, ("user", "login")), 60)
    assert not fresh(None, 60)


def test_a_refused_yahoo_login_is_forgotten_so_reconnecting_works_at_once(api):
    tokens = iter([("old", ""), ("new", "")])
    api.mp.setattr(yahoo_connect, "get_access_token", lambda *a, **k: next(tokens))
    used = []

    def read(path, token):
        used.append(token)
        raise ExternalLeagueError("reconnect_needed" if token == "old" else "league_not_found", "no")

    api.mp.setattr(yahoo_leagues, "fetch_provider", read)
    assert api.client.get(f"/v1/leagues/{YAHOO_KEY}", headers=_auth()).status_code == 409
    assert api.client.get(f"/v1/leagues/{YAHOO_KEY}", headers=_auth()).status_code == 404
    assert used == ["old", "new"]


def test_a_refused_espn_login_is_forgotten_so_a_new_one_is_read(api):
    calls: list[dict] = []
    logins = []
    creds = espn_credentials.normalize("AEB" + "x" * 60 + "%2Fabc", "{12345678-ABCD-4EF0-9876-0123456789AB}")
    api.mp.setattr(espn_leagues, "league_factory_provider", lambda: _private_factory(calls))
    api.mp.setattr(espn_credentials, "load", lambda *a, **k: logins.append(1) or creds)
    for _ in range(2):
        assert api.client.get(f"/v1/leagues/{ESPN_KEY}", headers=_auth()).json()["reason"] == "espn_login_rejected"
    assert len(logins) == 2
