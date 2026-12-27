"""modules.desk_live_feed: one detection per player, per-league scoring, corrections, merged events, dedupe, fail-open."""

from __future__ import annotations

import json

import pytest

from modules import desk_live_feed as feed
from modules import redis_cache

PPR = {"rec": 1.0, "rec_yd": 0.1, "rec_td": 6.0, "rush_yd": 0.1, "rush_td": 6.0, "pass_td": 4.0, "pass_int": -2.0, "fum_lost": -2.0}
STD = {**PPR, "rec": 0.0, "rec_td": 4.0}
PLAYERS = {
    "100": {"full_name": "Jordan Smith", "team": "BUF", "position": "WR"},
    "200": {"full_name": "Casey Jones", "team": "NE", "position": "RB"},
    "BUF": {"team": "BUF", "position": "DEF"},
}
S, W = 2026, 16


class Src:
    name = "test"

    def __init__(self, lines):
        self.lines = lines
        self.calls = 0

    def fetch(self, season, week):
        self.calls += 1
        return feed.SourceSnapshot(lines=self.lines) if self.lines is not None else None


def _run(lines, t, state=None):
    src = Src(lines)
    out, status = feed.refresh(S, W, src, now=t, players=PLAYERS)
    return out, status, src


def _ctx(lid, scoring, mine=(), opp=()):
    return {"league_id": lid, "league_name": f"League {lid}", "scoring": scoring, "mine": set(mine), "opponent": set(opp)}


def test_first_reading_only_baselines_never_invents_a_play():
    state, status, _ = _run({"100": {"rec": 3, "rec_yd": 40, "rec_td": 1}}, 1000.0)
    assert status == "ok" and state["events"] == []
    assert feed.feed_state(status, state, live=True, now=1001.0) == "warming_up"


def test_td_catch_single_play_with_exact_wording_and_two_scorings():
    _run({"100": {"rec": 3, "rec_yd": 30}}, 1000.0)
    state, _, _ = _run({"100": {"rec": 4, "rec_yd": 68, "rec_td": 1}}, 1020.0)
    assert len(state["events"]) == 1
    ev = state["events"][0]
    assert ev["description"] == "38-yd TD catch" and ev["approx"] is False and ev["kind"] == "touchdown"
    assert ev["headline"] == "J. Smith: 38-yd TD catch" and ev["team"] == "BUF"
    out = feed.present(state, [_ctx("A", PPR, mine={"100"}), _ctx("B", STD, mine={"100"})])
    leagues = {l["league_id"]: l for l in out["events"][0]["leagues"]}
    assert leagues["A"]["points"] == pytest.approx(1 + 3.8 + 6)  # PPR: rec + yards + TD
    assert leagues["B"]["points"] == pytest.approx(3.8 + 4)  # standard: no rec, 4-pt TD
    assert leagues["A"]["effect"] == "helps_you"


def test_same_player_mine_in_one_league_and_opponents_in_another():
    _run({"100": {"rec": 3, "rec_yd": 30}}, 1000.0)
    state, _, _ = _run({"100": {"rec": 4, "rec_yd": 68, "rec_td": 1}}, 1020.0)
    out = feed.present(state, [_ctx("A", PPR, mine={"100"}), _ctx("B", PPR, opp={"100"})])
    by = {l["league_id"]: l for l in out["events"][0]["leagues"]}
    assert by["A"]["side"] == "mine" and by["A"]["effect"] == "helps_you"
    assert by["B"]["side"] == "opponent" and by["B"]["effect"] == "helps_opponent"


def test_turnover_by_opponent_starter_helps_you():
    _run({"200": {"rush_att": 5}}, 1000.0)
    state, _, _ = _run({"200": {"rush_att": 5, "fum_lost": 1}}, 1020.0)
    out = feed.present(state, [_ctx("A", PPR, opp={"200"})])
    ev = out["events"][0]
    assert ev["headline"] == "C. Jones lost a fumble" and ev["kind"] == "turnover"
    assert ev["leagues"][0]["points"] == -2.0 and ev["leagues"][0]["effect"] == "helps_you"


def test_players_nobody_starts_are_not_returned_and_unknown_leagues_without_scoring_have_no_points():
    _run({"100": {"rec": 1}}, 1000.0)
    state, _, _ = _run({"100": {"rec": 2, "rec_yd": 45}}, 1020.0)
    assert feed.present(state, [_ctx("A", PPR, mine={"999"})])["events"] == []
    out = feed.present(state, [_ctx("A", None, mine={"100"})])
    assert out["events"][0]["leagues"][0]["points"] is None and out["events"][0]["leagues"][0]["effect"] is None


def test_merged_changes_use_combined_wording_and_approx():
    _run({"100": {"rec": 2, "rec_yd": 10}}, 1000.0)
    state, _, _ = _run({"100": {"rec": 5, "rec_yd": 55, "rec_td": 1}}, 1020.0)
    ev = state["events"][0]
    assert ev["description"] == "TD catch and 45 yds" and ev["approx"] is True


