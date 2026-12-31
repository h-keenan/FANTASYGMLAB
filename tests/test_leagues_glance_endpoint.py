"""GET /v1/leagues-glance ("All leagues at a glance") endpoint contracts.

The per-league composition itself (record / waiver / trade / news / need)
is pinned in tests/test_league_glance.py; these pin the endpoint's Premium
gate, aggregation, failure isolation, and short-TTL Redis caching.
Redis is tests/conftest.py's autouse fakeredis, fresh per test.
"""

from __future__ import annotations

import threading
import time
from unittest.mock import Mock, patch
from tests.supabase_http_patch import patch_http

import pytest


@pytest.fixture
def hung_league(monkeypatch):
    """The call a hung league waits on. Afterwards it is released and its orphan thread is joined while the patches still apply, so the
    rest of that league's work never runs in another test (it read the real Sleeper there)."""

    before = set(threading.enumerate())
    release = threading.Event()
    yield release
    release.set()
    for thread in set(threading.enumerate()) - before:
        if thread is not threading.current_thread() and "AnyIO" not in thread.name:
            thread.join(10)


def _client(monkeypatch):
    pytest.importorskip("httpx")
    from fastapi.testclient import TestClient

    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon-key-for-tests")

    from services import mobile_api_service

    return TestClient(mobile_api_service.app)


def _glance_ok(league_id: str) -> dict:
    return {
        "ok": True,
        "reason": "",
        "roster_id": "1",
        "team_name": f"Team {league_id}",
        "record": {
            "wins": 6,
            "losses": 2,
            "ties": 0,
            "record_label": "6-2",
            "standing_rank": 1,
            "team_count": 12,
            "playoff_status": "Playoff seed #1",
            "standings_available": True,
        },
        "waiver": {"player_id": "w1", "name": "Waiver Guy", "position": "WR", "team": "KC", "reason": "Fills WR3."},
        "trade": {"headline": "Get Star Back", "partner_team_name": "Rivals"},
        "news": {"news_count": 3, "injury_count": 1},
        "need": {"category": "true_need", "label": "Biggest Team Need", "value": "TE", "tier_label": "Need"},
    }


def _glance_request(client, *, entitlement="premium", lens="Dynasty"):
    auth_user_response = Mock(status_code=200)
    auth_user_response.json.return_value = {"id": "user-123", "email": "gm@example.com"}
    profile_response = Mock(status_code=200)
    profile_response.json.return_value = [{"entitlement": entitlement, "sleeper_username": "gm_dynasty"}]
    with patch_http("get", side_effect=[auth_user_response, profile_response]):
        return client.get(f"/v1/leagues-glance?lens={lens}", headers={"Authorization": "Bearer good-token"})


def _stub_supabase_and_news(monkeypatch, mobile_api_service, saved_rows):
    monkeypatch.setattr(mobile_api_service.account_store, "fetch_saved_leagues", lambda *a, **k: (saved_rows, ""))
    monkeypatch.setattr(mobile_api_service, "_fetch_team_stance", lambda *a, **k: "")
    monkeypatch.setattr(mobile_api_service, "_fetch_gm_target_player_ids", lambda *a, **k: ((), ()))
    monkeypatch.setattr(mobile_api_service.news_cache, "schedule_news_cache_refresh", lambda: None)
    monkeypatch.setattr(mobile_api_service.news_cache, "load_cached_news_pool", lambda: [])
    # The Desk extras have their own tests below; default them to "nothing" so these never touch Sleeper.
    monkeypatch.setattr(mobile_api_service.league_glance_desk, "build_desk_extras", lambda **_k: {})


def test_requires_auth(monkeypatch):
    client = _client(monkeypatch)
    assert client.get("/v1/leagues-glance").status_code == 401


def test_rejects_an_invalid_lens(monkeypatch):
    client = _client(monkeypatch)
    auth_user_response = Mock(status_code=200)
    auth_user_response.json.return_value = {"id": "user-123", "email": "gm@example.com"}
    with patch_http("get", return_value=auth_user_response):
        response = client.get("/v1/leagues-glance?lens=Nope", headers={"Authorization": "Bearer good-token"})
    assert response.status_code == 422


