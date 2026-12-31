"""One rule for "which NFL week is it now": the Eastern rollover (Tuesday 06:00 ET), frozen-time proofs for both daylight-saving halves.

2026 kickoff is Thursday Sep 10, so week 2 begins Tuesday Sep 15 06:00 EDT (10:00 UTC) and week 15 begins Tuesday Dec 15 06:00 EST (11:00 UTC).
The UTC date flips on Monday evening in the US (during Monday Night Football), which is what these tests keep out.
"""

from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import patch

import pandas as pd
import pytest

from modules import season_clock as sc
from modules import sleeper

SUMMER_MNF = datetime(2026, 9, 15, 2, 0, tzinfo=timezone.utc)  # Mon Sep 14 22:00 EDT, week 1
SUMMER_AFTER = datetime(2026, 9, 15, 10, 30, tzinfo=timezone.utc)  # Tue 06:30 EDT, week 2
SUMMER_BEFORE = datetime(2026, 9, 15, 9, 30, tzinfo=timezone.utc)  # Tue 05:30 EDT, still week 1
WINTER_MNF = datetime(2026, 12, 15, 4, 0, tzinfo=timezone.utc)  # Mon Dec 14 23:00 EST, week 14
WINTER_AFTER = datetime(2026, 12, 15, 11, 30, tzinfo=timezone.utc)  # Tue 06:30 EST, week 15
WINTER_BEFORE = datetime(2026, 12, 15, 10, 30, tzinfo=timezone.utc)  # Tue 05:30 EST, still week 14


@pytest.fixture(autouse=True)
def offline(monkeypatch):
    monkeypatch.setenv(sc.OFFLINE_ENV, "1")


def freeze(monkeypatch, moment: datetime) -> None:
    monkeypatch.setattr(sc, "_now", lambda: moment)


@pytest.mark.parametrize(
    "moment,week",
    [(SUMMER_MNF, 1), (SUMMER_BEFORE, 1), (SUMMER_AFTER, 2), (WINTER_MNF, 14), (WINTER_BEFORE, 14), (WINTER_AFTER, 15)],
)
def test_week_at_an_instant_rolls_on_tuesday_morning_eastern(moment, week):
    assert sc.nfl_week_at(moment) == week


@pytest.mark.parametrize(
    "moment,week",
    [(SUMMER_MNF, 1), (SUMMER_AFTER, 2), (WINTER_MNF, 14), (WINTER_AFTER, 15)],
)
def test_the_week_now_follows_the_same_rule(monkeypatch, moment, week):
    freeze(monkeypatch, moment)
    assert sc.nfl_week() == week


def test_next_rollover_is_tuesday_0600_eastern_in_both_halves():
    assert sc.next_week_rollover(datetime(2026, 9, 13, 18, tzinfo=timezone.utc)) == datetime(2026, 9, 15, 10, tzinfo=timezone.utc)  # EDT
    assert sc.next_week_rollover(datetime(2026, 12, 13, 18, tzinfo=timezone.utc)) == datetime(2026, 12, 15, 11, tzinfo=timezone.utc)  # EST
    # Exactly at the rollover, and after it: the following Tuesday, never a zero-length week.
    assert sc.next_week_rollover(datetime(2026, 12, 15, 11, tzinfo=timezone.utc)) == datetime(2026, 12, 22, 11, tzinfo=timezone.utc)
    assert sc.next_week_rollover(datetime(2026, 9, 15, 18, tzinfo=timezone.utc)) == datetime(2026, 9, 22, 10, tzinfo=timezone.utc)
    # Across the November clock change: Sunday Nov 1 2026 falls back, so Tuesday Nov 3 is already EST.
    assert sc.next_week_rollover(datetime(2026, 11, 1, 12, tzinfo=timezone.utc)) == datetime(2026, 11, 3, 11, tzinfo=timezone.utc)


def _bye_games(bye: dict[str, int]) -> pd.DataFrame:
    rows = []
    for week in range(1, 19):
        for team, off in bye.items():
            if week != off:
                rows.append({"season": 2026, "week": week, "game_type": "REG", "home_team": team, "away_team": "ZZZ", "home_score": None, "away_score": None})
    return pd.DataFrame(rows)


