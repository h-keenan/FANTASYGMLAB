"""Stale-while-revalidate cache for the Waivers board, plus the per-roster recipes the league prewarm replays.

Why: the board (``modules.waiver_board`` over the shared roster-value model) is 0.7-1.4 s of pure CPU inside the waivers read and was
rebuilt for every visit whose in-process memo had expired, although it is a pure function of its inputs.

The cache key is a content fingerprint of EVERY input of the board, never a clock bucket (``modules.swr_cache``): the roster-value
context's own fingerprint (valued frame and pool entry, this roster, every roster, league payload, settings, posture, season
window: a transaction, a lineup change, a new week or a scoring change all change it), the lens, the week, entitlement, the needs
model, the free agents' acquisition columns (kickoff locks, waiver clocks), the matchup and defense context, untouchables, the usage
guard, the season-stats file stamp, the playoff-odds slice (my odds, likely opponents), trending adds, FAAB history and the user's
stance. An input that cannot be fingerprinted disables the cache for that request (it computes exactly as before).

Recipes: a request records the per-user inputs a Supabase-less prewarm cannot read (declared stance, GM stance, untouchable ids,
entitlement; ids and keys only, never tokens). The elected prewarm leader replays the most recently active rosters of hot leagues
through the same payload function, so the same key is filled before the user asks (``league_prewarm.replay_waiver_boards``).
"""

from __future__ import annotations

import json
import logging
import os
import time
from typing import Any, Callable, Mapping

import pandas as pd

from modules import derived_cache, redis_cache, swr_cache, waiver_board

logger = logging.getLogger("fantasygm.waiver_board_cache")

CODE_REV = "1"  # bump when a change to the board's computation is not visible in its inputs
FRESH_TTL_SECONDS = 900.0
STALE_TTL_SECONDS = 6 * 3600
LOCK_TIMEOUT_SECONDS = 20.0
_ACQUISITION_COLUMNS = (
    "player_id", "injury_replacement_fit", "injury_replacement_note", "acquisition", "acquisition_reason", "acquisition_until",
    "acquisition_can_start_this_week",
)

RECIPES_PREFIX = "prewarm:wrecipes:"
SEEN_PREFIX = "prewarm:wrecipe_seen:"
RETAIN_SECONDS = 7 * 24 * 3600
MAX_RECIPES_PER_LEAGUE = 24
_LOCAL_DEBOUNCE_SECONDS = 60.0
_recorded_local: dict[str, tuple[str, float]] = {}


def _stats_stamp(season_stats: Mapping[str, Any] | None, season: int | None) -> list[Any]:
    """The season-stats file's identity (they change only when it is rewritten), cheaper than hashing 100k+ cells."""

    from modules import sleeper

    stamp: list[Any] = [len(season_stats or {})]
    try:
        stat = os.stat(sleeper.PLAYER_STATS_CACHE_TEMPLATE.format(season=int(season or sleeper.default_player_stats_season())))
        stamp += [stat.st_mtime_ns, stat.st_size]
    except Exception:
        stamp += [None, None]
    return stamp


def board_key(*, bundle_fp: str | None, parts: Mapping[str, Any], free_agents: pd.DataFrame, season_stats: Mapping[str, Any] | None,
              season: int | None) -> str | None:
    """The SWR cache key, or None when any input has no stable content identity."""

    if not derived_cache.ENABLED or not bundle_fp:
        return None
    try:
        columns = [c for c in _ACQUISITION_COLUMNS if c in free_agents.columns]
        acquisition = free_agents[columns].astype(str).values.tolist() if columns else []
        digest = derived_cache.fingerprint(
            "waiver_board", waiver_board.MODEL_VERSION, CODE_REV, bundle_fp, dict(parts), acquisition, _stats_stamp(season_stats, season)
        )
    except (derived_cache.Unfingerprintable, TypeError, ValueError):
        return None
    return redis_cache.build_cache_key("waiver_board", digest)


def cached_board(key: str | None, compute: Callable[[], dict[str, Any]]) -> dict[str, Any]:
    """The board for ``key`` (SWR); ``compute`` directly when there is no key. Under the prewarm it skips (never waits) when the
    key is already being built; a request never waits behind a warm-up (its own lock namespace, ``redis_cache.warming``)."""

    if key is None:
        return compute()
    return swr_cache.redis_swr_cache(
        cache_key=key, fresh_ttl_seconds=FRESH_TTL_SECONDS, stale_ttl_seconds=STALE_TTL_SECONDS, compute=compute,
        lock_timeout_seconds=LOCK_TIMEOUT_SECONDS,
    )


# ------------------------------------------------------------------------------------------------------------ recipes
def record_recipe(league_id: str, lens: str, roster_id: Any, recipe: Mapping[str, Any]) -> None:
    """Remember one roster's per-user inputs (latest wins, at most ``MAX_RECIPES_PER_LEAGUE`` rosters per league)."""

    if not league_id or roster_id is None:
        return
    if os.environ.get("PYTEST_CURRENT_TEST") and not os.environ.get("WAIVER_RECIPES_IN_TESTS"):
        return
    try:
        blob = json.dumps(dict(recipe), sort_keys=True, default=list)
        local_key = f"{league_id}|{lens}|{roster_id}"
        now = time.monotonic()
        prior = _recorded_local.get(local_key)
        if prior is not None and prior[0] == blob and now - prior[1] < _LOCAL_DEBOUNCE_SECONDS:
            return
        if len(_recorded_local) > 2048:
            _recorded_local.clear()
        _recorded_local[local_key] = (blob, now)
        client = redis_cache.get_redis_client()
        member = f"{league_id}|{lens}"
        key = RECIPES_PREFIX + member
        if not client.hexists(key, str(roster_id)) and client.hlen(key) >= MAX_RECIPES_PER_LEAGUE:
            return
        if prior is None or prior[0] != blob:
            client.hset(key, str(roster_id), blob)
            client.expire(key, RETAIN_SECONDS)
        client.zadd(SEEN_PREFIX + member, {str(roster_id): time.time()})
        client.expire(SEEN_PREFIX + member, RETAIN_SECONDS)
    except Exception:
        logger.debug("could not record waiver recipe", exc_info=True)


def active_recipes(league_id: str, lens: str, *, within: float, limit: int, now: float | None = None) -> list[dict[str, Any]]:
    """The recipes of the rosters seen in the last ``within`` seconds, most recent first."""

    try:
        client = redis_cache.get_redis_client()
        member = f"{league_id}|{lens}"
        rosters = client.zrevrangebyscore(
            SEEN_PREFIX + member, "+inf", (time.time() if now is None else now) - within, start=0, num=limit
        )
        blobs = [b for b in client.hmget(RECIPES_PREFIX + member, rosters) if b] if rosters else []
        return [json.loads(b) for b in blobs]
    except Exception:
        return []


_replayer: Callable[[str, str, dict[str, Any]], None] | None = None


def register_replayer(fn: Callable[[str, str, dict[str, Any]], None]) -> None:
    """The service registers the function that rebuilds one roster's waivers payload from a recipe (modules never import the app)."""

    global _replayer
    _replayer = fn


def replay(league_id: str, lens: str, recipe: dict[str, Any]) -> bool:
    if _replayer is None:
        return False
    _replayer(league_id, lens, recipe)
    return True
