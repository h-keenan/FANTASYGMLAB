"""Usernames (USERNAMES_ENABLED): choosing and changing, the database races, rate limits, reports, where the name is shown, account deletion."""

from __future__ import annotations

import json
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from test_sim_daily import ATTEMPTS, TAKEOVER_DAY, Rig, _attempt
from test_sim_gauntlet import _finished, at
from test_sim_league_ranks import LIVE, put_result
from test_sim_leagues import MONDAY, START, hdr, loader, make_client, new_league

from modules.sim import league_core as core
from modules.sim import league_moderation
from modules.sim import league_results as results
from modules.sim import username_rules as rules
from modules.sim import usernames as un
from modules.sim.league_store import USERNAME_LIMITS, USERNAME_REPORTS, USERNAMES, InMemoryLeagueBackend, LeagueStore
from modules.sim.store import SimStoreError

T0 = datetime(2027, 3, 1, 12, 0, tzinfo=timezone.utc)
DASH = chr(0x2014)
HOST_WORD = "ho" + "st"


@pytest.fixture(autouse=True)
def _on(monkeypatch):
    monkeypatch.setenv(un.ENV_FLAG, "1")


def fresh(**kw):
    backend = InMemoryLeagueBackend(**kw)
    return backend, LeagueStore(backend)


def row_of(backend, name):
    return next((r for r in backend.tables.get(USERNAMES, []) if r["folded"] == name.lower()), None)


def pick(store, user, name, now=T0):
    out = un.set_username(store, user, name, now)
    assert out["ok"], out
    return out


# ------------------------------------------------------------------ choosing and changing


def test_first_choice_keeps_capitals_and_is_read_back_with_an_at_sign_and_no_ids():
    backend, store = fresh()
    assert un.view_me(store, "ann", T0)["needs_username"] is True
    out = pick(store, "ann", "Mike_T")
    assert out["username"] == "Mike_T" and out["handle"] == "@Mike_T" and out["needs_username"] is False and out["hidden"] is False
    assert row_of(backend, "mike_t")["status"] == "active"
    assert "ann" not in json.dumps(out)


def test_the_same_name_in_other_capitals_is_taken_and_never_says_by_whom():
    backend, store = fresh()
    pick(store, "ann", "Mike_T")
    out = un.set_username(store, "ben", "mIKE_t", T0)
    assert out["reason"] == "taken" and out["message"] == "That name is taken." and not (set(out) & {"user", "user_id", "owner", "by"})
    assert "ann" not in json.dumps(out) and row_of(backend, "mike_t")["user_id"] == "ann"
    assert un.check(store, "ben", "MIKE_T", T0)["reason"] == "taken"


def test_a_name_that_is_not_yours_to_take_is_refused_before_storage_is_asked():
    backend, store = fresh()
    for name in ("admin", "adm1n", "fantasy_desk", "fuck_you"):
        assert un.set_username(store, "ann", name, T0)["reason"] == "not_allowed"
    assert un.set_username(store, "ann", "ab", T0)["reason"] == "too_short"
    assert not backend.tables.get(USERNAMES)


def test_setting_your_own_name_again_changes_nothing_and_only_the_capitals_are_free_to_change_at_any_time():
    backend, store = fresh()
    pick(store, "ann", "mike_t")
    assert un.set_username(store, "ann", "mike_t", T0)["reason"] == "unchanged"
    later = T0 + timedelta(days=200)
    out = un.set_username(store, "ann", "Mike_T", later)
    assert out["username"] == "Mike_T" and row_of(backend, "mike_t")["changed_at"] is None
    assert [r["folded"] for r in backend.tables[USERNAMES]] == ["mike_t"]  # no reservation made


def test_a_first_choice_can_be_corrected_free_within_24_hours_three_times_and_it_does_not_start_the_30_day_wait():
    backend, store = fresh()
    first = pick(store, "ann", "ann_one")
    assert first["free_correction_until"] == "2027-03-02T12:00:00Z"
    for i, name in enumerate(("ann_two", "ann_three", "ann_four")):
        out = pick(store, "ann", name, T0 + timedelta(hours=1 + i))
        assert out["can_change_at"] is None and out["username"] == name
    assert row_of(backend, "ann_four")["changed_at"] is None
    four = un.set_username(store, "ann", "ann_five", T0 + timedelta(hours=5))  # the free ones are used: a real change, allowed once
    assert four["ok"] and four["can_change_at"] == "2027-03-31T17:00:00Z"
    assert un.set_username(store, "ann", "ann_six", T0 + timedelta(days=2))["reason"] == "too_soon"


def test_after_24_hours_the_first_change_is_allowed_then_once_every_30_days_to_the_second():
    backend, store = fresh()
    pick(store, "ann", "first_one")
    t1 = T0 + timedelta(hours=25)
    out = pick(store, "ann", "second_one", t1)
    assert out["free_correction_until"] is None and out["can_change_at"] == "2027-04-01T13:00:00Z"
    soon = un.set_username(store, "ann", "third_one", t1 + timedelta(days=29, hours=23, minutes=59, seconds=59))
    assert soon["reason"] == "too_soon" and soon["can_change_at"] == "2027-04-01T13:00:00Z" and un.view_me(store, "ann", t1)["username"] == "second_one"
    assert un.set_username(store, "ann", "third_one", t1 + timedelta(days=30))["ok"]


