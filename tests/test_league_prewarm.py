"""Round 4: precompute on league open + scheduled re-warm, and the in-process Memo's stale-while-revalidate mode."""

from __future__ import annotations

import threading

import pytest

from modules import derived_cache, league_prewarm, prewarm_governor, redis_cache


@pytest.fixture(autouse=True)
def _enabled(monkeypatch):
    monkeypatch.setattr(league_prewarm, "_disabled", lambda: False)
    league_prewarm._recent_local.clear()
    monkeypatch.setattr(league_prewarm, "_scheduler_started", False)
    league_prewarm._recipe_local.clear()
    # isolate from this machine's real load; the governor itself is covered in test_prewarm_governor.py
    monkeypatch.setattr(prewarm_governor, "decide", lambda **k: ("run", ""))


def test_touch_records_the_league_and_warms_it_once_per_debounce_window(monkeypatch):
    warmed = []
    monkeypatch.setattr(league_prewarm, "prewarm_league", lambda *a, **k: warmed.append(a))
    assert league_prewarm.touch("L1", "Dynasty", "x.db", background=False) is True
    assert league_prewarm.touch("L1", "Dynasty", "x.db", background=False) is False  # debounced
    assert league_prewarm.touch("L1", "Redraft", "x.db", background=False) is True
    assert warmed == [("L1", "Dynasty", "x.db"), ("L1", "Redraft", "x.db")]
    assert set(league_prewarm.recent_leagues()) == {("L1", "Dynasty"), ("L1", "Redraft")}


def test_recent_leagues_only_returns_the_active_window_most_recent_first():
    league_prewarm.record_active("OLD", "Dynasty", now=1_000.0)
    league_prewarm.record_active("MID", "Dynasty", now=900_000.0)
    league_prewarm.record_active("NEW", "Dynasty", now=1_000_000.0)
    got = league_prewarm.recent_leagues(within=200_000, now=1_000_100.0)
    assert got == [("NEW", "Dynasty"), ("MID", "Dynasty")]


def test_any_league_request_registers_the_league_with_the_default_lens_once_per_debounce(monkeypatch):
    league_prewarm.note_activity("L7")
    league_prewarm.note_activity("L7")
    assert league_prewarm.recent_leagues() == [("L7", league_prewarm.DEFAULT_LENS)]
    zscore_calls = []
    real = league_prewarm.record_active
    monkeypatch.setattr(league_prewarm, "record_active", lambda *a, **k: zscore_calls.append(a) or real(*a, **k))
    league_prewarm.note_activity("L7")
    assert zscore_calls == []  # debounced in-process: no Redis write per request


def test_default_lens_is_resolved_from_the_league_when_warmed(monkeypatch):
    monkeypatch.setattr(league_prewarm.sleeper, "get_league", lambda lid: {"league_id": lid})
    monkeypatch.setattr(league_prewarm.league_value_settings, "default_lens_for_league", lambda league: "Non-Dynasty")
    seen = []
    monkeypatch.setattr(league_prewarm, "_league_steps", lambda lid, lens, db: (lambda: seen.append((lid, lens)),))
    monkeypatch.setattr(league_prewarm, "replay_trade_recipes", lambda *a: 0)
    league_prewarm.prewarm_league("L9", league_prewarm.DEFAULT_LENS, "x.db")
    assert seen == [("L9", "Non-Dynasty")]


def _capture_pass(monkeypatch):
    warmed = []
    monkeypatch.setattr(league_prewarm, "prewarm_league", lambda lid, lens, db, hot=False: warmed.append((lid, lens, hot)))
    monkeypatch.setattr(league_prewarm.sleeper_budget, "over_soft_threshold", lambda: False)
    return warmed


def test_a_pass_warms_every_active_league_not_just_a_dozen_and_paces_between_them(monkeypatch):
    warmed = _capture_pass(monkeypatch)
    for i in range(40):
        league_prewarm.record_active(f"L{i}", "Dynasty", now=10_000.0 + i)
    sleeps = []
    n = league_prewarm.warm_pass("x.db", now=10_100.0, sleep=sleeps.append)
    assert n == 40 and len(warmed) == 40
    assert warmed[0][0] == "L39"  # most recent first
    assert sleeps == [league_prewarm.PACE_SECONDS] * 40  # staggered, never a burst


