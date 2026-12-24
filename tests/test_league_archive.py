"""League archive: archive/restore routes, active-only filtering, defaults, fallbacks and cap counting."""

from unittest.mock import patch

import pytest
from fastapi import HTTPException

from modules import league_roster_snapshots, push_triggers, saved_leagues
from services import mobile_api_service as api

USER = {"id": "user-123", "email": "gm@example.com", "_access_token": "tok"}
HEADERS = {"Authorization": "Bearer good-token"}
ROWS = [
    {"league_id": "a", "league_name": "A", "is_default": True, "archived_at": None},
    {"league_id": "b", "league_name": "B", "is_default": False, "archived_at": None},
    {"league_id": "c", "league_name": "C", "is_default": False, "archived_at": "2026-12-01T00:00:00+00:00"},
]


def _client(monkeypatch):
    pytest.importorskip("httpx")
    from fastapi.testclient import TestClient

    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon-key-for-tests")
    return TestClient(api.app)


@pytest.fixture
def store(monkeypatch):
    state = {"rows": [dict(r) for r in ROWS], "patches": [], "upserts": [], "forgot": 0, "column": True}

    def fetch_rows(config, token, table, *, user_id, extra_query="", **_k):
        assert user_id == "user-123"
        if "archived_at" in extra_query and not state["column"]:
            return [], "column saved_leagues.archived_at does not exist"
        return [dict(r) for r in state["rows"]], ""

    def patch_league(config, token, *, user_id, league_id, fields):
        state["patches"].append((user_id, league_id, fields))
        for r in state["rows"]:
            if r["league_id"] == league_id:
                r.update(fields)
        return True, ""

    def upsert(config, token, payload):
        state["upserts"].append(payload)
        return True, ""

    monkeypatch.setattr(api.account_store, "fetch_rows", fetch_rows)
    monkeypatch.setattr(api.account_store, "patch_saved_league", patch_league)
    monkeypatch.setattr(api.account_store, "upsert_saved_league", upsert)
    monkeypatch.setattr(api, "_forget_saved_leagues_cache", lambda uid: state.__setitem__("forgot", state["forgot"] + 1))
    monkeypatch.setattr(api.auth_supabase, "get_supabase_config", lambda: {"url": "x", "anon_key": "y"})
    monkeypatch.setattr(api.auth_supabase, "is_configured", lambda c: True)
    return state


def test_archive_sets_archived_at_and_invalidates_cache(store):
    out = api._set_league_archived(USER, "b", archive=True)
    assert out == {"ok": True, "reason": "", "archived": True, "changed": True}
    user_id, league_id, fields = store["patches"][0]
    assert (user_id, league_id) == ("user-123", "b")
    assert fields["archived_at"]
    assert "is_default" not in fields
    assert store["forgot"] >= 1


def test_archive_is_idempotent(store):
    out = api._set_league_archived(USER, "c", archive=True)
    assert out["ok"] and out["changed"] is False
    assert store["patches"] == []


def test_restore_clears_archived_at_and_never_retakes_default(store):
    out = api._set_league_archived(USER, "c", archive=False)
    assert out["changed"] is True
    assert store["patches"][0][2] == {"archived_at": None}
    assert store["upserts"] == []
    assert api._set_league_archived(USER, "a", archive=False)["changed"] is False


def test_archiving_the_default_promotes_the_next_active_league(store):
    api._set_league_archived(USER, "a", archive=True)
    assert store["patches"][0][2]["is_default"] is False
    # "c" is archived, so "b" (the next ACTIVE one) becomes the default.
    assert store["upserts"] == [{"user_id": "user-123", "league_id": "b", "is_default": True}]


def test_archiving_the_only_active_default_leaves_no_default_write(store):
    store["rows"] = [dict(ROWS[0])]
    api._set_league_archived(USER, "a", archive=True)
    assert store["upserts"] == []


def test_unknown_league_is_404(store):
    with pytest.raises(HTTPException) as exc:
        api._set_league_archived(USER, "zzz", archive=True)
    assert exc.value.status_code == 404


def test_missing_column_is_409_archive_not_ready(store):
    store["column"] = False
    with pytest.raises(HTTPException) as exc:
        api._set_league_archived(USER, "a", archive=True)
    assert exc.value.status_code == 409 and exc.value.detail == "archive not ready"
    assert store["patches"] == []


def test_storage_outage_is_not_reported_as_not_ready(store, monkeypatch):
    monkeypatch.setattr(api.account_store, "fetch_rows", lambda *a, **k: ([], "down"))
    assert api._set_league_archived(USER, "a", archive=True) == {"ok": False, "reason": "not_available"}


def test_routes_require_auth_and_use_the_caller_only(monkeypatch, store):
    client = _client(monkeypatch)
    assert client.post("/v1/leagues/a/archive").status_code == 401
    assert client.post("/v1/leagues/a/restore").status_code == 401
    monkeypatch.setattr(api.auth_supabase, "fetch_auth_user", lambda *a, **k: ({"id": "user-123", "email": "g@x.com"}, ""))
    r = client.post("/v1/leagues/b/archive", headers=HEADERS)
    assert r.status_code == 200 and r.json()["archived"] is True
    assert store["patches"][0][0] == "user-123"
    r = client.post("/v1/leagues/b/restore", headers=HEADERS)
    assert r.status_code == 200 and r.json()["archived"] is False


