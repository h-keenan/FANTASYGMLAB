"""modules.league_glance_desk: the Desk's matchup, lineup and players-today slots."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pandas as pd

from modules import league_glance_desk as desk

NOW = datetime(2026, 11, 8, 17, 0, tzinfo=timezone.utc)  # Sunday 12:00 ET


def _game(team_kickoff: datetime | None, played: bool = False, bye: bool = False) -> dict:
    if bye:
        return {"week": 9, "bye": True}
    return {"week": 9, "played": played, "kickoff_at": team_kickoff.isoformat() if team_kickoff else None}


def _patch_games(monkeypatch, by_team: dict):
    monkeypatch.setattr(desk.nfl_schedule, "team_matchup_for_week", lambda team, week, season, games=None: by_team.get(team))


def _entry(rid, points, starters, pts):
    return {"roster_id": rid, "matchup_id": 1, "points": points, "starters": starters, "starters_points": pts}


LEAGUE = {"status": "in_season", "season": "2026", "settings": {"leg": 9}, "scoring_settings": {"rec": 1}}
TEAMS = {"a": "CIN", "b": "BUF", "c": "KC", "d": "DAL"}


def test_live_matchup_reports_score_result_and_projection(monkeypatch):
    _patch_games(
        monkeypatch,
        {
            "CIN": _game(NOW - timedelta(hours=1)),  # live
            "BUF": _game(NOW + timedelta(hours=8)),  # tonight
            "KC": _game(NOW - timedelta(hours=1)),
            "DAL": _game(NOW + timedelta(hours=8)),
        },
    )
    out = desk.build_matchup(
        league=LEAGUE,
        my_entry=_entry(1, 57.7, ["a", "b"], [57.7, 0.0]),
        opponent_entry=_entry(2, 49.0, ["c", "d"], [49.0, 0.0]),
        opponent_name="Rivals",
        team_by_id=TEAMS,
        games=pd.DataFrame(),
        week=9,
        season=2026,
        project=lambda pid, scoring, week: 10.0,
        now=NOW,
    )
    assert out["status"] == "live" and out["result"] == "winning"
    assert (out["points"], out["opponent_points"]) == (57.7, 49.0)
    # points so far for the live game + the projection for the game not yet started
    assert out["projected_points"] == 67.7 and out["opponent_projected_points"] == 59.0
    assert out["next_kickoff_at"] == (NOW + timedelta(hours=8)).isoformat(timespec="seconds")
    assert out["opponent_name"] == "Rivals" and out["week"] == 9


def test_before_any_kickoff_there_is_no_score_and_no_result(monkeypatch):
    _patch_games(monkeypatch, {t: _game(NOW + timedelta(hours=3)) for t in TEAMS.values()})
    out = desk.build_matchup(
        league=LEAGUE,
        my_entry=_entry(1, 0.0, ["a"], [0.0]),
        opponent_entry=_entry(2, 0.0, ["c"], [0.0]),
        opponent_name="Rivals",
        team_by_id=TEAMS,
        games=pd.DataFrame(),
        week=9,
        season=2026,
        project=None,
        now=NOW,
    )
    assert out["status"] == "pregame" and out["result"] is None
    assert out["points"] is None and out["opponent_points"] is None
    assert out["projected_points"] is None  # no projection source: left out, never guessed
    assert out["next_kickoff_at"]


def test_a_missing_projection_omits_the_projected_total(monkeypatch):
    _patch_games(monkeypatch, {t: _game(NOW + timedelta(hours=3)) for t in TEAMS.values()})
    out = desk.build_matchup(
        league=LEAGUE,
        my_entry=_entry(1, 0.0, ["a", "b"], [0.0, 0.0]),
        opponent_entry=_entry(2, 0.0, ["c"], [0.0]),
        opponent_name="",
        team_by_id=TEAMS,
        games=pd.DataFrame(),
        week=9,
        season=2026,
        project=lambda pid, scoring, week: None if pid == "b" else 5.0,
        now=NOW,
    )
    assert out["projected_points"] is None and out["opponent_projected_points"] == 5.0


def test_final_week_and_tie_and_bye(monkeypatch):
    _patch_games(monkeypatch, {t: _game(NOW - timedelta(days=1), played=True) for t in TEAMS.values()})
    kwargs = dict(
        league=LEAGUE, team_by_id=TEAMS, games=pd.DataFrame(), week=9, season=2026, project=None, now=NOW, opponent_name="R"
    )
    final = desk.build_matchup(my_entry=_entry(1, 90.0, ["a"], [90.0]), opponent_entry=_entry(2, 90.0, ["c"], [90.0]), **kwargs)
    assert final["status"] == "final" and final["result"] == "tied"
    bye = desk.build_matchup(my_entry=_entry(1, 0.0, ["a"], [0.0]), opponent_entry=None, **kwargs)
    assert bye["status"] == "bye" and bye["opponent_name"] == ""


def test_players_today_are_live_or_kick_off_later_today_in_eastern_time(monkeypatch):
    rows = {pid: {"name": n, "position": "WR", "team": t} for pid, n, t in
            [("a", "Ja'Marr Chase", "CIN"), ("b", "Josh Allen", "BUF"), ("c", "Patrick Mahomes", "KC"), ("d", "CeeDee Lamb", "DAL")]}
    _patch_games(
        monkeypatch,
        {
            "CIN": _game(NOW - timedelta(hours=1)),  # live
            "BUF": _game(NOW + timedelta(hours=8)),  # 8:00 PM ET today
            "KC": _game(NOW + timedelta(days=1)),  # tomorrow
            "DAL": _game(NOW - timedelta(days=1), played=True),  # done
        },
    )
    out = desk.playing_today(roster_rows=rows, starter_ids=["a", "b", "c", "d", "0"], games=pd.DataFrame(), week=9, season=2026, now=NOW)
    assert [(p["player_id"], p["status"]) for p in out] == [("a", "live"), ("b", "upcoming")]
    assert out[0]["name"] == "J. Chase"


def test_top_action_prefers_a_lineup_problem_then_the_waiver_add_then_the_trade_idea():
    risk = {"tone": "risk", "headline": "Check Matchup: J. Chase is out", "why": "why", "route": "matchup", "player_id": "a"}
    ok = {"tone": "positive", "headline": "Your lineup looks set", "why": "x", "route": "matchup"}
    waiver = {"player_id": "w", "name": "Waiver Guy", "reason": "Fills WR3."}
    trade = {"headline": "Get Star Back", "partner_team_name": "R"}
    assert desk.pick_top_action(lineup_row=risk, waiver=waiver, trade=trade)["kind"] == "lineup"
    top = desk.pick_top_action(lineup_row=ok, waiver=waiver, trade=trade)
    assert top["kind"] == "waiver" and top["headline"] == "Top add: W. Guy" and top["route"] == "waivers"
    assert desk.pick_top_action(lineup_row=None, waiver=None, trade=trade)["route"] == "trade_hub"
    assert desk.pick_top_action(lineup_row=ok, waiver=None, trade=None) is None


def test_off_season_league_returns_nothing(monkeypatch):
    monkeypatch.setattr(desk.sleeper, "get_league", lambda _id: {"status": "complete", "settings": {"leg": 18}})
    assert desk.build_desk_extras(league_id="L", lens="Dynasty", sleeper_username="gm", players_db_path="/nonexistent.db") == {}


def test_a_live_starter_carries_his_points_and_an_upcoming_one_does_not(monkeypatch):
    rows = {pid: {"name": n, "position": "WR", "team": t} for pid, n, t in [("a", "Ja'Marr Chase", "CIN"), ("b", "Josh Allen", "BUF")]}
    _patch_games(monkeypatch, {"CIN": _game(NOW - timedelta(hours=1)), "BUF": _game(NOW + timedelta(hours=8))})
    points = desk._starter_points({"starters": ["a", "b", "0"], "starters_points": [12.34, 0.0, 0.0]})
    assert points == {"a": 12.34, "b": 0.0}
    out = desk.playing_today(roster_rows=rows, starter_ids=["a", "b"], games=pd.DataFrame(), week=9, season=2026, now=NOW, starter_points=points)
    assert out[0]["points"] == 12.34 and "points" not in out[1]
    plain = desk.playing_today(roster_rows=rows, starter_ids=["a"], games=pd.DataFrame(), week=9, season=2026, now=NOW)
    assert "points" not in plain[0]


def test_nfl_games_are_one_per_game_with_scores_only_once_started():
    board = {
        "teams": {
            "BUF": {"state": "in", "opponent": "NE", "is_home": True, "team_score": 24, "opponent_score": 17, "label": "Q4 2:11"},
            "NE": {"state": "in", "opponent": "BUF", "is_home": False, "team_score": 17, "opponent_score": 24, "label": "Q4 2:11"},
            "CIN": {"state": "pre", "opponent": "PIT", "is_home": False, "team_score": 0, "opponent_score": 0, "label": None},
        }
    }
    out = desk.nfl_games(board, {"BUF", "NE", "CIN"})
    assert len(out) == 2
    buf = next(g for g in out if g["home"] == "BUF")
    assert (buf["away"], buf["home_score"], buf["away_score"], buf["label"]) == ("NE", 24, 17, "Q4 2:11")
    cin = next(g for g in out if g["away"] == "CIN")
    assert cin["home"] == "PIT" and cin["away_score"] is None and cin["home_score"] is None
    assert desk.nfl_games(None, {"BUF"}) == [] and desk.nfl_games(board, set()) == []


def test_week_games_lists_every_game_flags_user_starters_and_states():
    board = {
        "week": 16,
        "season": 2026,
        "season_type": "regular",
        "teams": {
            "BUF": {"state": "in", "status_name": "STATUS_IN_PROGRESS", "opponent": "NE", "is_home": True, "team_score": 24, "opponent_score": 17, "label": "Q4 2:11", "kickoff_at": "2026-12-27T18:00Z"},
            "NE": {"state": "in", "status_name": "STATUS_IN_PROGRESS", "opponent": "BUF", "is_home": False, "team_score": 17, "opponent_score": 24, "label": "Q4 2:11", "kickoff_at": "2026-12-27T18:00Z"},
            "KC": {"state": "in", "status_name": "STATUS_HALFTIME", "opponent": "SF", "is_home": True, "team_score": 10, "opponent_score": 7, "label": "Half"},
            "SF": {"state": "in", "status_name": "STATUS_HALFTIME", "opponent": "KC", "is_home": False, "team_score": 7, "opponent_score": 10, "label": "Half"},
            "DAL": {"state": "pre", "status_name": "STATUS_SCHEDULED", "opponent": "JAX", "is_home": True, "team_score": 0, "opponent_score": 0, "label": None},
            "JAX": {"state": "pre", "status_name": "STATUS_SCHEDULED", "opponent": "DAL", "is_home": False, "team_score": 0, "opponent_score": 0, "label": None},
            "LV": {"state": "in", "status_name": "STATUS_DELAYED", "delayed": True, "opponent": "TEN", "is_home": True, "team_score": 3, "opponent_score": 0, "label": "Q1 4:00"},
            "TEN": {"state": "in", "status_name": "STATUS_DELAYED", "delayed": True, "opponent": "LV", "is_home": False, "team_score": 0, "opponent_score": 3, "label": "Q1 4:00"},
            "ATL": {"state": "post", "status_name": "STATUS_FINAL", "opponent": "TB", "is_home": True, "team_score": 20, "opponent_score": 27, "label": "Final"},
        },
    }
    mine = {"NE": [{"player_id": "1", "name": "C. Jones", "position": "RB", "team": "NE", "leagues": [{"league_id": "L1", "league_name": "One"}]}]}
    out = desk.week_games(board, week=16, season=2026, starters_by_team=mine, now=NOW)
    by = {g["home"]: g for g in out}
    assert len(out) == 5
    assert [by[t]["state"] for t in ("BUF", "KC", "DAL", "LV", "ATL")] == ["live", "halftime", "before", "delayed", "final"]
    assert by["BUF"]["has_your_starters"] and by["BUF"]["your_starters"][0]["leagues"][0]["league_id"] == "L1"
    assert by["KC"]["has_your_starters"] is False and by["KC"]["your_starters"] == []  # still listed, flagged
    assert by["DAL"]["home_score"] is None and by["BUF"]["home_score"] == 24 and by["BUF"]["kickoff_at"] == "2026-12-27T18:00Z"
    # The existing glance helper is untouched.
    assert desk.nfl_games(board, {"BUF"})[0]["state"] == "in"


def test_week_games_without_board_falls_back_to_schedule_and_ignores_other_weeks_board():
    df = pd.DataFrame(
        [{"season": 2026, "week": 16, "game_type": "REG", "home_team": "BUF", "away_team": "NE", "gameday": "2026-12-27", "gametime": "13:00", "home_score": None, "away_score": None, "game_id": "g1"}]
    )
    early = datetime(2026, 12, 27, 15, 0, tzinfo=timezone.utc)
    out = desk.week_games(None, week=16, season=2026, games=df, now=early)
    assert len(out) == 1 and out[0]["state"] == "before" and out[0]["scores_available"] is False and out[0]["kickoff_at"]
    wrong_week = {"week": 15, "season": 2026, "teams": {"BUF": {"state": "post", "opponent": "NE", "is_home": True, "team_score": 1, "opponent_score": 0}}}
    assert desk.week_games(wrong_week, week=16, season=2026, games=df, now=early)[0]["state"] == "before"
    assert desk.week_games(None, week=16, season=2026, games=None, now=early) == []
