"""The league bundle starts a league's independent Sleeper reads together instead of one after another, changes no output, and
never multiplies Sleeper calls (debounced, budget-aware, only feeds nothing has cached yet)."""

from __future__ import annotations

import threading
import time

import pytest

from modules import league_bundle, nfl_schedule, sleeper, sleeper_budget, sleeper_cache


@pytest.fixture(autouse=True)
def _enabled(monkeypatch):
    monkeypatch.setenv("LEAGUE_BUNDLE_IN_TESTS", "1")
    league_bundle.reset_for_tests()
    sleeper_cache.reset_for_tests()
    monkeypatch.setattr(sleeper_budget, "over_soft_threshold", lambda: False)
    yield
    league_bundle.reset_for_tests()


class _Recorder:
    def __init__(self, monkeypatch, *, week=3, delay=0.05):
        self.calls: list[tuple] = []
        self.lock = threading.Lock()
        self.live = 0
        self.max_live = 0
        self.delay = delay

        def rec(name, ret):
            def fn(*args):
                with self.lock:
                    self.live += 1
                    self.max_live = max(self.max_live, self.live)
                    self.calls.append((name, *args))
                time.sleep(self.delay)
                with self.lock:
                    self.live -= 1
                return ret

            return fn

        monkeypatch.setattr(sleeper, "get_league", rec("league", {"settings": {"leg": week}}))
        monkeypatch.setattr(sleeper, "get_rosters", rec("rosters", []))
        monkeypatch.setattr(sleeper, "get_users", rec("users", []))
        monkeypatch.setattr(sleeper, "get_traded_picks", rec("picks", []))
        monkeypatch.setattr(sleeper, "get_transactions", rec("tx", []))
        monkeypatch.setattr(sleeper, "get_matchups", rec("mu", []))

    def names(self):
        return sorted(c[0] for c in self.calls)


def test_bundle_fetches_every_independent_read_concurrently(monkeypatch):
    rec = _Recorder(monkeypatch, week=3)
    started = time.perf_counter()
    league_bundle.run("L1")
    elapsed = time.perf_counter() - started
    assert rec.names() == ["league", "mu", "mu", "mu", "picks", "rosters", "tx", "tx", "tx", "users"]
    assert rec.max_live > 3  # not one after another
    assert elapsed < 0.05 * 10 * 0.6  # 10 reads of 50 ms: serial would be 0.5 s


def test_bundle_skips_feeds_a_cache_already_holds(monkeypatch):
    rec = _Recorder(monkeypatch, week=2)
    cached = {f"{sleeper.SLEEPER_BASE}/league/L1/transactions/1", f"{sleeper.SLEEPER_BASE}/league/L1/matchups/2"}
    monkeypatch.setattr(sleeper_cache, "fetched_at", lambda url: 1.0 if url in cached else None)
    league_bundle.run("L1")
    assert sorted((c[0], c[2]) for c in rec.calls if c[0] in ("tx", "mu")) == [("mu", 1), ("tx", 2)]


def test_bundle_does_nothing_more_without_a_current_week(monkeypatch):
    rec = _Recorder(monkeypatch, week=0)
    league_bundle.run("L1")
    assert rec.names() == ["league", "picks", "rosters", "users"]


def test_kick_is_debounced_per_league_and_skips_foreign_keys(monkeypatch):
    rec = _Recorder(monkeypatch, week=1, delay=0.0)
    assert league_bundle.kick("L1", now=100.0) is True
    assert league_bundle.kick("L1", now=110.0) is False
    assert league_bundle.kick("L2", now=110.0) is True
    assert league_bundle.kick("L1", now=100.0 + league_bundle.DEBOUNCE_SECONDS + 1) is True
    assert league_bundle.kick("espn:1:2026") is False
    assert league_bundle.kick("") is False
    deadline = time.time() + 5
    while time.time() < deadline and rec.names().count("league") < 3:
        time.sleep(0.01)
    assert rec.names().count("league") == 3
    assert league_bundle.stats()["debounced"] == 1


