"""The friends list (FRIENDS_ENABLED): find by exact username, requests, link, blocks, league invites, the page reads, suggestions, deletion.

In-memory stores only: no real data, no network, made-up names.
"""

from __future__ import annotations

import json
import re
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient
from test_sim_league_ranks import put_result

from modules.sim import age_check
from modules.sim import api as sim_api
from modules.sim import friend_invites as invites
from modules.sim import friends, friends_views as views
from modules.sim import league_chat as chat
from modules.sim import usernames as un
from modules.sim.league_store import (
    CHAT_BLOCKS, FRIEND_HIDES, FRIEND_INVITES, FRIEND_PREFS, FRIEND_REQUESTS, FRIENDSHIPS, MEMBERS, USERNAMES, InMemoryLeagueBackend, LeagueStore,
)
from modules.sim.lobby import InMemoryLobbyBackend, LobbyStore
from modules.sim.store import InMemoryBackend, SimStoreError

T0 = datetime(2027, 3, 1, 12, 0, 0, tzinfo=timezone.utc)
FRIEND_TABLES = (FRIEND_PREFS, FRIENDSHIPS, FRIEND_REQUESTS, FRIEND_INVITES, FRIEND_HIDES)
IDS = {n: f"usr-{n}-4f2a9c71" for n in ("ann", "ben", "cy", "dee", "eli", "fay", "gus", "hal", "ivy", "jo", "kit")}
NAMES = {"ann": "Foxden", "ben": "Nightowl", "cy": "Bisonbeth", "dee": "Otterpop", "eli": "Copperkid", "fay": "Mooseline", "gus": "Gusto_Tem",
         "hal": "Halcyon", "ivy": "Ivywood", "jo": "Jostle", "kit": "Kitbag"}


@pytest.fixture(autouse=True)
def _on(monkeypatch):
    monkeypatch.setenv(friends.ENV_FLAG, "1")
    monkeypatch.setenv(un.ENV_FLAG, "1")


def at(seconds: float = 0, days: float = 0) -> datetime:
    return T0 + timedelta(seconds=seconds, days=days)


class Rig:
    def __init__(self, *people: str, backend=None) -> None:
        self.backend = backend or InMemoryLeagueBackend()
        self.store = LeagueStore(self.backend)
        self.lobby_backend = InMemoryLobbyBackend()
        self.lobbies = LobbyStore(self.lobby_backend)
        self.n = 0
        for p in people:
            self.add(p)

    def add(self, key: str, *, age: bool = True, name: bool = True) -> str:
        uid = IDS.setdefault(key, f"usr-{key}-4f2a9c71")
        NAMES.setdefault(key, key.capitalize() + "_x")
        if age:
            assert age_check.decide(self.backend, uid, 1, 1990, T0).allowed
        if name:
            assert un.set_username(self.store, uid, NAMES[key], T0)["ok"]
        return uid

    @property
    def rig(self) -> "Rig":
        return self

    def cmd(self) -> str:
        self.n += 1
        return f"cmd-{self.n:08d}"

    def send(self, who: str, to: str, now=T0):
        return friends.send_request(self.store, IDS[who], {"username": NAMES[to] if to in NAMES else to, "command_id": self.cmd()}, now)

    def befriend(self, a: str, b: str, now=T0):
        assert self.send(a, b, now)["ok"]
        out = friends.accept_request(self.store, IDS[b], {"username": NAMES[a]}, now)
        assert out["ok"], out

    def page(self, who: str, now=T0, **kw):
        return views.page(self.store, self.lobbies, IDS[who], now, **kw)

    def count(self, who: str):
        return views.count(self.store, self.lobbies, IDS[who])

    def rows(self, table):
        return self.backend.tables.get(table, [])

    def lobby(self, host: str = "ann", teams: int = 8, members=()):
        row = self.lobbies.create(IDS[host], name="Thursday Lights", visibility="invite", week_hours=48, teams=teams, team_name=f"{host} FC")
        for m in members:
            self.lobbies.add_member(row["id"], IDS[m], f"{m} FC")
        return row

    def invite(self, who: str, lobby, names, command=None):
        return invites.invite(self.store, self.lobbies, IDS[who], {"code": lobby["code"], "usernames": names, "command_id": command or self.cmd()}, T0)


def reads(backend):
    log: list[str] = []
    real = backend.select

    def spy(table, **kw):
        log.append(table)
        return real(table, **kw)

    backend.select = spy
    return log


def users_in(answer) -> str:
    return json.dumps(answer, sort_keys=True)


# ------------------------------------------------------------------ finding people: exact name only, one answer for everything hidden


def test_a_person_is_found_by_the_exact_username_with_any_capitals_and_an_optional_at_sign():
    rig = Rig("ann", "ben")
    for typed in ("Nightowl", "nightowl", "NIGHTOWL", "@nightowl", "  @NightOwl "):
        out = friends.find(rig.store, IDS["ann"], typed, T0)
        assert out["ok"] and out["person"] == {"username": "Nightowl", "crest_seed": friends.crest_seed("nightowl"), "state": "none"}, typed


@pytest.mark.parametrize("typed", ["Night", "nightow", "owl", "night%", "ni*", "night owl", "", "x" * 40, "Night_", "9night", None, 7])
def test_no_partial_search_and_no_list_of_people(typed):
    rig = Rig("ann", "ben")
    out = friends.find(rig.store, IDS["ann"], typed, T0)
    assert out == friends.say("user_not_found")


def test_unknown_blocked_requests_off_hidden_and_reserved_names_all_give_the_very_same_answer():
    rig = Rig("ann", "ben", "cy", "dee", "eli")
    friends.set_allow_requests(rig.store, IDS["ben"], False, T0)  # ben: requests off
    friends.block(rig.store, IDS["cy"], {"username": "Foxden"}, T0)  # cy blocked ann
    un.decide(rig.store, "Otterpop", "hide", T0)  # dee: name hidden by review
    assert un.on_account_deleted(rig.store, IDS["eli"], T0) is None  # eli: a reserved (deleted) name
    answers = [friends.find(rig.store, IDS["ann"], name, T0) for name in ("Nightowl", "Bisonbeth", "Otterpop", "Copperkid", "Nobodyhere")]
    assert all(a == friends.say("user_not_found") for a in answers), answers
    assert answers[0]["message"] == "We could not find that username."


def test_lookups_are_rate_limited_and_the_limit_is_plain():
    rig = Rig("ann", "ben")
    out = [friends.find(rig.store, IDS["ann"], "Nightowl", at(i)) for i in range(25)]
    assert [o["ok"] for o in out[:20]] == [True] * 20
    assert out[20]["reason"] == "rate_limited" and "Wait a minute" in out[20]["message"]
    assert friends.find(rig.store, IDS["ann"], "Nightowl", at(61))["ok"]  # the next minute works again


def test_finding_needs_a_username_and_the_13_plus_answer():
    rig = Rig("ann", "ben")
    rig.add("nou", name=False)
    rig.add("noage", age=False)
    assert friends.find(rig.store, IDS.get("nou", "usr-nou-4f2a9c71"), "Nightowl", T0)["reason"] == "needs_username"
    assert friends.find(rig.store, "usr-noage-4f2a9c71", "Nightowl", T0)["reason"] == "age_needed"
    assert friends.find(rig.store, IDS["ann"], "foxden", T0)["person"]["state"] == "you"


def test_a_person_under_13_gets_the_chat_refusal_everywhere_and_the_age_route_answer_is_shared():
    rig = Rig("ann", "ben")
    kid = rig.add("kid", age=False)
    assert friends.set_age(rig.store, kid, {"birth_month": 1, "birth_year": 2025}, T0)["reason"] == "under_13"
    for call in (lambda: friends.find(rig.store, kid, "Nightowl", T0), lambda: friends.send_request(rig.store, kid, {"username": "Nightowl", "command_id": "cmd-00000001"}, T0),
                 lambda: friends.accept_request(rig.store, kid, {"username": "Nightowl"}, T0), lambda: views.page(rig.store, rig.lobbies, kid, T0),
                 lambda: views.suggestions(rig.store, kid, T0), lambda: friends.open_link(rig.store, kid, "x" * 32, T0)):
        out = call()
        assert out["reason"] == "under_13" and out["message"] == age_check.MESSAGES["under_13"]
    assert views.count(rig.store, rig.lobbies, kid) == friends.say(count=0, requests=0, league_invites=0, chat_unread=0, total=0)
    old = rig.add("old", age=False)
    assert friends.send_request(rig.store, old, {"username": "Nightowl", "command_id": "cmd-00000002"}, T0)["reason"] == "age_needed"
    assert friends.set_age(rig.store, old, {"birth_month": 1, "birth_year": 1990}, T0)["ok"]
    assert friends.send_request(rig.store, old, {"username": "Nightowl", "command_id": "cmd-00000003"}, T0)["ok"]


# ------------------------------------------------------------------ requests


