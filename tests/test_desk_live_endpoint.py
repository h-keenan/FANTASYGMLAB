"""GET /v1/desk/live: games + scoring events, plan rule, and honest answers when something is missing."""

from __future__ import annotations

import time
from unittest.mock import Mock

import pytest

from modules import desk_live_feed as feed
from modules import redis_cache
from tests.supabase_http_patch import patch_http

PPR = {"rec": 1.0, "rec_yd": 0.1, "rec_td": 6.0}
STD = {"rec": 0.0, "rec_yd": 0.1, "rec_td": 4.0}
PLAYERS = {"100": {"full_name": "Jordan Smith", "team": "BUF", "position": "WR"}, "300": {"full_name": "Pat Gray", "team": "KC", "position": "TE"}}
BOARD = {
    "week": 16,
    "season": 2026,
    "teams": {
        "BUF": {"state": "in", "status_name": "STATUS_IN_PROGRESS", "opponent": "NE", "is_home": True, "team_score": 7, "opponent_score": 3, "label": "Q2 5:00", "kickoff_at": "2026-12-27T18:00Z"},
        "NE": {"state": "in", "status_name": "STATUS_IN_PROGRESS", "opponent": "BUF", "is_home": False, "team_score": 3, "opponent_score": 7, "label": "Q2 5:00", "kickoff_at": "2026-12-27T18:00Z"},
        "DAL": {"state": "pre", "status_name": "STATUS_SCHEDULED", "opponent": "JAX", "is_home": True, "team_score": 0, "opponent_score": 0, "label": None},
        "JAX": {"state": "pre", "status_name": "STATUS_SCHEDULED", "opponent": "DAL", "is_home": False, "team_score": 0, "opponent_score": 0, "label": None},
    },
}


def _client(monkeypatch):
    pytest.importorskip("httpx")
    from fastapi.testclient import TestClient

    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon-key-for-tests")
    from services import mobile_api_service

    return TestClient(mobile_api_service.app)


def _call(client, path="/v1/desk/live", entitlement="premium"):
    auth = Mock(status_code=200)
    auth.json.return_value = {"id": "user-123", "email": "gm@example.com"}
    profile = Mock(status_code=200)
    profile.json.return_value = [{"entitlement": entitlement, "sleeper_username": "gm"}]
    with patch_http("get", side_effect=[auth, profile]):
        return client.get(path, headers={"Authorization": "Bearer good-token"})


class Source:
    name = "t"

    def __init__(self, lines):
        self.lines = lines

    def fetch(self, season, week):
        return feed.SourceSnapshot(lines=self.lines) if self.lines is not None else None


@pytest.fixture
def world(monkeypatch):
    from services import mobile_api_service as svc

    state = {"rows": [{"league_id": "L1", "league_name": "One"}, {"league_id": "L2", "league_name": "Two"}], "board": BOARD, "week": 16, "live": True}
    ctxs = {
        "L1": {"league_id": "L1", "league_name": "One", "scoring": PPR, "mine": {"100"}, "opponent": {"300"}},
        "L2": {"league_id": "L2", "league_name": "Two", "scoring": STD, "mine": set(), "opponent": {"100"}},
    }
    calls = {"ctx": 0}

    def league_context(lid, name, username, week):
        calls["ctx"] += 1
        got = ctxs[lid]
        if isinstance(got, Exception):
            raise got
        return got

    monkeypatch.setattr(svc, "_fetch_saved_leagues_cached", lambda *a, **k: (state["rows"], ""))
    monkeypatch.setattr(svc.live_scoreboard, "current_board", lambda: state["board"])
    monkeypatch.setattr(svc.season_clock, "nfl_week", lambda *a, **k: state["week"])
    monkeypatch.setattr(svc.live_policy, "is_live", lambda *a, **k: state["live"])
    monkeypatch.setattr(svc.sleeper, "get_players", lambda *a, **k: PLAYERS)
    monkeypatch.setattr(svc.nfl_schedule, "load_games", lambda *a, **k: None)
    monkeypatch.setattr(svc.desk_live_feed, "league_context", league_context)
    monkeypatch.setattr(svc.live_policy, "poll_hint_seconds", lambda week, now=None: 30 if state["live"] else None)
    return state, ctxs, calls


