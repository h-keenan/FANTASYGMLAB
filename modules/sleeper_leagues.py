import concurrent.futures
import contextvars
import threading
import time
import requests
from dataclasses import dataclass
from datetime import datetime
from typing import Dict, List, Literal, Optional
from urllib.parse import quote

from modules import season_clock
from modules import sleeper as _sleeper
from modules import sleeper_budget

SLEEPER_BASE = "https://api.sleeper.app/v1"

# Set by _resolve_user_id / lookup_user_leagues when the latest provider failure was an HTTP 429 (module-level flag: the
# lookup is user-initiated and short; the status string is what callers read).
_last_rate_limited = False

# One overall time budget for a whole username lookup (user id, then every season in parallel). Whatever has not answered
# when it runs out counts as "one season failed" (partial list, "Check again") instead of holding the person for up to
# 5 s + 3 x 8 s as the old one-after-another lookup could.
LOOKUP_BUDGET_SECONDS = 8.0
_USER_TIMEOUT_SECONDS = 5.0
_SEASON_TIMEOUT_SECONDS = 8.0
# Bounded pool (one season per worker; a lookup asks 2 or 3 seasons, so about 4 people at the same moment before anyone queues). Threads are never left running past their
# own request timeout, which is clipped to the time left in the budget.
_POOL = concurrent.futures.ThreadPoolExecutor(max_workers=12, thread_name_prefix="sleeper-lookup")

# Successful answers only, kept briefly: username -> user id (changes almost never) and (user id, season) -> league list.
# A failure, an unreadable body or an empty list caused by a failure is never stored.
USER_ID_CACHE_SECONDS = 600.0
LEAGUE_LIST_CACHE_SECONDS = 60.0
_CACHE_MAX = 512
_cache_lock = threading.Lock()
_user_id_cache: Dict[str, tuple[float, str]] = {}
_league_list_cache: Dict[tuple[str, int], tuple[float, List[Dict]]] = {}


def reset_lookup_cache_for_tests() -> None:
    with _cache_lock:
        _user_id_cache.clear()
        _league_list_cache.clear()


def _cache_get(store: dict, key, ttl: float):
    with _cache_lock:
        hit = store.get(key)
        if hit and time.monotonic() - hit[0] < ttl:
            return hit[1]
        if hit:
            store.pop(key, None)
    return None


def _cache_put(store: dict, key, value) -> None:
    with _cache_lock:
        if len(store) >= _CACHE_MAX:
            store.pop(next(iter(store)), None)
        store[key] = (time.monotonic(), value)


LeagueLookupStatus = Literal["empty_username", "user_not_found", "no_leagues", "ok", "unavailable", "rate_limited"]


@dataclass(frozen=True)
class LeagueLookupResult:
    leagues: List[Dict]
    status: LeagueLookupStatus
    # True when one season's lookup failed (5xx / 429 / timeout / malformed) but the other answered: the list may be
    # missing leagues, and the client says so instead of presenting it as complete.
    partial: bool = False


def log_league_import_diagnostic(
    *,
    stage: str,
    status: str,
    league_count: int | None = None,
    seasons_scanned: int | None = None,
    duration_ms: float | None = None,
    guest: bool = True,
    route: str = "launch",
) -> None:
    """Structured guest-import diagnostic — no username, league names, or tokens."""

    payload = {
        "flow": "guest_league_import",
        "stage": str(stage or "unknown")[:48],
        "status": str(status or "unknown")[:48],
        "league_count": league_count,
        "seasons_scanned": seasons_scanned,
        "duration_ms": None if duration_ms is None else round(float(duration_ms), 1),
        "guest": bool(guest),
        "authenticated": False if guest else True,
        "route": str(route or "launch")[:32],
    }
    try:
        print(f"DYNASTYGM_LEAGUE_IMPORT {payload}", flush=True)
    except Exception:
        pass


