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


# ------------------------------------------------------------- trade round-up

from modules.sim.game_trade_roundup import build_trade_roundups, untracked  # noqa: E402


def _ev(seq, typ, payload, actor="engine", week=1):
    return {"seq": seq, "week": week, "actor": actor, "type": typ, "payload": payload}


def test_roundup_counts_every_outcome_and_handles_ties():
    snap, state, em, _ = season(3, user_slot=2)
    me = snap.user_team.tid
    a, b = [t for t in snap.tids if t != me][:2]
    ev = [
        _ev(1, "inbox_offer", {"id": "o1", "team": a, "give": [], "get": []}),
        _ev(2, "inbox_offer", {"id": "o2", "team": a, "give": [], "get": []}),
        _ev(3, "inbox_offer", {"id": "o3", "team": b, "give": [], "get": []}),
        _ev(4, "inbox_response", {"id": "o1", "action": "accept"}, "user"),
        _ev(5, "trade", {"team_a": a, "team_b": me, "give": [], "get": [], "source": "ai_offer"}, "user"),
        _ev(6, "inbox_response", {"id": "o2", "action": "decline"}, "user"),
        _ev(7, "trade_reject", {"key": "k", "team": b}, "user"),
        _ev(8, "trade_counter", {"key": "k2", "team": b}, "user"),
        _ev(9, "trade", {"team_a": me, "team_b": b, "give": [], "get": [], "source": "user_offer"}, "user"),
    ]
    blk = build_trade_roundups(snap, ev)[1]
    rows = {r["team_id"]: r for r in blk["managers"]}
    assert (rows[a]["sent"], rows[a]["completed"], rows[a]["declined"]) == (2, 1, 1)
    assert (rows[b]["sent"], rows[b]["expired"], rows[b]["completion_rate"]) == (1, 1, 0.0)
    assert (rows[me]["sent"], rows[me]["declined"], rows[me]["countered"], rows[me]["completed"]) == (3, 1, 1, 1)
    assert blk["busiest"]["team_ids"] == [me] and not blk["busiest"]["tie"]
    quiet = next(r for r in blk["managers"] if r["team_id"] not in (a, b, me))
    assert quiet["sent"] == 0 and quiet["completion_rate"] is None
    # a tie names everyone tied
    ev2 = ev[:3] + [_ev(10, "trade", {"team_a": b, "team_b": a, "give": [], "get": [], "source": "ai_ai"})]
    tied = build_trade_roundups(snap, ev2)[1]["busiest"]
    assert tied["tie"] and tied["sent"] == 2 and set(tied["team_ids"]) == {a, b}
    assert "—" not in blk["summary"] + blk["note"]


def test_roundup_open_vs_expired_and_untracked_seasons():
    snap, state, em, _ = season(3, user_slot=2)
    a = next(t for t in snap.tids if t != snap.user_team.tid)
    ev = [_ev(1, "inbox_offer", {"id": "o1", "team": a, "give": [], "get": []})]
    live = build_trade_roundups(snap, ev, ["o1"], current_season=1, season_over=False)[1]
    assert live["totals"]["open"] == 1 and live["totals"]["expired"] == 0
    done = build_trade_roundups(snap, ev, [], current_season=1, season_over=True, known_seasons=[1, 2])
    assert done[1]["totals"]["expired"] == 1
    assert done[2] == untracked(2) and done[2]["tracked"] is False and done[2]["totals"] is None
    empty = build_trade_roundups(snap, [_ev(1, "week_advanced", {})])[1]
    assert empty["busiest"] is None and empty["totals"]["completion_rate"] is None


def test_review_carries_trade_roundup_on_a_real_season():
    snap, state, em, result = _review(5)
    blk = result["review"]["trade_roundup"]
    json.dumps(blk, allow_nan=False)
    assert blk["tracked"] and len(blk["managers"]) == len(snap.tids)
    real = sum(1 for e in em.events if e["type"] == "trade" and e["payload"].get("source") == "ai_ai")
    assert sum(r["sent"] for r in blk["managers"]) >= real


def test_a_deal_with_a_draft_pick_in_it_does_not_empty_the_whole_review():
    """A draft pick trades in a live draft of a friends league (and in a dynasty): it has no points and no player row, so the trade award skips such a deal
    instead of raising, which used to leave the season with no awards at all."""

    snap, state, em, _ = season(4, user_slot=2)
    user = snap.user_team.tid
    other = next(t for t in snap.tids if t != user)
    pick = {"seq": 1, "week": 1, "actor": "user", "type": "trade",
            "payload": {"team_a": user, "team_b": other, "give": ["pick:0:7:1"], "get": [state.rosters[other][0]], "source": "user_offer"}}
    review = build_review(snap, [pick, *em.events], state, {})
    assert review and review["awards"], "the review was thrown away because of one deal with a pick in it"
    assert "pick:0:7:1" not in json.dumps([a for a in review["awards"] if a["kind"] == "trade"])
