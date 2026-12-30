"""Quick reactions in shared Fantasy Sim leagues: a fixed list, one per person per matchup, never in the league log."""

from __future__ import annotations

import copy
import json
from datetime import timedelta

import pytest
from test_sim_leagues import MONDAY, START, _fresh, hdr, loader, make_client, new_league, night  # noqa: F401

from modules.sim import league_core as core
from modules.sim import league_reactions as rx
from modules.sim.league_store import REACTION_PREFS, REACTIONS, InMemoryLeagueBackend, LeagueStore


@pytest.fixture(autouse=True)
def _on(monkeypatch):
    monkeypatch.setenv(rx.ENV_FLAG, "1")


def league_with(*people, seed=4242):
    backend = InMemoryLeagueBackend()
    store, lid = new_league(*people, backend=backend, seed=seed)
    clock = [START]
    client = make_client(backend, clock)
    core.run_pass(store, START, loader)
    return backend, store, lid, clock, client


def home(client, lid, user):
    return client.get(f"/v1/sim/leagues/{lid}", headers=hdr(user)).json()


def tonight_of(client, lid, user):
    return home(client, lid, user)["tonight"]


def advance_until(store, client, clock, lid, wanted, limit=17):
    """Tick the league until ``wanted(home answer for ann)`` holds."""

    for day in range(1, limit):
        if wanted(home(client, lid, "ann")):
            return day
        core.run_pass(store, night(day), loader)
        clock[0] = night(day) + timedelta(hours=2)
    raise AssertionError("never happened")


def versus_person(h):
    t = h["tonight"]
    return bool(t and t["kind"] == "game" and t["opponent"]["is_person"])


def versus_ai(h):
    t = h["tonight"]
    return bool(t and t["kind"] == "game" and not t["opponent"]["is_person"])


def post(client, lid, user, week, rid):
    return client.post(f"/v1/sim/leagues/{lid}/reactions", json={"week": week, "reaction_id": rid}, headers=hdr(user))


def entry(answer, week=None):
    found = [m for m in answer["reactions"]["matchups"] if m["you"] and (week is None or m["week"] == week)]
    return found[0] if found else None


def test_flag_off_means_404_routes_and_no_field_and_nothing_drawn(monkeypatch):
    monkeypatch.delenv(rx.ENV_FLAG)
    backend, store, lid, clock, client = league_with(("ann", "Ann FC"), ("ben", "Ben FC"))
    assert "reactions" not in home(client, lid, "ann")
    assert client.get(f"/v1/sim/leagues/{lid}/reactions", headers=hdr("ann")).status_code == 404
    assert post(client, lid, "ann", 1, "good_luck").status_code == 404
    assert client.post("/v1/sim/leagues/reactions/mute", json={"muted": True}, headers=hdr("ann")).status_code == 404


def test_turning_the_flag_on_changes_nothing_but_the_added_field(monkeypatch):
    backend, store, lid, clock, client = league_with(("ann", "Ann FC"), ("ben", "Ben FC"))
    on = home(client, lid, "ann")
    monkeypatch.delenv(rx.ENV_FLAG)
    off = home(client, lid, "ann")
    assert set(on) - set(off) == {"reactions"}
    assert {k: v for k, v in on.items() if k != "reactions"} == off


def test_the_server_owns_the_list_and_refuses_anything_else():
    backend, store, lid, clock, client = league_with(("ann", "Ann FC"), ("ben", "Ben FC"))
    advance_until(store, client, clock, lid, versus_person)
    week = home(client, lid, "ann")["league"]["week"]
    opts = home(client, lid, "ann")["reactions"]["options"]
    assert [o["id"] for o in opts] == [r[0] for r in rx.OPTIONS] and all(set(o) == {"id", "text", "when"} for o in opts)
    for bad in ("insult", "", "GOOD_LUCK", 7, ["good_luck"], {"id": "good_luck"}):
        assert post(client, lid, "ann", week, bad).status_code == 422
    for bad_week in (0, 61, "1", True, None, 1.5):
        assert post(client, lid, "ann", bad_week, "good_luck").status_code == 422
    assert client.post(f"/v1/sim/leagues/{lid}/reactions", json={}, headers=hdr("ann")).status_code == 422
    assert not backend.tables.get(REACTIONS)


