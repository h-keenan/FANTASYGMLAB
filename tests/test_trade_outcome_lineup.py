"""Did this trade work: judged by what it did to the lineup, in the league's own scoring, not a raw sum."""

from datetime import datetime, timezone

import pandas as pd

from modules import trade_outcome_results as tor

REC = "2026-10-01T12:00:00+00:00"
NOW = datetime(2026, 12, 20, tzinfo=timezone.utc)  # week 5 trade, weeks 6+ count
AFTER = 4


def _weeks(rosters, pts, weeks=range(5, 13), roster_id=1):
    """Sleeper-shaped matchups: my roster plus a partner roster holding nobody of mine."""
    return {
        w: [
            {"roster_id": roster_id, "players": list(rosters), "players_points": {p: pts[p] for p in rosters}},
            {"roster_id": 2, "players": ["other"], "players_points": {"other": 5.0}},
        ]
        for w in weeks
    }


def _effect(roster, pts, pos, recv, sent, slots):
    m = _weeks(roster, {**pts})
    # Sent players are rostered by the partner: their points live on that roster.
    for w in m:
        for p in sent:
            m[w][1]["players"].append(p)
            m[w][1]["players_points"][p] = pts[p]
    return tor.lineup_effect_after_trade(
        receive_ids=recv, send_ids=sent, matchups_by_week=m, positions=pos, slots=slots, after_week=AFTER
    )


def _result(effect, send, receive, values=None):
    ts = {
        "send": [{"player_id": p, "name": p, "value_score": 1000} for p in send],
        "receive": [{"player_id": p, "name": p, "value_score": 1000} for p in receive],
    }
    weekly = {p: {"weekly": [{"week": w, "fantasy_points_ppr": 10.0} for w in range(1, 18)]} for p in send + receive}
    return tor.compute_trade_result(
        trade_summary=ts, outcome_recorded_at=REC, current_value_by_player=values or {},
        stats_by_season={2026: weekly}, now=NOW, lineup=effect,
    )


def test_two_for_one_that_gains_six_a_week_reads_as_working():
    pts = {"c": 18.0, "d": 9.0, "x": 3.0, "a": 11.0, "b": 10.0}
    pos = {p: "WR" for p in pts}
    eff = _effect(["c", "d", "x"], pts, pos, ["c"], ["a", "b"], {"WR": 2})
    assert eff["weeks_counted"] == 8
    assert eff["net_points"] / eff["weeks_counted"] == 6.0
    res = _result(eff, ["a", "b"], ["c"])
    assert res["verdict"] == "worked_out"
    assert res["production"]["basis"] == "lineup"
    assert res["production"]["avg_net_per_week"] == 6.0


def test_one_for_three_that_loses_eight_a_week_does_not_work():
    pts = {"x": 7.0, "y": 7.0, "z": 7.0, "a": 15.0}
    pos = {p: "WR" for p in pts}
    eff = _effect(["x", "y", "z"], pts, pos, ["x", "y", "z"], ["a"], {"WR": 1})
    assert eff["net_points"] / eff["weeks_counted"] == -8.0
    assert _result(eff, ["a"], ["x", "y", "z"])["verdict"] == "didnt_pan_out"


def test_two_for_one_that_loses_and_one_for_three_that_gains_read_the_other_way():
    pts = {"c": 8.0, "d": 2.0, "a": 11.0, "b": 10.0}
    lose = _effect(["c", "d"], pts, {p: "WR" for p in pts}, ["c"], ["a", "b"], {"WR": 2})
    assert lose["net_points"] / lose["weeks_counted"] == -11.0
    assert _result(lose, ["a", "b"], ["c"])["verdict"] == "didnt_pan_out"
    pts = {"x": 12.0, "y": 11.0, "z": 10.0, "a": 5.0}
    gain = _effect(["x", "y", "z"], pts, {p: "WR" for p in pts}, ["x", "y", "z"], ["a"], {"WR": 3})
    assert gain["net_points"] / gain["weeks_counted"] == 28.0
    assert _result(gain, ["a"], ["x", "y", "z"])["verdict"] == "worked_out"


def test_second_quarterback_counts_in_superflex_and_not_in_a_one_qb_league():
    pts = {"q1": 25.0, "q2": 18.0, "w": 12.0, "bench": 3.0}
    pos = {"q1": "QB", "q2": "QB", "w": "WR", "bench": "WR"}
    # Sent q2 for w.
    sf = _effect(["q1", "w", "bench"], pts, pos, ["w"], ["q2"], {"QB": 1, "SUPER_FLEX": 1})
    assert sf["net_points"] / sf["weeks_counted"] == -6.0
    one_qb = _effect(["q1", "w", "bench"], pts, pos, ["w"], ["q2"], {"QB": 1, "FLEX": 1})
    assert one_qb["net_points"] / one_qb["weeks_counted"] == 9.0


