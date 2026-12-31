"""One lineup fill, exact for any mix of flex slots, deterministic, and unchanged where it was already right."""

from __future__ import annotations

import itertools
import random

import pandas as pd
import pytest

from modules import faab, league_integrity, lineup_assignment, team_eval, trade_lineup_model

ELIGIBLE = team_eval.SLOT_ELIGIBILITY


def _specs(counts, order=team_eval.LINEUP_FILL_ORDER):
    return lineup_assignment.slot_specs(counts, ELIGIBLE, order)


def _best_total_bruteforce(values, positions, specs):
    """Max total over every way to seat distinct players (small cases only)."""

    best = 0.0
    players = range(len(values))

    def go(slot_idx, used, total):
        nonlocal best
        best = max(best, total)
        if slot_idx == len(specs):
            return
        go(slot_idx + 1, used, total)  # leave this slot empty
        for p in players:
            if p not in used and positions[p] in specs[slot_idx][1]:
                go(slot_idx + 1, used | {p}, total + values[p])

    go(0, frozenset(), 0.0)
    return best


def test_wr_rb_flex_plus_rec_flex_benches_nobody_better():
    """The audit case: WR 100, RB 90, TE 1, WR 4, QB 50 with slots QB, WR/RB, REC_FLEX."""

    df = pd.DataFrame(
        [
            {"player_id": "wr100", "position": "WR", "value_score": 100},
            {"player_id": "rb90", "position": "RB", "value_score": 90},
            {"player_id": "te1", "position": "TE", "value_score": 1},
            {"player_id": "wr4", "position": "WR", "value_score": 4},
            {"player_id": "qb50", "position": "QB", "value_score": 50},
        ]
    )
    settings = {"qb_count": 1, "rb_count": 0, "wr_count": 0, "te_count": 0, "flex_count": 0, "wrrb_flex_count": 1, "rec_flex_count": 1}
    out = team_eval.suggest_optimal_lineup(df, settings, score_field="value_score")
    started = dict(zip(out["player_id"], out["slot"]))
    assert started["qb50"] == "QB" and started["rb90"] == "WR/RB" and started["wr100"] == "REC_FLEX"
    assert started["wr4"] == "BENCH" and started["te1"] == "BENCH"
    assert sum(float(v) for v, s in zip(out["value_score"], out["slot"]) if s != "BENCH") == 240


@pytest.mark.parametrize("seed", range(60))
def test_matches_the_brute_force_best_on_random_flex_mixes(seed):
    rng = random.Random(seed)
    counts = {"QB": rng.randint(0, 1), "RB": rng.randint(0, 2), "WR": rng.randint(0, 2), "TE": rng.randint(0, 1)}
    for flex in ("WR/RB", "REC_FLEX", "FLEX", "SUPER_FLEX"):
        counts[flex] = rng.randint(0, 2)
    n = rng.randint(3, 8)
    positions = [rng.choice(["QB", "RB", "WR", "TE"]) for _ in range(n)]
    values = sorted((rng.randint(1, 100) for _ in range(n)), reverse=True)
    specs = _specs(counts)
    filled = lineup_assignment.assign_to_slots(list(enumerate(positions)), specs)
    assert sorted(filled.values()) == sorted(set(filled.values()))  # nobody twice
    for slot_key, player in filled.items():
        assert positions[player] in dict(specs)[slot_key]
    assert sum(values[p] for p in filled.values()) == _best_total_bruteforce(values, positions, specs)


def test_the_answer_depends_only_on_the_order_given():
    specs = _specs({"QB": 1, "WR/RB": 1, "REC_FLEX": 1, "FLEX": 1})
    items = [("a", "WR"), ("b", "RB"), ("c", "TE"), ("d", "WR"), ("e", "QB"), ("f", "RB")]
    first = lineup_assignment.assign_to_slots(items, specs)
    assert lineup_assignment.assign_to_slots(list(items), specs) == first
    assert list(first) == [key for key, _ in specs if key in first]  # slot order, not discovery order