def test_both_people_see_it_change_it_and_take_it_back_and_nothing_enters_the_log():
    backend, store, lid, clock, client = league_with(("ann", "Ann FC"), ("ben", "Ben FC"))
    advance_until(store, client, clock, lid, versus_person)
    week = home(client, lid, "ann")["league"]["week"]
    before = copy.deepcopy({k: v for k, v in backend.tables.items() if k not in (REACTIONS, REACTION_PREFS)})
    mine = entry(home(client, lid, "ann"), week)
    assert mine["can_react"] and mine["when"] == "before" and mine["choices"] == ["good_luck", "lets_go"] and mine["mine"] is None

    out = post(client, lid, "ann", week, "good_luck").json()
    assert out["ok"] and entry(out, week)["mine"] == {"id": "good_luck", "text": "Good luck"}
    ben = entry(home(client, lid, "ben"), week)
    assert ben["theirs"]["text"] == "Good luck" and ben["theirs"]["from"] == "Ann FC" and ben["mine"] is None and ben["count"] == 1

    clock[0] += timedelta(seconds=5)
    assert post(client, lid, "ann", week, "lets_go").json()["reactions"]["matchups"][0]["mine"]["text"] == "Let's go"
    clock[0] += timedelta(seconds=5)
    assert entry(post(client, lid, "ben", week, "lets_go").json(), week)["theirs"]["text"] == "Let's go"
    clock[0] += timedelta(seconds=5)
    gone = post(client, lid, "ann", week, None).json()
    assert gone["ok"] and entry(gone, week)["mine"] is None and entry(home(client, lid, "ben"), week)["theirs"] is None
    assert len(backend.tables[REACTIONS]) == 2  # one per person per matchup, a taken back one keeps its row
    after = {k: v for k, v in backend.tables.items() if k not in (REACTIONS, REACTION_PREFS)}
    assert after == before  # not an event, not a tick, not a digest


def test_double_tap_sends_once_and_a_quick_flip_slows_down_and_changes_are_capped():
    backend, store, lid, clock, client = league_with(("ann", "Ann FC"), ("ben", "Ben FC"))
    advance_until(store, client, clock, lid, versus_person)
    week = home(client, lid, "ann")["league"]["week"]
    a, b = post(client, lid, "ann", week, "good_luck").json(), post(client, lid, "ann", week, "good_luck").json()
    assert a["ok"] and b["ok"] and a == b and backend.tables[REACTIONS][0]["changes"] == 1
    flip = post(client, lid, "ann", week, "lets_go").json()
    assert flip["reason"] == "slow_down" and backend.tables[REACTIONS][0]["reaction_id"] == "good_luck"
    for i in range(rx.MAX_CHANGES - 1):
        clock[0] += timedelta(seconds=5)
        assert post(client, lid, "ann", week, "lets_go" if i % 2 == 0 else "good_luck").json()["ok"]
    clock[0] += timedelta(seconds=5)
    assert post(client, lid, "ann", week, "lets_go" if rx.MAX_CHANGES % 2 else "good_luck").json()["reason"] == "too_many_changes"


def test_ai_gms_never_react_and_cannot_be_reacted_to():
    backend, store, lid, clock, client = league_with(("ann", "Ann FC"), ("ben", "Ben FC"))
    advance_until(store, client, clock, lid, versus_ai)
    h = home(client, lid, "ann")
    week = h["league"]["week"]
    assert entry(h, week) is None  # no control, no placeholder
    assert post(client, lid, "ann", week, "good_luck").json()["reason"] == "opponent_is_ai"
    assert not backend.tables.get(REACTIONS)


def test_phase_matters_and_only_a_real_matchup_counts():
    backend, store, lid, clock, client = league_with(("ann", "Ann FC"), ("ben", "Ben FC"))
    advance_until(store, client, clock, lid, versus_person)
    week = home(client, lid, "ann")["league"]["week"]
    assert post(client, lid, "ann", week, "nice_win").json()["reason"] == "not_now"
    assert post(client, lid, "ann", week + 1, "good_luck").json()["reason"] == "no_matchup"
    assert post(client, lid, "zed", week, "good_luck").json()["reason"] == "not_member"
    assert client.get(f"/v1/sim/leagues/{lid}/reactions", headers=hdr("zed")).json()["reason"] == "league_not_found"
    # after the game the "after" list opens and "before" closes
    core.run_pass(store, night(week), loader)
    clock[0] = night(week) + timedelta(hours=2)
    done = entry(home(client, lid, "ann"), week)
    assert done is not None and done["when"] == "after" and "nice_win" in done["choices"] and "good_luck" not in done["choices"]
    assert post(client, lid, "ann", week, "nice_win").json()["ok"]
    assert post(client, lid, "ann", week, "good_luck").json()["reason"] == "not_now"


def test_everyone_sees_a_count_only_the_two_people_see_which_and_no_account_appears():
    backend, store, lid, clock, client = league_with(("ann", "Ann FC"), ("ben", "Ben FC"), ("cat", "Cat FC"))
    week = advance_until(store, client, clock, lid, versus_person)
    week = home(client, lid, "ann")["league"]["week"]
    assert post(client, lid, "ann", week, "good_luck").json()["ok"]
    clock[0] += timedelta(seconds=5)
    opp = home(client, lid, "ann")["tonight"]["opponent"]["name"]
    core.run_pass(store, night(week), loader)
    clock[0] = night(week) + timedelta(hours=2)
    seen = {u: home(client, lid, u) for u in ("ann", "ben", "cat")}
    for u, h in seen.items():
        games = h["reactions"]["matchups"]
        assert sum(m["count"] for m in games if m["week"] == week) == 1
        text = json.dumps(h["reactions"])
        assert '"ann"' not in text and '"ben"' not in text and '"cat"' not in text and "user" not in text
    third = next(u for u in ("ben", "cat") if seen[u]["you"]["team_name"] != opp)
    assert all("mine" not in m and "theirs" not in m and "choices" not in m for m in seen[third]["reactions"]["matchups"] if not m["you"])
    assert any(m["count"] == 1 and not m["you"] for m in seen[third]["reactions"]["matchups"])


