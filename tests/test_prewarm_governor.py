"""Incident 2026-12-10: the league prewarm ran in every worker and saturated the box. Leader election, the CPU/latency governor,
recipe caps and the no-request-path-lock-wait guarantee."""

from __future__ import annotations

import threading
import time

import pytest

from modules import league_prewarm, prewarm_governor, redis_cache, swr_cache


@pytest.fixture(autouse=True)
def _enabled(monkeypatch):
    monkeypatch.setattr(league_prewarm, "_disabled", lambda: False)
    monkeypatch.setattr(league_prewarm, "_led_before", False)
    league_prewarm._recent_local.clear()
    league_prewarm._recipe_local.clear()
    monkeypatch.setattr(league_prewarm.sleeper_budget, "over_soft_threshold", lambda: False)
    monkeypatch.setattr(league_prewarm, "_duty", prewarm_governor.DutyCycle())
    prewarm_governor._requests.clear()
    # isolate from the machine's real load (CI runners are busy); tests of the decision pass explicit signals
    monkeypatch.setattr(prewarm_governor, "load_per_core", lambda: 0.0)
    monkeypatch.setattr(prewarm_governor, "scheduling_lag_ms", lambda *a, **k: 0.0)


# ---------------------------------------------------------------------------------------------------- leader election
def test_only_one_process_leads_and_the_lease_is_renewed_by_its_owner():
    client = redis_cache.get_redis_client()
    assert prewarm_governor.try_lead(client, token=b"A")
    assert not prewarm_governor.try_lead(client, token=b"B")
    assert prewarm_governor.try_lead(client, token=b"A")  # renewal
    assert client.get(prewarm_governor.LEADER_KEY) == b"A"


def test_a_dead_leaders_lease_expires_and_another_worker_takes_over():
    client = redis_cache.get_redis_client()
    assert prewarm_governor.try_lead(client, token=b"A", ttl=1)
    client.delete(prewarm_governor.LEADER_KEY)  # what expiry does
    assert prewarm_governor.try_lead(client, token=b"B")
    assert not prewarm_governor.try_lead(client, token=b"A")


def test_resign_hands_over_only_when_owned():
    client = redis_cache.get_redis_client()
    prewarm_governor.try_lead(client, token=b"A")
    prewarm_governor.resign(client, token=b"B")
    assert not prewarm_governor.try_lead(client, token=b"C")
    prewarm_governor.resign(client, token=b"A")
    assert prewarm_governor.try_lead(client, token=b"C")


def test_only_the_leader_runs_a_pass(monkeypatch):
    passes = []
    monkeypatch.setattr(league_prewarm, "warm_pass", lambda db, **k: passes.append(db) or 0)
    monkeypatch.setattr(league_prewarm, "warm_recent", lambda db, **k: 0)
    monkeypatch.setattr(prewarm_governor, "decide", lambda **k: ("run", ""))
    client = redis_cache.get_redis_client()
    prewarm_governor.try_lead(client, token=b"another-worker")  # someone else leads
    assert league_prewarm.run_tick("x.db") is False and passes == []
    client.delete(prewarm_governor.LEADER_KEY)
    assert league_prewarm.run_tick("x.db") is True and passes == ["x.db"]
    assert league_prewarm.run_tick("x.db") is True  # renews its own lease
    assert len(passes) == 2


def test_four_workers_ticking_run_exactly_one_pass_per_round(monkeypatch):
    passes = []
    monkeypatch.setattr(league_prewarm, "warm_pass", lambda db, **k: passes.append(1) or 0)
    monkeypatch.setattr(league_prewarm, "warm_recent", lambda db, **k: 0)
    monkeypatch.setattr(prewarm_governor, "decide", lambda **k: ("run", ""))
    tokens = [b"w1", b"w2", b"w3", b"w4"]
    results = []
    for token in tokens:  # each "worker" is a different process token
        monkeypatch.setattr(prewarm_governor, "_PROCESS_TOKEN", token)
        results.append(league_prewarm.run_tick("x.db"))
    assert results == [True, False, False, False] and passes == [1]


