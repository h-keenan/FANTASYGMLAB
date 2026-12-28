"""One parallel fan-out for the independent Sleeper reads every league screen starts with.

Opening a league used to walk its upstream reads one after another inside whichever endpoint arrived first (league, then the owner's
rosters, then users, traded picks, then 1 transaction feed per week, then 1 matchup feed per week), and every other first-paint endpoint
did the same walk in its own request thread. Cold, that is 20-30 serial ~100-150 ms round trips (3-4 s) before any compute starts.

``kick`` starts all of them at once, off the request path: the reads are the same cached, single-flight, budget-aware calls the
endpoints already make (``modules.sleeper`` over ``modules.sleeper_cache``), so a request that reaches one of them while the bundle is
fetching it waits for that one fetch (follower of the single flight) and a request that arrives later finds it cached. Nothing here
is returned or shared except through those caches, so outputs cannot differ: a bundle that fails or is skipped leaves the request to
make the same calls itself.

Bounded: one small shared pool (``MAX_WORKERS`` at a time across the process), one bundle per league per ``DEBOUNCE_SECONDS``, and it
yields to the Sleeper budget (over the soft threshold it does nothing, like every other warm-up)."""

from __future__ import annotations

import concurrent.futures
import contextvars
import logging
import os
import threading
import time
from typing import Callable

from modules import sleeper, sleeper_budget, sleeper_cache

logger = logging.getLogger("fantasygm.league_bundle")

MAX_WORKERS = 8
DEBOUNCE_SECONDS = 45.0
MAX_WEEKS = 18
_POOL = concurrent.futures.ThreadPoolExecutor(max_workers=MAX_WORKERS, thread_name_prefix="dgm-bundle")
_COORD = concurrent.futures.ThreadPoolExecutor(max_workers=4, thread_name_prefix="dgm-bundle-coord")
_lock = threading.Lock()
_started: dict[str, float] = {}
_stats = {"started": 0, "debounced": 0, "skipped_budget": 0}


def _safely(call: Callable[[], object]) -> object:
    try:
        return call()
    except Exception:  # the endpoint repeats the real call and handles/raises it itself
        logger.debug("league bundle read failed", exc_info=True)
        return None


def _wait_all(calls: list[Callable[[], object]], ctx: contextvars.Context, timeout: float) -> list[object]:
    futures = [_POOL.submit(ctx.copy().run, _safely, call) for call in calls]
    concurrent.futures.wait(futures, timeout=timeout)
    return [f.result() if f.done() else None for f in futures]


def _current_week(league: object) -> int:
    try:
        return max(0, min(MAX_WEEKS, int(((league or {}).get("settings") or {}).get("leg") or 0)))  # type: ignore[union-attr]
    except Exception:
        return 0


def run(league_id: str, ctx: contextvars.Context | None = None, *, timeout: float = 20.0) -> None:
    """Fetch the league's independent reads concurrently; returns when they have all finished. Never raises."""

    try:
        ctx = ctx or contextvars.copy_context()
        first_wave: list[Callable[[], object]] = [
            lambda: sleeper.get_league(league_id),
            lambda: sleeper.get_rosters(league_id),
            lambda: sleeper.get_users(league_id),
            lambda: sleeper.get_traded_picks(league_id),
        ]
        league = _wait_all(first_wave, ctx, timeout)[0]
        week = _current_week(league)
        if week <= 0:
            return
        # The per-week feeds the waivers, dashboard and playoff-odds paths read, fetched together instead of one after the other.
        # Only feeds this cluster has never read (nothing cached, not even a stale copy): refreshing a feed that is merely past its
        # 30 s TTL stays with the request that needs it, so re-opening a league never multiplies Sleeper calls.
        calls: list[Callable[[], object]] = []
        for w in range(1, week + 1):
            tx_url = f"{sleeper.SLEEPER_BASE}/league/{league_id}/transactions/{w}"
            if sleeper_cache.fetched_at(tx_url) is None:
                calls.append(lambda w=w: sleeper.get_transactions(league_id, w))
            mu_url = sleeper._matchups_url(league_id, w)
            if mu_url and sleeper_cache.fetched_at(mu_url) is None:
                calls.append(lambda w=w: sleeper.get_matchups(league_id, w))
        if calls:
            _wait_all(calls, ctx, timeout)
    except Exception:
        logger.debug("league bundle failed", exc_info=True)


def kick(league_id: str, *, now: float | None = None) -> bool:
    """Start the bundle for ``league_id`` in the background unless one ran or is running within DEBOUNCE_SECONDS. Never blocks or raises."""

    try:
        if os.environ.get("LEAGUE_BUNDLE") == "0" or (os.environ.get("PYTEST_CURRENT_TEST") and not os.environ.get("LEAGUE_BUNDLE_IN_TESTS")):
            return False
        if not league_id or str(league_id).startswith(("espn:", "fleaflicker:", "mfl:", "yahoo:", "manual:")):
            return False
        if sleeper_budget.over_soft_threshold():
            with _lock:
                _stats["skipped_budget"] += 1
            return False
        t = time.monotonic() if now is None else now
        with _lock:
            if t - _started.get(league_id, -1e9) < DEBOUNCE_SECONDS:
                _stats["debounced"] += 1
                return False
            _started[league_id] = t
            if len(_started) > 1024:
                for key in sorted(_started, key=_started.get)[:256]:
                    _started.pop(key, None)
            _stats["started"] += 1
        ctx = contextvars.copy_context()  # carries the caller's Sleeper priority (a free-tier request stays deferrable)
        _COORD.submit(run, league_id, ctx)
        return True
    except Exception:
        logger.debug("league bundle could not start", exc_info=True)
        return False


def stats() -> dict[str, int]:
    with _lock:
        return dict(_stats)


def reset_for_tests() -> None:
    with _lock:
        _started.clear()
        for k in _stats:
            _stats[k] = 0
