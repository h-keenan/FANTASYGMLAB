"""Real leagues with friends: commissioner tools on the NFL calendar, the lineup answer, and trades between people around a kickoff."""

from __future__ import annotations

import itertools
from datetime import timedelta

import pytest

from modules.sim import friend_trades as ft
from modules.sim import league_core as core
from modules.sim.league_store import CHANGES, NFL_GAMES, iso
from tests.test_sim_commissioner import home, no_dashes, post
from tests.test_sim_friend_leagues import T0, hdr, state_of, tid_of
from tests.test_sim_friend_trades import league, offer, pids, status_of, tpost, trade_rows

H = timedelta(hours=1)
_ids = itertools.count(1)


@pytest.fixture(autouse=True)
def _fresh():
    core.clear_caches()
    yield
    core.clear_caches()


def real_league(**kw):
    """A started friend league that follows the 2025 NFL: every NFL team has a game in week 1. Returns (env, lid, kicks) where kicks maps a team to its kickoff."""

    env, _code, lid = league(**kw)
    snap = core.get_snapshot(env.store, lid)
    teams = sorted({p.nfl_team for p in snap.players.values() if p.nfl_team})
    kicks = {t: T0 + 5 * H for t in teams}
    ann, ben = pids(env, lid, "ann")[0], pids(env, lid, "ben")[0]
    kicks[snap.players[ann].nfl_team] = T0 + 1 * H  # the player Ann offers plays first
    kicks[snap.players[ben].nfl_team] = T0 + 3 * H
    assert kicks[snap.players[ann].nfl_team] != kicks[snap.players[ben].nfl_team]
    write_games(env, lid, kicks)
    assert env.store.set_league(lid, {"real_season": 2025, "real_phase": "open"})
    return env, lid, kicks


def write_games(env, lid, kicks):
    env.league.tables[NFL_GAMES] = [{"game_id": f"2025_01_{t}", "season": 2025, "week": 1, "away_team": f"X{t}", "home_team": t, "kickoff_at": iso(at) if at else None,
                                      "status": "scheduled", "away_score": None, "home_score": None, "reason": "", "updated_at": None} for t, at in sorted(kicks.items())]


def test_the_commissioner_tools_that_make_no_sense_on_the_nfl_calendar_are_refused_in_plain_words():
    env, lid, _ = real_league()
    for path, body in (("week-length", {"week_hours": 24}), ("game-time", {"game_hour": 3}), ("extend", {"hours": 24, "expected_next_due_at": "x"}), ("pause", {})):
        out = post(env, "host", lid, path, **body)
        assert out["ok"] is False and out["reason"] == "nfl_calendar", (path, out)
        assert "NFL calendar" in out["message"] and "host" not in out["message"].lower() and no_dashes(out["message"])
    due = env.store.get(lid)["next_due_at"]
    assert env.store.get(lid)["paused_at"] is None and env.store.get(lid)["next_due_at"] == due  # nothing moved
    renamed = post(env, "host", lid, "rename", name="New Name")
    assert renamed["ok"], renamed


def test_the_league_answer_says_which_commissioner_tools_apply():
    env, lid, _ = real_league()
    friend = home(env, lid)["friend"]
    tools = friend["commissioner"]["tools"] if "commissioner" in friend else friend["tools"]
    for name in ("pause", "resume", "extend", "week_length", "game_time"):
        assert tools[name]["available"] is False and tools[name]["reason"] == "nfl_calendar" and "NFL calendar" in tools[name]["message"]
    assert tools["rename"]["available"] is True
    real = friend["commissioner"]["real"] if "commissioner" in friend else friend["real"]
    assert real["calendar"] == "nfl" and set(real["tools_that_apply"]) >= {"rename", "remove_member", "hand_to_ai", "invite_back"}
    assert set(real["tools_that_do_not"]) == {"pause", "resume", "extend", "week_length", "game_time"}