def test_defense_event_and_no_forbidden_words():
    _run({"BUF": {"sack": 2}}, 1000.0)
    state, _, _ = _run({"BUF": {"sack": 2, "def_td": 1}}, 1020.0)
    ev = state["events"][0]
    assert ev["kind"] == "defense" and ev["name"] == "BUF defense" and ev["headline"] == "BUF defense: defensive TD"
    for e in state["events"]:
        assert "drop" not in e["headline"].lower()


def test_dedupe_same_payload_twice_and_across_workers():
    _run({"100": {"rec": 3, "rec_yd": 30}}, 1000.0)
    after = {"100": {"rec": 4, "rec_yd": 68, "rec_td": 1}}
    state, _, _ = _run(after, 1020.0)
    again, _, src = _run(after, 1040.0)
    assert len(again["events"]) == 1 and again["events"][0]["id"] == state["events"][0]["id"]
    # Within the minimum interval another request does not even fetch.
    _, _, src2 = _run(after, 1042.0)
    assert src2.calls == 0


def test_lock_held_by_another_worker_means_no_second_detection():
    _run({"100": {"rec": 3}}, 1000.0)
    redis_cache.get_redis_client().set(feed._lock_key(S, W), "1", ex=30)
    state, status, src = _run({"100": {"rec": 4, "rec_yd": 70}}, 1020.0)
    assert src.calls == 0 and state["events"] == [] and status == "ok"


def test_stat_correction_withdraws_event_and_returns_its_id():
    _run({"100": {"rec": 3, "rec_yd": 30}}, 1000.0)
    state, _, _ = _run({"100": {"rec": 4, "rec_yd": 68, "rec_td": 1}}, 1020.0)
    eid = state["events"][0]["id"]
    # Ruled not a touchdown: the TD comes off, the 38 yards stay (a long gain).
    state, _, _ = _run({"100": {"rec": 4, "rec_yd": 68}}, 1040.0)
    ev = state["events"][0]
    assert ev["id"] == eid and ev["status"] == "corrected" and ev["kind"] == "long_gain" and ev["description"] == "38-yd catch"
    out = feed.present(state, [_ctx("A", PPR, mine={"100"})])
    assert out["events"][0]["corrected"] is True and out["events"][0]["leagues"][0]["points"] == pytest.approx(1 + 3.8)
    # The catch itself is overturned: nothing left, event withdrawn.
    state, _, _ = _run({"100": {"rec": 3, "rec_yd": 30}}, 1060.0)
    out = feed.present(state, [_ctx("A", PPR, mine={"100"})])
    assert out["events"] == [] and out["withdrawn_ids"] == [eid]


def test_small_non_event_changes_and_count_noise_make_no_event():
    _run({"100": {"rush_att": 17, "rush_yd": 41}}, 1000.0)
    state, _, _ = _run({"100": {"rush_att": 16, "rush_yd": 45}}, 1020.0)
    assert state["events"] == []


def test_stale_baseline_rebaselines_instead_of_guessing():
    _run({"100": {"rec": 3}}, 1000.0)
    state, _, _ = _run({"100": {"rec": 4, "rec_yd": 80, "rec_td": 1}}, 1000.0 + feed.MAX_BASELINE_AGE_SECONDS + 5)
    assert state["events"] == []


def test_stats_missing_keeps_old_events_and_reports_state():
    _run({"100": {"rec": 3}}, 1000.0)
    state, _, _ = _run({"100": {"rec": 4, "rec_yd": 70}}, 1020.0)
    held, status, _ = _run(None, 1040.0)
    assert status == "stats_missing" and held["events"] == state["events"]
    assert feed.feed_state(status, held, live=True, now=1040.0 + feed.STATS_LATE_SECONDS + 1) == "stats_late"


def test_redis_down_is_unavailable_not_an_error():
    class Broken:
        def get(self, *a, **k):
            raise redis_cache.RedisError("down")

        set = delete = get

    redis_cache.set_redis_client_for_testing(Broken())
    state, status = feed.refresh(S, W, Src({"100": {"rec": 1}}), now=1000.0, players=PLAYERS)
    assert state is None and status == "unavailable"
    assert feed.read_state(S, W) == (None, "unavailable")
    assert feed.feed_state(status, state, live=True, now=1000.0) == "unavailable"
    assert feed.present(None, [_ctx("A", PPR, mine={"100"})]) == {"events": [], "withdrawn_ids": []}


def test_event_ids_are_stable_and_state_is_json():
    _run({"100": {"rec": 3, "rec_yd": 30}}, 1000.0)
    state, _, _ = _run({"100": {"rec": 4, "rec_yd": 68, "rec_td": 1}}, 1020.0)
    raw = redis_cache.get_redis_client().get(feed.state_key(S, W))
    assert json.loads(raw)["events"][0]["id"] == state["events"][0]["id"] and state["events"][0]["id"].startswith("ev_")


def test_source_is_swappable_interface():
    class Licensed:
        name = "licensed"

        def fetch(self, season, week):
            return feed.SourceSnapshot(lines={"100": {"rec": 1}})

    state, status = feed.refresh(S, W, Licensed(), now=1000.0, players=PLAYERS)
    assert status == "ok" and state["snap"] == {"100": {"rec": 1}}
