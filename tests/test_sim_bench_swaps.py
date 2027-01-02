"""The swaps behind "N points sat on your bench": only ones that could really be made, and they add up to N."""

from __future__ import annotations

from modules.sim import game_engine as eng
from modules.sim.bench_swaps import missed_swaps
from modules.sim.game_result import all_decisions
from modules.sim.types import FLEX_SLOTS
from tests.test_sim_autosub import new

SLOTS = ["QB", "RB", "WR", "WR", "FLEX", "K"]


def row(pid, pos, pts, slot=None):
    return {"slot": slot, "player": {"id": pid, "name": pid, "pos": pos}, "pts": pts, "flag": None}


def game(starters, bench, optimal):
    return {"starters": starters, "bench": bench, "your_pts": round(sum(r["pts"] for r in starters), 2), "optimal_pts": optimal}


def pairs(swaps):
    return [(s["in"]["player"]["id"], s["out"]["player"]["id"] if s["out"] else None, s["gain"]) for s in swaps]


def test_a_receiver_is_paired_with_a_receiver_never_the_kicker_who_scored_least():
    starters = [row("q", "QB", 20, "QB"), row("r", "RB", 10, "RB"), row("w1", "WR", 4, "WR"), row("w2", "WR", 12, "WR"), row("f", "RB", 9, "FLEX"), row("k", "K", 0, "K")]
    swaps = missed_swaps(SLOTS, game(starters, [row("bw", "WR", 18.4), row("bk", "K", 8), row("bq", "QB", 19)], 77.4))
    assert pairs(swaps) == [("bw", "w1", 14.4), ("bk", "k", 8.0)]


def test_an_empty_spot_counts_as_zero():
    starters = [row("q", "QB", 20, "QB"), row("r", "RB", 10, "RB"), {"slot": "WR", "player": None, "pts": 0.0, "flag": "empty"}, row("w2", "WR", 12, "WR"), row("f", "RB", 9, "FLEX"), row("k", "K", 5, "K")]
    assert pairs(missed_swaps(SLOTS, game(starters, [row("bw", "WR", 7)], 63))) == [("bw", None, 7.0)]


def test_a_move_through_the_flex_spot_still_adds_up():
    # The bench back takes the flex, the flex receiver slides to WR: the back really comes in for the worst receiver.
    starters = [row("q", "QB", 20, "QB"), row("r", "RB", 15, "RB"), row("w1", "WR", 2, "WR"), row("w2", "WR", 12, "WR"), row("f", "WR", 9, "FLEX"), row("k", "K", 5, "K")]
    assert pairs(missed_swaps(SLOTS, game(starters, [row("br", "RB", 11)], 72))) == [("br", "w1", 9.0)]


def test_rows_that_cannot_explain_the_points_show_no_swap():
    starters = [row("q", "QB", 20, "QB")]
    assert missed_swaps(["QB"], game(starters, [row("b", "QB", 25)], 40)) == []
    assert missed_swaps(["QB"], {"starters": starters}) == []


def test_a_real_season_names_only_swaps_that_add_up():
    snap, state, em = new(3, 1, auto_lineup=False)
    for _ in range(8):
        eng.run_week(em, snap, state, 3)
    seen = 0
    for w, rc in state.recaps.items():
        g = rc.get("your_game")
        left = round(g["optimal_pts"] - g["your_pts"], 1)
        swaps = missed_swaps(snap.settings.slots, g)
        if left < 0.1:
            continue
        seen += 1
        assert swaps and abs(sum(s["gain"] for s in swaps) - left) <= 0.11
        for s in swaps:
            a, b = s["in"]["player"]["pos"], s["out"]["player"]["pos"] if s["out"] else None
            assert b is None or a == b or any({a, b} <= set(v) for k, v in FLEX_SLOTS.items() if k in snap.settings.slots)
        cards = [d for d in all_decisions(snap, em.events, state, [{"week": int(w), "left": max(left, 20.0)}], explain=False) if d["kind"] == "lineup"]
        for d in cards:
            assert [s["in"]["id"] for s in d["swaps"]] == [s["in"]["player"]["id"] for s in swaps]
            assert [p["role"] for p in d["players"]][:1] == ["bench"]
    assert seen