def test_free_user_with_no_saved_league_gets_only_the_upsell(monkeypatch):
    from services import mobile_api_service

    _stub_supabase_and_news(monkeypatch, mobile_api_service, [])
    response = _glance_request(_client(monkeypatch), entitlement="free")

    assert response.status_code == 200
    body = response.json()
    assert body["is_premium"] is False
    assert body["leagues"] == []
    assert body["upsell"]["title"] and body["upsell"]["body"]


def test_free_tier_cap_is_one_league_which_is_why_this_is_premium_only():
    from modules import saved_leagues

    assert saved_leagues.MAX_LEAGUES_FREE == 1


def test_premium_aggregates_in_saved_order_and_isolates_failures(monkeypatch):
    from services import mobile_api_service

    _stub_supabase_and_news(
        monkeypatch,
        mobile_api_service,
        [
            {"league_id": "L-ok-1", "league_name": "First League"},
            {"league_id": "L-skip", "league_name": "Skip League"},
            {"league_id": "L-ok-2", "league_name": "Second League"},
            {"league_id": "L-boom", "league_name": "Boom League"},
        ],
    )

    def _fake_glance(*, league_id, **_k):
        if league_id.startswith("L-ok"):
            return _glance_ok(league_id)
        if league_id == "L-skip":
            return {"ok": False, "reason": "not_a_member_of_league"}
        raise RuntimeError("Sleeper is down")

    monkeypatch.setattr(mobile_api_service.league_glance, "build_league_glance", _fake_glance)

    response = _glance_request(_client(monkeypatch))

    assert response.status_code == 200
    body = response.json()
    assert body["is_premium"] is True
    assert body["upsell"] is None
    assert body["cache_ttl_seconds"] == mobile_api_service.LEAGUE_GLANCE_TTL_SECONDS
    assert [league["league_id"] for league in body["leagues"]] == ["L-ok-1", "L-ok-2"]
    first = body["leagues"][0]
    assert first["league_name"] == "First League"
    assert first["team_name"] == "Team L-ok-1"
    assert first["record"]["record_label"] == "6-2"
    assert first["record"]["standing_rank"] == 1
    assert first["record"]["playoff_status"] == "Playoff seed #1"
    assert first["waiver"] == {
        "player_id": "w1",
        "name": "Waiver Guy",
        "position": "WR",
        "team": "KC",
        "reason": "Fills WR3.",
    }
    assert first["trade"] == {"headline": "Get Star Back", "partner_team_name": "Rivals"}
    assert first["news"] == {"news_count": 3, "injury_count": 1}
    assert first["need"]["value"] == "TE"
    # Trimmed: none of the heavy Dashboard payload leaks into a card.
    # The original five fields are unchanged; the Desk adds only optional keys on top (here just the top action).
    assert set(first) == {"league_id", "league_name", "team_name", "record", "waiver", "trade", "news", "need", "action"}

    failed = {row["league_id"]: row["reason"] for row in body["failed_leagues"]}
    assert failed == {"L-skip": "not_a_member_of_league", "L-boom": "unavailable"}


def test_glance_prefers_the_leagues_own_saved_sleeper_username(monkeypatch):
    """Same real production bug as test_my_roster_prefers_the_leagues_own_saved_sleeper_username
    (tests/test_mobile_api_service.py), one endpoint over: an account that
    relinks to a SECOND Sleeper username for a new league must not lose the
    glance card for an already-saved league still linked under the first
    username. saved_leagues.sleeper_username (captured per-league, at save
    time) must win over the now-stale global profile value."""
    from services import mobile_api_service

    _stub_supabase_and_news(
        monkeypatch,
        mobile_api_service,
        [{"league_id": "L-orig", "league_name": "Original League", "sleeper_username": "harryhard"}],
    )

    seen_usernames: list[str] = []

    def _fake_glance(*, league_id, sleeper_username, **_k):
        seen_usernames.append(sleeper_username)
        return _glance_ok(league_id)

    monkeypatch.setattr(mobile_api_service.league_glance, "build_league_glance", _fake_glance)

    # The account-wide profile value (_glance_request's fixed "gm_dynasty")
    # stands in for the now-stale global value after a relink to a second
    # username for an unrelated new league — the saved row's own
    # "harryhard" must be what actually reaches build_league_glance.
    response = _glance_request(_client(monkeypatch))

    assert response.status_code == 200
    assert seen_usernames == ["harryhard"]
    assert [league["league_id"] for league in response.json()["leagues"]] == ["L-orig"]


