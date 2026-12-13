"""Precompute the expensive per-league derived data before the user asks for it, for EVERY active league.

Why users still hit cold builds (measured 2026-12-01: dashboard 5.4 s, waivers 1.6 s, my-team 0.55 s, team-rankings 0.65 s cold;
10-100 ms warm):

* Only 12 leagues were warmed per 90 s tick and at boot, most recent first, so the 13th active league was never warmed.
* Only the valued frame, rankings and draft capital were warmed. The waiver pool (a clock-bucket cache: every visit after a 2 minute
  lull was a cold rebuild), the Trade Hub / Dashboard idea search (per roster) and the Sleeper reads behind them were not.
* A changed league fingerprint (any add, drop or trade) is a new key; nothing rebuilt it until a user asked.

Incident 2026-12-10 (box CPU saturated, /health 2 s, static assets 2 s): EVERY uvicorn worker ran this loop, so N workers x a pass
every 15 s with a 40 s budget was near-continuous CPU, GIL-contending with request handling. Now (see ``prewarm_governor``):

* ONE leader: a Redis leader lease elects a single worker that runs the loop; the other workers' threads only try to take the lease
  over each tick (one Redis GET). A dead leader's lease expires within a minute. No pass runs in a request worker, so the warm-up
  never multiplies with ``--workers``. (``touch`` on a league open still warms that one league in the requesting worker, but only
  when the governor says the box has spare capacity, and never replays recipes.)
* A CPU/latency governor: before every league it checks load average per core, request p95 and the warm thread's own scheduling
  lag; a busy box skips the pass (or runs hot leagues only), and a duty-cycle meter sleeps after each league so the warm thread's
  CPU averages at most ``LEAGUE_PREWARM_MAX_DUTY`` (20%) of one core, however many leagues are active.
* Waiver boards: the Waivers board (0.7-1.4 s of CPU per roster) is cached under a content fingerprint (``waiver_board_cache``); hot
  leagues' most recently active rosters (at most ``MAX_REPLAYED_WAIVER_BOARDS``) are replayed from a recorded recipe in ensure mode, so a
  transaction / lineup change / new week is rebuilt here, governor-checked per roster, before the user opens Waivers.
* Priorities: hot leagues first (registry order); per-roster idea recipes only for rosters seen in the last 30 minutes, at most
  ``MAX_REPLAYED_RECIPES`` (3) per league and only for hot leagues; warm leagues in ensure mode (missing keys only); fresh entries
  are never rebuilt (refresh-ahead only inside the last 45 s of the fresh TTL).
* Warm-up builds use their own lock namespace (``redis_cache.warming``): a user request never polls behind a warm-up, and a warm-up
  skips (never waits) when anyone is already building the key.
* Ops: ``/v1/internal/prewarm`` (bearer ops key) and an INFO log line per pass show duty cycle, skips and counts.
  ``LEAGUE_PREWARM=0`` stays the kill switch.

How the work is split (unchanged):

* Registry: any league-scoped request (``note_activity``) and league open / dashboard (``touch``) record ``league|lens`` in a Redis
  sorted set scored by last activity. ``ACTIVE_WINDOW_SECONDS`` (default 3 days) is "active".
* Every pass walks the active set, most recent first, up to ``MAX_ACTIVE_LEAGUES``. A league is *hot* (active in the last
  ``HOT_WINDOW_SECONDS``) or *warm*. A league takes a Redis lease before it is warmed (one worker per league per interval):
  hot leagues every ``HOT_REWARM_SECONDS`` (below the 120 s fresh TTLs) with refresh-ahead (an entry within
  ``REFRESH_AHEAD_SECONDS`` of going stale is rebuilt now, inline, so users only see fresh hits); warm leagues every
  ``WARM_REWARM_SECONDS`` in *ensure* mode (a missing key, i.e. a changed fingerprint, is built; an existing entry is left to the
  stale-while-revalidate path, so a quiet league costs a handful of Redis reads).
* Both tiers also replay the observed per-roster Trade Hub / Dashboard idea search (``record_trade_recipe``). Recipes are keyed
  by roster and the replayed cache key embeds that roster's own GM targets, so one user's entry is never served to another.
* Pacing: one warm thread per worker at lowered priority, ``PACE_SECONDS`` between leagues, a time budget per pass, and the pass
  stops while ``sleeper_budget`` is over its soft threshold (Sleeper allows ~1000 calls/minute per IP).
* Durability: Redis here is ephemeral (no volume, 200 MB LRU), so the registry is also snapshotted to a JSON file on the existing
  ``DYNASTYGM_STATS_CACHE_DIR`` volume and restored at boot when Redis comes back empty (a Redis restart would otherwise forget
  every active league until each user returned).
* Boot: the leader builds the single most recent league once, then the loop covers the rest.

Everything is best effort and fail-open: a failure is logged at debug level and the request path computes exactly as before.
"""