def test_send_accept_and_both_see_each_other_and_the_request_is_gone():
    rig = Rig("ann", "ben")
    sent = rig.send("ann", "ben")
    assert sent["ok"] and sent["state"] == "requested" and sent["person"]["username"] == "Nightowl"
    assert [r["username"] for r in rig.page("ben")["requests_in"]] == ["Foxden"]
    assert [r["username"] for r in rig.page("ann")["requests_out"]] == ["Nightowl"]
    assert rig.count("ben") == friends.say(count=1, requests=1, league_invites=0, chat_unread=0, total=1)
    done = friends.accept_request(rig.store, IDS["ben"], {"username": "foxden"}, T0)
    assert done["ok"] and done["state"] == "friends"
    for who, other in (("ann", "Nightowl"), ("ben", "Foxden")):
        page = rig.page(who)
        assert [f["username"] for f in page["friends"]["items"]] == [other] and not page["requests_in"] and not page["requests_out"] and page["badge"] == 0
    assert not rig.rows(FRIEND_REQUESTS) and len(rig.rows(FRIENDSHIPS)) == 1
    assert rig.rows(FRIENDSHIPS)[0]["a_id"] < rig.rows(FRIENDSHIPS)[0]["b_id"]


def test_sending_twice_is_one_request_and_a_repeated_command_is_marked_duplicate():
    rig = Rig("ann", "ben")
    body = {"username": "Nightowl", "command_id": "cmd-00000009"}
    first = friends.send_request(rig.store, IDS["ann"], body, T0)
    again = friends.send_request(rig.store, IDS["ann"], body, at(1))
    assert first["ok"] and again["ok"] and again["duplicate"] is True and len(rig.rows(FRIEND_REQUESTS)) == 1
    assert rig.send("ann", "ben", at(2))["duplicate"] is True and len(rig.rows(FRIEND_REQUESTS)) == 1


def test_a_send_needs_a_command_id_a_name_and_a_username_of_your_own():
    rig = Rig("ann", "ben")
    with pytest.raises(ValueError):
        friends.send_request(rig.store, IDS["ann"], {"username": "Nightowl"}, T0)
    with pytest.raises(ValueError):
        friends.send_request(rig.store, IDS["ann"], {"username": "Nightowl", "command_id": "short"}, T0)
    assert friends.send_request(rig.store, IDS["ann"], {"command_id": "cmd-00000001"}, T0)["reason"] == "user_not_found"
    rig.add("nou", name=False)
    out = friends.send_request(rig.store, "usr-nou-4f2a9c71", {"username": "Nightowl", "command_id": "cmd-00000002"}, T0)
    assert out["reason"] == "needs_username" and not rig.rows(FRIEND_REQUESTS)
    assert friends.send_request(rig.store, IDS["ann"], {"username": "Foxden", "command_id": "cmd-00000003"}, T0)["reason"] == "cannot_add_self"


def test_two_people_asking_each_other_become_friends_one_after_the_other_and_at_the_same_moment():
    rig = Rig("ann", "ben")
    assert rig.send("ann", "ben")["state"] == "requested"
    assert rig.send("ben", "ann", at(1))["state"] == "friends"
    assert len(rig.rows(FRIENDSHIPS)) == 1 and not rig.rows(FRIEND_REQUESTS)

    class Twin(InMemoryLeagueBackend):  # ben's request lands between ann's insert and ann's second look
        fired = False

        def insert(self, table, row):
            out = super().insert(table, row)
            if table == FRIEND_REQUESTS and not self.fired and row["from_id"] == IDS["cy"]:
                self.fired = True
                super().insert(FRIEND_REQUESTS, {"from_id": IDS["dee"], "to_id": IDS["cy"], "status": "open", "command_id": "cmd-twin0001", "created_at": "x", "declined_at": None})
            return out

    rig = Rig("cy", "dee", backend=Twin())
    out = rig.send("cy", "dee")
    assert out["state"] == "friends" and len(rig.rows(FRIENDSHIPS)) == 1 and not rig.rows(FRIEND_REQUESTS)
    assert friends.send_request(rig.store, IDS["dee"], {"username": "Bisonbeth", "command_id": "cmd-twin0002"}, at(1))["reason"] == "already_friends"


