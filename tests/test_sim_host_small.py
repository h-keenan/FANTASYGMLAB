"""Small host finding: create never drops rules it was sent."""

from __future__ import annotations

from tests.test_sim_friend_leagues import _fresh, create, hdr, make_app  # noqa: F401 - the autouse cache reset


def test_create_names_the_rules_it_cannot_take_instead_of_ignoring_them():
    env = make_app()
    out = create(env, playoff_teams=4, trade_review="none", ai_takeover=False)
    assert not out["ok"] and out["reason"] == "setting_not_available"
    assert out["fields"] == ["playoff_teams", "trade_review", "ai_takeover"]
    assert "after you create the league" in out["message"]
    assert env.client.get("/v1/sim/lobbies/mine", headers=hdr("host")).json()["lobbies"] == []  # nothing was made
    assert create(env)["ok"]  # the body every client sends today is untouched
