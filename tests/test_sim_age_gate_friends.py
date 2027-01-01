"""One age gate for every way into a league with other people (modules/sim/age_check.py gate)."""

from __future__ import annotations

from modules.sim import age_check
from tests.test_sim_friend_leagues import T0, code_of, create, hdr, join, make_app, start, run_pass  # noqa: F401
from tests.test_sim_friend_leagues import _fresh  # noqa: F401 - the autouse cache reset


def put(env, user, result):
    assert env.lobby.insert("sim_age_checks", {"user_id": user, "result": result, "checked_on": "2027-01-01", "rule_version": age_check.RULE_VERSION})[0]


def post(env, path, user, body):
    return env.client.post(f"/v1/sim/lobbies{path}", json=body, headers=hdr(user)).json()


def test_under_13_on_file_is_refused_on_create_and_join_for_every_client():
    env = make_app()
    code = code_of(env)
    put(env, "kid", "under_13")
    for extra in ({}, {"age_supported": True}, {"birth_month": 1, "birth_year": 1990}):
        out = post(env, "", "kid", {"name": "Kid League", "teams": 8, "team_name": "Kid FC", **extra})
        assert out["reason"] == "under_13" and out["message"] == age_check.MESSAGES["under_13"] and not out["ok"]
        out = post(env, f"/{code}/join", "kid", {"team_name": "Kid FC", **extra})
        assert out["reason"] == "under_13" and out["message"] == age_check.MESSAGES["under_13"]
    assert [m["team_name"] for m in env.lobby.tables["sim_lobby_members"]] == ["Host FC"]
    assert len(env.lobby.tables["sim_lobbies"]) == 1


def test_no_answer_asks_a_client_that_can_answer_and_lets_an_old_build_through():
    env = make_app()
    code = code_of(env)
    out = post(env, f"/{code}/join", "ann", {"team_name": "Ann FC", "age_supported": True})
    assert out["reason"] == "age_needed" and out["message"] == age_check.MESSAGES["age_needed"]
    out = post(env, "", "ann", {"name": "Ann League", "teams": 8, "age_supported": True})
    assert out["reason"] == "age_needed"
    assert post(env, f"/{code}/join", "bob", {"team_name": "Bob FC"})["ok"]  # an old build cannot answer: as before
    assert "sim_age_checks" not in env.lobby.tables or not env.lobby.tables["sim_age_checks"]


def test_the_answer_sent_with_the_join_is_stored_and_the_join_goes_through():
    env = make_app()
    code = code_of(env)
    out = post(env, f"/{code}/join", "ann", {"team_name": "Ann FC", "age_supported": True, "birth_month": 1, "birth_year": 1990})
    assert out["ok"], out
    assert age_check.stored(env.lobby, "ann") == "13_plus"
    assert post(env, f"/{code}/join", "teen", {"team_name": "T", "age_supported": True, "birth_month": 1, "birth_year": 2025})["reason"] == "under_13"
    assert age_check.stored(env.lobby, "teen") == "under_13"


def test_an_open_seat_of_a_running_league_has_the_same_gate_and_members_stay():
    from tests.test_sim_friend_leagues import started
    env, code, lid = started()
    put(env, "kid", "under_13")
    out = post(env, f"/{code}/join", "kid", {"age_supported": True})
    assert out["reason"] == "under_13"
    # a member already in a running league is not thrown out even with an under 13 answer on file
    put(env, "ann", "under_13")
    assert post(env, f"/{code}/join", "ann", {})["reason"] == "already_joined"
    assert env.store.member(lid, "ann")["status"] == "active"
    assert post(env, f"/{code}/join", "newbie", {"age_supported": True})["reason"] in ("age_needed", "no_open_seats", "lobby_started")
