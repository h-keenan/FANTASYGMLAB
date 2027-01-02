"""One crest slot per Fantasy Sim team, decided once (modules/sim/crest_slots.py): a team keeps its colour from the lobby through the running season."""

from __future__ import annotations

from modules.sim import crest_slots
from modules.sim import league_core as core
from tests.test_sim_friend_leagues import code_of, edit, hdr, join, leave, make_app, run_pass, start, state_of, tid_of, view


def slots(env, code, user="host"):
    """``{team name: crest slot}`` as the lobby page answers it."""

    return {m["team_name"]: m["crest_slot"] for m in view(env, code, user)["lobby"]["members"]}


def invite_slots(env, code):
    out = env.client.get(f"/v1/sim/lobbies/preview/{code}").json()["invite"]
    return {s["team_name"]: s["crest_slot"] for s in out["seats"]}


def lobby_row(env):
    return env.lobby.tables["sim_lobbies"][0]


def test_a_person_keeps_one_slot_from_join_through_the_lobby_the_invite_the_start_and_the_season():
    env = make_app()
    code = code_of(env, teams=8)
    assert join(env, code, "ann", "Ann FC")["ok"] and join(env, code, "ben", "Ben FC")["ok"]
    lobby = slots(env, code)
    assert lobby == {"Host FC": 1, "Ann FC": 2, "Ben FC": 3}
    assert invite_slots(env, code) == lobby  # the invite preview draws the colour the team keeps
    assert view(env, code, "ann")["lobby"]["crest_slot"] == 2  # your own slot, for the row that stands for your team
    assert {k: v["crest_slot"] for k, v in {m["team_name"]: m for m in view(env, code, "ben")["lobby"]["members"]}.items()} == lobby
    lid = start(env, code)["lobby"]["league_id"]
    run_pass(env, env.clock[0])
    by_user = {"host": "Host FC", "ann": "Ann FC", "ben": "Ben FC"}
    assert {by_user[u]: int(tid_of(env, lid, u)) for u in by_user} == lobby  # the team id in the season IS the slot
    after = {m["team_name"]: (m["crest_slot"], m["team_id"]) for m in view(env, code)["lobby"]["members"]}
    assert after == {name: (slot, str(slot)) for name, slot in lobby.items()}
    assert invite_slots(env, code) == lobby  # still the same once the league runs
    state = state_of(env, lid)
    assert {t for t in state.seats} == {str(s) for s in lobby.values()}


def test_the_draft_is_still_drawn_by_lot_and_the_slot_does_not_say_who_picks_first():
    env = make_app()
    code = code_of(env, teams=8)
    for user, team in (("ann", "Ann FC"), ("ben", "Ben FC"), ("cal", "Cal FC")):
        assert join(env, code, user, team)["ok"]
    before = slots(env, code)
    lid = start(env, code)["lobby"]["league_id"]
    run_pass(env, env.clock[0])
    snap = core.get_snapshot(env.store, lid)
    people = {u: snap.team(tid_of(env, lid, u)).draft_slot for u in ("host", "ann", "ben", "cal")}
    assert sorted(people.values()) == [1, 2, 3, 4]  # the people hold the first four draft slots, in the order of the lot
    assert sorted(t.draft_slot for t in snap.teams) == list(range(1, 9))
    assert {u: int(tid_of(env, lid, u)) for u in people} == {"host": 1, "ann": 2, "ben": 3, "cal": 4} == {"host": before["Host FC"], "ann": before["Ann FC"], "ben": before["Ben FC"], "cal": before["Cal FC"]}
    assert snap.settings.user_slot == int(next(t.tid for t in snap.teams if t.is_user))


def test_somebody_leaving_or_joining_never_moves_anybody_else_and_a_returner_takes_the_old_slot_if_it_is_free():
    env = make_app()
    code = code_of(env, teams=8)
    for user, team in (("ann", "Ann FC"), ("ben", "Ben FC"), ("cal", "Cal FC")):
        assert join(env, code, user, team)["ok"]
    assert slots(env, code) == {"Host FC": 1, "Ann FC": 2, "Ben FC": 3, "Cal FC": 4}
    assert leave(env, code, "ben")["ok"]
    assert slots(env, code) == {"Host FC": 1, "Ann FC": 2, "Cal FC": 4}  # Cal did not slide down
    assert join(env, code, "dee", "Dee FC")["ok"]
    assert slots(env, code) == {"Host FC": 1, "Ann FC": 2, "Cal FC": 4, "Dee FC": 3}  # the lowest free slot
    assert leave(env, code, "ann")["ok"]
    assert join(env, code, "ann", "Ann FC")["ok"]  # back before anybody took slot 2
    assert slots(env, code) == {"Host FC": 1, "Ann FC": 2, "Cal FC": 4, "Dee FC": 3}
    assert leave(env, code, "cal")["ok"]
    assert join(env, code, "eve", "Eve FC")["ok"]  # takes slot 4
    assert join(env, code, "cal", "Cal FC")["ok"]  # Cal's slot is taken now: the next free one, and nobody else moves
    assert slots(env, code) == {"Host FC": 1, "Ann FC": 2, "Dee FC": 3, "Eve FC": 4, "Cal FC": 5}