def test_times_are_utc_whatever_zone_the_clock_is_in():
    backend, store = fresh()
    plus14, minus12 = timezone(timedelta(hours=14)), timezone(timedelta(hours=-12))
    pick(store, "ann", "zone_one", T0.astimezone(plus14))
    out = pick(store, "ann", "zone_two", (T0 + timedelta(hours=25)).astimezone(minus12))
    assert out["can_change_at"] == "2027-04-01T13:00:00Z"
    edge = T0 + timedelta(hours=25, days=30)
    assert un.set_username(store, "ann", "zone_three", (edge - timedelta(seconds=1)).astimezone(plus14))["reason"] == "too_soon"
    assert un.set_username(store, "ann", "zone_three", edge.astimezone(minus12))["ok"]
    assert all(str(r.get(k) or "Z").endswith("Z") for r in backend.tables[USERNAMES] for k in ("chosen_at", "changed_at", "reserved_until", "updated_at"))


def test_the_old_name_stays_reserved_90_days_for_its_owner_only_and_the_owner_can_take_it_back():
    backend, store = fresh()
    pick(store, "ann", "old_name")
    pick(store, "ann", "new_name", T0 + timedelta(hours=30))
    held = row_of(backend, "old_name")
    assert held["status"] == "reserved" and held["user_id"] is None and held["display"] is None and held["reserved_for"] == "ann"
    assert held["reserved_until"] == "2027-05-31T18:00:00Z"
    assert un.set_username(store, "ben", "old_name", T0 + timedelta(days=60))["reason"] == "taken"
    assert un.check(store, "ben", "old_name", T0 + timedelta(days=60))["reason"] == "taken"
    assert un.check(store, "ann", "old_name", T0 + timedelta(days=40))["available"] is True
    assert un.set_username(store, "ann", "old_name", T0 + timedelta(days=10))["reason"] == "too_soon"  # taking it back is a change like any other
    back = un.set_username(store, "ann", "Old_Name", T0 + timedelta(days=40))
    assert back["ok"] and back["username"] == "Old_Name"
    assert row_of(backend, "new_name")["status"] == "reserved" and row_of(backend, "old_name")["status"] == "active"
    assert sum(1 for r in backend.tables[USERNAMES] if r["status"] == "active") == 1


def test_after_90_days_anybody_can_have_the_old_name():
    backend, store = fresh()
    pick(store, "ann", "old_name")
    pick(store, "ann", "new_name", T0 + timedelta(hours=30))
    until = T0 + timedelta(hours=30, days=90)
    assert un.set_username(store, "ben", "old_name", until - timedelta(seconds=1))["reason"] == "taken"
    assert un.check(store, "ben", "old_name", until)["available"] is True
    out = un.set_username(store, "ben", "Old_Name", until)
    assert out["ok"] and row_of(backend, "old_name")["user_id"] == "ben" and row_of(backend, "old_name")["reserved_for"] is None


def test_losing_the_new_name_keeps_the_old_one_and_a_name_that_is_reserved_by_the_rules_is_never_stored():
    backend, store = fresh()
    pick(store, "ann", "ann_one")
    pick(store, "ben", "ben_one")
    out = un.set_username(store, "ann", "ben_one", T0 + timedelta(hours=30))
    assert out["reason"] == "taken"
    assert row_of(backend, "ann_one")["status"] == "active" and row_of(backend, "ann_one")["user_id"] == "ann"
    assert un.view_me(store, "ann", T0)["username"] == "ann_one"


# ------------------------------------------------------------------ races (the database decides)


