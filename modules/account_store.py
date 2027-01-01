from __future__ import annotations

import contextlib
import logging
import threading
import time
import uuid
from typing import Any, Iterator
from urllib.parse import quote

import requests

from modules import auth_supabase
from modules import supabase_http
from modules import performance
from modules import redis_cache

USER_MANAGED_SETTINGS_BLOCKLIST = {
    "entitlement",
    "plan",
    "tier",
    "subscription_tier",
    "is_premium",
    "premium",
    "premium_enabled",
    "has_premium",
    "customer_id",
    "subscription_id",
    "stripe_customer_id",
    "stripe_subscription_id",
    "stripe_subscription_status",
    "stripe_price_id",
    "premium_updated_at",
    "payment_status",
}


def _safe_text(value: Any, default: str = "") -> str:
    if value is None:
        return default
    text = str(value).strip()
    return text if text else default


def pg_eq(value: Any, *, safe: str = "") -> str:
    """URL-quote a value interpolated into a PostgREST filter (`col=eq.<value>`), so a caller-controlled string
    can never smuggle extra `&filter=...` parameters or operators into the query."""

    return quote(_safe_text(value), safe=safe)


def _rest_url(config: dict, table: str, query: str = "") -> str:
    # Use canonical project-origin join so a pasted `/rest/v1` SUPABASE_URL
    # cannot become `/rest/v1/rest/v1/...` (PostgREST PGRST125).
    return auth_supabase.rest_api_url(config, table, query)


SESSION_EXPIRED_COPY = "Your session expired. Sign in again to continue."


def is_auth_credential_error(message: str) -> bool:
    """True only for JWT / unauthorized credential failures — not generic 'session' text."""

    lower = _safe_text(message).casefold()
    if not lower:
        return False
    if "pgrst301" in lower:
        return True
    if "jwt" in lower:
        return True
    if "invalid token" in lower or "token expired" in lower or "expired token" in lower:
        return True
    if "401" in lower and ("unauthor" in lower or "jwt" in lower or "invalid" in lower):
        return True
    return False


def customer_safe_error(
    message: str,
    *,
    context: str = "request",
    session_authenticated: bool | None = None,
) -> str:
    text = _safe_text(message)
    if not text:
        return "Something went wrong. Please try again in a moment."
    lower = text.casefold()
    if "accounts are not configured" in lower:
        return text
    if "could not reach supabase" in lower:
        return text
    if "supabase tables are not set up" in lower:
        return text
    if "schema cache" in lower or "could not find the table" in lower:
        return "Account storage is not fully set up yet. Please try again later."
    if is_auth_credential_error(text):
        if session_authenticated is True:
            # Live session + credential-shaped profile error is a storage/RLS
            # failure, not an expired app session. Do not contradict the header.
            if context == "profile":
                return (
                    "Account access could not be verified right now. "
                    "Pro stays locked until this clears; try signing in again."
                )
            return "Something went wrong. Please try again in a moment."
        return SESSION_EXPIRED_COPY
    if context == "profile" and ("rls" in lower or "row-level security" in lower):
        return (
            "Account access could not be verified right now. "
            "Pro stays locked until this clears; try signing in again."
        )
    if context == "saved_leagues":
        return "Saved leagues could not be loaded right now. Please try again in a moment."
    return "Something went wrong. Please try again in a moment."


def profile_status_notice(
    *,
    profile_status: str,
    profile_error: str,
    session_authenticated: bool,
) -> str:
    """Page banner owner. Must agree with canonical signed-in truth."""

    if _safe_text(profile_status) != "error":
        return ""
    return customer_safe_error(
        profile_error,
        context="profile",
        session_authenticated=session_authenticated,
    )


# Which migration actually creates each table — _safe_error used to always
# blame docs/supabase_accounts.sql regardless of which table's lookup
# failed, which is wrong for anything set up by one of the other
# docs/supabase_*.sql files (mobile_alert_reads, gm_targets, trade_outcomes,
# push_tokens, ...) and sends whoever's debugging it to the wrong file.
_TABLE_SETUP_DOCS: dict[str, str] = {
    "profiles": "docs/supabase_accounts.sql",
    "saved_leagues": "docs/supabase_accounts.sql",
    "user_settings": "docs/supabase_accounts.sql",
    "espn_credentials": "docs/supabase_espn_credentials.sql",
    "gm_targets": "docs/supabase_gm_targets.sql",
    "mobile_alert_reads": "docs/supabase_mobile_alert_reads.sql",
    "trade_outcomes": "docs/supabase_trade_outcomes.sql",
    "push_tokens": "docs/supabase_push_tokens.sql",
    "guess_the_player_streaks": "docs/supabase_guess_the_player.sql",
    "guess_the_player_name_match_streaks": "docs/supabase_guess_the_player_name_match.sql",
    "community_trade_reactions": "docs/supabase_community_trade_reactions.sql",
    "community_shared_trades": "docs/supabase_community_trades.sql",
    "community_shared_trade_reactions": "docs/supabase_shared_trade_reactions.sql",
}