def test_without_redis_nobody_leads():
    class Boom:
        def __getattr__(self, name):
            def _raise(*a, **k):
                raise redis_cache.RedisError("down")

            return _raise

    assert prewarm_governor.try_lead(Boom(), token=b"A") is False


# ------------------------------------------------------------------------------------------------------------ governor
def test_decide_backs_off_on_load_slow_requests_and_scheduling_lag():
    ok = dict(load=lambda: 0.1, p95=lambda: 100.0, lag=lambda: 1.0)
    assert prewarm_governor.decide(**ok) == ("run", "")
    assert prewarm_governor.decide(**{**ok, "load": lambda: 0.5})[0] == "hot_only"
    assert prewarm_governor.decide(**{**ok, "load": lambda: 0.9})[0] == "skip"
    assert prewarm_governor.decide(**{**ok, "p95": lambda: 5000.0})[0] == "skip"
    assert prewarm_governor.decide(**{**ok, "lag": lambda: 500.0})[0] == "skip"


def test_request_p95_comes_from_recorded_request_durations():
    assert prewarm_governor.request_p95_ms() == 0.0  # too few samples to judge
    for _ in range(20):
        prewarm_governor.record_request(3000.0)
    assert prewarm_governor.request_p95_ms() == 3000.0


def test_a_busy_box_skips_the_whole_pass_and_counts_it(monkeypatch):
    warmed = []
    monkeypatch.setattr(league_prewarm, "prewarm_league", lambda lid, lens, db, hot=False: warmed.append(lid))
    monkeypatch.setattr(prewarm_governor, "decide", lambda **k: ("skip", "load 0.95/core"))
    league_prewarm.record_active("L1", "Dynasty", now=10_000.0)
    before = prewarm_governor.snapshot()["passes_skipped"]
    assert league_prewarm.warm_pass("x.db", now=10_100.0, sleep=lambda s: None) == 0
    assert warmed == [] and prewarm_governor.snapshot()["passes_skipped"] == before + 1
    assert prewarm_governor.snapshot()["skip_reasons"]["load"] >= 1


def test_a_moderately_busy_box_warms_hot_leagues_only(monkeypatch):
    warmed = []
    monkeypatch.setattr(league_prewarm, "prewarm_league", lambda lid, lens, db, hot=False: warmed.append((lid, hot)))
    monkeypatch.setattr(prewarm_governor, "decide", lambda **k: ("hot_only", "load 0.5/core"))
    now = 1_000_000.0
    league_prewarm.record_active("HOT", "Dynasty", now=now - 60)
    league_prewarm.record_active("COLD", "Dynasty", now=now - 86400)
    league_prewarm.warm_pass("x.db", now=now, sleep=lambda s: None)
    assert warmed == [("HOT", True)]


def test_backs_off_mid_pass_when_the_box_becomes_busy(monkeypatch):
    warmed = []
    monkeypatch.setattr(league_prewarm, "prewarm_league", lambda lid, lens, db, hot=False: warmed.append(lid))
    answers = iter([("run", ""), ("run", ""), ("skip", "request p95 4000 ms")] + [("skip", "x")] * 10)
    monkeypatch.setattr(prewarm_governor, "decide", lambda **k: next(answers))
    for i in range(6):
        league_prewarm.record_active(f"L{i}", "Dynasty", now=10_000.0 + i)
    assert league_prewarm.warm_pass("x.db", now=10_100.0, sleep=lambda s: None) == 2


def test_duty_cycle_keeps_cpu_at_or_under_the_cap_by_sleeping():
    duty = prewarm_governor.DutyCycle(max_duty=0.2)
    wall, cpu_used, slept = 0.0, 0.0, 0.0
    for _ in range(50):  # each league costs 2 CPU seconds
        cpu_used += 2.0
        pause = duty.add(2.0, now=wall)
        wall += 2.0 + pause
        slept += pause
    assert cpu_used / wall <= 0.2 + 0.02  # averaged duty at or under 20% of one core (small debt carry-over allowed)
    assert slept > 0