def test_saved_league_helpers_treat_missing_column_as_active():
    assert saved_leagues.is_archived({"league_id": "x"}) is False
    assert saved_leagues.is_archived({"archived_at": "2026-12-01"}) is True
    assert [r["league_id"] for r in saved_leagues.active_rows(ROWS)] == ["a", "b"]
    assert [r["league_id"] for r in saved_leagues.archived_rows(ROWS)] == ["c"]


def test_archived_leagues_still_count_toward_the_cap():
    # Free cap is 1: one archived league fills it, so a different league is at cap.
    assert saved_leagues.is_at_cap([{"league_id": "c", "archived_at": "2026-12-01"}], league_id="new", cap=1) is True
    assert saved_leagues.is_at_cap(ROWS, league_id="c", cap=3) is False


def test_cached_fetch_filters_archived_unless_asked(monkeypatch):
    monkeypatch.setattr(api.account_store, "fetch_saved_leagues", lambda *a, **k: ([dict(r) for r in ROWS], ""))
    monkeypatch.setattr(api, "_apply_league_rollover_resolution", lambda c, t, u, rows: rows)
    monkeypatch.setattr(api.redis_cache, "redis_single_flight_cache", lambda **k: k["compute"]())
    active, _ = api._fetch_saved_leagues_cached({}, "t", "u")
    assert [r["league_id"] for r in active] == ["a", "b"]
    everything, _ = api._fetch_saved_leagues_cached({}, "t", "u", include_archived=True)
    assert [r["league_id"] for r in everything] == ["a", "b", "c"]


def test_access_check_and_direct_routes_still_see_archived_leagues(monkeypatch):
    seen = []

    def fake(config, token, uid, *, include_archived=False):
        seen.append(include_archived)
        return [dict(r) for r in ROWS], ""

    monkeypatch.setattr(api, "_fetch_saved_leagues_cached", fake)
    monkeypatch.setattr(api.auth_supabase, "get_supabase_config", lambda: {})
    monkeypatch.setattr(api, "_fetch_profile_fields", lambda *a, **k: {"entitlement": "free", "status": "ok"})
    monkeypatch.setattr(api, "_free_league_allowed", lambda uid, profile, lid, rows: lid in {r["league_id"] for r in rows})
    assert api._league_access_allowed(USER, "c") is True
    assert seen == [True]


def _portfolio(monkeypatch):
    monkeypatch.setattr(api.auth_supabase, "fetch_auth_user", lambda *a, **k: ({"id": "user-123", "email": "g@x.com"}, ""))
    monkeypatch.setattr(api, "_fetch_profile_fields", lambda *a, **k: {"entitlement": "premium", "sleeper_username": "gm", "status": "ok"})
    monkeypatch.setattr(api.account_store, "fetch_saved_leagues", lambda *a, **k: ([dict(r) for r in ROWS], ""))
    monkeypatch.setattr(api, "_apply_league_rollover_resolution", lambda c, t, u, rows: rows)
    monkeypatch.setattr(api.redis_cache, "redis_single_flight_cache", lambda **k: k["compute"]())
    return _client(monkeypatch)


def test_portfolio_index_hides_archived_by_default_for_old_builds(monkeypatch):
    body = _portfolio(monkeypatch).get("/v1/portfolio/leagues", headers=HEADERS).json()
    assert [s["league_id"] for s in body["saved_leagues"]] == ["a", "b"]
    assert "archived_leagues" not in body


def test_portfolio_index_returns_the_archived_section_only_when_asked(monkeypatch):
    body = _portfolio(monkeypatch).get("/v1/portfolio/leagues?include_archived=1", headers=HEADERS).json()
    assert [s["league_id"] for s in body["saved_leagues"]] == ["a", "b"]
    assert body["archived_leagues"] == [{"league_id": "c", "league_name": "C"}]


def test_roster_snapshot_universe_skips_archived_and_falls_back_without_the_column(monkeypatch):
    calls = []

    def fake_get(config, table, params):
        calls.append(dict(params))
        if "archived_at" in params:
            return None if fake_get.missing else [{"league_id": "1111"}]
        return [{"league_id": "1111"}, {"league_id": "2222"}]

    monkeypatch.setattr(league_roster_snapshots, "_get", fake_get)
    monkeypatch.setattr(league_roster_snapshots, "is_snapshottable_league_id", lambda i: True)
    fake_get.missing = False
    assert league_roster_snapshots.fetch_saved_league_ids(None) == ["1111"]
    assert calls[0]["archived_at"] == "is.null"
    fake_get.missing = True
    assert league_roster_snapshots.fetch_saved_league_ids(None) == ["1111", "2222"]


def test_push_archived_lookup_groups_by_user_and_fails_open(monkeypatch):
    cfg = push_triggers.PushTriggerConfig(url="https://x.supabase.co", service_role_key="k")

    class R:
        def __init__(self, code, payload):
            self.status_code, self._p = code, payload

        def json(self):
            return self._p

    sent = {}

    def fake_get(url, headers=None, params=None, timeout=None):
        sent.update(params)
        return R(200, [{"user_id": "u1", "league_id": "L1"}, {"user_id": "u1", "league_id": "L2"}, {"user_id": "u2", "league_id": "L3"}])

    monkeypatch.setattr(push_triggers.supabase_http, "get", fake_get)
    out = push_triggers.fetch_archived_league_ids(cfg, ["u1", "u2"])
    assert out == {"u1": {"L1", "L2"}, "u2": {"L3"}}
    assert sent["archived_at"] == "not.is.null"
    monkeypatch.setattr(push_triggers.supabase_http, "get", lambda *a, **k: R(400, {}))
    assert push_triggers.fetch_archived_league_ids(cfg, ["u1"]) == {}