def _safe_error(response: requests.Response, *, table: str = "") -> str:
    try:
        payload = response.json()
    except Exception:
        payload = {}
    message = _safe_text(
        payload.get("message") or payload.get("msg") or payload.get("hint") or payload.get("details")
    )
    lower_message = message.casefold()
    if (
        response.status_code == 404
        or "schema cache" in lower_message
        or "could not find the table" in lower_message
        or "relation" in lower_message and "does not exist" in lower_message
    ):
        setup_doc = _TABLE_SETUP_DOCS.get(table, "docs/supabase_accounts.sql")
        return f"Supabase tables are not set up yet. Run {setup_doc} in your Supabase SQL editor."
    if response.status_code in {401, 403}:
        return message or f"HTTP {response.status_code} unauthorized JWT"
    return message or "Supabase table request failed."


def build_profile_payload(
    *,
    user_id: str,
    email: str = "",
    display_name: str = "",
    sleeper_username: str = "",
) -> dict:
    return {
        "user_id": _safe_text(user_id),
        "email": _safe_text(email),
        "display_name": _safe_text(display_name),
        "sleeper_username": _safe_text(sleeper_username),
    }


def build_saved_league_payload(
    *,
    user_id: str,
    sleeper_username: str = "",
    league_id: str = "",
    league_name: str = "",
    roster_id=None,
    team_id=None,
    owner_id: str = "",
    clear_owner_id: bool = False,
    is_default: bool = True,
) -> dict:
    roster_value = roster_id if roster_id not in ("", None) else team_id
    payload = {
        "user_id": _safe_text(user_id),
        "sleeper_username": _safe_text(sleeper_username),
        "league_id": _safe_text(league_id),
        "league_name": _safe_text(league_name),
        "roster_id": _safe_text(roster_value),
        "team_id": _safe_text(team_id if team_id not in ("", None) else roster_value),
        "is_default": bool(is_default),
    }
    # The stable Sleeper user id. Left out when unknown so a re-save never blanks an id the row already holds.
    if _safe_text(owner_id):
        payload["owner_id"] = _safe_text(owner_id)
    elif clear_owner_id:
        # The username on the row changed: an id stored for the old one must not outlive it (healing fills the new one in).
        payload["owner_id"] = ""
    return payload


_SETTINGS_LOCK_TTL_MS = 5000
_SETTINGS_LOCK_WAIT_SECONDS = 3.0
_SETTINGS_LOCK_POLL_SECONDS = 0.02
_settings_local_locks: dict[str, threading.Lock] = {}
_settings_local_guard = threading.Lock()
_settings_logger = logging.getLogger("fantasygm.account_store")


@contextlib.contextmanager
def user_settings_write_lock(user_id: str) -> Iterator[None]:
    """Hold a short per-user lock around a read, change, write of the account settings blob.

    Every handler reads the whole settings JSON, changes its own key and writes the whole blob back, so two overlapping
    writes would drop each other's key. The API runs several worker processes, so the lock is a short Redis key shared by
    all of them, plus a thread lock inside this process. If Redis is down or slow, it fails open and the write goes ahead
    unlocked (same as before the lock existed). The Redis key frees itself after a few seconds."""

    uid = str(user_id or "")
    if not uid:
        yield
        return
    with _settings_local_guard:
        local = _settings_local_locks.setdefault(uid, threading.Lock())
    with local:
        client = None
        key = f"lock:user_settings:{uid}"
        token = uuid.uuid4().hex.encode()
        held = False
        try:
            client = redis_cache.get_redis_client()
            deadline = time.monotonic() + _SETTINGS_LOCK_WAIT_SECONDS
            while True:
                if client.set(key, token, nx=True, px=_SETTINGS_LOCK_TTL_MS):
                    held = True
                    break
                if time.monotonic() >= deadline:
                    break
                time.sleep(_SETTINGS_LOCK_POLL_SECONDS)
        except redis_cache.RedisError:
            _settings_logger.warning("Redis unavailable for the settings lock; writing unlocked.", exc_info=True)
        try:
            yield
        finally:
            if held and client is not None:
                redis_cache._release_lock(client, key, token)


