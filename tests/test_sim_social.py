"""The Social page's server side: the header count with chat, the Chats tab in one request, the person card and the block list.

In-memory stores, made-up names and ids, no network.
"""

from __future__ import annotations

import json

import pytest
from test_sim_chat import make_league
from test_sim_friends import IDS, NAMES, Rig, T0, at, call, friends, reads, route_world  # noqa: F401

from modules.sim import friends_views as views
from modules.sim import league_chat as chat
from modules.sim import social_chats
from modules.sim import usernames as un
from modules.sim.league_store import CHAT_BLOCKS, CHAT_MESSAGES, CHAT_MUTES, CHAT_STATE, MEMBERS

L1, L2, L3 = (f"{c * 8}-aaaa-4bbb-8ccc-dddddddddddd" for c in "123")
SECRET = "kitten-pancake-zebra"


@pytest.fixture(autouse=True)
def _on(monkeypatch):
    monkeypatch.setenv(friends.ENV_FLAG, "1")
    monkeypatch.setenv(un.ENV_FLAG, "1")
    monkeypatch.setenv(chat.ENV_FLAG, "1")
    monkeypatch.setitem(chat.KIND_ON, "friend", True)


_n = [0]


def league(rig, lid, keys, name="Sunday Crew", **kw):
    make_league(rig.store, lid, people=[(IDS[k], f"{k} FC") for k in keys], host=IDS[keys[0]], **kw)
    rig.backend.tables["sim_leagues"][-1]["name"] = name
    return lid


def terms(rig, *keys):
    for k in keys:
        assert chat.accept_terms(rig.store, IDS[k], {"version": chat.TERMS_VERSION}, T0)["ok"], k


def say(rig, key, text, lid=L1, seconds=0):
    _n[0] += 1
    out = chat.send(rig.store, lid, IDS[key], {"text": text, "command_id": f"cmd-{_n[0]:08d}"}, at(seconds))
    assert out["ok"], out
    return out


def world():
    rig = Rig("ann", "ben", "cy", "dee")
    league(rig, L1, ["ann", "ben", "cy"])
    league(rig, L2, ["ann", "dee"], name="Thursday Lights")
    terms(rig, "ann", "ben", "cy", "dee")
    return rig


def chats(rig, key="ann"):
    return social_chats.chats(rig.store, IDS[key])


# ------------------------------------------------------------------ the count


def test_the_count_adds_unread_chat_and_a_total_and_keeps_the_old_fields():
    rig = world()
    say(rig, "ben", "who wants a running back", seconds=10)
    say(rig, "cy", "me", seconds=20)
    rig.send("dee", "ann", at(30))
    out = rig.count("ann")
    assert out["count"] == 1 and out["requests"] == 1 and out["league_invites"] == 0
    assert out["chat_unread"] == 2 and out["total"] == 3


def test_with_chat_off_the_numbers_are_zero_and_no_chat_table_is_read(monkeypatch):
    rig = world()
    say(rig, "ben", "hello there", seconds=10)
    monkeypatch.delenv(chat.ENV_FLAG)
    log = reads(rig.backend)
    out = rig.count("ann")
    assert out["chat_unread"] == 0 and out["total"] == 0
    assert not [t for t in log if t.startswith("sim_chat") or t == "sim_leagues"]
    assert chats(rig) == friends.say(chats=[], unread=0, chat_on=False, terms_needed=False)


def test_a_missing_chat_table_never_hides_the_icon(monkeypatch):
    rig = world()
    monkeypatch.setattr(social_chats, "build", lambda *a, **k: (_ for _ in ()).throw(views.SimStoreError("missing")))
    assert rig.count("ann")["chat_unread"] == 0
    assert chats(rig)["chat_on"] is False


# ------------------------------------------------------------------ the Chats tab