def test_leases_make_overlapping_passes_and_workers_warm_each_league_once_per_interval(monkeypatch):
    warmed = _capture_pass(monkeypatch)
    league_prewarm.record_active("L1", "Dynasty", now=10_000.0)
    league_prewarm.record_active("L2", "Dynasty", now=10_001.0)
    assert league_prewarm.warm_pass("x.db", now=10_100.0, sleep=lambda s: None) == 2
    assert league_prewarm.warm_pass("x.db", now=10_101.0, sleep=lambda s: None) == 0  # another worker / next tick, leases held
    assert len(warmed) == 2


def test_hot_leagues_refresh_ahead_every_minute_warm_leagues_only_ensure_and_less_often(monkeypatch):
    warmed = _capture_pass(monkeypatch)
    ttls = {}
    monkeypatch.setattr(league_prewarm, "_take_lease", lambda member, seconds: ttls.setdefault(member, seconds) or True)
    now = 1_000_000.0
    league_prewarm.record_active("HOT", "Dynasty", now=now - 60)
    league_prewarm.record_active("COLD", "Dynasty", now=now - 2 * 86400)
    league_prewarm.record_active("GONE", "Dynasty", now=now - 5 * 86400)  # outside the 3 day active window
    league_prewarm.warm_pass("x.db", now=now, sleep=lambda s: None)
    assert dict((w[0], w[2]) for w in warmed) == {"HOT": True, "COLD": False}
    assert ttls["HOT|Dynasty"] == league_prewarm.HOT_REWARM_SECONDS < 120  # shorter than the cache fresh TTLs
    assert ttls["COLD|Dynasty"] == league_prewarm.WARM_REWARM_SECONDS


def test_a_pass_stops_while_the_sleeper_budget_is_tight(monkeypatch):
    warmed = _capture_pass(monkeypatch)
    monkeypatch.setattr(league_prewarm.sleeper_budget, "over_soft_threshold", lambda: True)
    deferred = []
    monkeypatch.setattr(league_prewarm.sleeper_budget, "note_deferred", lambda: deferred.append(1))
    league_prewarm.record_active("L1", "Dynasty", now=10_000.0)
    assert league_prewarm.warm_pass("x.db", now=10_100.0, sleep=lambda s: None) == 0
    assert warmed == [] and deferred == [1]


def test_a_pass_respects_its_time_budget(monkeypatch):
    warmed = _capture_pass(monkeypatch)
    for i in range(5):
        league_prewarm.record_active(f"L{i}", "Dynasty", now=10_000.0 + i)
    ticks = iter(range(0, 1000, 10))  # every monotonic() read is 10 s later
    n = league_prewarm.warm_pass("x.db", now=10_100.0, time_budget=25, sleep=lambda s: None, monotonic=lambda: next(ticks))
    assert n < 5 and n == len(warmed)


def test_boot_warms_only_the_most_recent_league_in_this_process(monkeypatch):
    warmed = _capture_pass(monkeypatch)
    league_prewarm.record_active("OLD", "Dynasty", now=10_000.0)
    league_prewarm.record_active("NEW", "Dynasty")
    assert league_prewarm.warm_recent("x.db") == 1
    assert [w[0] for w in warmed] == ["NEW"]


def test_a_redis_less_pass_is_a_noop():
    class Boom:
        def __getattr__(self, name):
            def _raise(*a, **k):
                raise redis_cache.RedisError("down")

            return _raise

    redis_cache.set_redis_client_for_testing(Boom())
    assert league_prewarm.warm_pass("x.db", sleep=lambda s: None) == 0


