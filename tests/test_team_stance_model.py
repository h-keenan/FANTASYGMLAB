"""The automatic team stance weighs the season, the lineup and the long-term profile (modules/team_stance_model.py).

Origin: an 8-5 team with ~100% playoff odds, week 14, read "rebuild" because ``refine_team_directions`` chose from
roster-only ranks and never looked at the season (Sleeper league 1353858597108350976, "Goy King")."""

from __future__ import annotations

import pandas as pd
import pytest

from modules import team_eval, team_stance_model as tsm, trade_posture

ORDER = ["tank", "rebuild", "retool", "fringe_contender", "contender"]


def _records(spec):
    return {str(i + 1): {"wins": w, "losses": l, "ties": 0, "fpts": pf} for i, (w, l, pf) in enumerate(spec)}


# The War Room, week 14 (10 teams, 6 playoff spots): (wins, losses, points for)
WAR_ROOM = [(5, 8, 1556), (7, 6, 1655), (3, 10, 1607), (4, 9, 1479), (9, 4, 1897), (8, 5, 1648), (6, 7, 1692),
            (8, 5, 1761), (9, 4, 1756), (6, 7, 1594)]
GOY_KING = "8"


def _frame(season_phase="regular_season", records=WAR_ROOM, played=13, left=1.0, ranks=None):
    """A rankings frame: team 8 has a weak starter group (rank 8 of 10) but a young, pick-rich profile."""

    recs = _records(records)
    states = tsm.competitive_states(recs, playoff_teams=6, games_left=left)
    weight = tsm.calendar_weight(season_phase, played, left)
    rows = []
    for i, (w, l, pf) in enumerate(records):
        rid = i + 1
        rank = (ranks or {}).get(rid, rid)
        st = states[str(rid)]
        rows.append({
            "roster_id": rid, "team_name": f"T{rid}", "strategy": "retool",
            "total_score": 100 - rank, "starter_score": 100 - rank, "bench_score": 100 - rank,
            "current_roster_score": 100 - rank, "avg_age": 30 - rank if rid == 8 else 26 + rank * 0.1,
            "draft_capital": 50 - rank if rid == 8 else 10,
            "rank": rank, "starter_rank": rank, "bench_rank": rank, "current_roster_rank": rank,
            "age_rank": 1 if rid == 8 else rank + 1, "draft_capital_rank": 1 if rid == 8 else rank + 1,
            "season_phase": season_phase, "season_weight": weight, "season_state": st["state"],
            "season_reach": st["reach"], "season_record": f"{w}-{l}", "season_points_rank": st["points_rank"],
            "season_games": st["games"],
        })
    return pd.DataFrame(rows)


def _strategy(frame, rid):
    return team_eval.refine_team_directions(frame).set_index("roster_id").loc[rid, "strategy"]


def test_goy_king_shape_in_week_14_never_reads_rebuild():
    frame = _frame()
    assert _strategy(frame, 8) in ("fringe_contender", "contender")
    reason = team_eval.refine_team_directions(frame).set_index("roster_id").loc[8, "strategy_reason"]
    assert "8-5" in reason and "playoff" in reason and "lineup 8th of 10" in reason


def test_same_roster_reads_rebuild_in_the_offseason_where_the_long_term_profile_leads():
    """The roster-only read is unchanged when the season does not count: the old behaviour is kept, not relaxed."""

    frame = _frame(season_phase="offseason", played=0, left=0.0)
    assert _strategy(frame, 8) == "rebuild"


def test_the_same_team_out_of_the_race_late_still_reads_rebuild():
    losing = [(r[0], r[1], r[2]) for r in WAR_ROOM]
    losing[7] = (3, 10, 1300)
    frame = _frame(records=losing)
    assert _strategy(frame, 8) in ("rebuild", "tank")


def test_in_season_floor_holds_against_any_roster_reading():
    for rank in range(1, 11):
        frame = _frame(ranks={8: rank})
        row = team_eval.refine_team_directions(frame).set_index("roster_id").loc[8]
        assert row["strategy"] not in ("rebuild", "tank"), (rank, row["strategy"])


def test_elite_roster_out_of_the_race_is_not_below_retool():
    losing = list(WAR_ROOM)
    losing[0] = (3, 10, 1400)
    frame = _frame(records=losing, ranks={1: 1})
    assert ORDER.index(_strategy(frame, 1)) >= ORDER.index("retool")


def test_early_season_record_is_noise_roster_leads():
    frame = _frame(played=2, left=12.0, records=[(2, 0, 250)] + [(1, 1, 220)] * 9, ranks={1: 10})
    assert tsm.calendar_weight("regular_season", 2, 12) < 0.25
    assert _strategy(frame, 1) in ("rebuild", "tank", "retool")


def test_calendar_weight_ramps_with_the_season_and_is_zero_offseason():
    assert tsm.calendar_weight("offseason", 0, 0) == 0
    assert tsm.calendar_weight("regular_season", 1, 13) < tsm.calendar_weight("regular_season", 8, 6) < tsm.calendar_weight(
        "regular_season", 13, 1
    )
    assert tsm.calendar_weight("playoffs", 14, 0) >= tsm.calendar_weight("regular_season", 13, 1) - 0.05


def test_playoff_reach_reads_standings_and_games_left():
    others = [(w, pf) for w, _l, pf in WAR_ROOM if (w, pf) != (8, 1761)]
    assert tsm.playoff_reach(8, 1761, others, playoff_teams=6, games_left=1) > 0.95
    assert tsm.playoff_reach(3, 1300, others, playoff_teams=6, games_left=1) < 0.05
    assert tsm.playoff_reach(6, 1600, others, playoff_teams=6, games_left=12) == pytest.approx(0.5, abs=0.35)


def test_declared_stance_still_wins_and_auto_exposes_its_factors():
    reason = "8-5, 2nd in points, in the playoff field; lineup 8th of 10; young core and picks"
    auto = trade_posture.resolve_posture(auto_strategy="fringe_contender", auto_reason=reason, power_rank=8, league_size=10)
    assert auto["source"] == "auto" and reason in auto["why"] and auto["factors"] == reason
    declared = trade_posture.resolve_posture(declared_strategy="rebuild", auto_strategy="fringe_contender", auto_reason=reason)
    assert declared["source"] == "declared" and declared["key"] == "rebuild" and declared["factors"] == ""


def test_summary_attaches_neutral_columns_without_records():
    out = team_eval._attach_season_state(pd.DataFrame([{"roster_id": 1}]), {}, {})
    assert out.loc[0, "season_weight"] == 0.0 and out.loc[0, "season_phase"] == "offseason"


def test_season_phase_from_league_fields():
    live = {"status": "in_season", "settings": {"leg": 14, "playoff_week_start": 15}}
    assert tsm.season_phase(live, games_played=13) == "regular_season"
    assert tsm.season_phase({"status": "in_season", "settings": {"leg": 15, "playoff_week_start": 15}}, games_played=14) == "playoffs"
    assert tsm.season_phase({"status": "complete", "settings": {"leg": 18}}, games_played=14) == "offseason"
    assert tsm.season_phase({"status": "pre_draft", "settings": {}}, games_played=0) == "offseason"
