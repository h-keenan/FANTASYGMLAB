"""Words that were false about a friends league (trade review, a seat left behind, a league that ended)."""

from __future__ import annotations

from modules.sim import friend_rules
from tests.test_sim_friend_leagues import _fresh, hdr, leave, started  # noqa: F401 - the autouse cache reset


def test_the_review_rule_says_the_commissioners_own_trades_are_not_reviewed():
    text = friend_rules.say("trade_review", "commissioner")
    assert text == "The commissioner can approve or veto every trade except the commissioner's own"
    assert friend_rules.say("trade_review", "none") == "Trades go through when both managers agree"


def _home(env, lid, user):
    return env.client.get(f"/v1/sim/leagues/{lid}", headers=hdr(user)).json()


def test_somebody_who_left_is_told_an_ai_runs_their_team_only_while_the_season_is_on():
    env, code, lid = started()
    assert leave(env, code, "ann")["ok"]
    running = _home(env, lid, "ann")
    assert running["reason"] == "left_league" and "An AI GM runs your old team" in running["message"]
    assert env.store.set_league(lid, {"status": "complete"})
    ended = _home(env, lid, "ann")
    assert ended["reason"] == "left_league" and "AI GM" not in ended["message"] and "over" in ended["message"]