def _race(fn, count):
    gate = threading.Barrier(count)
    out = [None] * count

    def run(i):
        gate.wait()
        out[i] = fn(i)

    threads = [threading.Thread(target=run, args=(i,)) for i in range(count)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    return out


def test_two_people_choosing_one_name_at_once_exactly_one_gets_it():
    for round_ in range(25):
        backend, store = fresh()
        name = f"Race_{round_}"
        got = _race(lambda i: un.set_username(LeagueStore(backend), f"user{i}", name if i % 2 else name.upper(), T0), 6)
        assert sum(1 for g in got if g["ok"]) == 1, got
        assert [g["reason"] for g in got if not g["ok"]] == ["taken"] * 5
        assert sum(1 for r in backend.tables[USERNAMES] if r["status"] == "active") == 1


def test_one_person_sending_two_names_at_once_ends_with_exactly_one_name():
    for round_ in range(25):
        backend, store = fresh()
        got = _race(lambda i: un.set_username(LeagueStore(backend), "ann", f"twin_{i}", T0), 2)
        assert any(g["ok"] for g in got)
        assert [r["user_id"] for r in backend.tables[USERNAMES] if r["status"] == "active"] == ["ann"]


def test_a_reserved_name_goes_to_its_owner_even_when_a_stranger_asks_in_the_same_instant():
    for round_ in range(25):
        backend, store = fresh()
        pick(store, "ann", "old_name")
        pick(store, "ann", "new_name", T0 + timedelta(hours=30))
        later = T0 + timedelta(days=45)
        got = _race(lambda i: un.set_username(LeagueStore(backend), "ann" if i == 0 else f"stranger{i}", "old_name", later), 4)
        assert got[0]["ok"] and not any(g["ok"] for g in got[1:])
        assert row_of(backend, "old_name")["user_id"] == "ann"


def test_an_expired_reservation_goes_to_exactly_one_of_several_people_asking_at_once():
    for round_ in range(25):
        backend, store = fresh()
        pick(store, "ann", "old_name")
        pick(store, "ann", "new_name", T0 + timedelta(hours=30))
        later = T0 + timedelta(days=200)
        got = _race(lambda i: un.set_username(LeagueStore(backend), f"person{i}", "old_name", later), 6)
        assert sum(1 for g in got if g["ok"]) == 1, got
        assert sum(1 for r in backend.tables[USERNAMES] if r["folded"] == "old_name") == 1


def test_a_deleted_accounts_name_cannot_be_claimed_by_a_race_either():
    backend, store = fresh()
    pick(store, "ann", "gone_name")
    un.on_account_deleted(store, "ann", T0 + timedelta(days=1))
    got = _race(lambda i: un.set_username(LeagueStore(backend), f"person{i}", "gone_name", T0 + timedelta(days=30)), 5)
    assert not any(g["ok"] for g in got)


# ------------------------------------------------------------------ rate limit


def test_checks_are_limited_per_person_per_minute_and_the_count_is_shared_between_api_processes():
    backend, store = fresh()
    other_process = LeagueStore(backend)
    oks = 0
    for i in range(80):
        s = store if i % 2 else other_process
        out = un.check(s, "ann", f"Typer_{i}z", T0)
        oks += 1 if out["ok"] else 0
        if not out["ok"]:
            assert out["reason"] == "rate_limited" and out["available"] is False
    assert oks == 60
    assert un.check(store, "ben", "free_name", T0)["ok"]  # somebody else is not held back
    assert un.check(store, "ann", "next_minute", T0 + timedelta(seconds=61))["ok"]


def test_the_limit_holds_when_many_requests_arrive_together():
    backend, store = fresh()
    got = _race(lambda i: un.check(LeagueStore(backend), "ann", f"burst_{i}", T0), 90)
    assert sum(1 for g in got if g["ok"]) == 60
    slots = sorted(r["n"] for r in backend.tables[USERNAME_LIMITS] if r["scope"] == "check")
    assert slots == sorted(set(slots))  # every slot handed out once


def test_a_day_has_a_limit_too(monkeypatch):
    monkeypatch.setattr(un, "CHECK_LIMITS", (("check", 60, 60), ("check_day", 86400, 100)))
    backend, store = fresh()
    for minute in range(2):
        for i in range(60 if minute == 0 else 40):
            assert un.check(store, "ann", f"try_{minute}_{i}", T0 + timedelta(minutes=minute))["ok"]
    assert un.check(store, "ann", "one_more", T0 + timedelta(minutes=3))["reason"] == "rate_limited"


def test_typing_in_the_popup_can_never_use_up_the_tries_to_save_and_each_action_has_its_own_limit():
    backend, store = fresh()
    for i in range(60):
        assert un.check(store, "ann", f"typing_{i}", T0)["ok"]
    assert un.check(store, "ann", "typing_x", T0)["reason"] == "rate_limited"
    assert un.suggestions(store, "ann", T0)["ok"]  # asking for ideas has its own count
    assert pick(store, "ann", "Saved_Fine")["username"] == "Saved_Fine"
    backend, store = fresh()
    for _ in range(20):
        assert un.suggestions(store, "ann", T0)["ok"]
    assert un.suggestions(store, "ann", T0)["reason"] == "rate_limited" and un.check(store, "ann", "still_free", T0)["ok"]
    for _ in range(10):
        un.set_username(store, "ann", "ab", T0)
    assert un.set_username(store, "ann", "Saved_Late", T0)["reason"] == "rate_limited"
    assert un.check(store, "ann", "check_ok", T0)["ok"] and un.set_username(store, "ann", "Saved_Late", T0 + timedelta(seconds=61))["ok"]


def test_reports_are_limited_too():
    backend, store = fresh()
    for i in range(12):
        pick(store, f"u{i}", f"target_{i}")
    out = [un.report(store, "ann", f"u{i}", "spam", T0)["reason"] for i in range(12)]
    assert out[:10] == [""] * 10 and out[10:] == ["rate_limited"] * 2


def test_a_missing_limits_table_answers_unavailable_and_never_lets_it_through():
    backend, store = fresh(missing=[USERNAME_LIMITS])
    with pytest.raises(SimStoreError):
        un.check(store, "ann", "some_name", T0)


# ------------------------------------------------------------------ check and suggestions


def test_check_answers_available_or_a_plain_reason():
    backend, store = fresh()
    assert un.check(store, "ann", "Free_Name", T0) == {"ok": True, "reason": "", "available": True, "username": "Free_Name"}
    bad = un.check(store, "ann", "no good", T0)
    assert bad["available"] is False and bad["reason"] == "bad_characters" and bad["message"] == "Use only letters, numbers and underscores."
    pick(store, "ben", "taken_one")
    taken = un.check(store, "ann", "Taken_One", T0)
    assert taken["reason"] == "taken" and taken["available"] is False and "ben" not in json.dumps(taken)
    assert un.check(store, "ben", "taken_one", T0)["reason"] == "unchanged"


def test_a_taken_answer_carries_up_to_three_free_alternatives_in_one_read():
    backend, store = fresh()
    pick(store, "ben", "taken_one")
    reads = []
    real = backend.select
    backend.select = lambda table, **kw: (reads.append(table), real(table, **kw))[1]
    out = un.check(store, "ann", "taken_one", T0)
    alts = out["suggestions"]
    assert 1 <= len(alts) <= 3 and all(rules.validate(a) == (a, "") and a == a.lower() and len(a) <= 15 for a in alts)
    assert reads.count(USERNAMES) == 2  # the name itself, then every alternative together


def test_suggestions_skip_taken_and_reserved_names_and_are_neutral_word_pairs():
    backend, store = fresh()
    first = un.suggestions(store, "ann", T0)["suggestions"]
    assert len(first) == 3 and len(set(first)) == 3
    for n in first:
        a, b = n.split("_")
        assert a in rules.ADJECTIVES and b in rules.NOUNS
    # every name any suggestion could be is taken or reserved: nothing is offered
    for a in rules.ADJECTIVES:
        for n in rules.NOUNS:
            backend.tables.setdefault(USERNAMES, []).append({"folded": f"{a}_{n}", "status": "reserved", "user_id": None, "display": None, "reserved_for": None,
                                                              "reserved_until": "2030-01-01T00:00:00Z"})
    assert un.suggestions(store, "ann", T0)["suggestions"] == []


# ------------------------------------------------------------------ reports and moderation


def test_one_reporter_hides_a_name_for_themselves_only_and_three_hide_it_for_everybody():
    backend, store = fresh()
    pick(store, "owner", "Odd_Name")
    for u in ("r1", "r2", "viewer"):
        pass
    assert un.report(store, "r1", "owner", "offensive", T0)["ok"]
    assert un.lookup(store, "r1", ["owner"]) == {"owner": "Player"}
    assert un.lookup(store, "viewer", ["owner"]) == {"owner": "Odd_Name"}
    assert un.report(store, "r1", "owner", "offensive", T0)["ok"]  # the same person again counts once
    assert un.report(store, "r2", "owner", "hate", T0 + timedelta(seconds=1))["ok"]
    assert un.lookup(store, "viewer", ["owner"]) == {"owner": "Odd_Name"}
    assert un.report(store, "r3", "owner", "spam", T0 + timedelta(seconds=2))["ok"]
    assert un.lookup(store, "viewer", ["owner"]) == {"owner": "Player"}
    assert un.lookup(store, "owner", ["owner"]) == {"owner": "Odd_Name"}  # the owner still reads their own name
    assert "Odd_Name" not in json.dumps(un.lookup(store, "viewer", ["owner"]))


def test_reporting_needs_a_reason_a_real_other_person_and_never_reveals_anything():
    backend, store = fresh()
    pick(store, "owner", "Odd_Name")
    with pytest.raises(ValueError):
        un.report(store, "r1", "owner", "because", T0)
    assert un.report(store, "owner", "owner", "spam", T0)["reason"] == "not_reportable"
    assert un.report(store, "r1", "nobody", "spam", T0)["reason"] == "not_reportable"
    assert un.report(store, "r1", None, "spam", T0)["reason"] == "not_found"


def test_a_hidden_name_must_be_changed_by_its_owner_outside_the_30_day_limit_and_is_not_kept_for_them():
    backend, store = fresh()
    pick(store, "owner", "Odd_Name")
    pick(store, "owner", "Second_Name", T0 + timedelta(hours=30))  # the 30 day wait is now running
    for i in range(3):
        un.report(store, f"r{i}", "owner", "offensive", T0 + timedelta(hours=31))
    me = un.view_me(store, "owner", T0 + timedelta(hours=32))
    assert me["hidden"] is True and me["needs_username"] is True and me["can_change"] is True and me["can_change_at"] is None
    assert un.needs_username({"id": "owner"}, store) is True
    out = un.set_username(store, "owner", "Third_Name", T0 + timedelta(hours=33))
    assert out["ok"] and out["hidden"] is False
    gone = row_of(backend, "second_name")
    assert gone["status"] == "reserved" and gone["reserved_for"] is None  # nobody can take a hidden name back
    assert not [r for r in backend.tables.get(USERNAME_REPORTS, []) if r["folded"] == "second_name"]
    assert un.set_username(store, "owner", "Fourth_Name", T0 + timedelta(hours=34))["reason"] == "too_soon"  # the clock is still the old one


def test_founders_list_hide_and_keep_and_a_kept_name_is_never_hidden_by_reports():
    backend, store = fresh()
    pick(store, "owner", "Odd_Name")
    pick(store, "pal", "Pal_Name")
    un.report(store, "r1", "owner", "spam", T0)
    un.report(store, "r2", "owner", "hate", T0)
    out = []

    class Out:
        def write(self, text):
            out.append(text)

        def flush(self):
            pass

    assert league_moderation.main(["username", "list"], store=store, out=Out()) == 0
    text = "".join(out)
    assert "@Odd_Name" in text and "2 reports" in text and "hate, spam" in text and "owner" not in text.replace("Odd_Name", "")
    assert un.lookup(store, "viewer", ["owner"]) == {"owner": "Odd_Name"}
    assert league_moderation.main(["username", "hide", "@odd_name"], store=store, out=Out()) == 0
    assert un.lookup(store, "viewer", ["owner", "pal"]) == {"owner": "Player", "pal": "Pal_Name"}
    assert league_moderation.main(["username", "keep", "Odd_Name"], store=store, out=Out()) == 0
    assert un.lookup(store, "viewer", ["owner"]) == {"owner": "Odd_Name"}
    for u in ("r3", "r4", "r5"):
        un.report(store, u, "owner", "spam", T0)
    assert un.lookup(store, "viewer", ["owner"]) == {"owner": "Odd_Name"}
    assert league_moderation.main(["username", "hide", "nobody_here"], store=store, out=Out()) == 1
    assert league_moderation.main(["username", "wat"], store=store, out=Out()) == 2
    assert league_moderation.main(["username", "list"], store=LeagueStore(InMemoryLeagueBackend(fail=True)), out=Out()) == 1


def test_the_existing_moderation_commands_still_work_unchanged():
    backend, store = fresh()
    out = []

    class Out:
        def write(self, text):
            out.append(text)

        def flush(self):
            pass

    assert league_moderation.main(["list"], store=store, out=Out()) == 0 and "No reported names." in "".join(out)
    assert league_moderation.main(["bogus"], store=store, out=Out()) == 2


# ------------------------------------------------------------------ helpers other features call


def test_needs_username_is_false_with_the_flag_off_no_storage_or_a_broken_store(monkeypatch):
    backend, store = fresh()
    assert un.needs_username({"id": "ann"}, store) is True
    pick(store, "ann", "ann_one")
    assert un.needs_username({"id": "ann"}, store) is False
    monkeypatch.delenv(un.ENV_FLAG)
    assert un.needs_username({"id": "zed"}, store) is False
    monkeypatch.setenv(un.ENV_FLAG, "1")
    assert un.needs_username({"id": "zed"}, None) is False
    assert un.needs_username({"id": "zed"}, LeagueStore(InMemoryLeagueBackend(missing=[USERNAMES]))) is False
    assert un.needs_username({}, store) is True


def _count_reads(backend):
    reads = []
    real = backend.select
    backend.select = lambda table, **kw: (reads.append(table), real(table, **kw))[1]
    return reads


@pytest.mark.parametrize("people", [1, 3, 40, 100])
def test_one_read_of_names_serves_any_number_of_people(people):
    backend, store = fresh()
    ids = [f"user{i}" for i in range(people)]
    for i in ids:
        pick(store, i, f"Gridder_{i[4:]}")
    reads = _count_reads(backend)
    found = un.lookup(store, "viewer", ids)
    assert len(found) == people
    assert reads.count(USERNAMES) == 1 and reads.count(USERNAME_REPORTS) <= 1 and len(reads) <= 2


def test_nobody_with_a_username_means_one_read_and_a_failing_read_means_no_usernames_never_an_error():
    backend, store = fresh()
    reads = _count_reads(backend)
    assert un.lookup(store, "viewer", ["a", "b"]) == {} and reads == [USERNAMES]
    assert un.lookup(LeagueStore(InMemoryLeagueBackend(fail=True)), "viewer", ["a"]) == {}
    assert un.lookup(LeagueStore(InMemoryLeagueBackend(missing=[USERNAME_REPORTS])), "viewer", ["a"]) == {}
    assert un.lookup(store, "viewer", []) == {}


def test_lookup_returns_nothing_with_the_flag_off(monkeypatch):
    backend, store = fresh()
    pick(store, "ann", "ann_one")
    monkeypatch.delenv(un.ENV_FLAG)
    assert un.lookup(store, "viewer", ["ann"]) == {}


# ------------------------------------------------------------------ account deletion


def test_a_deleted_account_leaves_a_reservation_with_no_link_to_the_person():
    backend, store = fresh()
    pick(store, "secret-user-id", "Gone_Name")
    pick(store, "secret-user-id", "Newer_Name", T0 + timedelta(hours=30))
    un.report(store, "secret-user-id", "pal", "spam", T0)  # nothing to report (no such person): harmless
    pick(store, "pal", "Pal_Name")
    un.report(store, "secret-user-id", "pal", "spam", T0)
    un.check(store, "secret-user-id", "some_name", T0)
    when = T0 + timedelta(days=10)
    un.on_account_deleted(store, "secret-user-id", when)
    dump = json.dumps(backend.tables)
    assert "secret-user-id" not in dump and "Gone_Name" not in dump and "Newer_Name" not in dump
    for name in ("gone_name", "newer_name"):
        r = row_of(backend, name)
        assert r["status"] == "reserved" and r["user_id"] is None and r["reserved_for"] is None and r["display"] is None
    assert row_of(backend, "newer_name")["reserved_until"] == "2027-06-09T12:00:00Z"
    assert un.view_me(store, "secret-user-id", when)["username"] is None
    assert un.set_username(store, "impostor", "Newer_Name", when + timedelta(days=89))["reason"] == "taken"
    assert un.set_username(store, "impostor", "Newer_Name", when + timedelta(days=90))["ok"]


def test_a_deleted_accounts_hidden_state_and_votes_do_not_follow_the_name():
    backend, store = fresh()
    pick(store, "owner", "Odd_Name")
    for u in ("r1", "r2", "r3"):
        un.report(store, u, "owner", "spam", T0)
    assert row_of(backend, "odd_name")["review"] == "hidden"
    un.on_account_deleted(store, "owner", T0 + timedelta(days=1))
    assert row_of(backend, "odd_name")["review"] == "none" and not backend.tables.get(USERNAME_REPORTS)


def test_the_sql_removes_the_link_and_keeps_the_reservation():
    sql = Path(__file__).resolve().parents[1].joinpath("docs/supabase_usernames.sql").read_text()
    assert "user_id uuid unique references auth.users(id) on delete set null" in sql
    assert "reserved_for uuid references auth.users(id) on delete set null" in sql
    assert "folded text primary key" in sql and "interval '90 days'" in sql
    for table in ("sim_usernames", "sim_username_reports", "sim_username_limits"):
        assert f"alter table public.{table} enable row level security" in sql
        assert f"revoke all on public.{table} from anon, authenticated" in sql
        assert f"create table if not exists public.{table}" in sql
    assert "create or replace function" in sql and "drop trigger if exists" in sql and sql.count("create index if not exists") >= 4
    assert not [ln for ln in sql.splitlines() if DASH in ln]


# ------------------------------------------------------------------ routes


def route_client(backend=None, flag=True, user_extra=None):
    backend = backend or InMemoryLeagueBackend()
    clock = [T0]
    return backend, clock, make_client(backend, clock, user_extra=user_extra)


def test_flag_off_means_every_username_route_is_a_404(monkeypatch):
    monkeypatch.delenv(un.ENV_FLAG)
    backend, clock, client = route_client()
    h = hdr("ann")
    assert client.get("/v1/sim/usernames/me", headers=h).status_code == 404
    assert client.get("/v1/sim/usernames/check?name=abc", headers=h).status_code == 404
    assert client.get("/v1/sim/usernames/suggestions", headers=h).status_code == 404
    assert client.post("/v1/sim/usernames/me", json={"username": "abcd"}, headers=h).status_code == 404
    assert client.post("/v1/sim/usernames/report", json={"public_id": "x" * 10, "reason": "spam"}, headers=h).status_code == 404
    assert not backend.tables.get(USERNAMES) and not backend.tables.get(USERNAME_LIMITS)


def test_routes_need_a_signed_in_person():
    backend, clock, client = route_client()
    for call in (lambda: client.get("/v1/sim/usernames/me"), lambda: client.get("/v1/sim/usernames/check?name=abc"),
                 lambda: client.get("/v1/sim/usernames/suggestions"), lambda: client.post("/v1/sim/usernames/me", json={"username": "abcd"})):
        assert call().status_code == 401


def test_the_routes_read_check_suggest_set_change_and_never_show_an_id_or_an_email():
    backend, clock, client = route_client()
    h = hdr("ann@example.test")
    me = client.get("/v1/sim/usernames/me", headers=h).json()
    assert me["ok"] and me["username"] is None and me["needs_username"] is True and me["rules"] == {"min": 3, "max": 15}
    assert client.get("/v1/sim/usernames/check?name=Cool_Cat", headers=h).json()["available"] is True
    assert client.get("/v1/sim/usernames/check", headers=h).json()["reason"] == "bad_type"
    sug = client.get("/v1/sim/usernames/suggestions", headers=h).json()
    assert sug["ok"] and len(sug["suggestions"]) == 3
    set_ = client.post("/v1/sim/usernames/me", json={"username": "Cool_Cat"}, headers=h).json()
    assert set_["ok"] and set_["handle"] == "@Cool_Cat"
    taken = client.get("/v1/sim/usernames/check?name=cool_cat", headers=hdr("ben")).json()
    assert taken["reason"] == "taken" and taken["suggestions"]
    for body in (me, sug, set_, taken):
        assert "ann@example.test" not in json.dumps(body) and "user_id" not in json.dumps(body)
    assert client.post("/v1/sim/usernames/me", json={"username": "Next_One"}, headers=h).json()["ok"] is True  # inside 24 hours: a free correction
    assert client.post("/v1/sim/usernames/me", json={}, headers=h).json()["reason"] == "bad_type"


def test_a_guest_must_create_an_account_before_a_username():
    backend, clock, client = route_client(user_extra={"is_anonymous": True})
    h = hdr("ann")
    assert client.post("/v1/sim/usernames/me", json={"username": "Cool_Cat"}, headers=h).json() == {
        "ok": False, "reason": "account_required", "message": "Create a free account first, then pick a username."}
    assert client.get("/v1/sim/usernames/check?name=Cool_Cat", headers=h).json()["reason"] == "account_required"
    assert client.get("/v1/sim/usernames/suggestions", headers=h).json()["suggestions"] == []
    assert not backend.tables.get(USERNAMES)
    assert client.get("/v1/sim/usernames/me", headers=h).json()["needs_username"] is True  # the same person, once they have an account, is asked


def test_missing_tables_answer_unavailable_and_everything_else_still_works():
    backend, clock, client = route_client(InMemoryLeagueBackend(missing=[USERNAMES]))
    out = client.get("/v1/sim/usernames/me", headers=hdr("ann")).json()
    assert out == {"ok": False, "reason": "unavailable", "message": "Usernames are not available yet."}
    assert client.post("/v1/sim/usernames/me", json={"username": "abcd"}, headers=hdr("ann")).json()["reason"] == "unavailable"


def test_a_report_by_team_in_a_league_needs_you_to_be_in_it():
    backend = InMemoryLeagueBackend()
    store, lid = new_league(("ann", "Ann FC"), ("ben", "Ben FC"), ("cat", "Cat FC"), backend=backend)
    clock = [MONDAY]
    client = make_client(backend, clock)
    core.run_pass(store, START, loader)
    pick(store, "ben", "Ben_Name")
    tid = next(m["tid"] for m in store.members([lid])[lid] if m["user_id"] == "ben")
    out = client.post("/v1/sim/usernames/report", json={"league_id": lid, "team_id": tid, "reason": "spam"}, headers=hdr("ann")).json()
    assert out["ok"]
    assert un.lookup(store, "ann", ["ben"]) == {"ben": "Player"}
    stranger = client.post("/v1/sim/usernames/report", json={"league_id": lid, "team_id": tid, "reason": "spam"}, headers=hdr("zed")).json()
    assert stranger["reason"] == "not_found"
    assert client.post("/v1/sim/usernames/report", json={"league_id": lid, "team_id": tid, "reason": "nope"}, headers=hdr("ann")).status_code == 422
    assert client.post("/v1/sim/usernames/report", json={"public_id": "x'; drop", "reason": "spam"}, headers=hdr("ann")).json()["reason"] == "not_found"


# ------------------------------------------------------------------ where the name is shown


def _without(obj, key="username"):
    if isinstance(obj, dict):
        return {k: _without(v, key) for k, v in obj.items() if k != key}
    if isinstance(obj, list):
        return [_without(v, key) for v in obj]
    return obj


def _paths(obj, key="username", base=""):
    out = []
    if isinstance(obj, dict):
        for k, v in obj.items():
            out += [f"{base}.{k}"] if k == key else _paths(v, key, f"{base}.{k}")
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            out += _paths(v, key, f"{base}[{i}]")
    return out


def test_profile_and_leaderboard_carry_the_username_only_with_the_flag_and_only_that_field_is_added(monkeypatch):
    backend, store = fresh()
    for i in range(6):
        put_result(store, f"u{i}", points=500 - i, source=f"S{i}")
    pid = store.profile_of("u2")["public_id"]
    monkeypatch.delenv(un.ENV_FLAG)
    off_board, off_prof = results.leaderboard(store, "u4", "season", 1, 3, LIVE), results.public_profile(store, "u0", pid, LIVE)
    monkeypatch.setenv(un.ENV_FLAG, "1")
    assert results.leaderboard(store, "u4", "season", 1, 3, LIVE) == off_board  # nobody has a name yet: byte for byte the same
    assert results.public_profile(store, "u0", pid, LIVE) == off_prof
    for u, n in (("u0", "Zero_Z"), ("u2", "Two_Two"), ("u4", "Four_Four")):
        pick(store, u, n)
    on_board, on_prof = results.leaderboard(store, "u4", "season", 1, 3, LIVE), results.public_profile(store, "u0", pid, LIVE)
    assert _without(on_board) == off_board and _without(on_prof) == off_prof
    assert [e.get("username") for e in on_board["entries"]] == ["Zero_Z", None, "Two_Two"]
    assert on_board["you"]["username"] == "Four_Four" and on_prof["username"] == "Two_Two"
    monkeypatch.delenv(un.ENV_FLAG)
    assert results.leaderboard(store, "u4", "season", 1, 3, LIVE) == off_board and results.public_profile(store, "u0", pid, LIVE) == off_prof


def test_the_leaderboard_page_reads_usernames_once_whatever_its_size():
    backend, store = fresh()
    for i in range(60):
        put_result(store, f"p{i:03d}", points=900 - i, source=f"S{i}")
        pick(store, f"p{i:03d}", f"Gridder_{i:03d}")
    reads = _count_reads(backend)
    board = results.leaderboard(store, "p059", "season", 1, 50, LIVE)
    assert len(board["entries"]) == 50 and board["you"]["username"] == "Gridder_059"
    assert reads.count(USERNAMES) == 1 and reads.count(USERNAME_REPORTS) == 1
    reads.clear()
    results.leaderboard(store, "p059", "season", 1, 3, LIVE)
    assert reads.count(USERNAMES) == 1


def test_a_failing_username_read_serves_the_leaderboard_without_names():
    backend, store = fresh()
    for i in range(4):
        put_result(store, f"u{i}", points=500 - i, source=f"S{i}")
        pick(store, f"u{i}", f"Name_{i}")
    good = results.leaderboard(store, "u1", "season", 1, 5, LIVE)
    real = backend.select
    backend.select = lambda table, **kw: ([], "Supabase tables are not set up yet. (404)") if table == USERNAMES else real(table, **kw)
    broken = results.leaderboard(store, "u1", "season", 1, 5, LIVE)
    assert broken == _without(good) and not _paths(broken)


def test_a_reported_or_hidden_name_reads_player_on_the_leaderboard_and_the_profile():
    backend, store = fresh()
    for i in range(3):
        put_result(store, f"u{i}", points=500 - i, source=f"S{i}")
        pick(store, f"u{i}", f"Name_{i}")
    pid = store.profile_of("u0")["public_id"]
    un.report(store, "u1", "u0", "spam", T0)
    assert results.leaderboard(store, "u1", "season", 1, 5, LIVE)["entries"][0]["username"] == "Player"
    assert results.public_profile(store, "u1", pid, LIVE)["username"] == "Player"
    assert results.leaderboard(store, "u2", "season", 1, 5, LIVE)["entries"][0]["username"] == "Name_0"


def _league_answers(client, lid, user):
    return client.get(f"/v1/sim/leagues/{lid}", headers=hdr(user)).json()


def test_lobby_seats_and_standings_carry_the_username_and_the_flag_off_answer_is_untouched(monkeypatch):
    backend = InMemoryLeagueBackend()
    store, lid = new_league(("ann", "Ann FC"), ("ben", "Ben FC"), backend=backend)
    clock = [MONDAY]
    client = make_client(backend, clock)
    monkeypatch.delenv(un.ENV_FLAG)
    lobby_off = _league_answers(client, lid, "ann")
    monkeypatch.setenv(un.ENV_FLAG, "1")
    assert _league_answers(client, lid, "ann") == lobby_off
    pick(store, "ben", "Ben_Ben")
    lobby_on = _league_answers(client, lid, "ann")
    assert _without(lobby_on) == lobby_off
    seats = lobby_on["lobby"]["seats"]
    assert sorted(str(s.get("username")) for s in seats if s["kind"] == "person") == ["Ben_Ben", "None"]
    assert next(s for s in seats if s.get("username"))["name"] == "Ben FC"
    assert all("username" not in s for s in seats if s["kind"] == "ai")

    core.run_pass(store, START, loader)
    clock[0] = START
    pick(store, "ann", "Ann_Ann")
    home_on = _league_answers(client, lid, "ann")
    monkeypatch.delenv(un.ENV_FLAG)
    home_off = _league_answers(client, lid, "ann")
    assert _without(home_on) == home_off and "username" not in json.dumps(home_off)
    named = {r["username"] for r in home_on["standings"] if "username" in r}
    assert named == {"Ann_Ann", "Ben_Ben"} and all(r["is_person"] for r in home_on["standings"] if "username" in r)


def test_a_league_page_reads_usernames_once_whatever_the_number_of_people():
    backend = InMemoryLeagueBackend()
    people = [(f"p{i}", f"Team {i}") for i in range(8)]
    store, lid = new_league(*people, backend=backend)
    for u, _ in people:
        pick(store, u, f"Name_{u}")
    clock = [MONDAY]
    client = make_client(backend, clock)
    core.run_pass(store, START, loader)
    reads = _count_reads(backend)
    assert _league_answers(client, lid, "p0")["ok"]
    assert reads.count(USERNAMES) == 1


def test_the_daily_board_rows_carry_the_username(monkeypatch):
    rig = Rig()
    for uid, name in (("u-one", "One Team"), ("u-two", "Two Team"), ("u-three", "Three Team")):
        rig.daily.tables.setdefault(ATTEMPTS, []).append(_attempt(TAKEOVER_DAY, uid, "final", 10, 1500, name=name))
    store = LeagueStore(rig.daily)
    monkeypatch.delenv(un.ENV_FLAG)
    off = rig.get("/daily/leaderboard", "u-one").json()
    monkeypatch.setenv(un.ENV_FLAG, "1")
    assert rig.get("/daily/leaderboard", "u-one").json() == off
    pick(store, "u-two", "Two_Two")
    pick(store, "u-one", "One_One")
    reads = _count_reads(rig.daily)
    on = rig.get("/daily/leaderboard", "u-one").json()
    assert reads.count(USERNAMES) == 1
    assert _without(on) == off
    by_name = {r["name"]: r.get("username") for r in on["rows"]}
    assert by_name == {"One Team": "One_One", "Two Team": "Two_Two", "Three Team": None} and on["you"]["username"] == "One_One"


def test_your_team_in_a_daily_game_is_your_username_and_the_attempt_keeps_the_plain_name():
    rig = Rig()
    pick(LeagueStore(rig.daily), "u-one", "One_One")

    def mine(uid):
        gid = rig.start(uid)["you"]["game_id"]
        games = rig.store.game_store()
        snap, _state = games.load_game(uid, gid, games.get_game(uid, gid))
        return snap.user_team.name

    assert mine("u-one") == "One_One" and mine("u-two") == "Your Team"
    assert {r["team_name"] for r in rig.daily.tables[ATTEMPTS]} == {"Your Team"}  # a username hidden later never lives on in a result


def test_the_gauntlet_night_board_carries_the_username(monkeypatch):
    from modules.sim import gauntlet_rules as grules
    from modules.sim import gauntlet_views as views
    from modules.sim.league_store import GAUNTLET_CUTS, MEMBERS

    rig = _finished()
    ever = next(e for c in rig.backend.tables[GAUNTLET_CUTS] if c["night"] == 1 for e in c["order"])
    lid = grules.pool_league_id(rig.g()["id"], ever[0])
    owner = next(m for m in rig.backend.tables[MEMBERS] if m["league_id"] == lid and str(m.get("tid")) == str(ever[1]))
    monkeypatch.delenv(un.ENV_FLAG)
    off = views.board(rig.store, owner["user_id"], 1, 1, 4, at(20))
    monkeypatch.setenv(un.ENV_FLAG, "1")
    assert views.board(rig.store, owner["user_id"], 1, 1, 4, at(20)) == off and not _paths(off)
    assert any(r["is_person"] for r in off["items"])
    for i, m in enumerate(rig.backend.tables[MEMBERS]):
        pick(rig.store, m["user_id"], f"Gx_{i:04d}")
    reads = _count_reads(rig.backend)
    on = views.board(rig.store, owner["user_id"], 1, 1, 4, at(20))
    assert reads.count(USERNAMES) == 1
    assert _without(on) == off
    assert all(("username" in r) == r["is_person"] for r in on["items"]) and on["me"]["username"].startswith("Gx_")
    assert "account" not in json.dumps(on) and owner["user_id"] not in json.dumps(on)


# ------------------------------------------------------------------ text rules


def test_no_em_dashes_and_no_host_word_in_what_people_read_or_in_the_new_files():
    root = Path(__file__).resolve().parents[1]
    for rel in ("modules/sim/usernames.py", "modules/sim/username_rules.py", "tests/test_sim_usernames.py", "tests/test_sim_username_rules.py"):
        assert DASH not in root.joinpath(rel).read_text(), rel
    for text in un.MESSAGES.values():
        assert HOST_WORD not in text.lower() and DASH not in text
    doc = root.joinpath("docs/fantasy-sim-api.md").read_text()
    section = doc[doc.index("## Usernames"):doc.index("## The Gauntlet")]
    assert DASH not in section