def test_duty_cycle_does_not_sleep_for_negligible_work():
    duty = prewarm_governor.DutyCycle(max_duty=0.2)
    assert [duty.add(0.001, now=float(i)) for i in range(20)] == [0.0] * 20


def test_a_pass_sleeps_to_honour_the_duty_cap(monkeypatch):
    monkeypatch.setattr(league_prewarm, "prewarm_league", lambda lid, lens, db, hot=False: None)
    cpu = iter(x for i in range(100) for x in (float(i * 2), float(i * 2 + 1)))  # every league burns 1 CPU second
    sleeps = []
    for i in range(3):
        league_prewarm.record_active(f"L{i}", "Dynasty", now=10_000.0 + i)
    league_prewarm.warm_pass("x.db", now=10_100.0, sleep=sleeps.append, cpu_clock=lambda: next(cpu))
    assert sum(sleeps) >= 3 * (1.0 / prewarm_governor.MAX_DUTY - 1.0) * 0.99  # 4 s of rest per CPU second at 20%


# ------------------------------------------------------------------------------------------------------------- recipes
def _recipe(rid):
    return {"league_id": "L1", "roster_id": rid, "strategy": "contend", "lens": "Dynasty", "keeper_round_penalty": 0, "usage_roles_pro": False,
            "untouchable_player_ids": [], "gm_target_player_ids": []}


def test_only_recently_active_rosters_are_replayed_capped_at_three(monkeypatch):
    from modules import trade_hub_engine

    calls = []
    monkeypatch.setattr(trade_hub_engine, "generate_trade_idea_records_cached", lambda **k: calls.append(k["roster_id"]) or [])
    for rid in range(1, 9):
        league_prewarm.record_trade_recipe("L1", "Dynasty", rid, _recipe(rid))
    client = redis_cache.get_redis_client()
    seen = league_prewarm.RECIPE_SEEN_PREFIX + "L1|Dynasty"
    now = time.time()
    for rid in range(1, 9):  # roster 1..8 last active rid*10 minutes ago: only 1, 2 within the last 30 minutes
        client.zadd(seen, {str(rid): now - rid * 700})
    assert league_prewarm.replay_trade_recipes("L1", "Dynasty", "x.db") == 2  # rosters 1 and 2 (10 and 20 minutes ago)
    assert sorted(calls) == [1, 2]
    calls.clear()
    for rid in range(1, 9):
        client.zadd(seen, {str(rid): now - 10})
    assert league_prewarm.replay_trade_recipes("L1", "Dynasty", "x.db") == 3 == league_prewarm.MAX_REPLAYED_RECIPES


def test_warm_leagues_never_replay_recipes_and_league_open_never_does(monkeypatch):
    replayed = []
    monkeypatch.setattr(league_prewarm, "replay_trade_recipes", lambda *a, **k: replayed.append(1) or 0)
    monkeypatch.setattr(league_prewarm, "_league_steps", lambda *a: ())
    monkeypatch.setattr(league_prewarm, "_resolve_lens", lambda lid, lens: lens or "Dynasty")
    league_prewarm.prewarm_league("L1", "Dynasty", "x.db", hot=False)
    assert replayed == []
    league_prewarm.prewarm_league("L1", "Dynasty", "x.db", hot=True)
    assert replayed == [1]
    replayed.clear()
    league_prewarm.touch("L9", "Dynasty", "x.db", background=False)  # a user opening a league warms frames only
    assert replayed == []


def test_league_open_warms_nothing_while_the_box_is_busy(monkeypatch):
    warmed = []
    monkeypatch.setattr(league_prewarm, "prewarm_league", lambda lid, lens, db, hot=False: warmed.append(lid))
    monkeypatch.setattr(prewarm_governor, "decide", lambda **k: ("skip", "load 0.9/core"))
    assert league_prewarm.touch("L1", "Dynasty", "x.db", background=False) is False and warmed == []
    assert "L1" in [league for league, _ in league_prewarm.recent_leagues()]  # still remembered for the leader's next pass