def _use_source(monkeypatch, lines):
    monkeypatch.setattr(feed, "SleeperStatsSource", lambda: Source(lines))


def test_requires_auth(monkeypatch):
    assert _client(monkeypatch).get("/v1/desk/live").status_code == 401


def test_live_games_and_events_scored_per_league_with_one_detection(monkeypatch, world):
    state, ctxs, calls = world
    client = _client(monkeypatch)
    now = time.time()
    first = {"100": {"rec": 3, "rec_yd": 30}}
    second = {"100": {"rec": 4, "rec_yd": 68, "rec_td": 1}}
    for lines, t in ((first, now - 60), (second, now - 30)):
        feed.refresh(2026, 16, Source(lines), now=t, players=PLAYERS)
    _use_source(monkeypatch, second)
    body = _call(client).json()
    assert body["ok"] and body["state"] == "live" and body["poll_hint_seconds"] == 30
    games = {g["home"]: g for g in body["games"]}
    assert games["BUF"]["your_starters"][0]["leagues"] == [{"league_id": "L1", "league_name": "One"}]
    assert games["DAL"]["has_your_starters"] is False and games["DAL"]["state"] == "before"
    assert [g["state"] for g in body["games"]] == ["live", "before"] or {g["state"] for g in body["games"]} == {"live", "before"}
    ev = body["events"][0]
    assert ev["headline"] == "J. Smith: 38-yd TD catch" and ev["kind"] == "touchdown" and ev["approx"] is False
    by = {l["league_id"]: l for l in ev["leagues"]}
    assert by["L1"]["side"] == "mine" and by["L1"]["points"] == pytest.approx(1 + 3.8 + 6) and by["L1"]["effect"] == "helps_you"
    assert by["L2"]["side"] == "opponent" and by["L2"]["points"] == pytest.approx(3.8 + 4) and by["L2"]["effect"] == "helps_opponent"
    assert body["data_updated_at"] and body["events_state"] == "ok" and "scoring" in body["points_note"]


def test_free_account_sees_live_but_only_its_own_league(monkeypatch, world):
    _, _, calls = world
    now = time.time()
    feed.refresh(2026, 16, Source({"100": {"rec": 3, "rec_yd": 30}}), now=now - 60, players=PLAYERS)
    _use_source(monkeypatch, {"100": {"rec": 4, "rec_yd": 68, "rec_td": 1}})
    body = _call(_client(monkeypatch), entitlement="free").json()
    assert body["ok"] and body["state"] == "live" and calls["ctx"] == 1
    assert [l["league_id"] for e in body["events"] for l in e["leagues"]] == ["L1"]
    assert body["games"]  # games are not advice: Free gets them


def test_imported_league_and_failing_league_are_reported_not_errors(monkeypatch, world):
    state, ctxs, _ = world
    state["rows"] = [{"league_id": "L1", "league_name": "One"}, {"league_id": "L2", "league_name": "Two"}, {"league_id": "espn:555", "league_name": "Imported"}]
    ctxs["L2"] = RuntimeError("boom")
    _use_source(monkeypatch, {"100": {"rec": 1}})
    body = _call(_client(monkeypatch)).json()
    assert body["ok"]
    reasons = {s["league_id"]: s["reason"] for s in body["skipped_leagues"]}
    assert reasons == {"L2": "unavailable", "espn:555": "imported_league"}
    assert body["games"]


def test_only_imported_leagues_still_returns_games_and_says_so(monkeypatch, world):
    state, _, calls = world
    state["rows"] = [{"league_id": "espn:555", "league_name": "Imported"}]
    body = _call(_client(monkeypatch)).json()
    assert body["ok"] and calls["ctx"] == 0 and body["events"] == [] and body["games"]
    assert body["skipped_leagues"][0]["reason"] == "imported_league" and "None of your saved leagues" in body["message"]