def _username_candidates(username: str) -> List[str]:
    candidates: List[str] = []
    for candidate in [username, username.lower(), username.casefold()]:
        if candidate and candidate not in candidates:
            candidates.append(candidate)
    return candidates


def _resolve_user_id(username: str, deadline: Optional[float] = None) -> tuple[Optional[str], bool]:
    """Return Sleeper user_id and whether a transport error occurred (5xx, 429, timeout, unreadable body).

    ``deadline`` (time.monotonic) bounds the whole call: each request's timeout is clipped to the time left."""
    global _last_rate_limited
    _last_rate_limited = False
    transport_error = False
    cached = _cache_get(_user_id_cache, username, USER_ID_CACHE_SECONDS)
    if cached:
        return cached, False
    for candidate in _username_candidates(username):
        timeout = _USER_TIMEOUT_SECONDS
        if deadline is not None:
            timeout = min(timeout, deadline - time.monotonic())
            if timeout <= 0.05:
                transport_error = True
                break
        url = f"{SLEEPER_BASE}/user/{quote(candidate, safe='')}"
        try:
            sleeper_budget.record_call()
            response = requests.get(url, timeout=timeout)
        except Exception:
            transport_error = True
            continue
        if response.status_code == 404:
            continue
        if response.status_code != 200:
            if response.status_code == 429:
                _last_rate_limited = True
            if response.status_code >= 500 or response.status_code == 429:
                transport_error = True
            continue
        try:
            payload = response.json()
        except Exception:
            transport_error = True
            continue
        if isinstance(payload, dict) and payload.get("user_id"):
            _cache_put(_user_id_cache, username, str(payload.get("user_id")))
            return str(payload.get("user_id")), False
        if payload is not None and not isinstance(payload, dict):
            transport_error = True  # a list / string where a user object belongs is a bad response, not "no such user"
    return None, transport_error


def resolve_sleeper_user_id(username: str) -> Optional[str]:
    """Public entry point: Sleeper user_id for a username, or None if not found.

    Delegates to modules.sleeper.get_user_id (an @lru_cache'd near-duplicate
    of this module's own _resolve_user_id — same candidate-casing loop,
    same "first match wins" contract, Optional[str] in both cases) instead
    of maintaining a second, UNCACHED copy of the same Sleeper lookup.

    Real production impact (perf audit, coridian_ 2026-10-19): this is
    called from _resolve_my_roster on nearly every league-scoped request
    (Dashboard, Trade Hub, Waivers, My Team, Trade Finder, Portfolio's own
    per-league fan-out) — a real, uncached Sleeper network round trip on
    every single one of those, for a username -> user_id mapping that
    essentially never changes. get_user_id already solves exactly this for
    every OTHER caller in the codebase; this was the one uncached straggler.

    Deliberately NOT applied to this module's OTHER caller of
    _resolve_user_id (lookup_user_leagues) — that one-time, user-initiated
    League Import flow genuinely needs the transport_error distinction
    get_user_id doesn't expose (a real "Sleeper is down" vs. "that username
    doesn't exist" difference), so it keeps its own uncached path."""

    cached = _cache_get(_user_id_cache, (username or "").strip(), USER_ID_CACHE_SECONDS)
    if cached:  # the lookup that just listed these leagues already resolved it: one upstream call fewer after connecting
        return cached
    return _sleeper.get_user_id(username)