from __future__ import annotations

import json
import logging
import os
import sys
import threading
import time
from typing import Any, Callable

import atexit
import contextvars

from modules import (
    league_rankings,
    league_value_settings,
    prewarm_governor,
    redis_cache,
    sleeper,
    sleeper_budget,
    swr_cache,
    waiver_board_cache,
)

logger = logging.getLogger("fantasygm.league_prewarm")


def _env_float(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name, default))
    except (TypeError, ValueError):
        return default


ACTIVE_KEY = "prewarm:active_leagues"
RECIPES_PREFIX = "prewarm:recipes:"
LEASE_PREFIX = "lock:prewarm:lease:"
DEFAULT_LENS = ""  # "the league's default lens", resolved when the league is warmed (a request path that has no lens yet)

ACTIVE_WINDOW_SECONDS = _env_float("LEAGUE_PREWARM_ACTIVE_DAYS", 3.0) * 24 * 3600
RETAIN_SECONDS = 7 * 24 * 3600
MAX_ACTIVE_LEAGUES = int(_env_float("LEAGUE_PREWARM_MAX_LEAGUES", 400))
HOT_WINDOW_SECONDS = 30 * 60
HOT_REWARM_SECONDS = 60.0
WARM_REWARM_SECONDS = 600.0
REFRESH_AHEAD_SECONDS = 45.0  # < the 120 s fresh TTL: an entry older than ~75 s is replaced on the next hot pass
LOOP_INTERVAL_SECONDS = 15.0
PASS_TIME_BUDGET_SECONDS = 40.0
PACE_SECONDS = 0.25
MAX_RECIPES_PER_LEAGUE = 24  # recorded (stored) per league
MAX_REPLAYED_WAIVER_BOARDS = 2  # waiver boards rebuilt per hot pass per league (most recently active rosters; ~1 s CPU each)
MAX_REPLAYED_RECIPES = 3  # replayed per hot pass per league: only the most recently active rosters
RECIPE_ACTIVE_SECONDS = 30 * 60  # a roster is "active" for replay if its idea search was seen this recently
RECIPE_SEEN_PREFIX = "prewarm:recipe_seen:"
_LOCAL_DEBOUNCE_SECONDS = 60.0

_lock = threading.Lock()
_recent_local: dict[str, float] = {}
_recipe_local: dict[str, str] = {}
_scheduler_started = False
_replay_enabled: contextvars.ContextVar[bool] = contextvars.ContextVar("league_prewarm_replay", default=True)
_duty = prewarm_governor.DutyCycle()
_led_before = False


def _disabled() -> bool:
    return bool(os.environ.get("PYTEST_CURRENT_TEST") or os.environ.get("DYNASTYGM_TEST_MODE")) or os.environ.get(
        "LEAGUE_PREWARM", "1"
    ).strip().lower() in {"0", "false", "no", "off"}


def _member(league_id: str, lens: str) -> str:
    return f"{league_id}|{lens}"


def _split(member: Any) -> tuple[str, str] | None:
    text = member.decode("utf-8") if isinstance(member, bytes) else str(member)
    league_id, sep, lens = text.partition("|")
    return (league_id, lens) if league_id and sep else None


def _resolve_lens(league_id: str, lens: str) -> str:
    if lens:
        return lens
    league = sleeper.get_league(league_id)
    return league_value_settings.default_lens_for_league(league) if league else ""