def test_kick_yields_to_the_sleeper_budget(monkeypatch):
    monkeypatch.setattr(sleeper_budget, "over_soft_threshold", lambda: True)
    assert league_bundle.kick("L1") is False
    assert league_bundle.stats()["skipped_budget"] == 1


def test_kick_is_off_in_tests_by_default_and_by_kill_switch(monkeypatch):
    monkeypatch.delenv("LEAGUE_BUNDLE_IN_TESTS")
    assert league_bundle.kick("L1") is False
    monkeypatch.setenv("LEAGUE_BUNDLE_IN_TESTS", "1")
    monkeypatch.setenv("LEAGUE_BUNDLE", "0")
    assert league_bundle.kick("L1") is False


def test_a_failing_read_never_raises(monkeypatch):
    _Recorder(monkeypatch, week=2, delay=0.0)

    def boom(*_a):
        raise RuntimeError("sleeper down")

    monkeypatch.setattr(sleeper, "get_rosters", boom)
    league_bundle.run("L1")  # returns normally


def test_transactions_for_weeks_equals_the_serial_loop(monkeypatch):
    feeds = {w: [{"w": w, "i": i} for i in range(w)] for w in range(1, 7)}
    seen = []

    def fake(league_id, week):
        seen.append(week)
        time.sleep(0.03)
        return feeds[week]

    monkeypatch.setattr(sleeper, "get_transactions", fake)
    started = time.perf_counter()
    out = sleeper.get_transactions_for_weeks("L1", range(1, 7))
    elapsed = time.perf_counter() - started
    assert out == {w: feeds[w] for w in range(1, 7)}
    assert list(out) == [1, 2, 3, 4, 5, 6]  # request order kept
    assert elapsed < 0.03 * 6 * 0.7
    assert sleeper.get_transactions_for_weeks("L1", [4]) == {4: feeds[4]}
    assert sleeper.get_transactions_for_weeks("L1", []) == {}


def test_games_csv_is_fetched_once_for_concurrent_cold_callers(monkeypatch, tmp_path):
    import pandas as pd

    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(nfl_schedule, "GAMES_CACHE_PATH", str(tmp_path / "data" / "nfl_games.csv"))
    fetches = []

    class _Resp:
        text = "game_id,week\ng1,1\n"

        def raise_for_status(self):
            return None

    def slow_get(url, timeout=0):
        fetches.append(url)
        time.sleep(0.1)
        return _Resp()

    monkeypatch.setattr(nfl_schedule.requests, "get", slow_get)
    results: list[pd.DataFrame] = []
    threads = [threading.Thread(target=lambda: results.append(nfl_schedule._load_games_uncached())) for _ in range(4)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert len(fetches) == 1
    assert all(list(r["game_id"]) == ["g1"] for r in results)


def test_sign_in_warms_the_default_league_once_off_the_request_path(monkeypatch):
    from services import mobile_api_service as svc

    monkeypatch.delenv("PYTEST_CURRENT_TEST", raising=False)
    svc._sign_in_warmed.clear()
    kicked, touched = [], []
    done = threading.Event()
    monkeypatch.setattr(svc, "_fetch_saved_leagues_cached", lambda *a: ([{"league_id": "A"}, {"league_id": "B", "is_default": True}], ""))
    monkeypatch.setattr(svc.sleeper, "get_league", lambda lid: {"settings": {}, "league_id": lid})
    monkeypatch.setattr(svc.league_bundle, "kick", lambda lid: kicked.append(lid))
    monkeypatch.setattr(svc.league_prewarm, "touch", lambda lid, lens, path, **k: (touched.append((lid, lens)), done.set()))
    assert svc._warm_default_league_on_sign_in({}, "u1", "tok") is True
    assert done.wait(5)
    assert kicked == ["B"] and touched and touched[0][0] == "B"
    assert svc._warm_default_league_on_sign_in({}, "u1", "tok") is False  # debounced per user
    assert svc._warm_default_league_on_sign_in({}, "", "tok") is False
    svc._sign_in_warmed.clear()
