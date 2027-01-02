"""League chat (modules/sim/league_chat.py): every rule, on the in-memory store. No real data, no network, no seeds that matter."""

from __future__ import annotations

import io
import json
import logging
import os
import re
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from test_sim_friend_leagues import hdr, make_app, started  # noqa: F401

from modules.sim import chat_text
from modules.sim import league_chat as chat
from modules.sim import league_chat_moderation as modchat
from modules.sim import league_core as core
from modules.sim import league_moderation as moderation
from modules.sim import league_reactions as rx
from modules.sim import league_worker
from modules.sim.league_store import (
    CHANGES, CHAT_BLOCKS, CHAT_MESSAGES, CHAT_MUTES, CHAT_PREFS, CHAT_RATE, CHAT_REPORTS, CHAT_STATE, MEMBERS, InMemoryLeagueBackend, LeagueStore,
)

T0 = datetime(2027, 3, 1, 12, 0, 0, tzinfo=timezone.utc)
LID = "11111111-2222-4333-8444-555555555555"
OTHER = "66666666-7777-4888-9999-000000000000"
SECRET = "kitten-pancake-zebra"  # a message nobody may find outside a read
PEOPLE = (("host", "Host FC"), ("ann", "Ann FC"), ("ben", "Ben FC"), ("cy", "Cy FC"), ("dee", "Dee FC"))


@pytest.fixture(autouse=True)
def _on(monkeypatch):
    monkeypatch.setenv(chat.ENV_FLAG, "1")
    monkeypatch.setitem(chat.KIND_ON, "friend", True)
    monkeypatch.setitem(chat.KIND_ON, "ranked", False)
    monkeypatch.setitem(chat.KIND_ON, "gauntlet", False)


def at(seconds: float = 0, base: datetime = T0) -> datetime:
    return base + timedelta(seconds=seconds)


def make_league(store, lid=LID, *, variant="private", status="playing", host="host", people=PEOPLE):
    ok, err = store.b.insert("sim_leagues", {"id": lid, "name": "Chat League", "variant": variant, "ranked": variant == "public", "status": status,
                                              "host_user_id": host, "created_at": "2027-02-01T00:00:00Z"})
    assert ok, err
    for i, (user, team) in enumerate(people):
        ok, err = store.b.insert(MEMBERS, {"league_id": lid, "user_id": user, "tid": str(i + 1), "team_name": team, "status": "active",
                                           "joined_at": f"2027-02-01T00:00:{i:02d}Z", "name_review": "none"})
        assert ok, err


def world(**kw):
    backend = InMemoryLeagueBackend()
    store = LeagueStore(backend)
    make_league(store, **kw)
    return backend, store


def accept(store, user, now=T0):
    return chat.accept_terms(store, user, {"version": chat.TERMS_VERSION, "birth_month": 1, "birth_year": 1990}, now)


def ready(*users, **kw):
    backend, store = world(**kw)
    for u in users or [p for p, _ in PEOPLE]:
        accept(store, u)
    return backend, store


_n = [0]


def say(store, user, text, now=T0, lid=LID):
    _n[0] += 1
    return chat.send(store, lid, user, {"text": text, "command_id": f"cmd-{_n[0]:08d}"}, now)


def texts(answer):
    return [m["text"] for m in answer["messages"] if not m["deleted"]]


def page(store, user, **kw):
    return chat.read(store, LID, user, **kw)


def rows_of(backend, table=CHAT_MESSAGES):
    return backend.tables.get(table, [])


# ------------------------------------------------------------------ what a message may say


@pytest.mark.parametrize("text", [
    "Good luck this week", "Dick Butkus would start him", "Dick LeBeau was a genius", "Coon Rapids is cold in January", "Dick Van Dyke",
    "Scunthorpe united", "I can't wait for the 4-3 defense", "Trade me your RB1 and I'll send my 2nd pick", "Nice win \U0001F44F", "WR3 or flex?",
    "The Essex and Sussex rules", "Penistone is a town", "Tom Brady's 7 rings",
])
def test_ordinary_football_talk_is_sent(text):
    assert chat_text.check(text) == (text, "")


@pytest.mark.parametrize("text,reason", [
    ("see https://example.com", "no_links"), ("www.example.org", "no_links"), ("check my site foo.com", "no_links"), ("message me @someone", "no_links"),
    ("mail me a.b@example.com", "no_contact"), ("a at gmail dot com", "no_contact"), ("my number is 555 123 4567", "no_contact"), ("call 5-5-5 1 2 3 4 5 6 7", "no_contact"),
    ("whatsapp me", "no_contact"), ("foo dot com", "no_contact"),
    ("you are a f u c k e r", "not_allowed"), ("fuuuuck you", "not_allowed"), ("f.u.c.k", "not_allowed"), ("sh1t team", "swearing"),
    ("ѕhit", "swearing"), ("what a b!tch", "swearing"), ("kys", "not_allowed"), ("Heil Hitler", "not_allowed"), ("n1gger", "not_allowed"),
    ("", "empty"), ("   \n\t ", "empty"), ("x" * 301, "too_long"),
])
def test_links_contact_details_and_abuse_are_refused_with_a_plain_reason_that_names_no_word(text, reason):
    out, why = chat_text.check(text)
    assert (out, why) == ("", reason)
    assert why in chat_text.REASONS and not any(w in chat_text.REASONS[why].lower() for w in ("fuck", "shit", "word"))


def test_whitespace_is_tidied_and_the_limit_counts_what_is_sent():
    assert chat_text.check("  hello \n\n  there\t friend  ") == ("hello there friend", "")
    assert chat_text.check("a​b\x07c")[0] == "abc"
    assert chat_text.check("x" * 300)[1] == "" and chat_text.check("x" * 300 + "   ")[1] == ""
    assert chat_text.check(None)[1] == "empty" and chat_text.check(5)[1] == "not_allowed"


def test_the_team_name_filter_is_unchanged_by_the_extension():
    from modules.sim.names import name_allowed

    assert name_allowed("Dick Butkus") is False and name_allowed("Dick Butkus", fine=("dick butkus",)) is True
    assert name_allowed("Ann FC") and not name_allowed("fuck")


# ------------------------------------------------------------------ terms, strangers, kinds


def test_terms_come_first_and_store_the_version_and_the_time():
    backend, store = world()
    assert chat.read(store, LID, "ann")["reason"] == "terms_needed"
    assert chat.read(store, LID, "ann")["terms"]["version"] == chat.TERMS_VERSION
    assert say(store, "ann", "hello")["reason"] == "terms_needed" and not rows_of(backend)
    assert chat.accept_terms(store, "ann", {"version": chat.TERMS_VERSION}, T0)["reason"] == "age_needed"
    assert chat.accept_terms(store, "ann", {"version": chat.TERMS_VERSION, "age_confirmed": True}, T0)["reason"] == "age_needed"  # the tick box alone is nothing
    assert chat.accept_terms(store, "ann", {"version": "old", "birth_month": 1, "birth_year": 1990}, T0)["reason"] == "terms_changed"
    out = accept(store, "ann", at(5))
    assert out["accepted"] and out["version"] == chat.TERMS_VERSION and out["age_min"] == 13
    row = rows_of(backend, CHAT_PREFS)[0]
    assert (row["terms_version"], row["terms_at"], row["age_confirmed"]) == (chat.TERMS_VERSION, "2027-03-01T12:00:05Z", 13)
    assert say(store, "ann", "hello")["ok"]


def test_a_new_version_of_the_terms_asks_again(monkeypatch):
    backend, store = ready("ann")
    assert say(store, "ann", "hello")["ok"]
    monkeypatch.setattr(chat, "TERMS_VERSION", "2099-01")
    assert say(store, "ann", "again", at(5))["reason"] == "terms_changed"
    assert chat.read(store, LID, "ann")["reason"] == "terms_changed"