def _lower_thread_priority() -> None:
    if not sys.platform.startswith("linux"):
        return
    try:
        current = os.getpriority(os.PRIO_PROCESS, threading.get_native_id())
        os.setpriority(os.PRIO_PROCESS, threading.get_native_id(), min(19, current + 10))
    except Exception:
        pass


# ----------------------------------------------------------------------------------------------------------- one league
def _league_steps(league_id: str, lens: str, players_db_path: str) -> tuple[Callable[[], object], ...]:
    from modules import waivers_logic

    return (
        lambda: league_value_settings.build_valued_players_frame_cached(league_id=league_id, lens=lens, players_db_path=players_db_path),
        lambda: league_rankings.build_league_summary_and_draft_capital_cached(league_id=league_id, lens=lens, players_db_path=players_db_path),
        lambda: league_rankings.build_league_rankings_frame_cached(league_id=league_id, lens=lens, players_db_path=players_db_path),
        lambda: waivers_logic.build_waiver_free_agent_pool_cached(league_id=league_id, lens=lens, players_db_path=players_db_path),
    )


def prewarm_league(league_id: str, lens: str, players_db_path: str, *, hot: bool = False) -> None:
    """Build (or refresh) the shared derived frames for one league/lens. Never raises.

    ``hot`` refreshes entries that are about to go stale (refresh-ahead); otherwise only keys that do not exist yet (a changed
    fingerprint, an expired entry) are built. Both replay the observed per-roster idea searches in the same mode."""

    mode = swr_cache.warm_mode("ahead", REFRESH_AHEAD_SECONDS) if hot else swr_cache.warm_mode("ensure")
    with mode:
        try:
            lens = _resolve_lens(league_id, lens)
        except Exception:
            logger.debug("league prewarm could not resolve the lens for %s", league_id, exc_info=True)
            return
        if not lens:
            return
        for step in _league_steps(league_id, lens, players_db_path):
            try:
                step()
            except Exception:
                logger.debug("league prewarm step failed for %s/%s", league_id, lens, exc_info=True)
        if hot and _replay_enabled.get():
            replay_trade_recipes(league_id, lens, players_db_path)
            replay_waiver_boards(league_id, lens)


# --------------------------------------------------------------------------------------------- per-roster idea recipes
def record_trade_recipe(league_id: str, lens: str, roster_id: Any, params: dict[str, Any]) -> None:
    """Remember the exact (JSON) arguments of one roster's idea search so a hot league can be refreshed ahead of the user.

    Keyed by roster (latest wins, at most ``MAX_RECIPES_PER_LEAGUE`` rosters per league). Holds ids only, never tokens."""

    if _disabled() or not league_id or roster_id is None:
        return
    try:
        blob = json.dumps(params, sort_keys=True, default=list)
        local_key = f"{league_id}|{lens}|{roster_id}"
        now = time.monotonic()
        with _lock:
            same = _recipe_local.get(local_key) == blob
            if same and now - _recent_local.get("seen:" + local_key, -1e9) < _LOCAL_DEBOUNCE_SECONDS:
                return
            if len(_recipe_local) > 2048:
                _recipe_local.clear()
            _recipe_local[local_key] = blob
            _recent_local["seen:" + local_key] = now
        client = redis_cache.get_redis_client()
        key = RECIPES_PREFIX + _member(league_id, lens)
        if not client.hexists(key, str(roster_id)) and client.hlen(key) >= MAX_RECIPES_PER_LEAGUE:
            return
        if not same:
            client.hset(key, str(roster_id), blob)
            client.expire(key, int(RETAIN_SECONDS))
        seen_key = RECIPE_SEEN_PREFIX + _member(league_id, lens)
        client.zadd(seen_key, {str(roster_id): time.time()})  # when the roster was last active (drives which recipes are replayed)
        client.expire(seen_key, int(RETAIN_SECONDS))
    except Exception:
        logger.debug("could not record trade recipe", exc_info=True)