def test_premium_with_no_saved_leagues_is_empty_not_broken(monkeypatch):
    from services import mobile_api_service

    _stub_supabase_and_news(monkeypatch, mobile_api_service, [])
    body = _glance_request(_client(monkeypatch)).json()
    assert body["ok"] is True
    assert body["is_premium"] is True
    assert body["leagues"] == []
    assert body["failed_leagues"] == []


def test_caches_per_league_within_the_ttl(monkeypatch):
    from services import mobile_api_service

    _stub_supabase_and_news(
        monkeypatch,
        mobile_api_service,
        [{"league_id": "L1", "league_name": "One"}, {"league_id": "L2", "league_name": "Two"}],
    )
    stance_reads: list[str] = []
    monkeypatch.setattr(
        mobile_api_service, "_fetch_team_stance", lambda *a, **k: stance_reads.append(a[3]) or ""
    )
    computed: list[tuple[str, str]] = []

    def _fake_glance(*, league_id, lens, **_k):
        computed.append((league_id, lens))
        return _glance_ok(league_id)

    monkeypatch.setattr(mobile_api_service.league_glance, "build_league_glance", _fake_glance)
    client = _client(monkeypatch)

    first = _glance_request(client).json()
    second = _glance_request(client).json()

    assert sorted(computed) == [("L1", "Dynasty"), ("L2", "Dynasty")]
    # The cache wraps the whole per-league compute, so a repeat visit inside
    # the TTL doesn't even re-read Team Situation from Supabase.
    assert sorted(stance_reads) == ["L1", "L2"]
    assert first["leagues"] == second["leagues"]

    # A different lens is a different question: its own cache entries.
    _glance_request(client, lens="Rebuild")
    assert sorted(computed) == [("L1", "Dynasty"), ("L1", "Rebuild"), ("L2", "Dynasty"), ("L2", "Rebuild")]


def test_cache_is_scoped_per_user(monkeypatch):
    from services import mobile_api_service

    assert mobile_api_service._league_glance_cache_key(
        "user-a", "L1", "Dynasty"
    ) != mobile_api_service._league_glance_cache_key("user-b", "L1", "Dynasty")


def test_cache_entry_uses_the_short_ttl(monkeypatch):
    from modules import redis_cache
    from services import mobile_api_service

    assert 60 <= mobile_api_service.LEAGUE_GLANCE_TTL_SECONDS <= 600

    _stub_supabase_and_news(monkeypatch, mobile_api_service, [{"league_id": "L1", "league_name": "One"}])
    monkeypatch.setattr(mobile_api_service.league_glance, "build_league_glance", lambda **k: _glance_ok("L1"))
    _glance_request(_client(monkeypatch))

    # Round 4: stale-while-revalidate. The entry is keyed on the league-state fingerprint and lives for the stale window; it is
    # served as fresh only for LEAGUE_GLANCE_TTL_SECONDS (swr_cache stamps it).
    client = redis_cache.get_redis_client()
    keys = [k for k in client.scan_iter("league_glance_swr:*")]
    assert len(keys) == 1
    ttl = client.ttl(keys[0])
    assert 0 < ttl <= mobile_api_service.LEAGUE_GLANCE_STALE_TTL_SECONDS
    assert mobile_api_service.LEAGUE_GLANCE_STALE_TTL_SECONDS >= mobile_api_service.LEAGUE_GLANCE_TTL_SECONDS


