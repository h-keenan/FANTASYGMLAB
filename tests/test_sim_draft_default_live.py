"""The draft choice: live is the default, a live draft needs no time up front, the choice travels WITH the create call, and the commissioner can change it
(type, when, seconds, order) in the lobby and in the room until the first pick."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from modules.sim import draft_config, friend_rules
from modules.sim import league_core as core
from tests.test_sim_friend_leagues import T0, code_of, create, edit, hdr, join, loader, make_app, start, tid_of, view
from tests.test_sim_live_draft import at, changes_of, get, post

UTC = timezone.utc
MANUAL = {"type": "live", "when": "manual", "seconds": 60}
FALLBACK = (T0 + timedelta(hours=24)).strftime("%Y-%m-%dT%H:%M:%SZ")


def lobby_rules(env, code):
    return next(r for r in env.lobby.tables["sim_lobbies"] if r["code"] == code).get("rules") or {}


def manual_league(people=3, teams=12, env=None, draft=MANUAL):
    env = env or make_app()
    code = code_of(env, teams=teams, draft=draft)
    users = ["host"] + [f"u{i}" for i in range(1, people)]
    for u in users[1:]:
        assert join(env, code, u, f"{u} FC")["ok"]
    out = start(env, code)
    assert out["ok"], out
    lid = out["lobby"]["league_id"]
    got = core.run_pass(env.store, T0, loader, open_weekly=False)
    assert got["started"] == [{"league": lid, "result": "drafting"}] and got["errors"] == [], got
    return env, code, lid, users


# ------------------------------------------------------------------------------------------------ create and options


def _rules(env, lid):
    """The league's stored rules without its crest slots (modules/sim/crest_slots.py): a friends league now carries its slots beside its rules."""

    return {k: v for k, v in (env.store.get(lid)["rules"] or {}).items() if k != "crest"}


def test_the_options_make_live_the_default_and_list_it_first():
    env = make_app()
    options = env.client.get("/v1/sim/leagues/draft/options", headers=hdr("host")).json()
    assert options["default_type"] == "live" and [t["id"] for t in options["types"]] == ["live", "auto"]
    assert options["default_when"] == "manual" and [w["id"] for w in options["whens"]] == ["manual", "set"]
    assert "everyone picks their own players in a draft room, one at a time. AI teams fill empty seats." in options["types"][0]["text"]
    assert "the computer drafts every team for you in seconds" in options["types"][1]["text"]


def test_create_with_a_live_draft_and_no_time_is_one_call_and_the_lobby_says_so():
    env = make_app()
    out = create(env, draft=MANUAL)
    assert out["ok"], out
    code = out["lobby"]["code"]
    assert lobby_rules(env, code)["draft"] == {"type": "live", "start_at": None, "seconds": 60}
    d = out["lobby"]["rules"]["draft"]
    assert d["type"] == "live" and d["when"] == "manual" and d["start_at"] is None and d["editable"] is True and d["seconds"] == 60
    assert d["when_text"] == "Starts when the commissioner starts it."
    join(env, code)
    seen = view(env, code, "ann")["lobby"]["rules"]["draft"]
    assert seen["type"] == "live" and seen["editable"] is False and seen["text"] == d["text"]


def test_create_with_a_set_time_and_with_automatic_in_the_same_call():
    env = make_app()
    out = create(env, draft={"type": "live", "when": "set", "start_local": "2027-01-05 20:00", "seconds": 30})
    assert out["ok"], out
    assert lobby_rules(env, out["lobby"]["code"])["draft"] == {"type": "live", "start_at": "2027-01-06T01:00:00Z", "seconds": 30}
    assert out["lobby"]["rules"]["draft"]["when"] == "set" and out["lobby"]["rules"]["draft"]["start_text"] == "Tuesday, Jan 5 at 8:00 PM ET"
    auto = create(env, draft={"type": "auto"})
    assert auto["ok"] and "draft" not in lobby_rules(env, auto["lobby"]["code"]) and "draft" not in auto["lobby"]["rules"]  # automatic is the default: nothing stored, nothing new in the answer


def test_a_bad_draft_choice_refuses_the_whole_create_and_leaves_no_lobby():
    env = make_app()
    for bad in ({"type": "live", "when": "set"}, {"type": "live", "when": "manual", "start_at": "2027-01-05T00:00:00Z"}, {"type": "live", "when": "never"},
                {"type": "live", "when": "set", "start_at": "2026-01-01T00:00:00Z"}, {"type": "live", "seconds": 50, "when": "manual"}, {"type": "auto", "when": "manual"}, "live"):
        assert env.client.post("/v1/sim/lobbies", json={"name": "X", "teams": 8, "draft": bad}, headers=hdr("host")).status_code == 422, bad
    assert env.lobby.tables.get("sim_lobbies", []) == []


