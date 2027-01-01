"""Basic automated push-notification trigger sweep.

Runs as a standalone Render Cron Job (scripts/run_push_trigger_sweep.py),
not inside the request-serving mobile API process — see render.yaml's
fantasygm-lab-push-trigger-sweep entry. Owns its own minimal service-role
Supabase access, mirroring modules/revenuecat_webhook.py's pattern: each
backend-only job gets its own config loader so a bug in one job can't
affect another's.

Scope ("basic", per explicit request): for every registered push token,
resolve the account's Sleeper leagues, build each league's real "Next Move"
briefing (modules.dashboard_engine — the exact same engine the mobile
Dashboard screen uses), and push only the two categories that already mean
"this needs your attention" (top_priority, watch). Dedup is a durable
Supabase table (docs/supabase_push_notification_log.sql) keyed on
(user_id, recommendation_id) so a recommendation is pushed once, not every
sweep.

Push safety (docs/notification-audit-2026-10.md): a global rolling-7-day
cap per user, quiet hours in the user's device timezone, one batched push per
sweep per user, fail-closed preference reads, and no league/team names in the
visible push text. Not covered: league_movement-category pushes.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone, tzinfo
from typing import Any, Mapping

import pandas as pd
from modules import supabase_http

import hashlib
import os
import time
from contextlib import contextmanager

from modules import injury_status as injury_table
from modules import live_injury
from modules import notification_decider, notification_events, notification_prefs, partner_context
from modules import playoff_bracket, roster_ownership
from modules import push_delivery, web_push
from modules import acquisition_status, alert_presentation, app_config, dashboard_engine, faab, gm_targets, league_calendar, league_recaps, league_settings_check, league_value_settings, nfl_schedule, player_eligibility, push_tokens, rankings, roster_value_model, sleeper, sleeper_leagues, team_stance, weekly_roundup


PLAYERS_DB_PATH = "data/players.db"
PUSH_TOKENS_TABLE = "push_tokens"
PROFILES_TABLE = "profiles"
NOTIFICATION_LOG_TABLE = "push_notification_log"
USER_SETTINGS_TABLE = "user_settings"
TRADE_OUTCOMES_TABLE = "trade_outcomes"
# Matches services/mobile_api_service.py's own copy of this constant — the
# mobile API and this cron script are separate processes, so it's a
# duplicated value rather than a shared import (see docs/supabase_trade_outcomes.sql).
TRADE_OUTCOME_FOLLOWUP_DELAY_HOURS = 20
# Every push category a user can individually toggle off — the Notification
# Settings screen (mobile) reads/writes exactly this key set.
TOGGLEABLE_PUSH_CATEGORIES = ("top_priority", "watch", "recap", "injury", "team_situation", "trade_followup", "lineup_lock", "waiver_reminder", "trade_deadline", "weekly_roundup", "sim_week_ready")
# "Fantasy Sim leagues" (game played, trade offer, draft, someone joined): its on/off key exists only while SIM_ALERTS_ENABLED is on at start, so with
# the flag off the settings answers list exactly the keys they always did. The Fantasy Sim reads the key itself (default on).
if os.environ.get("SIM_ALERTS_ENABLED", "").strip().lower() in {"1", "true", "yes", "on"}:
    TOGGLEABLE_PUSH_CATEGORIES = (*TOGGLEABLE_PUSH_CATEGORIES, "sim_leagues")
# Categories a user must opt IN to: a missing/unset toggle means OFF, not on.
DEFAULT_OFF_PUSH_CATEGORIES = frozenset({"sim_week_ready"})
# push item category -> the preference key that gates it. Only the two
# one-off pushes differ from their category name.
PREFERENCE_KEY_BY_CATEGORY = {
    # The steal alert is a waiver notification: it follows the user's "Waiver reminders" toggle.
    "waiver_steal": "waiver_reminder",
    "gm_stance_reminder": "team_situation",
    "trade_followup": "trade_followup",
    # Basketball alerts ride the opt-in Fantasy Sim toggle (no separate settings row).
    "bb_pick_voided": "sim_week_ready",
    "bb_lock_soon": "sim_week_ready",
    "bb_week_ready": "sim_week_ready",
}
# Highest priority first. Used for ordering a batch and for deciding which
# items survive the weekly cap.
PUSH_PRIORITY_ORDER = (
    "injury",
    "lineup_lock",
    "bb_pick_voided",
    "bb_lock_soon",
    "trade_deadline",
    "top_priority",
    "watch",
    "waiver_steal",
    "waiver_reminder",
    "trade_followup",
    "weekly_roundup",
    "sim_week_ready",
    "bb_week_ready",
    "recap",
    "gm_stance_reminder",
)
# Time-critical categories that may use the last weekly-cap slot.
# trade_deadline fires at most three times a season per league and is only
# useful before the window closes, so it may also use the last slot.
CAP_RESERVED_CATEGORIES = frozenset({"injury", "lineup_lock", "trade_deadline"})
# Sleeper exposes the deadline as a WEEK, not a date, so the countdown pushes
# are week-granular: two weeks out, one week out, and the deadline week
# itself ("last call"). The sweep never guesses a calendar date.
TRADE_DEADLINE_PUSH_WEEKS_LEFT = (2, 1, 0)
TRADE_DEADLINE_PUSH_COPY = {
    2: "Trade deadline is two weeks away. Review your trade ideas while there is time to deal.",
    1: "Trade deadline is next week. Check your trade ideas before the market closes.",
    0: "Last call: this is the trade deadline week. Make your final trades now.",
}
# Lineup-lock reminder fires when a flagged player's (or the next slate's)
# kickoff is inside this window; the sweep runs every 30 minutes.
LINEUP_LOCK_WINDOW = timedelta(hours=2)
# Waiver reminder: the evening before the league's waiver day, from this
# America/New_York hour on (see waiver_reminder_push_item).
WAIVER_REMINDER_START_HOUR_ET = 12
_ET = "America/New_York"
DEFAULT_WEEKLY_PUSH_CAP = 4
WEEKLY_CAP_WINDOW = timedelta(days=7)
DAILY_CAP_WINDOW = timedelta(hours=24)
QUIET_HOURS_START = 22  # local hour, inclusive
QUIET_HOURS_END = 8  # local hour, exclusive
DEFAULT_TIMEZONE = "America/New_York"
# No server-side privacy-mode flag exists (privacy mode is client-only display
# masking), so visible push text never carries league or team names. League
# context stays in the invisible `data` payload for tap routing.
INCLUDE_LEAGUE_NAMES_IN_PUSH_TEXT = False
PUSH_CATEGORIES = frozenset({"top_priority", "watch"})
PUSH_TITLE_BY_CATEGORY = {
    "top_priority": "Your Next Move",
    "watch": "Watch",
    "recap": "Recap Ready",
    "injury": "Injury Update",
    # Title text only — GM Stance / Team Situation merge (product decision,
    # 2026-09-26). The internal category key/recommendation_id prefix stays
    # "gm_stance_reminder" on purpose, so an already-sent dedup row for an
    # existing user still matches (see push_notification_log) rather than
    # firing the one-time nudge a second time after a rename.
    "gm_stance_reminder": "Set Your Team Situation",
    "trade_followup": "Did this trade happen?",
    "lineup_lock": "Lineup Lock",
    "waiver_reminder": "Waivers Process Soon",
    "waiver_steal": "Steal Available Now",
    "trade_deadline": "Trade Deadline",
    "weekly_roundup": "Weekly Roundup",
    "sim_week_ready": "Fantasy Sim",
    "bb_pick_voided": "Pick voided",
    "bb_lock_soon": "Pick locks soon",
    "bb_week_ready": "Basketball week ready",
}
NON_PHYSICAL_PUSH_TITLE = "Availability Update"
DEFAULT_LENS = league_value_settings.DEFAULT_VALUATION_LENS  # per-league lens: default_lens_for_league


def _safe_text(value: Any, default: str = "") -> str:
    if value is None:
        return default
    text = str(value).strip()
    return text if text else default


@dataclass(frozen=True)
class PushTriggerConfig:
    url: str = ""
    service_role_key: str = ""

    @property
    def configured(self) -> bool:
        return bool(self.url and self.service_role_key)


def load_push_trigger_config(*, environ: dict | None = None, secrets: Any = None) -> PushTriggerConfig:
    return PushTriggerConfig(
        url=app_config.config_value("SUPABASE_URL", environ=environ, secrets=secrets),
        service_role_key=app_config.config_value("SUPABASE_SERVICE_ROLE_KEY", environ=environ, secrets=secrets),
    )


def _headers(config: PushTriggerConfig, *, prefer: str = "") -> dict[str, str]:
    headers = {
        "apikey": config.service_role_key,
        "Authorization": f"Bearer {config.service_role_key}",
        "Content-Type": "application/json",
    }
    if prefer:
        headers["Prefer"] = prefer
    return headers


def fetch_push_recipients(config: PushTriggerConfig) -> dict[str, list[str]]:
    """user_id -> list of that account's Expo push tokens (service-role, cross-user)."""

    if not config.configured:
        return {}
    try:
        response = supabase_http.get(
            f"{config.url}/rest/v1/{PUSH_TOKENS_TABLE}",
            headers=_headers(config),
            params={"select": "user_id,expo_push_token,updated_at"},
            timeout=15,
        )
    except Exception:
        return {}
    if response.status_code >= 400:
        return {}
    try:
        rows = response.json()
    except Exception:
        return {}
    # One owner per token: a token seen under two accounts goes to the newest only.
    return push_tokens.owned_recipients(rows if isinstance(rows, list) else [])


def fetch_archived_league_ids(config: PushTriggerConfig, user_ids: list[str]) -> dict[str, set[str]]:
    """user_id -> league ids that account has ARCHIVED (service-role).

    The push loop walks the live provider league list, not saved_leagues, so
    an archived league has to be skipped explicitly. Filters on archived_at
    only (never a mute override), so the user's own notification prefs survive
    a restore. Any failure, including the column not existing yet, returns {}:
    alerts keep flowing exactly as before the feature.
    """

    ids = [uid for uid in (_safe_text(u) for u in user_ids) if uid]
    if not config.configured or not ids:
        return {}
    try:
        response = supabase_http.get(
            f"{config.url}/rest/v1/saved_leagues",
            headers=_headers(config),
            params={
                "select": "user_id,league_id",
                "archived_at": "not.is.null",
                "user_id": f"in.({','.join(ids)})",
            },
            timeout=15,
        )
    except Exception:
        return {}
    if response.status_code >= 400:
        return {}
    try:
        rows = response.json()
    except Exception:
        return {}
    archived: dict[str, set[str]] = {}
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, Mapping):
            continue
        user_id = _safe_text(row.get("user_id"))
        league_id = _safe_text(row.get("league_id"))
        if user_id and league_id:
            archived.setdefault(user_id, set()).add(league_id)
    return archived


def fetch_web_push_subscriptions(config: PushTriggerConfig) -> dict[str, list[dict[str, str]]]:
    """user_id -> that account's browser subscriptions (service-role). {} without a request unless web push is switched
    on, so with it off the sweep reads and sends exactly what it always did."""

    if not web_push.enabled() or not config.configured:
        return {}
    try:
        response = supabase_http.get(
            f"{config.url}/rest/v1/{web_push.SUBSCRIPTIONS_TABLE}",
            headers=_headers(config),
            params={"select": "user_id,endpoint,p256dh,auth"},
            timeout=15,
        )
        if response.status_code >= 400:
            return {}
        rows = response.json()
    except Exception:
        return {}
    subs: dict[str, list[dict[str, str]]] = {}
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, Mapping):
            continue
        user_id = _safe_text(row.get("user_id"))
        sub = {key: _safe_text(row.get(key)) for key in ("endpoint", "p256dh", "auth")}
        if user_id and all(sub.values()):
            subs.setdefault(user_id, []).append(sub)
    return subs


def fan_out_web_push(config: PushTriggerConfig, subscriptions: Any, *, title: str, body: str, data: Mapping[str, Any]) -> dict[str, Any]:
    """The browser channel of a delivery: send, then forget the endpoints the push service says are gone."""

    result = web_push.send_web_push(list(subscriptions), title=title, body=body, data=data)
    for endpoint in result.get("expired") or []:
        try:
            supabase_http.delete(
                f"{config.url}/rest/v1/{web_push.SUBSCRIPTIONS_TABLE}",
                headers=_headers(config, prefer="return=minimal"),
                params={"endpoint": f"eq.{endpoint}"},
                timeout=15,
            )
        except Exception:
            continue
    return result