def test_never_caches_a_failure(monkeypatch):
    from services import mobile_api_service

    _stub_supabase_and_news(monkeypatch, mobile_api_service, [{"league_id": "L1", "league_name": "One"}])
    attempts = {"n": 0}

    def _flaky(**_k):
        attempts["n"] += 1
        if attempts["n"] == 1:
            raise RuntimeError("transient Sleeper outage")
        return _glance_ok("L1")

    monkeypatch.setattr(mobile_api_service.league_glance, "build_league_glance", _flaky)
    client = _client(monkeypatch)

    first = _glance_request(client).json()
    assert first["leagues"] == []
    assert first["failed_leagues"] == [{"league_id": "L1", "league_name": "One", "reason": "unavailable"}]

    second = _glance_request(client).json()
    assert [league["league_id"] for league in second["leagues"]] == ["L1"]
    assert attempts["n"] == 2


def test_loads_the_news_pool_once_and_only_on_a_cache_miss(monkeypatch):
    from services import mobile_api_service

    _stub_supabase_and_news(
        monkeypatch,
        mobile_api_service,
        [{"league_id": f"L{i}", "league_name": f"League {i}"} for i in range(4)],
    )
    loads = {"n": 0}

    def _load_pool():
        loads["n"] += 1
        return [{"title": "news"}]

    monkeypatch.setattr(mobile_api_service.news_cache, "load_cached_news_pool", _load_pool)
    seen_pools: list = []
    monkeypatch.setattr(
        mobile_api_service.league_glance,
        "build_league_glance",
        lambda *, league_id, news_pool, **_k: seen_pools.append(news_pool) or _glance_ok(league_id),
    )
    client = _client(monkeypatch)

    _glance_request(client)
    assert loads["n"] == 1
    assert seen_pools == [[{"title": "news"}]] * 4

    _glance_request(client)  # every league is a cache hit now
    assert loads["n"] == 1


def test_fanout_times_out_a_hung_league_instead_of_the_whole_request(monkeypatch, hung_league):
    """Same bug class as test_portfolio_fanout_times_out_a_hung_league_instead_of_the_whole_request
    (tests/test_mobile_api_service.py), found during a 2026-10-19 performance
    audit: this endpoint's fan-out used a bare `executor.map` with no overall
    bound, so ONE genuinely hung per-league call (e.g. Sleeper never
    responding) blocked the entire response forever instead of just that one
    league's row -- defeating this endpoint's own "one broken league never
    blanks the rest" design intent. A hung league must now show up in
    failed_leagues with reason "timed_out" while every other league's real
    row still comes back, and the whole request must return well within the
    (monkeypatched tiny) fan-out deadline rather than waiting for the hung
    call."""
    from services import mobile_api_service

    _stub_supabase_and_news(
        monkeypatch,
        mobile_api_service,
        [
            {"league_id": "L-hung", "league_name": "Hung League"},
            {"league_id": "L-ok", "league_name": "OK League"},
        ],
    )
    # Real deadline is 25s -- shrink it so this test stays fast while still
    # exercising the real timeout/orphan-thread code path.
    monkeypatch.setattr(mobile_api_service, "_LEAGUE_GLANCE_FANOUT_TIMEOUT_SECONDS", 0.1)

    def _fake_glance(*, league_id, **_kwargs):
        if league_id == "L-hung":
            # Still "running" when the fan-out gives up on it (Python threads
            # can't be force-killed); the hung_league fixture ends it.
            hung_league.wait(10)
            return _glance_ok(league_id)
        return _glance_ok(league_id)

    monkeypatch.setattr(mobile_api_service.league_glance, "build_league_glance", _fake_glance)

    started = time.monotonic()
    response = _glance_request(_client(monkeypatch))
    elapsed = time.monotonic() - started

    assert response.status_code == 200
    assert elapsed < 1.0, "the response must not wait for the hung league's full sleep"
    body = response.json()
    assert [league["league_id"] for league in body["leagues"]] == ["L-ok"]
    assert body["failed_leagues"] == [{"league_id": "L-hung", "league_name": "Hung League", "reason": "timed_out"}]


