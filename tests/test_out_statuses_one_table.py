"""Win probability reads who is ruled out from the one injury table, so every spelling the table knows counts."""

import pytest

from modules import injury_status, matchup_win_probability as wp


def _starter(status, **extra):
    return {
        "position": "WR", "slot": "WR", "game_started": False, "injury_status": status,
        "projection": {"status": "ok", "point_estimate": 12.0, "mean_estimate": 13.0, "low": 6.0, "high": 20.0},
        **extra,
    }


@pytest.mark.parametrize("status", ["Out", "IR", "Inactive", "PUP", "Suspended", "Sus", "NFI", "COV", "DNR", "Injured Reserve"])
def test_a_player_the_table_rules_out_adds_nothing_before_kickoff(status):
    assert injury_status.is_ruled_out("", status)
    assert wp.starter_expected_points(_starter(status)) == 0.0


@pytest.mark.parametrize("status", [None, "", "Active", "Questionable", "Doubtful"])
def test_a_player_the_table_does_not_rule_out_keeps_his_projection(status):
    assert not injury_status.is_ruled_out("", status)
    assert wp.starter_expected_points(_starter(status)) == 12.0


def test_a_mid_game_exit_reads_the_same_table():
    assert wp._has_exited(_starter("Sus"))
    assert not wp._has_exited(_starter("Questionable"))
    assert wp._has_exited(_starter(None, exited_game=True))