def deliver_push(
    config: PushTriggerConfig,
    user_id: str,
    tokens: list[str],
    web_subscriptions: list[dict[str, str]] | None,
    *,
    title: str,
    body: str,
    data: Mapping[str, Any],
) -> dict[str, Any]:
    """The one way a sweep sends to a person: phone and browser together (modules.push_delivery.deliver)."""

    return push_delivery.deliver(
        tokens,
        web_subscriptions or [],
        title=title,
        body=body,
        data=data,
        send_expo=push_tokens.send_expo_push_notifications,
        send_web=lambda subs, **kw: fan_out_web_push(config, subs, **kw),
    )


def fetch_sleeper_usernames(config: PushTriggerConfig, user_ids: list[str]) -> dict[str, str]:
    """user_id -> linked sleeper_username, for the given ids (service-role)."""

    ids = [uid for uid in (_safe_text(u) for u in user_ids) if uid]
    if not config.configured or not ids:
        return {}
    try:
        response = supabase_http.get(
            f"{config.url}/rest/v1/{PROFILES_TABLE}",
            headers=_headers(config),
            params={"select": "user_id,sleeper_username", "user_id": f"in.({','.join(ids)})"},
            timeout=15,
        )
    except Exception:
        return {}
    if response.status_code >= 400:
        return {}
    try:
        rows = response.json()
    except Exception:
        return {}
    usernames: dict[str, str] = {}
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, Mapping):
            continue
        user_id = _safe_text(row.get("user_id"))
        username = _safe_text(row.get("sleeper_username"))
        if user_id and username:
            usernames[user_id] = username
    return usernames


# Each person's answers to "Check your league settings" from the latest fetch_push_settings read ({user_id: {league_key:
# answers}}). They sit in the same user_settings row, so the sweep takes them from that one read instead of asking again.
_LAST_READ_ANSWERS: dict[str, dict[str, dict[str, Any]]] = {}


def answers_from_last_settings_read() -> dict[str, dict[str, dict[str, Any]]]:
    return dict(_LAST_READ_ANSWERS)


def fetch_push_settings(
    config: PushTriggerConfig, user_ids: list[str]
) -> tuple[dict[str, dict[str, bool]], dict[str, dict[str, Any]]] | None:
    """(category toggles, notification prefs) per user, from ONE user_settings read.

    Returns None when the read FAILED (transport/HTTP/parse error): callers
    must fail closed and send nothing rather than ignore opt-outs. A user with
    no settings row is simply absent from both dicts (default-open, default
    prefs).

    Reuses modules.account_store's existing user_settings table (one JSONB
    `settings` blob per user, auth.uid()=user_id RLS — service-role bypasses
    that here same as it does for push_tokens/profiles above): category
    toggles live under "push_categories", quiet hours / cap / per-league mute /
    digest under "notification_prefs" (modules.notification_prefs). No new
    table and no extra round trip.
    """
    ids = [uid for uid in (_safe_text(u) for u in user_ids) if uid]
    _LAST_READ_ANSWERS.clear()
    if not config.configured or not ids:
        return {}, {}
    try:
        response = supabase_http.get(
            f"{config.url}/rest/v1/{USER_SETTINGS_TABLE}",
            headers=_headers(config),
            params={"select": "user_id,settings", "user_id": f"in.({','.join(ids)})"},
            timeout=15,
        )
    except Exception:
        return None
    if response.status_code >= 400:
        return None
    try:
        rows = response.json()
    except Exception:
        return None
    if not isinstance(rows, list):
        return None
    preferences: dict[str, dict[str, bool]] = {}
    notif_prefs: dict[str, dict[str, Any]] = {}
    for row in rows:
        if not isinstance(row, Mapping):
            continue
        user_id = _safe_text(row.get("user_id"))
        if not user_id:
            continue
        settings = row.get("settings") if isinstance(row.get("settings"), Mapping) else {}
        found_answers = league_settings_check.answers_by_league(settings)
        if found_answers:
            _LAST_READ_ANSWERS[user_id] = found_answers
        categories = settings.get("push_categories") if isinstance(settings.get("push_categories"), Mapping) else {}
        preferences[user_id] = {
            category: bool(categories.get(category, category not in DEFAULT_OFF_PUSH_CATEGORIES))
            for category in TOGGLEABLE_PUSH_CATEGORIES
        }
        notif_prefs[user_id] = notification_prefs.prefs_from_settings(
            settings, valid_categories=TOGGLEABLE_PUSH_CATEGORIES
        )
    return preferences, notif_prefs


def fetch_push_preferences(config: PushTriggerConfig, user_ids: list[str]) -> dict[str, dict[str, bool]] | None:
    """user_id -> {category: enabled}, defaulting every category to True (None on read failure)."""

    fetched = fetch_push_settings(config, user_ids)
    return None if fetched is None else fetched[0]


def push_item_allowed(preferences: dict[str, dict[str, bool]], *, user_id: str, category: str) -> bool:
    """Default-open: no settings row (or an unrecognized category) means enabled."""

    key = PREFERENCE_KEY_BY_CATEGORY.get(category, category)
    default = key not in DEFAULT_OFF_PUSH_CATEGORIES
    user_prefs = preferences.get(user_id)
    if user_prefs is None:
        return default
    return bool(user_prefs.get(key, default))


def fetch_gm_stance_leagues(config: PushTriggerConfig, user_ids: list[str]) -> dict[str, set[str]]:
    """user_id -> the set of league_ids that already have a declared Team
    Situation stored (see services/mobile_api_service.py's get_gm_stance,
    which now reads modules.team_stance — GM Stance's own separate
    "team_strategy_by_league" user_settings storage this used to read was
    retired in the GM Stance / Team Situation merge, 2026-09-26). Used only
    to decide whether the one-time "set your Team Situation" reminder is
    still owed for a league — never to read the stance value itself.
    """

    ids = [uid for uid in (_safe_text(u) for u in user_ids) if uid]
    if not config.configured or not ids:
        return {}
    try:
        response = supabase_http.get(
            f"{config.url}/rest/v1/{team_stance.STANCE_TABLE}",
            headers=_headers(config),
            params={"select": "user_id,league_id", "user_id": f"in.({','.join(ids)})"},
            timeout=15,
        )
    except Exception:
        return {}
    if response.status_code >= 400:
        return {}
    try:
        rows = response.json()
    except Exception:
        return {}
    result: dict[str, set[str]] = {uid: set() for uid in ids}
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, Mapping):
            continue
        user_id = _safe_text(row.get("user_id"))
        league_id = _safe_text(row.get("league_id"))
        if not user_id or not league_id:
            continue
        result.setdefault(user_id, set()).add(league_id)
    return result


def fetch_gm_targets_untouchable_ids(
    config: PushTriggerConfig, user_ids: list[str]
) -> dict[str, dict[str, set[str]]] | None:
    """user_id -> league_id -> player_ids that user marked untouchable in
    GM Targets (modules.gm_targets.GmTarget.untouchable), read service-role/
    bulk since this sweep runs outside any one user's session — the push
    sweep's own equivalent of modules.gm_targets.cached_untouchable_ids.

    Recommendation-compliance audit finding: trade_hub_engine.
    generate_trade_idea_records' `untouchable_player_ids` contract ("hard-
    blocks those players from every outgoing package") only holds if every
    trade-idea caller actually fetches and threads it through. The
    Dashboard, mobile API, and Portfolio surfaces all do; this sweep
    previously didn't fetch GM Targets at all, so a push notification could
    recommend trading away a player the user had explicitly protected.

    Returns None when the read FAILED (a different answer from "nobody
    protected anyone", which is a dict): the sweep must then send no trade
    alerts rather than guess a protected list.
    """

    ids = [uid for uid in (_safe_text(u) for u in user_ids) if uid]
    if not config.configured or not ids:
        return {}
    try:
        response = supabase_http.get(
            f"{config.url}/rest/v1/{gm_targets.TARGETS_TABLE}",
            headers=_headers(config),
            params={
                "select": "user_id,league_id,player_id",
                "user_id": f"in.({','.join(ids)})",
                "untouchable": "eq.true",
            },
            timeout=15,
        )
    except Exception:
        return None
    if response.status_code >= 400:
        return None
    try:
        rows = response.json()
    except Exception:
        return None
    if not isinstance(rows, list):
        return None
    result: dict[str, dict[str, set[str]]] = {uid: {} for uid in ids}
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, Mapping):
            continue
        user_id = _safe_text(row.get("user_id"))
        league_id = _safe_text(row.get("league_id"))
        player_id = _safe_text(row.get("player_id"))
        if not user_id or not league_id or not player_id:
            continue
        result.setdefault(user_id, {}).setdefault(league_id, set()).add(player_id)
    return result


def gm_stance_reminder_push_item(
    *, league_id: str, league_name: str, leagues_with_stance: set[str]
) -> dict[str, Any] | None:
    """A one-time nudge to declare a Team Situation for this league — never
    re-fires once sent (dedup is the same durable push_notification_log
    every other category uses, keyed on this item's recommendation_id)
    regardless of whether the user ever actually sets one, matching the
    explicit "once, if never set" product decision (not a recurring
    reminder). Internal category/id are still "gm_stance_reminder" — see
    PUSH_TITLE_BY_CATEGORY's comment for why.
    """

    if league_id in leagues_with_stance:
        return None
    return {
        "league_id": league_id,
        "league_name": league_name,
        "category": "gm_stance_reminder",
        "headline": "Tell us if you are rebuilding, competing, or balanced. It shapes your trade suggestions.",
        "recommendation_id": f"gm_stance_reminder:{league_id}",
    }


def already_notified_batch(config: PushTriggerConfig, *, user_id: str, recommendation_ids: list[str]) -> set[str]:
    """Which of these recommendation_ids have already been pushed to this user.

    One Supabase round trip per league's worth of push_items rather than one
    per item — at sweep scale (many users × many leagues), that per-item
    dedup lookup is the dominant cost. Fails closed: treats every id as
    already-notified (skip, don't push) on any transport/parse failure, so a
    missed push beats a duplicate one.
    """
    ids = [rid for rid in dict.fromkeys(recommendation_ids) if rid]
    if not config.configured or not user_id or not ids:
        return set()
    # PostgREST's `in.(...)` filter has no escaping for a literal "," or ")"
    # inside a value; every recommendation_id this codebase generates is a
    # sha256 hex digest or a colon-joined id/int string, so this can't
    # actually happen — but fail closed (skip pushing) rather than corrupt
    # the filter if it ever does.
    safe_ids = [rid for rid in ids if "," not in rid and ")" not in rid]
    if len(safe_ids) != len(ids):
        return set(ids)
    try:
        response = supabase_http.get(
            f"{config.url}/rest/v1/{NOTIFICATION_LOG_TABLE}",
            headers=_headers(config),
            params={
                "select": "recommendation_id",
                "user_id": f"eq.{user_id}",
                "recommendation_id": "in.(" + ",".join(safe_ids) + ")",
            },
            timeout=15,
        )
    except Exception:
        return set(ids)
    if response.status_code >= 400:
        return set(ids)
    try:
        rows = response.json()
    except Exception:
        return set(ids)
    if not isinstance(rows, list):
        return set(ids)
    return {str(row.get("recommendation_id")) for row in rows if isinstance(row, dict) and row.get("recommendation_id")}


INJURY_CLEAR_PREFIX = "injury_clear:"
# A player who was hurt, recovered and is hurt again re-alerts only when BOTH hold:
# the last injury push is at least this old (minimum gap) and the player has been
# seen healthy for at least this long (healthy period, so Out/Questionable flicker
# around a game day never re-pushes).
INJURY_REALERT_MIN_GAP = timedelta(days=7)
INJURY_REALERT_HEALTHY_PERIOD = timedelta(days=3)


