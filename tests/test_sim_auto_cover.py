"""fill_v 1: Auto-manage fills a starting slot the roster cannot fill with the best free agent, by the AI's rule, and says so."""

from __future__ import annotations

from modules.sim import game_actions as act
from modules.sim import game_engine as eng
from modules.sim import game_view
from modules.sim.game_eval import Evaluator
from tests.test_sim_autosub import hurt, new, user_of


def _hurt_kicker(snap, state, em):
    user = user_of(snap)
    kickers = [p for p in state.rosters[user] if snap.players[p].pos == "K"]
    assert len(kickers) == 1
    hurt(em, state, kickers[0], 4)
    return kickers[0]


def _play(em, snap, state):
    return eng.run_week(em, snap, state, 3)


def test_an_empty_kicker_slot_is_filled_from_the_wire_and_said_in_plain_words():
    snap, state, em = new(3, 1, auto_lineup=True, fill_v=1)
    user = user_of(snap)
    old_k = _hurt_kicker(snap, state, em)
    recap = _play(em, snap, state)
    starters = recap["your_game"]["starters"]
    assert all(r["player"] for r in starters), [r["slot"] for r in starters if not r["player"]]
    k = next(r for r in starters if r["slot"] == "K")
    assert k["player"]["id"] != old_k
    row = next(w for w in recap["waivers"] if w["is_you"] and w.get("auto"))
    assert row["ok"] and row["add"]["id"] == k["player"]["id"] and row["note"].startswith("Auto-manage added ") and "nobody on your roster could fill" in row["note"]
    assert "—" not in row["note"] and "–" not in row["note"]
    assert k["player"]["id"] in state.rosters[user]
    feed = [t for t in state.transactions if t.get("auto")]
    assert feed and game_view._tx_text(snap, feed[-1])[1].startswith("Auto-manage added ")


def test_a_save_from_before_it_leaves_the_slot_empty_as_it_always_did():
    snap, state, em = new(3, 1, auto_lineup=True)
    assert snap.settings.fill_v == 0
    _hurt_kicker(snap, state, em)
    recap = _play(em, snap, state)
    assert any(not r["player"] for r in recap["your_game"]["starters"])
    assert not [w for w in recap["waivers"] if w.get("auto")]


def test_nothing_is_added_when_the_person_set_the_lineup_or_auto_manage_is_off():
    snap, state, em = new(3, 1, auto_lineup=True, fill_v=1)
    _hurt_kicker(snap, state, em)
    act.set_lineup(em, [list(r) for r in state.lineups[user_of(snap)]])  # set by hand this week
    recap = _play(em, snap, state)
    assert not [w for w in recap["waivers"] if w.get("auto")]
    snap2, state2, em2 = new(3, 1, auto_lineup=False, fill_v=1)
    _hurt_kicker(snap2, state2, em2)
    assert not [w for w in _play(em2, snap2, state2)["waivers"] if w.get("auto")]


def test_a_full_roster_never_drops_a_player_who_starts_soon():
    snap, state, em = new(3, 1, auto_lineup=True, fill_v=1)
    user = user_of(snap)
    before = set(state.rosters[user])
    _hurt_kicker(snap, state, em)
    ev = Evaluator(snap, state)
    soon = {pid for w in range(1, 4) for _s, pid in ev.best_lineup(state.rosters[user], w)[0] if pid}
    _play(em, snap, state)
    dropped = before - set(state.rosters[user])
    assert not (dropped & soon)


def test_a_position_you_emptied_on_purpose_is_left_alone():
    snap, state, em = new(3, 1, auto_lineup=True, fill_v=1)
    user = user_of(snap)
    for p in [p for p in state.rosters[user] if snap.players[p].pos == "K"]:
        state.rosters[user].remove(p)
        for row in state.lineups[user]:
            if row[1] == p:
                row[1] = None
    recap = _play(em, snap, state)
    assert not [w for w in recap["waivers"] if w.get("auto")]
    assert any(not r["player"] and r["slot"] == "K" for r in recap["your_game"]["starters"])