def test_nested_formats_keep_the_old_slot_by_slot_answer():
    """Where narrow-first filling was already optimal the labels are exactly what they were."""

    items = [("rb1", "RB"), ("wr1", "WR"), ("wr2", "WR"), ("rb2", "RB"), ("te1", "TE"), ("qb1", "QB"), ("wr3", "WR"), ("rb3", "RB")]
    counts = {"QB": 1, "RB": 2, "WR": 2, "TE": 1, "WR/RB": 1, "FLEX": 1, "SUPER_FLEX": 1}
    filled = team_eval.fill_lineup(items, counts)
    assert filled == {"qb1": "QB", "rb1": "RB", "rb2": "RB", "wr1": "WR", "wr2": "WR", "te1": "TE", "wr3": "WR/RB", "rb3": "FLEX"}


def test_trade_lineup_solver_uses_the_best_assignment():
    candidates = [("wr100", "WR", 100.0), ("rb90", "RB", 90.0), ("te1", "TE", 1.0), ("wr4", "WR", 4.0)]
    total, starters, open_slots = trade_lineup_model.solve_lineup(candidates, {"WR/RB": 1, "REC_FLEX": 1})
    assert total == 190.0 and open_slots == {}
    assert {pid: slot for pid, _, _, slot in starters} == {"rb90": "WR/RB", "wr100": "REC_FLEX"}


def test_faab_need_total_uses_the_best_assignment():
    scores = {"WR": [100.0, 4.0], "RB": [90.0], "TE": [1.0]}
    assert faab._best_lineup_total(scores, ["WRRB_FLEX", "REC_FLEX"]) == 190.0


def test_league_integrity_best_lineup_uses_the_best_assignment():
    candidates = {"wr100": ("WR", 100.0), "rb90": ("RB", 90.0), "te1": ("TE", 1.0), "wr4": ("WR", 4.0)}
    chosen, total = league_integrity.best_lineup(["WRRB_FLEX", "REC_FLEX"], candidates)
    assert total == 190.0 and set(chosen.values()) == {"wr100", "rb90"}


def test_team_strength_counts_the_best_starters():
    df = pd.DataFrame(
        [
            {"player_id": "wr100", "position": "WR", "dynasty_score": 100.0},
            {"player_id": "rb90", "position": "RB", "dynasty_score": 90.0},
            {"player_id": "te1", "position": "TE", "dynasty_score": 1.0},
            {"player_id": "wr4", "position": "WR", "dynasty_score": 4.0},
        ]
    )
    settings = {"qb_count": 0, "rb_count": 0, "wr_count": 0, "te_count": 0, "flex_count": 0, "wrrb_flex_count": 1, "rec_flex_count": 1}
    scores = team_eval._score_starter_weighted_roster(df, "dynasty_score", settings)
    assert scores["starter_score"] == 190.0


def test_a_big_roster_with_overlapping_flex_is_fast():
    import time

    positions = [("QB", "RB", "WR", "TE")[i % 4] for i in range(40)]
    items = [(i, positions[i]) for i in range(40)]
    specs = _specs({"QB": 1, "RB": 2, "WR": 3, "TE": 1, "WR/RB": 1, "REC_FLEX": 1, "FLEX": 2, "SUPER_FLEX": 1})
    started = time.perf_counter()
    for _ in range(50):
        lineup_assignment.assign_to_slots(items, specs)
    assert (time.perf_counter() - started) / 50 < 0.05


def test_solve_lineup_uses_a_player_listed_twice_only_once():
    from modules import trade_lineup_model as tlm

    cands = [("a", "WR", 14.0), ("a", "WR", 13.0), ("b", "WR", 12.0), ("q", "QB", 20.0)]
    total, starters, open_slots = tlm.solve_lineup(cands, {"QB": 1, "WR": 1, "FLEX": 1})
    assert [s[0] for s in starters] == ["q", "a", "b"] and total == 46.0 and open_slots == {}
