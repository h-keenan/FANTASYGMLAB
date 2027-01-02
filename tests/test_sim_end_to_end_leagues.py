"""A small, fast guard over the whole league path: the scripts/e2e scenarios played through the real HTTP routes with in-memory stores.

The long version (many seeds, sizes, a live draft, three solo seasons) is `python -m scripts.e2e.run friends|real|solo --seeds ...`; this plays one
short league of each kind and fails on any finding: a 500, a private field, a screen with an unexpected refusal, a roster or standings that do not add up.
"""

from __future__ import annotations

import os

import pytest

from modules.sim import league_core as core
from modules.sim import real_league
from tests.test_sim_friend_leagues import code_of, join, make_app, start, hdr


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    monkeypatch.setenv("FANTASYDESK_RANDOM_LEAGUES", "1")
    monkeypatch.setenv("REAL_LEAGUES_ENABLED", "1")
    core.clear_caches()
    seasons = real_league.SEASONS
    yield
    real_league.SEASONS = seasons
    core.clear_caches()


def test_a_friends_league_plays_from_invite_to_champion_with_nothing_wrong():
    from tests import test_sim_end_to_end_friends as friends

    out, rec = friends.play(5, teams=8, humans=4, draft="auto", fast=True)
    assert out["weeks"] >= 14 and out["findings"] == [], out["findings"]


def test_a_live_draft_friends_league_finishes_its_draft_and_its_season():
    from tests import test_sim_end_to_end_friends as friends

    out, rec = friends.play(7, teams=8, humans=3, draft="live", fast=True)
    assert out["weeks"] >= 14 and out["findings"] == [], out["findings"]


def test_a_real_league_plays_its_whole_season_with_nothing_wrong():
    from tests import test_sim_end_to_end_real as real

    out, rec = real.play(2, teams=8, fast=True, chaos=True)  # with a cancelled game, a moved game, a stat correction after a settle, a tie week and a tied playoff round
    assert out["weeks"] >= 14 and out["chaos"] and out["findings"] == [], out["findings"]


def test_a_one_season_solo_game_plays_to_the_end_with_nothing_wrong():
    from tests import test_sim_end_to_end_solo as solo

    out, rec = solo.play(3, quick=True)
    assert out["weeks"] >= 14 and out["findings"] == [], out["findings"]


def test_a_member_is_never_sent_the_leagues_random_seed():
    env = make_app(pro=("host",))
    code = code_of(env, teams=8)
    for u in ("ann", "ben"):
        assert join(env, code, u, f"{u} FC")["ok"]
    lid = start(env, code)["lobby"]["league_id"]
    core.run_pass(env.store, env.clock[0], __import__("tests.test_sim_friend_leagues", fromlist=["loader"]).loader, open_weekly=False)
    for path in ("/game", "/game/home", "/game/league"):
        body = env.client.get(f"/v1/sim/leagues/{lid}{path}", headers=hdr("ann")).json()
        assert body["ok"], (path, body)
        assert (body.get("game") or {}).get("seed") is None, path