def test_the_tab_lists_my_leagues_newest_activity_first_with_a_line_the_time_and_the_unread_number():
    rig = world()
    say(rig, "ben", "who wants a running back", seconds=10)
    say(rig, "dee", "draft is at 8", lid=L2, seconds=40)
    say(rig, "ann", "see you there", lid=L2, seconds=60)
    out = chats(rig)
    assert out["ok"] and out["chat_on"] and not out["terms_needed"]
    assert [c["name"] for c in out["chats"]] == ["Thursday Lights", "Sunday Crew"]
    first, second = out["chats"]
    assert first["last"] == "You: see you there" and first["unread"] == 1 and first["league_id"] == L2
    assert second["last"] == f"{NAMES['ben']}: who wants a running back" and second["unread"] == 1
    assert out["unread"] == 2


def test_reading_a_league_in_chat_clears_its_number_here():
    rig = world()
    say(rig, "ben", "hello", seconds=10)
    newest = chat.read(rig.store, L1, IDS["ann"])["latest"]
    assert chat.mark_read(rig.store, L1, IDS["ann"], newest, at(20))["ok"]
    assert next(c for c in chats(rig)["chats"] if c["league_id"] == L1)["unread"] == 0


def test_blocked_muted_removed_and_reported_messages_never_reach_a_preview_or_the_number():
    rig = world()
    say(rig, "ben", "an ordinary line", seconds=5)
    say(rig, "cy", f"blocked {SECRET}", seconds=20)
    rig.backend.insert(CHAT_BLOCKS, {"blocker_id": IDS["ann"], "blocked_id": IDS["cy"], "created_at": "2027-03-01T00:00:00Z"})
    row = next(c for c in chats(rig)["chats"] if c["league_id"] == L1)
    assert row["last"] == f"{NAMES['ben']}: an ordinary line" and row["unread"] == 1
    # the other direction: a person who blocked me is hidden too
    say(rig, "ben", f"from someone who blocked me {SECRET}", seconds=30)
    rig.backend.insert(CHAT_BLOCKS, {"blocker_id": IDS["ben"], "blocked_id": IDS["cy"], "created_at": "2027-03-01T00:00:00Z"})
    out = chats(rig, "cy")  # cy is not the commissioner: a person who blocked them is hidden too
    assert "from someone who blocked me" not in json.dumps(out)
    assert all(c["unread"] == 0 for c in out["chats"])
    # muted by the commissioner
    rig2 = world()
    say(rig2, "ben", "fine", seconds=5)
    say(rig2, "cy", f"muted {SECRET}", seconds=20)
    rig2.backend.insert(CHAT_MUTES, {"league_id": L1, "user_id": IDS["cy"], "by_role": "commissioner", "created_at": "x"})
    assert SECRET not in json.dumps(chats(rig2))
    # removed by its author
    rig3 = world()
    first = say(rig3, "ben", "to remove", seconds=5)
    say(rig3, "cy", "stays", seconds=25)
    assert chat.delete_message(rig3.store, L1, IDS["cy"], next(m["id"] for m in chat.read(rig3.store, L1, IDS["cy"])["messages"] if m.get("text") == "stays"), at(30))["ok"]
    assert next(c for c in chats(rig3)["chats"] if c["league_id"] == L1)["last"] == f"{NAMES['ben']}: to remove"
    assert first["ok"]


def test_a_message_hidden_by_enough_reports_or_by_my_own_report_is_not_shown():
    rig = world()
    say(rig, "ben", "kept line", seconds=5)
    bad = say(rig, "cy", f"bad {SECRET}", seconds=30)["message"]
    assert chat.report(rig.store, L1, IDS["ann"], bad["id"], "spam", at(40))["ok"]
    assert SECRET not in json.dumps(chats(rig))
    assert next(c for c in chats(rig)["chats"] if c["league_id"] == L1)["unread"] == 1


def test_a_person_who_turned_chat_off_in_a_league_sees_no_line_and_no_number_there():
    rig = world()
    say(rig, "ben", f"shh {SECRET}", seconds=5)
    assert chat.set_off_here(rig.store, L1, IDS["ann"], True, at(6))["ok"]
    out = chats(rig)
    row = next(c for c in out["chats"] if c["league_id"] == L1)
    assert row["last"] is None and row["unread"] == 0 and SECRET not in json.dumps(out)


