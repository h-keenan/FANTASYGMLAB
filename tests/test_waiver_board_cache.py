"""The Waivers board is cached under a content fingerprint (SWR), filled ahead of the user by the prewarm leader, and its output is
byte-identical to what the uncached computation produced before the cache existed (tests/fixtures/waiver_board_golden.json was
generated from origin/main before this change)."""

from __future__ import annotations

import contextlib
import json
from datetime import date
from pathlib import Path
from unittest.mock import patch
from tests.supabase_http_patch import patch_http

import pandas as pd
import pytest

from modules import league_prewarm, prewarm_governor, redis_cache, season_clock, waiver_board_cache
from services import mobile_api_service as svc
from tests import test_waiver_board as tw
from tests.test_mobile_api_service import (
    _TRADE_ANALYZER_LEAGUE,
    _client,
    _fake_roster_frame,
    _get_waivers_for_drop_tests,
    _routed_requests_get,
)

GOLDEN = json.loads((Path(__file__).parent / "fixtures" / "waiver_board_golden.json").read_text())
VARIANTS = {
    "default": {}, "weak_wr": {"wr_ppg": 9.0}, "te_out": {"te_injury": "Out"}, "rebuild": {"strategy": "rebuild"},
    "contend": {"strategy": "contend"}, "cuff_injured": {"cuff_injury": "Questionable"},
}


def _roundtrip(value):
    return json.loads(json.dumps(value, sort_keys=True, default=str))


@pytest.mark.parametrize("name", sorted(VARIANTS))
def test_board_output_is_identical_to_the_pre_cache_golden(name):
    board, *_ = tw._board(**VARIANTS[name])
    assert _roundtrip(board) == GOLDEN["unit:" + name]


@pytest.mark.parametrize("name,kwargs", [("endpoint", {}), ("endpoint_full_roster", {"full_roster": True})])
def test_endpoint_board_is_identical_to_the_pre_cache_golden_cold_and_cached(monkeypatch, name, kwargs):
    # The board's lineup points are summed over the weeks left in the season, so the golden is only valid for the
    # calendar day it was generated on (NFL week 14). Pin the offline season clock; it otherwise rolls to week 15
    # on Tuesday 2026-12-15 and every value changes by the one-week-shorter horizon.
    monkeypatch.setattr(season_clock, "_clock_today", lambda now=None: date(2026, 12, 14))
    first = _get_waivers_for_drop_tests(monkeypatch, **kwargs).json()["waiver_board"]
    again = _get_waivers_for_drop_tests(monkeypatch, **kwargs).json()["waiver_board"]  # served from the cache
    assert _roundtrip(first) == GOLDEN[name]
    assert _roundtrip(again) == GOLDEN[name]


class _Env:
    """One waivers request environment whose rosters / week / entitlement can change between calls."""

    def __init__(self, monkeypatch):
        self.monkeypatch = monkeypatch
        self.players = [f"my{i}" for i in range(1, 10)] + ["my_bench_rb"]
        self.league = dict(_TRADE_ANALYZER_LEAGUE)
        self.entitlement = "free"
        self.builds = 0
        self.keys: list[str | None] = []
        monkeypatch.setenv("WAIVER_RECIPES_IN_TESTS", "1")
        waiver_board_cache._recorded_local.clear()
        monkeypatch.setattr(svc, "_fetch_gm_stance_with_set_flag", lambda *a, **k: ("retool", False))
        monkeypatch.setattr(svc, "_fetch_gm_target_rows", lambda *a, **k: ([], ""))
        real_build, real_cached = svc._build_league_waiver_board, waiver_board_cache.cached_board

        def counting_build(**kwargs):
            self.builds += 1
            return real_build(**kwargs)

        def recording_cached(key, compute):
            self.keys.append(key)
            return real_cached(key, compute)

        monkeypatch.setattr(svc, "_build_league_waiver_board", counting_build)
        monkeypatch.setattr(waiver_board_cache, "cached_board", recording_cached)
        self.league_id = f"wbc-{id(monkeypatch)}"

    @contextlib.contextmanager
    def patched(self):
        frame = _fake_roster_frame()
        frame.loc[frame["player_id"] == "target_rb", "stats_season"] = 2025
        rosters = [
            {"roster_id": 1, "owner_id": "sleeper-user-1", "players": list(self.players)},
            {"roster_id": 2, "owner_id": "sleeper-user-2", "players": []},
        ]
        with contextlib.ExitStack() as stack:
            stack.enter_context(patch("modules.sleeper_leagues.resolve_sleeper_user_id", return_value="sleeper-user-1"))
            stack.enter_context(patch("modules.sleeper.get_rosters", return_value=rosters))
            stack.enter_context(patch("modules.sleeper.get_league", return_value=self.league))
            stack.enter_context(patch("modules.rankings.load_players", return_value=frame))
            stack.enter_context(patch("modules.player_eligibility.filter_current_fantasy_players", side_effect=lambda df, **kw: df))
            stack.enter_context(patch("modules.player_state_authority.filter_current_fantasy_players", side_effect=lambda df, **kw: df))
            yield

    def request(self):
        client = _client(self.monkeypatch)
        fake = _routed_requests_get(profile=[{"entitlement": self.entitlement, "sleeper_username": "gm_dynasty"}])
        with self.patched(), patch_http("get", side_effect=fake):
            response = client.get(f"/v1/leagues/{self.league_id}/waivers", headers={"Authorization": "Bearer good-token"})
        assert response.status_code == 200
        return response.json()


