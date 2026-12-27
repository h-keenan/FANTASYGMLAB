"""GET /v1/desk/moves and POST /v1/desk/moves/done: plan gating, one fan-out, done round trip."""

from __future__ import annotations

from unittest.mock import Mock

import pytest

from tests.supabase_http_patch import patch_http

KICKOFF = "2099-01-01T18:00:00+00:00"
ROW = {
    "key": "lineup", "tone": "risk", "headline": "Check Matchup: J. Smith is out", "why": "A starter who can't play scores zero.",
    "route": "matchup", "player_id": "p1", "player_name": "J. Smith", "problems": ["out"],
}


def _client(monkeypatch):
    pytest.importorskip("httpx")
    from fastapi.testclient import TestClient

    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon-key-for-tests")
    from services import mobile_api_service

    return TestClient(mobile_api_service.app)


def _glance(lid):
    return {
        "ok": True, "reason": "", "roster_id": "1", "team_name": "T",
        "record": {"wins": 1, "losses": 0, "ties": 0, "record_label": "1-0", "standing_rank": 1, "team_count": 12,
                   "playoff_status": "Playoff seed #1", "standings_available": True},
        "waiver": {"player_id": "w1", "name": "Wade Waiver", "position": "WR", "team": "KC", "reason": "Fills your WR3 hole."},
        "trade": {"headline": "Get Star Back", "partner_team_name": "Rivals", "reason": "Rivals are deep at RB."},
        "news": {"news_count": 0, "injury_count": 0},
        "need": None,
    }


@pytest.fixture
def world(monkeypatch):
    from services import mobile_api_service as svc

    calls = {"glance": 0, "desk": 0, "settings_reads": 0}
    store = {"settings": {"theme_mode": "dark"}}
    monkeypatch.setattr(svc.account_store, "fetch_saved_leagues", lambda *a, **k: ([{"league_id": "L1", "league_name": "One"}, {"league_id": "L2", "league_name": "Two"}], ""))
    monkeypatch.setattr(svc, "_fetch_team_stance", lambda *a, **k: "")
    monkeypatch.setattr(svc, "_fetch_gm_target_player_ids", lambda *a, **k: ((), ()))
    monkeypatch.setattr(svc.news_cache, "schedule_news_cache_refresh", lambda: None)
    monkeypatch.setattr(svc.news_cache, "load_cached_news_pool", lambda: [])

    def fake_glance(*, league_id, include_pro=True, **_k):
        calls["glance"] += 1
        g = _glance(league_id)
        if not include_pro:
            g["waiver"] = g["trade"] = None
        return g

    def fake_desk(*, league_id, **_k):
        calls["desk"] += 1
        return {"matchup": {"week": 9, "status": "pregame", "next_kickoff_at": KICKOFF}, "lineup_row": ROW} if league_id == "L1" else {}

    monkeypatch.setattr(svc.league_glance, "build_league_glance", fake_glance)
    monkeypatch.setattr(svc.league_glance_desk, "build_desk_extras", fake_desk)
    monkeypatch.setattr(svc, "_desk_moves_in_season", lambda: True)

    def fetch(config, token, *, user_id):
        calls["settings_reads"] += 1
        return {"user_id": user_id, "settings": dict(store["settings"])}, ""

    def upsert(config, token, payload):
        store["settings"] = dict(payload["settings"])
        return True, ""

    monkeypatch.setattr(svc.account_store, "fetch_user_settings", fetch)
    monkeypatch.setattr(svc.account_store, "upsert_user_settings", upsert)
    return calls, store


def _call(client, method, path, entitlement="premium", **kw):
    auth = Mock(status_code=200)
    auth.json.return_value = {"id": "user-123", "email": "gm@example.com"}
    profile = Mock(status_code=200)
    profile.json.return_value = [{"entitlement": entitlement, "sleeper_username": "gm"}]
    with patch_http("get", side_effect=[auth, profile]):
        return getattr(client, method)(path, headers={"Authorization": "Bearer good-token"}, **kw)


