"""Names strangers can see: the filter, reporting and the founder's review."""

from __future__ import annotations

import io

import pytest

from modules.sim import game_setup, league_core as core, league_moderation as moderation
from modules.sim.league_store import InMemoryLeagueBackend
from modules.sim.names import REFUSED, clean_name, name_allowed
from tests.test_sim_leagues import MONDAY, START, hdr, loader, make_client, new_league, night


@pytest.mark.parametrize("name", [
    "Ann FC", "Your Team", "Scunthorpe United", "Essex Eagles", "Raccoon City", "Niger River Kings", "Cockburn Crushers", "Analytics Dept", "Dickerson Dynasty",
    "Pro Bowl 2026 2027", "49ers Faithful", "A B C Team", "J.J. Fan Club", "Moderna", "Peacock Party", "Snigger Squad", "Shiitake Kings", "Saturday Therapist",
    "São Paulo FC", "Équipe Bleue", "Team #1!", "Mr. Coleman", "Assassins", "Document Kings", "Constitution", "Goooal Getters", "Kikero's Crew",
])
def test_ordinary_names_are_allowed(name):
    assert name_allowed(name), name


def test_every_name_we_give_ai_teams_is_allowed():
    assert [n for n in game_setup.TEAM_NAMES if not name_allowed(n)] == []


@pytest.mark.parametrize("name", [
    "fuck", "FuCk Yeah", "f u c k", "f.u.c.k", "fuuuuck", "fvck you bitch", "sh1t show", "$hit", "5hit", "b1tch", "ni99er nigger", "n1gger", "niggggger", "fаggot",
    "p​ussy", "wh0re", "Team Hitler", "nazi", "s e x", "call 555 123 4567 8", "join discord.gg/abc", "www.site.com", "me@mail.com", "@somehandle", "visit spam.net",
])
def test_refused_names(name):
    assert not name_allowed(name), name


def test_clean_name_tidies_limits_and_never_says_which_word():
    assert clean_name("  Ann \n  FC ", 40) == "Ann FC" and clean_name(None, 40, default="Your Team") == "Your Team"
    with pytest.raises(ValueError, match="at most 5"):
        clean_name("abcdef", 5)
    with pytest.raises(ValueError) as err:
        clean_name("fuck", 40)
    assert str(err.value) == REFUSED


def _names(client, lid, user):
    return {r["team_id"]: r["name"] for r in client.get(f"/v1/sim/leagues/{lid}", headers=hdr(user)).json()["standings"]}


def _started_client():
    backend = InMemoryLeagueBackend()
    store, lid = new_league(("ann", "Ann FC"), ("ben", "Ben FC"), ("cat", "Cat FC"), ("dan", "Dan FC"), ("eve", "Eve FC"), backend=backend)
    core.run_pass(store, START, loader)
    core.run_pass(store, night(1), loader)
    return store, lid, make_client(backend, [night(1)])


def test_a_refused_name_cannot_join():
    backend = InMemoryLeagueBackend()
    _, lid = new_league(backend=backend)
    out = make_client(backend, [MONDAY]).post(f"/v1/sim/leagues/{lid}/join", json={"team_name": "f u c k"}, headers=hdr("zed"))
    assert out.status_code == 422 and out.json()["detail"] == REFUSED


def test_a_report_hides_the_name_for_the_reporter_and_three_hide_it_for_everyone_but_its_owner():
    store, lid, client = _started_client()

    def report(user, team="2", reason="offensive"):
        return client.post(f"/v1/sim/leagues/{lid}/report-name", json={"team_id": team, "reason": reason}, headers=hdr(user)).json()

    assert report("ann")["ok"] and report("ann")["ok"]  # twice by one person is one report
    assert _names(client, lid, "ann")["2"] == "Team 2" and _names(client, lid, "cat")["2"] == "Ben FC"
    assert report("cat")["ok"] and _names(client, lid, "eve")["2"] == "Ben FC"
    assert report("dan")["ok"] and _names(client, lid, "eve")["2"] == "Team 2"
    assert "Ben FC" not in client.get(f"/v1/sim/leagues/{lid}", headers=hdr("eve")).text  # nowhere: table, scores, matchup
    mine = client.get(f"/v1/sim/leagues/{lid}", headers=hdr("ben")).json()
    assert mine["you"]["name_hidden"] is True and _names(client, lid, "ben")["2"] == "Ben FC"
    assert report("ben")["reason"] == "not_reportable" and report("ann", team="12")["reason"] == "not_reportable"
    assert report("mallory")["reason"] == "not_member"
    assert client.post(f"/v1/sim/leagues/{lid}/report-name", json={"team_id": "2", "reason": "x"}, headers=hdr("eve")).status_code == 422


def test_a_founder_can_put_a_name_back_and_more_reports_no_longer_hide_it():
    store, lid, client = _started_client()
    for user in ("ann", "cat", "dan"):
        core.report_name(store, lid, user, "2", "hate", START)
    out = io.StringIO()
    assert moderation.main(["list"], store=store, out=out) == 0 and "'Ben FC'  3 reports (hate)  hidden" in out.getvalue()
    assert moderation.main(["keep", lid, "2"], store=store, out=io.StringIO()) == 0
    core.report_name(store, lid, "eve", "2", "spam", START)
    assert store.member(lid, "ben")["name_review"] == "ok"
    assert moderation.main(["hide", lid, "2"], store=store, out=io.StringIO()) == 0
    assert _names(client, lid, "eve")["2"] == "Team 2"
    assert moderation.main(["hide", lid, "12"], store=store, out=io.StringIO()) == 1 and moderation.main(["nope"], store=store, out=io.StringIO()) == 2
