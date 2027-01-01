"""The commissioner's tools before the start (modules/sim/friend_commissioner.py): one owner for the lobby and the running league."""

from __future__ import annotations

from modules.sim import friend_rules
from modules.sim.lobby import LobbyStore
from tests.test_sim_friend_leagues import _fresh, code_of, edit, hdr, join, make_app, start, view  # noqa: F401 - the autouse cache reset


def tool(env, code, path, user="host", body=None):
    return env.client.post(f"/v1/sim/lobbies/{code}/commissioner/{path}", json=body or {}, headers=hdr(user)).json()


def block(env, code, user="host"):
    return env.client.get(f"/v1/sim/lobbies/{code}/commissioner", headers=hdr(user)).json()


def ref_of(env, code, team):
    seats = block(env, code)["commissioner"]["seats"]
    return next(s["team_id"] for s in seats if s["team_name"] == team)


def lobby(env, teams=8):
    code = code_of(env, teams=teams)
    assert join(env, code, "ann", "Ann FC")["ok"] and join(env, code, "ben", "Ben FC")["ok"]
    return code


def test_the_lobby_sends_the_running_leagues_commissioner_block_and_tools_only_to_its_commissioner():
    env = make_app()
    code = lobby(env)
    mine = block(env, code)["commissioner"]
    assert mine["stage"] == "lobby" and mine["is_commissioner"] and mine["tools"]["rename"]["available"]
    assert {s["team_name"] for s in mine["seats"]} == {"Host FC", "Ann FC", "Ben FC"}
    assert all(s["state"] == "person" for s in mine["seats"])
    member = block(env, code, "ann")["commissioner"]
    assert member["tools"] is None and not member["is_commissioner"]
    assert block(env, code, "stranger")["reason"] == "lobby_not_found"


def test_rename_visibility_and_a_new_code_change_the_lobby_and_only_the_commissioner_can():
    env = make_app()
    code = lobby(env)
    assert tool(env, code, "rename", "ann", {"name": "Mine now"})["reason"] == "not_host"
    assert tool(env, code, "rename", body={"name": "Friday Night"})["ok"]
    assert view(env, code)["lobby"]["name"] == "Friday Night"
    assert tool(env, code, "visibility", body={"visibility": "public"})["ok"]
    assert view(env, code)["lobby"]["visibility"] == "public"
    out = tool(env, code, "new-code")
    assert out["ok"] and out["code"] != code
    assert view(env, code)["reason"] == "lobby_not_found"
    assert view(env, out["code"], "ann")["lobby"]["is_member"]  # people already in stay in
    log = [c["summary"] for c in view(env, out["code"], "ann")["lobby"]["changes"]]
    assert any("new league code" in t for t in log) and any("renamed" in t for t in log)


def test_a_removed_person_gets_the_running_leagues_words_and_cannot_come_back_with_the_code_until_invited():
    env = make_app()
    code = lobby(env)
    ref = ref_of(env, code, "Ann FC")
    assert tool(env, code, f"teams/{ref}/remove", "ann")["reason"] == "not_host"
    assert tool(env, code, f"teams/{ref_of(env, code, 'Host FC')}/remove")["reason"] == "cannot_remove_self"
    assert tool(env, code, f"teams/{ref}/remove")["ok"]
    assert not view(env, code, "ann")["lobby"]["is_member"]
    out = join(env, code, "ann", "Ann FC")
    assert out["reason"] == "removed_from_league" and out["message"] == "You were removed from this league. The commissioner can invite you back."
    seat = next(s for s in block(env, code)["commissioner"]["seats"] if s["team_id"] == ref)
    assert seat["state"] == "removed"
    assert tool(env, code, f"teams/{ref}/invite-back")["ok"]
    assert join(env, code, "ann", "Ann FC")["ok"]


def test_a_removal_survives_a_settings_edit_and_the_start():
    env = make_app()
    code = lobby(env)
    assert tool(env, code, f"teams/{ref_of(env, code, 'Ben FC')}/remove")["ok"]
    assert edit(env, code, playoff_teams=4)["ok"]
    assert join(env, code, "ben", "Ben FC")["reason"] == "removed_from_league"
    assert start(env, code)["ok"]


def test_a_removal_keeps_no_account_id_and_still_counts_for_a_team_opened_after_the_start():
    env = make_app()
    code = lobby(env)
    assert tool(env, code, f"teams/{ref_of(env, code, 'Ben FC')}/remove")["ok"]
    lid = start(env, code)["lobby"]["league_id"]
    row = LobbyStore(env.lobby).by_id(lid)
    assert [set(r) for r in row["rules"]["lobby"]["removed"]] == [{"ref", "team_name"}]
    run_pass(env, env.clock[0])
    assert join(env, code, "ben", "Ben FC")["reason"] == "removed_from_league"