def test_second_read_is_served_from_the_cache_without_rebuilding(monkeypatch):
    env = _Env(monkeypatch)
    first = env.request()
    assert env.builds == 1 and env.keys[-1]
    second = env.request()
    assert env.builds == 1, "the unchanged inputs must be a cache hit"
    assert env.keys[0] == env.keys[1]
    assert _roundtrip(first["waiver_board"]) == _roundtrip(second["waiver_board"])


def test_a_transaction_a_new_week_or_entitlement_is_a_different_key(monkeypatch):
    env = _Env(monkeypatch)
    env.request()
    base = env.keys[-1]
    env.players = env.players[:-1]  # a drop / trade: the roster fingerprint changes
    env.request()
    assert env.keys[-1] != base and env.builds == 2
    env.league = {**env.league, "settings": {"type": 2, "leg": 4}}  # a new week
    env.request()
    assert env.keys[-1] not in (base, env.keys[-2]) and env.builds == 3
    env.entitlement = "premium"
    env.request()
    assert env.keys[-1] != env.keys[-2] and env.builds == 4
    env.league = {**env.league, "roster_positions": ["QB", "RB", "WR", "WR", "TE", "FLEX", "BN"]}  # lineup slots changed
    env.request()
    assert env.builds == 5 and len(set(env.keys)) == 5


def test_an_uncacheable_input_computes_directly_every_time(monkeypatch):
    env = _Env(monkeypatch)
    monkeypatch.setattr(waiver_board_cache, "board_key", lambda **kw: None)
    env.request()
    env.request()
    assert env.builds == 2


def _wipe_boards():
    client = redis_cache.get_redis_client()
    for key in list(client.scan_iter("waiver_board:*")):
        client.delete(key)


def test_the_prewarm_leader_fills_the_key_the_users_next_read_hits(monkeypatch):
    env = _Env(monkeypatch)
    monkeypatch.setattr(prewarm_governor, "decide", lambda **kw: ("run", ""))
    env.request()  # records the roster's recipe
    _wipe_boards()  # e.g. a transaction changed the fingerprint and nothing is cached for it yet
    env.builds = 0
    with env.patched():
        assert league_prewarm.replay_waiver_boards(env.league_id, "Dynasty") == 1
    assert env.builds == 1
    env.request()
    assert env.builds == 1, "the user read must hit the entry the prewarm built (same key, same inputs)"
    with env.patched():
        league_prewarm.replay_waiver_boards(env.league_id, "Dynasty")
    assert env.builds == 1, "ensure mode never rebuilds an existing entry"


def test_the_prewarm_replays_nothing_when_the_governor_says_the_box_is_busy(monkeypatch):
    env = _Env(monkeypatch)
    env.request()
    _wipe_boards()
    env.builds = 0
    monkeypatch.setattr(prewarm_governor, "decide", lambda **kw: ("skip", "load 3.00/core"))
    with env.patched():
        assert league_prewarm.replay_waiver_boards(env.league_id, "Dynasty") == 0
    assert env.builds == 0


def test_the_prewarm_skips_instead_of_waiting_when_the_key_is_already_being_built(monkeypatch):
    env = _Env(monkeypatch)
    monkeypatch.setattr(prewarm_governor, "decide", lambda **kw: ("run", ""))
    env.request()
    key = env.keys[-1]
    _wipe_boards()
    env.builds = 0
    client = redis_cache.get_redis_client()
    with redis_cache.warming():
        client.set(redis_cache.compute_lock_key(client, key), b"someone-else", px=60000)
    with env.patched():
        assert league_prewarm.replay_waiver_boards(env.league_id, "Dynasty") == 0
    assert env.builds == 0


def test_a_user_read_never_waits_behind_a_prewarm_build(monkeypatch):
    env = _Env(monkeypatch)
    env.request()
    key = env.keys[-1]
    _wipe_boards()
    client = redis_cache.get_redis_client()
    with redis_cache.warming():
        client.set(redis_cache.compute_lock_key(client, key), b"prewarm-is-building", px=60000)
    env.builds = 0
    body = env.request()  # would poll for the lock timeout if it shared the warm-up's lock namespace
    assert env.builds == 1 and body["waiver_board"]


def test_recipes_hold_ids_and_keys_only(monkeypatch):
    env = _Env(monkeypatch)
    env.request()
    client = redis_cache.get_redis_client()
    blobs = list(client.hgetall(f"{waiver_board_cache.RECIPES_PREFIX}{env.league_id}|Dynasty").values())
    assert len(blobs) == 1
    recipe = json.loads(blobs[0])
    assert set(recipe) == {"roster_id", "is_premium", "declared_stance", "faab_strategy", "untouchable_ids"}
    assert "token" not in blobs[0].decode().lower()