def test_two_devices_of_two_people_accepting_at_once_make_exactly_one_friendship():
    rig = Rig("ann", "ben")
    rig.send("ann", "ben")
    out: list[dict] = []
    gate = threading.Barrier(4)

    def accept_one():
        gate.wait()
        out.append(friends.accept_request(rig.store, IDS["ben"], {"username": "Foxden"}, T0))

    def send_back():
        gate.wait()
        out.append(rig.send("ben", "ann"))

    threads = [threading.Thread(target=f) for f in (accept_one, accept_one, send_back, send_back)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert len(rig.rows(FRIENDSHIPS)) == 1 and not rig.rows(FRIEND_REQUESTS)
    assert all(o["ok"] or o["reason"] in ("request_not_found", "already_friends") for o in out), out


def test_the_same_request_sent_from_two_devices_at_once_is_one_request():
    rig = Rig("ann", "ben")
    out: list[dict] = []
    gate = threading.Barrier(4)

    def go():
        gate.wait()
        out.append(friends.send_request(rig.store, IDS["ann"], {"username": "Nightowl", "command_id": "cmd-thread01"}, T0))

    threads = [threading.Thread(target=go) for _ in range(4)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert all(o["ok"] and o["state"] == "requested" for o in out) and len(rig.rows(FRIEND_REQUESTS)) == 1


def test_decline_is_silent_the_sender_still_sees_it_waiting_and_can_ask_again_only_after_30_days():
    rig = Rig("ann", "ben")
    rig.send("ann", "ben")
    assert friends.decline_request(rig.store, IDS["ben"], {"username": "Foxden"}, at(5))["ok"]
    assert not rig.page("ben", at(6))["requests_in"] and rig.count("ben")["count"] == 0
    assert [r["username"] for r in rig.page("ann", at(6))["requests_out"]] == ["Nightowl"]  # nothing told
    assert rig.count("ann")["count"] == 0
    for days in (1, 15, 29):  # asking again inside the 30 days changes nothing and is not refused out loud
        again = rig.send("ann", "ben", at(5, days))
        assert again["ok"] and again["state"] == "requested" and again["duplicate"] is True
        assert not rig.page("ben", at(6, days))["requests_in"]
    later = rig.send("ann", "ben", at(10, 31))
    assert later["ok"] and "duplicate" not in later
    assert [r["username"] for r in rig.page("ben", at(11, 31))["requests_in"]] == ["Foxden"]
    assert len(rig.rows(FRIEND_REQUESTS)) == 1 and rig.rows(FRIEND_REQUESTS)[0]["status"] == "open"


def test_when_the_decliner_asks_back_they_become_friends():
    rig = Rig("ann", "ben")
    rig.send("ann", "ben")
    friends.decline_request(rig.store, IDS["ben"], {"username": "Foxden"}, at(1))
    assert rig.send("ben", "ann", at(2))["state"] == "friends"


def test_decline_forgotten_after_30_days_stops_counting_against_the_sender():
    rig = Rig("ann", "ben")
    rig.send("ann", "ben")
    friends.decline_request(rig.store, IDS["ben"], {"username": "Foxden"}, at(1))
    assert len(rig.page("ann", at(2))["requests_out"]) == 1
    assert rig.page("ann", at(1, 31))["requests_out"] == [] and not rig.rows(FRIEND_REQUESTS)


def test_cancelling_a_declined_request_is_not_a_way_to_ask_again_sooner():
    rig = Rig("ann", "ben")
    rig.send("ann", "ben")
    friends.decline_request(rig.store, IDS["ben"], {"username": "Foxden"}, at(1))
    cancel = lambda t: friends.cancel_request(rig.store, IDS["ann"], {"username": "Nightowl"}, t)  # noqa: E731
    assert cancel(at(2))["ok"] and rig.page("ann", at(3))["requests_out"] == []  # to the sender it is gone, as for any request
    assert friends.find(rig.store, IDS["ann"], "Nightowl", at(4))["person"]["state"] == "none"
    assert cancel(at(5))["reason"] == "request_not_found"
    again = rig.send("ann", "ben", at(6))
    assert again["ok"] and again["state"] == "requested" and "duplicate" not in again  # reads like a first request
    assert rig.page("ben", at(7))["requests_in"] == [] and rig.count("ben")["count"] == 0  # and the person who declined is left alone
    assert [r["username"] for r in rig.page("ann", at(7))["requests_out"]] == ["Nightowl"]
    assert cancel(at(8))["ok"] and rig.send("ann", "ben", at(9, 31))["ok"]
    assert [r["username"] for r in rig.page("ben", at(10, 31))["requests_in"]] == ["Foxden"]  # 30 days after the decline it is a real request again


def test_a_request_cancelled_after_a_decline_does_not_make_friends_when_the_other_person_asks():
    rig = Rig("ann", "ben")
    rig.send("ann", "ben")
    friends.decline_request(rig.store, IDS["ben"], {"username": "Foxden"}, at(1))
    friends.cancel_request(rig.store, IDS["ann"], {"username": "Nightowl"}, at(2))
    assert rig.send("ben", "ann", at(3))["state"] == "requested" and not rig.rows(FRIENDSHIPS)


def test_cancel_remove_and_nothing_to_cancel():
    rig = Rig("ann", "ben", "cy")
    rig.send("ann", "ben")
    assert friends.cancel_request(rig.store, IDS["ann"], {"username": "Nightowl"}, T0)["ok"] and not rig.rows(FRIEND_REQUESTS)
    assert friends.cancel_request(rig.store, IDS["ann"], {"username": "Nightowl"}, T0)["reason"] == "request_not_found"
    assert friends.accept_request(rig.store, IDS["ben"], {"username": "Foxden"}, T0)["reason"] == "request_not_found"
    rig.befriend("ann", "cy")
    assert friends.remove_friend(rig.store, IDS["cy"], {"username": "Foxden"}, T0)["ok"] and not rig.rows(FRIENDSHIPS)
    assert friends.remove_friend(rig.store, IDS["cy"], {"username": "Foxden"}, T0)["reason"] == "not_friends"
    assert friends.remove_friend(rig.store, IDS["cy"], {"username": "Nightowl"}, T0)["reason"] == "not_friends"


def test_twenty_open_requests_at_most_and_a_cancel_frees_a_place():
    rig = Rig("ann")
    for i in range(21):
        rig.add(f"p{i:02d}")
    sent = [rig.send("ann", f"P{i:02d}_x", at(i * 7)) for i in range(20)]
    assert all(s["ok"] for s in sent)
    over = rig.send("ann", "P20_x", at(200))
    assert over["reason"] == "too_many_requests" and "20" in over["message"]
    friends.cancel_request(rig.store, IDS["ann"], {"username": "P00_x"}, at(201))
    assert rig.send("ann", "P20_x", at(202))["ok"]
    assert len(rig.rows(FRIEND_REQUESTS)) == 20


def test_two_sends_racing_past_twenty_give_the_last_one_back():
    class Racing(InMemoryLeagueBackend):
        """The 20th and 21st request of the same person land at once: both counted 19 before inserting, and the other one got in first."""

        def insert(self, table, row):
            if table == FRIEND_REQUESTS and row["to_id"] == "usr-p19-4f2a9c71":
                super().insert(FRIEND_REQUESTS, {"from_id": row["from_id"], "to_id": "usr-p20-4f2a9c71", "status": "open", "command_id": "cmd-race0001",
                                                 "created_at": "x", "declined_at": None})
            return super().insert(table, row)

    rig = Rig("ann", backend=Racing())
    for i in range(20):
        rig.add(f"p{i:02d}")
    for i in range(19):
        assert rig.send("ann", f"P{i:02d}_x", at(i * 7))["ok"]
    out = rig.send("ann", "P19_x", at(300))  # its own row is the 21st by id: it is given back
    assert out["reason"] == "too_many_requests"
    assert len(rig.rows(FRIEND_REQUESTS)) == 20 and not any(r["to_id"] == "usr-p19-4f2a9c71" for r in rig.rows(FRIEND_REQUESTS))


def test_the_daily_send_limit():
    rig = Rig("ann")
    for i in range(45):
        rig.add(f"q{i:02d}")
    clock = 0
    for batch in range(4):  # ten a minute, forty a day
        for i in range(10):
            n = batch * 10 + i
            assert rig.send("ann", f"Q{n:02d}_x", at(clock + i))["ok"], n
        for i in range(10):
            friends.cancel_request(rig.store, IDS["ann"], {"username": f"Q{batch * 10 + i:02d}_x"}, at(clock + 11))
        clock += 70
    over = rig.send("ann", "Q40_x", at(clock))
    assert over["reason"] == "rate_limited"
    assert rig.send("ann", "Q40_x", at(1, 1))["ok"]  # tomorrow


def test_the_per_minute_send_limit():
    rig = Rig("ann")
    for i in range(12):
        rig.add(f"r{i:02d}")
    got = [rig.send("ann", f"R{i:02d}_x", at(i)) for i in range(12)]
    assert [g["ok"] for g in got] == [True] * 10 + [False] * 2 and got[10]["reason"] == "rate_limited"


def test_two_hundred_friends_at_most_for_either_side_and_the_answers_say_whose_list_is_full():
    rig = Rig("ann", "ben", "cy")
    for i in range(199):
        other = f"usr-bulk{i:03d}-4f2a9c71"
        rig.backend.tables.setdefault(FRIENDSHIPS, []).append({"id": i - 1000, "a_id": min(IDS["ann"], other), "b_id": max(IDS["ann"], other), "created_at": "x"})
    rig.befriend("ann", "ben")  # the 200th
    assert len(friends.friend_ids(rig.store, IDS["ann"])) == 200
    assert rig.send("cy", "ann")["ok"]  # asking is allowed: it is accepting that has the limit
    full = friends.accept_request(rig.store, IDS["ann"], {"username": "Bisonbeth"}, at(1))
    assert full["reason"] == "friends_full" and "200" in full["message"] and len(rig.rows(FRIEND_REQUESTS)) == 1
    assert rig.send("ann", "cy", at(2))["reason"] == "friends_full"  # asking back would make them friends: the same limit
    # the other side: cy accepts a request from somebody with 200 friends
    rig.backend.tables[FRIEND_REQUESTS].clear()
    token = friends.prefs_of(rig.store, IDS["ann"], at(4), make_link=True)["link_token"]
    out = friends.add_by_link(rig.store, IDS["cy"], token, {"command_id": "cmd-00000077"}, at(5))
    assert out["reason"] == "friends_full_them" and len(friends.friend_ids(rig.store, IDS["ann"])) == 200
    assert not [f for f in rig.rows(FRIENDSHIPS) if IDS["cy"] in (f["a_id"], f["b_id"])]


def test_the_200th_friendship_is_given_back_when_two_land_at_once():
    class Late(InMemoryLeagueBackend):
        def insert(self, table, row):
            if table == FRIENDSHIPS and row["b_id"] == max(IDS["ann"], IDS["ben"]) and not getattr(self, "done", False):
                self.done = True  # somebody else's friendship with ann (the 200th) lands first
                other = "usr-late-4f2a9c71"
                super().insert(FRIENDSHIPS, {"a_id": min(IDS["ann"], other), "b_id": max(IDS["ann"], other), "created_at": "x"})
            return super().insert(table, row)

    rig = Rig("ann", "ben", backend=Late())
    for i in range(199):
        other = f"usr-bulk{i:03d}-4f2a9c71"
        rig.backend.tables.setdefault(FRIENDSHIPS, []).append({"id": i - 1000, "a_id": min(IDS["ann"], other), "b_id": max(IDS["ann"], other), "created_at": "x"})
    rig.send("ben", "ann")
    out = friends.accept_request(rig.store, IDS["ann"], {"username": "Nightowl"}, T0)
    assert out["reason"] == "friends_full"
    assert len(friends.friend_ids(rig.store, IDS["ann"])) == 200


def test_requests_off_hides_a_person_from_strangers_but_not_from_friends_or_people_who_asked_first():
    rig = Rig("ann", "ben", "cy")
    rig.send("cy", "ben")  # cy asked ben before ben turned requests off
    rig.befriend("ann", "ben")
    out = friends.set_allow_requests(rig.store, IDS["ben"], False, T0)
    assert out == friends.say(allow_requests=False)
    assert rig.page("ben")["allow_requests"] is False
    assert friends.find(rig.store, IDS["ann"], "Nightowl", T0)["person"]["state"] == "friends"
    assert friends.find(rig.store, IDS["cy"], "Nightowl", T0)["person"]["state"] == "requested"
    rig.add("zed")
    assert friends.send_request(rig.store, "usr-zed-4f2a9c71", {"username": "Nightowl", "command_id": "cmd-00000066"}, T0)["reason"] == "user_not_found"
    assert friends.accept_request(rig.store, IDS["ben"], {"username": "Bisonbeth"}, T0)["ok"]
    with pytest.raises(ValueError):
        friends.set_allow_requests(rig.store, IDS["ben"], "no", T0)
    assert friends.set_allow_requests(rig.store, IDS["ben"], True, T0)["allow_requests"] is True
    assert rig.page("ben")["allow_requests"] is True


# ------------------------------------------------------------------ the personal link


def test_the_link_is_long_random_never_the_account_and_stays_the_same_until_reset():
    rig = Rig("ann", "ben")
    first = rig.page("ann")["link"]
    again = rig.page("ann", at(5))["link"]
    assert first == again and first["path"] == f"/friends/add/{first['token']}"
    assert len(first["token"]) >= 32 and re.fullmatch(r"[A-Za-z0-9_-]+", first["token"]) and IDS["ann"] not in json.dumps(first) and "foxden" not in first["token"].lower()
    assert rig.page("ben")["link"]["token"] != first["token"]
    new = friends.reset_link(rig.store, IDS["ann"], at(9))["link"]
    assert new["token"] != first["token"] and rig.page("ann", at(10))["link"] == new
    assert friends.open_link(rig.store, IDS["ben"], first["token"], T0)["reason"] == "link_not_found"
    assert friends.open_link(rig.store, IDS["ben"], new["token"], T0)["ok"]


def test_opening_a_link_shows_who_it_is_and_changes_nothing_until_the_opener_taps_add():
    rig = Rig("ann", "ben")
    token = rig.page("ann")["link"]["token"]
    seen = friends.open_link(rig.store, IDS["ben"], token, T0)
    assert seen["ok"] and seen["person"] == {"username": "Foxden", "crest_seed": friends.crest_seed("foxden"), "state": "none"}
    assert not rig.rows(FRIENDSHIPS) and not rig.rows(FRIEND_REQUESTS)
    assert friends.open_link(rig.store, IDS["ann"], token, T0)["person"]["state"] == "you"
    added = friends.add_by_link(rig.store, IDS["ben"], token, {"command_id": "cmd-00000041"}, T0)
    assert added["ok"] and added["state"] == "friends" and len(rig.rows(FRIENDSHIPS)) == 1  # at once, no accept step
    assert friends.open_link(rig.store, IDS["ben"], token, at(1))["person"]["state"] == "friends"
    assert friends.add_by_link(rig.store, IDS["ben"], token, {"command_id": "cmd-00000042"}, at(2))["reason"] == "already_friends"
    assert friends.add_by_link(rig.store, IDS["ann"], token, {"command_id": "cmd-00000043"}, at(2))["reason"] == "cannot_add_self"
    with pytest.raises(ValueError):
        friends.add_by_link(rig.store, IDS["ben"], token, {}, T0)


def test_a_link_clears_the_open_requests_between_the_two_people():
    rig = Rig("ann", "ben")
    token = rig.page("ann")["link"]["token"]
    rig.send("ben", "ann")
    assert friends.add_by_link(rig.store, IDS["ben"], token, {"command_id": "cmd-00000051"}, T0)["ok"] and not rig.rows(FRIEND_REQUESTS)


def test_a_link_that_is_reset_blocked_off_or_made_up_is_one_answer():
    rig = Rig("ann", "ben", "cy", "dee")
    token = rig.page("ann")["link"]["token"]
    friends.block(rig.store, IDS["ann"], {"username": "Bisonbeth"}, T0)  # ann blocked cy
    friends.block(rig.store, IDS["dee"], {"username": "Foxden"}, T0)  # dee blocked ann
    gone = [friends.open_link(rig.store, IDS["cy"], token, T0), friends.open_link(rig.store, IDS["dee"], token, T0),
            friends.open_link(rig.store, IDS["ben"], "z" * 32, T0), friends.open_link(rig.store, IDS["ben"], "short", T0)]
    assert all(g == friends.say("link_not_found") for g in gone), gone
    friends.set_allow_requests(rig.store, IDS["ann"], False, T0)
    assert friends.open_link(rig.store, IDS["ben"], token, T0) == friends.say("link_not_found")
    assert friends.add_by_link(rig.store, IDS["ben"], token, {"command_id": "cmd-00000061"}, T0) == friends.say("link_not_found")
    assert not rig.rows(FRIENDSHIPS)


def test_a_link_needs_a_username_and_age_for_the_opener_too():
    rig = Rig("ann")
    rig.add("nou", name=False)
    token = rig.page("ann")["link"]["token"]
    assert friends.open_link(rig.store, "usr-nou-4f2a9c71", token, T0)["reason"] == "needs_username"
    assert friends.add_by_link(rig.store, "usr-nou-4f2a9c71", token, {"command_id": "cmd-00000071"}, T0)["reason"] == "needs_username"


# ------------------------------------------------------------------ blocking


def test_blocking_ends_the_friendship_requests_and_invites_both_ways_without_a_trace():
    rig = Rig("ann", "ben", "cy")
    rig.befriend("ann", "ben")
    rig.send("ben", "cy")
    rig.send("cy", "ben", at(1))  # cy and ben are friends too now
    rig.befriend("cy", "ann")
    lobby = rig.lobby("ann", members=("ben",))
    assert rig.invite("ann", lobby, ["Bisonbeth"])["invited"] == 1
    rig.send("ben", "cy", at(5))
    out = friends.block(rig.store, IDS["ben"], {"username": "Foxden"}, T0)
    assert out == friends.say(blocked=True)
    assert len(rig.rows(CHAT_BLOCKS)) == 1 and rig.rows(CHAT_BLOCKS)[0]["blocker_id"] == IDS["ben"]
    assert friends.friend_ids(rig.store, IDS["ann"]) == [IDS["cy"]] and not [f for f in rig.page("ben")["friends"]["items"] if f["username"] == "Foxden"]
    assert friends.block(rig.store, IDS["cy"], {"username": "Foxden"}, T0)["ok"]
    assert not [f for f in rig.rows(FRIENDSHIPS) if IDS["ann"] in (f["a_id"], f["b_id"])] and not rig.rows(FRIEND_INVITES)
    # nothing is told to the blocked person and they cannot find or ask the blocker
    assert rig.page("ann") == rig.page("ann") and rig.count("ann")["count"] == 0
    assert friends.find(rig.store, IDS["ann"], "Nightowl", T0) == friends.say("user_not_found")
    assert rig.send("ann", "ben", at(9)) == friends.say("user_not_found")
    assert friends.accept_request(rig.store, IDS["ann"], {"username": "Nightowl"}, T0)["reason"] == "request_not_found"


def test_blocking_ends_invites_and_open_requests_in_both_directions():
    rig = Rig("ann", "ben", "cy", "dee")
    rig.befriend("ann", "dee")
    mine, theirs = rig.lobby("ann"), rig.lobby("dee")
    assert rig.invite("ann", mine, ["Otterpop"])["invited"] == 1 and rig.invite("dee", theirs, ["Foxden"])["invited"] == 1
    rig.send("ann", "cy")
    rig.send("ben", "ann")
    friends.block(rig.store, IDS["ann"], {"username": "Bisonbeth"}, T0)
    assert [(r["from_id"], r["to_id"]) for r in rig.rows(FRIEND_REQUESTS)] == [(IDS["ben"], IDS["ann"])]
    friends.block(rig.store, IDS["ben"], {"username": "Foxden"}, T0)
    assert not rig.rows(FRIEND_REQUESTS) and len(rig.rows(FRIEND_INVITES)) == 2
    friends.block(rig.store, IDS["dee"], {"username": "Foxden"}, T0)
    assert not rig.rows(FRIEND_INVITES) and not rig.rows(FRIENDSHIPS)


def test_blocking_a_name_nobody_holds_looks_exactly_like_blocking_a_real_one_and_writes_nothing():
    rig = Rig("ann", "ben")
    real, fake = friends.block(rig.store, IDS["ann"], {"username": "Nightowl"}, T0), friends.block(rig.store, IDS["ann"], {"username": "Nosuchname"}, T0)
    assert real == fake == friends.say(blocked=True) and len(rig.rows(CHAT_BLOCKS)) == 1
    assert friends.block(rig.store, IDS["ann"], {"username": "Foxden"}, T0)["reason"] == "cannot_block_self"
    assert friends.block(rig.store, IDS["ann"], {"username": "Nightowl"}, T0)["ok"] and len(rig.rows(CHAT_BLOCKS)) == 1  # twice is one


def test_a_block_made_in_chat_ends_the_friendship_too(monkeypatch):
    monkeypatch.setenv(chat.ENV_FLAG, "1")
    rig = Rig("ann", "ben")
    rig.befriend("ann", "ben")
    league = "11111111-2222-4333-8444-555555555555"
    rig.backend.insert("sim_leagues", {"id": league, "name": "Chat League", "variant": "private", "ranked": False, "status": "playing", "host_user_id": IDS["ann"],
                                       "created_at": "2027-02-01T00:00:00Z"})
    for i, key in enumerate(("ann", "ben")):
        rig.backend.insert(MEMBERS, {"league_id": league, "user_id": IDS[key], "tid": str(i + 1), "team_name": f"{key} FC", "status": "active",
                                     "joined_at": f"2027-02-01T00:00:0{i}Z", "name_review": "none"})
    assert chat.accept_terms(rig.store, IDS["ann"], {"version": chat.TERMS_VERSION, "birth_month": 1, "birth_year": 1990}, T0)["ok"]
    assert chat.accept_terms(rig.store, IDS["ben"], {"version": chat.TERMS_VERSION, "birth_month": 1, "birth_year": 1990}, T0)["ok"]
    sent = chat.send(rig.store, league, IDS["ben"], {"text": "good luck", "command_id": "cmd-chat0001"}, T0)
    assert sent["ok"], sent
    mid = rig.backend.tables["sim_chat_messages"][0]["id"]
    assert chat.block(rig.store, league, IDS["ann"], mid, T0)["ok"]
    assert not rig.rows(FRIENDSHIPS)


def test_the_block_table_is_the_one_chat_uses():
    rig = Rig("ann", "ben")
    friends.block(rig.store, IDS["ann"], {"username": "Nightowl"}, T0)
    assert set(rig.backend.tables) & {"sim_friend_blocks", "sim_blocks"} == set() and len(rig.rows(CHAT_BLOCKS)) == 1
    assert friends.blocked_with(rig.store, IDS["ben"]) == {IDS["ann"]} and friends.blocked_with(rig.store, IDS["ann"]) == {IDS["ben"]}


# ------------------------------------------------------------------ league invites


def test_a_member_invites_several_friends_and_gets_one_answer_per_friend():
    rig = Rig("ann", "ben", "cy", "dee", "eli")
    for other in ("ben", "cy", "dee"):
        rig.befriend("ann", other)
    lobby = rig.lobby("ann", members=("dee",))
    out = rig.invite("ann", lobby, ["Nightowl", "bisonbeth", "Otterpop", "Copperkid", "Nobodyhere", "NIGHTOWL"])
    assert out["ok"] and out["lobby"] == {"name": "Thursday Lights", "code": lobby["code"], "seats_total": 8, "seats_filled": 2, "seats_open": 6}
    assert out["results"] == [{"username": "Nightowl", "result": "invited"}, {"username": "Bisonbeth", "result": "invited"},
                              {"username": "Otterpop", "result": "already_in"}, {"username": "Copperkid", "result": "not_allowed"},
                              {"username": "Nobodyhere", "result": "not_allowed"}]
    assert out["invited"] == 2
    again = rig.invite("ann", lobby, ["Nightowl"])
    assert again["results"] == [{"username": "Nightowl", "result": "already_invited"}]
    rig.befriend("ann", "eli")
    assert rig.invite("ann", lobby, ["copperkid"])["results"][0]["result"] == "invited"
    assert {r["result"] for r in out["results"]} <= set(invites.RESULTS)


def test_an_invite_command_repeated_answers_as_the_first_time_and_makes_one_row():
    rig = Rig("ann", "ben")
    rig.befriend("ann", "ben")
    lobby = rig.lobby("ann")
    first = rig.invite("ann", lobby, ["Nightowl"], "cmd-inv00001")
    second = rig.invite("ann", lobby, ["Nightowl"], "cmd-inv00001")
    assert first["results"] == second["results"] == [{"username": "Nightowl", "result": "invited"}] and len(rig.rows(FRIEND_INVITES)) == 1
    with pytest.raises(ValueError):
        invites.invite(rig.store, rig.lobbies, IDS["ann"], {"code": lobby["code"], "usernames": ["Nightowl"]}, T0)
    for bad in ([], "Nightowl", ["a"] * 21, [1]):
        with pytest.raises(ValueError):
            invites.invite(rig.store, rig.lobbies, IDS["ann"], {"code": lobby["code"], "usernames": bad, "command_id": "cmd-inv00002"}, T0)


def test_only_friends_can_be_invited_and_only_by_a_member():
    rig = Rig("ann", "ben", "cy")
    rig.befriend("ann", "ben")
    lobby = rig.lobby("ann")
    assert rig.invite("ann", lobby, ["Bisonbeth"])["results"] == [{"username": "Bisonbeth", "result": "not_allowed"}]
    assert rig.invite("cy", lobby, ["Foxden"])["reason"] == "lobby_not_found"  # a stranger gets the answer a lobby that does not exist gets
    assert rig.invite("ann", {"code": "ZZZZZZ"}, ["Nightowl"])["reason"] == "lobby_not_found"
    rig.befriend("ann", "cy")
    rig.lobbies.add_member(lobby["id"], IDS["ben"], "Ben FC")
    assert rig.invite("ben", lobby, ["Bisonbeth"])["results"] == [{"username": "Bisonbeth", "result": "not_allowed"}]  # cy is ann's friend, not ben's
    rig.add("zed")
    rig.befriend("ben", "zed")
    assert rig.invite("ben", lobby, ["Zed_x"])["invited"] == 1  # a member who is not the host may invite


def test_a_full_league_answers_league_full_for_every_friend():
    rig = Rig("ann", "ben", "cy", "dee", "eli")
    for other in ("ben", "cy"):
        rig.befriend("ann", other)
    lobby = rig.lobby("ann", teams=8)
    for i in range(7):
        rig.lobbies.add_member(lobby["id"], f"usr-fill{i}-4f2a9c71", f"Fill {i}")
    out = rig.invite("ann", lobby, ["Nightowl", "Bisonbeth"])
    assert [r["result"] for r in out["results"]] == ["league_full", "league_full"] and not rig.rows(FRIEND_INVITES)


def test_a_league_that_started_cannot_be_invited_to():
    rig = Rig("ann", "ben")
    rig.befriend("ann", "ben")
    lobby = rig.lobby("ann")
    rig.lobby_backend.update("sim_lobbies", filters={"id": lobby["id"]}, values={"started_at": "2027-03-01T12:00:00Z"})
    out = invites.invite(rig.store, rig.lobbies, IDS["ann"], {"code": lobby["code"], "usernames": ["Nightowl"], "command_id": "cmd-inv00003"}, T0)
    assert out["reason"] == "league_started" and not rig.rows(FRIEND_INVITES)


def test_invites_end_when_the_league_starts_fills_closes_the_inviter_leaves_or_the_friend_joins():
    rig = Rig("ann", "ben", "cy", "dee", "eli", "fay")
    for other in ("ben", "cy", "dee", "eli", "fay"):
        rig.befriend("ann", other)
    lobby = rig.lobby("ann", teams=8, members=("fay",))
    assert rig.invite("ann", lobby, ["Nightowl", "Bisonbeth", "Otterpop", "Copperkid"])["invited"] == 4
    assert rig.count("ben")["league_invites"] == 1 and rig.page("ben")["league_invites"][0]["league"]["code"] == lobby["code"]
    rig.lobbies.add_member(lobby["id"], IDS["ben"], "Ben FC")  # the friend joins through the lobby: the invite is over for them
    assert rig.count("ben") == friends.say(count=0, requests=0, league_invites=0, chat_unread=0, total=0) and not [r for r in rig.rows(FRIEND_INVITES) if r["invitee_id"] == IDS["ben"]]
    rig.lobbies.remove_member(lobby["id"], IDS["fay"])  # somebody who is not the inviter leaving changes nothing
    assert rig.count("cy")["league_invites"] == 1
    rig.lobby_backend.update("sim_lobbies", filters={"id": lobby["id"]}, values={"started_at": "2027-03-01T12:00:00Z"})  # starts
    assert rig.count("cy")["count"] == 0 and rig.page("dee")["league_invites"] == []
    assert not [r for r in rig.rows(FRIEND_INVITES) if r["invitee_id"] in (IDS["cy"], IDS["dee"])]

    other = rig.lobby("eli", teams=8)
    rig.befriend("eli", "ben")
    assert rig.invite("eli", other, ["Nightowl"])["invited"] == 1
    for i in range(6):
        rig.lobbies.add_member(other["id"], f"usr-fill{i}-4f2a9c71", f"Fill {i}")  # one seat left (eli, ben not in yet): 7 of 8
    assert rig.count("ben")["league_invites"] == 1
    rig.lobbies.add_member(other["id"], "usr-fill7-4f2a9c71", "Fill 7")  # fills
    assert rig.count("ben")["league_invites"] == 0 and not [r for r in rig.rows(FRIEND_INVITES) if r["lobby_id"] == other["id"]]

    closed = rig.lobby("cy", teams=8)
    rig.befriend("cy", "dee")
    rig.invite("cy", closed, ["Otterpop"])
    rig.lobbies.delete_lobby(closed["id"])  # closed by the host
    assert rig.count("dee")["league_invites"] == 0

    leaving = rig.lobby("dee", teams=8, members=("fay",))
    rig.befriend("fay", "dee")
    rig.befriend("dee", "ben")
    rig.befriend("fay", "ben")
    rig.lobbies.add_member(leaving["id"], IDS["cy"], "Cy FC")
    rig.befriend("cy", "ben")
    assert rig.invite("cy", leaving, ["Nightowl"])["invited"] == 1 and rig.count("ben")["league_invites"] == 1
    rig.lobbies.remove_member(leaving["id"], IDS["cy"])  # the inviter leaves
    assert rig.count("ben")["league_invites"] == 0


def test_an_invited_person_can_turn_an_invite_down_and_the_inviter_is_not_told():
    rig = Rig("ann", "ben")
    rig.befriend("ann", "ben")
    lobby = rig.lobby("ann")
    rig.invite("ann", lobby, ["Nightowl"])
    assert rig.count("ben")["league_invites"] == 1
    assert invites.decline(rig.store, IDS["ben"], rig.lobbies, {"code": lobby["code"]}) == friends.say()
    assert rig.count("ben")["count"] == 0 and invites.decline(rig.store, IDS["ben"], rig.lobbies, {"code": "nope"}) == friends.say()
    assert rig.invite("ann", lobby, ["Nightowl"])["results"] == [{"username": "Nightowl", "result": "invited"}]  # a friend can be asked again


def test_an_invite_is_never_a_way_around_a_rule_of_the_normal_join_route():
    env = route_world("ann", "ben", "cy")
    env.rig.befriend("ann", "ben")
    created = env.client.post("/v1/sim/lobbies", json={"name": "Thursday Lights", "visibility": "invite", "week_hours": 48, "teams": 8, "team_name": "Ann FC"},
                              headers=hdr("ann")).json()
    code = created["lobby"]["code"]
    sent = env.client.post("/v1/sim/friends/invites", json={"code": code, "usernames": ["Nightowl"], "command_id": "cmd-inv10001"}, headers=hdr("ann")).json()
    assert sent["results"] == [{"username": "Nightowl", "result": "invited"}]
    seen = env.client.get("/v1/sim/friends", headers=hdr("ben")).json()
    assert seen["league_invites"][0]["league"]["code"] == code and seen["badge"] == 1
    lid = env.rig.lobby_backend.tables["sim_lobbies"][0]["id"]
    for i in range(6):  # six fill it behind ann: one seat is left for ben, then ben's own join is a normal join
        env.rig.lobbies.add_member(lid, f"usr-fill{i}-4f2a9c71", f"Fill {i}")
    joined = env.client.post(f"/v1/sim/lobbies/{code}/join", json={"team_name": "Ben FC"}, headers=hdr("ben")).json()
    assert joined["ok"] and joined["lobby"]["is_member"]
    assert env.client.get("/v1/sim/friends/count", headers=hdr("ben")).json()["count"] == 0
    # another friend with an invite that stands only on paper: the lobby is full, the normal route still says so
    env.rig.befriend("ann", "cy")
    stand = {"lobby_id": lid, "inviter_id": IDS["ann"], "invitee_id": IDS["cy"], "command_id": "cmd-inv10002", "created_at": "x"}
    env.rig.backend.insert(FRIEND_INVITES, stand)
    env.rig.lobbies.add_member(lid, "usr-fill9-4f2a9c71", "Fill 9")
    refused = env.client.post(f"/v1/sim/lobbies/{code}/join", json={"team_name": "Cy FC"}, headers=hdr("cy")).json()
    assert refused["reason"] == "lobby_full" and not refused["lobby"]["is_member"]


# ------------------------------------------------------------------ the Friends page and the icon count


def test_the_page_holds_everything_the_drawing_shows_in_one_answer():
    rig = Rig("ann", "ben", "cy", "dee", "eli", "fay", "gus")
    for other in ("ben", "cy", "dee"):
        rig.befriend("ann", other)
    rig.befriend("fay", "ann")
    lobby = rig.lobby("fay")
    assert rig.invite("fay", lobby, ["Foxden"])["invited"] == 1
    rig.send("eli", "ann", at(7))
    page = rig.page("ann", at(9))
    assert set(page) == {"ok", "reason", "requests_in", "league_invites", "friends", "requests_out", "link", "allow_requests", "badge", "limits"}
    assert page["requests_in"] == [{"username": "Copperkid", "crest_seed": friends.crest_seed("copperkid"), "sub": ""}]
    assert page["league_invites"] == [{"username": "Mooseline", "crest_seed": friends.crest_seed("mooseline"),
                                       "league": {"name": "Thursday Lights", "code": lobby["code"], "seats_total": 8, "seats_filled": 1, "seats_open": 7},
                                       "sub": "Thursday Lights, 1 of 8 seats"}]
    assert page["badge"] == 2 and page["requests_out"] == [] and page["allow_requests"] is True and page["limits"] == {"max_friends": 200, "max_requests": 20}
    assert {f["username"] for f in page["friends"]["items"]} == {"Nightowl", "Bisonbeth", "Otterpop", "Mooseline"}
    assert page["friends"]["total"] == 4 and page["friends"]["page"] == 1 and page["friends"]["has_more"] is False and page["friends"]["max"] == 200
    assert all(set(f) >= {"username", "crest_seed", "sub", "leagues_together", "rank"} for f in page["friends"]["items"])
    assert rig.count("ann") == friends.say(count=2, requests=1, league_invites=1, chat_unread=0, total=2)  # the icon and the page always agree
    rig.send("ann", "gus", at(10))
    assert [r["username"] for r in rig.page("ann", at(11))["requests_out"]] == ["Gusto_Tem"]


def test_sub_lines_come_from_shared_leagues_and_the_public_rank_only():
    rig = Rig("ann", "ben", "cy", "dee", "eli")
    for other in ("ben", "cy", "dee"):
        rig.befriend("ann", other)
    league_a, league_b = "aaaaaaaa-1111-4222-8333-444444444444", "bbbbbbbb-1111-4222-8333-444444444444"
    for lid, name, members in ((league_a, "Sunday Crew", ("ann", "ben", "cy")), (league_b, "Gold Room", ("ann", "ben", "eli"))):
        rig.backend.insert("sim_leagues", {"id": lid, "name": name, "variant": "private", "ranked": False, "status": "playing", "host_user_id": IDS["ann"],
                                           "created_at": "2027-02-01T00:00:00Z"})
        for i, key in enumerate(members):
            rig.backend.insert(MEMBERS, {"league_id": lid, "user_id": IDS[key], "tid": str(i + 1), "team_name": f"{key} FC", "status": "active",
                                         "joined_at": "2027-02-01T00:00:0%dZ" % (1 if lid == league_a else 2), "name_review": "none"})
    put_result(rig.store, IDS["dee"], points=660, season=2)
    put_result(rig.store, IDS["cy"], points=310, season=2, source="L2")
    page = rig.page("ann", T0)
    subs = {f["username"]: (f["sub"], f["leagues_together"], f["rank"]) for f in page["friends"]["items"]}
    assert subs == {"Nightowl": ("In 2 leagues with you", 2, None), "Bisonbeth": ("In 1 league with you", 1, "Silver III"), "Otterpop": ("Gold III", 0, "Gold III")}
    assert [f["username"] for f in page["friends"]["items"]] == ["Nightowl", "Bisonbeth", "Otterpop"]  # most leagues together first
    rig.send("eli", "ann", at(3))
    assert rig.page("ann", at(4))["requests_in"][0]["sub"] == "In Gold Room"
    text = users_in(page)
    assert "usr-" not in text and "@" not in text and "FC" not in text  # no ids, emails or team names


def test_friends_are_paged_and_the_page_read_costs_the_same_for_three_friends_and_for_fifty():
    small, big = Rig("ann", "ben", "cy", "dee"), Rig("ann")
    for other in ("ben", "cy", "dee"):
        small.befriend("ann", other)
    for i in range(50):
        big.add(f"f{i:02d}")
    for i in range(50):
        key = f"f{i:02d}"
        uid = IDS.get(key, f"usr-{key}-4f2a9c71")
        lo, hi = sorted((IDS["ann"], uid))
        big.backend.tables.setdefault(FRIENDSHIPS, []).append({"id": i + 1, "a_id": lo, "b_id": hi, "created_at": "x"})
    first = big.page("ann", T0, number=1, size=20)
    third = big.page("ann", T0, number=3, size=20)
    assert [first["friends"][k] for k in ("total", "page", "page_size", "has_more")] == [50, 1, 20, True]
    assert len(first["friends"]["items"]) == 20 and len(third["friends"]["items"]) == 10 and third["friends"]["has_more"] is False
    assert {f["username"] for f in first["friends"]["items"]}.isdisjoint({f["username"] for f in third["friends"]["items"]})
    assert big.page("ann", T0, number=999)["friends"]["items"] == [] and big.page("ann", T0, size=9999)["friends"]["page_size"] == 50
    small.page("ann")
    big.page("ann")
    a, b = reads(small.backend), reads(big.backend)
    small.page("ann")
    big.page("ann")
    assert len(a) == len(b) and len(a) <= 25, (len(a), len(b))


def test_the_count_read_is_light_and_does_not_grow_with_the_number_of_friends():
    rig = Rig("ann", "ben")
    log = reads(rig.backend)
    assert rig.count("ann") == friends.say(count=0, requests=0, league_invites=0, chat_unread=0, total=0)
    assert len(log) <= 4 and not [t for t in log if t in ("sim_leagues", "sim_league_members", "sim_usernames")]
    for i in range(30):
        rig.backend.tables.setdefault(FRIENDSHIPS, []).append({"id": i + 1, "a_id": f"a{i:03d}", "b_id": f"b{i:03d}", "created_at": "x"})
    log.clear()
    rig.count("ann")
    assert len(log) <= 4
    rig.send("ben", "ann")
    log.clear()
    assert rig.count("ann")["count"] == 1 and len(log) <= 8


def test_nothing_private_is_in_any_answer_and_blocked_people_are_not_told_apart_from_missing_ones():
    rig = Rig("ann", "ben", "cy", "dee")
    rig.befriend("ann", "ben")
    rig.send("cy", "ann")
    friends.set_allow_requests(rig.store, IDS["dee"], False, T0)
    lobby = rig.lobby("ann")
    answers = [rig.page("ann"), rig.page("ben"), views.suggestions(rig.store, IDS["ann"], T0), views.invite_sheet(rig.store, rig.lobbies, IDS["ann"], lobby["code"], T0),
               rig.invite("ann", lobby, ["Nightowl", "Otterpop", "Nobody"]), rig.send("ann", "dee"), friends.find(rig.store, IDS["ann"], "Otterpop", T0),
               friends.open_link(rig.store, IDS["ben"], rig.page("ann")["link"]["token"], T0), rig.count("ann")]
    text = users_in(answers)
    for secret in [*IDS.values(), "email", "user_id", "blocker", "password", "host_user_id"]:
        assert secret not in text, secret
    assert "allow_requests" in users_in(rig.page("ann")) and "allow_requests" not in users_in(rig.page("ben")["requests_in"])
    assert friends.find(rig.store, IDS["ann"], "Otterpop", T0) == friends.find(rig.store, IDS["ann"], "Nobody", T0)


def test_a_hidden_username_stays_hidden_everywhere_in_friends():
    rig = Rig("ann", "ben", "cy", "dee")
    for other in ("ben", "cy"):
        rig.befriend("ann", other)
    rig.send("dee", "ann")
    lobby = rig.lobby("ann")
    un.decide(rig.store, "Nightowl", "hide", T0)  # a friend
    un.decide(rig.store, "Otterpop", "hide", T0)  # the sender of a request
    page = rig.page("ann")
    assert [f["username"] for f in page["friends"]["items"]] == ["Bisonbeth"] and page["requests_in"] == [] and page["badge"] == 0
    assert "Player" not in users_in(page) and "nightowl" not in users_in(page).lower() and "otterpop" not in users_in(page).lower()
    sheet = views.invite_sheet(rig.store, rig.lobbies, IDS["ann"], lobby["code"], T0)
    assert [f["username"] for f in sheet["friends"]] == ["Bisonbeth"]
    assert rig.invite("ann", lobby, ["Nightowl"])["results"] == [{"username": "Nightowl", "result": "not_allowed"}]
    assert rig.count("ann")["count"] == 0
    un.decide(rig.store, "Nightowl", "keep", at(5))  # a founder kept it: it is back
    assert {f["username"] for f in rig.page("ann", at(6))["friends"]["items"]} == {"Bisonbeth", "Nightowl"}


# ------------------------------------------------------------------ suggestions


def seed_leagues(rig, *leagues):
    for n, (lid, members) in enumerate(leagues):
        rig.backend.insert("sim_leagues", {"id": lid, "name": f"League {n}", "variant": "private", "ranked": False, "status": "complete", "host_user_id": IDS["ann"],
                                           "created_at": "2027-02-01T00:00:00Z"})
        for i, key in enumerate(members):
            uid = IDS.get(key, f"usr-{key}-4f2a9c71")
            rig.backend.insert(MEMBERS, {"league_id": lid, "user_id": uid, "tid": str(i + 1), "team_name": f"{key} FC", "status": "active",
                                         "joined_at": f"2027-02-0{n + 1}T00:00:0{i % 10}Z", "name_review": "none"})


L1, L2, L3 = (f"{c * 8}-1111-4222-8333-444444444444" for c in "123")


def test_suggestions_are_people_you_shared_a_league_with_who_allow_requests_and_are_not_otherwise_connected():
    rig = Rig("ann", "ben", "cy", "dee", "eli", "fay", "gus", "hal", "ivy")
    seed_leagues(rig, (L1, ("ann", "ben", "cy", "dee", "eli", "fay", "gus", "hal")), (L2, ("ann", "ben", "cy", "ivy")))
    rig.befriend("ann", "ben")  # already friends
    rig.send("ann", "cy")  # asked
    rig.send("dee", "ann")  # asked you
    friends.set_allow_requests(rig.store, IDS["eli"], False, T0)  # requests off
    friends.block(rig.store, IDS["ann"], {"username": "Mooseline"}, T0)  # blocked
    out = views.suggestions(rig.store, IDS["ann"], T0)
    assert out["ok"] and [s["username"] for s in out["suggestions"]] == ["Gusto_Tem", "Halcyon", "Ivywood"]
    assert out["suggestions"][0]["sub"] == "Played 1 league with you" and out["suggestions"][0]["leagues_together"] == 1
    assert all(set(s) >= {"username", "crest_seed", "sub"} for s in out["suggestions"])
    assert views.hide_suggestion(rig.store, IDS["ann"], {"username": "Gusto_Tem"}, T0) == friends.say()
    assert [s["username"] for s in views.suggestions(rig.store, IDS["ann"], T0)["suggestions"]] == ["Halcyon", "Ivywood"]
    assert views.hide_suggestion(rig.store, IDS["ann"], {"username": "Nobody"}, T0) == friends.say()
    assert len(rig.rows(FRIEND_HIDES)) == 1
    rig.add("kit", age=False)
    assert views.suggestions(rig.store, IDS["kit"], T0)["reason"] == "age_needed"


def test_at_most_ten_suggestions_most_leagues_together_first():
    rig = Rig("ann")
    people = [f"s{i:02d}" for i in range(14)]
    for p in people:
        rig.add(p)
    seed_leagues(rig, (L1, ("ann", *people)), (L2, ("ann", *people[:3])), (L3, ("ann", people[0])))
    out = views.suggestions(rig.store, IDS["ann"], T0)["suggestions"]
    assert len(out) == 10 and [s["username"] for s in out[:3]] == ["S00_x", "S01_x", "S02_x"] and out[0]["leagues_together"] == 3
    assert views.suggestions(rig.store, IDS["ann"], T0)["ok"]
    nobody = Rig("ann")
    assert views.suggestions(nobody.store, IDS["ann"], T0)["suggestions"] == []


def test_the_invite_sheet_lists_every_friend_with_a_state_and_the_suggestions():
    rig = Rig("ann", "ben", "cy", "dee", "eli", "fay")
    for other in ("ben", "cy", "dee"):
        rig.befriend("ann", other)
    lobby = rig.lobby("ann", teams=10, members=("dee",))
    seed_leagues(rig, (L1, ("ann", "ben", "cy", "eli", "fay")))
    rig.invite("ann", lobby, ["Bisonbeth"])
    sheet = views.invite_sheet(rig.store, rig.lobbies, IDS["ann"], lobby["code"], T0)
    assert sheet["ok"] and sheet["lobby"]["seats_open"] == 8
    states = {f["username"]: (f["state"], f["sub"]) for f in sheet["friends"]}
    assert states == {"Nightowl": ("can_invite", "In 1 league with you"), "Bisonbeth": ("invited", "In 1 league with you"), "Otterpop": ("in", "Already in this league")}
    assert [f["username"] for f in sheet["friends"]][-1] == "Otterpop"  # people already in go last
    assert [s["username"] for s in sheet["suggestions"]] == ["Copperkid", "Mooseline"]
    assert views.invite_sheet(rig.store, rig.lobbies, IDS["eli"], lobby["code"], T0)["reason"] == "lobby_not_found"
    assert views.invite_sheet(rig.store, rig.lobbies, IDS["ann"], "nope", T0)["reason"] == "lobby_not_found"
    rig.lobby_backend.update("sim_lobbies", filters={"id": lobby["id"]}, values={"started_at": "x"})
    assert views.invite_sheet(rig.store, rig.lobbies, IDS["ann"], lobby["code"], T0)["reason"] == "league_started"


def test_suggestion_and_sheet_reads_do_not_grow_with_the_number_of_people():
    def build(n):
        rig = Rig("ann")
        names = [f"w{i:02d}" for i in range(n)]
        for p in names:
            rig.add(p)
        seed_leagues(rig, (L1, ("ann", *names)))
        return rig

    counts = []
    for n in (4, 40):
        rig = build(n)
        log = reads(rig.backend)
        views.suggestions(rig.store, IDS["ann"], T0)
        counts.append(len(log))
    assert counts[0] == counts[1] and counts[0] <= 16


# ------------------------------------------------------------------ account deletion


def test_deleting_an_account_removes_every_row_that_names_the_person_and_only_theirs():
    rig = Rig("ann", "ben", "cy")
    rig.befriend("ann", "ben")
    rig.befriend("cy", "ben")
    rig.send("ann", "cy")
    rig.send("cy", "ann", at(1))
    rig.send("ben", "cy", at(2))
    lobby = rig.lobby("ann", members=("ben",))
    rig.invite("ann", lobby, ["Nightowl"])
    views.hide_suggestion(rig.store, IDS["ann"], {"username": "Bisonbeth"}, T0)
    views.hide_suggestion(rig.store, IDS["cy"], {"username": "Foxden"}, T0)
    rig.page("ann")
    friends.on_account_deleted(rig.store, IDS["ann"], at(10))
    for table in FRIEND_TABLES:
        for row in rig.rows(table):
            assert IDS["ann"] not in json.dumps(row), (table, row)
    assert [f["username"] for f in rig.page("ben", at(11))["friends"]["items"]] == ["Bisonbeth"]  # other people's rows stay
    assert rig.count("ben")["league_invites"] == 0 and rig.rows(FRIEND_PREFS) and not rig.rows(FRIEND_HIDES)
    friends.on_account_deleted(rig.store, IDS["ann"], at(12))  # twice is nothing


def test_the_deleted_persons_name_is_reserved_and_finds_nobody():
    rig = Rig("ann", "ben")
    rig.befriend("ann", "ben")
    un.on_account_deleted(rig.store, IDS["ann"], at(5))
    friends.on_account_deleted(rig.store, IDS["ann"], at(5))
    assert friends.find(rig.store, IDS["ben"], "Foxden", at(6)) == friends.say("user_not_found")
    assert rig.page("ben", at(6))["friends"]["items"] == []


# ------------------------------------------------------------------ the routes


def hdr(user):
    return {"Authorization": IDS.get(user, user)}


def route_world(*people, lobby_backend=None, backend=None):
    rig = Rig(*people, backend=backend)
    if lobby_backend is not None:
        rig.lobby_backend = lobby_backend
        rig.lobbies = LobbyStore(lobby_backend)

    def require_user(authorization: str | None = Header(default=None)):
        if not authorization:
            raise HTTPException(status_code=401, detail="no")
        return {"id": authorization, "_access_token": "tok"}

    app = FastAPI()
    sim_api.mount(app, sim_api.SimApiDeps(
        require_user=require_user, is_pro=lambda u: True, sleeper_username=lambda u: "", backend_for=lambda u: InMemoryBackend(),
        league_backend=lambda: rig.backend, lobby_backend=lambda: rig.lobby_backend, leagues_enabled=lambda: True, league_now=lambda: T0,
    ), environ={"SIM_ENABLED": "1"})
    rig.client = TestClient(app)
    return rig


ROUTES = (
    ("get", "/friends"), ("get", "/friends/count"), ("get", "/friends/find?username=Nightowl"), ("get", "/friends/suggestions"),
    ("post", "/friends/suggestions/hide"), ("post", "/friends/age"), ("post", "/friends/requests"), ("post", "/friends/requests/accept"),
    ("post", "/friends/requests/decline"), ("post", "/friends/requests/cancel"), ("post", "/friends/remove"), ("post", "/friends/block"),
    ("post", "/friends/settings"), ("post", "/friends/link/reset"), ("get", "/friends/link/" + "a" * 32), ("post", "/friends/link/" + "a" * 32 + "/add"),
    ("get", "/friends/invite-sheet/ABCDEF"),
    ("get", "/friends/person?username=Nightowl"), ("get", "/friends/blocks"), ("post", "/friends/report"), ("post", "/friends/blocks/remove"), ("get", "/social/chats"), ("post", "/friends/invites"), ("post", "/friends/invites/decline"),
)


def call(env, method, path, user="ann", **kw):
    return getattr(env.client, method)(f"/v1/sim{path}", headers=hdr(user), **({"json": kw["json"]} if "json" in kw else ({"json": {}} if method == "post" else {})))


def test_every_route_is_a_404_with_the_flag_off_and_with_usernames_off_and_nothing_is_written(monkeypatch):
    env = route_world("ann", "ben")
    monkeypatch.delenv(friends.ENV_FLAG)
    for method, path in ROUTES:
        assert call(env, method, path).status_code == 404, path
    monkeypatch.setenv(friends.ENV_FLAG, "1")
    monkeypatch.delenv(un.ENV_FLAG)
    for method, path in ROUTES:
        assert call(env, method, path).status_code == 404, path
    assert not any(env.rows(t) for t in FRIEND_TABLES) and not env.rows(CHAT_BLOCKS)


def test_every_route_needs_a_signed_in_person():
    env = route_world("ann")
    for method, path in ROUTES:
        assert getattr(env.client, method)(f"/v1/sim{path}").status_code in (401, 422), path
        assert getattr(env.client, method)(f"/v1/sim{path}").status_code != 200


def test_the_flag_is_per_request_so_a_server_started_with_it_off_still_obeys_it(monkeypatch):
    env = route_world("ann")
    assert call(env, "get", "/friends").status_code == 200
    monkeypatch.delenv(friends.ENV_FLAG)
    assert call(env, "get", "/friends").status_code == 404


def test_the_routes_do_the_whole_journey_with_the_documented_shapes():
    env = route_world("ann", "ben")
    found = call(env, "get", "/friends/find?username=nightowl").json()
    assert found == {"ok": True, "reason": "", "person": {"username": "Nightowl", "crest_seed": friends.crest_seed("nightowl"), "state": "none"}}
    sent = call(env, "post", "/friends/requests", json={"username": "Nightowl", "command_id": "cmd-route001"}).json()
    assert sent["ok"] and sent["state"] == "requested"
    assert call(env, "get", "/friends/count", "ben").json() == {"ok": True, "reason": "", "count": 1, "requests": 1, "league_invites": 0, "chat_unread": 0, "total": 1}
    page = call(env, "get", "/friends?page=1&page_size=10", "ben").json()
    assert page["requests_in"][0]["username"] == "Foxden" and page["badge"] == 1 and page["link"]["path"].startswith("/friends/add/")
    assert call(env, "post", "/friends/requests/accept", "ben", json={"username": "Foxden"}).json()["state"] == "friends"
    assert call(env, "post", "/friends/settings", "ben", json={"allow_requests": False}).json() == {"ok": True, "reason": "", "allow_requests": False}
    assert call(env, "post", "/friends/settings", "ben", json={"allow_requests": "no"}).status_code == 422
    assert call(env, "post", "/friends/requests", json={"username": "Nightowl"}).status_code == 422
    token = call(env, "get", "/friends", "ann").json()["link"]["token"]
    assert call(env, "get", f"/friends/link/{token}", "ben").json()["person"]["username"] == "Foxden"
    new = call(env, "post", "/friends/link/reset", "ann").json()
    assert new["ok"] and new["link"]["token"] != token and call(env, "get", f"/friends/link/{token}", "ben").json()["reason"] == "link_not_found"
    assert call(env, "post", "/friends/remove", "ann", json={"username": "Nightowl"}).json()["ok"]
    assert call(env, "post", "/friends/block", "ann", json={"username": "Nightowl"}).json() == {"ok": True, "reason": "", "blocked": True}
    assert call(env, "post", "/friends/age", "ann", json={"birth_month": 5, "birth_year": 1980}).json()["ok"]
    env.add("noage", age=False)
    assert call(env, "post", "/friends/age", "noage", json={"birth_month": 13, "birth_year": 1980}).status_code == 422
    assert call(env, "post", "/friends/age", "noage", json={}).json()["reason"] == "age_needed"
    assert call(env, "get", "/friends/suggestions", "ann").json() == {"ok": True, "reason": "", "suggestions": []}
    assert call(env, "post", "/friends/suggestions/hide", "ann", json={"username": "Nobody"}).json()["ok"]


def test_a_missing_table_hides_the_feature_with_a_plain_answer_for_every_table_of_the_feature():
    reads_it = {FRIEND_PREFS: ("get", "/friends", None), FRIENDSHIPS: ("get", "/friends", None), FRIEND_REQUESTS: ("get", "/friends", None),
                FRIEND_INVITES: ("get", "/friends/count", None), FRIEND_HIDES: ("post", "/friends/suggestions/hide", {"username": "Nightowl"}),
                CHAT_BLOCKS: ("get", "/friends/find?username=Nightowl", None), USERNAMES: ("get", "/friends/find?username=Nightowl", None)}
    for table, (method, path, body) in reads_it.items():
        env = route_world("ann", "ben")
        env.backend.missing.add(table)
        res = call(env, method, path, json=body) if body else call(env, method, path)
        assert res.status_code == 200, (table, path, res.status_code)
        assert res.json() == friends.say("friends_unavailable"), (table, res.json())
    assert friends.say("friends_unavailable")["message"] == "Friends are not available yet."


def test_storage_that_is_busy_for_a_moment_is_a_503_retry_and_not_a_hidden_feature():
    class Busy(InMemoryLeagueBackend):
        def select(self, table, **kw):
            if table == FRIEND_REQUESTS:
                return [], "Could not reach Supabase table storage. (504)"
            return super().select(table, **kw)

    env = route_world("ann", "ben", backend=Busy())
    for path in ("/friends", "/friends/count"):
        res = call(env, "get", path)
        assert res.status_code == 503 and res.headers["Retry-After"] == "5", path
    res = call(env, "post", "/friends/requests", json={"username": "Nightowl", "command_id": "cmd-busy0001"})
    assert res.status_code == 503


def test_failing_storage_without_a_busy_code_answers_unavailable():
    env = route_world("ann")
    env.backend.fail = True
    out = call(env, "get", "/friends").json()
    assert out["reason"] == "friends_unavailable" and out["ok"] is False


def test_the_lobby_storage_failing_never_breaks_the_page_read_for_people_with_nothing_waiting():
    env = route_world("ann", "ben", lobby_backend=InMemoryLobbyBackend(fail=True))
    out = call(env, "get", "/friends/count").json()
    assert out["ok"] and out["count"] == 0
    assert call(env, "get", "/friends").json()["ok"]


# ------------------------------------------------------------------ the storage file


SQL = Path(__file__).resolve().parents[1].joinpath("docs/supabase_friends.sql").read_text()


def test_the_sql_is_idempotent_locked_down_and_cascades_every_account_column():
    tables = re.findall(r"create table if not exists public\.(\w+)", SQL)
    assert sorted(tables) == sorted(FRIEND_TABLES)
    assert not re.findall(r"create table (?!if not exists)", SQL) and not re.findall(r"create index (?!if not exists)", SQL)
    for table in tables:
        assert f"alter table public.{table} enable row level security" in SQL and f"revoke all on public.{table} from anon, authenticated" in SQL
    for column in re.findall(r"(\w+) uuid (?:not null )?references auth\.users\(id\)([^,\n]*)", SQL):
        assert "on delete cascade" in column[1], column
    assert "create or replace function" in SQL and SQL.count("drop trigger if exists") == SQL.count("create trigger") == 2
    assert "unique (a_id, b_id)" in SQL and "check (a_id < b_id)" in SQL and "unique (from_id, to_id)" in SQL and "unique (lobby_id, invitee_id)" in SQL
    assert ">= 200" in SQL and ">= 20" in SQL and "pg_advisory_xact_lock" in SQL
    assert "create policy" not in SQL and "grant " not in SQL.replace("revoke all", "")
    assert chr(0x2014) not in SQL


def test_no_new_module_of_the_friends_list_uses_real_league_data_or_an_em_dash():
    root = Path(__file__).resolve().parents[1] / "modules" / "sim"
    for name in ("friends.py", "friend_invites.py", "friends_views.py"):
        text = (root / name).read_text()
        assert chr(0x2014) not in text, name
        assert not re.search(r"^\s*(?:from|import) modules\.(?!sim)", text, re.M), name
        assert "sleeper" not in text.lower() and "espn" not in text.lower(), name


def test_ranks_read_every_result_when_there_are_more_than_one_page(monkeypatch):
    from modules.sim import friends_views

    rig = Rig("ann", "ben", "cy")
    for i in range(7):
        put_result(rig.store, IDS["ben"], points=10, season=2, source=f"B{i}")
    put_result(rig.store, IDS["cy"], points=310, season=2, source="C1")  # the newest row: past the first page
    whole = friends_views.ranks_of(rig.store, [IDS["ben"], IDS["cy"]], T0)
    monkeypatch.setattr(friends_views, "EVENT_PAGE", 3)
    assert friends_views.ranks_of(rig.store, [IDS["ben"], IDS["cy"]], T0) == whole and whole[IDS["cy"]] == "Silver III"