# ------------------------------------------------------------------------------- no request-path waits on prewarm locks
def test_a_user_miss_never_waits_on_a_warm_up_build():
    client = redis_cache.get_redis_client()
    key = "pw:k1"
    started, release, user_result = threading.Event(), threading.Event(), []

    def warm_compute():
        started.set()
        release.wait(5)
        return "warm"

    def warm():
        with redis_cache.warming():
            redis_cache.redis_single_flight_cache(cache_key=key, ttl_seconds=60, compute=warm_compute)

    thread = threading.Thread(target=warm)
    thread.start()
    assert started.wait(5)
    assert client.exists("lock:warm:" + key) and not client.exists("lock:" + key)  # a separate namespace
    t0 = time.monotonic()
    user_result.append(redis_cache.redis_single_flight_cache(cache_key=key, ttl_seconds=60, compute=lambda: "user"))
    assert time.monotonic() - t0 < 1.0 and user_result == ["user"]  # computed itself instead of polling behind the warm-up
    release.set()
    thread.join()


def test_a_warm_up_skips_instead_of_waiting_when_a_user_is_building_the_key():
    client = redis_cache.get_redis_client()
    client.set("lock:pw:k2", "user-token", px=15_000)
    ran = []
    with redis_cache.warming():
        with pytest.raises(redis_cache.WarmSkipped):
            redis_cache.redis_single_flight_cache(cache_key="pw:k2", ttl_seconds=60, compute=lambda: ran.append(1))
    assert ran == []


def test_two_warm_ups_of_one_key_do_not_poll_each_other():
    client = redis_cache.get_redis_client()
    client.set("lock:warm:pw:k3", "other-warmer", px=15_000)
    t0 = time.monotonic()
    with redis_cache.warming():
        with pytest.raises(redis_cache.WarmSkipped):
            redis_cache.redis_single_flight_cache(cache_key="pw:k3", ttl_seconds=60, compute=lambda: 1)
    assert time.monotonic() - t0 < 0.5


def test_swr_miss_on_the_warm_path_skips_rather_than_polls_and_the_user_path_is_unaffected():
    client = redis_cache.get_redis_client()
    client.set("lock:warm:pw:k4", "other-warmer", px=15_000)
    with swr_cache.warm_mode("ensure"):
        with pytest.raises(redis_cache.WarmSkipped):
            swr_cache.redis_swr_cache(cache_key="pw:k4", fresh_ttl_seconds=60, stale_ttl_seconds=600, compute=lambda: 1)
    assert swr_cache.redis_swr_cache(cache_key="pw:k4", fresh_ttl_seconds=60, stale_ttl_seconds=600, compute=lambda: 7) == 7


def test_prewarm_league_survives_a_skipped_build_and_keeps_going(monkeypatch):
    ran = []

    def skipped():
        raise redis_cache.WarmSkipped("k")

    monkeypatch.setattr(league_prewarm, "_league_steps", lambda *a: (skipped, lambda: ran.append("second")))
    monkeypatch.setattr(league_prewarm, "_resolve_lens", lambda lid, lens: "Dynasty")
    league_prewarm.prewarm_league("L1", "Dynasty", "x.db", hot=False)
    assert ran == ["second"]


# ------------------------------------------------------------------------------------------------------------- ops stats
def test_stats_are_published_for_ops_without_leaking_league_ids(monkeypatch):
    league_prewarm.record_active("SECRET-LEAGUE", "Dynasty", now=10_000.0)
    prewarm_governor.publish(0.05)
    data = prewarm_governor.read_published()
    assert data["duty_cycle_window"] == 0.05 and data["max_duty"] == prewarm_governor.MAX_DUTY
    assert "SECRET-LEAGUE" not in str(data)


def test_kill_switch_keeps_the_scheduler_off(monkeypatch):
    monkeypatch.undo()
    monkeypatch.setenv("LEAGUE_PREWARM", "0")
    monkeypatch.delenv("PYTEST_CURRENT_TEST", raising=False)
    monkeypatch.delenv("DYNASTYGM_TEST_MODE", raising=False)
    assert league_prewarm._disabled() is True
