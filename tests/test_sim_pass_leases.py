"""A timer pass with many leagues due and a slow clock: leases are taken a batch at a time, a league is played once however many passes overlap,
one failing league stops nobody, and what a pass did not reach waits for the next one (oldest due first)."""

from __future__ import annotations

import threading
import time
import uuid
from collections import Counter
from datetime import datetime, timedelta, timezone

import pytest

from modules.sim import league_core as core
from modules.sim.league_store import EPOCH, LEAGUES, InMemoryLeagueBackend, LeagueStore, iso, parse_time
from modules.sim.store import SimStoreError

T0 = datetime(2027, 1, 4, 12, 0, tzinfo=timezone.utc)


class Slow:
    """A clock and a stand-in for ``run_tick``: every league takes ``each`` seconds, and a hook may run another pass in the middle of this one."""

    def __init__(self, store, each=1.0):
        self.store, self.each, self.t = store, each, T0
        self.calls: list[str] = []
        self.hooks: dict[int, object] = {}
        self.fail: set[str] = set()

    def now(self):
        return self.t

    def tick(self, store, league, now):
        lid = str(league["id"])
        self.calls.append(lid)
        hook = self.hooks.pop(len(self.calls), None)
        if hook:
            hook()
        self.t += timedelta(seconds=self.each)
        if lid in self.fail:
            raise RuntimeError("boom")
        store.set_league(lid, {"tick_no": int(league["tick_no"]) + 1, "next_due_at": iso(now + timedelta(days=1)), "locked_until": EPOCH})
        return "ran"


def world(n, monkeypatch, each=1.0):
    store = LeagueStore(InMemoryLeagueBackend())
    for i in range(n):  # all due at the same minute, as leagues sharing a game hour are
        ok, err = store.b.insert(LEAGUES, {"id": str(uuid.uuid4()), "name": f"L{i}", "variant": "private", "status": "playing", "tick_no": 0,
                                           "next_due_at": iso(T0 - timedelta(seconds=n - i)), "locked_until": EPOCH, "created_at": iso(T0)})
        assert ok, err
    slow = Slow(store, each)
    monkeypatch.setattr(core, "run_tick", slow.tick)
    monkeypatch.setattr(core, "ensure_weekly_league", lambda *a, **k: None)
    return store, slow


def ticks(store):
    return Counter(int(r["tick_no"]) for r in store.b.tables[LEAGUES])


def run(store, slow, **kw):
    return core.run_pass(store, slow.t, lambda s: None, open_weekly=False, clock=slow.now, workers=1, **kw)  # one hand-moved clock: one league at a time


def test_three_hundred_due_leagues_and_a_second_pass_in_the_middle_play_each_league_once(monkeypatch):
    store, slow = world(300, monkeypatch)
    inner: list[dict] = []
    slow.hooks[200] = lambda: inner.append(core.run_pass(store, slow.t, lambda s: None, open_weekly=False, clock=slow.now, budget_seconds=10**6, workers=1))
    first = run(store, slow, budget_seconds=10**6)  # 300 seconds of work: longer than a lease
    assert first["errors"] == [] and inner[0]["errors"] == []
    assert len(slow.calls) == 300 and len(set(slow.calls)) == 300, "a league was played twice or not at all"
    assert ticks(store) == Counter({1: 300})
    assert len(first["ticked"]) + len(inner[0]["ticked"]) == 300


def test_the_old_all_at_once_lease_would_have_lapsed_for_the_leagues_at_the_back(monkeypatch):
    store, slow = world(300, monkeypatch)
    rows = store.claim_due(T0, core.LEASE_SECONDS)  # what a pass took before: every league, leased from the start of the pass
    assert len(rows) == 300 and all(parse_time(r["locked_until"]) == T0 + timedelta(seconds=core.LEASE_SECONDS) for r in rows)
    # a batch holds only what it will play next
    store2, slow2 = world(300, monkeypatch)
    batch = store2.claim_due(T0, core.LEASE_SECONDS, limit=core.CLAIM_BATCH)
    assert len(batch) == core.CLAIM_BATCH
    assert sum(1 for r in store2.b.tables[LEAGUES] if r["locked_until"] != EPOCH) == core.CLAIM_BATCH


