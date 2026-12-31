"""A friends league home tells a person how many starting slots are empty or hurt or on a bye (the Fantasy Sim home's "Set your lineup")."""

from __future__ import annotations

from modules.sim import league_views
from modules.sim.league_views import lineup_gaps
from tests.test_sim_friend_leagues import started, state_of, tid_of
from modules.sim import league_core as core


def _home(env, lid, user, state):
    snap = core.get_snapshot(env.store, lid)
    return league_views.home(env.store.get(lid), env.store.members([lid])[lid], user, snap, state)


def test_gaps_are_counted_for_a_person_and_left_out_when_there_are_none():
    env, _code, lid = started()
    state = state_of(env, lid)
    tid = tid_of(env, lid, "host")
    snap = core.get_snapshot(env.store, lid)
    base = lineup_gaps(snap, state, tid)
    you = _home(env, lid, "host", state)["you"]
    assert you.get("lineup_gaps", 0) == base  # nothing to say (no key) when every slot is full and healthy
    first = state.lineups[tid][0]
    state.lineups[tid] = [(first[0], None), *state.lineups[tid][1:]]
    state.out[state.lineups[tid][1][1]] = 3  # a second starter is hurt
    assert "lineup_gaps" not in _home(env, lid, "host", state)["you"]  # "Best lineup every week" fills it for them
    state.seats[tid]["manual_week"] = state.week  # they set this week's lineup themselves, so what they left open stays open
    assert lineup_gaps(snap, state, tid) >= base + 1
    got = _home(env, lid, "host", state)["you"]
    assert got["lineup_gaps"] == lineup_gaps(snap, state, tid) and got["lineup_gaps"] >= 2


def test_a_seat_an_ai_runs_gets_no_count():
    env, _code, lid = started()
    state = state_of(env, lid)
    tid = tid_of(env, lid, "host")
    state.seats[tid]["mode"] = "autopilot"
    state.lineups[tid] = [(state.lineups[tid][0][0], None), *state.lineups[tid][1:]]
    assert "lineup_gaps" not in _home(env, lid, "host", state)["you"]


def test_with_best_lineup_off_an_untouched_lineup_is_counted():
    env, _code, lid = started()
    state = state_of(env, lid)
    tid = tid_of(env, lid, "host")
    state.switches["best_lineup"] = False
    state.lineups[tid] = [(state.lineups[tid][0][0], None), *state.lineups[tid][1:]]
    assert _home(env, lid, "host", state)["you"]["lineup_gaps"] >= 1