def test_an_older_client_that_sends_no_draft_gets_the_automatic_draft_exactly_as_before():
    env = make_app()
    code = code_of(env)
    assert "draft" not in lobby_rules(env, code)
    assert "draft" not in view(env, code)["lobby"]["rules"]  # the answer is what it always was; a page reads a missing draft as automatic
    join(env, code)
    out = start(env, code)
    lid = out["lobby"]["league_id"]
    assert core.run_pass(env.store, T0, loader, open_weekly=False)["started"] == [{"league": lid, "result": "started"}]
    assert _rules(env, lid) == {}  # changed with the crest slots: the league stores only its slots, no draft rule


def test_an_existing_automatic_lobby_keeps_its_rules_when_other_things_change():
    env = make_app()
    code = code_of(env)
    before = dict(lobby_rules(env, code))
    assert edit(env, code, week_hours=24)["ok"]
    assert lobby_rules(env, code) == before


# --------------------------------------------------------------------------------------------------------- the start


def test_starting_a_no_time_lobby_gives_the_league_a_concrete_time_and_repeating_it_gives_the_same():
    env = make_app()
    code = code_of(env, draft=MANUAL)
    join(env, code)
    first = start(env, code)
    assert first["ok"]
    lid = first["lobby"]["league_id"]
    stored = env.store.get(lid)["rules"]["draft"]
    assert stored == {"type": "live", "start_at": FALLBACK, "seconds": 60, "manual": True}
    assert lobby_rules(env, code)["draft"]["start_at"] is None  # only the lobby ever holds the null
    env.clock[0] = T0 + timedelta(minutes=5)  # a repeat of the step later gives the same value: it comes from the lobby's start, not from the repeat
    again = start(env, code)
    assert again["ok"] and env.store.get(lid)["rules"]["draft"] == stored


def test_the_room_of_a_no_time_draft_says_who_starts_it_and_when_it_starts_by_itself():
    env, code, lid, users = manual_league()
    room = get(env, "host", lid)
    assert room["draft"]["when"] == "manual" and room["draft"]["start_at"] == FALLBACK
    assert room["draft"]["when_text"] == "Starts when the commissioner starts it. If nobody does, it starts by itself Tuesday, Jan 5 at 7:00 AM ET."
    assert room["commissioner"]["can"]["auto_all"] is True and get(env, "u1", lid)["commissioner"]["can"]["auto_all"] is False
    league = env.client.get(f"/v1/sim/leagues/{lid}", headers=hdr("u1")).json()
    assert league["draft"]["when"] == "manual" and league["draft"]["start_at"] == FALLBACK
    at(env, T0 + timedelta(hours=23))
    assert get(env, "host", lid, "/poll")["state"] == "scheduled"
    at(env, T0 + timedelta(hours=24, seconds=5))  # nobody started it: it starts by itself
    assert get(env, "host", lid, "/poll")["state"] == "live"


def test_a_real_league_start_is_clamped_to_finish_before_kickoff_and_refused_when_it_cannot():
    began = T0
    kickoff = T0 + timedelta(hours=40)
    free = draft_config.concrete_start(began, teams=12, rounds=15, seconds=60, kickoff=None)
    assert free == began + timedelta(hours=24)
    clamped = draft_config.concrete_start(began, teams=12, rounds=15, seconds=60, kickoff=T0 + timedelta(hours=26))
    assert clamped < free and draft_config.worst_case_end(clamped, 12, 15, 60) < T0 + timedelta(hours=26)
    assert draft_config.concrete_start(began, teams=12, rounds=15, seconds=60, kickoff=kickoff) == free
    assert draft_config.concrete_start(began, teams=12, rounds=15, seconds=60, kickoff=T0 + timedelta(hours=26)) == clamped  # the same inputs, the same time
    tight = draft_config.concrete_start(began, teams=12, rounds=15, seconds=120, kickoff=T0 + timedelta(hours=5))
    assert draft_config.check_start(tight, now=T0, teams=12, rounds=15, seconds=120, kickoff=T0 + timedelta(hours=5), lead=1) == "draft_time_passed"


# ------------------------------------------------------------------------------------- the lobby: change until the start