def replay_trade_recipes(league_id: str, lens: str, players_db_path: str, *, now: float | None = None) -> int:
    """Re-run the cached idea search (refresh-ahead) for the rosters ACTIVE in the last ``RECIPE_ACTIVE_SECONDS``, most recent
    first, at most ``MAX_REPLAYED_RECIPES``: each search is seconds of CPU, so only the people likely to look next are worth it.
    Returns how many ran."""

    from modules import trade_hub_engine

    try:
        client = redis_cache.get_redis_client()
        member = _member(league_id, lens)
        rosters = client.zrevrangebyscore(
            RECIPE_SEEN_PREFIX + member, "+inf", (time.time() if now is None else now) - RECIPE_ACTIVE_SECONDS, start=0, num=MAX_REPLAYED_RECIPES
        )
        raw = [blob for blob in client.hmget(RECIPES_PREFIX + member, rosters) if blob] if rosters else []
    except Exception:
        return 0
    ran = 0
    for blob in raw:
        if prewarm_governor.decide(lag=lambda: 0.0)[0] == "skip":
            break
        try:
            params = json.loads(blob)
            for name in ("untouchable_player_ids", "gm_target_player_ids"):
                params[name] = tuple(params.get(name) or ())
            trade_hub_engine.generate_trade_idea_records_cached(players_db_path=players_db_path, **params)
            ran += 1
        except Exception:
            logger.debug("trade recipe replay failed for %s/%s", league_id, lens, exc_info=True)
    if ran:
        prewarm_governor.note(recipes_replayed=ran)
    return ran


def replay_waiver_boards(league_id: str, lens: str, *, now: float | None = None) -> int:
    """Rebuild the Waivers board of the rosters ACTIVE in the last ``RECIPE_ACTIVE_SECONDS`` (most recent first, at most
    ``MAX_REPLAYED_WAIVER_BOARDS``) so the next waivers read is a cache hit. Ensure mode: an existing entry is left alone, only a
    missing key (a changed fingerprint: transaction, lineup change, new week) is built. The governor is asked before EVERY roster
    (a busy box stops here: no extra CPU when busy) and the build skips, never waits, when the key is already being built.
    Returns how many rosters were replayed."""

    recipes = waiver_board_cache.active_recipes(
        league_id, lens, within=RECIPE_ACTIVE_SECONDS, limit=MAX_REPLAYED_WAIVER_BOARDS, now=now
    )
    ran = 0
    for recipe in recipes:
        if prewarm_governor.decide(lag=lambda: 0.0)[0] == "skip":
            break
        try:
            with swr_cache.warm_mode("ensure"):
                if waiver_board_cache.replay(league_id, lens, recipe):
                    ran += 1
        except redis_cache.WarmSkipped:
            continue
        except Exception:
            logger.debug("waiver board replay failed for %s/%s", league_id, lens, exc_info=True)
    if ran:
        prewarm_governor.note(waiver_boards_replayed=ran)
    return ran


# ---------------------------------------------------------------------------------------------------------- registry
def record_active(league_id: str, lens: str, *, now: float | None = None) -> None:
    try:
        client = redis_cache.get_redis_client()
        stamp = time.time() if now is None else now
        client.zadd(ACTIVE_KEY, {_member(league_id, lens): stamp})
        client.zremrangebyscore(ACTIVE_KEY, "-inf", stamp - RETAIN_SECONDS)
    except redis_cache.RedisError:
        logger.debug("could not record active league", exc_info=True)


def recent_leagues_scored(
    *, within: float | None = None, limit: int = MAX_ACTIVE_LEAGUES, now: float | None = None
) -> list[tuple[str, str, float]]:
    """(league_id, lens, last_active_epoch), most recent first."""

    within = ACTIVE_WINDOW_SECONDS if within is None else within
    try:
        stamp = time.time() if now is None else now
        raw = redis_cache.get_redis_client().zrevrangebyscore(
            ACTIVE_KEY, "+inf", stamp - within, start=0, num=limit, withscores=True
        )
    except redis_cache.RedisError:
        return []
    out: list[tuple[str, str, float]] = []
    for member, score in raw:
        parts = _split(member)
        if parts:
            out.append((parts[0], parts[1], float(score)))
    return out


def recent_leagues(*, within: float | None = None, limit: int = MAX_ACTIVE_LEAGUES, now: float | None = None) -> list[tuple[str, str]]:
    return [(league_id, lens) for league_id, lens, _ in recent_leagues_scored(within=within, limit=limit, now=now)]