def build_user_settings_payload(*, user_id: str, settings: dict | None = None) -> dict:
    clean_settings = {
        key: value
        for key, value in (settings if isinstance(settings, dict) else {}).items()
        if _safe_text(key).casefold() not in USER_MANAGED_SETTINGS_BLOCKLIST
    }
    return {
        "user_id": _safe_text(user_id),
        "settings": clean_settings,
    }


def upsert_row(
    config: dict,
    access_token: str,
    table: str,
    payload: dict,
    *,
    on_conflict: str,
) -> tuple[bool, str]:
    if not auth_supabase.is_configured(config):
        return False, "Accounts are not configured."
    clean_payload = {key: value for key, value in payload.items() if value not in (None,)}
    try:
        with performance.time_block("supabase_upsert_row", category="supabase"):
            response = supabase_http.post(
                _rest_url(config, table, f"on_conflict={on_conflict}"),
                headers={
                    **auth_supabase.auth_headers(config, access_token),
                    "Prefer": "resolution=merge-duplicates,return=representation",
                },
                json=clean_payload,
                timeout=15,
            )
    except Exception:
        return False, "Could not reach Supabase table storage."
    if response.status_code >= 400:
        return False, _safe_error(response, table=table)
    return True, ""


def clear_default_saved_leagues(
    config: dict,
    access_token: str,
    *,
    user_id: str,
) -> tuple[bool, str]:
    if not auth_supabase.is_configured(config):
        return False, "Accounts are not configured."
    try:
        with performance.time_block("supabase_clear_default_leagues", category="supabase"):
            response = supabase_http.patch(
                _rest_url(config, "saved_leagues", f"user_id=eq.{_safe_text(user_id)}"),
                headers={
                    **auth_supabase.auth_headers(config, access_token),
                    "Prefer": "return=minimal",
                },
                json={"is_default": False},
                timeout=15,
            )
    except Exception:
        return False, "Could not reach Supabase table storage."
    if response.status_code >= 400:
        return False, _safe_error(response, table="saved_leagues")
    return True, ""


def patch_saved_league(
    config: dict,
    access_token: str,
    *,
    user_id: str,
    league_id: str,
    fields: dict,
) -> tuple[bool, str]:
    """PATCH one of the caller's saved_leagues rows (user_id AND league_id scoped, on top of RLS)."""

    if not auth_supabase.is_configured(config):
        return False, "Accounts are not configured."
    try:
        with performance.time_block("supabase_patch_saved_league", category="supabase"):
            response = supabase_http.patch(
                _rest_url(
                    config,
                    "saved_leagues",
                    f"user_id=eq.{pg_eq(user_id)}&league_id=eq.{pg_eq(league_id)}",
                ),
                headers={**auth_supabase.auth_headers(config, access_token), "Prefer": "return=minimal"},
                json=fields,
                timeout=15,
            )
    except Exception:
        return False, "Could not reach Supabase table storage."
    if response.status_code >= 400:
        return False, _safe_error(response, table="saved_leagues")
    return True, ""


def delete_rows(
    config: dict,
    access_token: str,
    table: str,
    *,
    query: str,
    timing_label: str = "supabase_delete_rows",
    timeout: float = 8,
) -> tuple[bool, str]:
    """Delete matching rows via PostgREST. Caller must include user_id filter."""

    if not auth_supabase.is_configured(config):
        return False, "Accounts are not configured."
    if not _safe_text(query):
        return False, "Delete query required."
    try:
        with performance.time_block(timing_label, category="supabase"):
            response = supabase_http.delete(
                _rest_url(config, table, query),
                headers={
                    **auth_supabase.auth_headers(config, access_token),
                    "Prefer": "return=minimal",
                },
                timeout=timeout,
            )
    except Exception:
        return False, "Could not reach Supabase table storage."
    if response.status_code >= 400:
        return False, _safe_error(response, table=table)
    return True, ""


def call_rpc(
    config: dict,
    access_token: str,
    function_name: str,
    *,
    payload: dict | None = None,
    timing_label: str = "supabase_call_rpc",
    timeout: float = 15,
) -> tuple[bool, str]:
    """POST a Postgres RPC function via PostgREST (`/rest/v1/rpc/<function_name>`).

    Shared by any account action that is implemented as a Supabase RPC
    (SECURITY DEFINER function) rather than a plain table write — the
    `delete_user` RPC (see ``delete_account``) is the first caller.
    """

    if not auth_supabase.is_configured(config):
        return False, "Accounts are not configured."
    if not _safe_text(access_token):
        return False, SESSION_EXPIRED_COPY
    try:
        with performance.time_block(timing_label, category="supabase"):
            response = supabase_http.post(
                _rest_url(config, f"rpc/{_safe_text(function_name)}"),
                headers=auth_supabase.auth_headers(config, access_token),
                json=payload or {},
                timeout=timeout,
            )
    except Exception:
        return False, "Could not reach Supabase table storage."
    if response.status_code >= 400:
        return False, _safe_error(response)
    return True, ""