@pytest.mark.parametrize(
    "moment,team,bye,on_bye",
    [
        (SUMMER_MNF, "DAL", 2, False),  # next week's bye is not this week's
        (SUMMER_AFTER, "DAL", 2, True),
        (WINTER_MNF, "DAL", 15, False),
        (WINTER_MNF, "CHI", 14, True),  # this week's bye stays this week's until the rollover
        (WINTER_AFTER, "DAL", 15, True),
    ],
)
def test_quick_view_bye_flag_follows_the_week_clock(monkeypatch, moment, team, bye, on_bye):
    from services import mobile_api_service as svc

    freeze(monkeypatch, moment)
    with patch("modules.nfl_schedule.load_games", return_value=_bye_games({team: bye})):
        assert svc._quick_view_bye(team) == (bye, on_bye)


def test_live_window_looks_up_the_week_by_the_eastern_clock(monkeypatch):
    from modules import live_policy

    asked: list[int] = []

    def kickoffs(season, week, games=None):
        asked.append(week)
        return []

    with patch("modules.nfl_schedule.load_games", return_value=None), patch("modules.nfl_schedule.week_kickoffs", side_effect=kickoffs), patch(
        "modules.sleeper.default_player_stats_season", return_value=2026
    ), patch("os.path.exists", return_value=True):
        live_policy.live_nfl_week(SUMMER_MNF)
        live_policy.live_nfl_week(WINTER_MNF)
    assert asked[0] == 1 and 14 in asked and 15 not in asked


@pytest.mark.parametrize("moment,week", [(SUMMER_MNF, 1), (WINTER_MNF, 14)])
def test_stats_of_the_week_being_played_are_not_cached_as_final(monkeypatch, moment, week):
    freeze(monkeypatch, moment)
    assert sleeper.weekly_stats_ttl(2026, week) == sleeper.WEEKLY_STATS_CURRENT_WEEK_TTL_SECONDS
    assert sleeper.weekly_stats_ttl(2026, week - 1 or 1) in (sleeper.WEEKLY_STATS_COMPLETED_TTL_SECONDS, sleeper.WEEKLY_STATS_CURRENT_WEEK_TTL_SECONDS)


def test_desk_check_offs_end_with_the_week(monkeypatch):
    from modules import desk_moves as dm

    def ms(moment: datetime) -> int:
        return int(moment.timestamp() * 1000)

    assert dm.week_end_ms(ms(datetime(2026, 9, 13, 18, tzinfo=timezone.utc))) == ms(datetime(2026, 9, 15, 10, tzinfo=timezone.utc))
    assert dm.week_end_ms(ms(datetime(2026, 12, 13, 18, tzinfo=timezone.utc))) == ms(datetime(2026, 12, 15, 11, tzinfo=timezone.utc))


@pytest.mark.parametrize(
    "day,week_now",
    [(datetime(2027, 2, 10, 15, tzinfo=timezone.utc), False), (datetime(2027, 5, 15, 15, tzinfo=timezone.utc), False), (datetime(2027, 8, 20, 15, tzinfo=timezone.utc), False), (datetime(2026, 11, 17, 15, tzinfo=timezone.utc), True)],
)
def test_imported_league_has_a_week_now_only_in_the_regular_season(monkeypatch, day, week_now):
    """ESPN keeps `current_week` at the last week played and every imported league says "in_season": between seasons the Matchup and Dashboard
    must not call last season's final week "this week" (the Sleeper path reads the league's own status; imported leagues have only the clock)."""

    from services import mobile_api_service as svc

    freeze(monkeypatch, day)
    sc.reset_cache()
    state = {"week": 11, "pairs": [{"a": 1, "b": 2, "a_points": 101.2, "b_points": 99.0}], "platform": "espn"}
    with patch("modules.external_matchups.week_state", return_value=state):
        got = svc._external_week_state("espn:1:2026", {"season": "2026"})
    assert (got is not None) is week_now


def test_imported_league_dashboard_has_no_week_between_seasons(monkeypatch):
    from services import mobile_api_service as svc

    freeze(monkeypatch, datetime(2027, 5, 15, 15, tzinfo=timezone.utc))
    sc.reset_cache()
    league = {"season": "2026", "status": "in_season", "settings": {"leg": 17, "num_teams": 10}}
    roster = {"roster_id": 1, "starters": ["1"]}
    new_league, new_roster = svc._external_dashboard_context("espn:1:2026", league, roster)
    assert new_league["settings"]["leg"] == 0 and new_league["settings"]["num_teams"] == 10
    assert new_roster == roster