def note_activity(league_id: str, lens: str = DEFAULT_LENS) -> None:
    """Any league-scoped request: keep the league in the active set (debounced per process; one Redis write per minute)."""

    if _disabled() or not league_id:
        return
    member = _member(league_id, lens)
    now = time.monotonic()
    with _lock:
        if now - _recent_local.get("act:" + member, -1e9) < _LOCAL_DEBOUNCE_SECONDS:
            return
        _recent_local["act:" + member] = now
        if len(_recent_local) > 2048:
            _recent_local.clear()
    record_active(league_id, lens)


def touch(league_id: str, lens: str, players_db_path: str, *, background: bool = True) -> bool:
    """League open: remember it and warm it off the request path. Returns True when a warm-up was started."""

    if _disabled() or not league_id:
        return False
    record_active(league_id, lens)
    if prewarm_governor.decide(lag=lambda: 0.0)[0] != "run":  # a busy box warms nothing on demand; the leader pass catches up
        prewarm_governor.note_skip("touch: box busy")
        return False
    member = _member(league_id, lens)
    now = time.monotonic()
    with _lock:
        if now - _recent_local.get(member, -1e9) < _LOCAL_DEBOUNCE_SECONDS:
            return False
        _recent_local[member] = now
        if len(_recent_local) > 512:
            for key in sorted(_recent_local, key=_recent_local.get)[:128]:
                _recent_local.pop(key, None)
    def _warm() -> None:
        token = _replay_enabled.set(False)  # a league open warms the shared frames only; per-roster searches are the leader's job
        try:
            prewarm_league(league_id, lens, players_db_path, hot=True)
        finally:
            _replay_enabled.reset(token)

    if not background:
        _warm()
        return True
    threading.Thread(target=_warm, name="dgm-league-prewarm", daemon=True).start()
    return True


# -------------------------------------------------------------------------------------------------- registry snapshot
SNAPSHOT_FILENAME = "prewarm_active_leagues.json"
SNAPSHOT_EVERY_SECONDS = 120


def _snapshot_path() -> str | None:
    base = os.environ.get("DYNASTYGM_STATS_CACHE_DIR", "").strip()
    return os.path.join(base, SNAPSHOT_FILENAME) if base else None


def snapshot_registry() -> bool:
    """Write the active set to the cache volume (one worker per ``SNAPSHOT_EVERY_SECONDS``). Never raises."""

    path = _snapshot_path()
    if not path:
        return False
    try:
        client = redis_cache.get_redis_client()
        if not client.set("lock:prewarm:snapshot", "1", nx=True, ex=SNAPSHOT_EVERY_SECONDS):
            return False
        rows = [[league_id, lens, score] for league_id, lens, score in recent_leagues_scored()]
        tmp = f"{path}.{os.getpid()}.tmp"
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(tmp, "w", encoding="utf-8") as handle:
            json.dump(rows, handle)
        os.replace(tmp, path)
        return True
    except Exception:
        logger.debug("could not snapshot the prewarm registry", exc_info=True)
        return False


def restore_registry() -> int:
    """Boot: re-seed an EMPTY Redis registry from the snapshot. Returns how many leagues were restored."""

    path = _snapshot_path()
    if not path or not os.path.exists(path):
        return 0
    try:
        client = redis_cache.get_redis_client()
        if client.zcard(ACTIVE_KEY):
            return 0
        with open(path, encoding="utf-8") as handle:
            rows = json.load(handle)
        members = {_member(str(r[0]), str(r[1])): float(r[2]) for r in rows if len(r) == 3 and r[0]}
        if members:
            client.zadd(ACTIVE_KEY, members)
        return len(members)
    except Exception:
        logger.debug("could not restore the prewarm registry", exc_info=True)
        return 0


# ---------------------------------------------------------------------------------------------------------- scheduler
def _take_lease(member: str, seconds: float) -> bool:
    try:
        return bool(redis_cache.get_redis_client().set(LEASE_PREFIX + member, "1", nx=True, px=max(1000, int(seconds * 1000))))
    except redis_cache.RedisError:
        return False


