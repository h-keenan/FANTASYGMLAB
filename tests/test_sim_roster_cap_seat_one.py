"""A friend league's stored snapshot marks one team (the first seat) as "the user" for the engine. An AI GM covering that seat is still an AI team:
a deal that gives it more players than it sends must be trimmed back to the roster limit like every other AI team's."""

from __future__ import annotations

from modules.sim import game_actions as act
from modules.sim import league_core as core
from modules.sim.game_state import Emitter
from tests.test_sim_friend_leagues import started, state_of


def _full_ai_covered_seat(env, lid):
    snap = core.get_snapshot(env.store, lid)
    user = snap.user_team.tid
    state = state_of(env, lid)
    em = Emitter(state, snap)
    em.emit(state.week, user, "seat_set", tid=user, mode="autopilot")
    env.store.append_events(lid, em.events)
    return snap, user


def test_an_ai_covered_first_seat_is_trimmed_to_the_limit_after_an_ai_deal_like_any_ai_team():
    env, code, lid = started()
    snap, user = _full_ai_covered_seat(env, lid)
    state = state_of(env, lid)
    limit = snap.settings.roster_limit
    other = next(t for t in state.rosters if t != user and t not in state.seats)
    while len(state.rosters[user]) < limit:  # a roster at the limit, as a drafted one is
        spare = next(p for p in snap.pids if state.owner_map().get(p) is None)
        em = Emitter(state, snap)
        em.emit(state.week, user, "waiver_result", team=user, add=spare, drop=None, ok=True, reason="", start_slot=None, claim_id=None)
        env.store.append_events(lid, em.events)
        state = state_of(env, lid)
    assert len(state.rosters[user]) == limit
    em = Emitter(state, snap)
    sent = state.rosters[other][:2]  # the AI team sends two players and takes one: the covered seat ends one over
    got = state.rosters[user][:1]
    act.execute_trade(em, other, user, sent, got, key="", source="ai_ai")
    assert len(em.state.rosters[user]) <= limit
    assert len(em.state.rosters[other]) <= limit


def test_an_ai_covered_first_seat_also_gets_its_reserves_managed_like_any_ai_team():
    from modules.sim.game_eval import Evaluator

    env, code, lid = started()
    snap, user = _full_ai_covered_seat(env, lid)
    state = state_of(env, lid)
    assert snap.settings.reserves
    em = Emitter(state, snap)
    hurt = state.rosters[user][0]
    state.out[hurt] = 8  # a long injury: an AI GM stashes the player on IR when it has a spot
    act.ai_manage_reserves(em, Evaluator(snap, state), user)
    assert any(e["type"] == "slot_move" for e in em.events), "the covered first seat was skipped as if a person ran it"
