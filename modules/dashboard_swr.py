"""User-keyed stale-while-revalidate cache of the finished Today dashboard briefing (``GET /v1/leagues/{id}/dashboard``).

Why: the dashboard's inner caches are keyed by league-state fingerprint, so any roster move makes the next request a cold ~5 s
compute. This keeps the previous briefing and serves it instantly while one background refresh (cluster-wide single flight via
``swr_cache``) rebuilds it.

* Key = user id, league id, roster id, lens, ``defer_trade_ideas`` and the entitlement string, plus a per-(user, league) version
  that the write endpoints that feed the briefing (team stance, GM stance, GM targets) bump. One user can never read another's entry.
* The cached value stores the league-state fingerprint it was computed under. When the current fingerprint differs the entry is
  still served (that is the point), flagged with the additive optional ``stale_as_of`` ISO timestamp, and a refresh is triggered.
  The field is absent on a fresh, same-fingerprint response.
* Only the briefing BEFORE per-request gating is cached. The Free-tier trade-tile ledger claim, premium cap selection, profile /
  entitlement lookup, roster resolution and the league pre-warm touch all run per request in the endpoint.
* Off unless ``DASHBOARD_SWR_CACHE`` is truthy (1/true/yes/on). Fail-open: any Redis error computes directly.
"""

from __future__ import annotations

import datetime as _dt
import logging
import os
import time
from typing import Any, Callable

from modules import redis_cache, swr_cache
from modules.redis_cache import redis_exceptions

logger = logging.getLogger("fantasygm.dashboard_swr")

FRESH_TTL_SECONDS = 60.0
# Short on purpose: a kickoff changes the "This week" lock state and news/injuries move, none of which the fingerprint sees.
STALE_TTL_SECONDS = 600
_VERSION_TTL_SECONDS = 30 * 24 * 3600


def enabled() -> bool:
    return os.environ.get("DASHBOARD_SWR_CACHE", "0").strip().lower() in {"1", "true", "yes", "on"}


def _version_key(user_id: str, league_id: str) -> str:
    return redis_cache.build_cache_key("dashboard_swr_ver", str(user_id), str(league_id))


def _version(client: Any, user_id: str, league_id: str) -> str:
    try:
        raw = client.get(_version_key(user_id, league_id))
    except redis_exceptions.RedisError:
        return "0"
    if raw is None:
        return "0"
    return raw.decode("utf-8") if isinstance(raw, bytes) else str(raw)


def bump_version(user_id: str, league_id: str) -> None:
    """Invalidate this user's cached dashboards for the league (next request recomputes synchronously). Never raises."""

    if not enabled() or not user_id:
        return
    try:
        client = redis_cache.get_redis_client()
        key = _version_key(user_id, league_id)
        client.incr(key)
        client.expire(key, _VERSION_TTL_SECONDS)
    except Exception:
        logger.warning("Could not bump dashboard SWR version for league %s.", league_id, exc_info=True)


def cache_key(
    client: Any, *, user_id: str, league_id: str, roster_id: str, lens: str, defer_trade_ideas: bool, entitlement: str
) -> str:
    return redis_cache.build_cache_key(
        "dashboard_swr",
        str(user_id), str(league_id), str(roster_id), str(lens), bool(defer_trade_ideas), str(entitlement),
        _version(client, user_id, league_id),
    )


def serve(
    *,
    user_id: str,
    league_id: str,
    roster_id: str,
    lens: str,
    defer_trade_ideas: bool,
    entitlement: str,
    fingerprint: str,
    compute: Callable[[str], dict[str, Any]],
    clock: Callable[[], float] = time.time,
) -> tuple[dict[str, Any], str | None]:
    """Return ``(bundle, stale_as_of)``. ``compute(fingerprint)`` builds the pre-gating bundle and must stamp
    ``bundle["fingerprint"]``. ``stale_as_of`` is set only when a served entry was built under a different fingerprint."""

    try:
        client = redis_cache.get_redis_client()
        key = cache_key(
            client, user_id=user_id, league_id=league_id, roster_id=roster_id, lens=lens,
            defer_trade_ideas=defer_trade_ideas, entitlement=entitlement,
        )
        entry = swr_cache._decode(client.get(key))
    except redis_exceptions.RedisError:
        logger.warning("Redis unreachable for dashboard SWR; computing uncached (fail-open).", exc_info=True)
        return compute(fingerprint), None

    def _compute() -> dict[str, Any]:
        return compute(fingerprint)

    if entry is None:
        return swr_cache.redis_swr_cache(
            cache_key=key, fresh_ttl_seconds=FRESH_TTL_SECONDS, stale_ttl_seconds=STALE_TTL_SECONDS,
            compute=_compute, clock=clock,
        ), None

    stamped, bundle = entry
    changed = bundle.get("fingerprint") != fingerprint
    if changed or (clock() - stamped) >= FRESH_TTL_SECONDS:
        swr_cache._refresh_in_background(client, key, STALE_TTL_SECONDS, _compute, 15.0, clock)
    stale_as_of = None
    if changed:
        stale_as_of = _dt.datetime.fromtimestamp(stamped, tz=_dt.timezone.utc).isoformat()
    return bundle, stale_as_of
