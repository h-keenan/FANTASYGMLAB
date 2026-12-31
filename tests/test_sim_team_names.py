"""Team names in a lobby are one per team: the same name (capitals and extra spaces ignored) is refused with a plain message,
the default name is never refused (the next free variant is given), and a lobby that already holds duplicates is left alone."""

from __future__ import annotations

import threading

from modules.sim.names import TEAM_NAME_TAKEN, free_variant, name_key
from tests.test_sim_friend_leagues import code_of, hdr, join, make_app, view


def names(env, code):
    return [m["team_name"] for m in view(env, code)["lobby"]["members"]]


def test_a_name_in_use_is_refused_whatever_the_capitals_and_spaces():
    env = make_app()
    code = code_of(env, team_name="Host FC")
    assert join(env, code, "ann", "Ann FC")["ok"]
    for typed in ("Ann FC", "ann fc", "  ANN   FC ", "Host FC", "host  fc"):
        out = join(env, code, "ben", typed)
        assert out["ok"] is False and out["reason"] == "team_name_taken" and out["message"] == TEAM_NAME_TAKEN, typed
        assert "—" not in out["message"]
    assert names(env, code) == ["Host FC", "Ann FC"]
    assert join(env, code, "ben", "Ben FC")["ok"]


def test_the_default_name_is_never_refused_everybody_gets_the_next_free_one():
    env = make_app()
    code = code_of(env, team_name="Host FC")
    for user in ("a", "b", "c"):
        assert join(env, code, user, "")["ok"]
    assert names(env, code) == ["Host FC", "Your Team", "Your Team 2", "Your Team 3"]
    assert join(env, code, "d", "your team 2")["reason"] == "team_name_taken"  # typed on purpose, it is a name like any other


def test_two_people_joining_with_one_name_at_once_cannot_both_keep_it():
    env = make_app()
    code = code_of(env, team_name="Host FC")
    out = {}

    def go(user):
        out[user] = join(env, code, user, "Twin FC")

    ts = [threading.Thread(target=go, args=(u,)) for u in ("x", "y", "z")]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert sum(1 for o in out.values() if o["ok"]) == 1 and sorted(o.get("reason", "") for o in out.values() if not o["ok"]) == ["team_name_taken"] * 2
    assert names(env, code).count("Twin FC") == 1


def test_a_lobby_that_already_holds_duplicates_is_not_touched():
    env = make_app()
    code = code_of(env, team_name="Same FC")
    lobby_id = env.lobby.tables["sim_lobbies"][0]["id"]
    env.lobby.tables["sim_lobby_members"].append({"lobby_id": lobby_id, "user_id": "old", "team_name": "same fc", "joined_at": "2027-01-01T00:00:00Z"})
    assert sorted(names(env, code)) == ["Same FC", "same fc"]
    assert join(env, code, "new", "Fresh FC")["ok"]
    assert len(names(env, code)) == 3


def test_free_variant_cuts_to_fit_and_name_key_ignores_capitals_and_spaces():
    assert name_key("  A   b ") == name_key("a B")
    long = "x" * 40
    got = free_variant(long, {name_key(long)}, 40)
    assert len(got) <= 40 and got.endswith(" 2") and name_key(got) != name_key(long)