def _fetch_season_leagues(user_id: str, yr: int, deadline: float) -> tuple[Optional[List[Dict]], bool, bool]:
    """One season's league list: (leagues | None, transport_error, rate_limited). Only a clean list is cached."""
    key = (user_id, yr)
    cached = _cache_get(_league_list_cache, key, LEAGUE_LIST_CACHE_SECONDS)
    if cached is not None:
        return [dict(lg) if isinstance(lg, dict) else lg for lg in cached], False, False
    timeout = min(_SEASON_TIMEOUT_SECONDS, deadline - time.monotonic())
    if timeout <= 0.05:
        return None, True, False
    url = f"{SLEEPER_BASE}/user/{user_id}/leagues/nfl/{yr}"
    try:
        sleeper_budget.record_call()
        resp = requests.get(url, timeout=timeout)
    except Exception:
        return None, True, False
    if resp.status_code != 200:
        limited = resp.status_code == 429
        return None, resp.status_code >= 500 or limited, limited
    try:
        leagues = resp.json()
    except Exception:
        return None, True, False
    if not isinstance(leagues, list):
        return None, leagues is not None, False  # an object where a list belongs: bad response, not "no leagues"
    if leagues:  # an empty list is not kept: a person who just joined a league must see it on the next try
        _cache_put(_league_list_cache, key, [dict(lg) if isinstance(lg, dict) else lg for lg in leagues])
    return leagues, False, False


def lookup_user_leagues(username: str, season: Optional[int] = None) -> LeagueLookupResult:
    """
    Return Sleeper leagues for a username with a customer-safe lookup status.
    """
    username_clean = (username or "").strip()
    if not username_clean:
        return LeagueLookupResult([], "empty_username")

    deadline = time.monotonic() + LOOKUP_BUDGET_SECONDS
    user_id, user_lookup_transport_error = _resolve_user_id(username_clean, deadline)
    if user_lookup_transport_error and not user_id:
        status = "rate_limited" if _last_rate_limited else "unavailable"
        log_league_import_diagnostic(stage="username_lookup", status=status)
        return LeagueLookupResult([], status)
    if not user_id:
        log_league_import_diagnostic(stage="username_lookup", status="user_not_found")
        return LeagueLookupResult([], "user_not_found")

    seasons_to_try = [season, season - 1] if season is not None else season_clock.sleeper_lookup_seasons()
    transport_error = False
    rate_limited = False
    merged: List[Dict] = []
    seen_ids: set[str] = set()

    # Every season is asked at once (same calls as before, no retries); results are merged in seasons_to_try order.
    futures = []
    for yr in seasons_to_try:
        ctx = contextvars.copy_context()
        futures.append(_POOL.submit(ctx.run, _fetch_season_leagues, user_id, yr, deadline))
    concurrent.futures.wait(futures, timeout=max(0.0, deadline - time.monotonic()))

    for yr, future in zip(seasons_to_try, futures):
        if not future.done():
            future.cancel()
            transport_error = True  # no answer inside the budget: reads as "one season failed"
            continue
        try:
            leagues, failed, limited = future.result()
        except Exception:
            transport_error = True
            continue
        transport_error = transport_error or failed
        rate_limited = rate_limited or limited
        if leagues is None:
            continue
        for lg in leagues:
            if not isinstance(lg, dict):
                continue
            lg.setdefault("season", yr)
            league_id = str(lg.get("league_id") or "").strip()
            if not league_id or league_id in seen_ids:
                continue
            seen_ids.add(league_id)
            merged.append(lg)

    if merged:
        log_league_import_diagnostic(
            stage="username_lookup",
            status="ok",
            league_count=len(merged),
            seasons_scanned=len(seasons_to_try),
        )
        return LeagueLookupResult(merged, "ok", partial=transport_error)
    if transport_error:
        # One season may have answered with an empty list while the other failed: that is not "no leagues", it is "could not
        # check". (Before, year_ok masked the failure and the user was told they had no leagues.)
        status = "rate_limited" if rate_limited else "unavailable"
        log_league_import_diagnostic(stage="username_lookup", status=status)
        return LeagueLookupResult([], status)
    log_league_import_diagnostic(stage="username_lookup", status="no_leagues")
    return LeagueLookupResult([], "no_leagues")


def get_user_leagues(username: str, season: Optional[int] = None) -> List[Dict]:
    """
    Return all NFL leagues for this Sleeper username, trying current and previous
    season if needed.[web:4][web:181]
    """
    return lookup_user_leagues(username, season=season).leagues