def test_the_commissioner_changes_type_when_seconds_and_order_in_the_lobby_and_nobody_else_can():
    env = make_app()
    code = code_of(env, draft=MANUAL)
    join(env, code)
    refs = [m["ref"] for m in view(env, code)["lobby"]["members"]]
    assert env.client.post(f"/v1/sim/lobbies/{code}/settings", json={"draft": {"type": "auto"}}, headers=hdr("ann")).json()["reason"] == "not_host"
    out = edit(env, code, draft={"type": "live", "when": "set", "start_local": "2027-01-05 20:00", "seconds": 120})
    assert out["ok"] and out["changed"][0]["to_text"] == "Live draft, Tuesday, Jan 5 at 8:00 PM ET, 2 minutes a pick", out
    out = edit(env, code, draft={"when": "manual"}, draft_order={"mode": "set", "order": list(reversed(refs))})
    assert out["ok"] and {c["field"] for c in out["changed"]} == {"draft", "draft_order"}
    assert lobby_rules(env, code)["draft"] == {"type": "live", "start_at": None, "seconds": 120}
    assert edit(env, code, draft={"when": "manual"})["changed"] == []
    assert edit(env, code, draft={"seconds": 30})["ok"] and lobby_rules(env, code)["draft"]["start_at"] is None
    out = edit(env, code, draft={"type": "auto"})
    assert out["ok"] and "draft" not in lobby_rules(env, code)
    assert edit(env, code, draft={"type": "live", "when": "manual"})["ok"] and lobby_rules(env, code)["draft"]["seconds"] == 90
    start(env, code)
    assert edit(env, code, draft={"type": "auto"})["reason"] == "lobby_started"


def test_going_from_no_time_to_a_set_time_without_a_time_is_refused_in_words():
    env = make_app()
    code = code_of(env, draft=MANUAL)
    res = env.client.post(f"/v1/sim/lobbies/{code}/settings", json={"draft": {"when": "set"}}, headers=hdr("host"))
    assert res.status_code == 422 and "When I start it" in res.text


# --------------------------------------------------------------------------------------------- the room: before the pick


def test_the_commissioner_changes_when_seconds_and_order_in_the_room_until_the_first_pick_and_nobody_else_can():
    env, code, lid, users = manual_league()
    at(env, T0 + timedelta(minutes=1))
    assert post(env, "u1", lid, "settings", seconds=30)["reason"] == "not_host"
    out = post(env, "host", lid, "settings", when="set", start_at="2027-01-04T15:00:00Z", seconds=30)
    assert out["ok"] and out["changed"] == ["The commissioner changed the draft to Monday, Jan 4 at 10:00 AM ET, 30 seconds a pick."], out
    room = get(env, "host", lid)
    assert room["draft"]["when"] == "set" and room["draft"]["start_at"] == "2027-01-04T15:00:00Z" and room["draft"]["seconds"] == 30
    assert room["draft"]["when_text"] == "Starts Monday, Jan 4 at 10:00 AM ET."
    assert post(env, "host", lid, "settings", when="set")["ok"]  # a time is already set: it stays
    out = post(env, "host", lid, "settings", when="manual")
    assert out["ok"] and out["changed"] == ["The commissioner changed the draft to start when the commissioner starts it, 30 seconds a pick."], out
    room = get(env, "host", lid)
    assert room["draft"]["when"] == "manual" and room["draft"]["start_at"] == "2027-01-05T12:01:00Z"  # a fresh day, never the old set time
    assert room["draft"]["when_text"].startswith("Starts when the commissioner starts it. If nobody does, it starts by itself Tuesday, Jan 5 at 7:01 AM ET")
    res = env.client.post(f"/v1/sim/leagues/{lid}/draft/settings", json={"when": "set"}, headers=hdr("host"))
    assert res.status_code == 422 and "When I start it" in res.text  # no time was chosen for it
    res = env.client.post(f"/v1/sim/leagues/{lid}/draft/settings", json={"when": "manual", "start_at": "2027-01-04T16:00:00Z"}, headers=hdr("host"))
    assert res.status_code == 422


def test_the_order_is_changed_in_the_room_and_everything_is_refused_after_the_first_pick():
    env, code, lid, users = manual_league()
    at(env, T0 + timedelta(minutes=1))
    room = get(env, "host", lid)
    ordered = [t["ref"] for t in reversed(room["teams"]) if t["ref"]]
    out = post(env, "host", lid, "settings", draft_order={"mode": "set", "order": ordered}, seconds=120)
    assert out["ok"] and len(out["changed"]) == 2, out
    assert post(env, "host", lid, "start", anyway=True)["ok"]
    at(env, T0 + timedelta(minutes=2))
    assert get(env, "host", lid, "/poll")["state"] == "live"
    for body in ({"seconds": 60}, {"when": "manual"}, {"when": "set", "start_at": "2027-01-04T20:00:00Z"}, {"draft_order": {"mode": "lot"}}):
        assert post(env, "host", lid, "settings", **body)["reason"] == ("pause_for_time" if set(body) == {"seconds"} else "already_started"), body
    assert post(env, "host", lid, "auto-all")["reason"] == "already_started"