def test_the_lineup_route_gives_each_player_a_kickoff_and_a_lock_and_the_command_route_refuses_a_locked_move():
    env, lid, kicks = real_league()
    snap = core.get_snapshot(env.store, lid)
    state, tid = state_of(env, lid), tid_of(env, lid, "ann")
    starters = [p for _, p in state.lineups[tid] if p]
    # The draft is random, so the test picks its own pair: a starter whose game has begun and a bench player at his position whose game has not.
    starter, bench = next((s, b) for s in starters for b in state.rosters[tid] if b not in starters
                          and snap.players[b].pos == snap.players[s].pos and snap.players[b].nfl_team != snap.players[s].nfl_team)
    kicks = {**{t: T0 + 5 * H for t in kicks}, snap.players[starter].nfl_team: T0 + 1 * H}
    write_games(env, lid, kicks)
    env.clock[0] = T0 + 2 * H  # the starter's team has kicked off
    got = env.client.get(f"/v1/sim/leagues/{lid}/lineup", headers=hdr("ann")).json()
    seen = [r["player"] for r in got["slots"] if r["player"]] + got["bench"]
    assert seen and all(p["kickoff_at"] == iso(kicks[p["team"]]) and p["locked"] is (kicks[p["team"]] <= env.clock[0]) for p in seen)
    assert any(p["locked"] for p in seen) and any(not p["locked"] for p in seen)
    slots = [[s, bench if p == starter else p] for s, p in state.lineups[tid]]
    out = env.client.post(f"/v1/sim/leagues/{lid}/commands", json={"kind": "lineup", "command_id": "lineup-api-0001", "expected_week": state.week, "slots": slots},
                          headers=hdr("ann")).json()
    assert out["ok"] is False and out["reason"] == "player_locked" and out["message"] and no_dashes(out["message"]), out


def test_a_trade_of_a_started_player_is_refused_when_offered_and_held_until_the_week_settles_when_accepted():
    env, lid, kicks = real_league()
    made = offer(env, lid, "ann", "ben")
    assert made["ok"], made  # before kickoff
    env.clock[0] = T0 + 2 * H
    held = tpost(env, "ben", lid, f"{made['trade_id']}/accept")
    assert held["ok"] and held["status"] == "held" and held["held_until"] and "already played this week" in held["held_text"] and no_dashes(held["held_text"])
    assert status_of(env, lid, made["trade_id"]) == "review"  # agreed, waiting for the settle: nobody moves before it
    again = offer(env, lid, "ann", "ben")
    assert again["reason"] == "player_locked"
    assert not [e for e in env.store.load_events(lid, 0) if e["type"] == "trade" and e["payload"].get("source") == "people"]


def test_a_trade_agreed_before_kickoff_but_processed_after_it_is_held_and_goes_through_once_nobody_in_it_is_locked():
    env, lid, kicks = real_league(review="commissioner")
    made = offer(env, lid, "ann", "ben")
    out = tpost(env, "ben", lid, f"{made['trade_id']}/accept")
    assert out["ok"] and out["status"] == "review"
    row = trade_rows(env, lid)[0]
    mover = row["give"][0]
    env.clock[0] = T0 + 2 * H  # Ann's player has kicked off, and the review is due
    assert ft.sweep(env.store, T0 + 25 * H) == 1
    assert status_of(env, lid, made["trade_id"]) == "review"  # held, not applied, not dropped
    held = tpost(env, "host", lid, f"{made['trade_id']}/approve")
    assert held["reason"] == "trade_held" and "waits and goes through when the next week opens" in held["message"] and no_dashes(held["message"])
    assert state_of(env, lid).owner_map()[mover] == tid_of(env, lid, "ann")
    lines = [c for c in env.league.tables[CHANGES] if c["kind"] == "trade_held"]
    assert len(lines) == 1 and "held until the next week opens" in lines[0]["payload"]["summary"]
    ft.sweep(env.store, T0 + 26 * H)
    assert len([c for c in env.league.tables[CHANGES] if c["kind"] == "trade_held"]) == 1  # one line, however often it is looked at
    snap = core.get_snapshot(env.store, lid)
    other = row["get"][0]
    write_games(env, lid, {**kicks, snap.players[mover].nfl_team: T0 + 100 * H, snap.players[other].nfl_team: T0 + 100 * H})  # the games moved: their locks moved with them
    assert ft.sweep(env.store, T0 + 27 * H) == 1
    assert status_of(env, lid, made["trade_id"]) == "accepted"
    assert state_of(env, lid).owner_map()[mover] == tid_of(env, lid, "ben")


def test_a_league_that_is_not_real_has_no_lock_and_keeps_every_tool():
    env, _code, lid = league()
    made = offer(env, lid, "ann", "ben")
    env.clock[0] = T0 + 2 * H
    assert tpost(env, "ben", lid, f"{made['trade_id']}/accept")["ok"]
    assert post(env, "host", lid, "week-length", week_hours=24)["reason"] != "nfl_calendar"
