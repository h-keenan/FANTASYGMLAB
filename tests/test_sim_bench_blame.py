"""A week the game set the lineup is never blamed on the person ("N points sat on your bench")."""

from __future__ import annotations

from modules.sim import game_actions as act
from modules.sim import game_engine as eng
from modules.sim.game_result import all_decisions, game_set_weeks
from tests.test_sim_autosub import new


def test_only_a_week_the_person_set_by_hand_can_blame_the_bench():
    snap, state, em = new(3, 1, auto_lineup=True, credit_v=1)
    for w in range(1, 6):
        if w == 3:
            act.set_lineup(em, [list(r) for r in state.lineups[snap.user_team.tid]])  # this week's lineup is the person's
        eng.run_week(em, snap, state, 3)
    assert game_set_weeks(em.events) == {1, 2, 4, 5}
    worst = [{"week": w, "left": 20.0} for w in range(1, 6)]  # a big miss in every week
    lineup = [d for d in all_decisions(snap, em.events, state, worst, explain=False) if d["kind"] == "lineup"]
    assert [d["week"] for d in lineup] == [3]


def test_pressing_auto_set_counts_as_the_game_setting_it():
    snap, state, em = new(3, 1, auto_lineup=False, credit_v=1)
    act.auto_lineup(em)
    eng.run_week(em, snap, state, 3)
    assert game_set_weeks(em.events) == {1}


def test_a_save_from_before_credit_v_reads_its_decisions_as_it_always_did():
    snap, state, em = new(3, 1, auto_lineup=True)
    for _ in range(3):
        eng.run_week(em, snap, state, 3)
    worst = [{"week": w, "left": 20.0} for w in range(1, 4)]
    lineup = [d for d in all_decisions(snap, em.events, state, worst, explain=False) if d["kind"] == "lineup"]
    assert [d["week"] for d in lineup] == [1, 2]  # the two biggest misses, whoever set the lineup
