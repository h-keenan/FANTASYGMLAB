"""seat_reserve_v 1: an AI GM that covers a friend league's first seat manages its IR like every other AI seat; older leagues keep skipping it."""

from __future__ import annotations

from modules.sim.calibration import realism_p1_report as rep
from modules.sim.game_eval import Evaluator
from modules.sim.game_actions import ai_manage_reserves
from modules.sim.game_state import Emitter
from modules.sim.game_types import GameSettings


def _covered_first_seat(seat_reserve_v: int, mode: str = "autopilot"):
    snap, state = rep._new_game(2, {"seat_reserve_v": seat_reserve_v}, {"ir_slots": 2})
    user = snap.user_team.tid
    state.seats[user] = {"mode": mode, "missed": 2, "active_week": 0, "manual_week": 0}
    hurt = sorted(state.rosters[user])[0]
    state.out[hurt] = 12  # a long injury: an AI GM stashes him on IR
    em = Emitter(state, snap)
    return snap, state, em, user, hurt


def test_gate_and_serialization():
    s = GameSettings.parse({})
    assert s.seat_reserve_v == 0 and "seat_reserve_v" not in s.to_dict()
    s = GameSettings.parse({"seat_reserve_v": 1})
    assert s.seat_reserve_v == 1 and GameSettings.from_dict(s.to_dict()).seat_reserve_v == 1


def test_a_covered_first_seat_puts_a_long_injury_on_ir_only_in_a_league_made_with_it():
    snap, state, em, user, hurt = _covered_first_seat(1)
    moves = ai_manage_reserves(em, Evaluator(snap, state), user)
    assert {"team": user, "pid": hurt, "src": "roster", "dst": "ir"} in moves
    assert hurt in state.ir[user]


def test_an_older_league_still_skips_the_first_seat():
    snap, state, em, user, hurt = _covered_first_seat(0)
    assert ai_manage_reserves(em, Evaluator(snap, state), user) == [] and not state.ir[user] and not em.events[len(em.events):]


def test_a_person_who_plays_the_first_seat_is_never_touched():
    snap, state, em, user, hurt = _covered_first_seat(1, mode="human")
    assert ai_manage_reserves(em, Evaluator(snap, state), user) == []
    snap, state = rep._new_game(2, {"seat_reserve_v": 1}, {"ir_slots": 2})  # a single-player game has no seats at all
    assert ai_manage_reserves(Emitter(state, snap), Evaluator(snap, state), snap.user_team.tid) == []
