"""steady_v 1: an AI team's noise on the same offer is keyed to the season and the assets, so it does not flip from week to week for the week's sake."""

from __future__ import annotations

from modules.sim.game_ai import TradeDesk
from modules.sim.game_eval import Evaluator
from tests.test_sim_autosub import new, user_of


def _offer(snap, state):
    user = user_of(snap)
    ai = next(t for t in snap.tids if t != user)
    give = [max(state.rosters[user], key=lambda p: (snap.players[p].mean, p))]
    get = [max(state.rosters[ai], key=lambda p: (snap.players[p].mean, p))]
    return ai, give, get


def test_the_same_offer_gets_the_same_noise_in_every_week_of_the_season():
    snap, state, _ = new(3, 1, steady_v=1)
    ai, give, get = _offer(snap, state)
    ev = Evaluator(snap, state)
    weeks = [TradeDesk(ev, 99, week=w).noise(ai, give, get) for w in range(1, 9)]
    assert len(set(weeks)) == 1 and weeks[0] != 0.0
    assert TradeDesk(ev, 99, week=1).noise(ai, give, get) == TradeDesk(ev, 99, week=1).noise(ai, list(give), list(get))  # the order of a side never matters


def test_a_different_offer_or_a_different_season_is_a_different_draw():
    snap, state, _ = new(3, 1, steady_v=1)
    ai, give, get = _offer(snap, state)
    ev = Evaluator(snap, state)
    base = TradeDesk(ev, 99).noise(ai, give, get)
    other = next(p for p in state.rosters[ai] if p not in get)
    assert TradeDesk(ev, 99).noise(ai, give, [*get, other]) != base
    state.season_no = 2
    assert TradeDesk(Evaluator(snap, state), 99).noise(ai, give, get) != base


def test_a_save_from_before_it_keeps_the_weekly_noise():
    snap, state, _ = new(3, 1)
    assert snap.settings.steady_v == 0
    ai, give, get = _offer(snap, state)
    ev = Evaluator(snap, state)
    weeks = [TradeDesk(ev, 99, week=w).noise(ai, give, get) for w in range(1, 9)]
    assert len(set(weeks)) > 1  # keyed to the week, as it always was
    assert all(TradeDesk(ev, 99, week=w).noise(ai, give, get) == TradeDesk(ev, 99, week=w).noise(ai) for w in range(1, 4))
