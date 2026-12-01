"""Hot-path memos added in perf pass 3: they must be exact (same result as a fresh compute) and never alias across inputs."""

from __future__ import annotations

import pandas as pd

from modules import faab, news_signal, player_projections as pp


def _players():
    return {"1": {"position": "QB", "team": "KC"}, "2": {"position": "WR", "team": "KC"}}


def _stats():
    return {"1": {"weekly": [{"week": 3, "pass_attempts": 30}]}}


def test_qb_attempts_identity_memo_hits_for_same_objects_and_recomputes_for_new_ones():
    players, stats = _players(), _stats()
    first = pp.team_qb_pass_attempts_by_week(players, stats)
    assert first == {"KC": {3: {"1": 30.0}}}
    assert pp.team_qb_pass_attempts_by_week(players, stats) is first
    other = pp.team_qb_pass_attempts_by_week(_players(), {"1": {"weekly": [{"week": 4, "pass_attempts": 12}]}})
    assert other == {"KC": {4: {"1": 12.0}}}
    assert pp.team_qb_pass_attempts_by_week(players, stats) == first  # slot moved on, recompute is still exact


def test_classify_contexts_memo_matches_uncached_and_returns_fresh_lists():
    text = "Coach says he is week-to-week with a hamstring injury"
    a = news_signal.classify_contexts(text)
    a.append("mutated")
    b = news_signal.classify_contexts(text)
    assert "mutated" not in b
    assert b == list(news_signal._classify_contexts_cached.__wrapped__(text))


def test_faab_narrow_columns_keep_the_scores_identical():
    frame = pd.DataFrame(
        {"position": ["RB", "WR", "QB"], "status": ["Active"] * 3, "injury_status": ["", "", ""], "value": [10.0, 5.0, 7.0], "junk": [1, 2, 3]}
    )
    assert faab._healthy_scores_by_position(frame, "value") == {"RB": (10.0,), "WR": (5.0,), "QB": (7.0,)}
    assert faab._healthy_scores_by_position(frame.drop(columns=["status", "injury_status"]), "value") == {"RB": (10.0,), "WR": (5.0,), "QB": (7.0,)}