def test_a_rename_never_changes_the_slot():
    env = make_app()
    code = code_of(env, teams=8)
    assert join(env, code, "ann", "Ann FC")["ok"]
    row = lobby_row(env)
    members = env.lobby.tables["sim_lobby_members"]
    before = crest_slots.resolve(row, members)
    for m in members:
        m["team_name"] = "A Brand New Name"  # what set_member_name writes, for everybody
    assert crest_slots.resolve(row, members) == before
    assert set(before.values()) == {1, 2}


def test_twelve_members_get_twelve_different_slots_and_twelve_different_colours():
    env = make_app()
    code = code_of(env, teams=12)
    for i in range(1, 12):
        assert join(env, code, f"u{i}", f"Team {i}")["ok"]
    got = list(slots(env, code).values())
    assert sorted(got) == list(range(1, 13))
    assert len({((s - 1) * 5) % 12 for s in got}) == 12  # the palette index crestSlotLook takes (web-next/src/lib/simCrest.ts): twelve different colours


def test_a_lobby_from_before_crest_slots_gets_them_in_join_order_and_a_league_already_running_keeps_its_team_ids():
    env = make_app()
    code = code_of(env, teams=8)
    for user, team in (("ann", "Ann FC"), ("ben", "Ben FC")):
        assert join(env, code, user, team)["ok"]
    assert "crest" in lobby_row(env)["rules"]
    lobby_row(env).pop("rules")  # a lobby made before this change stored nothing
    assert slots(env, code) == {"Host FC": 1, "Ann FC": 2, "Ben FC": 3}  # worked out from the join order when nothing is stored
    lid = start(env, code)["lobby"]["league_id"]
    run_pass(env, env.clock[0])
    assert env.store.get(lid).get("rules") is None  # no slots stored: the league deals its team ids in order, exactly as it always did
    snap = core.get_snapshot(env.store, lid)
    tids = sorted(tid_of(env, lid, u) for u in ("host", "ann", "ben"))
    assert tids == ["1", "2", "3"]
    assert all(t.draft_slot == int(t.tid) for t in snap.teams)  # draft slot = team id, as in every older league
    assert snap.settings.user_slot == 1


def test_a_league_row_without_slots_seats_people_by_the_lot_as_before():
    members = [{"user_id": f"u{i}", "team_name": f"T{i}", "joined_at": f"2027-01-0{i}T00:00:00+00:00"} for i in range(1, 5)]
    league = {"id": "L1", "variant": "private", "teams": 12, "seed": 7, "rules": None}
    assert core.member_tids(league, members) == ["1", "2", "3", "4"]
    ranked = {"id": "L2", "variant": "public", "teams": 12, "seed": 7, "rules": {"crest": {"slots": {"x": 3}}}}
    assert core.member_tids(ranked, members) == ["1", "2", "3", "4"]  # only a friends league reads slots
    bad = {"id": "L3", "variant": "private", "teams": 12, "seed": 7, "rules": {"crest": {"slots": {crest_slots.friend_rules.member_ref("L3", "u1"): 2}}}}
    assert core.member_tids(bad, members) == ["1", "2", "3", "4"]  # slots that do not cover everybody are never half used


def test_a_running_league_replays_to_the_digest_it_stored():
    env = make_app()
    code = code_of(env, teams=8)
    assert join(env, code, "ann", "Ann FC")["ok"]
    lid = start(env, code)["lobby"]["league_id"]
    run_pass(env, env.clock[0])
    state = state_of(env, lid)
    again = env.store.load_state(lid, core.get_snapshot(env.store, lid))
    assert state.digest() == again.digest()
    assert state.seq == again.seq > 0


def test_the_slot_is_not_an_overall_rank_and_never_named_overall():
    env = make_app()
    code = code_of(env, teams=8)
    assert join(env, code, "ann", "Ann FC")["ok"]
    text = str(view(env, code)) + str(env.client.get(f"/v1/sim/lobbies/preview/{code}").json())
    assert "overall" not in text
    assert edit(env, code, draft_order={"mode": "lot"})["changed"] == []