def test_trade_recipes_are_stored_per_roster_replayed_and_capped(monkeypatch):
    from modules import trade_hub_engine

    calls = []
    monkeypatch.setattr(trade_hub_engine, "generate_trade_idea_records_cached", lambda **k: calls.append(k) or [])
    base = {"league_id": "L1", "strategy": "contend", "lens": "Dynasty", "keeper_round_penalty": 0, "usage_roles_pro": False}
    league_prewarm.record_trade_recipe("L1", "Dynasty", 1, {**base, "roster_id": 1, "untouchable_player_ids": ["a"], "gm_target_player_ids": []})
    league_prewarm.record_trade_recipe("L1", "Dynasty", 2, {**base, "roster_id": 2, "untouchable_player_ids": [], "gm_target_player_ids": ["z", "y"]})
    league_prewarm.record_trade_recipe("L1", "Dynasty", 1, {**base, "roster_id": 1, "untouchable_player_ids": ["b"], "gm_target_player_ids": []})  # latest wins
    assert league_prewarm.replay_trade_recipes("L1", "Dynasty", "x.db") == 2
    by_roster = {c["roster_id"]: c for c in calls}
    assert by_roster[1]["untouchable_player_ids"] == ("b",) and by_roster[1]["gm_target_player_ids"] == ()
    assert by_roster[2]["gm_target_player_ids"] == ("z", "y") and by_roster[2]["players_db_path"] == "x.db"
    for rid in range(3, 40):
        league_prewarm.record_trade_recipe("L1", "Dynasty", rid, {**base, "roster_id": rid, "untouchable_player_ids": [], "gm_target_player_ids": []})
    calls.clear()
    # every roster was just active, but only the most recent MAX_REPLAYED_RECIPES are replayed per pass (each is seconds of CPU)
    assert league_prewarm.replay_trade_recipes("L1", "Dynasty", "x.db") == league_prewarm.MAX_REPLAYED_RECIPES
    assert redis_cache.get_redis_client().hlen(league_prewarm.RECIPES_PREFIX + "L1|Dynasty") == league_prewarm.MAX_RECIPES_PER_LEAGUE


def test_replayed_idea_search_fills_only_that_users_entry_never_another_users(monkeypatch):
    """Two users on the same roster id/league but different GM targets: the cache key embeds the targets, so a warm-up for A is not
    served to B (B computes their own) and replay reproduces exactly A's key."""

    from modules import trade_hub_engine

    monkeypatch.setattr(trade_hub_engine.league_value_settings, "league_state_fingerprint", lambda *a: "fp")
    computed = []

    def fake_compute(league_id, roster_id, strategy, lens, db, untouchable, targets, *rest, **kw):
        computed.append(targets)
        return [{"idea": f"for-{','.join(targets) or 'nobody'}"}]

    monkeypatch.setattr(trade_hub_engine, "_generate_trade_idea_records_cached", fake_compute)
    common = dict(league_id="L1", roster_id=3, strategy="contend", lens="Dynasty", players_db_path="x.db")
    a = trade_hub_engine.generate_trade_idea_records_cached(gm_target_player_ids=("p1",), **common)  # user A opens the dashboard
    assert computed == [("p1",)]
    assert league_prewarm.replay_trade_recipes("L1", "Dynasty", "x.db") == 1  # scheduler replays A's recipe: a cache hit
    assert computed == [("p1",)]
    b = trade_hub_engine.generate_trade_idea_records_cached(gm_target_player_ids=("p2",), **common)  # user B, same roster id
    assert computed == [("p1",), ("p2",)]
    assert a[0]["idea"] == "for-p1" and b[0]["idea"] == "for-p2"


def test_a_failing_step_never_raises_and_does_not_stop_the_others(monkeypatch):
    calls = []
    monkeypatch.setattr(
        league_prewarm.league_value_settings, "build_valued_players_frame_cached", lambda **k: (_ for _ in ()).throw(RuntimeError("x"))
    )
    monkeypatch.setattr(league_prewarm.league_rankings, "build_league_summary_and_draft_capital_cached", lambda **k: calls.append("summary"))
    monkeypatch.setattr(league_prewarm.league_rankings, "build_league_rankings_frame_cached", lambda **k: calls.append("rankings"))
    monkeypatch.setattr("modules.waivers_logic.build_waiver_free_agent_pool_cached", lambda **k: calls.append("waivers"))
    league_prewarm.prewarm_league("L1", "Dynasty", "x.db")
    assert calls == ["summary", "rankings", "waivers"]


def test_disabled_under_tests_by_default(monkeypatch):
    monkeypatch.undo()
    assert league_prewarm.touch("L1", "Dynasty", "x.db") is False


def test_redis_down_is_fail_open(monkeypatch):
    class Boom:
        def __getattr__(self, name):
            def _raise(*a, **k):
                raise redis_cache.RedisError("down")

            return _raise

    redis_cache.set_redis_client_for_testing(Boom())
    assert league_prewarm.recent_leagues() == []
    league_prewarm.record_active("L1", "Dynasty")  # no raise
    league_prewarm.note_activity("L1")
    league_prewarm.record_trade_recipe("L1", "Dynasty", 1, {"roster_id": 1})