def delete_account(config: dict, access_token: str) -> tuple[bool, str]:
    """Permanently delete the signed-in user via the `delete_user` RPC.

    Mirrors the mobile app's account-deletion path
    (`mobile/src/context/AuthContext.tsx` -> `supabase.rpc('delete_user')`):
    a SECURITY DEFINER Postgres function, `public.delete_user()`
    (docs/supabase_delete_account.sql), that deletes the caller's own
    auth.users row and lets ``on delete cascade`` remove every owned row
    (profiles, saved_leagues, gm_targets, trade_outcomes, ...). Caller must
    have already confirmed with the user: this is irreversible.
    """

    return call_rpc(
        config,
        access_token,
        "delete_user",
        timing_label="supabase_delete_account",
    )


def upsert_profile(config: dict, access_token: str, payload: dict) -> tuple[bool, str]:
    return upsert_row(config, access_token, "profiles", payload, on_conflict="user_id")


def upsert_saved_league(config: dict, access_token: str, payload: dict) -> tuple[bool, str]:
    if payload.get("is_default"):
        cleared, error = clear_default_saved_leagues(
            config,
            access_token,
            user_id=_safe_text(payload.get("user_id")),
        )
        if not cleared:
            return False, error
    return upsert_row(config, access_token, "saved_leagues", payload, on_conflict="user_id,league_id")


def migrate_saved_league(
    config: dict,
    access_token: str,
    *,
    user_id: str,
    old_league_id: str,
    new_league_id: str,
    sleeper_username: str = "",
    league_name: str = "",
    owner_id: str = "",
    roster_id=None,
    team_id=None,
    is_default: bool = False,
) -> tuple[bool, str]:
    """Move a saved_leagues row from a stale, rolled-over-away-from
    league_id to its current-season continuation (see
    modules.sleeper_leagues.resolve_saved_league_rollover and
    services/mobile_api_service.py's _resolve_league_rollover_cached,
    which is the only current caller).

    Real production bug, 2026-10-21: Sleeper mints a brand-new league_id
    every season a dynasty league rolls over; nothing in this codebase
    re-pointed an already-saved league forward, so it kept resolving to
    last season's frozen roster/league data forever. This is the write
    half of that fix.

    Best-effort and NOT atomic: Supabase's REST API has no cross-row
    transaction, so this is a plain upsert of the new row followed by a
    delete of the old one. If the delete fails, the user is left with
    both rows (a harmless duplicate "saved league" entry, recoverable by
    removing one later) rather than silently losing the save. Callers
    must never let a failure here block using the resolved league_id for
    the CURRENT request/response -- this only affects what is persisted
    for next time.
    """

    ok, error = upsert_saved_league(
        config,
        access_token,
        build_saved_league_payload(
            user_id=user_id,
            sleeper_username=sleeper_username,
            league_id=new_league_id,
            league_name=league_name,
            owner_id=owner_id,
            roster_id=roster_id,
            team_id=team_id,
            is_default=is_default,
        ),
    )
    if not ok:
        return False, error
    return delete_rows(
        config,
        access_token,
        "saved_leagues",
        query=f"user_id=eq.{_safe_text(user_id)}&league_id=eq.{_safe_text(old_league_id)}",
        timing_label="supabase_migrate_saved_league_delete_old",
    )


def upsert_user_settings(config: dict, access_token: str, payload: dict) -> tuple[bool, str]:
    return upsert_row(config, access_token, "user_settings", payload, on_conflict="user_id")


def fetch_guess_the_player_streak(config: dict, access_token: str, *, user_id: str) -> tuple[dict, str]:
    """This user's Guess the Player streak row (docs/supabase_guess_the_player.sql).

    Empty dict (never an error the caller must branch on) when the user has
    no row yet — a brand-new player simply starts at 0/0, same "missing row
    means default state" contract fetch_user_settings already uses.
    """

    rows, error = fetch_rows(
        config,
        access_token,
        "guess_the_player_streaks",
        user_id=user_id,
        timing_label="supabase_guess_the_player_streak_lookup",
    )
    if error:
        return {}, error
    return dict(rows[0]) if rows else {}, ""


def upsert_guess_the_player_streak(config: dict, access_token: str, payload: dict) -> tuple[bool, str]:
    return upsert_row(config, access_token, "guess_the_player_streaks", payload, on_conflict="user_id")


