"""Admission control for the background league prewarm: it may only use the box's SPARE capacity.

The prewarm is a nicety; a user request or a static asset is not. Python threads share the GIL with request handling, so a lowered
thread priority does not stop a warm pass starving the event loop, and N workers each running one would multiply the load. So:

* **Leader lease** (``try_lead``): exactly one process, cluster-wide, runs the warm loop. Others only renew interest every tick
  (one Redis GET). A dead leader's lease expires within ``LEADER_TTL_SECONDS`` and another worker takes over.
* **Load gate** (``decide``): before every league the governor looks at the 1-minute load average per core, this process's recent
  request p95, and the scheduling lag of the warm thread itself (how late a 20 ms sleep wakes up: a direct measure of GIL/CPU
  contention). ``skip`` ends the pass, ``hot_only`` restricts it to hot leagues, ``run`` is normal.
* **Duty cycle** (``DutyCycle``): the warm thread's CPU time is metered on a rolling window and each unit of work is followed by a
  sleep that keeps the average at or under ``MAX_DUTY`` (default 20% of ONE core), however many leagues are active.

Everything is injectable (clocks, load source) so it is unit-testable without a busy machine.
"""

from __future__ import annotations

import collections
import json
import logging
import os
import threading
import time
import uuid
from typing import Any, Callable

from redis import exceptions as redis_exceptions

from modules import redis_cache

logger = logging.getLogger("fantasygm.prewarm_governor")


def _env_float(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name, default))
    except (TypeError, ValueError):
        return default


LEADER_KEY = "lock:prewarm:leader"
LEADER_TTL_SECONDS = 60
STATS_KEY = "prewarm:stats"

MAX_DUTY = _env_float("LEAGUE_PREWARM_MAX_DUTY", 0.20)  # fraction of ONE core, averaged over DUTY_WINDOW_SECONDS
DUTY_WINDOW_SECONDS = 120.0
MIN_DUTY_SLEEP_SECONDS = 0.2  # smaller debts accumulate instead of becoming a lot of tiny sleeps
MAX_DUTY_SLEEP_SECONDS = 30.0
LOAD_PER_CORE_SKIP = _env_float("LEAGUE_PREWARM_LOAD_SKIP", 0.70)  # 1-min loadavg / cores at or over this: do nothing
LOAD_PER_CORE_HOT_ONLY = _env_float("LEAGUE_PREWARM_LOAD_HOT_ONLY", 0.45)
REQUEST_P95_SKIP_MS = _env_float("LEAGUE_PREWARM_P95_SKIP_MS", 1500.0)
LAG_SKIP_MS = _env_float("LEAGUE_PREWARM_LAG_SKIP_MS", 120.0)
REQUEST_WINDOW_SECONDS = 60.0

_PROCESS_TOKEN = uuid.uuid4().hex.encode("utf-8")
_lock = threading.Lock()
_requests: collections.deque[tuple[float, float]] = collections.deque(maxlen=1000)  # (monotonic, ms)


# ------------------------------------------------------------------------------------------------------- leader election
def is_leader_token() -> bytes:
    return _PROCESS_TOKEN


def try_lead(client: Any = None, *, token: bytes | None = None, ttl: int = LEADER_TTL_SECONDS) -> bool:
    """Acquire or renew the cluster-wide prewarm leader lease. True only for the one process that currently leads. Fail closed:
    when Redis is unreachable nobody leads (prewarm needs Redis anyway)."""

    token = _PROCESS_TOKEN if token is None else token
    try:
        client = client or redis_cache.get_redis_client()
        if client.set(LEADER_KEY, token, nx=True, ex=ttl):
            return True
        with client.pipeline() as pipe:
            pipe.watch(LEADER_KEY)
            if pipe.get(LEADER_KEY) != token:
                pipe.unwatch()
                return False
            pipe.multi()
            pipe.expire(LEADER_KEY, ttl)
            pipe.execute()
        return True
    except redis_exceptions.WatchError:
        return False
    except Exception:
        logger.debug("prewarm leader election failed", exc_info=True)
        return False


def resign(client: Any = None, *, token: bytes | None = None) -> None:
    token = _PROCESS_TOKEN if token is None else token
    try:
        client = client or redis_cache.get_redis_client()
        if client.get(LEADER_KEY) == token:
            client.delete(LEADER_KEY)
    except Exception:
        pass


# --------------------------------------------------------------------------------------------------------- load signals
def record_request(duration_ms: float, *, now: float | None = None) -> None:
    """Called per finished request by the timing middleware (O(1), lock-free append on a bounded deque)."""

    _requests.append((time.monotonic() if now is None else now, float(duration_ms)))


def request_p95_ms(*, now: float | None = None) -> float:
    stamp = time.monotonic() if now is None else now
    values = sorted(ms for ts, ms in list(_requests) if stamp - ts <= REQUEST_WINDOW_SECONDS)
    if len(values) < 5:
        return 0.0
    return values[min(len(values) - 1, int(len(values) * 0.95))]


def load_per_core() -> float:
    try:
        return os.getloadavg()[0] / max(1, os.cpu_count() or 1)
    except (OSError, AttributeError):
        return 0.0


