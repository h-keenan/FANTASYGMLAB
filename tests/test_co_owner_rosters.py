"""A co-owner of a Sleeper team is a member of that league: every surface finds their roster.

Sleeper lists co-owners in ``roster.co_owners``; only the people Sleeper lists match, nobody else.
"""

from __future__ import annotations

from unittest.mock import Mock, patch

import pandas as pd
import pytest

from modules import (
    dashboard_engine,
    league_glance,
    league_glance_desk,
    portfolio_exposure,
    push_triggers,
    roster_ownership,
    sleeper,
    team_sheet,
    trade_ideas,
)

ME = "sleeper-user-1"


def _rosters(*specs):
    return [{"roster_id": rid, "owner_id": owner, "co_owners": co, "players": [f"p{rid}"]} for rid, owner, co in specs]


# --- the shared rule ------------------------------------------------------------------------------------------------


def test_owner_and_co_owner_both_match_and_strangers_do_not():
    rosters = _rosters((1, "A", ["B"]), (2, "C", None))
    assert roster_ownership.roster_for_user(rosters, "A")["roster_id"] == 1
    assert roster_ownership.roster_for_user(rosters, "B")["roster_id"] == 1
    assert roster_ownership.roster_for_user(rosters, "D") is None
    assert roster_ownership.roster_for_user(rosters, "") is None
    assert roster_ownership.roster_for_user(rosters, None) is None


def test_the_owned_team_wins_over_a_co_owned_one_whatever_the_order():
    rosters = _rosters((1, "V", ["U"]), (2, "U", None), (3, "W", ["U"]))
    for ordering in (rosters, list(reversed(rosters))):
        assert roster_ownership.roster_for_user(ordering, "U")["roster_id"] == 2


def test_among_several_co_owned_teams_the_lowest_roster_id_wins_whatever_the_order():
    rosters = _rosters((7, "V", ["U"]), (3, "W", ["U"]), (5, "X", ["U"]))
    for ordering in (rosters, list(reversed(rosters))):
        assert roster_ownership.roster_for_user(ordering, "U")["roster_id"] == 3


def test_malformed_co_owners_are_ignored():
    rosters = [{"roster_id": 1, "owner_id": "A", "co_owners": "B"}, {"roster_id": 2, "owner_id": "C", "co_owners": [None, "", 7]}]
    assert roster_ownership.roster_for_user(rosters, "B") is None
    assert roster_ownership.roster_for_user(rosters, "7")["roster_id"] == 2  # ids compare as text


def test_get_user_roster_id_finds_the_co_owned_team(monkeypatch):
    monkeypatch.setattr(sleeper, "get_users", lambda _id: [{"user_id": "U", "username": "newgm", "display_name": "New GM"}])
    monkeypatch.setattr(sleeper, "get_rosters", lambda _id: _rosters((4, "V", ["U"])))
    assert sleeper.get_user_roster_id("L1", "newgm") == 4


# --- module surfaces -------------------------------------------------------------------------------------------------


def test_glance_gets_past_the_membership_check_for_a_co_owner(monkeypatch):
    monkeypatch.setattr(league_glance.sleeper_leagues, "resolve_sleeper_user_id", lambda _u: ME)
    monkeypatch.setattr(league_glance.sleeper, "get_league", lambda _id: {"status": "in_season", "settings": {}})
    monkeypatch.setattr(league_glance.sleeper, "get_rosters", lambda _id: [{"roster_id": 1, "owner_id": "V", "co_owners": [ME], "players": []}])
    result = league_glance.build_league_glance(league_id="L1", lens="Dynasty", sleeper_username="gm", players_db_path="db")
    assert result == {"ok": False, "reason": "empty_roster"}


