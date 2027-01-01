"""Small host findings: a draft queue names real players, and create never drops rules it was sent."""

from __future__ import annotations

from tests.test_sim_friend_leagues import ROWS, _fresh, code_of, create, hdr, join, make_app, view  # noqa: F401 - the autouse cache reset


def queue(env, code, pids, user="ann"):
    return env.client.post(f"/v1/sim/lobbies/{code}/draft-queue", json={"pids": pids}, headers=hdr(user)).json()


def test_a_draft_queue_with_an_unknown_player_is_refused_and_nothing_is_saved():
    env = make_app()
    code = code_of(env)
    join(env, code)
    top = ROWS[0]["pid"]
    out = queue(env, code, [top, "nobody", "nobody-2"])
    assert not out["ok"] and out["reason"] == "unknown_players" and out["pids"] == ["nobody", "nobody-2"]
    assert env.client.get(f"/v1/sim/lobbies/{code}/draft-queue", headers=hdr("ann")).json()["pids"] == []
    assert queue(env, code, [top, ROWS[1]["pid"], top])["queued"] == 2  # real ids, a repeat is folded as before


def test_create_names_the_rules_it_cannot_take_instead_of_ignoring_them():
    env = make_app()
    out = create(env, playoff_teams=4, trade_review="none", ai_takeover=False)
    assert not out["ok"] and out["reason"] == "setting_not_available"
    assert out["fields"] == ["playoff_teams", "trade_review", "ai_takeover"]
    assert "after you create the league" in out["message"]
    assert env.client.get("/v1/sim/lobbies/mine", headers=hdr("host")).json()["lobbies"] == []  # nothing was made
    assert create(env)["ok"]  # the body every client sends today is untouched