def injury_realert_resets(
    *,
    injury_rows: list[Mapping[str, Any]],
    marker_rows: list[Mapping[str, Any]],
    healthy_ids: set[str],
    unavailable_ids: set[str],
    now: datetime,
) -> tuple[list[str], list[str], list[str]]:
    """Pure decision for injury re-alerts.

    injury_rows / marker_rows are push_notification_log rows ({recommendation_id, sent_at}).
    Returns (marker_ids_to_create, recommendation_ids_to_delete, player_ids_reset):
      - a previously alerted player seen healthy gets a ``injury_clear:{player}`` marker (first sighting kept);
      - a marker for a player who is unavailable again is dropped (healthy period broken);
      - a player whose marker is old enough AND whose last injury push is old enough is reset: their injury
        rows and marker are deleted so the next injury alerts again.
    """

    last_push: dict[str, datetime] = {}
    for row in injury_rows:
        rid = _safe_text(row.get("recommendation_id"))
        parts = rid.split(":")
        sent = _parse_dt(row.get("sent_at"))
        if len(parts) >= 3 and parts[0] == "injury" and sent is not None:
            last_push[parts[1]] = max(sent, last_push.get(parts[1], sent))
    markers: dict[str, datetime | None] = {}
    for row in marker_rows:
        rid = _safe_text(row.get("recommendation_id"))
        if rid.startswith(INJURY_CLEAR_PREFIX):
            markers[rid[len(INJURY_CLEAR_PREFIX):]] = _parse_dt(row.get("sent_at"))
    create: list[str] = []
    delete: list[str] = []
    reset: list[str] = []
    for pid, pushed_at in last_push.items():
        if pid in unavailable_ids:
            if pid in markers:
                delete.append(f"{INJURY_CLEAR_PREFIX}{pid}")
            continue
        if pid not in healthy_ids:
            continue
        seen = markers.get(pid)
        if pid not in markers:
            create.append(f"{INJURY_CLEAR_PREFIX}{pid}")
            continue
        if seen is None:
            continue
        if now - seen >= INJURY_REALERT_HEALTHY_PERIOD and now - pushed_at >= INJURY_REALERT_MIN_GAP:
            reset.append(pid)
            delete.append(f"{INJURY_CLEAR_PREFIX}{pid}")
            delete.extend(
                _safe_text(r.get("recommendation_id"))
                for r in injury_rows
                if _safe_text(r.get("recommendation_id")).startswith(f"injury:{pid}:")
            )
    return create, delete, reset


def reset_injury_realerts(
    config: PushTriggerConfig,
    *,
    user_id: str,
    healthy_ids: set[str],
    unavailable_ids: set[str],
    now: datetime | None = None,
) -> list[str]:
    """Apply injury_realert_resets against the log. Best effort: any failure leaves dedupe as it was
    (a missed re-alert beats a duplicate). Returns the player ids reset."""

    if not config.configured or not user_id or not (healthy_ids or unavailable_ids):
        return []
    try:
        response = supabase_http.get(
            f"{config.url}/rest/v1/{NOTIFICATION_LOG_TABLE}",
            headers=_headers(config),
            params={
                "select": "recommendation_id,sent_at",
                "user_id": f"eq.{user_id}",
                "or": f"(recommendation_id.like.injury:*,recommendation_id.like.{INJURY_CLEAR_PREFIX}*)",
            },
            timeout=15,
        )
        if response.status_code >= 400:
            return []
        rows = response.json()
    except Exception:
        return []
    if not isinstance(rows, list) or not rows:
        return []
    injury_rows = [r for r in rows if isinstance(r, Mapping) and _safe_text(r.get("recommendation_id")).startswith("injury:")]
    marker_rows = [r for r in rows if isinstance(r, Mapping) and _safe_text(r.get("recommendation_id")).startswith(INJURY_CLEAR_PREFIX)]
    create, delete, reset = injury_realert_resets(
        injury_rows=injury_rows,
        marker_rows=marker_rows,
        healthy_ids=healthy_ids,
        unavailable_ids=unavailable_ids,
        now=now or _utcnow(),
    )
    try:
        if create:
            supabase_http.post(
                f"{config.url}/rest/v1/{NOTIFICATION_LOG_TABLE}",
                headers=_headers(config, prefer="return=minimal,resolution=ignore-duplicates"),
                json=[{"user_id": user_id, "recommendation_id": rid, "league_id": ""} for rid in create],
                timeout=15,
            )
        for rid in dict.fromkeys(delete):
            if "," in rid or ")" in rid:
                continue
            supabase_http.delete(
                f"{config.url}/rest/v1/{NOTIFICATION_LOG_TABLE}",
                headers=_headers(config, prefer="return=minimal"),
                params={"user_id": f"eq.{user_id}", "recommendation_id": f"eq.{rid}"},
                timeout=15,
            )
    except Exception:
        return []
    return reset


SIM_GAMES_TABLE = "sim_games"
# A Fantasy Sim week is "ready" for the player when the season is live and the game has sat on the
# current week for this long (the sim is turn-based, so the week waits for the player). Games idle
# past SIM_WEEK_READY_MAX_IDLE are treated as abandoned and never nagged.
SIM_WEEK_READY_AFTER = timedelta(hours=20)
SIM_WEEK_READY_MAX_IDLE = timedelta(days=7)


def sim_week_ready_push_item(rows: list[Mapping[str, Any]], *, now: datetime) -> dict[str, Any] | None:
    """Pure: the push item for the newest live Sim game whose week is waiting, else None."""

    best: tuple[datetime, Mapping[str, Any]] | None = None
    for row in rows:
        if _safe_text(row.get("status")) not in {"in_season", "playoffs"}:
            continue
        updated = _parse_dt(row.get("updated_at"))
        game_id = _safe_text(row.get("id"))
        week = row.get("current_week")
        if updated is None or not game_id or not isinstance(week, int) or week < 1:
            continue
        idle = now - updated
        if idle < SIM_WEEK_READY_AFTER or idle > SIM_WEEK_READY_MAX_IDLE:
            continue
        if best is None or updated > best[0]:
            best = (updated, row)
    if best is None:
        return None
    row = best[1]
    week = int(row["current_week"])
    return {
        "league_id": "",
        "league_name": "",
        "category": "sim_week_ready",
        "headline": f"Your Fantasy Sim Week {week} is ready. Set your lineup and play it.",
        "recommendation_id": f"sim_week_ready:{_safe_text(row.get('id'))}:{week}",
        "week": week,
    }


def fetch_sim_week_items(config: PushTriggerConfig, user_ids: list[str], *, now: datetime | None = None) -> dict[str, dict[str, Any]]:
    """user_id -> sim_week_ready item, for opted-in users only. Fail-soft: any read problem
    (including the sim tables not being applied) yields no items."""

    ids = [uid for uid in (_safe_text(u) for u in user_ids) if uid]
    if not config.configured or not ids:
        return {}
    try:
        response = supabase_http.get(
            f"{config.url}/rest/v1/{SIM_GAMES_TABLE}",
            headers=_headers(config),
            params={
                "select": "id,user_id,status,current_week,updated_at",
                "user_id": f"in.({','.join(ids)})",
                "status": "in.(in_season,playoffs)",
            },
            timeout=15,
        )
        if response.status_code >= 400:
            return {}
        rows = response.json()
    except Exception:
        return {}
    if not isinstance(rows, list):
        return {}
    by_user: dict[str, list[Mapping[str, Any]]] = {}
    for row in rows:
        if isinstance(row, Mapping) and _safe_text(row.get("user_id")):
            by_user.setdefault(_safe_text(row["user_id"]), []).append(row)
    current = now or _utcnow()
    out: dict[str, dict[str, Any]] = {}
    for uid, user_rows in by_user.items():
        item = sim_week_ready_push_item(user_rows, now=current)
        if item:
            out[uid] = item
    return out


def fetch_basketball_items(config: PushTriggerConfig, user_ids: list[str], *, now: datetime | None = None,
                           environ: Mapping[str, str] | None = None) -> dict[str, list[dict[str, Any]]]:
    """user_id -> basketball alert items (pick voided, locks soon, week ready). Fail-soft: flag off,
    a read problem, or unapplied bb_* tables all yield no items."""

    from modules.nba import alerts as bb_alerts

    ids = [uid for uid in (_safe_text(u) for u in user_ids) if uid]
    if not config.configured or not ids:
        return {}

    def get(table: str, params: Mapping[str, str]) -> list | None:
        try:
            response = supabase_http.get(
                f"{config.url}/rest/v1/{table}", headers=_headers(config), params=dict(params), timeout=15
            )
            if response.status_code >= 400:
                return None
            rows = response.json()
        except Exception:
            return None
        return [r for r in rows if isinstance(r, Mapping)] if isinstance(rows, list) else None

    try:
        return bb_alerts.fetch_basketball_items(get, ids, now or _utcnow(), environ=environ)
    except Exception:
        return {}


def delete_invalid_push_tokens(config: PushTriggerConfig, tokens: list[str]) -> None:
    """Remove tokens Expo reported as DeviceNotRegistered (service-role)."""

    clean = [t for t in (_safe_text(tok) for tok in tokens) if push_tokens.is_expo_push_token(t)]
    if not config.configured or not clean:
        return
    # Token format is ExponentPushToken[...]; delete one at a time with an
    # exact eq filter so no value ever needs in.(...) escaping.
    for token in clean:
        try:
            supabase_http.delete(
                f"{config.url}/rest/v1/{PUSH_TOKENS_TABLE}",
                headers=_headers(config, prefer="return=minimal"),
                params={"expo_push_token": f"eq.{token}"},
                timeout=15,
            )
        except Exception:
            pass


def record_notification(config: PushTriggerConfig, *, user_id: str, recommendation_id: str, league_id: str) -> None:
    if not config.configured or not user_id or not recommendation_id:
        return
    try:
        supabase_http.post(
            f"{config.url}/rest/v1/{NOTIFICATION_LOG_TABLE}",
            headers=_headers(config, prefer="return=minimal,resolution=ignore-duplicates"),
            json={"user_id": user_id, "recommendation_id": recommendation_id, "league_id": _safe_text(league_id)},
            timeout=15,
        )
    except Exception:
        pass


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def load_weekly_push_cap(*, environ: dict | None = None, secrets: Any = None) -> int:
    """Per-user pushes allowed in a rolling 7 days (PUSH_WEEKLY_CAP, default 4)."""

    raw = app_config.config_value("PUSH_WEEKLY_CAP", environ=environ, secrets=secrets)
    try:
        value = int(str(raw).strip())
    except (TypeError, ValueError):
        return DEFAULT_WEEKLY_PUSH_CAP
    return value if 1 <= value <= 50 else DEFAULT_WEEKLY_PUSH_CAP


def fetch_push_timezones(config: PushTriggerConfig) -> dict[str, str]:
    """user_id -> IANA timezone of that account's most recently registered
    device. Needs push_tokens.timezone (docs/supabase_push_safety.sql); when
    the column is not there yet the read errors and this returns {} so every
    user falls back to DEFAULT_TIMEZONE.
    """

    if not config.configured:
        return {}
    try:
        response = supabase_http.get(
            f"{config.url}/rest/v1/{PUSH_TOKENS_TABLE}",
            headers=_headers(config),
            params={"select": "user_id,timezone,updated_at", "order": "updated_at.asc"},
            timeout=15,
        )
    except Exception:
        return {}
    if response.status_code >= 400:
        return {}
    try:
        rows = response.json()
    except Exception:
        return {}
    zones: dict[str, str] = {}
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, Mapping):
            continue
        user_id = _safe_text(row.get("user_id"))
        zone = push_tokens.normalize_timezone(row.get("timezone"))
        if user_id and zone:
            zones[user_id] = zone  # ascending updated_at: newest device wins
    return zones


def _resolve_tzinfo(tz_name: str) -> tzinfo:
    from zoneinfo import ZoneInfo

    for name in (tz_name, DEFAULT_TIMEZONE):
        try:
            if name:
                return ZoneInfo(name)
        except Exception:
            continue
    return timezone(timedelta(hours=-5))


def is_quiet_hours(tz_name: str, now: datetime | None = None) -> bool:
    """True from QUIET_HOURS_START to QUIET_HOURS_END (22:00-08:00) local."""

    current = (now or _utcnow()).astimezone(_resolve_tzinfo(tz_name))
    return current.hour >= QUIET_HOURS_START or current.hour < QUIET_HOURS_END