def test_before_the_terms_the_rows_are_there_with_no_text_and_the_tab_says_so():
    rig = world()
    rig.add("eli")
    league(rig, L3, ["eli", "ben"], name="Late Joiners")
    out = chats(rig, "eli")
    assert out["ok"] and out["terms_needed"] is True and out["unread"] == 0
    assert [(c["name"], c["last"], c["unread"]) for c in out["chats"]] == [("Late Joiners", None, 0)]


def test_a_person_in_no_league_sees_nothing_and_never_another_persons_league():
    rig = world()
    rig.add("fay")
    terms(rig, "fay")
    say(rig, "ben", f"private {SECRET}", seconds=5)
    out = chats(rig, "fay")
    assert out["chats"] == [] and SECRET not in json.dumps(out)
    # a person who left is not a member
    rig.backend.tables[MEMBERS] = [m if not (m["league_id"] == L1 and m["user_id"] == IDS["cy"]) else {**m, "status": "left"} for m in rig.backend.tables[MEMBERS]]
    assert [c["league_id"] for c in chats(rig, "cy")["chats"]] == []


def test_ranked_and_pool_leagues_and_leagues_not_yet_open_are_not_chats():
    rig = world()
    league(rig, L3, ["ann", "ben"], name="Public One", variant="public")
    assert {c["league_id"] for c in chats(rig)["chats"]} == {L1, L2}


def test_the_number_of_reads_does_not_grow_with_the_number_of_leagues():
    rig = Rig("ann", "ben")
    terms(rig, "ann", "ben")
    ids = [f"{i:08d}-aaaa-4bbb-8ccc-dddddddddddd" for i in range(1, 9)]
    for n, lid in enumerate(ids[:2]):
        league(rig, lid, ["ann", "ben"], name=f"League {n}")
        say(rig, "ben", f"hi {n}", lid=lid, seconds=5 + n * 3)
    log = reads(rig.backend)
    assert len(chats(rig)["chats"]) == 2
    few = len(log)
    for n, lid in enumerate(ids[2:], start=2):
        league(rig, lid, ["ann", "ben"], name=f"League {n}")
        say(rig, "ben", f"hi {n}", lid=lid, seconds=5 + n * 3)
    log.clear()
    assert len(chats(rig)["chats"]) == 8
    assert len(log) == few and len(log) <= 18
    assert len([t for t in log if t == CHAT_MESSAGES]) == 1 and len([t for t in log if t == CHAT_STATE]) == 1


# ------------------------------------------------------------------ the person card


def test_the_card_shows_what_the_server_knows_and_only_that():
    rig = world()
    rig.befriend("ann", "ben")
    card = views.person(rig.store, rig.lobbies, IDS["ann"], NAMES["ben"], T0)["person"]
    assert card["username"] == NAMES["ben"] and card["state"] == "friends"
    assert card["facts"] == {"leagues_together": 1} and card["public_id"] is None and card["rank"] is None
    assert card["trade_leagues"] == [{"id": L1, "name": "Sunday Crew"}]
    assert not {"user_id", "email", "id"} & set(card)


def test_a_stranger_a_person_who_blocked_me_and_a_missing_name_are_one_answer_and_a_league_mate_is_a_card():
    rig = world()
    rig.add("gus")
    assert views.person(rig.store, rig.lobbies, IDS["ann"], NAMES["gus"], T0)["reason"] == "user_not_found"
    assert views.person(rig.store, rig.lobbies, IDS["ann"], "Nobody_Here", T0)["reason"] == "user_not_found"
    assert views.person(rig.store, rig.lobbies, IDS["ann"], NAMES["cy"], T0)["person"]["state"] == "none"  # in a league together
    rig.backend.insert(CHAT_BLOCKS, {"blocker_id": IDS["cy"], "blocked_id": IDS["ann"], "created_at": "2027-03-01T00:00:00Z"})
    assert views.person(rig.store, rig.lobbies, IDS["ann"], NAMES["cy"], T0)["reason"] == "user_not_found"


def test_a_person_i_blocked_is_a_card_in_state_blocked_with_no_trade_leagues():
    rig = world()
    assert friends.block(rig.store, IDS["ann"], {"username": NAMES["ben"]}, T0)["ok"]
    card = views.person(rig.store, rig.lobbies, IDS["ann"], NAMES["ben"], T0)["person"]
    assert card["state"] == "blocked" and card["trade_leagues"] == []