class _Clock:
    now = 0.0

    def __call__(self):
        return self.now


def test_memo_serves_stale_then_refreshes_in_the_background():
    clock = _Clock()
    memo = derived_cache.Memo("t", ttl_seconds=10, stale_ttl_seconds=100, clock=clock)
    calls, done = [], threading.Event()

    def compute():
        calls.append(1)
        done.set()
        return {"n": len(calls)}

    assert memo.get_or_compute("k", compute) == {"n": 1}
    clock.now = 50  # past fresh, within stale
    done.clear()
    assert memo.get_or_compute("k", compute) == {"n": 1}  # stale value returned at once
    assert done.wait(5)
    for _ in range(200):  # the refresh stores its result just after compute returns
        if memo.get_or_compute("k", compute) == {"n": 2}:
            break
        threading.Event().wait(0.01)
    assert memo.get_or_compute("k", compute) == {"n": 2}


def test_memo_past_the_stale_window_recomputes_synchronously_and_other_keys_never_see_it():
    clock = _Clock()
    memo = derived_cache.Memo("t", ttl_seconds=10, stale_ttl_seconds=100, clock=clock)
    assert memo.get_or_compute("a", lambda: "A1") == "A1"
    clock.now = 500
    assert memo.get_or_compute("a", lambda: "A2") == "A2"
    assert memo.get_or_compute("b", lambda: "B") == "B"  # a different (changed-input) key is always a miss


def test_memo_without_stale_ttl_is_unchanged():
    clock = _Clock()
    memo = derived_cache.Memo("t", ttl_seconds=10, clock=clock)
    memo.get_or_compute("k", lambda: 1)
    clock.now = 11
    assert memo.get_or_compute("k", lambda: 2) == 2


def test_waiver_pool_is_served_stale_keyed_on_the_league_fingerprint_and_rebuilt_when_it_changes(monkeypatch):
    import pandas as pd

    from modules import swr_cache, waivers_logic

    monkeypatch.setattr(swr_cache, "_spawn_refresh", lambda target: None)  # no background thread: stale stays stale
    fingerprint = {"v": "fp-1"}
    monkeypatch.setattr(waivers_logic.league_value_settings, "league_state_fingerprint", lambda *a: fingerprint["v"])
    builds = []

    def build(league_id, lens, db, fp):
        builds.append(fp)
        return pd.DataFrame({"player_id": [fp]}), pd.DataFrame({"player_id": [fp]})

    monkeypatch.setattr(waivers_logic, "_build_waiver_free_agent_pool_cached", build)
    kw = dict(league_id="L1", lens="Dynasty", players_db_path="x.db")
    waivers_logic.build_waiver_free_agent_pool_cached(**kw)
    waivers_logic.build_waiver_free_agent_pool_cached(**kw)
    assert builds == ["fp-1"]  # second call is a hit
    fingerprint["v"] = "fp-2"  # an add/drop/trade: a different key, built synchronously, never the old pool
    valued, _ = waivers_logic.build_waiver_free_agent_pool_cached(**kw)
    assert builds == ["fp-1", "fp-2"] and list(valued["player_id"]) == ["fp-2"]


def test_registry_snapshot_restores_an_empty_redis_after_a_restart(monkeypatch, tmp_path):
    monkeypatch.setenv("DYNASTYGM_STATS_CACHE_DIR", str(tmp_path))
    import time

    league_prewarm.record_active("L1", "Dynasty", now=time.time() - 100)
    league_prewarm.record_active("L2", "", now=time.time() - 50)
    assert league_prewarm.snapshot_registry() is True
    assert league_prewarm.snapshot_registry() is False  # one writer per interval across workers
    assert league_prewarm.restore_registry() == 0  # Redis still has it: nothing to do
    redis_cache.get_redis_client().delete(league_prewarm.ACTIVE_KEY)  # Redis restarted empty
    assert league_prewarm.restore_registry() == 2
    assert league_prewarm.recent_leagues() == [("L2", ""), ("L1", "Dynasty")]


def test_snapshot_is_a_noop_without_a_cache_volume(monkeypatch):
    monkeypatch.delenv("DYNASTYGM_STATS_CACHE_DIR", raising=False)
    assert league_prewarm.snapshot_registry() is False and league_prewarm.restore_registry() == 0
