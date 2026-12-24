"""modules.league_integrity_data: the Sleeper-fetching wrapper, with fake
Sleeper calls (no network, no players database)."""

from __future__ import annotations

from unittest.mock import patch

import pandas as pd

from modules import league_integrity_data as data
from tests.test_league_integrity import TEAMS, _tank_lineups, build


def _run(status="in_season", leg=7, **extra_settings):
    built = build(_tank_lineups())
    league = {**built["league"], "status": status, "season": "2026",
              "settings": {**built["league"]["settings"], "leg": leg, **extra_settings}}
    players = {p: {"full_name": m["name"], "position": m["position"], "team": "XXX"} for p, m in built["player_meta"].items()}
    with patch("modules.sleeper.get_league", return_value=league), \
            patch("modules.sleeper.get_rosters", return_value=built["rosters"]), \
            patch("modules.sleeper.get_league_roster_profiles", return_value=built["profiles"]), \
            patch("modules.sleeper.get_matchups", side_effect=lambda lid, w: built["weekly"].get(w, [])), \
            patch("modules.sleeper.get_players", return_value=players), \
            patch("modules.sleeper.get_transactions", return_value=[]), \
            patch("modules.league_value_settings.build_valued_players_frame_cached", return_value=pd.DataFrame()), \
            patch("modules.nfl_schedule.team_bye_week", return_value=None):
        return data._build("L1", "record", "unused.db", 0)


def test_build_reads_weeks_before_current_leg_only():
    report = _run(leg=7)
    assert report["weeks_evaluated"] == 6 and report["week"] == 7
    tanker = next(t for t in report["teams"] if t["roster_id"] == 6)
    assert tanker["band"] == "worth_a_look"  # lineup only; no transactions fetched


def test_offseason_league_reports_offseason():
    assert _run(status="pre_draft", leg=0)["reason"] == "offseason"


def test_report_carries_the_league_calendar():
    built = build(_tank_lineups())
    with_deadline = {**built["league"], "status": "in_season", "season": "2026",
                     "settings": {**built["league"]["settings"], "leg": 7, "trade_deadline": 11, "playoff_week_start": 15}}
    cal = data.calendar_payload(with_deadline)
    assert cal["trade_deadline_week"] == 11 and cal["current_week"] == 7
    assert cal["weeks_to_deadline"] == 4 and cal["deadline_phase"] == "open"
    assert cal["playoff_week_start"] == 15 and cal["regular_season_weeks"] == 14
    # 99 means "no deadline" (modules.league_calendar), never shown as week 99.
    none = data.calendar_payload({"status": "in_season", "settings": {"trade_deadline": 99, "leg": 3}})
    assert none["trade_deadline_week"] is None and none["playoff_week_start"] is None
    assert _run(leg=7)["calendar"]["current_week"] == 7
    assert _run(status="pre_draft", leg=0)["calendar"]["in_season"] is False


# Fantasy playoffs (Revivalry, 2026-12-24): the calendar said Week 16 while
# League Integrity and the Lineup Check both said the season had not started.
def test_playoff_weeks_build_a_real_report_not_offseason():
    for status in ("in_season", "post_season"):
        for leg in (15, 16):
            report = _run(status=status, leg=leg, playoff_week_start=15)
            assert report.get("reason") != "offseason", (status, leg)
            assert report["week"] == leg
            assert report["weeks_evaluated"] <= 14  # regular season only
            assert report["calendar"]["season_phase"] == "playoffs"
            assert report["calendar"]["playoff_round"] == leg - 14


def test_week_carried_in_settings_week_when_leg_is_zero():
    report = _run(status="in_season", leg=0, week=16, playoff_week_start=15)
    assert report.get("reason") != "offseason" and report["week"] == 16


def test_complete_league_with_playoffs_over_still_reports():
    report = _run(status="complete", leg=17, playoff_week_start=15)
    assert report.get("reason") != "offseason" and report["week"] is None


def test_in_season_without_any_week_is_an_honest_empty_state():
    assert _run(status="in_season", leg=0)["reason"] == "offseason"


def test_calendar_and_lineup_week_share_one_definition():
    from services import mobile_api_service as api
    from modules import league_calendar as cal

    for status, leg, week, phase in [
        ("in_season", 16, None, "playoffs"), ("post_season", 16, None, "playoffs"),
        ("in_season", 0, 16, "playoffs"), ("in_season", 14, None, "regular_season"),
        ("complete", 17, None, "offseason"), ("pre_draft", 0, None, "offseason"),
    ]:
        league = {"status": status, "settings": {"leg": leg, "week": week, "playoff_week_start": 15}}
        payload = data.calendar_payload(league)
        lineup_week = api._league_current_lineup_week(league)
        assert cal.season_phase(league) == payload["season_phase"] == phase
        assert (lineup_week or None) == cal.live_week(league)
        assert (payload["current_week"] if payload["in_season"] else None) == (lineup_week or None)
