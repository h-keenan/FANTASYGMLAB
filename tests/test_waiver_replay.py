"""The waiver-board season replay: no-lookahead is proved, not assumed, and the outcome scoring is checked on a known case."""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from modules import waiver_replay as R

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

TEAMS = [f"T{i}" for i in range(14)]
POSITIONS = ["QB", "RB", "RB", "WR", "WR", "WR", "TE"]


def _table(seed: int = 1) -> tuple[pd.DataFrame, R.Meta]:
    rng = np.random.default_rng(seed)
    rows = []
    meta = R.Meta()
    n = 0
    for ti, team in enumerate(TEAMS):
        for pos in POSITIONS:
            pid = f"P{n}"
            n += 1
            meta.names[pid] = f"Player {n}"
            meta.birth[pid] = "1998-03-01"
            base = {"QB": 18, "RB": 11, "WR": 11, "TE": 8}[pos] * (0.6 + 0.8 * rng.random())
            for season, weeks in ((2024, 17), (2025, 12)):
                for w in range(1, weeks + 1):
                    if (season, w) == (2025, 5) and n % 5 == 0:
                        continue  # a missed game
                    opp = TEAMS[(ti + w) % len(TEAMS)]
                    rows.append({
                        "season": season, "week": w, "pid": pid, "team": team, "opp": opp, "pos": pos,
                        "pts": float(max(0.0, base + rng.normal(0, 4))), "off_snp": 40.0 + rng.random() * 20, "tm_off_snp": 65.0,
                        "tgt": float(rng.integers(0, 10)), "rec": float(rng.integers(0, 7)), "rush": float(rng.integers(0, 15)),
                        "pass_att": 30.0 if pos == "QB" else 0.0, "proj": base,
                    })
    t = pd.DataFrame(rows)
    t["abs"] = (t["season"] - R.FIRST_SEASON_ABS) * 18 + t["week"]
    return t.sort_values(["abs", "pid"]).reset_index(drop=True), meta


def _poison(table: pd.DataFrame, season: int, week: int) -> pd.DataFrame:
    """Same table with EVERY row at or after (season, week) rewritten and a player who only exists in the future added."""

    t = table.copy()
    future = t["abs"] >= R.abs_week(season, week)
    for col in ("pts", "off_snp", "tgt", "rec", "rush", "pass_att", "proj"):
        t.loc[future, col] = t.loc[future, col] * 37.0 + 911.0
    ghost = t[future].iloc[:3].copy()
    ghost["pid"] = ["GHOST1", "GHOST2", "GHOST3"]
    ghost["pts"] = 500.0
    return pd.concat([t, ghost], ignore_index=True).sort_values(["abs", "pid"]).reset_index(drop=True)


def test_through_is_strictly_before_the_week():
    t, _ = _table()
    h = R.History(t)
    got = h.through(2025, 6)
    assert got["abs"].max() == R.abs_week(2025, 5)
    assert not ((got["season"] == 2025) & (got["week"] >= 6)).any()
    # the first week of a season sees only the previous season
    assert h.through(2025, 1)["season"].max() == 2024


@pytest.mark.parametrize("week", [3, 7, 10])
def test_universe_is_identical_when_every_future_row_is_rewritten(week):
    t, meta = _table()
    clean = R.build_universe(R.History(t), R.Schedule(t), meta, 2025, week)
    dirty_table = _poison(t, 2025, week)
    dirty = R.build_universe(R.History(dirty_table), R.Schedule(t), meta, 2025, week)  # schedule = published facts, same in both
    pd.testing.assert_frame_equal(clean, dirty)
    assert not any(p.startswith("GHOST") for p in dirty["player_id"])
    assert dirty["proj_ppg"].max() < 60  # nothing near the poisoned scale reached a projection


@pytest.mark.parametrize("week", [4, 9])
def test_defense_tiers_usage_and_draft_ignore_the_future(week):
    from scripts import waiver_board_replay as S

    t, meta = _table()
    dirty = _poison(t, 2025, week)
    assert R.defense_tiers(R.History(t), 2025, week) == R.defense_tiers(R.History(dirty), 2025, week)
    usage_a, _ = S._usage_for(R.History(t), 2025, week)
    usage_b, _ = S._usage_for(R.History(dirty), 2025, week)
    for pid in ("P0", "P3", "P9"):
        row = {"player_id": pid, "position": "WR"}
        assert usage_a(row) == usage_b(row)
    # a 2025 draft sees only 2024 results
    d1 = R.draft_league(R.History(t), meta, 2025, "Dynasty", 3, n_teams=4)
    d2 = R.draft_league(R.History(_poison(t, 2025, 1)), meta, 2025, "Dynasty", 3, n_teams=4)
    assert d1.rosters == d2.rosters


