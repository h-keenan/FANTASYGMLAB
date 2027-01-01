"""A team's projected total is one number on the mean basis wherever it is shown."""

import pytest

from modules import matchup_win_probability as wp
from services import mobile_api_service as svc


def _starter(point, mean, position="RB", slot=None):
    return {
        "position": position, "slot": slot or position, "game_started": False,
        "projection": {"status": "ok", "point_estimate": point, "mean_estimate": mean, "low": point - 6, "high": point + 8},
    }


MINE = [_starter(12, 14), _starter(9, 11), _starter(15, 17.5, "WR"), _starter(8, 9.5, "WR")]
OPPONENT = [_starter(11, 13), _starter(10, 12), _starter(14, 16, "WR"), _starter(7, 8.5, "WR")]


def test_team_total_is_the_figure_the_win_probability_shows():
    result = wp.compute_live_win_probability(MINE, OPPONENT)
    assert result["my_projected_total"] == 52.0
    assert round(wp.team_projected_total(MINE), 1) == result["my_projected_total"]
    assert round(wp.team_projected_total(OPPONENT), 1) == result["opponent_projected_total"]
    # The point basis under-sums the same lineup, which the guillotine used to show.
    assert sum(wp.starter_expected_points(s) for s in MINE) == 44.0


def test_team_total_is_none_without_a_modeled_starter():
    assert wp.team_projected_total([]) is None
    assert wp.team_projected_total([{"position": "DEF", "projection": {"status": "no_team"}}]) is None


def test_position_edge_rows_add_up_to_the_team_totals():
    edges = svc._position_edges(MINE, OPPONENT)
    assert sum(item["my_points"] for item in edges) == pytest.approx(wp.team_projected_total(MINE))
    assert sum(item["opponent_points"] for item in edges) == pytest.approx(wp.team_projected_total(OPPONENT))