def count_recent_pushes(
    config: PushTriggerConfig, user_id: str, now: datetime | None = None, window: timedelta = WEEKLY_CAP_WINDOW
) -> int | None:
    """Pushes sent to this user inside the trailing ``window`` (default 7 days),
    from push_notification_log.

    A batched push writes all its rows in ONE insert, so they share a
    sent_at (the DB's now()); distinct sent_at values == distinct pushes.
    Returns None on any read failure so the caller fails closed.
    """

    if not config.configured or not user_id:
        return None
    cutoff = ((now or _utcnow()) - window).isoformat()
    try:
        response = supabase_http.get(
            f"{config.url}/rest/v1/{NOTIFICATION_LOG_TABLE}",
            headers=_headers(config),
            params={
                "select": "sent_at",
                "user_id": f"eq.{user_id}",
                "sent_at": f"gte.{cutoff}",
                # Injury "healthy since" markers are bookkeeping, not pushes.
                "recommendation_id": f"not.like.{INJURY_CLEAR_PREFIX}*",
            },
            timeout=15,
        )
    except Exception:
        return None
    if response.status_code >= 400:
        return None
    try:
        rows = response.json()
    except Exception:
        return None
    if not isinstance(rows, list):
        return None
    return len({str(row.get("sent_at")) for row in rows if isinstance(row, Mapping) and row.get("sent_at")})


def count_pushes_today(config: PushTriggerConfig, user_id: str, now: datetime | None = None) -> int | None:
    """Pushes sent to this user in the trailing 24 hours (None = unreadable)."""

    return count_recent_pushes(config, user_id, now, window=DAILY_CAP_WINDOW)


def load_daily_push_cap(*, environ: dict | None = None, secrets: Any = None) -> int:
    """Per-user pushes allowed in a rolling 24h (PUSH_DAILY_CAP, default 2)."""

    raw = app_config.config_value("PUSH_DAILY_CAP", environ=environ, secrets=secrets)
    try:
        value = int(str(raw).strip())
    except (TypeError, ValueError):
        return notification_decider.DEFAULT_DAILY_CAP
    return value if 1 <= value <= 20 else notification_decider.DEFAULT_DAILY_CAP


def _priority(item: Mapping[str, Any]) -> int:
    category = item.get("category")
    return PUSH_PRIORITY_ORDER.index(category) if category in PUSH_PRIORITY_ORDER else len(PUSH_PRIORITY_ORDER)


def apply_weekly_cap(items: list[dict[str, Any]], *, sent_this_week: int, cap: int) -> list[dict[str, Any]]:
    """Items allowed to push given the user's rolling-7-day count.

    One slot is reserved for time-critical categories (injury, lineup_lock,
    trade_deadline): other items stop at cap-1 sent, reserved ones at cap.
    """

    return notification_decider.cap_filter(items, sent_this_week=sent_this_week, cap=cap)


def build_batched_message(
    items: list[dict[str, Any]], *, notification_id: str = ""
) -> tuple[str, str, dict[str, Any]]:
    """One push for all of a user's pending items: highest priority leads, the
    rest are summarised ("+N more"). No league or team names in visible text
    (see INCLUDE_LEAGUE_NAMES_IN_PUSH_TEXT); league context rides in `data`.
    """

    ordered = sorted(items, key=_priority)
    lead = ordered[0]
    title = lead.get("title") or PUSH_TITLE_BY_CATEGORY.get(lead["category"], "Watch")
    if INCLUDE_LEAGUE_NAMES_IN_PUSH_TEXT and lead.get("league_name"):
        title = f"{title}: {lead['league_name']}"
    body = lead["headline"]
    if len(ordered) > 1:
        body = f"{body} (+{len(ordered) - 1} more update{'s' if len(ordered) > 2 else ''})"
    if lead.get("detail"):
        # Extra lines show when the alert is expanded; the first line stays as-is.
        body = f"{body}\n{lead['detail']}"
    data: dict[str, Any] = {
        "league_id": lead.get("league_id", ""),
        "league_name": lead.get("league_name", ""),
        "category": lead["category"],
    }
    if lead.get("week"):
        data["week"] = lead["week"]
    if lead.get("player_id"):
        data["player_id"] = lead["player_id"]
        data["player_name"] = lead.get("player_name", "")
    if len(ordered) > 1:
        data["count"] = len(ordered)
    # Deep link to the exact screen of the LEAD item (Sleeper/ESPN have no
    # write API, so the "action" is opening the decision). The mobile app
    # routes from category + ids; `url` is the canonical web path.
    url = notification_decider.deep_link_for(lead)
    if url:
        data["url"] = url
    if notification_id:
        data["notification_id"] = notification_id
    return title, body, data


def record_notifications(config: PushTriggerConfig, *, user_id: str, entries: list[tuple[str, str]]) -> None:
    """Log (recommendation_id, league_id) pairs in ONE insert so they share
    sent_at and count as a single push toward the weekly cap."""

    rows = [
        {"user_id": user_id, "recommendation_id": rid, "league_id": _safe_text(lid)}
        for rid, lid in entries
        if rid
    ]
    if not config.configured or not user_id or not rows:
        return
    try:
        supabase_http.post(
            f"{config.url}/rest/v1/{NOTIFICATION_LOG_TABLE}",
            headers=_headers(config, prefer="return=minimal,resolution=ignore-duplicates"),
            json=rows,
            timeout=15,
        )
    except Exception:
        pass


def resolve_roster_for_sleeper_user(rosters: list[dict], sleeper_user_id: str) -> dict | None:
    """Faithful port of services/mobile_api_service.py's _resolve_my_roster
    matching step (owner or co-owner, modules.roster_ownership); see module docstring."""

    mine = roster_ownership.roster_for_user(rosters, sleeper_user_id)
    return dict(mine) if mine is not None else None


def load_valued_players(lens: str, league_settings: Mapping[str, Any] | None) -> tuple[pd.DataFrame, str]:
    players_df = rankings.load_players(PLAYERS_DB_PATH)
    if players_df is None or players_df.empty:
        players_df = rankings.build_players_table(PLAYERS_DB_PATH)
    players_df = player_eligibility.filter_current_fantasy_players(players_df, surface="push_trigger_sweep")
    if players_df.empty:
        return players_df, ""
    # Default OFF (LIVE_INJURY_TABLE unset) returns the same frame. When on, status/injury_status come from the minutes-fresh Supabase table; an unreachable table falls back to players.db.
    players_df = live_injury.apply_live_overlay(players_df)
    valued = league_value_settings.apply_valuation_lens(players_df, lens, league_settings)
    score_field = league_value_settings.valuation_score_field(lens)
    return valued, score_field


def league_briefing_push_items(
    *,
    league_id: str,
    sleeper_user_id: str,
    players_df: pd.DataFrame,
    score_field: str,
    untouchable_player_ids: tuple[str, ...] = (),
    league: Mapping[str, Any] | None = None,
    rosters: list[dict] | None = None,
    team_profiles: Mapping[str, Any] | None = None,
    trade_ideas_allowed: bool = True,
) -> list[dict[str, Any]]:
    """The subset of one league's "Next Move" briefing worth pushing about.

    `trade_ideas_allowed=False` (the protected-player read failed) sends no
    trade alert: the list of players the person will not trade is unknown, so
    no trade idea is generated at all.

    `team_profiles` is the shared league team profile (partner trade habits)
    the sweep prefetches once per league per run; None reads tendency neutral.

    `league` / `rosters` let the sweep pass the per-run cached league payload
    and rosters (one fetch per league per run however many users share it);
    omitted, they are fetched here.

    `untouchable_player_ids` is the caller's GM Targets untouchable list for
    this exact (user, league) — see fetch_gm_targets_untouchable_ids. This
    sweep never precomputes its own `trade_idea_records` (no live request
    context to share one with), so it relies on
    dashboard_engine.compose_next_move_briefing's own fallback trade-idea
    generation — threading the list through to that fallback is what makes
    this sweep's trade tile honor the same "never send this player away"
    guarantee the Dashboard/mobile API/Portfolio surfaces already do for the
    identical recommendation.
    """

    if league is None:
        league = sleeper.get_league(league_id)
    if not league:
        return []
    league_settings = league_value_settings.detect_league_value_settings_from_payload(league)
    if rosters is None:
        rosters = sleeper.get_rosters(league_id)
    my_roster = resolve_roster_for_sleeper_user(rosters, sleeper_user_id)
    if my_roster is None:
        return []
    roster_player_ids = {str(pid) for pid in (my_roster.get("players") or [])}
    if not roster_player_ids:
        return []
    all_rostered_player_ids: set[str] = set()
    for roster in rosters:
        all_rostered_player_ids.update(str(pid) for pid in (roster.get("players") or []))

    # Trade-idea alerts are graded and ranked under the team's posture too
    # (modules.trade_posture): the auto classification from the shared cached
    # rankings row. The sweep has no per-user Team Situation read, so a
    # declared stance is not applied here (the Dashboard/Trade Hub apply it).
    from modules import trade_hub_engine

    try:
        team_strategy = trade_hub_engine.roster_posture(
            league_id=league_id,
            roster=my_roster,
            lens=league_value_settings.default_lens_for_league(league),
            players_db_path=PLAYERS_DB_PATH,
        )["key"]
    except Exception:
        team_strategy = "retool"
    briefing = dashboard_engine.compose_next_move_briefing(
        league_id=league_id,
        roster_id=str(my_roster.get("roster_id") or ""),
        players_df=players_df,
        roster_player_ids=roster_player_ids,
        all_rostered_player_ids=all_rostered_player_ids,
        league_settings=league_settings,
        score_field=score_field,
        rosters=rosters,
        league=league,
        untouchable_player_ids=untouchable_player_ids,
        team_strategy=team_strategy,
        team_profiles=team_profiles,
        **({} if trade_ideas_allowed else {"trade_idea_records": []}),
    )
    league_name = _safe_text(league.get("name"), "Your league")
    # Push-safety (#1493): no league/team/manager names in push text. A trade
    # headline must never name the partner; scrub any known team name.
    private_names: set[str] = set()
    for roster in rosters:
        meta = roster.get("metadata") if isinstance(roster.get("metadata"), Mapping) else {}
        private_names.add(_safe_text(meta.get("team_name")))
    if league_name != "Your league":
        private_names.add(league_name)
    items: list[dict[str, Any]] = []
    for item in briefing.items:
        if item.category not in PUSH_CATEGORIES or not item.recommendation_id:
            continue
        # Nothing processes between seasons, so a "grab this free agent" push
        # in February is noise. The same advice stays visible on the page.
        if item.destination == "waivers" and not league_calendar.is_in_season(league):
            continue
        item_names = set(private_names)
        presentation = getattr(item, "presentation", None)
        if isinstance(presentation, Mapping):
            item_names.add(_safe_text(presentation.get("partner_team_name")))
        item_names.discard("")
        item_names.discard("Trade partner")
        headline_text = item.headline
        if any(name.casefold() in headline_text.casefold() for name in item_names):
            headline_text = "A trade idea is ready to review"
        push_item: dict[str, Any] = {
            "league_id": league_id,
            "league_name": league_name,
            "category": item.category,
            "headline": headline_text,
            "recommendation_id": item.recommendation_id,
        }
        # route_player_id/_name already exist on DailyBriefingItem for the
        # Dashboard's own player-tap-through (modules/daily_gm_briefing.py,
        # built for the Dashboard injury-tap-through feature) — carry them
        # into the push payload so a tap can deep-link straight to that
        # player instead of always landing on the league hub.
        if item.route_player_id:
            push_item["player_id"] = item.route_player_id
            push_item["player_name"] = item.route_player_name
        items.append(push_item)
    return items


def recap_push_item(league_id: str, league: Mapping[str, Any]) -> dict[str, Any] | None:
    """A "Week N recap is ready" push item — same completed-week detection
    the mobile Recap screen already uses (modules.league_recaps), so a push
    only fires once the exact same data that screen would show is ready."""

    _, _, max_history_week = league_recaps.league_history_window(league)
    matchup_rows = league_recaps.build_matchup_history_rows(
        league_id, max_history_week, fetch_matchups=sleeper.get_matchups
    )
    week = league_recaps.completed_recap_week(league, matchup_rows)
    if week <= 0:
        return None
    return {
        "league_id": league_id,
        "league_name": _safe_text(league.get("name"), "Your league"),
        "category": "recap",
        "headline": f"Week {week} recap is ready",
        "recommendation_id": f"recap:{league_id}:{week}",
    }


# Weekly roundup: Tuesday 9:00 ET through Thursday (games are final by Tuesday;
# after that a new week's slate is close and the item is stale).
ROUNDUP_START_HOUR_ET = 9
ROUNDUP_WEEKDAYS_ET = (1, 2, 3)  # Tue, Wed, Thu