def test_a_stranger_someone_who_left_and_a_league_that_does_not_exist_all_get_the_same_answer():
    backend, store = ready("host", "ann", "ben")
    store.set_member(LID, "ben", {"status": "left"})
    cases = {
        "read": lambda lid, u: chat.read(store, lid, u),
        "send": lambda lid, u: chat.send(store, lid, u, {"text": "hi", "command_id": "abcdefgh1"}, T0),
        "delete": lambda lid, u: chat.delete_message(store, lid, u, 1, T0),
        "report": lambda lid, u: chat.report(store, lid, u, 1, "spam", T0),
        "block": lambda lid, u: chat.block(store, lid, u, 1, T0),
        "mute": lambda lid, u: chat.mute(store, lid, u, {"team_id": "2"}, T0),
        "read_mark": lambda lid, u: chat.mark_read(store, lid, u, 1, T0),
        "prefs": lambda lid, u: chat.set_off_here(store, lid, u, True, T0),
    }
    assert say(store, "host", "first message")["ok"]
    for name, call in cases.items():
        gone = call(OTHER, "zed")
        assert gone == {"ok": False, "reason": "league_not_found", "message": "League not found."}, name
        assert call(LID, "zed") == gone, name  # never in the league
        assert call(LID, "ben") == gone, name  # left it
        assert call("not-an-id", "ann") == gone, name
    assert not rows_of(store.b, CHAT_REPORTS) and not rows_of(store.b, CHAT_BLOCKS)


def test_a_removed_person_cannot_read_or_write_and_their_old_messages_stay_with_their_team_name():
    backend, store = ready()
    assert say(store, "ben", "i was here")["ok"]
    store.set_member(LID, "ben", {"status": "removed"})
    assert say(store, "ben", "still here")["reason"] == "league_not_found" and chat.read(store, LID, "ben")["reason"] == "league_not_found"
    seen = page(store, "ann")["messages"]
    assert [(m["text"], m["from"]["team_name"]) for m in seen] == [("i was here", "Ben FC")]


def test_a_lobby_leaver_whose_member_row_is_gone_keeps_the_name_they_sent_under():
    backend, store = ready()
    assert say(store, "ben", "bye")["ok"]
    store.remove_member(LID, "ben")
    assert [m["from"]["team_name"] for m in page(store, "ann")["messages"]] == ["Ben FC"]


def test_each_kind_of_league_is_its_own_switch(monkeypatch):
    for variant, kind in (("public", "ranked"), ("gauntlet", "gauntlet")):
        backend, store = ready(variant=variant, lid=OTHER)
        assert chat.read(store, OTHER, "ann")["reason"] == "chat_not_available"
        assert say(store, "ann", "hi", lid=OTHER)["reason"] == "chat_not_available" and not rows_of(backend)
        monkeypatch.setitem(chat.KIND_ON, kind, True)
        assert say(store, "ann", "hi", lid=OTHER)["ok"]
        assert chat.read(store, OTHER, "ann")["messages"][0]["text"] == "hi"
    backend, store = ready(status="cancelled")
    assert say(store, "ann", "hi")["reason"] == "chat_not_available"


def test_a_lobby_and_a_finished_league_can_talk():
    for status in ("open", "complete"):
        backend, store = ready(status=status)
        assert say(store, "ann", "hello")["ok"]


def test_ai_gms_never_write_only_active_people_can():
    backend, store = ready()
    assert say(store, "ai-gm-3", "beep")["reason"] == "league_not_found"
    assert chat.send(store, LID, "", {"text": "x", "command_id": "abcdefgh1"}, T0)["reason"] == "league_not_found"
    assert not rows_of(backend)


# ------------------------------------------------------------------ sending, idempotence and limits


def test_a_send_is_idempotent_on_its_command_id_and_costs_one_place_in_the_window():
    backend, store = ready("ann")
    first = chat.send(store, LID, "ann", {"text": "hello", "command_id": "same-cmd-1"}, T0)
    again = chat.send(store, LID, "ann", {"text": "hello", "command_id": "same-cmd-1"}, at(0.1))  # a retry inside the gap is still the first answer
    assert first["ok"] and not first["duplicate"] and again["duplicate"] and again["message"] == first["message"]
    assert len(rows_of(backend)) == 1 and len(rows_of(backend, CHAT_RATE)[0]["recent"]) == 1
    other = chat.send(store, LID, "ann", {"text": "hello", "command_id": "other-cmd-1"}, at(2))
    assert other["message"]["id"] != first["message"]["id"]


@pytest.mark.parametrize("bad", [None, 5, "short", "x" * 65, "has space  ", "new\nline12"])
def test_a_bad_command_id_is_a_422_style_error_that_never_echoes_the_text(bad):
    backend, store = ready("ann")
    with pytest.raises(ValueError) as err:
        chat.send(store, LID, "ann", {"text": SECRET, "command_id": bad}, T0)
    assert SECRET not in str(err.value)


def test_one_message_per_two_seconds_to_the_millisecond():
    backend, store = ready("ann", "ben")
    assert say(store, "ann", "one", at(0))["ok"]
    assert say(store, "ann", "two", at(1.999))["reason"] == "slow_down"
    assert say(store, "ann", "two", at(2.0))["ok"]
    assert [m["text"] for m in page(store, "ben")["messages"]] == ["one", "two"]


def test_twenty_per_ten_minutes_then_the_window_slides():
    backend, store = ready("ann")
    for i in range(20):
        assert say(store, "ann", f"m{i}", at(i * 2))["ok"], i
    assert say(store, "ann", "21st", at(40))["reason"] == "too_many"
    assert say(store, "ann", "21st", at(599))["reason"] == "too_many"
    assert say(store, "ann", "21st", at(600))["ok"]  # the first one left the window at exactly ten minutes
    assert say(store, "ann", "22nd", at(601))["reason"] == "slow_down"
    assert say(store, "ann", "22nd", at(602))["ok"]  # the second one left the window at exactly ten minutes too


def test_a_refused_text_does_not_use_up_a_place():
    backend, store = ready("ann")
    for i in range(30):
        assert say(store, "ann", "see https://a.com", at(i))["reason"] == "no_links"
    assert not rows_of(backend, CHAT_RATE) and say(store, "ann", "fine", at(31))["ok"]


def test_the_limit_is_per_person():
    backend, store = ready()
    assert say(store, "ann", "a", at(0))["ok"] and say(store, "ben", "b", at(0))["ok"]
    assert say(store, "ann", "a2", at(1))["reason"] == "slow_down" and say(store, "ben", "b2", at(1))["reason"] == "slow_down"