def test_te_premium_points_decide_not_ppr():
    # Points are the league's own: the TE scores 14 in this league (premium) and would score 9 in plain PPR.
    pts = {"te": 14.0, "wr": 10.0, "bench": 2.0}
    pos = {"te": "TE", "wr": "WR", "bench": "TE"}
    eff = _effect(["te", "bench"], pts, pos, ["te"], ["wr"], {"TE": 1})
    # Without the trade the TE slot is the bench TE (2), the WR has no slot: the TE is worth 12 a week.
    assert eff["net_points"] / eff["weeks_counted"] == 12.0


def test_no_matchup_weeks_or_no_slots_gives_no_lineup():
    assert tor.lineup_effect_after_trade(
        receive_ids=["c"], send_ids=["a"], matchups_by_week={}, positions={}, slots={"WR": 1}, after_week=AFTER
    ) is None
    assert tor.lineup_effect_after_trade(
        receive_ids=["c"], send_ids=["a"], matchups_by_week=_weeks(["c"], {"c": 5.0}), positions={"c": "WR"},
        slots={}, after_week=AFTER,
    ) is None


def test_without_a_lineup_a_raw_points_sum_is_never_a_verdict():
    # The 1-for-3 the old sum called a win (three 7s against one 15 is +6 raw) has no points verdict without a lineup.
    res = _result(None, ["a"], ["x", "y", "z"])
    assert res["status"] == "insufficient_data"
    assert res["verdict"] is None
    # The value half still judges on its own, at low confidence, with no points signal.
    valued = _result(None, ["a"], ["x", "y", "z"], values={"a": 500, "x": 1500, "y": 1500, "z": 1500})
    assert valued["production"] is None
    assert valued["confidence"] == "low"


def test_lineup_for_row_needs_the_leagues_own_season(monkeypatch):
    calls = []
    monkeypatch.setattr(tor.sleeper, "get_matchups", lambda lid, wk: calls.append(wk) or [])
    df = pd.DataFrame({"player_id": ["a"], "position": ["WR"]})
    league = {"season": "2025", "roster_positions": ["WR"]}
    rec = datetime(2026, 10, 1, tzinfo=timezone.utc)
    assert tor._lineup_for_row({"send": [], "receive": []}, rec, "L1", league, df, {}) is None
    assert calls == []  # no provider call for a league from another season


def test_counting_stops_once_a_received_player_is_moved_on():
    # Got c for a. From week 9 another team holds c: what he was traded for must not count next to a.
    pts = {"c": 18.0, "z": 17.0, "a": 11.0, "other": 5.0}
    m = _weeks(["c"], pts, weeks=range(5, 9))
    for w in range(9, 13):
        m[w] = [
            {"roster_id": 1, "players": ["z"], "players_points": {"z": 17.0}},
            {"roster_id": 2, "players": ["c"], "players_points": {"c": 18.0}},
        ]
    for w in range(5, 9):
        m[w][1]["players"].append("a")
        m[w][1]["players_points"]["a"] = 11.0
    eff = tor.lineup_effect_after_trade(
        receive_ids=["c"], send_ids=["a"], matchups_by_week=m, positions={p: "WR" for p in pts},
        slots={"WR": 2}, after_week=AFTER,
    )
    assert [w["week"] for w in eff["weeks"]] == [5, 6, 7, 8]


def test_a_week_still_being_played_is_not_counted(monkeypatch):
    asked = []
    monkeypatch.setattr(
        tor.sleeper, "get_matchups",
        lambda lid, wk: asked.append(wk) or _weeks(["c"], {"c": 9.0}, weeks=[wk])[wk],
    )
    df = pd.DataFrame({"player_id": ["a", "c"], "position": ["WR", "WR"]})
    league = {"season": "2026", "roster_positions": ["WR"], "settings": {"last_scored_leg": 7}}
    rec = datetime(2026, 10, 6, 12, tzinfo=timezone.utc)  # week 5
    trade = {"send": [{"player_id": "a", "name": "a"}], "receive": [{"player_id": "c", "name": "c"}]}
    eff = tor._lineup_for_row(trade, rec, "L1", league, df, {})
    assert asked == [6, 7]
    assert eff["weeks_counted"] == 2
