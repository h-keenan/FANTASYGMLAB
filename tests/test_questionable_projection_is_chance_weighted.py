"""What a Questionable player's projected number means: it is already weighted by his chance to play this week."""

import pytest

from modules import injury_status, player_projections as pp
from tests.test_player_projections import extended_schedule  # noqa: F401  (fixture)


def _rows():
    return [{"week": w, "games_played": 1, "fantasy_points_ppr": 14.0, "receptions": 5.0} for w in range(1, 6)]


def _project(injury, week=6):
    players = {"wr1": {"position": "WR", "team": "AAA", "injury_status": injury}}
    return pp.project_player_week(
        "wr1", week=week, season=2099, players=players, player_weekly_rows=_rows(), defense_strength={},
        team_qb_quality={}, weekly_stats={}, prior_weekly_rows=None, team_history=[],
    )


def test_this_weeks_questionable_projection_is_scaled_by_his_chance_to_play(extended_schedule):  # noqa: F811
    healthy = _project(None)
    questionable = _project("Questionable")
    chance = injury_status.ROWS_BY_KEY["questionable"].p_play
    assert questionable["status"] == healthy["status"] == "ok"
    # Weighted by p_play (0.70) and a small played-but-limited factor (~0.95, see player_projections): about 0.67.
    ratio = questionable["mean_estimate"] / healthy["mean_estimate"]
    assert chance * 0.9 < ratio <= chance
    assert questionable["point_estimate"] < healthy["point_estimate"]