def test_a_person_who_left_keeps_their_reaction_under_the_seats_team_name():
    backend, store, lid, clock, client = league_with(("ann", "Ann FC"), ("ben", "Ben FC"))
    advance_until(store, client, clock, lid, versus_person)
    week = home(client, lid, "ann")["league"]["week"]
    assert post(client, lid, "ben", week, "good_luck").json()["ok"]
    core.run_pass(store, night(week), loader)
    clock[0] = night(week) + timedelta(hours=2)
    store.set_member(lid, "ben", {"status": "left"})  # a started ranked league cannot be left by the person; a commissioner removal and an account deletion do this
    mine = entry(home(client, lid, "ann"), week)
    assert mine["theirs"] == {"id": "good_luck", "text": "Good luck", "from": "Ben FC"} and not mine["can_react"]
    assert post(client, lid, "ann", week, "nice_win").json()["reason"] == "opponent_is_ai"  # their seat is an AI GM now
    assert "ben" not in json.dumps(home(client, lid, "ann")["reactions"])


def test_mute_hides_everything_both_ways_and_is_one_row():
    backend, store, lid, clock, client = league_with(("ann", "Ann FC"), ("ben", "Ben FC"))
    advance_until(store, client, clock, lid, versus_person)
    week = home(client, lid, "ann")["league"]["week"]
    assert post(client, lid, "ben", week, "good_luck").json()["ok"]
    assert client.post("/v1/sim/leagues/reactions/mute", json={"muted": "yes"}, headers=hdr("ann")).status_code == 422
    assert client.post("/v1/sim/leagues/reactions/mute", json={"muted": True}, headers=hdr("ann")).json()["muted"] is True
    assert client.post("/v1/sim/leagues/reactions/mute", json={"muted": True}, headers=hdr("ann")).json()["ok"]
    h = home(client, lid, "ann")
    assert h["reactions"] == {"options": h["reactions"]["options"], "muted": True, "matchups": []}
    assert post(client, lid, "ann", week, "good_luck").json()["reason"] == "reactions_off"
    assert len(backend.tables[REACTION_PREFS]) == 1
    assert entry(home(client, lid, "ben"), week)["mine"]["text"] == "Good luck"  # others are not muted by your choice
    client.post("/v1/sim/leagues/reactions/mute", json={"muted": False}, headers=hdr("ann"))
    assert entry(home(client, lid, "ann"), week)["theirs"]["text"] == "Good luck"


def test_missing_tables_hide_the_feature_and_the_league_page_still_works():
    backend = InMemoryLeagueBackend(missing=(REACTIONS, REACTION_PREFS))
    store, lid = new_league(("ann", "Ann FC"), ("ben", "Ben FC"), backend=backend)
    clock = [START]
    client = make_client(backend, clock)
    core.run_pass(store, START, loader)
    h = home(client, lid, "ann")
    assert h["ok"] and "reactions" not in h and h["tonight"]
    assert client.get(f"/v1/sim/leagues/{lid}/reactions", headers=hdr("ann")).json()["reason"] == "reactions_unavailable"
    assert post(client, lid, "ann", 1, "good_luck").json()["reason"] == "reactions_unavailable"
    assert client.post("/v1/sim/leagues/reactions/mute", json={"muted": True}, headers=hdr("ann")).json()["reason"] == "reactions_unavailable"


def test_a_league_that_has_not_started_has_no_reactions_to_give():
    backend = InMemoryLeagueBackend()
    store, lid = new_league(("ann", "Ann FC"), backend=backend)
    client = make_client(backend, [MONDAY])
    assert "reactions" not in home(client, lid, "ann")
    assert post(client, lid, "ann", 1, "good_luck").json()["reason"] == "league_not_playing"


def test_a_person_who_takes_over_a_seat_does_not_see_the_last_managers_reaction_as_their_own():
    backend, store, lid, clock, client = league_with(("ann", "Ann FC"), ("ben", "Ben FC"))
    advance_until(store, client, clock, lid, versus_person)
    week = home(client, lid, "ann")["league"]["week"]
    assert post(client, lid, "ann", week, "good_luck").json()["ok"]
    backend.tables[REACTIONS][0]["user_id"] = None  # the person who sent it is gone; the seat now belongs to somebody else
    got = entry(home(client, lid, "ann"), week)
    assert got["mine"] is None and got["count"] == 1
    assert entry(home(client, lid, "ben"), week)["theirs"]["id"] == "good_luck"  # it stays under the team's name
    clock[0] += timedelta(seconds=5)
    assert entry(post(client, lid, "ann", week, "good_luck").json(), week)["mine"]["id"] == "good_luck"  # the same pick is now theirs