def fetch_guess_the_player_name_match_streak(config: dict, access_token: str, *, user_id: str) -> tuple[dict, str]:
    """This user's "Who is who?" name-match streak row
    (docs/supabase_guess_the_player_name_match.sql) — a separate table from
    fetch_guess_the_player_streak's own, since this is a distinct game with
    its own difficulty/feel and must never share a streak with the
    original "Whose stats are these?" game.

    Empty dict (never an error the caller must branch on) when the user has
    no row yet, same "missing row means default state" contract
    fetch_guess_the_player_streak already uses.
    """

    rows, error = fetch_rows(
        config,
        access_token,
        "guess_the_player_name_match_streaks",
        user_id=user_id,
        timing_label="supabase_guess_the_player_name_match_streak_lookup",
    )
    if error:
        return {}, error
    return dict(rows[0]) if rows else {}, ""


def upsert_guess_the_player_name_match_streak(config: dict, access_token: str, payload: dict) -> tuple[bool, str]:
    return upsert_row(
        config, access_token, "guess_the_player_name_match_streaks", payload, on_conflict="user_id"
    )


def fetch_rows(
    config: dict,
    access_token: str,
    table: str,
    *,
    user_id: str,
    extra_query: str = "",
    timing_label: str = "supabase_fetch_rows",
    timeout: float = 15,
) -> tuple[list[dict], str]:
    if not auth_supabase.is_configured(config):
        return [], "Accounts are not configured."
    query = f"user_id=eq.{_safe_text(user_id)}"
    if extra_query:
        query += f"&{extra_query}"
    try:
        with performance.time_block(timing_label, category="supabase"):
            response = supabase_http.get(
                _rest_url(config, table, query),
                headers=auth_supabase.auth_headers(config, access_token),
                timeout=timeout,
            )
    except Exception:
        return [], "Could not reach Supabase table storage."
    if response.status_code >= 400:
        return [], _safe_error(response, table=table)
    try:
        payload = response.json()
    except Exception:
        payload = []
    if isinstance(payload, list):
        return payload, ""
    if isinstance(payload, dict):
        return [payload], ""
    return [], ""


def fetch_saved_leagues(
    config: dict,
    access_token: str,
    *,
    user_id: str,
    timeout: float = 15,
) -> tuple[list[dict], str]:
    return fetch_rows(
        config,
        access_token,
        "saved_leagues",
        user_id=user_id,
        extra_query="order=is_default.desc,league_name.asc",
        timing_label="supabase_saved_leagues_lookup",
        timeout=timeout,
    )


def fetch_user_settings(config: dict, access_token: str, *, user_id: str) -> tuple[dict, str]:
    rows, error = fetch_rows(
        config,
        access_token,
        "user_settings",
        user_id=user_id,
        extra_query="select=user_id,settings&limit=1",
        timing_label="supabase_user_preferences_lookup",
    )
    if error:
        return {}, error
    return (
        dict(rows[0]) if rows else {"user_id": _safe_text(user_id), "settings": {}},
        "",
    )


def fetch_profile(
    config: dict,
    access_token: str,
    *,
    user_id: str,
    timeout: float = 15,
    include_billing: bool = False,
) -> tuple[dict, str]:
    """Fetch the authenticated profile.

    Startup uses entitlement columns only (``include_billing=False``). Billing /
    Stripe columns are loaded when explicitly requested (Premium / billing success)
    so the critical path never depends on optional stripe schema or larger payloads.
    Entitlement authority remains the server profile row — never client-invented.
    """

    base_select = "select=user_id,email,display_name,sleeper_username,entitlement&limit=1"
    billing_select = (
        "select=user_id,email,display_name,sleeper_username,entitlement,"
        "stripe_customer_id,stripe_subscription_id,stripe_subscription_status,stripe_price_id,premium_updated_at&limit=1"
    )
    if not include_billing:
        rows, error = fetch_rows(
            config,
            access_token,
            "profiles",
            user_id=user_id,
            extra_query=base_select,
            timing_label="supabase_profile_lookup",
            timeout=timeout,
        )
        if error:
            return {}, error
        return dict(rows[0]) if rows else {}, ""

    rows, error = fetch_rows(
        config,
        access_token,
        "profiles",
        user_id=user_id,
        extra_query=billing_select,
        timing_label="supabase_profile_lookup",
        timeout=timeout,
    )
    lower_error = error.casefold()
    if error and "stripe_" in lower_error and ("column" in lower_error or "schema cache" in lower_error):
        rows, error = fetch_rows(
            config,
            access_token,
            "profiles",
            user_id=user_id,
            extra_query=base_select,
            timing_label="supabase_profile_lookup_fallback",
            timeout=timeout,
        )
    if error:
        return {}, error
    return dict(rows[0]) if rows else {}, ""


