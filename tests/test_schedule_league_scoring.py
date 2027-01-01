"""The player schedule reads a named league's scoring, so one player and week read one number
on the Schedule tab, in Compare and on the Matchup page (which projects through the same call)."""

from unittest.mock import Mock, patch

import pandas as pd
import pytest

from modules import nfl_schedule, player_projections as pp, season_clock
from tests.test_mobile_api_service import _client, patch_http
from tests.test_player_projections import extended_schedule  # noqa: F401  (fixture)

HALF_PPR_TE_PREMIUM = {
    "rec": 0.5, "bonus_rec_te": 0.25, "rec_yd": 0.1, "rec_td": 6.0, "rush_yd": 0.1, "rush_td": 6.0,
    "pass_yd": 0.04, "pass_td": 4.0, "pass_int": -1.0, "fum_lost": -2.0,
}
WEEKS = [{"week": 6, "opponent": "BBB", "is_home": False, "spread_line": None, "total_line": None, "played": False,
          "team_score": None, "opponent_score": None}]


def _te_rows():
    return [
        {"week": week, "games_played": 1, "fantasy_points_ppr": 14.0, "receptions": 7.0, "targets": 9.0,
         "receiving_yards": 70.0, "receiving_tds": 0.0}
        for week in range(1, 6)
    ]


def _read(monkeypatch, league_id, *, allowed=True):
    from services import mobile_api_service as svc

    client = _client(monkeypatch)
    auth = Mock(status_code=200)
    auth.json.return_value = {"id": "user-123", "email": "gm@example.com"}
    players = {"te1": {"position": "TE", "team": "AAA"}}
    stats = {"te1": {"weekly": _te_rows()}}
    players_df = pd.DataFrame([{"player_id": "te1", "name": "Test TE", "position": "TE", "team": "AAA"}])
    clock = season_clock.SeasonClock(season=2099, phase=season_clock.PHASE_REGULAR, week=6, source="calendar")
    view = {"season": 2099, "season_state": "regular", "heading": "h", "notice": "", "weeks": [dict(w) for w in WEEKS]}
    monkeypatch.setattr(svc, "_league_access_allowed", lambda user, lid: allowed)
    monkeypatch.setattr(svc.sleeper, "get_league", lambda lid: {"scoring_settings": HALF_PPR_TE_PREMIUM})
    monkeypatch.setattr(svc.sleeper, "get_players", lambda: players)
    monkeypatch.setattr(svc.sleeper, "get_season_player_stats", lambda **kw: stats)
    monkeypatch.setattr(svc.season_clock, "season_clock", lambda: clock)
    monkeypatch.setattr(svc.player_schedule, "build_player_schedule", lambda **kw: view)
    monkeypatch.setattr(pp, "team_history_for_player", lambda *a, **k: [])
    monkeypatch.setattr(pp, "prior_season_weekly_map", lambda season: {})
    monkeypatch.setattr(svc, "_with_game_weather", lambda summary, result: summary)
    query = f"?league_id={league_id}" if league_id else ""
    with patch_http("get", return_value=auth), patch("modules.rankings.load_players", return_value=players_df), \
            patch.object(nfl_schedule, "team_defense_strength", return_value={}):
        return client.get(f"/v1/players/te1/schedule{query}", headers={"Authorization": "Bearer good-token"})


def _projection(response):
    assert response.status_code == 200
    return response.json()["weeks"][0]["projection"]


def test_schedule_with_a_league_projects_in_that_leagues_scoring(monkeypatch, extended_schedule):  # noqa: F811
    ppr = _read(monkeypatch, None)
    league = _read(monkeypatch, "L1")
    assert "scoring" not in ppr.json()
    assert league.json()["scoring"] == "league"
    assert _projection(ppr)["status"] == _projection(league)["status"] == "ok"
    # A TE catch is worth 0.75 here, not 1.0: the league number is its own.
    assert _projection(league)["point_estimate"] != _projection(ppr)["point_estimate"]


def test_schedule_number_equals_the_matchup_number_for_the_same_player_and_week(monkeypatch, extended_schedule):  # noqa: F811
    from services import mobile_api_service as svc

    league = _read(monkeypatch, "L1")
    weekly = {"te1": {"weekly": _te_rows()}}
    matchup_side = svc._weekly_projection_for_player(
        "te1", 6, 2099, players_lookup={"te1": {"position": "TE", "team": "AAA"}}, weekly_stats=weekly,
        defense_strength=pp.team_defense_points_allowed_by_position(
            2099, upto_week=5, weekly_stats=weekly, players={"te1": {"position": "TE", "team": "AAA"}}),
        scoring_settings=HALF_PPR_TE_PREMIUM, prior_weekly_by_player={},
    )
    shown = _projection(league)
    assert shown["point_estimate"] == matchup_side["point_estimate"]
    assert shown["mean_estimate"] == matchup_side["mean_estimate"]


def test_schedule_without_readable_league_scoring_is_ppr_and_says_so(monkeypatch, extended_schedule):  # noqa: F811
    from services import mobile_api_service as svc

    monkeypatch.setattr(svc, "_schedule_scoring_settings", lambda lid: None)
    response = _read(monkeypatch, "L1")
    assert response.json()["scoring"] == "ppr"


def test_schedule_league_is_access_checked_like_its_neighbours(monkeypatch, extended_schedule):  # noqa: F811
    response = _read(monkeypatch, "L1", allowed=False)
    assert response.status_code == 200
    assert response.json().get("league_locked") is True
