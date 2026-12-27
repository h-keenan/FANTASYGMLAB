"""The Season in Review payload: JSON-safe, deterministic, read-only, and sane."""

from __future__ import annotations

import copy
import json

from modules.sim.game_result import build_result
from modules.sim.game_review import build_review
from tests.test_sim_game_engine import season

AWARD_KINDS = {"trade", "waiver", "draft", "boom", "bust", "injury"}


def _review(seed=7, **kw):
    snap, state, em, _ = season(seed, user_slot=3, **kw)
    result = build_result(snap, seed, em.events, state, explain=False)
    return snap, state, em, result


def test_review_is_json_safe_and_shaped():
    snap, state, em, result = _review()
    rv = result["review"]
    json.dumps(rv, allow_nan=False)
    assert {"awards", "season_stats", "injuries", "leaders", "games", "rank_journey", "champion_path"} <= set(rv)
    for a in rv["awards"]:
        assert a["kind"] in AWARD_KINDS and a["tone"] in ("good", "bad")
        assert all({"id", "name", "pos"} <= set(p) for p in a["players"])
    assert rv["rank_journey"] and all(1 <= r["rank"] <= rv["team_count"] for r in rv["rank_journey"])
    assert rv["champion_path"]["rounds"]
    assert len(rv["games"]["closest_league"]) == 3
    margins = [g["margin"] for g in rv["games"]["closest_league"]]
    assert margins == sorted(margins)
    for grp in rv["leaders"]["league"]:
        pts = [r["pts"] for r in grp["rows"]]
        assert pts == sorted(pts, reverse=True)


def test_review_is_deterministic_and_does_not_mutate():
    snap, state, em, _ = season(9, user_slot=5)
    before = state.digest()
    events = copy.deepcopy(em.events)
    draft = build_result(snap, 9, em.events, state, explain=False)["draft"]
    a = build_review(snap, em.events, state, {"your_team": draft})
    b = build_review(snap, em.events, state, {"your_team": draft})
    assert a == b and state.digest() == before and events == em.events


def test_review_never_breaks_the_grade():
    snap, state, em, _ = season(4, user_slot=2)
    assert build_review(snap, em.events, state, {}) is not None
    assert build_review(snap, [{"bad": 1}], state, {}) == {}


def test_trade_award_matches_points_swing():
    for seed in range(1, 8):
        snap, state, em, result = _review(seed)
        trades = [a for a in result["review"]["awards"] if a["kind"] == "trade"]
        if trades:
            assert trades[0]["key"] == "best_trade" and trades[0]["delta"]["unit"] == "pts"
            return


def test_route_includes_review_and_backfills_results_stored_without_it():
    from tests.test_sim_game_result_shapes import _complete_game
    from tests.test_sim_game_api import hdr, make_app

    client, backend, _ = make_app()
    gid = _complete_game(client)
    first = client.get(f"/v1/sim/games/{gid}/result", headers=hdr()).json()["result"]
    assert first["review"]["awards"] and first["review"]["rank_journey"]
    old = {k: v for k, v in first.items() if k != "review"}
    backend.tables["sim_games"][0]["result"] = old
    again = client.get(f"/v1/sim/games/{gid}/result", headers=hdr()).json()["result"]
    assert again["review"]["rank_journey"] == first["review"]["rank_journey"]
    assert "review" in backend.tables["sim_games"][0]["result"]


def test_award_tally_matches_stored_weekly_awards():
    snap, state, em, result = _review()
    tally = result["review"]["award_tally"]
    assert tally is not None
    json.dumps(tally, allow_nan=False)
    mine = [w for w in state.awards if w["season_no"] == state.season_no]
    assert tally["weeks_counted"] == len({w["week"] for w in mine if w["items"]})
    assert tally["weeks_total"] == snap.settings.regular_weeks
    for award in tally["awards"]:
        stored = sum(1 for w in mine for i in w["items"] if i["key"] == award["key"])
        assert award["total"] == stored  # every stored award is counted exactly once, none invented
        counts = [h["count"] for h in award["holders"]]
        assert counts == sorted(counts, reverse=True) and len(counts) <= 3


def test_award_tally_counts_only_what_exists():
    from modules.sim.game_awards import season_award_tally

    def item(key, tid, pid=None):
        return {"key": key, "team_id": tid, "team_name": f"Team {tid}", "player": {"id": pid, "name": "A B", "pos": "WR"} if pid else None}

    weeks = [
        {"season_no": 1, "week": 1, "items": [item("player_of_week", "a", "p1"), item("best_manager", "a")]},
        {"season_no": 1, "week": 3, "items": [item("player_of_week", "b", "p1"), item("best_manager", "b")]},  # week 2 was never stored
        {"season_no": 1, "week": 4, "items": [item("player_of_week", "c", "p2"), item("best_manager", "b")]},
        {"season_no": 0, "week": 1, "items": [item("player_of_week", "z", "p9")]},  # another season is ignored
    ]
    t = season_award_tally(weeks, season_no=1, regular_weeks=14, user_tid="b")
    assert (t["weeks_counted"], t["weeks_total"]) == (3, 14)
    potw = next(a for a in t["awards"] if a["key"] == "player_of_week")
    assert [(h["id"], h["count"]) for h in potw["holders"]] == [("p1", 2), ("p2", 1)]  # a player's awards add up across teams
    mgr = next(a for a in t["awards"] if a["key"] == "best_manager")
    assert mgr["holders"][0]["id"] == "b" and mgr["holders"][0]["count"] == 2 and mgr["holders"][0]["is_you"]
    assert season_award_tally([], season_no=1, regular_weeks=14) is None
    assert season_award_tally(weeks, season_no=5, regular_weeks=14) is None