def default_saved_league(rows: list[dict], *, require_default: bool = False) -> dict:
    if not rows:
        return {}
    default_rows = [row for row in rows if row.get("is_default")]
    if require_default and not default_rows:
        return {}
    return dict((default_rows or rows)[0])


# Every Supabase table that stores a row keyed to this user's own auth id.
# Mirrors services/mobile_api_service.py's _EXPORTABLE_USER_TABLES (and that
# module's own mirror of docs/supabase_delete_account.sql's cascade list) —
# kept in sync manually since this is a DB-level FK cascade with no single
# code list of its own. Add a table here whenever a new one gets added to
# that cascade.
EXPORTABLE_USER_TABLES = (
    "profiles",
    "user_settings",
    "saved_leagues",
    "gm_targets",
    "mobile_alert_reads",
    "trade_outcomes",
    "push_tokens",
    "team_stance",
    "scouting_reports",
    "prospect_watchlist",
    "decision_memory_events",
    "decision_memory_baselines",
    "notification_read_state",
    "notification_events",
    "guess_the_player_streaks",
    "guess_the_player_name_match_streaks",
    "community_trade_reactions",
    "community_shared_trades",
    "community_shared_trade_reactions",
)


def export_account_data(config: dict, access_token: str, *, user_id: str) -> dict[str, Any]:
    """Every row this account owns across every Supabase table, as one dict —
    the same GDPR/CCPA self-service export GET /v1/me/export builds for
    mobile (services/mobile_api_service.py's export_my_data), reused here so
    web's "Export My Data" can't silently drift out of sync with it."""

    tables: dict[str, Any] = {}
    for table in EXPORTABLE_USER_TABLES:
        rows, error = fetch_rows(config, access_token, table, user_id=user_id)
        tables[table] = rows if not error else {"error": error}
    return tables


# ---------------------------------------------------------------------------------------------------------------------------------
# Fantasy Sim data. Every Fantasy Sim table is service role only (row level security on, no policy), so the export above, which reads with the
# person's own token, cannot see any of it. This collects it on the server, by the person's own id, one section per kind of data. Each section
# is read on its own: one that fails is named in the answer with its error and never stops the others. A long list is cut at SIM_EXPORT_CAP rows
# (the newest) and says so (``capped`` and ``count``). Only ever this person's own rows, and only the columns listed: never another person's
# message, a report about them, an email or an account id of somebody else. Other people appear only as the username or team name the person
# already sees in the app.
# ---------------------------------------------------------------------------------------------------------------------------------

SIM_EXPORT_CAP = 1000
_IN_CHUNK = 50

# section -> what it holds, for the answer's own ``about`` line (a person reading the file sees what each part is)
SIM_EXPORT_SECTIONS = {
    "username": "Your Fantasy Sim username.",
    "age_answer": "Your answer to the age question (a result, never a date of birth).",
    "free_season": "Your free Fantasy Sim season, if you started it.",
    "friends_lobbies": "Friends leagues you made or joined that have not started or are listed with a code, with your team there.",
    "friends_leagues": "Friends leagues you play or played in, with your team there.",
    "trade_offers": "Trade offers you made or received in friends leagues.",
    "chat_messages": "Messages you wrote in league chat.",
    "friends": "Your friends, by their username.",
    "blocks": "People you blocked, by their username.",
    "daily_results": "Your Daily Season results.",
}


class _Read(Exception):
    """A table that could not be read; the message goes into the export, against that section."""


def _rows(backend: Any, table: str, *, filters: dict[str, str], order: str = "", limit: int = 0) -> list[dict[str, Any]]:
    rows, error = backend.select(table, filters=filters, order=order, limit=limit)
    if error:
        raise _Read(f"{table}: {error}")
    return rows


def _pick(row: dict[str, Any], columns: tuple[str, ...]) -> dict[str, Any]:
    return {c: row.get(c) for c in columns}


def _section(rows: list[dict[str, Any]], *, cap: int = SIM_EXPORT_CAP) -> dict[str, Any]:
    capped = len(rows) > cap
    shown = rows[:cap]
    return {"count": len(shown), "capped": capped, "limit": cap, "rows": shown}


def _in_list(ids: list[str]) -> list[str]:
    ids = list(dict.fromkeys(i for i in ids if i))
    return [f"in.({','.join(ids[i:i + _IN_CHUNK])})" for i in range(0, len(ids), _IN_CHUNK)]