def test_no_saved_leagues(monkeypatch, world):
    state, _, _ = world
    state["rows"] = []
    body = _call(_client(monkeypatch)).json()
    assert body["state"] == "no_leagues" and body["events"] == [] and body["games"]


def test_offseason_is_empty_and_honest(monkeypatch, world):
    state, _, _ = world
    state["board"], state["week"], state["live"] = None, 0, False
    body = _call(_client(monkeypatch)).json()
    assert body["ok"] and body["state"] == "offseason" and body["games"] == [] and body["events"] == [] and body["poll_hint_seconds"] is None


def test_no_games_live_shows_recent_events_without_refreshing(monkeypatch, world):
    state, _, _ = world
    now = time.time()
    feed.refresh(2026, 16, Source({"100": {"rec": 3, "rec_yd": 30}}), now=now - 3000, players=PLAYERS)
    feed.refresh(2026, 16, Source({"100": {"rec": 4, "rec_yd": 68, "rec_td": 1}}), now=now - 2990, players=PLAYERS)
    state["live"] = False
    state["board"] = {"week": 16, "season": 2026, "teams": {t: {**v, "state": "post", "status_name": "STATUS_FINAL"} for t, v in BOARD["teams"].items()}}
    _use_source(monkeypatch, None)
    body = _call(_client(monkeypatch)).json()
    assert body["state"] == "quiet" and body["poll_hint_seconds"] is None and body["events"][0]["headline"].startswith("J. Smith")
    assert "No games are live" in body["message"] and {g["state"] for g in body["games"]} == {"final"}


def test_stats_missing_while_live_says_so(monkeypatch, world):
    _use_source(monkeypatch, None)
    body = _call(_client(monkeypatch)).json()
    assert body["ok"] and body["events"] == [] and body["events_state"] in {"stats_missing", "warming_up"} and body["message"]


def test_redis_down_keeps_games_and_says_events_unavailable(monkeypatch, world):
    class Broken:
        def get(self, *a, **k):
            raise redis_cache.RedisError("down")

        set = delete = get

    redis_cache.set_redis_client_for_testing(Broken())
    _use_source(monkeypatch, {"100": {"rec": 1}})
    body = _call(_client(monkeypatch)).json()
    assert body["ok"] and body["games"] and body["events"] == [] and body["events_state"] == "unavailable"
    assert "unavailable" in body["message"]


def test_scoreboard_down_falls_back_to_schedule_without_error(monkeypatch, world):
    state, _, _ = world
    state["board"] = None
    _use_source(monkeypatch, None)
    body = _call(_client(monkeypatch)).json()
    assert body["ok"] and body["games"] == []  # no schedule either: empty, not an error


def test_playoff_board_week_one_is_not_a_fantasy_week(monkeypatch, world):
    state, _, _ = world
    state["week"] = 0  # the season clock: no regular-season week
    state["board"] = {"week": 1, "week_text": "Wild Card", "season": 2026, "season_type": "postseason",
                      "teams": BOARD["teams"]}
    body = _call(_client(monkeypatch)).json()
    assert body["state"] == "offseason" and body["phase"] == "postseason"
    assert body["week"] is None and body["games"] == [] and body["events"] == []
    assert body["round"] == "Wild Card"
    assert "Wild Card" in body["message"] and "Week 1" not in body["message"]


def test_preseason_board_is_not_a_fantasy_week(monkeypatch, world):
    state, _, _ = world
    state["week"] = 0
    state["board"] = {"week": 2, "season": 2027, "season_type": "preseason", "teams": BOARD["teams"]}
    body = _call(_client(monkeypatch)).json()
    assert body["state"] == "offseason" and body["phase"] == "preseason" and body["week"] is None


def test_board_without_a_season_type_follows_the_season_clock(monkeypatch, world):
    state, _, _ = world
    state["week"] = 0
    state["board"] = {"week": 1, "season": 2026, "teams": BOARD["teams"]}
    body = _call(_client(monkeypatch)).json()
    assert body["state"] == "offseason" and body["week"] is None
