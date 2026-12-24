from modules.sim.game_rival import rival_data
from modules.wrapped_rival import rival_data as real_rival_data


def g(week, pts, opp_pts, opponent):
    return {"week": week, "pts": pts, "opp_pts": opp_pts, "opponent": opponent}


def test_most_met_opponent_wins_then_tightest_series():
    games = [g(1, 100, 90, "A"), g(2, 80, 85, "B"), g(3, 90, 91, "B"), g(4, 100, 50, "C"), g(5, 70, 71, "A")]
    out = rival_data(games)
    # A and B both met twice; A's total margin (11) is wider than B's (6), so B is the tightest series.
    assert out["opponent"] == "B" and out["meetings"] == 2
    assert (out["wins"], out["losses"], out["ties"]) == (0, 2, 0)
    assert out["closest_win"] is None and out["closest_loss"] == {"week": 3, "margin": 1.0}


def test_no_repeat_meetings_falls_back_to_closest_game():
    out = rival_data([g(1, 100, 60, "A"), g(2, 80, 82, "B"), g(3, 90, 40, "C")])
    assert out["opponent"] == "B" and out["meetings"] == 1


def test_missing_scores_and_empty_give_none():
    assert rival_data([]) is None
    assert rival_data([g(1, 100, None, "A"), {"week": 2, "pts": 1, "opp_pts": 2, "opponent": None}]) is None


def test_the_real_league_copy_picks_exactly_like_the_sim_copy():
    cases = [
        [g(1, 100, 90, "A"), g(2, 80, 85, "B"), g(3, 90, 91, "B"), g(4, 100, 50, "C"), g(5, 70, 71, "A")],
        [g(1, 100, 60, "A"), g(2, 80, 82, "B"), g(3, 90, 40, "C")],
        [g(1, 88.5, 88.5, "A"), g(2, 70, 72, "A")],
        [g(1, 100, None, "A")],
        [],
    ]
    for games in cases:
        assert real_rival_data(games) == rival_data(games)