def _by_ids(backend: Any, table: str, key: str, ids: list[str]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for chunk in _in_list(ids):
        out += _rows(backend, table, filters={key: chunk})
    return out


def _usernames_of(backend: Any, user_ids: list[str]) -> dict[str, str]:
    """What the app shows for each of these people: their username, or "Player" while a founder has the name hidden. Nobody's id is returned."""

    out: dict[str, str] = {}
    for row in _by_ids(backend, "sim_usernames", "user_id", user_ids):
        if row.get("user_id") and row.get("status", "active") == "active":
            out[str(row["user_id"])] = "Player" if row.get("review") == "hidden" else str(row.get("display") or "")
    return out


def _sim_username(backend: Any, uid: str) -> dict[str, Any]:
    rows = _rows(backend, "sim_usernames", filters={"user_id": uid}, limit=1)
    return {"rows": [_pick(r, ("display", "status", "chosen_at", "changed_at")) for r in rows], "count": len(rows), "capped": False, "limit": 1}


def _sim_age(backend: Any, uid: str) -> dict[str, Any]:
    rows = _rows(backend, "sim_age_checks", filters={"user_id": uid}, limit=1)
    return {"rows": [_pick(r, ("result", "checked_on", "rule_version")) for r in rows], "count": len(rows), "capped": False, "limit": 1}


def _sim_free_season(backend: Any, uid: str) -> dict[str, Any]:
    rows = _rows(backend, "sim_free_season_claims", filters={"user_id": uid}, limit=1)
    return {"rows": [_pick(r, ("game_id", "claimed_at")) for r in rows], "count": len(rows), "capped": False, "limit": 1}


def _sim_lobbies(backend: Any, uid: str) -> dict[str, Any]:
    mine = _rows(backend, "sim_lobby_members", filters={"user_id": uid}, order="joined_at.desc", limit=SIM_EXPORT_CAP + 1)
    lobbies = {str(r["id"]): r for r in _by_ids(backend, "sim_lobbies", "id", [str(m["lobby_id"]) for m in mine])}
    out = []
    for m in mine:
        lobby = lobbies.get(str(m["lobby_id"]))
        out.append({**_pick(m, ("team_name", "joined_at")),
                    **(_pick(lobby, ("name", "code", "visibility", "week_hours", "teams", "created_at")) | {"you_are_commissioner": str(lobby.get("host_user_id") or "") == uid} if lobby else {"league": "no longer exists"})})
    return _section(out)


def _sim_leagues(backend: Any, uid: str) -> dict[str, Any]:
    mine = _rows(backend, "sim_league_members", filters={"user_id": uid}, order="joined_at.desc", limit=SIM_EXPORT_CAP + 1)
    leagues = {str(r["id"]): r for r in _by_ids(backend, "sim_leagues", "id", [str(m["league_id"]) for m in mine])}
    out = []
    for m in mine:
        league = leagues.get(str(m["league_id"]))
        out.append({"league_id": m["league_id"], **_pick(m, ("team_name", "tid", "status", "joined_at")),
                    **(_pick(league, ("name", "variant", "ranked", "status", "teams", "cadence_hours", "created_at", "started_at")) | {"you_are_commissioner": str(league.get("host_user_id") or "") == uid} if league else {"league": "no longer exists"})})
    return _section(out)


def _sim_trades(backend: Any, uid: str) -> dict[str, Any]:
    made = _rows(backend, "sim_league_trades", filters={"from_user": uid}, order="created_at.desc", limit=SIM_EXPORT_CAP + 1)
    got = _rows(backend, "sim_league_trades", filters={"to_user": uid}, order="created_at.desc", limit=SIM_EXPORT_CAP + 1)
    rows = sorted([(r, "made") for r in made] + [(r, "received") for r in got], key=lambda p: (str(p[0].get("created_at")), str(p[0].get("id"))), reverse=True)
    league_ids = list(dict.fromkeys(str(r["league_id"]) for r, _ in rows))
    team_names: dict[tuple[str, str], str] = {}
    for m in _by_ids(backend, "sim_league_members", "league_id", league_ids):  # a team's name as everybody in the league sees it
        if m.get("tid") is not None and m.get("name_review") != "hidden":
            team_names[(str(m["league_id"]), str(m["tid"]))] = str(m.get("team_name") or "")
    out = []
    for r, role in rows:
        lid = str(r["league_id"])
        out.append({**_pick(r, ("id", "league_id", "give", "get", "from_drops", "to_drops", "status", "week", "created_at", "closed_at", "closed_reason", "accepted_at")),
                    "you": role, "from_team": team_names.get((lid, str(r["from_tid"]))) or f"Team {r['from_tid']}", "to_team": team_names.get((lid, str(r["to_tid"]))) or f"Team {r['to_tid']}"})
    return _section(out)


def _sim_chat(backend: Any, uid: str) -> dict[str, Any]:
    rows = _rows(backend, "sim_chat_messages", filters={"user_id": uid}, order="id.desc", limit=SIM_EXPORT_CAP + 1)
    return _section([_pick(r, ("id", "league_id", "body", "created_at", "deleted_at")) for r in rows])  # a deleted message's text is gone after 30 days: ``body`` is then empty


def _sim_friends(backend: Any, uid: str) -> dict[str, Any]:
    pairs = _rows(backend, "sim_friendships", filters={"a_id": uid}, limit=SIM_EXPORT_CAP + 1) + _rows(backend, "sim_friendships", filters={"b_id": uid}, limit=SIM_EXPORT_CAP + 1)
    others = {str(r["b_id"] if str(r["a_id"]) == uid else r["a_id"]): r for r in pairs}
    names = _usernames_of(backend, list(others))
    rows = sorted(({"username": names.get(o) or "A person without a username", "since": r.get("created_at")} for o, r in others.items()), key=lambda r: str(r["since"]), reverse=True)
    return _section(rows)


def _sim_blocks(backend: Any, uid: str) -> dict[str, Any]:
    rows = _rows(backend, "sim_chat_blocks", filters={"blocker_id": uid}, order="created_at.desc", limit=SIM_EXPORT_CAP + 1)
    names = _usernames_of(backend, [str(r["blocked_id"]) for r in rows[:SIM_EXPORT_CAP]])
    return _section([{"username": names.get(str(r["blocked_id"])) or "A person without a username", "blocked_at": r.get("created_at")} for r in rows])


def _sim_daily(backend: Any, uid: str) -> dict[str, Any]:
    rows = _rows(backend, "sim_daily_attempts", filters={"user_id": uid}, order="day_key.desc", limit=SIM_EXPORT_CAP + 1)
    return _section([_pick(r, ("day_key", "mode", "status", "team_name", "started_at", "finished_at", "finish", "wins", "losses", "ties", "points")) for r in rows])


_SIM_BUILDERS = {
    "username": _sim_username, "age_answer": _sim_age, "free_season": _sim_free_season, "friends_lobbies": _sim_lobbies, "friends_leagues": _sim_leagues,
    "trade_offers": _sim_trades, "chat_messages": _sim_chat, "friends": _sim_friends, "blocks": _sim_blocks, "daily_results": _sim_daily,
}


def export_sim_data(backend: Any, *, user_id: str) -> dict[str, Any]:
    """The person's own Fantasy Sim data, read with the service role (``backend`` has ``select``) by their id: one section per kind of data, each
    with an ``about`` line. A section that cannot be read says so (``error``); the rest are still there. Without a backend every section says why."""

    out: dict[str, Any] = {}
    for key, about in SIM_EXPORT_SECTIONS.items():
        if backend is None:
            out[key] = {"about": about, "error": "Fantasy Sim storage is not set up on this server."}
            continue
        try:
            out[key] = {"about": about, **_SIM_BUILDERS[key](backend, user_id)}
        except _Read as exc:
            out[key] = {"about": about, "error": str(exc)}
        except Exception as exc:  # noqa: BLE001 - one failing section never breaks the export
            _settings_logger.warning("Fantasy Sim export section %s failed: %s", key, type(exc).__name__)
            out[key] = {"about": about, "error": f"{key}: could not be read."}
    return out


class ServiceRows:
    """Reads Fantasy Sim tables with the service role (they have row level security and no policy). Same ``select`` shape as the sim's own
    backend, so ``export_sim_data`` runs on either. Read only: it has no write method."""

    def __init__(self, url: str, service_role_key: str) -> None:
        self.url = (url or "").rstrip("/")
        self.key = service_role_key or ""

    @property
    def ready(self) -> bool:
        return bool(self.url and self.key)

    def select(self, table: str, *, filters: dict[str, str] | None = None, order: str = "", limit: int = 0) -> tuple[list[dict], str]:
        if not self.ready:
            return [], "Fantasy Sim storage is not set up on this server."
        parts = [f"{k}={v if str(v).startswith(('in.(', 'is.')) else 'eq.' + quote(str(v), safe='')}" for k, v in (filters or {}).items()]
        if order:
            parts.append(f"order={order}")
        if limit:
            parts.append(f"limit={int(limit)}")
        try:
            response = supabase_http.get(
                f"{self.url}/rest/v1/{table}?{'&'.join(parts)}",
                headers={"apikey": self.key, "Authorization": f"Bearer {self.key}"},
                timeout=15,
            )
        except Exception:  # noqa: BLE001 - any transport failure is "could not be read"
            return [], "could not reach storage"
        if response.status_code >= 400:
            return [], f"could not be read ({response.status_code})"
        try:
            rows = response.json()
        except Exception:  # noqa: BLE001
            return [], "storage sent an unreadable answer"
        return (rows if isinstance(rows, list) else []), ""
