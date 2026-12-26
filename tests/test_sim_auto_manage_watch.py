"""watch_v 1 (Draft & Watch) auto-manage must keep a lineup the user set by hand this week, like watch_v 0 does."""

from __future__ import annotations

from modules.sim import game_actions as act
from modules.sim.game_engine import advance

from tests.test_sim_game_engine import drafted


def _hand_set_lineup(snap, state, em):
    user = snap.user_team.tid
    act.auto_lineup(em)
    slots = [list(r) for r in state.lineups[user]]
    bench = [p for p in state.rosters[user] if p not in {pid for _, pid in slots if pid}]
    for i, (slot, pid) in enumerate(slots):
        for b in bench:
            if b != pid and snap.players[b].pos == snap.players[pid].pos:
                slots[i] = [slot, b]
                act.set_lineup(em, slots)
                return
    raise AssertionError("no same-position bench swap available")


def _engine_sets(em, user, week, start):
    return [e for e in em.events[start:] if e["actor"] == "engine" and e["type"] == "lineup_set" and e["payload"]["team"] == user and e["week"] == week]


def test_watch_v_keeps_a_hand_set_lineup_for_the_week_then_auto_manages():
    snap, state, em = drafted(11, user_slot=7, watch=True)
    assert snap.settings.watch_v == 1
    user = snap.user_team.tid
    _hand_set_lineup(snap, state, em)
    assert state.manual_lineup_week == state.week
    act.set_auto_manage(em, True)
    week, n = state.week, len(em.events)
    advance(em, snap, state, 11)
    assert not _engine_sets(em, user, week, n)
    next_week, n = state.week, len(em.events)
    advance(em, snap, state, 11)
    assert _engine_sets(em, user, next_week, n)
