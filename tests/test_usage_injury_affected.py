"""Usage trends must not read injury-affected games as a role change.

Real data only where the repo holds it: injury records come from the committed nflverse
reports + snapshots under data/injury_history, 2025 weekly rows from data/sleeper_player_stats_2025.json,
player identity from data/players.db (opened read-only).

Loveland note: the 2026 weekly Sleeper cache is not committed, so his weeks 1-9 below are the real
rows from that cache and weeks 10-11 are stand-in rows shaped like the drop coridian_ reported
(a short game right before he went Out). His injury context is real (committed reports + snapshots).
"""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path

import pytest

from modules import rankings
from modules import usage_trends as ut

ROOT = Path(__file__).resolve().parents[1]
STATS_2025 = json.loads((ROOT / "data" / "sleeper_player_stats_2025.json").read_text())
NO_ADV = {"available": False, "reason": "test"}

LOVELAND_REAL_WEEKS = [
    (1, 2, 0, 0.0, 0.867), (2, 3, 1, 1.3, 0.865), (3, 4, 4, 7.1, 0.792), (4, 9, 6, 11.7, 0.925),
    (5, 5, 2, 3.9, 0.797), (6, 7, 6, 18.5, 0.883), (7, 12, 7, 19.9, 0.841), (8, 9, 7, 11.5, 0.929),
    (9, 6, 4, 9.4, 0.869),
]
# Stand-ins (see module docstring): a normal week 10, then a short game in week 11 right before he was Out.
LOVELAND_STANDIN_WEEKS = [(10, 7, 5, 10.0, 0.86), (11, 1, 0, 1.0, 0.15)]


def _loveland_rows():
    return [
        {"week": w, "games_played": 1, "targets": t, "receptions": r, "fantasy_points_ppr": p, "snap_share": s}
        for w, t, r, p, s in LOVELAND_REAL_WEEKS + LOVELAND_STANDIN_WEEKS
    ]


def _flag_keys(profile):
    return [f["key"] for f in profile["flags"]]


def test_loveland_identity_from_players_db():
    con = sqlite3.connect(f"file:{ROOT / 'data' / 'players.db'}?mode=ro", uri=True)
    try:
        name, pos, team = con.execute("select name, position, team from players where player_id='12517'").fetchone()
    finally:
        con.close()
    assert (name, pos, team) == ("Colston Loveland", "TE", "CHI")


def test_loveland_real_injury_record_marks_the_out_stretch():
    ctx = ut.injury_context_for("12517", 2026)
    assert ctx is not None and {"nflverse", "snapshots"} <= set(ctx["sources"])
    # Official reports list him Out in weeks 13 and 14; our snapshots add week 12 (the reports had no row for it).
    assert {12, 13, 14} <= set(ctx["missed_weeks"])
    assert max(ctx["known_weeks"]) >= 14


def test_loveland_injury_shortened_game_is_not_role_shrinking():
    rows = _loveland_rows()
    ctx = ut.injury_context_for("12517", 2026)
    # Without injury history the old behavior reads the short game as a falling role.
    assert _flag_keys(ut.build_usage_profile("TE", rows, NO_ADV)) == ["role_shrinking"]
    profile = ut.build_usage_profile("TE", rows, NO_ADV, ctx)
    assert "role_shrinking" not in _flag_keys(profile)
    assert _flag_keys(profile) == ["injury_affected"]
    flag = profile["flags"][0]
    assert flag["label"] == "Injury-affected" and flag["tone"] == "neutral"
    assert "week 11" in flag["explanation"] and "—" not in flag["explanation"]
    assert profile["injury"]["affected_weeks"] == {"11": "left early"}
    assert profile["status"] == "ok" and profile["games_played"] == 11


def test_loveland_recency_gate_skips_the_injury_game():
    rows = _loveland_rows()
    weeks = ut.injury_affected_weeks_for("12517", rows, 2026)
    assert weeks == {11: "left early"}
    plain = rankings.compute_recency_features("TE", rows)
    fixed = rankings.compute_recency_features("TE", rows, injury_weeks=weeks)
    assert plain["recency_trend"] < fixed["recency_trend"]
    assert fixed["recency_formulation"].endswith(":injury_games_excluded")
    assert fixed["recency_sample_n"] == 10


@pytest.mark.parametrize("pid,asof,week", [("7569", 10, 9), ("10236", 10, 8), ("11600", 10, 7)])
def test_real_2025_injury_return_or_limited_games_do_not_read_as_shrinking(pid, asof, week):
    rows = [w for w in STATS_2025[pid]["weekly"] if w["week"] <= asof]
    pos = {"7569": "WR", "10236": "TE", "11600": "TE"}[pid]
    assert _flag_keys(ut.build_usage_profile(pos, rows, NO_ADV)) == ["role_shrinking"]
    ctx = ut.injury_context_for(pid, 2025)
    profile = ut.build_usage_profile(pos, rows, NO_ADV, ctx)
    assert _flag_keys(profile) == ["injury_affected"]
    assert str(week) in profile["injury"]["affected_weeks"]


def test_healthy_player_with_a_real_falling_role_is_still_flagged():
    # Jaxon Smith-Njigba, 2025 through week 12: falling snaps and points, no injury listing in the recent window.
    rows = [w for w in STATS_2025["9488"]["weekly"] if w["week"] <= 12]
    ctx = ut.injury_context_for("9488", 2025)
    assert ctx is not None
    profile = ut.build_usage_profile("WR", rows, NO_ADV, ctx)
    assert "role_shrinking" in _flag_keys(profile)
    assert not any(w in profile["injury"]["affected_weeks"] for w in map(str, range(9, 13)))


def test_unknown_injury_coverage_keeps_old_behavior_and_says_so():
    rows = _loveland_rows()
    assert ut.injury_context_for("12517", 1999) is None
    assert _flag_keys(ut.build_usage_profile("TE", rows, NO_ADV, None)) == ["role_shrinking"]
    # Weeks outside the known report coverage are listed as unknown, never guessed healthy or injured.
    ctx = {"weeks": {}, "missed_weeks": [], "known_weeks": [1, 2, 3], "sources": ["nflverse"]}
    profile = ut.build_usage_profile("TE", rows, NO_ADV, ctx)
    assert profile["injury"]["unknown_weeks"] == list(range(4, 12))
    assert _flag_keys(profile) == ["role_shrinking"]


def test_injury_note_never_replaces_a_role_expanding_call():
    rows = [
        {"week": w, "games_played": 1, "fantasy_points_ppr": 10.0, "snap_share": 0.55 if w <= 4 else 0.8}
        for w in range(1, 9)
    ]
    ctx = {"weeks": {2: "Limited"}, "missed_weeks": [], "known_weeks": list(range(1, 9)), "sources": ["nflverse"]}
    assert _flag_keys(ut.build_usage_profile("WR", rows, NO_ADV, ctx)) == ["role_expanding"]