# ----------------------------------------------------------------------------------------------- start without the missing


def test_start_without_the_flag_waits_for_everyone_and_with_it_starts_without_the_missing_people():
    env, code, lid, users = manual_league()
    at(env, T0 + timedelta(minutes=1))
    assert get(env, "u1", lid)["ok"]  # u1 is in the room; u2 is not
    out = post(env, "host", lid, "start")
    assert out["reason"] == "not_everyone_here" and out["waiting_for"] == ["u2 FC"]
    assert post(env, "u1", lid, "start", anyway=True)["reason"] == "not_host"
    assert env.client.post(f"/v1/sim/leagues/{lid}/draft/start", json={"anyway": "yes"}, headers=hdr("host")).status_code == 422
    out = post(env, "host", lid, "start", anyway=True)
    assert out["ok"] and out["started"] is True and out["without"] == ["u2 FC"], out
    room = get(env, "host", lid)
    away = next(t for t in room["teams"] if t["name"] == "u2 FC")
    assert away["auto"] is True and next(t for t in room["teams"] if t["name"] == "u1 FC")["auto"] is False
    assert room["state"] == "live"
    assert "The commissioner started the draft early without u2 FC." in changes_of(env, lid)


def test_start_anyway_with_nobody_missing_is_the_plain_start_and_names_several_people():
    env, code, lid, users = manual_league(people=4)
    at(env, T0 + timedelta(minutes=1))
    for u in users:
        assert get(env, u, lid)["ok"]
    out = post(env, "host", lid, "start", anyway=True)
    assert out["ok"] and out["without"] == []
    assert "The commissioner started the draft early." in changes_of(env, lid)
    env2, _, lid2, _ = manual_league(people=4)
    at(env2, T0 + timedelta(minutes=1))
    assert post(env2, "host", lid2, "start", anyway=True)["without"] == ["u1 FC", "u2 FC", "u3 FC"]
    assert "The commissioner started the draft early without u1 FC, u2 FC and u3 FC." in changes_of(env2, lid2)


def test_the_commissioner_lets_the_computer_draft_for_everyone():
    env, code, lid, users = manual_league()
    at(env, T0 + timedelta(minutes=1))
    assert post(env, "u1", lid, "auto-all")["reason"] == "not_host"
    out = post(env, "host", lid, "auto-all")
    assert out["ok"] and out["auto_all"] is True, out
    room = get(env, "host", lid)
    assert room["state"] == "live" and all(t["auto"] for t in room["teams"] if t["is_person"])
    assert "The commissioner let the computer draft for everyone." in changes_of(env, lid)
    now = T0 + timedelta(minutes=1)
    for _ in range(4000):  # nobody picks: the computer does, one pick after another, until the draft is over
        now += timedelta(seconds=10)
        at(env, now)
        if get(env, "host", lid, "/poll").get("state") == "complete" or env.store.get(lid)["status"] != "open":
            break
    assert env.store.get(lid)["status"] != "open" or get(env, "host", lid, "/poll")["picks_made"] > 20


# ------------------------------------------------------------------------------------------------------- a real league


def test_a_real_league_takes_the_draft_with_the_create_call_and_its_no_time_start_finishes_before_kickoff(monkeypatch):
    from modules.sim import real_league
    from tests import test_real_league_create as rl

    monkeypatch.setenv("REAL_LEAGUES_ENABLED", "1")
    monkeypatch.setattr(real_league, "SEASONS", (rl.SEASON,))
    env = rl.make_app()
    bad = env.client.post("/v1/sim/real-leagues", json={"name": "X", "teams": 8, "draft": {"type": "live", "when": "set"}, **rl.ADULT}, headers=rl.hdr("host"))
    assert bad.status_code == 422 and not env.lobby.tables.get("sim_lobbies")
    out = rl.make(env, draft=MANUAL)
    assert out["ok"], out
    code = out["real_league"]["code"]
    assert out["real_league"]["rules"]["draft"]["when"] == "manual"
    for u in ("ann", "ben", "cal"):
        assert rl.join(env, code, u, f"{u.title()} FC")["ok"]
    lid = rl.post(env, code, "start")["real_league"]["league_id"]
    assert env.store.get(lid)["rules"]["draft"] == {"type": "live", "start_at": FALLBACK_REAL, "seconds": 60, "manual": True}


FALLBACK_REAL = (datetime(2025, 8, 1, 12, 0, tzinfo=UTC) + timedelta(hours=24)).strftime("%Y-%m-%dT%H:%M:%SZ")