def warm_pass(
    players_db_path: str,
    *,
    now: float | None = None,
    time_budget: float = PASS_TIME_BUDGET_SECONDS,
    pace: float = PACE_SECONDS,
    sleep: Callable[[float], None] = time.sleep,
    monotonic: Callable[[], float] = time.monotonic,
    cpu_clock: Callable[[], float] = time.thread_time,
) -> int:
    """One scheduled pass over every active league (most recent first). A league is warmed only if this worker wins its lease,
    so overlapping workers and ticks never repeat it. Returns how many leagues were warmed."""

    stamp = time.time() if now is None else now
    deadline = monotonic() + time_budget
    warmed = 0
    prewarm_governor.note(passes=1)
    prewarm_governor.set_stat(last_pass_at=time.time())
    for league_id, lens, last_active in recent_leagues_scored(now=stamp):
        if monotonic() >= deadline:
            break
        if sleeper_budget.over_soft_threshold():
            sleeper_budget.note_deferred()
            break
        decision, reason = prewarm_governor.decide()
        if decision == "skip":
            prewarm_governor.note_skip(reason)
            break
        hot = stamp - last_active < HOT_WINDOW_SECONDS
        if not hot and decision == "hot_only":
            prewarm_governor.note_skip(reason)
            continue
        if not _take_lease(_member(league_id, lens), HOT_REWARM_SECONDS if hot else WARM_REWARM_SECONDS):
            continue
        cpu_started = cpu_clock()
        prewarm_league(league_id, lens, players_db_path, hot=hot)
        cpu = max(0.0, cpu_clock() - cpu_started)
        warmed += 1
        prewarm_governor.note(leagues_warmed=1, cpu_seconds=cpu)
        sleep(pace)
        pause = _duty.add(cpu, now=monotonic())  # hold the average CPU of this thread to MAX_DUTY of one core
        if pause > 0:
            sleep(pause)
    snapshot_registry()
    return warmed


def warm_recent(players_db_path: str, *, limit: int = 1) -> int:
    """Boot: build the most recent ``limit`` leagues in THIS process regardless of leases (the shared entries are Redis hits, so
    this fills the process-local memos a restarted worker would otherwise build on its first user's request)."""

    leagues = recent_leagues(limit=limit)
    for league_id, lens in leagues:
        prewarm_league(league_id, lens, players_db_path, hot=False)
    return len(leagues)


def run_tick(players_db_path: str) -> bool:
    """One scheduler tick. Only the elected leader does any work; everyone else just tries to take the lease over. Returns True
    when this process led."""

    global _led_before
    if not prewarm_governor.try_lead():
        prewarm_governor.set_role("follower")
        return False
    prewarm_governor.set_role("leader")
    if not _led_before:
        _led_before = True
        atexit.register(prewarm_governor.resign)  # a clean worker exit hands the lease over immediately
        try:
            restore_registry()
            if prewarm_governor.decide()[0] != "skip":
                warm_recent(players_db_path)
        except Exception:
            logger.debug("boot prewarm failed", exc_info=True)
    try:
        warm_pass(players_db_path)
    except Exception:
        logger.debug("scheduled prewarm failed", exc_info=True)
    prewarm_governor.publish(_duty.duty(now=time.monotonic()))
    return True


def start_background(players_db_path: str, *, interval: float = LOOP_INTERVAL_SECONDS) -> None:
    """Worker boot: start the (leader-elected) scheduler thread. Idempotent; a no-op under tests or with LEAGUE_PREWARM=0."""

    global _scheduler_started
    if _disabled():
        return
    with _lock:
        if _scheduler_started:
            return
        _scheduler_started = True

    def _loop() -> None:
        _lower_thread_priority()
        sleeper_budget.set_low_priority_for_thread()
        time.sleep(min(interval, 5.0) * (0.5 + (os.getpid() % 10) / 10))  # de-synchronise the workers' first election
        while True:
            try:
                run_tick(players_db_path)
            except Exception:
                logger.debug("prewarm tick failed", exc_info=True)
            time.sleep(interval)

    threading.Thread(target=_loop, name="dgm-league-prewarm-scheduler", daemon=True).start()
