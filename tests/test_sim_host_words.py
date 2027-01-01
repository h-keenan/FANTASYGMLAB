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


def _card(env, code):
    return env.client.get(f"/v1/sim/lobbies/preview/{code}").json()["invite"]


def test_the_signed_out_card_shows_the_rules_and_the_seats_open():
    from tests.test_sim_friend_leagues import code_of, join, make_app
    env = make_app()
    code = code_of(env, teams=8, settings={"scoring": "half", "superflex": True})
    join(env, code)
    card = _card(env, code)
    assert card["status"] == "open" and card["seats_open"] == 6
    assert card["rules"][0] == "Scoring: Half PPR, superflex" and card["rules"][1].startswith("Automatic")


def test_a_started_league_with_an_open_team_tells_the_card_so():
    from tests.test_sim_friend_leagues import tid_of
    env, code, lid = started()
    assert _card(env, code)["status"] == "started" and _card(env, code)["seats_open"] == 0
    tid = tid_of(env, lid, "ann")
    out = env.client.post(f"/v1/sim/leagues/{lid}/commissioner/teams/{tid}/hand-to-ai", headers=hdr("host")).json()
    assert out["ok"], out
    assert _card(env, code)["seats_open"] == 0  # an AI GM team is not open until the commissioner opens it
    assert env.client.post(f"/v1/sim/leagues/{lid}/commissioner/teams/{tid}/open", headers=hdr("host")).json()["ok"]
    assert _card(env, code)["seats_open"] == 1


def _get(env, path, user):
    return env.client.get(f"/v1/sim/leagues/{path}", headers=hdr(user)).json()


def test_somebody_who_left_reads_the_final_result_only_once_the_league_has_ended():
    env, code, lid = started()
    assert leave(env, code, "ann")["ok"]
    for page in ("game", "game/result", "game/recap", "game/wrapped"):
        out = _get(env, f"{lid}/{page}", "ann")
        assert out["reason"] == "left_league" and "AI GM" in out["message"], (page, out)  # nothing while it runs
    assert env.store.set_league(lid, {"status": "complete"})
    assert _get(env, f"{lid}/game", "ann").get("game"), "the game read opens for a former member of an ended league"
    for page in ("game/result", "game/recap", "game/wrapped"):
        assert _get(env, f"{lid}/{page}", "ann")["reason"] != "left_league", page
    # everything else stays closed: home, lineup, players, rosters
    for page in ("", "/lineup", "/free-agents", "/transactions", "/game/home", "/game/players", "/game/league/rosters"):
        out = _get(env, f"{lid}{page}", "ann")
        assert out.get("reason") in ("left_league", "not_member", "league_not_found"), (page, str(out)[:200])
    # a stranger still gets nothing, and the lobby says where to read
    assert _get(env, f"{lid}/game/result", "zed")["reason"] == "league_not_found"
    lobby_view = env.client.get(f"/v1/sim/lobbies/{code}", headers=hdr("ann")).json()["lobby"]
    assert lobby_view["left"] and lobby_view["result_league_id"] == lid and lobby_view["league_id"] is None


def test_the_lobby_points_a_former_member_nowhere_while_the_league_runs():
    env, code, lid = started()
    assert leave(env, code, "ann")["ok"]
    assert env.client.get(f"/v1/sim/lobbies/{code}", headers=hdr("ann")).json()["lobby"].get("result_league_id") is None


def test_a_dead_end_on_rejoin_says_to_ask_the_commissioner():
    env, code, lid = started()
    assert leave(env, code, "ann")["ok"]
    out = env.client.post(f"/v1/sim/lobbies/{code}/join", json={}, headers=hdr("ann")).json()
    assert out["reason"] == "no_open_seats" and "Ask the commissioner to open one" in out["message"]