def test_a_pass_stops_claiming_when_its_budget_is_used_and_the_next_pass_takes_the_rest_oldest_first(monkeypatch):
    store, slow = world(300, monkeypatch)
    oldest = sorted(store.b.tables[LEAGUES], key=lambda r: r["next_due_at"])
    first = run(store, slow)  # default budget: 50 seconds at one second a league
    assert first["deferred"] is True and 50 <= len(slow.calls) < 100
    done = set(slow.calls)
    assert {r["id"] for r in oldest[: len(done)]} == done, "the leagues waiting longest are played first"
    slow.t = T0 + timedelta(seconds=60)
    seen = len(slow.calls)
    run(store, slow)
    assert len(slow.calls) > seen and len(set(slow.calls)) == len(slow.calls)
    for _ in range(10):
        slow.t += timedelta(seconds=60)
        run(store, slow)
    assert ticks(store) == Counter({1: 300}) and len(slow.calls) == 300


def test_one_failing_league_holds_nobody_up_and_keeps_its_lease_until_it_lapses(monkeypatch):
    store, slow = world(30, monkeypatch)
    bad = sorted(store.b.tables[LEAGUES], key=lambda r: r["next_due_at"])[3]["id"]
    slow.fail.add(bad)
    got = run(store, slow, budget_seconds=10**6)
    assert [e["league"] for e in got["errors"]] == [bad]
    assert ticks(store) == Counter({1: 29, 0: 1})
    again = run(store, slow, budget_seconds=10**6)  # still leased: not hammered every pass
    assert again["ticked"] == [] and slow.calls.count(bad) == 1
    slow.t += timedelta(seconds=core.LEASE_SECONDS + 1)
    slow.fail.clear()
    run(store, slow, budget_seconds=10**6)
    assert ticks(store) == Counter({1: 30})


def test_a_lease_close_to_lapsing_is_renewed_before_the_league_is_played_and_lost_to_another_runner_it_is_skipped(monkeypatch):
    store, slow = world(5, monkeypatch, each=0)
    rows = store.claim_due(T0, core.LEASE_SECONDS, limit=5, lease_at=T0)
    held = rows[2]
    slow.t = T0 + timedelta(seconds=core.LEASE_SECONDS - 10)
    assert store.renew_lease(held["id"], held["locked_until"], slow.t + timedelta(seconds=core.LEASE_SECONDS))
    assert not store.renew_lease(held["id"], held["locked_until"], slow.t + timedelta(seconds=5)), "a lease that is not the one taken cannot be renewed"


def test_leagues_are_played_side_by_side_each_once_and_reported_in_the_order_they_were_due(monkeypatch):
    store, _ = world(40, monkeypatch)
    order = [r["id"] for r in sorted(store.b.tables[LEAGUES], key=lambda r: r["next_due_at"])]
    lock, now_playing, most, calls = threading.Lock(), [0], [0], []

    def tick(store, league, now):
        with lock:
            now_playing[0] += 1
            most[0] = max(most[0], now_playing[0])
            calls.append(league["id"])
        time.sleep(0.02)  # the database
        with lock:
            now_playing[0] -= 1
        if league["id"] == order[7]:
            raise RuntimeError("boom")
        store.set_league(league["id"], {"tick_no": 1, "next_due_at": iso(now + timedelta(days=1)), "locked_until": EPOCH})
        return "ran"

    monkeypatch.setattr(core, "run_tick", tick)
    got = core.run_pass(store, T0, lambda s: None, open_weekly=False)
    assert 1 < most[0] <= core.PASS_WORKERS
    assert len(calls) == 40 and len(set(calls)) == 40
    assert [e["league"] for e in got["errors"]] == [order[7]]
    assert [t["league"] for t in got["ticked"]] == [i for i in order if i != order[7]]


def test_storage_going_away_in_the_middle_lets_the_leagues_being_played_finish(monkeypatch):
    store, _ = world(30, monkeypatch)
    finished = []

    def tick(store, league, now):
        time.sleep(0.02)
        finished.append(league["id"])
        store.set_league(league["id"], {"tick_no": 1, "next_due_at": iso(now + timedelta(days=1)), "locked_until": EPOCH})
        return "ran"

    monkeypatch.setattr(core, "run_tick", tick)
    claim, asked = store.claim_due, []

    def claim_twice(*a, **k):
        asked.append(1)
        if len(asked) > 2:
            raise SimStoreError("Could not reach Supabase table storage.")
        return claim(*a, **k)

    store.claim_due = claim_twice
    with pytest.raises(SimStoreError):
        core.run_pass(store, T0, lambda s: None, open_weekly=False)
    assert len(finished) == 2 * core.CLAIM_BATCH and ticks(store) == Counter({1: 20, 0: 10})