def test_adds_a_new_route_alongside_dashboard_and_portfolio():
    from services import mobile_api_service

    paths = {route.path for route in mobile_api_service.app.routes}
    assert "/v1/leagues-glance" in paths
    assert "/v1/leagues/{league_id}/dashboard" in paths
    assert "/v1/portfolio" in paths


def test_logs_per_league_timing_miss_then_hit_without_secrets(monkeypatch, caplog):
    import logging

    from services import mobile_api_service

    _stub_supabase_and_news(monkeypatch, mobile_api_service, [{"league_id": "L1", "league_name": "One"}])
    monkeypatch.setattr(
        mobile_api_service.league_glance, "build_league_glance", lambda *, league_id, **_k: _glance_ok(league_id)
    )
    client = _client(monkeypatch)
    with caplog.at_level(logging.INFO, logger="fantasygm.mobile_api"):
        _glance_request(client)
        _glance_request(client)
    rows = [r.getMessage() for r in caplog.records if r.getMessage().startswith("leagues_glance league=")]
    assert len(rows) == 2
    assert "league=L1" in rows[0] and "cache=miss" in rows[0]
    assert "team_stance" in rows[0] and "gm_targets" in rows[0] and "build_glance" in rows[0]
    assert "cache=hit" in rows[1]
    assert not any("good-token" in m for m in rows)
    assert any(r.getMessage().startswith("leagues_glance_request leagues=1") for r in caplog.records)


# --- The Desk additions (additive fields, Free's own league, external leagues, timeout, off-season) -------------------


_MATCHUP = {
    "week": 9,
    "status": "live",
    "result": "winning",
    "opponent_name": "Rivals",
    "points": 57.7,
    "opponent_points": 49.0,
    "projected_points": 112.4,
    "opponent_projected_points": 104.0,
    "next_kickoff_at": "2026-11-09T01:20:00+00:00",
}
_PLAYING = [{"player_id": "p1", "name": "J. Chase", "position": "WR", "team": "CIN", "status": "live", "kickoff_at": None}]
_LINEUP_RISK = {
    "key": "lineup",
    "tone": "risk",
    "headline": "Check Matchup: J. Chase is out",
    "why": "A starter who can't play scores zero.",
    "route": "matchup",
    "player_id": "p1",
}


def test_premium_row_carries_matchup_action_and_players_today_and_keeps_old_fields(monkeypatch):
    from services import mobile_api_service

    _stub_supabase_and_news(monkeypatch, mobile_api_service, [{"league_id": "L1", "league_name": "First"}])
    monkeypatch.setattr(mobile_api_service.league_glance, "build_league_glance", lambda *, league_id, **_k: _glance_ok(league_id))
    monkeypatch.setattr(
        mobile_api_service.league_glance_desk,
        "build_desk_extras",
        lambda **_k: {"matchup": _MATCHUP, "lineup_row": _LINEUP_RISK, "playing_today": _PLAYING},
    )

    body = _glance_request(_client(monkeypatch)).json()
    row = body["leagues"][0]

    # old fields untouched
    assert row["record"]["record_label"] == "6-2"
    assert row["waiver"]["name"] == "Waiver Guy" and row["trade"]["headline"] == "Get Star Back"
    assert row["news"] == {"news_count": 3, "injury_count": 1}
    # new fields
    assert row["matchup"]["points"] == 57.7 and row["matchup"]["opponent_name"] == "Rivals"
    assert row["action"] == {
        "kind": "lineup",
        "headline": "Check Matchup: J. Chase is out",
        "why": "A starter who can't play scores zero.",
        "route": "matchup",
        "player_id": "p1",
    }
    assert row["playing_today"][0]["name"] == "J. Chase"
    assert row["lineup"] == {"set": False}  # a lineup problem: not set