def test_glance_still_refuses_a_stranger(monkeypatch):
    monkeypatch.setattr(league_glance.sleeper_leagues, "resolve_sleeper_user_id", lambda _u: ME)
    monkeypatch.setattr(league_glance.sleeper, "get_league", lambda _id: {"status": "in_season", "settings": {}})
    monkeypatch.setattr(league_glance.sleeper, "get_rosters", lambda _id: [{"roster_id": 1, "owner_id": "V", "co_owners": ["other"], "players": ["p"]}])
    result = league_glance.build_league_glance(league_id="L1", lens="Dynasty", sleeper_username="gm", players_db_path="db")
    assert result == {"ok": False, "reason": "not_a_member_of_league"}


def test_portfolio_exposure_finds_a_co_owned_team(monkeypatch):
    monkeypatch.setattr(dashboard_engine, "_resolve_sleeper_user_id_for_league_summary", lambda _u: ME)
    monkeypatch.setattr(dashboard_engine, "_get_league_for_league_summary", lambda _id: {"season": "2026"})
    monkeypatch.setattr(dashboard_engine, "_get_rosters_for_league_summary", lambda _id: [{"roster_id": 1, "owner_id": "V", "co_owners": [ME], "players": []}])
    monkeypatch.setattr(sleeper, "default_player_stats_season", lambda *a, **k: "2026")
    result = portfolio_exposure.build_league_ownership(league_id="L1", league_name="L", lens="Dynasty", sleeper_username="gm", players_db_path="db")
    assert result["reason"] == "empty_roster"


def test_league_summary_finds_a_co_owned_team(monkeypatch):
    monkeypatch.setattr(dashboard_engine, "_resolve_sleeper_user_id_for_league_summary", lambda _u: ME)
    monkeypatch.setattr(dashboard_engine, "_get_league_for_league_summary", lambda _id: {"season": "2026", "settings": {}})
    monkeypatch.setattr(dashboard_engine, "_get_rosters_for_league_summary", lambda _id: [{"roster_id": 1, "owner_id": "V", "co_owners": [ME], "players": []}])
    monkeypatch.setattr(sleeper, "default_player_stats_season", lambda *a, **k: "2026")
    result = dashboard_engine.build_league_summary(league_id="L1", lens="Dynasty", sleeper_username="gm", players_db_path="db")
    assert result["reason"] == "empty_roster"


def test_desk_extras_read_the_co_owned_teams_matchup(monkeypatch):
    asked: list[str] = []
    monkeypatch.setattr(league_glance_desk.league_calendar, "is_in_season", lambda _l: True)
    monkeypatch.setattr(league_glance_desk.league_calendar, "current_league_week", lambda _l: 3)
    monkeypatch.setattr(league_glance_desk.sleeper, "get_league", lambda _id: {"status": "in_season"})
    monkeypatch.setattr(league_glance_desk.sleeper_leagues, "resolve_sleeper_user_id", lambda _u: ME)
    monkeypatch.setattr(league_glance_desk.sleeper, "get_rosters", lambda _id: [{"roster_id": 4, "owner_id": "V", "co_owners": [ME], "players": []}])

    def _matchups(_id, week):
        asked.append("matchups")
        return []

    monkeypatch.setattr(league_glance_desk.sleeper, "get_matchups", _matchups)
    league_glance_desk.build_desk_extras(league_id="L1", lens="Dynasty", sleeper_username="gm", players_db_path="db")
    assert asked == ["matchups"]


def test_push_sweep_resolves_both_owners_to_the_shared_team():
    rosters = _rosters((1, "A", ["B"]), (2, "C", None))
    assert push_triggers.resolve_roster_for_sleeper_user(rosters, "A")["roster_id"] == 1
    assert push_triggers.resolve_roster_for_sleeper_user(rosters, "B")["roster_id"] == 1
    assert push_triggers.resolve_roster_for_sleeper_user(rosters, "Z") is None


def test_team_history_follows_the_owner_into_past_seasons():
    past = [
        {"roster_id": 1, "owner_id": "V", "co_owners": ["U"], "settings": {"wins": 9, "losses": 4, "fpts": 1500}},
        {"roster_id": 2, "owner_id": "W", "settings": {"wins": 4, "losses": 9, "fpts": 1200}},
    ]
    assert team_sheet.season_result(past, "V", "2025", "L0")["wins"] == 9
    assert team_sheet.season_result(past, "U", "2025", "L0")["wins"] == 9  # the co-owner finds it too


