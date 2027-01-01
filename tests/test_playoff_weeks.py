"""One rule for the real fantasy playoff weeks (Sleeper playoff_round_type 0 / 1 / 2)."""

import pytest

from modules import playoff_weeks, trade_grade, waiver_context


@pytest.mark.parametrize(
    "teams,round_type,weeks",
    [(6, 0, 3), (6, None, 3), (6, 1, 4), (6, 2, 6), (4, 0, 2), (4, 1, 3), (4, 2, 4), (2, 1, 2), (0, 0, 3), (None, 1, 4)],
)
def test_week_count(teams, round_type, weeks):
    settings = {"playoff_teams": teams, "playoff_round_type": round_type}
    assert playoff_weeks.playoff_week_count(settings) == weeks


def test_unknown_round_type_reads_as_one_week_rounds():
    assert playoff_weeks.playoff_week_count({"playoff_teams": 6, "playoff_round_type": "x"}) == 3
    assert playoff_weeks.playoff_week_count(None) == 3


def test_last_week():
    assert playoff_weeks.playoff_last_week({"playoff_teams": 6, "playoff_round_type": 1}, 14) == 17


def test_waiver_context_counts_the_two_week_final():
    league = {"settings": {"playoff_week_start": 14, "playoff_teams": 6, "playoff_round_type": 1}}
    assert waiver_context.playoff_week_count(league) == 4
    assert waiver_context.playoff_week_count({"settings": {"playoff_teams": 6}}) == 3
    assert waiver_context.playoff_week_count({}) == 3


def test_trade_window_reaches_the_two_week_final():
    base = {"playoff_week_start": 14, "playoff_teams": 6, "league_size": 12, "current_week": 10}
    assert trade_grade.season_window(base).last_week == 16
    assert trade_grade.season_window({**base, "playoff_round_type": 0}).last_week == 16
    assert trade_grade.season_window({**base, "playoff_round_type": 1}).last_week == 17
    assert trade_grade.season_window({**base, "playoff_round_type": 2}).last_week == 17  # capped at the 17-week season