def test_requires_auth(monkeypatch):
    assert _client(monkeypatch).get("/v1/desk/moves").status_code == 401
    assert _client(monkeypatch).post("/v1/desk/moves/done", json={"move_id": "m_" + "a" * 12}).status_code == 401


def test_pro_gets_ranked_moves_from_one_glance_fanout(monkeypatch, world):
    calls, _ = world
    body = _call(_client(monkeypatch), "get", "/v1/desk/moves").json()
    assert body["ok"] and body["is_premium"] and body["state"] == "moves" and body["read_only"] is True
    assert [(m["league_id"], m["kind"]) for m in body["moves"]] == [
        ("L1", "lineup"), ("L1", "waiver"), ("L2", "waiver"), ("L1", "trade"), ("L2", "trade"),
    ]
    assert body["moves"][0]["deadline"]["at"] == KICKOFF
    # One glance build and one desk read per league: the ranking reads what the glance already computed.
    assert calls["glance"] == 2 and calls["desk"] == 2 and calls["settings_reads"] == 1


def test_free_account_gets_no_waiver_or_trade_advice(monkeypatch, world):
    body = _call(_client(monkeypatch), "get", "/v1/desk/moves", entitlement="free").json()
    assert body["is_premium"] is False
    assert {m["kind"] for m in body["moves"]} <= {"lineup"}
    assert body["locked_kinds"] == ["trade", "waiver"]
    assert "Wade" not in str(body) and "Rivals" not in str(body)


def test_invalid_lens_is_rejected(monkeypatch, world):
    assert _call(_client(monkeypatch), "get", "/v1/desk/moves?lens=Nope").status_code == 422


def test_check_off_round_trip_keeps_other_settings_and_survives_refresh(monkeypatch, world):
    _, store = world
    client = _client(monkeypatch)
    first = _call(client, "get", "/v1/desk/moves").json()
    target = first["moves"][0]["id"]
    done = _call(client, "post", "/v1/desk/moves/done", json={"move_id": target}).json()
    assert done["ok"] and list(done["done"]) == [target]
    assert store["settings"]["theme_mode"] == "dark"
    after = _call(client, "get", "/v1/desk/moves").json()
    by_id = {m["id"]: m for m in after["moves"]}
    assert by_id[target]["done"] is True and by_id[target]["rank"] is None
    assert [m["id"] for m in after["moves"] if not m["done"]] == [m["id"] for m in first["moves"][1:]]
    undone = _call(client, "post", "/v1/desk/moves/done", json={"move_id": target, "done": False}).json()
    assert undone["done"] == {}


def test_bad_move_id_is_a_422_and_writes_nothing(monkeypatch, world):
    _, store = world
    before = dict(store["settings"])
    assert _call(_client(monkeypatch), "post", "/v1/desk/moves/done", json={"move_id": "../../x"}).status_code == 422
    assert store["settings"] == before


def test_unreadable_preferences_do_not_blank_the_moves(monkeypatch, world):
    from services import mobile_api_service as svc

    monkeypatch.setattr(svc.account_store, "fetch_user_settings", lambda *a, **k: ({}, "down"))
    body = _call(_client(monkeypatch), "get", "/v1/desk/moves").json()
    assert body["done_available"] is False and body["open_count"] == 5


def test_saved_leagues_unreadable_is_unavailable_not_no_leagues(monkeypatch, world):
    from services import mobile_api_service as svc

    monkeypatch.setattr(svc.account_store, "fetch_saved_leagues", lambda *a, **k: ([], "boom"))
    body = _call(_client(monkeypatch), "get", "/v1/desk/moves").json()
    assert body["state"] == "unavailable" and body["moves"] == []


def test_the_glance_endpoint_itself_is_unchanged_in_shape(monkeypatch, world):
    body = _call(_client(monkeypatch), "get", "/v1/leagues-glance").json()
    assert "moves" not in body and [l["league_id"] for l in body["leagues"]] == ["L1", "L2"]