def roundup_window_open(now: datetime) -> bool:
    et = now.astimezone(_resolve_tzinfo(_ET))
    if et.weekday() not in ROUNDUP_WEEKDAYS_ET:
        return False
    return not (et.weekday() == ROUNDUP_WEEKDAYS_ET[0] and et.hour < ROUNDUP_START_HOUR_ET)


def roundup_enabled(preferences: dict[str, dict[str, bool]], user_id: str) -> bool:
    """Gate the (comparatively expensive) roundup build on the user's toggle."""

    return push_item_allowed(preferences, user_id=user_id, category="weekly_roundup")


def weekly_roundup_push_item(
    *,
    league_id: str,
    league_name: str,
    league: Mapping[str, Any],
    my_roster: Mapping[str, Any],
    now: datetime,
    is_already_sent: Any = None,
    build: Any = None,
) -> dict[str, Any] | None:
    """"Your week N roundup is ready: you left X pts on the bench..." once per
    league/week (dedup id ``weekly_roundup:{league}:{week}``).

    Fires from Tuesday 9:00 ET (see roundup_window_open) and only for a week
    League Recaps itself calls complete, so the push never beats the page.
    ``is_already_sent(recommendation_id)`` is checked BEFORE the roundup is
    computed, so Tue-Thu sweeps only pay for it once per league per week.
    """

    if not roundup_window_open(now) or not league_calendar.is_in_season(league):
        return None
    completed = weekly_roundup.completed_week(league, league_id)
    week = completed[0]
    if week <= 0:
        return None
    recommendation_id = f"weekly_roundup:{league_id}:{week}"
    if is_already_sent is not None and is_already_sent(recommendation_id):
        return None
    built = (build or weekly_roundup.build_for_league)(league_id, league, my_roster, week=week, completed=completed)
    roundup = built.get("roundup")
    if not roundup:
        return None
    return {
        "league_id": league_id,
        "league_name": league_name,
        "category": "weekly_roundup",
        "headline": weekly_roundup.push_headline(roundup),
        "recommendation_id": recommendation_id,
        "week": week,
    }


def _injury_push_detail(
    *,
    player_id: str,
    body_part: str,
    non_physical: bool,
    starter_ids: set[str] | None,
    other_slot_ids: set[str] | None,
) -> str:
    """Extra expanded-alert lines, built only from data already in the sweep."""

    lines: list[str] = []
    # The headline already names the body part or non-physical reason; only add the
    # injury line when the source carries more than that (e.g. "Knee - ACL").
    _, _, rest = body_part.partition(" - ")
    if not non_physical and rest.strip():
        lines.append(f"Injury: {body_part.partition(' - ')[0].strip().casefold()} ({rest.strip()})")
    if starter_ids and player_id not in (other_slot_ids or set()):
        lines.append("In your starting lineup." if player_id in starter_ids else "On your bench.")
    return "\n".join(lines)


def injury_status_push_items(
    *,
    league_id: str,
    league_name: str,
    roster_player_ids: set[str],
    players_df: pd.DataFrame,
    starter_ids: set[str] | None = None,
    other_slot_ids: set[str] | None = None,
) -> list[dict[str, Any]]:
    """Push items for roster players carrying a real availability-risk status.

    Items may carry an optional ``detail`` (extra lines shown when the alert is
    expanded); ``headline`` is unchanged. ``starter_ids`` is the roster's current
    starters (None when unknown, e.g. off-season) and ``other_slot_ids`` holds
    IR/taxi players, who are neither starters nor bench.

    Reuses the exact same Out/Doubtful/IR/etc. classification the Alerts
    feed uses (modules.injury_status.is_unavailable) —
    "Questionable" is deliberately excluded (too common to be push-worthy;
    it stays visible in-app via Alerts, same as today). No history is
    stored: recommendation_id is keyed on (player, status), so the durable
    push_notification_log dedup already used everywhere else in this sweep
    naturally re-fires only when the status text actually changes, and
    naturally never re-fires for an unchanged status. The first sweep after
    this ships will push once for anyone already carrying a risk status —
    a one-time, bounded backfill, not a recurring spam source.
    """

    if not roster_player_ids or players_df is None or players_df.empty:
        return []
    if "player_id" not in players_df.columns or not ({"injury_status", "status"} & set(players_df.columns)):
        return []

    rows = players_df[players_df["player_id"].astype(str).isin(roster_player_ids)]
    items: list[dict[str, Any]] = []
    for _, row in rows.iterrows():
        # Sleeper's roster ``status`` ("Injured Reserve") can be set while ``injury_status`` is blank; the in-app Alerts feed reads both, so the push does too.
        roster_status = _safe_text(row.get("status"))
        status_raw = _safe_text(row.get("injury_status"))
        if not injury_table.is_unavailable(roster_status, status_raw):
            continue
        status_raw = status_raw or roster_status
        status_norm = status_raw.strip().casefold()
        player_id = _safe_text(row.get("player_id"))
        name = _safe_text(row.get("name"), "A player on your roster")
        if not player_id:
            continue
        body_part = _safe_text(row.get("injury_body_part"))
        # Non-physical absences (personal, coach's decision) are not injuries: say why, and
        # title the push "Availability Update". The dedup id below stays status-only.
        non_physical = bool(injury_table.non_physical_reason(body_part))
        item_extra = {"title": NON_PHYSICAL_PUSH_TITLE} if non_physical else {}
        detail = _injury_push_detail(
            player_id=player_id,
            body_part=body_part,
            non_physical=non_physical,
            starter_ids=starter_ids,
            other_slot_ids=other_slot_ids,
        )
        if detail:
            item_extra["detail"] = detail
        items.append(
            {
                "league_id": league_id,
                "league_name": league_name,
                "category": "injury",
                "headline": f"{name} is now {injury_table.reason_label(status_raw, body_part)}",
                "recommendation_id": f"injury:{player_id}:{status_norm}",
                # player_id/name are already in scope for this row — carry
                # them along so a tap can deep-link to this exact player
                # instead of only the league hub.
                "player_id": player_id,
                "player_name": name,
                **item_extra,
            }
        )
    return items


def injury_availability(roster_player_ids: set[str], players_df: pd.DataFrame) -> list[tuple[str, bool]]:
    """(player_id, is_healthy) for roster players present in the player table."""

    if not roster_player_ids or players_df is None or players_df.empty or "player_id" not in players_df.columns:
        return []
    rows = players_df[players_df["player_id"].astype(str).isin(roster_player_ids)]
    out: list[tuple[str, bool]] = []
    for _, row in rows.iterrows():
        pid = _safe_text(row.get("player_id"))
        if not pid:
            continue
        out.append((pid, not injury_table.is_unavailable(_safe_text(row.get("status")), _safe_text(row.get("injury_status")))))
    return out


_EMPTY_SLOT_IDS = frozenset({"", "0", "none", "null"})