def test_many_requests_at_the_same_moment_through_separate_api_processes_get_one_place():
    backend, store = ready("ann")
    stores = [LeagueStore(backend) for _ in range(12)]  # each API process has its own store object; the database is shared
    wins, gate = [], threading.Barrier(len(stores))

    def go(i, s):
        gate.wait()
        wins.append(chat.send(s, LID, "ann", {"text": f"hi {i}", "command_id": f"proc-cmd-{i:04d}"}, T0))

    threads = [threading.Thread(target=go, args=(i, s)) for i, s in enumerate(stores)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(w["reason"] for w in wins) == ["", *["slow_down"] * 11]
    assert len(rows_of(backend)) == 1 and len(rows_of(backend, CHAT_RATE)[0]["recent"]) == 1


def test_two_people_at_once_both_get_in_and_the_same_command_from_two_processes_stores_one():
    backend, store = ready("ann", "ben")
    a, b = LeagueStore(backend), LeagueStore(backend)
    gate, out = threading.Barrier(4), []

    def go(s, user, cid):
        gate.wait()
        out.append(chat.send(s, LID, user, {"text": "same", "command_id": cid}, T0))

    ts = [threading.Thread(target=go, args=args) for args in ((a, "ann", "ann-cmd-001"), (b, "ben", "ben-cmd-001"), (a, "ann", "dup-cmd-001"), (b, "ann", "dup-cmd-001"))]
    [t.start() for t in ts]
    [t.join() for t in ts]
    # ann sent three commands at one instant (two of them the same): one place in her window, so exactly one message; ben is not slowed by her
    assert sorted(r["user_id"] for r in rows_of(backend)) == ["ann", "ben"]
    assert len({r["command_id"] for r in rows_of(backend) if r["user_id"] == "ann"}) == 1
    assert sorted(len(r["recent"]) for r in rows_of(backend, CHAT_RATE)) == [1, 1]
    assert all(o["reason"] in ("", "slow_down") for o in out)


def test_the_rate_row_is_shared_state_a_second_store_sees_the_first_ones_send():
    backend, store = ready("ann")
    assert say(store, "ann", "one", at(0))["ok"]
    assert say(LeagueStore(backend), "ann", "two", at(1))["reason"] == "slow_down"


# ------------------------------------------------------------------ reading


def test_the_newest_page_comes_first_with_a_cursor_back_and_oldest_first_inside_a_page():
    backend, store = ready("ann", "ben")
    for i in range(7):
        assert say(store, "ann", f"m{i}", at(i * 3))["ok"]
    newest = page(store, "ben", limit=3)
    assert texts(newest) == ["m4", "m5", "m6"] and newest["has_more"] and newest["latest"] == 7
    older = page(store, "ben", limit=3, before=newest["next_before"])
    assert texts(older) == ["m1", "m2", "m3"] and older["has_more"]
    oldest = page(store, "ben", limit=3, before=older["next_before"])
    assert texts(oldest) == ["m0"] and not oldest["has_more"] and oldest["next_before"] is None
    assert page(store, "ben")["has_more"] is False and len(page(store, "ben", limit=999)["messages"]) == 7
    assert page(store, "ben", limit=0)["messages"] and page(store, "ben", before=True)["messages"]  # nonsense is read as "no cursor"


def test_polling_with_since_answers_only_what_is_new_and_nothing_cheaply():
    backend, store = ready("ann", "ben")
    assert say(store, "ann", "one", at(0))["ok"]
    first = page(store, "ben")
    calm = page(store, "ben", since=first["latest"])
    assert calm["unchanged"] is True and calm["messages"] == [] and calm["latest"] == first["latest"]
    assert say(store, "ann", "two", at(3))["ok"]
    new = page(store, "ben", since=first["latest"])
    assert texts(new) == ["two"] and not new.get("unchanged") and new["latest"] == first["latest"] + 1


def test_a_calm_poll_reads_less_than_a_full_page():
    backend, store = ready("ann", "ben")
    assert say(store, "ann", "one")["ok"]
    seen = count_reads(backend)
    latest = page(store, "ben")["latest"]
    full = seen.n
    seen.n = 0
    page(store, "ben", since=latest)
    assert 0 < seen.n < full


class count_reads:
    """Counts every storage read made after it is made."""

    def __init__(self, backend):
        self.n, self.backend, self.real = 0, backend, backend.select
        backend.select = self

    def __call__(self, *a, **k):
        self.n += 1
        return self.real(*a, **k)

    def stop(self):
        self.backend.select = self.real


def test_a_read_costs_the_same_number_of_reads_for_any_number_of_members_or_messages():
    counts = []
    for members, messages in ((2, 1), (5, 12), (30, 80)):
        people = tuple((f"u{i}", f"Team {i} FC") for i in range(members))
        backend, store = ready(*[p for p, _ in people], people=people, host="u0")
        for i in range(messages):
            assert say(store, f"u{i % members}", f"m{i}", at(i * 3 + 0.0))["ok"], (members, i)
            if i % 7 == 0 and i % members != 0:
                chat.report(store, LID, "u0", i + 1, "spam", T0)
        probe = count_reads(backend)
        out = page(store, "u1", limit=20)
        counts.append(probe.n)
        probe.stop()
        assert out["messages"]
    assert len(set(counts)) == 1, counts


def test_a_send_and_the_other_calls_also_read_a_constant_number_of_times():
    got = []
    for members in (2, 25):
        people = tuple((f"u{i}", f"Team {i} FC") for i in range(members))
        backend, store = ready(*[p for p, _ in people], people=people, host="u0")
        probe = count_reads(backend)
        assert say(store, "u1", "hello")["ok"]
        sent = probe.n
        probe.n = 0
        chat.report(store, LID, "u0", 1, "spam", T0)
        chat.block(store, LID, "u0", 1, T0)
        chat.mark_read(store, LID, "u0", 1, T0)
        got.append((sent, probe.n))
        probe.stop()
    assert got[0] == got[1]


def test_unread_counts_from_the_stored_read_point_and_only_moves_forward():
    backend, store = ready("ann", "ben", "cy")
    for i in range(4):
        assert say(store, "ann", f"m{i}", at(i * 3))["ok"]
    assert say(store, "ben", "mine", at(20))["ok"]
    assert page(store, "ben")["unread"] == 4  # their own never count
    assert chat.mark_read(store, LID, "ben", 2, T0)["last_read"] == 2
    assert page(store, "ben")["unread"] == 2
    assert chat.mark_read(store, LID, "ben", 1, T0)["last_read"] == 2  # never back
    assert chat.mark_read(store, LID, "ben", 9999, T0)["last_read"] == 5  # never past the newest
    assert page(store, "ben")["unread"] == 0
    with pytest.raises(ValueError):
        chat.mark_read(store, LID, "ben", -1, T0)
    chat.delete_message(store, LID, "ann", 1, T0)
    assert page(store, "cy")["unread"] == 4  # cy never read: 5 messages minus a deleted one (cy wrote none)


def test_unread_is_capped_at_99():
    backend, store = ready("ann", "ben")
    for i in range(130):
        backend.tables.setdefault(CHAT_MESSAGES, []).append({"id": i + 1, "league_id": LID, "user_id": "ann", "tid": "2", "team_name": "Ann FC",
                                                              "command_id": f"bulk-{i:06d}", "body": "x", "created_at": "2027-03-01T12:00:00Z",
                                                              "deleted_at": None, "deleted_by": None, "review": None, "purged_at": None})
    out = page(store, "ben")
    assert out["unread"] == 99 and out["unread_more"] is True and len(out["messages"]) == chat.PAGE


def test_no_account_id_or_internal_field_is_ever_in_an_answer():
    backend, store = ready()
    assert say(store, "ann", "hello")["ok"]
    chat.report(store, LID, "ben", 1, "spam", T0)
    chat.block(store, LID, "cy", 1, T0)
    blob = json.dumps([page(store, u) for u in ("ann", "ben", "cy")] + [chat.blocks(store, "cy"), chat.terms(store, "cy")])
    for word in ("user_id", "reporter", "blocker", "host_user", '"ann"', '"ben"', '"cy"', "host\""):
        assert word not in blob, word


# ------------------------------------------------------------------ names


def test_team_names_follow_the_hidden_name_rules():
    backend, store = ready()
    assert say(store, "ann", "one", at(0))["ok"] and say(store, "ben", "two", at(0))["ok"] and say(store, "cy", "three", at(0))["ok"]
    names = lambda viewer: {m["text"]: m["from"]["team_name"] for m in page(store, viewer)["messages"]}  # noqa: E731
    assert names("dee") == {"one": "Ann FC", "two": "Ben FC", "three": "Cy FC"}
    store.set_member(LID, "ann", {"name_review": "hidden"})  # reports or a founder hid it
    store.set_member(LID, "ben", {"team_name": "fuck you"})  # a name that no longer passes the filter
    chat_ok = names("dee")
    assert chat_ok["one"] == "Team 2" and chat_ok["two"] == "Team 3" and chat_ok["three"] == "Cy FC"
    assert names("ann")["one"] == "Ann FC"  # your own name is always yours
    assert core.report_name(store, LID, "dee", "4", "offensive", T0)["ok"]  # this viewer reported Cy's name
    assert names("dee")["three"] == "Team 4" and names("host")["three"] == "Cy FC"


# ------------------------------------------------------------------ settings: chat off


def test_chat_off_for_one_league_and_everywhere_shows_no_messages_and_sends_none():
    backend, store = ready()
    assert say(store, "ann", "hello", at(0))["ok"]
    assert chat.set_off_here(store, LID, "ben", True, T0)["off"] is True
    off = page(store, "ben")
    assert off["ok"] and off["off"] is True and off["messages"] == [] and off["unread"] == 0 and not off["can_send"]
    assert say(store, "ben", "can i?", at(5))["reason"] == "chat_off"
    assert page(store, "cy")["messages"] and SECRET not in json.dumps(off)
    chat.set_off_here(store, LID, "ben", False, T0)
    assert texts(page(store, "ben")) == ["hello"]
    assert chat.set_off_everywhere(store, "cy", True, T0)["off"] is True
    assert page(store, "cy")["off"] and page(store, "cy")["messages"] == [] and say(store, "cy", "x", at(9))["reason"] == "chat_off"
    assert texts(page(store, "ann")) == ["hello"]
    with pytest.raises(ValueError):
        chat.set_off_everywhere(store, "cy", "yes", T0)


# ------------------------------------------------------------------ deleting


def test_you_can_delete_your_own_message_and_its_text_is_gone_from_every_answer():
    backend, store = ready()
    mid = say(store, "ann", SECRET)["message"]["id"]
    assert say(store, "ben", "other", at(1))["ok"]
    assert chat.delete_message(store, LID, "cy", mid, T0)["reason"] == "not_permitted"  # not yours
    assert chat.delete_message(store, LID, "ann", mid, at(5)) == {"ok": True, "reason": "", "deleted": True, "id": mid}
    assert chat.delete_message(store, LID, "ann", mid, at(6))["ok"]  # twice is fine
    assert chat.delete_message(store, LID, "ann", 999, T0)["reason"] == "message_not_found"
    for user in ("ann", "ben", "host"):
        shown = page(store, user)["messages"]
        assert SECRET not in json.dumps(shown) and shown[0] == {"id": mid, "deleted": True, "at": "2027-03-01T12:00:00Z"}, user
    row = rows_of(backend)[0]
    assert (row["deleted_by"], row["deleted_at"]) == ("self", "2027-03-01T12:00:05Z") and row["body"] == SECRET  # kept for moderation only


def test_a_deleted_message_cannot_be_reported_and_a_blocked_authors_tombstone_is_hidden():
    backend, store = ready()
    mid = say(store, "ann", "x")["message"]["id"]
    chat.delete_message(store, LID, "ann", mid, T0)
    assert chat.report(store, LID, "ben", mid, "spam", T0)["reason"] == "message_not_found"
    assert len(page(store, "ben")["messages"]) == 1
    chat.block(store, LID, "ben", mid, T0)
    assert page(store, "ben")["messages"] == []


def test_retention_empties_the_text_after_thirty_days_and_a_second_run_does_nothing():
    backend, store = ready()
    gone, live = say(store, "ann", SECRET, at(0))["message"]["id"], say(store, "ben", "alive", at(0))["message"]["id"]
    chat.delete_message(store, LID, "ann", gone, at(10))
    assert chat.purge(store, at(10, T0 + timedelta(days=30) - timedelta(seconds=1))) == 0
    assert rows_of(backend)[0]["body"] == SECRET
    assert chat.purge(store, T0 + timedelta(days=30, seconds=10)) == 1
    row = rows_of(backend)[0]
    assert row["body"] == "" and row["purged_at"] and rows_of(backend)[1]["body"] == "alive"
    assert chat.purge(store, T0 + timedelta(days=40)) == 0
    assert live and SECRET not in json.dumps(backend.tables)


def test_the_worker_runs_the_purge_step_and_adds_a_key_only_with_chat_on(monkeypatch):
    backend, store = ready()
    mid = say(store, "ann", SECRET)["message"]["id"]
    chat.delete_message(store, LID, "ann", mid, T0)
    env = {"SIM_FRIEND_SHARED_ENABLED": "1"}
    late = T0 + timedelta(days=31)
    out = io.StringIO()
    league_worker.main([], environ=env, store=store, now=lambda: late, out=out, pool_loader=lambda s: None)
    assert json.loads(out.getvalue())["chat_purged"] == 1 and rows_of(backend)[0]["body"] == ""
    monkeypatch.delenv(chat.ENV_FLAG)
    out = io.StringIO()
    league_worker.main([], environ=env, store=store, now=lambda: late, out=out, pool_loader=lambda s: None)
    assert "chat_purged" not in json.loads(out.getvalue())  # flag off and nothing to purge: today's output


# ------------------------------------------------------------------ reports and blocks


def test_a_reported_message_is_hidden_for_the_reporter_at_once_and_for_everyone_after_three_people():
    backend, store = ready()
    mid = say(store, "ann", "rude thing")["message"]["id"]
    assert chat.report(store, LID, "ben", mid, "spam", T0)["reported"]
    assert texts(page(store, "ben")) == [] and texts(page(store, "cy")) == ["rude thing"]  # hidden for ben only
    chat.report(store, LID, "ben", mid, "hate", at(1))  # a second report by the same person is still one report
    assert len(rows_of(backend, CHAT_REPORTS)) == 1 and texts(page(store, "cy")) == ["rude thing"]
    chat.report(store, LID, "cy", mid, "harassment", T0)
    assert texts(page(store, "dee")) == ["rude thing"]  # two people: still shown
    chat.report(store, LID, "dee", mid, "offensive", T0)
    for user in ("host", "ann", "ben", "cy", "dee"):
        assert page(store, user)["messages"] == [], user  # three different people: hidden for everyone, the author too


def test_a_founder_keeps_a_message_and_it_stays_visible_or_removes_it():
    backend, store = ready()
    a, b = say(store, "ann", "keep me")["message"]["id"], say(store, "ann", "remove me", at(3))["message"]["id"]
    for mid in (a, b):
        for who in ("ben", "cy", "dee"):
            chat.report(store, LID, who, mid, "other", T0)
    assert page(store, "host")["messages"] == []
    assert modchat.decide(store, a, "keep", at(10)) and modchat.decide(store, b, "remove", at(10))
    assert [m["text"] for m in page(store, "host")["messages"] if not m["deleted"]] == ["keep me"]
    assert [m["id"] for m in page(store, "host")["messages"] if m["deleted"]] == [b]
    assert texts(page(store, "ben")) == []  # the reporters still do not see it
    chat.report(store, LID, "host", a, "other", T0)
    assert texts(page(store, "dee")) == []  # dee reported it; and a kept message is not hidden for anyone who did not
    assert texts(page(store, "ann")) == ["keep me"]
    assert rows_of(backend)[1]["deleted_by"] == "founder"


def test_report_rules_your_own_message_a_bad_reason_a_message_from_somewhere_else():
    backend, store = ready()
    mid = say(store, "ann", "hello")["message"]["id"]
    assert chat.report(store, LID, "ann", mid, "spam", T0)["reason"] == "message_not_found"
    assert chat.report(store, LID, "ben", mid, "because", T0)["reason"] == "bad_reason"
    assert chat.report(store, LID, "ben", 12345, "spam", T0)["reason"] == "message_not_found"
    assert chat.report(store, LID, "ben", True, "spam", T0)["reason"] == "message_not_found"
    make_league(store, lid=OTHER, people=(("zed", "Zed FC"), ("ben", "Ben FC")))
    assert chat.report(store, OTHER, "zed", mid, "spam", T0)["reason"] == "message_not_found"  # a message of another league is not found there
    assert not rows_of(backend, CHAT_REPORTS)


def test_a_block_hides_both_ways_in_every_league_and_can_be_undone():
    backend, store = ready()
    make_league(store, lid=OTHER, people=(("ann", "Ann Two FC"), ("ben", "Ben Two FC"), ("cy", "Cy Two FC")))
    mid = say(store, "ann", "from ann", at(0))["message"]["id"]
    assert say(store, "ben", "from ben", at(0))["ok"]
    assert say(store, "ann", "ann elsewhere", at(5), lid=OTHER)["ok"] and say(store, "ben", "ben elsewhere", at(5), lid=OTHER)["ok"]
    assert chat.block(store, LID, "ben", mid, T0) == {"ok": True, "reason": "", "blocked": True}
    assert chat.block(store, LID, "ben", mid, T0)["ok"] and len(rows_of(backend, CHAT_BLOCKS)) == 1
    assert texts(page(store, "ben")) == ["from ben"] and texts(page(store, "ann")) == ["from ann"]
    assert texts(chat.read(store, OTHER, "ben")) == ["ben elsewhere"] and texts(chat.read(store, OTHER, "ann")) == ["ann elsewhere"]
    assert texts(page(store, "cy")) == ["from ann", "from ben"]
    assert chat.hidden_users(store, "ben") == {"ann"} and chat.hidden_users(store, "ann") == {"ben"}
    assert page(store, "ben")["unread"] == 0
    listed = chat.blocks(store, "ben")["blocks"]
    assert [b["name"] for b in listed] == ["Ann FC"]
    assert set(listed[0]) == {"id", "name", "at"}
    assert chat.unblock(store, "ann", listed[0]["id"])["reason"] == "block_not_found"  # not theirs
    assert chat.unblock(store, "ben", listed[0]["id"])["unblocked"] and texts(page(store, "ben")) == ["from ann", "from ben"]
    assert chat.unblock(store, "ben", listed[0]["id"])["reason"] == "block_not_found" and chat.unblock(store, "ben", "x")["reason"] == "block_not_found"


def test_you_cannot_block_yourself_and_a_blocked_person_cannot_be_reported_into_view():
    backend, store = ready()
    mine = say(store, "ann", "mine")["message"]["id"]
    assert chat.block(store, LID, "ann", mine, T0)["reason"] == "cannot_block_self"
    assert chat.block(store, LID, "ann", 777, T0)["reason"] == "message_not_found"
    assert chat.blocks(store, "ann")["blocks"] == []


def test_a_blocked_names_in_the_block_list_follow_the_hidden_name_rules():
    backend, store = ready()
    mid = say(store, "ann", "hi")["message"]["id"]
    chat.block(store, LID, "ben", mid, T0)
    store.set_member(LID, "ann", {"name_review": "hidden"})
    assert chat.blocks(store, "ben")["blocks"][0]["name"] == "Hidden name"


def test_a_blocked_persons_quick_reactions_are_hidden_in_every_league(monkeypatch):
    backend, store = ready()
    assert rx._blocked(store, "ben") == set()
    mid = say(store, "ann", "hi")["message"]["id"]
    chat.block(store, LID, "ben", mid, T0)
    assert rx._blocked(store, "ben") == {"ann"} and rx._blocked(store, "ann") == {"ben"} and rx._blocked(store, "cy") == set()
    monkeypatch.delenv(chat.ENV_FLAG)
    assert rx._blocked(store, "ben") == set()  # chat off: reactions are exactly what they were
    backend.missing.add(CHAT_BLOCKS)
    monkeypatch.setenv(chat.ENV_FLAG, "1")
    assert rx._blocked(store, "ben") == set()  # a missing table never breaks the league page


# ------------------------------------------------------------------ commissioner and founders


def test_the_commissioner_deletes_a_message_logged_without_its_text_and_cannot_read_it_afterwards():
    backend, store = ready()
    mid = say(store, "ann", SECRET)["message"]["id"]
    assert chat.delete_message(store, LID, "ben", mid, T0)["reason"] == "not_permitted"  # a manager, not the commissioner
    out = chat.delete_message(store, LID, "host", mid, at(3))
    assert out["ok"] and SECRET not in json.dumps(out)
    assert rows_of(backend)[0]["deleted_by"] == "commissioner"
    log = rows_of(backend, CHANGES)
    assert [(r["kind"], r["actor_user_id"]) for r in log] == [("chat_message_removed", "host")] and SECRET not in json.dumps(log)
    from modules.sim import friend_league as fl

    lines = fl.read_changes(store, LID, store.members([LID])[LID], "ben")
    assert lines[-1]["summary"] == "The commissioner removed a chat message by Ann FC." and SECRET not in json.dumps(lines)
    assert SECRET not in json.dumps(page(store, "host")) and page(store, "host")["messages"][0]["deleted"] is True


def test_the_commissioner_mutes_and_unmutes_a_person_who_can_still_read():
    backend, store = ready()
    assert say(store, "ben", "before", at(0))["ok"]
    assert chat.mute(store, LID, "ann", {"team_id": "3"}, T0)["reason"] == "not_commissioner"
    assert chat.mute(store, LID, "host", {"team_id": "3"}, T0) == {"ok": True, "reason": "", "muted": True, "team_id": "3"}
    assert chat.mute(store, LID, "host", {"team_id": "3"}, T0)["muted"] is True and len(rows_of(backend, CHAT_MUTES)) == 1
    assert say(store, "ben", "now?", at(9))["reason"] == "muted"
    read = page(store, "ben")
    assert read["muted"] is True and read["can_send"] is False and texts(read) == ["before"]
    assert [r["kind"] for r in rows_of(backend, CHANGES)] == ["chat_muted"]
    assert chat.mute(store, LID, "host", {"team_id": "1"}, T0)["reason"] == "cannot_mute_self"
    assert chat.mute(store, LID, "host", {"team_id": "99"}, T0)["reason"] == "not_active_member"
    assert chat.mute(store, LID, "host", {"team_id": "3", "muted": False}, at(20))["muted"] is False
    assert say(store, "ben", "free", at(30))["ok"] and [r["kind"] for r in rows_of(backend, CHANGES)] == ["chat_muted", "chat_unmuted"]
    with pytest.raises(ValueError):
        chat.mute(store, LID, "host", {"team_id": "3", "muted": "no"}, T0)


def test_a_founder_mute_is_not_the_commissioners_to_lift():
    backend, store = ready()
    assert modchat.set_mute(store, LID, "3", True, T0) and say(store, "ben", "x", at(5))["reason"] == "muted"
    assert chat.mute(store, LID, "host", {"team_id": "3", "muted": False}, T0)["reason"] == "muted_by_founders"
    assert say(store, "ben", "x", at(9))["reason"] == "muted"
    assert modchat.set_mute(store, LID, "3", False, T0) and say(store, "ben", "x", at(12))["ok"]
    assert modchat.set_mute(store, LID, "77", True, T0) is False


def test_in_a_ranked_league_only_founders_moderate_the_commissioner_tools_do_not_apply(monkeypatch):
    monkeypatch.setitem(chat.KIND_ON, "ranked", True)
    backend, store = ready(variant="public", host="host")
    mid = say(store, "ann", "hello")["message"]["id"]
    assert chat.delete_message(store, LID, "host", mid, T0)["reason"] == "not_permitted"
    assert chat.mute(store, LID, "host", {"team_id": "3"}, T0)["reason"] == "not_commissioner"
    assert modchat.decide(store, mid, "remove", T0) and page(store, "ben")["messages"][0]["deleted"]


def test_a_missing_change_log_table_stops_a_commissioner_action_before_it_changes_anything():
    from modules.sim.store import SimStoreError

    backend, store = ready()
    mid = say(store, "ann", "hello")["message"]["id"]
    backend.missing.add(CHANGES)
    with pytest.raises(SimStoreError):
        chat.delete_message(store, LID, "host", mid, T0)
    with pytest.raises(SimStoreError):
        chat.mute(store, LID, "host", {"team_id": "3"}, T0)
    assert rows_of(backend)[0]["deleted_at"] is None and not rows_of(backend, CHAT_MUTES)
    assert chat.delete_message(store, LID, "ann", mid, T0)["ok"]  # your own needs no log


def test_the_founder_command_line_lists_keeps_removes_and_mutes():
    backend, store = ready()
    a = say(store, "ann", "first reported", at(0))["message"]["id"]
    b = say(store, "ben", "second reported", at(0))["message"]["id"]
    say(store, "cy", "never reported", at(0))
    for who in ("ben", "cy", "dee"):
        chat.report(store, LID, who, a, "hate", at(1))
    chat.report(store, LID, "ann", b, "spam", at(1))
    out = io.StringIO()
    assert moderation.main(["chat", "list"], store=store, out=out) == 0
    lines = out.getvalue().splitlines()
    assert lines[0] == "Last 24 hours: 3 messages, 4 reports, 0 removed by moderation."
    assert f"message {a}" in lines[1] and "3 reports" in lines[1] and "hidden" in lines[1] and "first reported" in lines[1]
    assert f"message {b}" in lines[2] and "open" in lines[2] and len(lines) == 3
    for argv, code, word in ((["chat", "keep", str(a)], 0, "Done."), (["chat", "remove", str(b)], 0, "Done."), (["chat", "keep", "999"], 1, "Not found."),
                             (["chat", "mute", LID, "3"], 0, "Done."), (["chat", "mute", LID, "77"], 1, "Not found."), (["chat", "unmute", LID, "3"], 0, "Done.")):
        out = io.StringIO()
        assert moderation.main(argv, store=store, out=out) == code and word in out.getvalue(), argv
    out = io.StringIO()
    moderation.main(["chat", "list"], store=store, out=out)
    after = out.getvalue()
    assert "kept" in after and "removed" in after and "second reported" not in after  # deleted text is never printed
    assert [r for r in rows_of(backend) if r["id"] == b][0]["deleted_by"] == "founder"
    for bad in (["chat"], ["chat", "remove"], ["chat", "remove", "x"], ["chat", "mute", LID], ["chat", "wat"]):
        out = io.StringIO()
        assert moderation.main(bad, store=store, out=out) == 2 and "chat list" in out.getvalue()
    gone = LeagueStore(InMemoryLeagueBackend(missing=(CHAT_MESSAGES, CHAT_REPORTS)))
    out = io.StringIO()
    assert moderation.main(["chat", "list"], store=gone, out=out) == 1 and "not available" in out.getvalue()


def test_the_existing_name_moderation_command_line_still_works_beside_it():
    backend, store = ready()
    out = io.StringIO()
    assert moderation.main(["list"], store=store, out=out) == 0 and "No reported names." in out.getvalue()
    out = io.StringIO()
    assert moderation.main([], store=store, out=out) == 2 and "chat list" in out.getvalue()


# ------------------------------------------------------------------ storage that is missing, logs, time zones


def test_missing_tables_say_not_available_and_a_text_never_reaches_a_log_or_an_error(caplog):
    from modules.sim.store import SimStoreError

    caplog.set_level(logging.DEBUG)
    backend, store = ready("ann")
    backend.missing.add(CHAT_MESSAGES)
    with pytest.raises(SimStoreError) as err:
        say(store, "ann", SECRET)
    assert SECRET not in str(err.value)
    ok_store = ready("ann")[1]
    say(ok_store, "ann", SECRET + " https://x.com")
    say(ok_store, "ann", SECRET)
    with pytest.raises(ValueError) as bad:
        chat.send(ok_store, LID, "ann", {"text": SECRET, "command_id": "!"}, T0)
    assert SECRET not in str(bad.value) and SECRET not in caplog.text


def test_any_time_zone_means_the_same_instants(monkeypatch):
    from datetime import timezone as tz

    backend, store = ready("ann", "ben")
    east, west = tz(timedelta(hours=14)), tz(timedelta(hours=-12))
    one = T0.astimezone(east)
    assert say(store, "ann", "east", one)["ok"]
    assert say(store, "ann", "west too soon", (T0 + timedelta(seconds=1.5)).astimezone(west))["reason"] == "slow_down"
    assert say(store, "ann", "west", (T0 + timedelta(seconds=2)).astimezone(west))["ok"]
    assert [r["created_at"] for r in rows_of(backend)] == ["2027-03-01T12:00:00Z", "2027-03-01T12:00:02Z"]
    try:
        for zone, secs in (("Pacific/Kiritimati", 10), ("Pacific/Pago_Pago", 20), ("UTC", 30)):  # the machine's own zone changes nothing: every stored time is UTC
            monkeypatch.setenv("TZ", zone)
            time.tzset()
            assert say(store, "ann", f"in {zone}", (T0 + timedelta(seconds=secs)).astimezone(east))["ok"]
    finally:
        monkeypatch.delenv("TZ")
        time.tzset()
    assert all(r["created_at"].endswith("Z") for r in rows_of(backend)) and [r["created_at"][:11] for r in rows_of(backend)] == ["2027-03-01T"] * 5
    assert chat.purge(store, T0.astimezone(east) + timedelta(days=40)) == 0
    out = chat.delete_message(store, LID, "ann", 1, one + timedelta(seconds=1))
    assert out["ok"] and chat.purge(store, (T0 + timedelta(days=30, seconds=1)).astimezone(west)) == 1


def test_the_sql_file_is_idempotent_private_and_cleans_up_with_the_account():
    sql = Path(__file__).resolve().parents[1].joinpath("docs", "supabase_sim_chat.sql").read_text()
    tables = re.findall(r"create table if not exists public\.(\w+)", sql)
    assert set(tables) == {"sim_chat_messages", "sim_chat_reports", "sim_chat_blocks", "sim_chat_prefs", "sim_chat_state", "sim_chat_mutes", "sim_chat_rate",
                           "sim_age_checks"}  # the one age answer, shared with real leagues
    assert not re.search(r"create table (?!if not exists)|create index (?!if not exists)|drop |delete from|truncate", sql, re.I)
    for t in tables:
        assert f"alter table public.{t} enable row level security" in sql and f"revoke all on public.{t} from anon, authenticated" in sql, t
    assert "create policy" not in sql.lower() and "\u2014" not in sql
    for line in sql.splitlines():
        if "auth.users" in line and "by_user_id" not in line:
            assert "on delete cascade" in line, line
    assert "unique (league_id, user_id, command_id)" in sql and "body text not null check (char_length(body) <= 300)" in sql
    assert len(re.findall(r"create index if not exists", sql)) >= 5


# ------------------------------------------------------------------ the routes, and "off means today"


def started_friends():
    env, code, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"), ("cy", "Cy FC"))
    return env, lid


def call(env, method, path, user, **kw):
    return getattr(env.client, method)("/v1/sim" + path, headers=hdr(user), **kw)


def test_with_the_flag_off_every_chat_route_is_a_404_and_the_league_answer_is_what_it_was(monkeypatch):
    env, lid = started_friends()
    monkeypatch.delenv(chat.ENV_FLAG)
    before = call(env, "get", f"/leagues/{lid}", "ann").json()
    assert "chat" not in before
    for method, path, body in (("get", "/chat/terms", None), ("post", "/chat/terms/accept", {}), ("post", "/chat/prefs", {"off": True}), ("get", "/chat/blocks", None),
                               ("post", "/chat/blocks/1/remove", None), ("get", f"/leagues/{lid}/chat", None), ("post", f"/leagues/{lid}/chat", {"text": "x"}),
                               ("post", f"/leagues/{lid}/chat/read", {"up_to": 1}), ("post", f"/leagues/{lid}/chat/prefs", {"off": True}),
                               ("post", f"/leagues/{lid}/chat/mute", {"team_id": "1"}), ("post", f"/leagues/{lid}/chat/1/delete", None),
                               ("post", f"/leagues/{lid}/chat/1/report", {"reason": "spam"}), ("post", f"/leagues/{lid}/chat/1/block", None)):
        got = call(env, method, path, "ann", **({"json": body} if body is not None else {}))
        assert got.status_code == 404, (method, path)
    assert not env.league.tables.get(CHAT_MESSAGES) and not env.league.tables.get(CHAT_PREFS)
    monkeypatch.setenv(chat.ENV_FLAG, "1")
    on = call(env, "get", f"/leagues/{lid}", "ann").json()
    assert on.pop("chat") == {"available": True}
    assert on == before  # the only difference is the added field


def test_the_whole_conversation_through_the_routes():
    env, lid = started_friends()
    env.clock[0] = T0
    assert call(env, "get", f"/leagues/{lid}/chat", "ann").json()["reason"] == "terms_needed"
    terms = call(env, "get", "/chat/terms", "ann").json()
    assert terms["accepted"] is False and terms["version"] == chat.TERMS_VERSION and len(terms["points"]) >= 5
    assert call(env, "post", "/chat/terms/accept", "ann", json={"version": terms["version"]}).json()["reason"] == "age_needed"
    for u in ("ann", "ben", "cy"):
        assert call(env, "post", "/chat/terms/accept", u, json={"version": terms["version"], "birth_month": 1, "birth_year": 1990}).json()["accepted"]
    sent = call(env, "post", f"/leagues/{lid}/chat", "ann", json={"text": "  Good   luck \n all ", "command_id": "route-cmd-0001"}).json()
    assert sent["ok"] and sent["message"]["text"] == "Good luck all" and sent["message"]["you"] is True
    assert call(env, "post", f"/leagues/{lid}/chat", "ann", json={"text": "x", "command_id": "bad id"}).status_code == 422
    refused = call(env, "post", f"/leagues/{lid}/chat", "ben", json={"text": "text me 555 123 4567", "command_id": "route-cmd-0002"}).json()
    assert refused["reason"] == "no_contact" and "555" not in json.dumps(refused)
    got = call(env, "get", f"/leagues/{lid}/chat", "ben").json()
    assert got["ok"] and [m["text"] for m in got["messages"]] == ["Good luck all"] and got["unread"] == 1 and got["can_send"]
    mid = got["messages"][0]["id"]
    assert call(env, "get", f"/leagues/{lid}/chat?since={got['latest']}", "ben").json()["unchanged"] is True
    assert call(env, "post", f"/leagues/{lid}/chat/read", "ben", json={"up_to": mid}).json()["last_read"] == mid
    assert call(env, "post", f"/leagues/{lid}/chat/{mid}/report", "ben", json={"reason": "spam"}).json()["reported"]
    assert call(env, "get", f"/leagues/{lid}/chat", "ben").json()["messages"] == []
    assert call(env, "post", f"/leagues/{lid}/chat/{mid}/block", "cy").json()["blocked"]
    listed = call(env, "get", "/chat/blocks", "cy").json()["blocks"]
    assert call(env, "post", f"/chat/blocks/{listed[0]['id']}/remove", "cy").json()["unblocked"]
    assert call(env, "post", "/chat/prefs", "cy", json={"off": True}).json()["off"] is True
    assert call(env, "post", f"/leagues/{lid}/chat/prefs", "ann", json={"off": True}).json()["off"] is True
    assert call(env, "post", f"/leagues/{lid}/chat/prefs", "ann", json={"off": "x"}).status_code == 422
    host = env.store.get(lid)["host_user_id"]
    assert call(env, "post", f"/leagues/{lid}/chat/{mid}/delete", host).json()["ok"] is True or host == "ann"
    assert call(env, "post", f"/leagues/{lid}/chat/{mid}/delete", "ann").json()["ok"]
    assert call(env, "post", f"/leagues/{lid}/chat/mute", "ann", json={"team_id": "1"}).json()["reason"] in ("not_commissioner", "not_active_member")


def test_strangers_through_the_routes_get_the_answer_of_a_league_that_does_not_exist():
    env, lid = started_friends()
    for u in ("ann", "zed"):
        call(env, "post", "/chat/terms/accept", u, json={"version": chat.TERMS_VERSION, "birth_month": 1, "birth_year": 1990})
    nowhere = "99999999-9999-4999-8999-999999999999"
    for method, tail, body in (("get", "", None), ("post", "", {"text": "x", "command_id": "stranger-cmd-1"}), ("post", "/read", {"up_to": 1}),
                               ("post", "/prefs", {"off": True}), ("post", "/mute", {"team_id": "1"}), ("post", "/1/delete", None),
                               ("post", "/1/report", {"reason": "spam"}), ("post", "/1/block", None)):
        kw = {"json": body} if body is not None else {}
        a = call(env, method, f"/leagues/{lid}/chat{tail}", "zed", **kw).json()
        b = call(env, method, f"/leagues/{nowhere}/chat{tail}", "zed", **kw).json()
        assert a == b and a["reason"] == "league_not_found", (method, tail)


def test_a_missing_chat_table_hides_the_feature_with_a_plain_answer():
    env, lid = started_friends()
    env.league.missing.update({CHAT_MESSAGES, CHAT_PREFS})
    out = call(env, "get", f"/leagues/{lid}/chat", "ann").json()
    assert out["ok"] is False and out["reason"] == "chat_unavailable"
    assert call(env, "get", f"/leagues/{lid}", "ann").status_code == 200


# ------------------------------------------------------------------ polls: gone, late commits; the commissioner; races; founders' line


def raw_row(backend, mid, user="ann", tid="2", body="late"):
    backend.tables.setdefault(CHAT_MESSAGES, []).append({"id": mid, "league_id": LID, "user_id": user, "tid": tid, "team_name": "Ann FC", "command_id": f"raw-{mid:08d}",
                                                          "body": body, "created_at": "2027-03-01T12:00:00Z", "deleted_at": None, "deleted_by": None,
                                                          "review": None, "purged_at": None})


def test_a_poll_says_which_messages_it_already_showed_must_go():
    backend, store = ready()
    ids = [say(store, "ann", f"m{i}", at(i * 3))["message"]["id"] for i in range(5)]
    first = page(store, "ben")
    assert first["gone"] == []
    # deleted by its author
    chat.delete_message(store, LID, "ann", ids[0], at(30))
    poll = page(store, "ben", since=first["latest"])
    assert poll["unchanged"] is True and poll["messages"] == [] and poll["gone"] == [ids[0]]
    # hidden by three reporters, for everyone
    for who in ("ben", "cy", "dee"):
        chat.report(store, LID, who, ids[1], "spam", at(31))
    assert page(store, "host", since=first["latest"])["gone"] == [ids[0], ids[1]]
    # one reporter alone: gone for that reporter only
    chat.report(store, LID, "host", ids[2], "spam", at(32))
    assert ids[2] in page(store, "host", since=first["latest"])["gone"] and ids[2] not in page(store, "ann", since=first["latest"])["gone"]
    # a block made after the message was shown
    mine = say(store, "cy", "from cy", at(40))["message"]["id"]
    latest = page(store, "ann")["latest"]
    chat.block(store, LID, "ann", mine, at(41))
    assert mine in page(store, "ann", since=latest)["gone"] and mine not in page(store, "host", since=latest)["gone"]
    assert mine not in page(store, "cy", since=latest)["gone"]  # cy's own words never go from cy's screen


def test_gone_is_on_every_read_and_only_looks_at_the_newest_fifty():
    backend, store = ready()
    for i in range(1, 56):
        raw_row(backend, i, body=f"m{i}")
    chat.delete_message(store, LID, "ann", 1, T0)  # outside the newest 50
    chat.delete_message(store, LID, "ann", 55, T0)
    chat.delete_message(store, LID, "ann", 6, T0)
    out = page(store, "ben")
    assert out["gone"] == [6, 55] and "recent" not in out
    assert page(store, "ben", before=40)["gone"] == [6, 55]
    assert page(store, "ben", since=50)["gone"] == [6, 55]


def test_a_message_that_commits_late_with_a_lower_id_is_not_missed_by_a_poll():
    backend, store = ready()
    for i in (1, 2, 3):
        raw_row(backend, i, body=f"m{i}")
    seen = page(store, "ben")
    assert seen["latest"] == 3
    raw_row(backend, 5, body="five")  # committed first
    first_poll = page(store, "ben", since=3)
    assert [m["text"] for m in first_poll["messages"]] == ["five"] and first_poll["latest"] == 5
    raw_row(backend, 4, body="four")  # id 4 was taken before 5 but committed after the client read up to 5
    poll = page(store, "ben", since=5)
    assert poll["unchanged"] is True and poll["messages"] == []  # nothing newer than 5 ...
    assert [m["text"] for m in poll["recent"]] == ["m1", "m2", "m3", "four", "five"]  # ... but the tail has it, oldest first, to merge by id


def test_polls_read_a_constant_number_of_times_calm_or_not():
    counts = []
    for members, messages in ((2, 3), (30, 90)):
        people = tuple((f"u{i}", f"Team {i} FC") for i in range(members))
        backend, store = ready(*[p for p, _ in people], people=people, host="u0")
        for i in range(messages):
            raw_row(backend, i + 1, user=f"u{i % members}", tid=str(i % members + 1))
        latest = page(store, "u1")["latest"]
        probe = count_reads(backend)
        calm = page(store, "u1", since=latest)
        calm_n, probe.n = probe.n, 0
        raw_row(backend, messages + 1, user="u0", tid="1")
        busy = page(store, "u1", since=latest)
        counts.append((calm_n, probe.n))
        probe.stop()
        assert calm["unchanged"] and len(busy["messages"]) == 1
    assert counts[0] == counts[1] and counts[0][0] < counts[0][1]


def test_the_commissioner_still_sees_people_who_blocked_them_and_can_delete_and_mute_them():
    backend, store = ready()
    mid = say(store, "host", "from the commissioner", at(0))["message"]["id"]
    abuse = say(store, "ben", "abuse", at(0))["message"]["id"]
    assert chat.block(store, LID, "ben", mid, T0)["ok"]  # ben blocked the commissioner
    assert texts(page(store, "ben")) == ["abuse"]  # ben no longer sees the commissioner's words
    assert texts(page(store, "host")) == ["from the commissioner", "abuse"]  # the commissioner still sees ben's
    assert texts(page(store, "ann")) == ["from the commissioner", "abuse"]
    assert abuse not in page(store, "host", since=1)["gone"]
    assert chat.delete_message(store, LID, "host", abuse, at(5))["ok"]
    assert chat.mute(store, LID, "host", {"team_id": "3"}, at(5))["muted"] is True
    # what the commissioner blocked themselves stays hidden from them
    assert chat.block(store, LID, "host", say(store, "cy", "from cy", at(9))["message"]["id"], at(9))["ok"]
    assert "from cy" not in texts(page(store, "host")) and "from cy" in texts(page(store, "ann"))
    assert chat.hidden_users(store, "host", commissioner=True) == {"cy"} and chat.hidden_users(store, "host") == {"cy", "ben"}


def test_a_ranked_leagues_host_is_not_a_commissioner_for_blocks(monkeypatch):
    monkeypatch.setitem(chat.KIND_ON, "ranked", True)
    backend, store = ready(variant="public")
    mid = say(store, "host", "hello", at(0))["message"]["id"]
    chat.block(store, LID, "ben", mid, T0)
    assert texts(page(store, "host")) == ["hello"] and texts(page(store, "ben")) == []
    say(store, "ben", "from ben", at(5))
    assert "from ben" not in texts(page(store, "host"))


def test_the_loser_of_a_same_command_race_gets_the_stored_message_not_slow_down(monkeypatch):
    backend, store = ready("ann")
    real = chat._take_slot

    def other_process_wins(st, user, now):
        monkeypatch.setattr(chat, "_take_slot", real)
        chat.send(LeagueStore(backend), LID, user, {"text": "hello", "command_id": "race-cmd-0001"}, now)  # the winner stores it first
        return real(st, user, now)  # ... so this one is judged against the winner's row and gets slow_down from the rate limit

    monkeypatch.setattr(chat, "_take_slot", other_process_wins)
    out = chat.send(store, LID, "ann", {"text": "hello", "command_id": "race-cmd-0001"}, T0)
    assert out["ok"] and out["duplicate"] is True and out["message"]["text"] == "hello" and len(rows_of(backend)) == 1


def test_many_same_command_sends_at_once_all_answer_the_one_message():
    backend, store = ready("ann")
    stores, gate, out = [LeagueStore(backend) for _ in range(10)], threading.Barrier(10), []

    def go(s):
        gate.wait()
        out.append(chat.send(s, LID, "ann", {"text": "same", "command_id": "same-cmd-race"}, T0))

    ts = [threading.Thread(target=go, args=(s,)) for s in stores]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert len(rows_of(backend)) == 1 and all(o["ok"] for o in out), [o["reason"] for o in out]
    assert len({o["message"]["id"] for o in out}) == 1


def test_the_worker_prints_one_line_of_report_counts_with_chat_on_only(monkeypatch):
    backend, store = ready()
    a, b = say(store, "ann", "one", at(0))["message"]["id"], say(store, "ben", "two", at(0))["message"]["id"]
    c = say(store, "cy", "three", at(0))["message"]["id"]
    chat.report(store, LID, "ben", a, "spam", at(0))
    chat.report(store, LID, "cy", a, "spam", at(3600))
    chat.report(store, LID, "ann", b, "hate", at(7200))
    chat.report(store, LID, "ann", c, "hate", at(10))
    modchat.decide(store, c, "keep", at(20))  # decided: not waiting
    env, late = {"SIM_FRIEND_SHARED_ENABLED": "1"}, T0 + timedelta(hours=30)
    out = io.StringIO()
    league_worker.main([], environ=env, store=store, now=lambda: late, out=out, pool_loader=lambda s: None)
    assert json.loads(out.getvalue())["chat_reports"] == {"open": 3, "oldest_hours": 30.0}
    modchat.decide(store, a, "remove", late)
    assert chat.open_reports(store, late) == {"open": 1, "oldest_hours": 28.0}
    assert chat.open_reports(LeagueStore(InMemoryLeagueBackend()), late) == {"open": 0, "oldest_hours": 0.0}
    monkeypatch.delenv(chat.ENV_FLAG)
    out = io.StringIO()
    league_worker.main([], environ=env, store=store, now=lambda: late, out=out, pool_loader=lambda s: None)
    assert "chat_reports" not in json.loads(out.getvalue())


def test_the_api_doc_says_a_report_is_handled_within_24_hours():
    doc = Path(__file__).resolve().parents[1].joinpath("docs", "fantasy-sim-api.md").read_text()
    assert "within 24 hours" in doc and "chat_reports" in doc and "`gone`" in doc


# ------------------------------------------------------------------ reads: how many, and the same answers for people who may not chat


def counted(backend):
    """Wrap the backend so every table call is listed (thread safe enough for a list append)."""

    calls: list[tuple[str, str]] = []
    for name in ("select", "insert", "update", "delete"):
        original = getattr(backend, name)

        def wrapper(table, *a, _o=original, _n=name, **kw):
            calls.append((_n, table))
            return _o(table, *a, **kw)

        setattr(backend, name, wrapper)
    return calls


_fills = [0]


def fill(backend, count, *, user="ann", tid="2", team="Ann FC"):
    for _ in range(count):
        _fills[0] += 1
        i = _fills[0]
        ok, err = backend.insert(CHAT_MESSAGES, {"league_id": LID, "user_id": user, "tid": tid, "team_name": team, "command_id": f"fill-{user}-{i:05d}",
                                                  "body": f"note {i}", "created_at": "2027-03-01T11:00:00Z", "deleted_at": None, "deleted_by": None,
                                                  "review": None, "purged_at": None})
        assert ok, err


def test_a_chat_read_asks_the_store_a_fixed_number_of_times_however_long_the_chat_is():
    backend, store = ready()
    calls = counted(backend)
    counts = []
    for size in (0, 3, 120):
        fill(backend, size)
        del calls[:]
        read = page(store, "host")
        assert read["ok"] and len(read["messages"]) == min(30, size) or size == 0
        counts.append(len(calls))
        assert [c for c in calls if c[0] != "select"] == []
        assert sum(1 for c in calls if c == ("select", "sim_leagues")) == 1  # the league is read once
        assert sum(1 for c in calls if c == ("select", "sim_league_members")) == 1
        assert sum(1 for c in calls if c == ("select", CHAT_MESSAGES)) == 2  # the page is the top of the window (one read), and what is unread
    assert max(counts) <= 13 and counts[1] == counts[2]


def test_unread_counts_stay_exact_with_the_reads_side_by_side():
    backend, store = ready()
    fill(backend, 120)
    assert (page(store, "host")["unread"], page(store, "host")["unread_more"]) == (99, True)
    chat.mark_read(store, LID, "host", 100, T0)
    read = page(store, "host")
    assert (read["unread"], read["unread_more"]) == (20, False)
    fill(backend, 2, user="host", tid="1", team="Host FC")
    chat.mark_read(store, LID, "host", 122, T0)
    assert page(store, "host")["unread"] == 0  # a person's own messages are never unread


def test_a_send_reads_the_person_and_the_league_side_by_side_and_still_reads_the_row_it_wrote():
    backend, store = ready()
    calls = counted(backend)
    out = say(store, "ann", "hello there")
    assert out["ok"] and out["message"]["text"] == "hello there"
    assert sum(1 for c in calls if c == ("select", CHAT_MESSAGES)) == 2  # the retry check, then the row with the number the database gave it
    assert len(calls) <= 13


def test_people_who_may_not_chat_get_exactly_the_same_answers():
    backend, store = ready()
    store.set_member(LID, "dee", {"status": "removed"})
    chat.mute(store, LID, "host", {"team_id": "3"}, T0)  # ben
    backend.update("sim_age_checks", filters={"user_id": "cy"}, values={"result": "under_13"})
    gone = {"ok": False, "reason": "league_not_found", "message": "League not found."}
    assert page(store, "stranger") == gone and say(store, "stranger", "hi") == gone
    assert page(store, "dee") == gone and say(store, "dee", "hi") == gone
    under = {"ok": False, "reason": "under_13", "message": chat.MESSAGES["under_13"]}
    assert page(store, "cy") == under and say(store, "cy", "hi") == under
    assert chat.read(store, "not-a-league", "ann") == gone
    muted = page(store, "ben")
    assert muted["ok"] and muted["muted"] is True and muted["can_send"] is False
    assert say(store, "ben", "hi") == {"ok": False, "reason": "muted", "message": chat.MESSAGES["muted"]}
    assert rows_of(backend) == []  # none of them wrote anything


def test_a_block_hides_both_ways_and_chat_off_and_terms_still_refuse():
    backend, store = ready("host", "ann", "ben")
    one = say(store, "ann", "from ann")["message"]["id"]
    two = say(store, "ben", "from ben", at(5))["message"]["id"]
    assert chat.block(store, LID, "host", one, T0)["ok"]
    assert texts(page(store, "host")) == ["from ben"] and texts(page(store, "ann")) == ["from ann", "from ben"]
    assert chat.blocks(store, "ann") is not None and two
    fresh = page(store, "cy")  # never accepted the terms
    assert fresh["reason"] == "terms_needed" and fresh["terms"]["version"] == chat.TERMS_VERSION and "messages" not in fresh
    chat.set_off_everywhere(store, "ben", True, T0)
    off = page(store, "ben")
    assert off["ok"] and off["off"] is True and off["messages"] == [] and off["unread"] == 0
    assert say(store, "ben", "later", at(60))["reason"] == "chat_off"


def test_the_read_says_the_league_name_status_and_who_the_commissioner_is():
    backend, store = ready()
    # Changed with the one-colour crest: the answer also carries your own team (id and name) so the header crest has the colour the team has everywhere.
    host_team = next(m for m in store.members([LID])[LID] if m["user_id"] == "host")
    assert page(store, "host")["league"] == {"name": "Chat League", "status": "playing", "commissioner": True, "team_id": str(host_team["tid"]), "team_name": host_team["team_name"]}
    assert page(store, "ann")["league"]["commissioner"] is False


def test_reads_run_side_by_side_in_order_and_fail_like_one_after_another():
    from modules.sim import league_store as ls

    assert ls.together() == [] and ls.together(lambda: 1) == [1]
    assert ls.together(lambda: (time.sleep(0.05), "slow")[1], lambda: "fast") == ["slow", "fast"]
    assert ls.together(lambda: ls.together(lambda: 1, lambda: 2), lambda: 3) == [[1, 2], 3]  # inside a read it is plain serial: no pool waits on itself
    done = []

    def late():
        time.sleep(0.05)
        done.append("late")
        return "late"

    def boom(n):
        def run():
            raise ValueError(n)

        return run

    with pytest.raises(ValueError, match="first"):
        ls.together(boom("first"), late, boom("second"))
    assert done == ["late"]  # the others finished first, and the failure raised is the first one given