def _safe_text(value, default: str = "") -> str:
    if value is None:
        return default
    return str(value)


def resolve_current_season_league_id(league_id: str, leagues: List[Dict]) -> str:
    """Walk Sleeper's previous_league_id chain forward from a saved/stale
    league_id to this season's continuation of the same dynasty league.

    Sleeper mints a brand-new league_id every time a league rolls over to a
    new season (linked backward via previous_league_id); the old id keeps
    resolving on Sleeper's API indefinitely, it just stops being "this
    season's league." Without this resolution step, a saved league_id that
    is still present in a freshly-fetched multi-season lookup (because
    Sleeper still serves last season's league under its own old id) reads
    as "still valid" even though a newer, current-season version of that
    exact league now exists under a different id.

    Shared by modules.onboarding_ui (the onboarding picker's "last used"
    shortcut) and resolve_saved_league_rollover below (an already-saved
    league going stale after the fact) -- same chain-walk, two callers.
    """
    if not league_id:
        return league_id
    by_previous_id = {
        _safe_text(league.get("previous_league_id")).strip(): _safe_text(
            league.get("league_id")
        ).strip()
        for league in leagues
        if isinstance(league, dict)
        and _safe_text(league.get("previous_league_id")).strip()
        and _safe_text(league.get("league_id")).strip()
    }
    resolved = league_id
    seen = {resolved}
    while resolved in by_previous_id:
        next_id = by_previous_id[resolved]
        if not next_id or next_id in seen:
            break
        resolved = next_id
        seen.add(resolved)
    return resolved


def resolve_saved_league_rollover(
    league_id: str, sleeper_username: str, *, season: Optional[int] = None
) -> str:
    """Given an already-saved league_id and the Sleeper username that saved
    it, return this season's continuation of that league if one exists,
    else the original league_id unchanged.

    Real production bug, 2026-10-21 (coridian_, live): a user's saved
    league keeps pointing at last season's now-frozen league_id forever
    once their real league rolls over on Sleeper -- nothing re-points it,
    so a stale roster view, and (via modules.guess_the_player_leaderboard's
    own direct saved_leagues query) a leaderboard that only matches
    leaguemates who happen to share that exact stale-or-fresh id, are both
    direct downstream consequences. This is the read path for that fix
    (see services/mobile_api_service.py's _resolve_league_rollover_cached);
    never raises and never guesses -- a lookup failure or an unresolvable
    chain returns the original id unchanged, so a transport hiccup can
    never turn into a wrong league.
    """
    league_id_clean = _safe_text(league_id).strip()
    username_clean = _safe_text(sleeper_username).strip()
    if not league_id_clean or not username_clean:
        return league_id_clean
    lookup = lookup_user_leagues(username_clean, season=season)
    if lookup.status != "ok":
        return league_id_clean
    return resolve_current_season_league_id(league_id_clean, lookup.leagues)


PARTIAL_LOOKUP_MESSAGE = "Sleeper did not answer for one season, so this list may be missing leagues. Try again to check."


def resolve_sleeper_user_id_checked(username: str) -> Optional[str]:
    """resolve_sleeper_user_id that raises a typed ProviderError when Sleeper could not answer (see modules.provider_errors)."""

    return _sleeper.get_user_id_checked(username)


def league_lookup_customer_message(status: LeagueLookupStatus) -> str:
    if status == "empty_username":
        return "Enter a Sleeper username first."
    if status == "user_not_found":
        return "No Sleeper account matched that username. Check spelling and try again."
    if status == "unavailable":
        return "Sleeper is temporarily unreachable. Wait a moment and try again."
    if status == "rate_limited":
        return "Sleeper is limiting requests right now. Wait a minute and try again."
    if status == "no_leagues":
        return (
            "No leagues were found for that Sleeper username in this season or last season. "
            "Check the exact username and try again."
        )
    return ""