def test_a_finished_or_pre_draft_league_is_not_a_place_to_offer_a_trade():
    rig = Rig("ann", "ben")
    league(rig, L1, ["ann", "ben"], status="complete")
    assert views.person(rig.store, rig.lobbies, IDS["ann"], NAMES["ben"], T0)["person"]["trade_leagues"] == []


def test_the_card_costs_a_fixed_number_of_reads():
    rig = world()
    log = reads(rig.backend)
    views.person(rig.store, rig.lobbies, IDS["ann"], NAMES["ben"], T0)
    base = len(log)
    for k in ("eli", "fay", "gus"):
        rig.add(k)
    league(rig, L3, ["ann", "eli", "fay", "gus", "ben"], name="Big One")
    log.clear()
    views.person(rig.store, rig.lobbies, IDS["ann"], NAMES["ben"], T0)
    assert len(log) <= base + 1 and len(log) <= 24


# ------------------------------------------------------------------ the people I blocked


def test_the_block_list_names_people_and_unblock_works_by_id_and_by_username():
    rig = world()
    assert friends.block(rig.store, IDS["ann"], {"username": NAMES["ben"]}, T0)["ok"]
    assert friends.block(rig.store, IDS["ann"], {"username": NAMES["cy"]}, T0)["ok"]
    out = views.blocked_list(rig.store, IDS["ann"])
    assert [b["name"] for b in out["blocks"]] == [NAMES["ben"], NAMES["cy"]] and all(b["crest_seed"] for b in out["blocks"])
    assert IDS["ben"] not in json.dumps(out)
    assert views.unblock(rig.store, IDS["ann"], {"id": out["blocks"][0]["id"]})["unblocked"] is True
    assert views.unblock(rig.store, IDS["ann"], {"username": NAMES["cy"]})["unblocked"] is True
    assert views.blocked_list(rig.store, IDS["ann"])["blocks"] == []
    assert views.unblock(rig.store, IDS["ann"], {"id": 99999})["reason"] == "block_not_found"


def test_unblocking_someone_elses_block_changes_nothing():
    rig = world()
    friends.block(rig.store, IDS["ben"], {"username": NAMES["cy"]}, T0)
    theirs = rig.rows(CHAT_BLOCKS)[0]["id"]
    assert views.unblock(rig.store, IDS["ann"], {"id": theirs})["reason"] == "block_not_found"
    assert views.unblock(rig.store, IDS["ann"], {"username": NAMES["cy"]})["ok"]
    assert len(rig.rows(CHAT_BLOCKS)) == 1


# ------------------------------------------------------------------ the routes


def test_the_routes_answer_and_the_blocks_routes_work_with_chat_off(monkeypatch):
    env = route_world("ann", "ben")
    monkeypatch.delenv(chat.ENV_FLAG)
    assert call(env, "get", "/friends/count").json()["total"] == 0
    assert call(env, "get", "/social/chats").json()["chat_on"] is False
    call(env, "post", "/friends/block", json={"username": NAMES["ben"]})
    listed = call(env, "get", "/friends/blocks").json()["blocks"]
    assert [b["name"] for b in listed] == [NAMES["ben"]]
    assert call(env, "post", "/friends/blocks/remove", json={"id": listed[0]["id"]}).json()["unblocked"] is True
    assert call(env, "get", f"/friends/person?username={NAMES['ben']}").json()["reason"] == "user_not_found"


def test_a_name_on_the_card_can_be_reported_and_a_stranger_cannot(monkeypatch):
    rig = world()
    rig.add("gus")
    out = views.report_name(rig.store, rig.lobbies, IDS["ann"], {"username": NAMES["cy"], "reason": "offensive"}, T0)
    assert out["ok"], out
    assert views.report_name(rig.store, rig.lobbies, IDS["ann"], {"username": NAMES["gus"], "reason": "offensive"}, T0)["reason"] == "user_not_found"
    with pytest.raises(ValueError):
        views.report_name(rig.store, rig.lobbies, IDS["ann"], {"username": NAMES["ben"], "reason": "nope"}, T0)