# --- trade partners ---------------------------------------------------------------------------------------------------


def test_a_team_you_co_own_is_never_your_trade_partner():
    frame = pd.DataFrame(
        [
            {"roster_id": 1, "owner_id": "U", "co_owner_ids": ""},
            {"roster_id": 2, "owner_id": "V", "co_owner_ids": "U"},
            {"roster_id": 3, "owner_id": "X", "co_owner_ids": ""},
        ]
    )
    mine = trade_ideas._my_managers(frame, 1)
    partners = [int(r["roster_id"]) for _, r in frame.iterrows() if int(r["roster_id"]) != 1 and not trade_ideas._partner_is_me(r, mine)]
    assert partners == [3]


def test_team_summary_carries_the_co_owners(monkeypatch):
    from modules import team_eval

    row = team_eval._empty_summary_row("L1", 2, "V", "Team", "U,W")
    assert row["co_owner_ids"] == "U,W"


# --- real routes -------------------------------------------------------------------------------------------------------


def _co_owned_rosters():
    from test_mobile_api_service import _MATCHUP_ROSTERS

    rosters = [dict(r) for r in _MATCHUP_ROSTERS]
    rosters[0] = {**rosters[0], "owner_id": "someone-else", "co_owners": ["sleeper-user-1"]}
    return rosters


def test_my_roster_route_returns_the_co_owned_team(monkeypatch):
    from test_mobile_api_service import _client, _matchup_auth_mocks, patch_http

    client = _client(monkeypatch)
    monkeypatch.setattr("modules.sleeper.get_league", lambda *a, **kw: {"status": "in_season"})
    with patch_http("get", side_effect=_matchup_auth_mocks()), patch(
        "modules.sleeper_leagues.resolve_sleeper_user_id", return_value="sleeper-user-1"
    ), patch("modules.sleeper.get_rosters", return_value=_co_owned_rosters()):
        body = client.get("/v1/leagues/abc/my-roster", headers={"Authorization": "Bearer good-token"}).json()
    assert body["reason"] == "" and body["roster"]["roster_id"] == 1


def test_matchup_route_is_the_same_for_a_co_owner_as_for_the_owner(monkeypatch):
    from test_mobile_api_service import _MATCHUP_LEAGUE, _MATCHUP_ROSTERS, _client, _matchup_world

    matchups = [{"roster_id": 1, "matchup_id": 1, "points": 0}, {"roster_id": 2, "matchup_id": 1, "points": 0}]
    league = {**_MATCHUP_LEAGUE, "status": "in_season"}
    bodies = []
    for rosters in (_MATCHUP_ROSTERS, _co_owned_rosters()):
        client = _client(monkeypatch)
        with _matchup_world(matchups, league=league, rosters=rosters):
            response = client.get("/v1/leagues/abc/matchup", headers={"Authorization": "Bearer good-token"})
        assert response.status_code == 200
        bodies.append(response.json())
    assert bodies[1]["reason"] != "not_a_member_of_league"
    assert all(body.pop("as_of") for body in bodies)  # when each page was made: two reads can fall in different seconds
    assert bodies[1] == bodies[0]
    assert bodies[1]["my_team"] is not None


@pytest.mark.parametrize("route", ["my-team", "waivers", "trade-hub", "dashboard"])
def test_league_routes_do_not_call_a_co_owner_a_non_member(monkeypatch, route):
    from test_mobile_api_service import _MATCHUP_LEAGUE, _client, _matchup_world

    client = _client(monkeypatch)
    league = {**_MATCHUP_LEAGUE, "status": "in_season"}
    with _matchup_world([], league=league, rosters=_co_owned_rosters()):
        response = client.get(f"/v1/leagues/abc/{route}", headers={"Authorization": "Bearer good-token"})
    assert "not_a_member_of_league" not in response.text
