"""The lineup that WILL be played (modules/sim/game_lineup_plan.py): every projection, win chance and warning for the coming week reads it, and the
engine's own step uses the same rule, so what Home shows is the week that is played."""

from __future__ import annotations

from modules.sim import game_actions as act
from modules.sim import game_autosub as asub
from modules.sim import game_engine as eng
from modules.sim import game_home, game_view
from modules.sim.game_eval import Evaluator
from modules.sim.game_lineup_plan import auto_sets, planned_lineup
from modules.sim.game_state import apply_swaps
from tests.test_sim_autosub import hurt, new, user_of


def _starter(snap, state, ev):
    user = user_of(snap)
    return next(p for _s, p in state.lineups[user] if p and ev.status(p, state.week) == "healthy")


def _auto(seed=3, **extra):
    snap, state, em = new(seed, 1, auto_lineup=True, **extra)
    return snap, state, em


def test_a_hurt_starter_is_not_in_the_lineup_the_game_will_play():
    snap, state, em = _auto()
    user = user_of(snap)
    ev = Evaluator(snap, state)
    star = _starter(snap, state, ev)
    hurt(em, state, star, 3)
    ev = Evaluator(snap, state)
    assert auto_sets(snap, state, user, state.week)
    assert star in {p for _s, p in state.lineups[user]}  # the stored lineup is last set one
    planned = planned_lineup(snap, state, ev, user, state.week)
    assert star not in {p for _s, p in planned}
    assert planned == ev.best_lineup(state.rosters[user], state.week)[0]


def test_home_and_warnings_read_the_played_lineup_not_the_stored_one():
    snap, state, em = _auto()
    user = user_of(snap)
    asub.set_solo_switch(em, False)  # no autosub: only the game's own lineup step can fix a hurt starter
    star = _starter(snap, state, Evaluator(snap, state))
    hurt(em, state, star, 3)
    ev = Evaluator(snap, state)
    assert asub.open_warnings(snap, state, ev, user, state.week) == []  # the game fills the slot itself: nothing to fix
    m = game_home.home_view(snap, state, 5)["matchup"]
    assert m["you_projection"] == game_view.shown_total(ev, ev.best_lineup(state.rosters[user], state.week)[0], state.week)
    assert all(r["you"] is None or r["you"]["id"] != star for r in m["rows"])
    assert game_view.lineup_view(snap, state, 5)["projected_total"] == m["you_projection"]


def test_a_lineup_set_by_hand_this_week_stays_as_set():
    snap, state, em = _auto()
    user = user_of(snap)
    ev = Evaluator(snap, state)
    act.set_lineup(em, [list(r) for r in state.lineups[user]])  # a hand-set lineup (even an identical one) is the person's for the week
    asub.set_solo_switch(em, False)  # no sub: the lineup plays exactly as set
    star = _starter(snap, state, ev)
    hurt(em, state, star, 3)
    ev = Evaluator(snap, state)
    assert not auto_sets(snap, state, user, state.week)
    assert planned_lineup(snap, state, ev, user, state.week) == [list(r) for r in state.lineups[user]]
    assert [w["player_id"] for w in asub.open_warnings(snap, state, ev, user, state.week)] == [star]


def test_a_hand_set_lineup_plays_with_the_autosub_swap_it_will_get():
    snap, state, em = _auto()
    user = user_of(snap)
    ev = Evaluator(snap, state)
    act.set_lineup(em, [list(r) for r in state.lineups[user]])
    star = _starter(snap, state, ev)
    hurt(em, state, star, 3)
    ev = Evaluator(snap, state)
    planned = planned_lineup(snap, state, ev, user, state.week)
    swaps = asub.plan_swaps(snap, state, ev, user, asub.in_now(state, ev, user, state.week), state.week)
    assert swaps and star not in {p for _s, p in planned}
    assert sorted(p for _s, p in planned if p) == sorted(p for _s, p in apply_swaps(state.lineups[user], swaps) if p)


def test_the_engine_plays_the_lineup_home_showed():
    snap, state, em = _auto()
    user = user_of(snap)
    star = _starter(snap, state, Evaluator(snap, state))
    hurt(em, state, star, 3)
    ev = Evaluator(snap, state)
    shown = game_home.home_view(snap, state, 5)["matchup"]
    week = state.week
    recap = eng.run_week(em, snap, state, 5)
    played = [r["player"]["id"] for r in recap["your_game"]["starters"] if r["player"]]
    assert star not in played
    assert sorted(played) == sorted(r["you"]["id"] for r in shown["rows"] if r["you"])
    assert abs(recap["your_game"]["win_prob"] - shown["win_prob"]) < 0.02  # the same lineups; only the waiver and trade moves of the week can differ
    assert week == recap["week"]


def test_a_trade_reports_its_effect_on_your_weekly_lineup_from_your_side():
    from modules.sim.game_lineup_plan import trade_lineup_change

    snap, state, em = _auto()
    user = user_of(snap)
    ev = Evaluator(snap, state)
    roster = list(state.rosters[user])
    best_qb = max((p for p in roster if snap.players[p].pos == "QB"), key=lambda p: (ev.ros_mean(p), p))
    owned = state.owner_map()
    free_qb = max((p for p in snap.pids if p not in owned and snap.players[p].pos == "QB"), key=lambda p: (ev.ros_mean(p), p))
    assert trade_lineup_change(snap, state, ev, [best_qb], [free_qb]) < 0  # your best QB for a free agent: the lineup is worse
    assert trade_lineup_change(snap, state, ev, [], []) == 0.0
    bench = [p for p in roster if p not in {q for _s, q in state.lineups[user] if q}]
    assert trade_lineup_change(snap, state, ev, [bench[-1]], []) == 0.0  # giving up a bench player changes nothing on the field