def test_naive_manager_moves_depend_only_on_the_as_of_universe():
    t, meta = _table()
    h = R.History(t)
    uni = R.build_universe(h, R.Schedule(t), meta, 2025, 6)
    lg = R.draft_league(h, meta, 2025, "Redraft", 5, n_teams=4)
    lg2 = R.League(lg.season, lg.kind, lg.seed, lg.n_teams, {k: list(v) for k, v in lg.rosters.items()})
    dirty_uni = R.build_universe(R.History(_poison(t, 2025, 6)), R.Schedule(t), meta, 2025, 6)
    m1 = R.evolve_week(lg, uni, 6, np.random.default_rng(1))
    m2 = R.evolve_week(lg2, dirty_uni, 6, np.random.default_rng(1))
    assert m1 == m2 and lg.rosters == lg2.rosters


def test_lineup_points_fills_dedicated_slots_then_flex():
    pos = {"q": "QB", "r1": "RB", "r2": "RB", "r3": "RB", "w1": "WR", "w2": "WR", "w3": "WR", "w4": "WR", "t": "TE"}
    pts = {"q": 20, "r1": 10, "r2": 9, "r3": 8, "w1": 15, "w2": 7, "w3": 6, "w4": 12, "t": 5}
    total, started = R.lineup_points(pts, list(pos), pos)
    assert set(started) == {"q", "r1", "r2", "w1", "w4", "w2", "t", "r3"}  # r3 (8) takes the flex over w3 (6)
    assert total == 20 + 10 + 9 + 15 + 12 + 7 + 5 + 8


def test_horizon_gain_counts_only_the_horizon_weeks():
    pos = {"q": "QB", "r1": "RB", "r2": "RB", "w1": "WR", "w2": "WR", "w3": "WR", "t": "TE", "bench": "WR", "add": "WR"}
    roster = ["q", "r1", "r2", "w1", "w2", "w3", "t", "bench"]
    pts = {p: {w: 10.0 for w in range(1, 6)} for p in roster}
    pts["add"] = {1: 30.0, 2: 12.0, 3: 0.0, 4: 99.0}
    pts["bench"] = {w: 2.0 for w in range(1, 6)}
    gain, started = R.horizon_gain(roster, "add", "bench", pts, pos, [1, 2, 3])
    # Lineup totals (WR slots + flex) before -> after: wk1 32 -> 60, wk2 32 -> 42, wk3 32 -> 30 (the dropped bench WR was the flex).
    # Week 4's 99 is outside the horizon; the add starts in weeks 1 and 2 only.
    assert gain == (60 - 32) + (42 - 32) + (30 - 32) and started == 2


def test_score_items_scores_only_weeks_W_to_W_plus_k_and_skips_incomplete_horizons():
    t, meta = _table()
    h = R.History(t)
    pos_of = dict(zip(t["pid"], t["pos"]))
    roster = ["P0", "P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8", "P9"]
    item = {"season": 2025, "kind": "Redraft", "week": 4, "roster": "1", "category": "upgrades", "pid": "P20", "name": "x", "pos": pos_of["P20"],
            "agree": 4, "known": 5, "sig": {"role": True}, "drop": "P9", "board_score": 1.0}
    snaps = {"2025|Redraft|4": {"rosters": {"1": roster}, "base": {p: ["P21", "P22"] for p in R.POS}, "trend": {p: ["P23"] for p in R.POS}, "proj": {}}}
    base = R.score_items([item], snaps, h, pos_of, {})
    poisoned = t.copy()
    poisoned.loc[(poisoned["season"] == 2025) & (poisoned["week"] == 7), "pts"] = 9999.0  # week W+3 is outside the 3-week horizon
    after = R.score_items([item], snaps, R.History(poisoned), pos_of, {})
    assert base.loc[0, "pts_add"] == after.loc[0, "pts_add"]
    assert base.loc[0, "pts_add"] == pytest.approx(sum(t[(t.pid == "P20") & (t.season == 2025) & t.week.between(4, 6)]["pts"]))
    late = dict(item, week=11)  # weeks 11-13 are beyond the 12 played weeks of the fixture
    snaps["2025|Redraft|11"] = snaps["2025|Redraft|4"]
    assert R.score_items([late], snaps, h, pos_of, {}).empty