def scheduling_lag_ms(sleep: Callable[[float], None] = time.sleep, clock: Callable[[], float] = time.perf_counter) -> float:
    """How late a 20 ms sleep wakes: with the GIL / CPU contended by request handling this grows."""

    started = clock()
    sleep(0.02)
    return max(0.0, (clock() - started - 0.02) * 1000.0)


def decide(
    *,
    load: Callable[[], float] | None = None,
    p95: Callable[[], float] | None = None,
    lag: Callable[[], float] | None = None,
) -> tuple[str, str]:
    """('run' | 'hot_only' | 'skip', reason). Signals default to the live ones, looked up at call time."""

    load = load or load_per_core
    p95 = p95 or request_p95_ms
    lag = lag or scheduling_lag_ms
    ratio = load()
    if ratio >= LOAD_PER_CORE_SKIP:
        return "skip", f"load {ratio:.2f}/core"
    slow = p95()
    if slow >= REQUEST_P95_SKIP_MS:
        return "skip", f"request p95 {slow:.0f} ms"
    delay = lag()
    if delay >= LAG_SKIP_MS:
        return "skip", f"scheduling lag {delay:.0f} ms"
    if ratio >= LOAD_PER_CORE_HOT_ONLY:
        return "hot_only", f"load {ratio:.2f}/core"
    return "run", ""


# ------------------------------------------------------------------------------------------------------------ duty cycle
class DutyCycle:
    """Rolling CPU-time meter for the warm thread plus the sleep that keeps it under ``max_duty`` of one core."""

    def __init__(self, max_duty: float = MAX_DUTY, window: float = DUTY_WINDOW_SECONDS) -> None:
        self.max_duty = max(0.01, float(max_duty))
        self.window = window
        self._spans: collections.deque[tuple[float, float]] = collections.deque()  # (wall end, cpu seconds)
        self._debt = 0.0

    def add(self, cpu_seconds: float, *, now: float) -> float:
        """Record one unit of work; returns how long the caller must now sleep (0 when under the cap)."""

        cpu_seconds = max(0.0, cpu_seconds)
        self._spans.append((now, cpu_seconds))
        while self._spans and now - self._spans[0][0] > self.window:
            self._spans.popleft()
        self._debt += cpu_seconds * (1.0 / self.max_duty - 1.0)
        if self._debt < MIN_DUTY_SLEEP_SECONDS:
            return 0.0
        pause = min(self._debt, MAX_DUTY_SLEEP_SECONDS)
        self._debt -= pause
        return pause

    def duty(self, *, now: float) -> float:
        used = sum(cpu for end, cpu in self._spans if now - end <= self.window)
        return used / self.window


# ------------------------------------------------------------------------------------------------------------------ stats
_stats: dict[str, Any] = {
    "passes": 0, "passes_skipped": 0, "leagues_warmed": 0, "recipes_replayed": 0,
    "skip_reasons": {}, "cpu_seconds": 0.0, "started_at": time.time(), "last_pass_at": None, "last_decision": "", "role": "follower",
}


def note(**incr: float) -> None:
    with _lock:
        for key, value in incr.items():
            _stats[key] = _stats.get(key, 0) + value


def note_skip(reason: str) -> None:
    label = reason.split(" ")[0] if reason else "other"
    with _lock:
        _stats["passes_skipped"] += 1
        _stats["skip_reasons"][label] = _stats["skip_reasons"].get(label, 0) + 1
        _stats["last_decision"] = reason


def set_stat(**values: Any) -> None:
    with _lock:
        _stats.update(values)


def set_role(role: str) -> None:
    with _lock:
        _stats["role"] = role


def snapshot(duty: float = 0.0) -> dict[str, Any]:
    with _lock:
        out = json.loads(json.dumps(_stats))
    wall = max(1.0, time.time() - out["started_at"])
    out["duty_cycle_avg"] = round(out["cpu_seconds"] / wall, 4)
    out["duty_cycle_window"] = round(duty, 4)
    out["max_duty"] = MAX_DUTY
    out["pid"] = os.getpid()
    return out


def publish(duty: float = 0.0, client: Any = None) -> None:
    """Leader: expose the stats to ``/v1/internal/prewarm`` (any worker can answer) and the log."""

    data = snapshot(duty)
    logger.info(
        "prewarm stats: passes=%s skipped=%s leagues=%s recipes=%s duty_avg=%.3f duty_window=%.3f skips=%s",
        data["passes"], data["passes_skipped"], data["leagues_warmed"], data["recipes_replayed"],
        data["duty_cycle_avg"], data["duty_cycle_window"], data["skip_reasons"],
    )
    try:
        (client or redis_cache.get_redis_client()).set(STATS_KEY, json.dumps(data), ex=600)
    except Exception:
        logger.debug("could not publish prewarm stats", exc_info=True)


def read_published(client: Any = None) -> dict[str, Any] | None:
    try:
        raw = (client or redis_cache.get_redis_client()).get(STATS_KEY)
        return json.loads(raw) if raw else None
    except Exception:
        return None