def test_the_commissioner_role_can_be_handed_over_before_the_start():
    env = make_app()
    code = lobby(env)
    ref = ref_of(env, code, "Ann FC")
    assert tool(env, code, f"teams/{ref}/make-commissioner")["ok"]
    assert view(env, code, "ann")["lobby"]["is_host"] and not view(env, code)["lobby"]["is_host"]
    assert tool(env, code, "rename", "host", {"name": "No"})["reason"] == "not_host"
    assert tool(env, code, f"teams/{ref_of(env, code, 'Ann FC')}/make-commissioner", "ann")["reason"] == "cannot_transfer_self"


def test_every_member_changes_their_own_team_name_and_never_takes_another_teams():
    env = make_app()
    code = lobby(env)

    def rename(user, name):
        return env.client.post(f"/v1/sim/lobbies/{code}/team-name", json={"team_name": name}, headers=hdr(user)).json()

    assert rename("host", "Hosts United")["ok"] and rename("ann", "Ann Again")["ok"]
    assert {m["team_name"] for m in view(env, code)["lobby"]["members"]} == {"Hosts United", "Ann Again", "Ben FC"}
    assert rename("ann", "ben fc")["reason"] == "team_name_taken"
    assert rename("stranger", "Nope")["reason"] == "lobby_not_found"


def test_after_the_start_the_lobby_tools_step_aside():
    env = make_app()
    code = lobby(env)
    assert start(env, code)["ok"]
    assert tool(env, code, "rename", body={"name": "Late"})["reason"] == "lobby_started"
    assert block(env, code)["reason"] == "lobby_started"


def test_settings_that_cannot_be_changed_are_refused_and_never_answered_ok():
    env = make_app()
    code = lobby(env)
    out = edit(env, code, bogus=1)
    assert not out["ok"] and out["reason"] == "setting_not_available" and out["fields"] == ["bogus"]
    out = edit(env, code, name="Renamed Here", visibility="public")
    assert out["ok"] and {c["field"] for c in out["changed"]} == {"name", "visibility"}
    assert view(env, code)["lobby"]["name"] == "Renamed Here"
    assert edit(env, code, "ann", name="Not mine")["reason"] == "not_host"
    assert friend_rules.member_ref("a", "b")  # the opaque ref is the one the seats carry


# ---------------------------------------------------------------- the game time, before the start

from tests.test_sim_friend_leagues import run_pass, started  # noqa: E402


def test_the_lobby_lets_the_commissioner_pick_the_game_time_with_the_running_leagues_tool_and_says_when_the_first_game_is():
    env = make_app()
    code = lobby(env)
    tools = block(env, code)["commissioner"]["tools"]
    assert tools["game_time"]["available"] and tools["game_time"]["current"] == "" and len(tools["game_time"]["choices"]) == 24
    assert "game_time_utc" not in view(env, code)["lobby"] and "first_game_at" not in view(env, code)["lobby"]  # nothing picked: the answer is as it always was
    assert tool(env, code, "game-time", "ann", {"game_hour": 20})["reason"] == "not_host"
    out = tool(env, code, "game-time", body={"game_hour": 20, "time_zone": "America/New_York"})
    assert out["ok"] and out["game_time_utc"] == "20:00"
    shown = view(env, code)["lobby"]
    assert shown["game_time_utc"] == "20:00" and shown["first_game_at"]
    assert block(env, code)["commissioner"]["tools"]["game_time"]["current"] == "20:00"
    assert block(env, code)["commissioner"]["clock"]["game_time_utc"] == "20:00"


def test_a_picked_game_time_sets_the_first_game_and_an_unpicked_lobby_starts_as_it_always_did():
    plain, _, lid = started()
    default_due = plain.store.get(lid)["next_due_at"]
    env = make_app()
    code = lobby(env)
    assert tool(env, code, "game-time", body={"game_hour": 20})["ok"]
    assert start(env, code)["ok"]
    league_id = view(env, code)["lobby"]["league_id"]
    run_pass(env, env.clock[0])
    due = env.store.get(league_id)["next_due_at"]
    assert default_due.startswith("2027-01-06T12:00")  # unpicked: a week length after the start, as always
    assert due.startswith("2027-01-06T20:00")  # picked: the first 20:00 UTC at or after that
    assert env.store.get(league_id)["settings"]["game_clock"] == {"tz": "UTC", "local": "20:00"}
    assert "game_clock" not in plain.store.get(lid)["settings"]  # the default league keeps what it had


def test_the_game_time_survives_a_settings_edit():
    env = make_app()
    code = lobby(env)
    assert tool(env, code, "game-time", body={"game_hour": 9})["ok"]
    assert edit(env, code, playoff_teams=4)["ok"]
    assert view(env, code)["lobby"]["game_time_utc"] == "09:00"