def test_off_season_or_unreadable_league_leaves_the_desk_slots_out(monkeypatch):
    from services import mobile_api_service

    _stub_supabase_and_news(monkeypatch, mobile_api_service, [{"league_id": "L1", "league_name": "First"}])
    monkeypatch.setattr(mobile_api_service.league_glance, "build_league_glance", lambda *, league_id, **_k: _glance_ok(league_id))
    # build_desk_extras returns {} out of season (see tests/test_league_glance_desk.py)

    row = _glance_request(_client(monkeypatch)).json()["leagues"][0]

    assert "matchup" not in row and "playing_today" not in row
    assert row["action"]["kind"] == "waiver"  # next best real action, from the existing waiver tile
    assert row["record"]["record_label"] == "6-2"


def test_a_failing_desk_read_keeps_the_league_row(monkeypatch):
    from services import mobile_api_service

    _stub_supabase_and_news(monkeypatch, mobile_api_service, [{"league_id": "L1", "league_name": "First"}])
    monkeypatch.setattr(mobile_api_service.league_glance, "build_league_glance", lambda *, league_id, **_k: _glance_ok(league_id))

    def _boom(**_k):
        raise RuntimeError("schedule feed down")

    monkeypatch.setattr(mobile_api_service.league_glance_desk, "build_desk_extras", _boom)

    body = _glance_request(_client(monkeypatch)).json()

    assert [r["league_id"] for r in body["leagues"]] == ["L1"]
    assert body["failed_leagues"] == []
    assert "matchup" not in body["leagues"][0]


def test_free_account_gets_its_own_league_without_pro_engines_or_pro_fields(monkeypatch):
    from services import mobile_api_service

    _stub_supabase_and_news(
        monkeypatch,
        mobile_api_service,
        [{"league_id": "L1", "league_name": "Mine"}, {"league_id": "L2", "league_name": "Second saved"}],
    )
    seen: dict = {}

    def _glance(*, league_id, include_pro=True, **_k):
        seen["include_pro"] = include_pro
        glance = _glance_ok(league_id)
        if not include_pro:
            glance["waiver"] = glance["trade"] = glance["need"] = None
        return glance

    def _no_pro_reads(*_a, **_k):
        raise AssertionError("Free must not read Team Situation / GM Targets, which only feed Pro engines")

    monkeypatch.setattr(mobile_api_service.league_glance, "build_league_glance", _glance)
    monkeypatch.setattr(mobile_api_service, "_fetch_team_stance", _no_pro_reads)
    monkeypatch.setattr(mobile_api_service, "_fetch_gm_target_player_ids", _no_pro_reads)
    monkeypatch.setattr(
        mobile_api_service.league_glance_desk,
        "build_desk_extras",
        lambda **_k: {"matchup": _MATCHUP, "lineup_row": None, "playing_today": _PLAYING},
    )

    body = _glance_request(_client(monkeypatch), entitlement="free").json()

    assert seen["include_pro"] is False
    assert body["is_premium"] is False
    assert body["upsell"]["title"]  # old clients still get their teaser
    assert [r["league_id"] for r in body["leagues"]] == ["L1"]  # capped at the Free league count
    row = body["leagues"][0]
    assert row["record"]["record_label"] == "6-2" and row["matchup"]["points"] == 57.7
    assert row["waiver"] is None and row["trade"] is None and row["need"] is None
    assert "action" not in row  # no waiver or trade action for Free; no lineup problem in this fixture


def test_free_accounts_lineup_problem_still_shows_as_the_action(monkeypatch):
    from services import mobile_api_service

    _stub_supabase_and_news(monkeypatch, mobile_api_service, [{"league_id": "L1", "league_name": "Mine"}])
    monkeypatch.setattr(
        mobile_api_service.league_glance,
        "build_league_glance",
        lambda *, league_id, **_k: {**_glance_ok(league_id), "waiver": None, "trade": None, "need": None},
    )
    monkeypatch.setattr(
        mobile_api_service.league_glance_desk, "build_desk_extras", lambda **_k: {"lineup_row": _LINEUP_RISK}
    )

    row = _glance_request(_client(monkeypatch), entitlement="free").json()["leagues"][0]

    assert row["action"]["kind"] == "lineup"