def _parse_dt(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    try:
        parsed = datetime.fromisoformat(str(value))
    except (TypeError, ValueError):
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def lineup_lock_push_items(
    *,
    league_id: str,
    league_name: str,
    league: Mapping[str, Any],
    my_roster: Mapping[str, Any],
    players_df: pd.DataFrame,
    games: pd.DataFrame | None,
    now: datetime,
    bracket_status: str | None = None,
    season_over: bool = False,
) -> list[dict[str, Any]]:
    """Lineup-lock reminders for one league, from real data only.

    A roster the real playoff bracket has eliminated (``modules.playoff_bracket``, "eliminated") has no game left to set a
    lineup for, so it gets none; an unknown status changes nothing.

    Flags (a) a starter carrying an unavailable status (Out/IR/...) whose own
    game kicks off inside LINEUP_LOCK_WINDOW and has not started, and (b) an
    empty slot, a starter no longer on the roster, or a starter on bye, when
    the next NFL kickoff of the week is inside the window. Returns [] (never
    a guess) for off-season / best-ball leagues, a missing starters list, or
    a missing schedule.
    """

    if games is None or not league_calendar.is_in_season(league) or league_calendar.is_best_ball(league):
        return []
    if bracket_status == playoff_bracket.ELIMINATED or season_over:  # out, or the final is decided / the bracket's weeks are past (the champion too)
        return []
    week = league_calendar.current_league_week(league)
    try:
        season = int(league.get("season"))
    except (TypeError, ValueError):
        return []
    starters = my_roster.get("starters")
    if not week or not isinstance(starters, list) or not starters:
        return []
    roster_ids = {str(pid) for pid in (my_roster.get("players") or [])}
    horizon = now + LINEUP_LOCK_WINDOW

    def in_window(kickoff: datetime | None) -> bool:
        return kickoff is not None and now < kickoff <= horizon

    players_by_id: dict[str, Any] = {}
    if players_df is not None and not players_df.empty and "player_id" in players_df.columns:
        wanted = {str(pid) for pid in starters if pid is not None}
        for _, row in players_df[players_df["player_id"].astype(str).isin(wanted)].iterrows():
            players_by_id[str(row.get("player_id"))] = row

    items: list[dict[str, Any]] = []
    bad_slots = 0
    for raw in starters:
        pid = _safe_text(raw)
        if pid.casefold() in _EMPTY_SLOT_IDS or (roster_ids and pid not in roster_ids):
            bad_slots += 1
            continue
        row = players_by_id.get(pid)
        if row is None:
            continue
        team = _safe_text(row.get("team"))
        if not team:
            bad_slots += 1  # a released starter (no NFL team) scores zero
            continue
        game = nfl_schedule.team_matchup_for_week(team, week, season, games=games)
        # team_matchup_for_week returns an explicit bye row (``bye`` True, no kickoff), never None, for a bye week; None
        # only means the schedule has nothing for this team, which is not a signal.
        if game is None:
            continue
        if game.get("bye"):
            bad_slots += 1  # a bye-week starter scores zero
            continue
        roster_status = _safe_text(row.get("status"))
        status_raw = _safe_text(row.get("injury_status"))
        unavailable = injury_table.is_unavailable(roster_status, status_raw)
        status_raw = status_raw or roster_status
        status_norm = status_raw.casefold()
        if unavailable and in_window(
            _parse_dt(game.get("kickoff_at"))
        ):
            name = _safe_text(row.get("name"), "A starter")
            items.append(
                {
                    "league_id": league_id,
                    "league_name": league_name,
                    "category": "lineup_lock",
                    "headline": f"{name} is {status_raw} and still in your lineup. Kickoff is soon.",
                    "recommendation_id": f"lineup_lock:{league_id}:{week}:out:{pid}:{status_norm}",
                    # Useless once the game has kicked off: never send stale.
                    "expires_at": _parse_dt(game.get("kickoff_at")).isoformat(),
                }
            )
    if bad_slots:
        upcoming = [k for k in nfl_schedule.week_kickoffs(season, week, games=games) if k > now]
        next_kickoff = upcoming[0] if upcoming else None
        if in_window(next_kickoff):
            day = next_kickoff.astimezone(_resolve_tzinfo(_ET)).date().isoformat()
            plural = "s" if bad_slots > 1 else ""
            items.append(
                {
                    "league_id": league_id,
                    "league_name": league_name,
                    "category": "lineup_lock",
                    "headline": f"You have {bad_slots} empty or invalid starter slot{plural}. Kickoff is soon.",
                    "recommendation_id": f"lineup_lock:{league_id}:{week}:slots:{day}",
                    "expires_at": next_kickoff.isoformat(),
                }
            )
    return items


def waiver_reminder_push_item(
    *,
    league_id: str,
    league_name: str,
    league: Mapping[str, Any],
    my_roster: Mapping[str, Any],
    rosters: list[Mapping[str, Any]],
    players_df: pd.DataFrame,
    score_field: str,
    now: datetime,
    standing: Mapping[str, Any] | None = None,
) -> dict[str, Any] | None:
    """A waiver reminder only when both signals are real; otherwise None.

    1. Timing: the league has a known waiver system, is in season, is not
       daily-waiver, and tomorrow (America/New_York) is its
       settings.waiver_day_of_week (assumed Monday=0, matching Sleeper's
       Wednesday default of 2; UNVERIFIED: docs.sleeper.com does not document
       this field, checked 2026-10-24. Keep the mapping in one place here
       and re-check against a real league's UI day if it is ever in doubt). Sleeper does not expose the processing
       time of day, so the reminder goes out from midday the day BEFORE,
       never claiming an exact deadline. FAAB leagues with no budget left
       are skipped.
    2. Need: the same need-fit check the Dashboard waiver tile uses
       (select_top_waiver_opportunity flags priority_need_fit /
       injury_replacement_fit), recomputed only on the one eligible day.
    """

    if not league_calendar.is_in_season(league):
        return None
    if playoff_bracket.waiver_push_quiet(league, standing):  # a redraft team that is out, or whose season is over (dynasty keeps these)
        return None
    settings = league.get("settings") if isinstance(league.get("settings"), Mapping) else {}
    mode = faab.sleeper_waiver_mode(league)
    if mode == faab.WAIVER_MODE_UNKNOWN or settings.get("daily_waivers"):
        return None
    try:
        waiver_day = int(settings.get("waiver_day_of_week"))
    except (TypeError, ValueError):
        return None
    if not 0 <= waiver_day <= 6:
        return None
    local = now.astimezone(_resolve_tzinfo(_ET))
    if local.weekday() != (waiver_day - 1) % 7 or local.hour < WAIVER_REMINDER_START_HOUR_ET:
        return None
    if mode == faab.WAIVER_MODE_FAAB:
        try:
            total = int(settings.get("waiver_budget"))
            used = int((my_roster.get("settings") or {}).get("waiver_budget_used"))
        except (TypeError, ValueError):
            return None
        if total - used <= 0:
            return None
    roster_ids = {str(pid) for pid in (my_roster.get("players") or [])}
    if not roster_ids or players_df is None or players_df.empty:
        return None
    all_rostered: set[str] = set()
    for roster in rosters or ():
        all_rostered.update(str(pid) for pid in (roster.get("players") or []))
    league_settings = league_value_settings.detect_league_value_settings_from_payload(league)
    roster_df = players_df[players_df["player_id"].astype(str).isin(roster_ids)].copy()
    league_needs = roster_value_model.league_needs(
        valued=players_df, rosters=rosters or [], league=league, settings=league_settings, score_field=score_field
    )
    assessment = dashboard_engine.build_team_needs_assessment(
        league_needs.for_roster(my_roster.get("roster_id")), status=league_needs.status
    )
    # True needs only: this alert says "a clear need".
    needed = dashboard_engine.get_needed_positions(assessment, include_fallback=False)
    if not needed:
        return None
    free_agents = players_df[~players_df["player_id"].astype(str).isin(all_rostered)]
    top = dashboard_engine.select_top_waiver_opportunity(
        free_agents, roster_df, league_settings, score_field, needed_positions=needed,
        league=league, rosters=rosters, roster_id=my_roster.get("roster_id"), valued=players_df,
    )
    if top is None or getattr(top, "empty", True):
        return None
    if not (bool(top.get("priority_need_fit")) or bool(top.get("injury_replacement_fit"))):
        return None
    position = _safe_text(top.get("position"))
    where = f" at {position}" if position else ""
    return {
        "league_id": league_id,
        "league_name": league_name,
        "category": "waiver_reminder",
        "headline": f"Waivers process soon and you have a clear need{where}. Check the best available add.",
        "recommendation_id": f"waiver_reminder:{league_id}:{(local.date() + timedelta(days=1)).isoformat()}",
    }


def waiver_steal_push_item(
    *,
    league_id: str,
    league_name: str,
    league: Mapping[str, Any],
    my_roster: Mapping[str, Any],
    rosters: list[Mapping[str, Any]],
    players_df: pd.DataFrame,
    score_field: str,
    now: datetime,
    standing: Mapping[str, Any] | None = None,
) -> dict[str, Any] | None:
    """"A starter-level free agent can be added right now" (no claim, no bid), else None.

    Real signals only: the player must be ``free_agent_now`` by
    ``modules.acquisition_status`` (Sleeper rules, not on waivers, game not
    kicked off) and the shared ranker must flag him ``steal_available``
    (fills a lineup need or is a bigger upgrade, with a game still ahead this
    week). Throttling is the sweep's own: one send per player per week via the
    ``recommendation_id``, the user's "Waiver reminders" toggle, quiet hours
    and the daily / weekly caps."""

    if not league_calendar.is_in_season(league):
        return None
    if playoff_bracket.waiver_push_quiet(league, standing):
        return None
    roster_ids = {str(pid) for pid in (my_roster.get("players") or [])}
    if not roster_ids or players_df is None or players_df.empty:
        return None
    try:
        week = int((league.get("settings") or {}).get("leg") or 0)
    except (TypeError, ValueError):
        return None
    if week <= 0:
        return None
    all_rostered: set[str] = set()
    for roster in rosters or ():
        all_rostered.update(str(pid) for pid in (roster.get("players") or []))
    free_agents = players_df[~players_df["player_id"].astype(str).isin(all_rostered)]
    if free_agents.empty:
        return None
    free_agents = acquisition_status.annotate_league_wire(
        free_agents, league_id, league, current_week=week, season=sleeper.default_player_stats_season(), now=now
    )
    free_agents = free_agents[free_agents["acquisition"] == acquisition_status.FREE_AGENT_NOW]
    if free_agents.empty:
        return None
    league_settings = league_value_settings.detect_league_value_settings_from_payload(league)
    roster_df = players_df[players_df["player_id"].astype(str).isin(roster_ids)].copy()
    league_needs = roster_value_model.league_needs(
        valued=players_df, rosters=rosters or [], league=league, settings=league_settings, score_field=score_field
    )
    assessment = dashboard_engine.build_team_needs_assessment(
        league_needs.for_roster(my_roster.get("roster_id")), status=league_needs.status
    )
    needed = dashboard_engine.get_needed_positions(assessment, include_fallback=False)
    if not needed:
        return None
    top = dashboard_engine.select_top_waiver_opportunity(
        free_agents, roster_df, league_settings, score_field, needed_positions=needed,
        league=league, rosters=rosters, roster_id=my_roster.get("roster_id"), valued=players_df,
    )
    if top is None or getattr(top, "empty", True) or not bool(top.get("steal_available")):
        return None
    name = _safe_text(top.get("name")) or "A free agent"
    position = _safe_text(top.get("position"))
    where = f" at {position}" if position else ""
    return {
        "league_id": league_id,
        "league_name": league_name,
        "category": "waiver_steal",
        "headline": f"{name} is a free agent right now and fits your need{where}. Add him before his game starts, no bid needed.",
        "player_id": _safe_text(top.get("player_id")),
        "recommendation_id": f"waiver_steal:{league_id}:{week}:{_safe_text(top.get('player_id'))}",
    }


def trade_deadline_push_item(
    *,
    league_id: str,
    league_name: str,
    league: Mapping[str, Any],
) -> dict[str, Any] | None:
    """A trade-deadline countdown push, only from the league's real deadline week.

    Fires when the in-season league is 2 / 1 / 0 weeks from its Sleeper
    ``trade_deadline`` week (modules.league_calendar.weeks_to_deadline). No
    deadline, offseason, or a passed deadline yields None, so nothing is sent
    once trades are closed. The recommendation_id carries the tier, so each
    tier dedups against push_notification_log and sends once per league.
    """

    weeks_left = league_calendar.weeks_to_deadline(league)
    deadline = league_calendar.trade_deadline_week(league)
    if deadline is None or weeks_left not in TRADE_DEADLINE_PUSH_WEEKS_LEFT:
        return None
    return {
        "league_id": league_id,
        "league_name": league_name,
        "category": "trade_deadline",
        "headline": TRADE_DEADLINE_PUSH_COPY[weeks_left],
        "recommendation_id": f"trade_deadline:{league_id}:{deadline}:{weeks_left}",
    }


# --- sweep scheduling: sharding, fairness, time budget ----------------------
DEFAULT_SWEEP_TIME_BUDGET_SECONDS = 1500  # leave headroom inside the 30 min cadence
SWEEP_SLOT_SECONDS = 1800


def load_sweep_shard(*, environ: dict | None = None, secrets: Any = None) -> tuple[int, int]:
    """(shard_count, shard_index) from PUSH_SWEEP_SHARDS / PUSH_SWEEP_SHARD_INDEX.

    Default 1/0 = one process handles every user (the historical behavior).
    Run N workers with the same PUSH_SWEEP_SHARDS and distinct indexes to split
    the user base; assignment is a stable hash of user_id so a user is always
    handled by the same shard.
    """

    def _int(key: str, default: int) -> int:
        try:
            return int(str(app_config.config_value(key, environ=environ, secrets=secrets)).strip())
        except (TypeError, ValueError):
            return default

    shards = _int("PUSH_SWEEP_SHARDS", 1)
    index = _int("PUSH_SWEEP_SHARD_INDEX", 0)
    if not 1 <= shards <= 64 or not 0 <= index < shards:
        return 1, 0
    return shards, index


def load_sweep_time_budget(*, environ: dict | None = None, secrets: Any = None) -> float:
    """Wall-clock seconds one sweep may spend walking users (0 disables)."""

    raw = app_config.config_value("PUSH_SWEEP_TIME_BUDGET_SECONDS", environ=environ, secrets=secrets)
    try:
        value = float(str(raw).strip())
    except (TypeError, ValueError):
        return float(DEFAULT_SWEEP_TIME_BUDGET_SECONDS)
    return value if value >= 0 else float(DEFAULT_SWEEP_TIME_BUDGET_SECONDS)


def _hash_int(text: str) -> int:
    return int(hashlib.sha1(text.encode("utf-8")).hexdigest()[:12], 16)


def user_shard(user_id: str, shards: int) -> int:
    return _hash_int(user_id) % shards if shards > 1 else 0


def sweep_user_order(user_ids: list[str], now: datetime) -> list[str]:
    """Pseudo-random per 30-minute slot, so when a time budget cuts a run short
    the users left unvisited are different every run (nobody is starved)."""

    slot = int(now.timestamp() // SWEEP_SLOT_SECONDS)
    return sorted(user_ids, key=lambda uid: _hash_int(f"{slot}:{uid}"))


def _local_hour(tz_name: str, now: datetime) -> int:
    return now.astimezone(_resolve_tzinfo(tz_name)).hour


@contextmanager
def _pinned_league_snapshot(league_id: str, payload: Mapping[str, Any], rosters: list[dict]):
    """For the duration of one team-profile build, answer ``sleeper.get_league`` /
    ``get_rosters`` for ``league_id`` from the sweep's already-fetched snapshot, so
    the prefetch costs no extra Sleeper reads. Other leagues pass through. The
    sweep is single-threaded; the originals are always restored."""

    original_league, original_rosters = sleeper.get_league, sleeper.get_rosters

    def get_league(lid):
        return payload if str(lid) == league_id else original_league(lid)

    def get_rosters(lid):
        return rosters if str(lid) == league_id else original_rosters(lid)

    sleeper.get_league, sleeper.get_rosters = get_league, get_rosters
    try:
        yield
    finally:
        sleeper.get_league, sleeper.get_rosters = original_league, original_rosters


def league_team_profiles_for_sweep(
    league_id: str, lens: str, payload: Mapping[str, Any], rosters: list[dict] | None
) -> Mapping[str, Any] | None:
    """The league team profile for the dashboard direct path (flag
    ``DYNASTYGM_PARTNER_CONTEXT_DASHBOARD_V1``), built from the snapshot the sweep
    already holds. None when the flag is off, the snapshot is incomplete, or the
    build fails: the briefing then reads tendency neutral exactly as before."""

    if not payload or not rosters or not partner_context.surface_enabled(partner_context.DASHBOARD_ENV_KEY):
        return None
    try:
        with _pinned_league_snapshot(league_id, payload, rosters):
            return partner_context.team_profiles_for_surface(
                partner_context.DASHBOARD_ENV_KEY, league_id=league_id, lens=lens, players_db_path=PLAYERS_DB_PATH
            )
    except Exception:
        return None


def run_push_trigger_sweep(*, environ: dict | None = None, secrets: Any = None) -> dict[str, Any]:
    """One sweep: check every registered account's leagues, push what's new.

    Pipeline per user: detectors build candidate items -> category toggles ->
    dedupe against push_notification_log -> modules.notification_decider
    (staleness, roster relevance, per-league mute, digest, quiet hours, cap)
    -> one batched Expo push -> log (+ notification_events when enabled).

    Scale: users can be sharded (PUSH_SWEEP_SHARDS/INDEX) and the run has a
    wall-clock budget (PUSH_SWEEP_TIME_BUDGET_SECONDS); league payloads and
    rosters are fetched once per league per run (through the shared Sleeper
    cache) however many users share the league.

    Never raises — a bad league or account is logged into `errors` and
    skipped so one failure can't abort the whole sweep.
    """

    config = load_push_trigger_config(environ=environ, secrets=secrets)
    weekly_cap = load_weekly_push_cap(environ=environ, secrets=secrets)
    daily_cap = load_daily_push_cap(environ=environ, secrets=secrets)
    shards, shard_index = load_sweep_shard(environ=environ, secrets=secrets)
    time_budget = load_sweep_time_budget(environ=environ, secrets=secrets)
    events_on = notification_events.events_enabled(environ=environ, secrets=secrets)
    started = time.monotonic()
    stats: dict[str, Any] = {
        "ok": True,
        "configured": config.configured,
        "accounts_checked": 0,
        "leagues_checked": 0,
        "pushes_sent": 0,
        "held_quiet_hours": 0,
        "held_digest": 0,
        "capped": 0,
        "suppressed": {},
        "skipped_budget": 0,
        "shard": f"{shard_index}/{shards}",
        "errors": [],
    }
    if not config.configured:
        stats["ok"] = False
        stats["errors"].append("Supabase service-role is not configured.")
        return stats

    recipients = fetch_push_recipients(config)
    # Browser subscriptions count as recipients too (a person with no phone app still gets alerts); {} when web push is off.
    web_subscriptions = fetch_web_push_subscriptions(config)
    for web_user in web_subscriptions:
        recipients.setdefault(web_user, [])
    if shards > 1:
        recipients = {uid: toks for uid, toks in recipients.items() if user_shard(uid, shards) == shard_index}
    if not recipients:
        return stats

    usernames = fetch_sleeper_usernames(config, list(recipients.keys()))
    archived_leagues = fetch_archived_league_ids(config, list(recipients.keys()))
    # Each person's own answers to "Check your league settings" (their league type changes the lens this sweep values on)
    # come out of the same read as their notification settings.
    fetched_settings = fetch_push_settings(config, list(recipients.keys()))
    answers_by_user = answers_from_last_settings_read()
    if fetched_settings is None:
        # Fail closed: without readable opt-outs, send nothing this run.
        stats["ok"] = False
        stats["errors"].append("Push preferences could not be read; sent nothing this run.")
        return stats
    preferences, user_notification_prefs = fetched_settings
    # Sim week-ready is opt-in: only users who switched it on are even looked up.
    sim_opt_in = [uid for uid in recipients if push_item_allowed(preferences, user_id=uid, category="sim_week_ready")]
    sim_week_items = fetch_sim_week_items(config, sim_opt_in) if sim_opt_in else {}
    # Basketball alerts share that opt-in; the fetch is a no-op unless BASKETBALL_ENABLED is on.
    basketball_items = fetch_basketball_items(config, sim_opt_in, environ=environ) if sim_opt_in else {}
    timezones = fetch_push_timezones(config)
    gm_stance_leagues = fetch_gm_stance_leagues(config, list(recipients.keys()))
    gm_untouchable_ids = fetch_gm_targets_untouchable_ids(config, list(recipients.keys()))
    players_cache: dict[str, tuple[pd.DataFrame, str]] = {}
    games_holder: dict[str, pd.DataFrame | None] = {}
    # Per-run league cache: friends share leagues, and every detector needs the
    # same payload + rosters, so each is fetched once per league per run.
    # Keyed by league and by the answering person's answers (empty for nearly everyone), so one person's answers never reach
    # another person who shares the league.
    league_cache: dict[tuple[str, str], tuple[dict[str, Any], list[dict] | None, str]] = {}
    # Per-run team profiles, one build per (league, lens, answers) however many users share it.
    profile_cache: dict[tuple[str, str, str], Mapping[str, Any] | None] = {}

    def league_snapshot(
        league_id: str, answers: Mapping[str, Any] | None = None
    ) -> tuple[dict[str, Any], list[dict] | None, str]:
        cache_key = (league_id, league_settings_check.signature(answers))
        if cache_key not in league_cache:
            payload: dict[str, Any] = {}
            rosters: list[dict] | None = None
            problems: list[str] = []
            try:
                with league_settings_check.bound_answers({league_id: answers} if answers else None):
                    payload = sleeper.get_league(league_id) or {}
            except Exception as exc:
                problems.append(f"league fetch failed ({exc})")
            try:
                rosters = sleeper.get_rosters(league_id)
            except Exception as exc:
                problems.append(f"roster fetch failed ({exc})")
            league_cache[cache_key] = (payload, rosters, "; ".join(problems))
        return league_cache[cache_key]

    order = sweep_user_order(list(recipients.keys()), _utcnow())
    for position, user_id in enumerate(order):
        if time_budget and time.monotonic() - started > time_budget:
            # Out of time: the rest are picked up by the next run (their items
            # are re-derived, nothing was logged, so nothing is lost).
            stats["skipped_budget"] = len(order) - position
            break
        tokens = recipients[user_id]
        stats["accounts_checked"] += 1
        user_prefs = user_notification_prefs.get(user_id) or notification_prefs.default_prefs()
        sleeper_username = usernames.get(user_id, "")
        sleeper_user_id = ""
        leagues: list = []
        if sleeper_username:
            try:
                sleeper_user_id = sleeper_leagues.resolve_sleeper_user_id(sleeper_username)
            except Exception as exc:
                stats["errors"].append(f"{user_id}: sleeper lookup failed ({exc})")
                continue
        if sleeper_user_id:
            try:
                leagues = sleeper_leagues.get_user_leagues(sleeper_username)
            except Exception as exc:
                stats["errors"].append(f"{user_id}: league lookup failed ({exc})")
                continue
        elif not (basketball_items.get(user_id) or sim_week_items.get(user_id)):
            # No Sleeper account and no league-free (Fantasy Sim / basketball) item: nothing to push.
            continue

        candidates: list[dict[str, Any]] = []
        roster_ids_by_league: dict[str, set[str]] = {}
        healthy_roster_ids: set[str] = set()
        unavailable_roster_ids: set[str] = set()
        for league in leagues:
            league_id = _safe_text(league.get("league_id"))
            if not league_id:
                continue
            # An archived league is paused entirely (until restored), by
            # archived_at, never by rewriting the user's own mute prefs.
            if league_id in archived_leagues.get(user_id, ()):
                continue
            # A fully muted league needs no detector work at all.
            if (user_prefs.get("league_overrides") or {}).get(league_id) == "mute":
                continue
            # Each league is valued on ITS lens (redraft -> Non-Dynasty), the
            # same one server-side decision the app and web open on.
            league_answers = (answers_by_user.get(user_id) or {}).get(league_id) or {}
            league_lens = league_value_settings.default_lens_for_league(
                league_settings_check.apply_answers(league, league_answers) if league_answers else league
            )
            if league_lens not in players_cache:
                players_cache[league_lens] = load_valued_players(league_lens, None)
            players_df, score_field = players_cache[league_lens]
            if players_df.empty:
                continue
            stats["leagues_checked"] += 1
            league_payload, league_rosters, snapshot_problem = league_snapshot(league_id, league_answers)
            if snapshot_problem:
                stats["errors"].append(f"{user_id}/{league_id}: {snapshot_problem}")
            profile_key = (league_id, league_lens, league_settings_check.signature(league_answers))
            if profile_key not in profile_cache:
                with league_settings_check.bound_answers({league_id: league_answers} if league_answers else None):
                    profile_cache[profile_key] = league_team_profiles_for_sweep(
                        league_id, league_lens, league_payload, league_rosters
                    )
            try:
                with league_settings_check.bound_answers({league_id: league_answers} if league_answers else None):
                    push_items = league_briefing_push_items(
                        league_id=league_id,
                        sleeper_user_id=sleeper_user_id,
                        players_df=players_df,
                        score_field=score_field,
                        untouchable_player_ids=tuple(
                            sorted((gm_untouchable_ids or {}).get(user_id, {}).get(league_id, ()))
                        ),
                        trade_ideas_allowed=gm_untouchable_ids is not None,
                        league=league_payload,
                        rosters=league_rosters,
                        team_profiles=profile_cache[profile_key],
                    )
            except Exception as exc:
                stats["errors"].append(f"{user_id}/{league_id}: briefing failed ({exc})")
                continue
            league_name = _safe_text(league_payload.get("name"), "Your league")
            my_roster = (
                resolve_roster_for_sleeper_user(league_rosters, sleeper_user_id) if league_rosters is not None else None
            )

            if league_payload:
                try:
                    recap_item = recap_push_item(league_id, league_payload)
                    if recap_item:
                        push_items.append(recap_item)
                except Exception as exc:
                    stats["errors"].append(f"{user_id}/{league_id}: recap check failed ({exc})")

            if my_roster is not None:
                roster_player_ids = {str(pid) for pid in (my_roster.get("players") or [])}
                roster_ids_by_league[league_id] = roster_player_ids
                try:
                    for _pid, _healthy in injury_availability(roster_player_ids, players_df):
                        (healthy_roster_ids if _healthy else unavailable_roster_ids).add(_pid)
                except Exception as exc:
                    stats["errors"].append(f"{user_id}/{league_id}: injury availability failed ({exc})")
                try:
                    _starters = {str(p) for p in (my_roster.get("starters") or []) if p and str(p) != "0"}
                    _other_slots = {
                        str(p) for key in ("reserve", "taxi") for p in (my_roster.get(key) or []) if p
                    }
                    push_items.extend(
                        injury_status_push_items(
                            league_id=league_id,
                            league_name=league_name,
                            roster_player_ids=roster_player_ids,
                            players_df=players_df,
                            starter_ids=_starters or None,
                            other_slot_ids=_other_slots,
                        )
                    )
                except Exception as exc:
                    stats["errors"].append(f"{user_id}/{league_id}: injury status check failed ({exc})")

            try:
                if my_roster is not None and league_payload:
                    now = _utcnow()
                    standing = playoff_bracket.roster_standing(league_id, my_roster.get("roster_id"), league_payload)
                    if league_calendar.is_in_season(league_payload) and push_item_allowed(
                        preferences, user_id=user_id, category="lineup_lock"
                    ):
                        if "games" not in games_holder:
                            try:
                                games_holder["games"] = nfl_schedule.load_games()
                            except Exception:
                                games_holder["games"] = None
                        push_items.extend(
                            lineup_lock_push_items(
                                league_id=league_id,
                                league_name=league_name,
                                league=league_payload,
                                my_roster=my_roster,
                                players_df=players_df,
                                games=games_holder["games"],
                                now=now,
                                bracket_status=standing["status"],
                                season_over=standing["season_over"],
                            )
                        )
                    if push_item_allowed(preferences, user_id=user_id, category="waiver_reminder"):
                        waiver_item = waiver_reminder_push_item(
                            league_id=league_id,
                            league_name=league_name,
                            league=league_payload,
                            my_roster=my_roster,
                            rosters=league_rosters,
                            players_df=players_df,
                            score_field=score_field,
                            now=now,
                            standing=standing,
                        )
                        if waiver_item:
                            push_items.append(waiver_item)
                        steal_item = waiver_steal_push_item(
                            league_id=league_id,
                            league_name=league_name,
                            league=league_payload,
                            my_roster=my_roster,
                            rosters=league_rosters,
                            players_df=players_df,
                            score_field=score_field,
                            now=now,
                            standing=standing,
                        )
                        if steal_item:
                            push_items.append(steal_item)
            except Exception as exc:
                stats["errors"].append(f"{user_id}/{league_id}: lineup/waiver reminder check failed ({exc})")

            if league_payload:
                deadline_item = trade_deadline_push_item(
                    league_id=league_id,
                    league_name=league_name,
                    league=league_payload,
                )
                if deadline_item:
                    push_items.append(deadline_item)

            if league_payload and my_roster is not None and roundup_enabled(preferences, user_id):
                try:
                    roundup_item = weekly_roundup_push_item(
                        league_id=league_id,
                        league_name=league_name,
                        league=league_payload,
                        my_roster=my_roster,
                        now=_utcnow(),
                        is_already_sent=lambda rid, _uid=user_id: bool(
                            already_notified_batch(config, user_id=_uid, recommendation_ids=[rid])
                        ),
                    )
                    if roundup_item:
                        push_items.append(roundup_item)
                except Exception as exc:
                    stats["errors"].append(f"{user_id}/{league_id}: weekly roundup check failed ({exc})")

            try:
                stance_item = gm_stance_reminder_push_item(
                    league_id=league_id,
                    league_name=league_name,
                    leagues_with_stance=gm_stance_leagues.get(user_id, set()),
                )
                if stance_item:
                    push_items.append(stance_item)
            except Exception as exc:
                stats["errors"].append(f"{user_id}/{league_id}: gm stance reminder check failed ({exc})")

            candidates.extend(
                item for item in push_items if push_item_allowed(preferences, user_id=user_id, category=item["category"])
            )

        sim_item = sim_week_items.get(user_id)
        if sim_item and push_item_allowed(preferences, user_id=user_id, category="sim_week_ready"):
            candidates.append(dict(sim_item))
        candidates.extend(
            dict(item)
            for item in basketball_items.get(user_id, [])
            if push_item_allowed(preferences, user_id=user_id, category=item["category"])
        )
        # Hurt -> recovered -> hurt again re-alerts, but only after a healthy period and a minimum gap.
        if healthy_roster_ids or unavailable_roster_ids:
            reset_injury_realerts(
                config,
                user_id=user_id,
                healthy_ids=healthy_roster_ids - unavailable_roster_ids,
                unavailable_ids=unavailable_roster_ids,
            )
        # The same player on two of the user's leagues yields one injury id:
        # push it once, not "X is out (+1 more update)" about the same X.
        candidates = list({item["recommendation_id"]: item for item in reversed(candidates)}.values())[::-1]
        # ONE dedupe read per user (not one per league).
        already_sent = already_notified_batch(
            config,
            user_id=user_id,
            recommendation_ids=[item["recommendation_id"] for item in candidates],
        )
        candidates = [item for item in candidates if item["recommendation_id"] not in already_sent]
        if not candidates:
            continue

        now = _utcnow()
        tz_name = notification_prefs.resolve_timezone(timezones.get(user_id, ""), user_prefs.get("timezone"))
        tz_known = bool(tz_name)
        tz_name = tz_name or DEFAULT_TIMEZONE
        sent_count_holder: dict[str, int | None] = {}

        def sent_this_week(_uid=user_id) -> int | None:
            if "n" not in sent_count_holder:
                sent_count_holder["n"] = count_recent_pushes(config, _uid)
            return sent_count_holder["n"]

        def sent_today(_uid=user_id) -> int | None:
            return count_pushes_today(config, _uid)

        decision = notification_decider.decide(
            candidates,
            prefs=user_prefs,
            now=now,
            local_hour=_local_hour(tz_name, now),
            sent_this_week_fn=sent_this_week,
            default_cap=weekly_cap,
            roster_ids_by_league=roster_ids_by_league,
            sent_today_fn=sent_today,
            daily_cap=daily_cap,
            tz_known=tz_known,
        )
        for _item, reason in decision.suppressed:
            stats["suppressed"][reason] = stats["suppressed"].get(reason, 0) + 1
        if not decision.allowed:
            if decision.held == "quiet_hours":
                # Held, not dropped: nothing is logged, so the next sweep after
                # quiet hours re-derives these items and sends what is still live.
                stats["held_quiet_hours"] += 1
            elif decision.held == "digest":
                stats["held_digest"] += 1
            elif decision.held == "capped":
                stats["capped"] += 1
            elif decision.held == "count_unavailable":
                stats["errors"].append(f"{user_id}: weekly push count unavailable; held")
            continue

        allowed = decision.allowed
        for item in allowed:
            item["deep_link"] = notification_decider.deep_link_for(item)
        batch_id = notification_events.new_batch_id()
        title, body, notification_data = build_batched_message(allowed, notification_id=batch_id)
        result = deliver_push(
            config, user_id, tokens, web_subscriptions.get(user_id), title=title, body=body, data=notification_data
        )
        if result.get("invalid_tokens"):
            delete_invalid_push_tokens(config, list(result["invalid_tokens"]))
        # Delivered when ANY channel (phone or browser) accepted it. Expo can accept the request yet reject every
        # device ticket (all tokens dead): that is NOT a delivery, so it must not be dedup-logged.
        if result.get("ok") and int(result.get("accepted") or 0) > 0:
            # Only dedup-log a delivered push: a transient outage must not permanently swallow these notifications.
            # A browser push that went out is logged even when the phone one failed, so nothing repeats.
            if result.get("phone") == push_delivery.CHANNEL_FAILED:
                stats["errors"].append(f"{user_id}: phone push failed ({result.get('phone_error')}); browser push delivered")
            record_notifications(
                config,
                user_id=user_id,
                entries=[(item["recommendation_id"], item["league_id"]) for item in allowed],
            )
            if events_on:
                notification_events.record_batch(
                    config,
                    user_id=user_id,
                    batch_id=batch_id,
                    items=allowed,
                    title=title,
                    body=body,
                    state="sent",
                    tickets=result.get("ticket_ids") or [],
                    now=now,
                )
            stats["pushes_sent"] += 1
        else:
            error = str(result.get("error") or "") or "all devices rejected the push"
            stats["errors"].append(f"{user_id}: {error}")
            if events_on:
                notification_events.record_batch(
                    config,
                    user_id=user_id,
                    batch_id=batch_id,
                    items=allowed,
                    title=title,
                    body=body,
                    state="failed",
                    error=error,
                    now=now,
                )

    return stats


def run_receipt_poll(*, environ: dict | None = None, secrets: Any = None) -> dict[str, Any]:
    """Resolve Expo delivery receipts for recent pushes and prune dead tokens.
    No-op unless notification_events is enabled and the table exists."""

    config = load_push_trigger_config(environ=environ, secrets=secrets)
    if not config.configured or not notification_events.events_enabled(environ=environ, secrets=secrets):
        return {"enabled": False}
    stats = notification_events.poll_receipts(
        config, delete_tokens=lambda tokens: delete_invalid_push_tokens(config, tokens)
    )
    stats["enabled"] = True
    return stats


def fetch_pending_trade_outcome_followups(config: PushTriggerConfig) -> list[dict[str, Any]]:
    """trade_outcomes rows old enough to ask about and not yet pushed
    (service-role, cross-user — see docs/supabase_trade_outcomes.sql).
    """

    if not config.configured:
        return []
    cutoff = (datetime.now(timezone.utc) - timedelta(hours=TRADE_OUTCOME_FOLLOWUP_DELAY_HOURS)).isoformat()
    try:
        response = supabase_http.get(
            f"{config.url}/rest/v1/{TRADE_OUTCOMES_TABLE}",
            headers=_headers(config),
            params={
                "select": "id,user_id,league_id,partner_team_name",
                "outcome": "eq.pending",
                "followup_pushed_at": "is.null",
                "shared_at": f"lte.{cutoff}",
            },
            timeout=15,
        )
    except Exception:
        return []
    if response.status_code >= 400:
        return []
    try:
        rows = response.json()
    except Exception:
        return []
    return [row for row in rows if isinstance(row, Mapping)] if isinstance(rows, list) else []


def mark_trade_outcome_followup_pushed(config: PushTriggerConfig, *, outcome_id: str) -> None:
    """Stop asking again next sweep — set regardless of whether a push was
    actually delivered (e.g. no registered device): the in-app "pending"
    prompt (GET /v1/trade-outcomes/pending) never reads this column, so a
    user without a push token still gets asked next time they open the app.
    """

    if not config.configured or not outcome_id:
        return
    try:
        supabase_http.patch(
            f"{config.url}/rest/v1/{TRADE_OUTCOMES_TABLE}",
            headers=_headers(config, prefer="return=minimal"),
            params={"id": f"eq.{outcome_id}"},
            json={"followup_pushed_at": datetime.now(timezone.utc).isoformat()},
            timeout=15,
        )
    except Exception:
        pass


def run_trade_outcome_followup_sweep(*, environ: dict | None = None, secrets: Any = None) -> dict[str, Any]:
    """One sweep of the "did this trade happen?" push follow-up.

    Independent of run_push_trigger_sweep's per-league briefing loop —
    trade_outcomes rows carry everything needed (user_id, partner name)
    without resolving Sleeper leagues/rosters at all. Never raises; a bad
    row is logged into `errors` and skipped.
    """

    config = load_push_trigger_config(environ=environ, secrets=secrets)
    weekly_cap = load_weekly_push_cap(environ=environ, secrets=secrets)
    daily_cap = load_daily_push_cap(environ=environ, secrets=secrets)
    stats: dict[str, Any] = {
        "ok": True,
        "configured": config.configured,
        "outcomes_checked": 0,
        "pushes_sent": 0,
        "held": 0,
        "errors": [],
    }
    if not config.configured:
        stats["ok"] = False
        stats["errors"].append("Supabase service-role is not configured.")
        return stats

    pending = fetch_pending_trade_outcome_followups(config)
    if not pending:
        return stats

    recipients = fetch_push_recipients(config)
    web_subscriptions = fetch_web_push_subscriptions(config)
    fetched_settings = fetch_push_settings(config, [_safe_text(r.get("user_id")) for r in pending])
    if fetched_settings is None:
        # Fail closed: nothing is sent or marked, the next run retries.
        stats["ok"] = False
        stats["errors"].append("Push preferences could not be read; sent nothing this run.")
        return stats
    preferences, user_notification_prefs = fetched_settings
    timezones = fetch_push_timezones(config)
    sent_counts: dict[str, int | None] = {}
    for row in pending:
        stats["outcomes_checked"] += 1
        outcome_id = _safe_text(row.get("id"))
        user_id = _safe_text(row.get("user_id"))
        if not outcome_id or not user_id:
            continue
        tokens = recipients.get(user_id) or []
        if not tokens and not web_subscriptions.get(user_id):
            mark_trade_outcome_followup_pushed(config, outcome_id=outcome_id)
            continue
        if not push_item_allowed(preferences, user_id=user_id, category="trade_followup"):
            # Opted out: stop asking. The in-app pending prompt still covers it.
            mark_trade_outcome_followup_pushed(config, outcome_id=outcome_id)
            continue
        user_prefs = user_notification_prefs.get(user_id) or notification_prefs.default_prefs()
        now = _utcnow()
        tz_name = notification_prefs.resolve_timezone(timezones.get(user_id, ""), user_prefs.get("timezone"))
        tz_known = bool(tz_name)
        tz_name = tz_name or DEFAULT_TIMEZONE

        def _count(_uid=user_id) -> int | None:
            if _uid not in sent_counts:
                sent_counts[_uid] = count_recent_pushes(config, _uid)
            return sent_counts[_uid]

        def _today(_uid=user_id) -> int | None:
            return count_pushes_today(config, _uid)

        league_id = _safe_text(row.get("league_id"))
        followup_item = {"category": "trade_followup", "league_id": league_id}
        decision = notification_decider.decide(
            [followup_item],
            prefs=user_prefs,
            now=now,
            local_hour=_local_hour(tz_name, now),
            sent_this_week_fn=_count,
            default_cap=weekly_cap,
            sent_today_fn=_today,
            daily_cap=daily_cap,
            tz_known=tz_known,
        )
        if not decision.allowed:
            stats["held"] += 1  # not marked: retried at the next sweep
            continue
        sent_this_week = _count() or 0
        league_id = _safe_text(row.get("league_id"))
        # Generic copy: the partner team name is not put in push text (no
        # server-side privacy flag exists; see INCLUDE_LEAGUE_NAMES_IN_PUSH_TEXT).
        try:
            result = deliver_push(
                config,
                user_id,
                tokens,
                web_subscriptions.get(user_id),
                title=PUSH_TITLE_BY_CATEGORY["trade_followup"],
                body="You shared a trade recently. Tell us if it went through.",
                data={
                    "type": "trade_outcome_followup",
                    "category": "trade_followup",
                    "outcome_id": outcome_id,
                    "league_id": league_id,
                    "url": notification_decider.deep_link_for(followup_item),
                },
            )
        except Exception as exc:
            stats["errors"].append(f"{user_id}: trade outcome push failed ({exc})")
            continue  # not marked: a failed delivery is retried at the next sweep
        if result.get("invalid_tokens"):
            delete_invalid_push_tokens(config, list(result["invalid_tokens"]))
        if result.get("ok") and int(result.get("accepted") or 0) > 0:
            mark_trade_outcome_followup_pushed(config, outcome_id=outcome_id)
            stats["pushes_sent"] += 1
            sent_counts[user_id] = sent_this_week + 1
            record_notifications(
                config, user_id=user_id, entries=[(f"trade_followup:{outcome_id}", league_id)]
            )
        else:
            stats["errors"].append(f"{user_id}: {result.get('error')}")

    return stats
