"""In-process API latency / error-rate aggregation, privacy-safe by construction.

Records only: HTTP method (allow-listed), the ROUTE TEMPLATE (e.g.
``/v1/dashboard/{league_id}``, never the raw path), the status code and the wall
time in ms. Never query strings, headers, cookies, bodies, ids, IPs or tokens:
``record`` does not even accept them. Requests that match no route collapse into
one ``<unmatched>`` label and the number of tracked routes is hard-capped, so
cardinality is bounded.

Per worker process it keeps a fixed-size ring of recent durations per route and,
once per window (default 60 s, checked lazily on the request path, no thread, no
Redis, no I/O besides logging), emits one ``api_timing`` line per route:

    api_timing pid=7 window_s=60 method=GET route=/v1/dashboard/{league_id} n=120 p50=84.1 p95=910.4 p99=1480.2 max=1622.0 c4xx=3 c5xx=1 suppressed=0

plus an immediate ``api_timing_event`` line for a request slower than the
threshold or any 5xx (rate limited per route per window; the overflow count shows
up as ``suppressed=`` on the next window line). /health is counted but never
produces event lines. Every public entry point swallows its own exceptions.
"""

from __future__ import annotations

import logging
import os
import time
from typing import Any

logger = logging.getLogger("fantasygm.api_timing")

UNMATCHED = "<unmatched>"
OVERFLOW = "<overflow>"
_METHODS = frozenset({"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"})
_QUIET_ROUTES = frozenset({"/health"})
RING_SIZE = 1024  # newest durations kept per route per window (n still counts every request)
MAX_ROUTES = 256


def _env_float(name: str, default: float) -> float:
    try:
        value = float(os.environ.get(name, "") or default)
    except ValueError:
        return default
    return value if value >= 0 else default


def enabled() -> bool:
    return os.environ.get("API_REQUEST_TIMING", "1").strip().lower() not in {"0", "false", "off", "no"}


def route_template(scope: dict) -> str:
    """The matched route's template, or ``<unmatched>``. Never returns the raw path."""
    try:
        path = getattr(scope.get("route"), "path", None)
        if isinstance(path, str) and path:
            return path
    except Exception:
        pass
    return UNMATCHED


class _RouteStats:
    __slots__ = ("durs", "n", "max", "c4", "c5", "events", "suppressed")

    def __init__(self) -> None:
        self.durs: list[float] = []
        self.n = 0
        self.max = 0.0
        self.c4 = 0
        self.c5 = 0
        self.events = 0
        self.suppressed = 0


def percentile(sorted_vals: list[float], q: float) -> float:
    """Nearest-rank percentile of an already sorted, non-empty list."""
    idx = max(0, min(len(sorted_vals) - 1, int(-(-q * len(sorted_vals) // 100)) - 1))
    return sorted_vals[idx]


class TimingAggregator:
    def __init__(self, window_s: float = 60.0, slow_ms: float = 1500.0, max_events: int = 5,
                 max_routes: int = MAX_ROUTES, ring: int = RING_SIZE, clock=time.monotonic) -> None:
        self.window_s = window_s
        self.slow_ms = slow_ms
        self.max_events = max_events
        self.max_routes = max_routes
        self.ring = ring
        self._clock = clock
        self._stats: dict[tuple[str, str], _RouteStats] = {}
        self._window_start = clock()

    def record(self, method: str, route: str, status: int, dur_ms: float) -> None:
        try:
            method = method if method in _METHODS else "OTHER"
            key = (method, route)
            st = self._stats.get(key)
            if st is None:
                if len(self._stats) >= self.max_routes:
                    key = (method, OVERFLOW)
                    st = self._stats.get(key)
                if st is None:
                    st = self._stats[key] = _RouteStats()
            st.n += 1
            if len(st.durs) < self.ring:
                st.durs.append(dur_ms)
            else:
                st.durs[st.n % self.ring] = dur_ms
            if dur_ms > st.max:
                st.max = dur_ms
            if 500 <= status < 600:
                st.c5 += 1
            elif 400 <= status < 500:
                st.c4 += 1
            if route not in _QUIET_ROUTES and (status >= 500 or (self.slow_ms and dur_ms >= self.slow_ms)):
                if st.events < self.max_events:
                    st.events += 1
                    reason = "5xx" if status >= 500 else "slow"
                    logger.warning("api_timing_event method=%s route=%s status=%d dur_ms=%.1f reason=%s",
                                   method, route, status, dur_ms, reason)
                else:
                    st.suppressed += 1
            if self._clock() - self._window_start >= self.window_s:
                self.flush()
        except Exception:
            pass

    def flush(self) -> None:
        try:
            stats, self._stats = self._stats, {}
            self._window_start = self._clock()
            pid = os.getpid()
            for (method, route), st in sorted(stats.items()):
                if not st.durs:
                    continue
                vals = sorted(st.durs)
                logger.info(
                    "api_timing pid=%d window_s=%d method=%s route=%s n=%d p50=%.1f p95=%.1f p99=%.1f max=%.1f c4xx=%d c5xx=%d suppressed=%d",
                    pid, int(self.window_s), method, route, st.n, percentile(vals, 50), percentile(vals, 95),
                    percentile(vals, 99), st.max, st.c4, st.c5, st.suppressed,
                )
        except Exception:
            pass


_aggregator: TimingAggregator | None = None


def get_aggregator() -> TimingAggregator:
    global _aggregator
    if _aggregator is None:
        _aggregator = TimingAggregator(
            window_s=_env_float("API_TIMING_WINDOW_S", 60.0) or 60.0,
            slow_ms=_env_float("API_TIMING_SLOW_MS", 1500.0),
            max_events=int(_env_float("API_TIMING_MAX_EVENTS_PER_WINDOW", 5.0)),
        )
    return _aggregator


def record_request(scope: dict[str, Any], status: int, dur_ms: float) -> None:
    """Middleware hook. Reads only method + route template from the scope. Never raises."""
    try:
        if not enabled():
            return
        get_aggregator().record(str(scope.get("method") or ""), route_template(scope), int(status), float(dur_ms))
    except Exception:
        pass