def test_external_league_returns_record_and_score_only(monkeypatch):
    from services import mobile_api_service

    key = "espn:1:2026"
    _stub_supabase_and_news(monkeypatch, mobile_api_service, [{"league_id": key, "league_name": "Work ESPN"}])
    monkeypatch.setattr(
        mobile_api_service,
        "_resolve_my_espn_roster",
        lambda *a, **k: ({"roster_id": 3, "settings": {"wins": 4, "losses": 2, "ties": 0}}, ""),
    )
    monkeypatch.setattr(mobile_api_service.sleeper, "get_league", lambda _id: {"season": 2026, "name": "x"})
    monkeypatch.setattr(mobile_api_service, "_external_week_state", lambda *_a: {"week": 9, "pairs": []})
    monkeypatch.setattr(
        mobile_api_service.external_matchups,
        "matchup_entries",
        lambda *_a: ({"roster_id": 3, "points": 80.5}, {"roster_id": 4, "points": 70.0}),
    )
    monkeypatch.setattr(
        mobile_api_service.sleeper, "get_league_roster_profiles", lambda _id: {"4": {"team_name": "Other Team"}}
    )
    called = []
    monkeypatch.setattr(mobile_api_service.league_glance, "build_league_glance", lambda **k: called.append(k))

    body = _glance_request(_client(monkeypatch)).json()

    assert called == []  # no Sleeper engine ran
    assert body["failed_leagues"] == []
    row = body["leagues"][0]
    assert row["record"]["record_label"] == "4-2"
    assert row["matchup"]["points"] == 80.5 and row["matchup"]["opponent_name"] == "Other Team"
    assert row["matchup"]["result"] == "winning"
    for omitted in ("action", "playing_today"):
        assert omitted not in row
    assert row["waiver"] is None and row["trade"] is None and row["news"] is None


def test_external_league_the_connector_cannot_read_stays_a_not_available_failure(monkeypatch):
    from services import mobile_api_service

    key = "espn:1:2026"
    _stub_supabase_and_news(monkeypatch, mobile_api_service, [{"league_id": key, "league_name": "Work ESPN"}])
    monkeypatch.setattr(mobile_api_service, "_resolve_my_espn_roster", lambda *a, **k: (None, "espn_team_not_selected"))

    body = _glance_request(_client(monkeypatch)).json()

    assert body["leagues"] == []
    assert body["failed_leagues"][0]["reason"] == "espn_not_supported"


def test_a_hung_desk_extras_read_times_out_with_the_league_not_the_response(monkeypatch, hung_league):
    from services import mobile_api_service

    monkeypatch.setattr(mobile_api_service, "_LEAGUE_GLANCE_FANOUT_TIMEOUT_SECONDS", 0.3)
    _stub_supabase_and_news(
        monkeypatch,
        mobile_api_service,
        [{"league_id": "L-ok", "league_name": "Fast"}, {"league_id": "L-hung", "league_name": "Hung"}],
    )
    monkeypatch.setattr(mobile_api_service.league_glance, "build_league_glance", lambda *, league_id, **_k: _glance_ok(league_id))

    def _desk(*, league_id, **_k):
        if league_id == "L-hung":
            hung_league.wait(10)
        return {"matchup": _MATCHUP}

    monkeypatch.setattr(mobile_api_service.league_glance_desk, "build_desk_extras", _desk)

    started = time.monotonic()
    body = _glance_request(_client(monkeypatch)).json()

    assert time.monotonic() - started < 1.5
    assert [r["league_id"] for r in body["leagues"]] == ["L-ok"]
    assert body["failed_leagues"] == [{"league_id": "L-hung", "league_name": "Hung", "reason": "timed_out"}]
