"""Read-only Founder Analytics over host-local launch_analytics JSONL.

Does not write events. Does not call providers. Does not invent conversion rates.
"""

from __future__ import annotations

import threading
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Mapping

from modules import supabase_http

from modules import account_acquisition
from modules import auth_account_census
from modules import analytics_metrics
from modules import build_identity
from modules import launch_analytics as la
from modules import onboarding_funnel

WINDOWS: tuple[tuple[str, str, float | None], ...] = (
    ("24h", "Last 24 hours", 86400.0),
    ("7d", "Last 7 days", 7 * 86400.0),
    ("30d", "Last 30 days", 30 * 86400.0),
    ("all", "All retained data", None),
)

DECISION_EVENTS: dict[str, str] = {
    "first_game_plan_seen": "Game Plan seen",
    "game_plan_item_opened": "Game Plan item opened",
    "pqv_opened": "PQV opened",
    "pqv_find_trades": "Pop-up: find trades",
    "pqv_build_offer": "Pop-up: build offer",
    "pqv_add_to_trade": "Pop-up: add to trade",
    "pqv_view_waivers": "Pop-up: view waivers",
    "trade_hub_opened": "Trade Hub opened",
    "trade_review_opened": "Trade review opened",
    "trade_analyzer_opened": "Trade Analyzer opened",
    "trade_analyzer_analyzed": "Trade Analyzer ran",
    "waivers_opened": "Waivers opened",
    "waiver_candidate_opened": "Waiver candidate opened",
    "gm_targets_viewed": "GM Targets viewed",
    "gm_target_added": "GM Target added",
    "share_card_opened": "Share card opened",
    "share_card_shared": "Share card shared",
    "notification_center_opened": "Alerts opened",
    "notification_item_opened": "Alert item opened",
}

PREMIUM_EVENTS: dict[str, str] = {
    "premium_viewed": "Pro page opens",
    "premium_cta_clicked": "Pro CTA clicks",
    "checkout_started": "Checkout starts",
    "checkout_completed": "Checkout completed (recorded)",
    "premium_entitlement_activated": "Entitlement activated (recorded)",
    "portal_opened": "Billing portal opens",
    # Webhook-derived (Python webhooks emitted these via track_event; the
    # Supabase edge webhooks only write billing_webhook_events, so build_report
    # derives them from that table -- see _billing_lifecycle_rows).
    "trial_started": "Trials started (webhook)",
    "subscribed": "Subscribed (webhook)",
    "churned": "Churned (webhook)",
}

# Some decision-engagement surfaces are fired by web-next as the generic
# cross-platform `feature_use` event (props.feature / props.action) instead
# of their own literal event name -- DECISION_EVENTS' literal keys for those
# rows (`trade_analyzer_analyzed`, `share_card_shared`, `share_card_opened`,
# `notification_center_opened`) are never actually sent by any current
# client, so those rows stayed at 0 forever. This maps the real (feature,
# action) pairs web-next sends onto the SAME labels so the dashboard counts
# what actually happens instead of a name nothing emits. See
# docs/analytics-coverage-2026-10.md and web-next/src/lib/analytics.ts's
# trackUse() call sites (TradeAnalyzerContent.tsx, TradeIdeaCard.tsx,
# PlayerProfileContent.tsx, AlertsDropdown.tsx).
FEATURE_USE_DECISION_EVENTS: dict[tuple[str, str], str] = {
    ("trade_analyzer", "evaluated"): "Trade Analyzer ran",
    ("trade_analyzer", "shared"): "Share card shared",
    ("share_card", "shared"): "Share card shared",
    ("alerts_dropdown", "opened"): "Alerts opened",
}


def window_since_ts(window_key: str, *, now: float | None = None) -> float | None:
    now_ts = float(now if now is not None else time.time())
    for key, _label, seconds in WINDOWS:
        if key == window_key:
            return None if seconds is None else now_ts - seconds
    return now_ts - 86400.0


def window_label(window_key: str) -> str:
    for key, label, _seconds in WINDOWS:
        if key == window_key:
            return label
    return "Last 24 hours"


# Events no shipped web or app build sends (checked by grep of web-next/src and mobile/src on 2026-12-31). A 0 next to one
# would read as "nobody does this", so while the count is 0 the row says "not tracked". If a client starts sending one, the
# real count shows with no code change here.
NOT_TRACKED_EVENTS = frozenset(
    {
        "first_game_plan_seen",
        "game_plan_item_opened",
        "trade_review_opened",
        "waiver_candidate_opened",
        "gm_targets_viewed",
        "notification_item_opened",
        "share_card_opened",
        "portal_opened",
    }
)


def _mark_not_tracked(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    for item in items:
        if item.get("event") in NOT_TRACKED_EVENTS and not item.get("count"):
            item["count"] = None
            item["status"] = "not_tracked"
    return items


def _count_named(rows: list[dict[str, Any]], names: Mapping[str, str]) -> list[dict[str, Any]]:
    counts = Counter()
    for row in rows:
        event = la.normalize_event_name(str(row.get("event") or ""))
        if event in names:
            counts[event] += 1
    return [
        {"event": event, "label": names[event], "count": int(counts.get(event) or 0)}
        for event in names
    ]


def _premium_rows(rows: list[dict[str, Any]], billing_unavailable: bool) -> list[dict[str, Any]]:
    out = _count_named(rows, PREMIUM_EVENTS)
    if billing_unavailable:
        for item in out:
            if item["event"] in WEBHOOK_DERIVED_EVENTS:
                item["count"] = None
                item["available"] = False
                item["reason"] = "The billing webhook table could not be read."
    return _mark_not_tracked(out)


def _decision_engagement(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """DECISION_EVENTS' literal-event counts, folded together with the real
    `feature_use` (feature, action) pairs that cover the same surfaces for
    clients that only emit the generic event (see FEATURE_USE_DECISION_EVENTS).
    Counts combine (not duplicate) when both a literal event and its
    feature_use equivalent are seen for the same label."""

    named = _count_named(rows, DECISION_EVENTS)
    by_label = {row["label"]: row for row in named}
    for row in rows:
        if la.normalize_event_name(str(row.get("event") or "")) != "feature_use":
            continue
        props = row.get("props") if isinstance(row.get("props"), Mapping) else {}
        key = (
            str(props.get("feature") or "").strip(),
            str(props.get("action") or "").strip(),
        )
        label = FEATURE_USE_DECISION_EVENTS.get(key)
        if not label:
            continue
        existing = by_label.get(label)
        if existing is not None:
            existing["count"] += 1
            continue
        new_row = {
            "event": f"feature_use:{key[0]}:{key[1]}",
            "label": label,
            "count": 1,
        }
        by_label[label] = new_row
        named.append(new_row)
    return _mark_not_tracked(named)


def _interval_counts(rows: list[dict[str, Any]]) -> dict[str, int]:
    counted: dict[str, int] = {}
    for row in rows:
        event = la.normalize_event_name(str(row.get("event") or ""))
        if event != "checkout_started":
            continue
        props = row.get("props") if isinstance(row.get("props"), Mapping) else {}
        interval = str(props.get("interval") or "unspecified").strip().casefold()[:32]
        counted[interval] = counted.get(interval, 0) + 1
    return counted


def _row_platform(row: Mapping[str, Any]) -> str:
    props = row.get("props") if isinstance(row.get("props"), Mapping) else {}
    value = str(props.get("platform") or "").strip().casefold()
    # Rows written before the platform property existed are web traffic.
    return value if value in la.CLIENT_PLATFORMS else "web"


def _platform_counts(rows: list[dict[str, Any]]) -> dict[str, int]:
    counts = {name: 0 for name in sorted(la.CLIENT_PLATFORMS)}
    for row in rows:
        counts[_row_platform(row)] += 1
    return counts


def _feature_use_table(rows: list[dict[str, Any]], *, limit: int = 40) -> list[dict[str, Any]]:
    """feature_use events grouped by (feature, action) with a platform split
    and the Free/Pro tier split (props.tier), most used first."""

    table: dict[tuple[str, str], dict[str, Any]] = {}
    for row in rows:
        if la.normalize_event_name(str(row.get("event") or "")) != "feature_use":
            continue
        props = row.get("props") if isinstance(row.get("props"), Mapping) else {}
        feature = str(props.get("feature") or "unknown").strip()[:60] or "unknown"
        action = str(props.get("action") or "used").strip()[:40] or "used"
        entry = table.setdefault(
            (feature, action),
            {
                "feature": feature,
                "action": action,
                "total": 0,
                "web": 0,
                "ios": 0,
                "android": 0,
                "free": 0,
                "pro": 0,
            },
        )
        entry["total"] += 1
        entry[_row_platform(row)] += 1
        tier = str(props.get("tier") or "").strip().casefold()
        if tier in {"free", "pro"}:
            entry[tier] += 1
    ordered = sorted(table.values(), key=lambda e: (-e["total"], e["feature"], e["action"]))
    return ordered[:limit]


def _row_user_id(row: Mapping[str, Any], identity: Mapping[str, str] | None = None) -> str:
    """Distinct-person id for a row: account key when present, else the anon
    id -- resolved through ``identity`` (anon_id -> account key) so a person's
    pre-sign-in (anon-only) rows and post-sign-in rows count as ONE user."""

    for field in ("user_key", "account_hash"):
        value = str(row.get(field) or "").strip()
        if value:
            return value
    anon = str(row.get("anon_id") or "").strip()
    if anon and identity:
        return identity.get(anon) or anon
    return anon


def _identity_map(rows: list[dict[str, Any]]) -> dict[str, str]:
    """anon_id -> account key, from every row that carries both. An anon id
    seen with several accounts (shared browser) is left unstitched."""

    seen: dict[str, str] = {}
    ambiguous: set[str] = set()
    for row in rows:
        anon = str(row.get("anon_id") or "").strip()
        acct = str(row.get("user_key") or row.get("account_hash") or "").strip()
        if not anon or not acct:
            continue
        if seen.setdefault(anon, acct) != acct:
            ambiguous.add(anon)
    return {a: u for a, u in seen.items() if a not in ambiguous}


def _pct(part: int, whole: int) -> float:
    return round(100.0 * part / whole, 1) if whole > 0 else 0.0


# Signup onboarding was 10 steps (8 feature slides, connect 8, level 9) until
# 2026-10-23, then level 0, value 1, connect 2, first_league_view 3 (the current
# order, lib/firstRunFlow.ts FIRST_RUN_FUNNEL_STEPS). Old
# rows share the connect/level names but with indexes 8/9; they must not be
# merged into the new funnel (ordering and drop-off would be garbage).
LEGACY_ONBOARDING_STEPS = frozenset(
    {"gameplan", "tradehub", "matchup", "planner", "pqv", "playoff", "tendencies", "waivers"}
)
_LEGACY_INDEX_BY_STEP = {"connect": 8, "level": 9}


def _is_legacy_onboarding_step(step: str, idx: int) -> bool:
    return step in LEGACY_ONBOARDING_STEPS or _LEGACY_INDEX_BY_STEP.get(step) == idx


def _onboarding_funnel(rows: list[dict[str, Any]]) -> dict[str, Any] | None:
    """Onboarding funnel from stored ``feature_use`` / ``onboarding`` events.

    Users are distinct anon/account ids. Returns None (the UI shows nothing)
    when no onboarding event was actually stored -- never zeros."""

    identity = _identity_map(rows)
    viewed: dict[str, set[str]] = {}
    step_index: dict[str, int] = {}
    legacy_viewed: dict[str, set[str]] = {}
    legacy_index: dict[str, int] = {}
    skipped: dict[str, set[str]] = {}
    skipped_any: set[str] = set()
    completed: set[str] = set()
    started: set[str] = set()
    experience: dict[str, set[str]] = {}
    seen = False
    for row in rows:
        if la.normalize_event_name(str(row.get("event") or "")) != "feature_use":
            continue
        props = row.get("props") if isinstance(row.get("props"), Mapping) else {}
        if str(props.get("feature") or "").strip() != "onboarding":
            continue
        user = _row_user_id(row, identity)
        if not user:
            continue
        action = str(props.get("action") or "").strip()
        step = str(props.get("step") or "").strip()[:40]
        seen = True
        if action == "step_viewed" and step:
            try:
                idx = int(props.get("step_index"))
            except (TypeError, ValueError):
                idx = 999
            started.add(user)
            if _is_legacy_onboarding_step(step, idx):
                legacy_viewed.setdefault(step, set()).add(user)
                legacy_index[step] = min(legacy_index.get(step, idx), idx)
                continue
            viewed.setdefault(step, set()).add(user)
            step_index[step] = min(step_index.get(step, idx), idx)
        elif action == "skipped":
            skipped_any.add(user)
            try:
                skip_idx = int(props.get("step_index"))
            except (TypeError, ValueError):
                skip_idx = 999
            if step and not _is_legacy_onboarding_step(step, skip_idx):
                skipped.setdefault(step, set()).add(user)
        elif action == "completed":
            completed.add(user)
        elif action == "experience_selected":
            choice = str(props.get("experience") or "").strip().casefold()
            if choice in {"new", "expert"}:
                experience.setdefault(choice, set()).add(user)
    if not seen:
        return None
    def _build_steps(
        views: dict[str, set[str]], index: dict[str, int]
    ) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        prev: int | None = None
        for name in sorted(views, key=lambda n: (index.get(n, 999), n)):
            users = len(views[name])
            out.append(
                {
                    "step": name,
                    "step_index": index.get(name, 999),
                    "users": users,
                    "drop_off_pct": _pct(max(prev - users, 0), prev) if prev else None,
                    "skipped_users": len(skipped.get(name, set())),
                }
            )
            prev = users
        return out

    steps = _build_steps(viewed, step_index)
    legacy_steps = _build_steps(legacy_viewed, legacy_index)
    # A user can complete/skip without a stored step_viewed (dropped event,
    # tab opened mid-flow); they still entered the funnel, and the rate
    # denominator must contain every numerator or rates exceed 100%.
    started |= completed | skipped_any
    base = len(started)
    exp_total = sum(len(v) for v in experience.values())
    return {
        "started_users": base,
        "completed_users": len(completed),
        "completion_rate_pct": _pct(len(completed), base) if base else None,
        "skipped_users": len(skipped_any),
        "skip_rate_pct": _pct(len(skipped_any), base) if base else None,
        "steps": steps,
        "legacy_steps": legacy_steps,
        "experience": {
            key: {"users": len(experience[key]), "pct": _pct(len(experience[key]), exp_total)}
            for key in sorted(experience)
        },
    }


BEGINNER_PATH_STEPS: tuple[tuple[str, str], ...] = (
    ("onboarded_new", "New to fantasy, onboarded"),
    ("practice_started", "Practice season started"),
    ("week_played", "Played a week"),
    ("week_3_reached", "Reached week 3"),
    ("season_finished", "Finished the season"),
    ("guide_viewed", "Viewed the first-league guide"),
    ("league_connected", "Connected a real league"),
    ("switched_full_tools", "Switched to full tools"),
)
BEGINNER_PATH_EMPTY_NOTE = (
    "No beginner-path events in this window yet. These events only exist after the release that adds them "
    "is deployed and users update the app."
)


def _beginner_path(rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Beginner practice-season funnel from stored ``feature_use`` events (and league import events).

    Each step is a set of distinct stitched people (``_row_user_id``). ``users`` is cumulative: a person counts at
    step k only if they also reached every earlier step (order in time is not checked, because mobile and web
    events arrive from different devices); ``ever_reached`` ignores earlier steps so people who skipped ahead
    (for example a practice season started from the hub with no onboarding) stay visible. ``from_previous_pct``
    is ``users`` over the previous step's ``users``. ``has_data`` is False, and no step is listed, when no
    beginner-path event is stored: never zeros that look measured."""

    identity = _identity_map(rows)
    reached: dict[str, set[str]] = {key: set() for key, _ in BEGINNER_PATH_STEPS}
    for row in rows:
        event = la.normalize_event_name(str(row.get("event") or ""))
        props = row.get("props") if isinstance(row.get("props"), Mapping) else {}
        feature = str(props.get("feature") or "").strip()
        action = str(props.get("action") or "").strip()
        keys: list[str] = []
        if event == "guide_viewed":
            keys.append("guide_viewed")
        if event == "feature_use":
            if feature == "onboarding" and action == "experience_selected":
                if str(props.get("experience") or "").strip().casefold() == "new":
                    keys.append("onboarded_new")
            elif feature == "sim_game":
                if action == "started":
                    keys.append("practice_started")
                elif action == "week_advanced":
                    keys.append("week_played")
                    try:
                        if int(props.get("week")) >= 3:
                            keys.append("week_3_reached")
                    except (TypeError, ValueError):
                        pass
                elif action == "season_finished":
                    keys.append("season_finished")
            elif feature == "first_league_guide" and action == "viewed":
                keys.append("guide_viewed")
            elif feature == "experience_switch" and action == "accepted":
                keys.append("switched_full_tools")
        # Real-league join: web ``league_import_completed`` and mobile ``feature_use league_connect completed``.
        if onboarding_funnel._import_kind(row) == "completed":
            keys.append("league_connected")
        if not keys:
            continue
        user = _row_user_id(row, identity)
        if not user:
            continue
        for key in keys:
            reached[key].add(user)
    sim_keys = ("practice_started", "week_played", "week_3_reached", "season_finished")
    sim_seen = any(reached[k] for k in sim_keys)
    other_seen = any(reached[k] for k in ("onboarded_new", "guide_viewed", "switched_full_tools"))
    if not (sim_seen or other_seen):
        return {"has_data": False, "window_users": 0, "steps": [], "note": BEGINNER_PATH_EMPTY_NOTE}
    steps: list[dict[str, Any]] = []
    chain: set[str] | None = None
    prev_users: int | None = None
    for key, label in BEGINNER_PATH_STEPS:
        chain = set(reached[key]) if chain is None else chain & reached[key]
        users = len(chain)
        steps.append(
            {
                "step": key,
                "label": label,
                "users": users,
                "ever_reached": len(reached[key]),
                "from_previous_pct": _pct(users, prev_users) if prev_users else None,
            }
        )
        prev_users = users
    everyone: set[str] = set().union(*reached.values())
    return {"has_data": True, "window_users": len(everyone), "steps": steps, "note": None}


# Practice-season (Fantasy Sim) funnel (2026-12). Same stitched people and window as ``_beginner_path``, but built only
# from the sim events plus real-league connects, with the time order the join step needs ("connected a real league AFTER
# starting a sim") and a split by how the person got there. ``start_here`` = the beginner entry points that call
# noteSimStartSource (landing quick-start link, onboarding tab, onboarding practice card); ``other`` = the hub or an
# unlabelled start (server-emitted starts carry no surface).
PRACTICE_FUNNEL_STEPS: tuple[tuple[str, str], ...] = (
    ("started", "Started a practice season"),
    ("first_week_played", "Played the first week"),
    ("finished", "Finished the season"),
    ("joined_real_league", "Connected a real league after starting"),
)
START_HERE_SURFACES = frozenset({"quickstart_link", "onboarding_tab", "onboarding_practice"})
PRACTICE_FUNNEL_EMPTY_NOTE = "No practice-season events in this window yet."


def _row_ts(row: Mapping[str, Any]) -> float:
    try:
        return float(row.get("ts") or 0.0)
    except (TypeError, ValueError):
        return 0.0


def _practice_step_block(people: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    """Cumulative steps for ``people`` (user -> {key: earliest ts}); step k needs every earlier step. The last step
    additionally needs its time at or after the person's start. Conversion is over the previous step and over starts;
    both are None (never 0) when the denominator is 0."""

    out: list[dict[str, Any]] = []
    started_n: int | None = None
    prev_n: int | None = None
    chain = set(people)
    for key, label in PRACTICE_FUNNEL_STEPS:
        if key == "joined_real_league":
            chain = {u for u in chain if people[u].get(key, -1.0) >= people[u].get("started", 0.0) and key in people[u]}
        else:
            chain = {u for u in chain if key in people[u]}
        n = len(chain)
        if started_n is None:
            started_n = n
        out.append(
            {
                "step": key,
                "label": label,
                "users": n,
                "from_previous_pct": (_pct(n, prev_n) if prev_n else None),
                "from_started_pct": (_pct(n, started_n) if started_n else None),
            }
        )
        prev_n = n
    return out


def _practice_season_funnel(rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Practice-season funnel block. ``has_data`` False (no steps, no zeros) when no sim event exists in the window.
    Real-league connects only count for people who started a sim, and only at or after their first start."""

    identity = _identity_map(rows)
    sim: dict[str, dict[str, float]] = {}
    surface: dict[str, tuple[float, str]] = {}
    connects: dict[str, list[float]] = {}
    for row in rows:
        event = la.normalize_event_name(str(row.get("event") or ""))
        props = row.get("props") if isinstance(row.get("props"), Mapping) else {}
        key = ""
        if event == "feature_use" and str(props.get("feature") or "").strip() == "sim_game":
            action = str(props.get("action") or "").strip()
            key = {"started": "started", "week_advanced": "first_week_played", "season_finished": "finished"}.get(action, "")
        elif onboarding_funnel._import_kind(row) == "completed":
            user = _row_user_id(row, identity)
            if user:
                connects.setdefault(user, []).append(_row_ts(row))
            continue
        if not key:
            continue
        user = _row_user_id(row, identity)
        if not user:
            continue
        ts = _row_ts(row)
        mine = sim.setdefault(user, {})
        mine[key] = min(mine.get(key, ts), ts)
        if key == "started":
            src = str(props.get("source_surface") or "").strip()
            if src and (user not in surface or ts < surface[user][0]):
                surface[user] = (ts, src)
    if not sim:
        return {"has_data": False, "window_users": 0, "steps": [], "split": {}, "note": PRACTICE_FUNNEL_EMPTY_NOTE}
    for user, mine in sim.items():
        if "started" not in mine:
            # A person with a later-step event but no stored start (dropped event) still entered the funnel; their
            # start is no later than their first sim event.
            mine["started"] = min(mine.values())
        later = [t for t in connects.get(user, ()) if t >= mine["started"]]
        if later:
            mine["joined_real_league"] = min(later)
    start_here = {u: m for u, m in sim.items() if surface.get(u, (0.0, ""))[1] in START_HERE_SURFACES}
    other = {u: m for u, m in sim.items() if u not in start_here}
    return {
        "has_data": True,
        "window_users": len(sim),
        "steps": _practice_step_block(sim),
        "split": {
            "start_here": {"label": "Beginner Start here path", "users": len(start_here), "steps": _practice_step_block(start_here)},
            "other": {"label": "Hub or unlabelled start", "users": len(other), "steps": _practice_step_block(other)},
        },
        "note": None,
    }


ESPN_IMPORT_FAIL_RESULTS = ("espn_private", "espn_not_found", "espn_error")


def _espn_import_outcomes(rows: list[dict[str, Any]]) -> dict[str, Any] | None:
    """Failed ESPN import attempts from ``feature_use`` ``league_import`` /
    ``failed`` events, split by ``result``. None (UI shows nothing) when there
    are none. Only failures are emitted, so ``private_pct`` is the share of
    failed attempts that were private leagues."""

    counts = dict.fromkeys(ESPN_IMPORT_FAIL_RESULTS, 0)
    for row in rows:
        if la.normalize_event_name(str(row.get("event") or "")) != "feature_use":
            continue
        props = row.get("props") if isinstance(row.get("props"), Mapping) else {}
        if str(props.get("feature") or "").strip() != "league_import":
            continue
        if str(props.get("action") or "").strip() != "failed":
            continue
        result = str(props.get("result") or "").strip()
        if result in counts:
            counts[result] += 1
    total = sum(counts.values())
    if total == 0:
        return None
    return {**counts, "total_failed": total, "private_pct": _pct(counts["espn_private"], total)}


def _unique_ids(rows: list[dict[str, Any]], *, field: str) -> int:
    values = {str(row.get(field) or "").strip() for row in rows}
    values.discard("")
    return len(values)


# Genuinely public, non-personalized, SEO-indexed routes -- the same "public
# static routes" carve-out web-next/src/app/sitemap.ts already lists (plus
# the per-position/per-player routes it generates from the same path
# prefixes). A cold crawler hit lands on one of these by construction; a
# real app surface (/dashboard, /trade-hub/<leagueId>, ...) never does,
# since those are never in a sitemap and are mostly behind auth.
SEO_ROUTE_PREFIXES: tuple[str, ...] = (
    "/premium",
    "/news",
    "/college-scouting",
    "/trade-history",
    "/methodology",
    "/dynasty-tools",
    "/dynasty-rankings",
    "/dynasty-trade-value-chart",
    "/dynasty-players",
    "/legal",
)


def _is_seo_route(route: str) -> bool:
    path = str(route or "").strip().split("?")[0].split("#")[0]
    if not path:
        return False
    if path == "/":
        return True
    return any(path == prefix or path.startswith(prefix + "/") for prefix in SEO_ROUTE_PREFIXES)


def _filter_bot_like_sessions(
    rows: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], int]:
    """Drop identities whose ENTIRE window activity is one page_view, on a
    public SEO/landing route, with no external referrer.

    Heuristic, documented, and intentionally narrow in what it touches: a
    real visitor who viewed exactly one public SEO page, arrived with no
    referrer (``props.referrer_host`` empty -- direct navigation, not a link
    click from another site), and took no further action in the window is
    almost certainly an uninstrumented crawler/bot (search engine, SEO
    auditor, AI content crawler, link-preview fetcher) rather than a human
    -- this is the same pattern a known-bot User-Agent filter at ingestion
    (``modules.launch_analytics.is_bot_user_agent``) catches for
    self-identifying crawlers; this complements it for a crawler using a
    generic/browser-like User-Agent. Accepted trade-off: a genuine single-
    page human bounce with no referrer on one of these routes looks
    identical and is excluded too -- there is no event-level signal that
    distinguishes the two, and this only ever drops a session with exactly
    one event and zero other activity, so it cannot touch anyone who did
    anything else in the window.
    """

    identity = _identity_map(rows)
    by_identity: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        uid = _row_user_id(row, identity)
        if not uid:
            continue
        by_identity.setdefault(uid, []).append(row)
    bot_ids: set[str] = set()
    for uid, user_rows in by_identity.items():
        if len(user_rows) != 1:
            continue
        row = user_rows[0]
        if la.normalize_event_name(str(row.get("event") or "")) != "page_view":
            continue
        props = row.get("props") if isinstance(row.get("props"), Mapping) else {}
        if str(props.get("referrer_host") or "").strip():
            continue
        if not _is_seo_route(str(props.get("route") or "")):
            continue
        bot_ids.add(uid)
    if not bot_ids:
        return rows, 0
    kept = [r for r in rows if _row_user_id(r, identity) not in bot_ids]
    return kept, len(bot_ids)


# Premium rows that exist only because they are derived from the billing_webhook_events table. When that read fails they are
# "not available", never 0 (audit 2026-12-31, finding 11).
WEBHOOK_DERIVED_EVENTS = frozenset(
    {"trial_started", "subscribed", "churned", "checkout_completed", "premium_entitlement_activated"}
)
_BILLING_STATE = threading.local()


def billing_read_failed() -> bool:
    return bool(getattr(_BILLING_STATE, "failed", False))


BILLING_WEBHOOK_TABLE = "billing_webhook_events"
_BILLING_DEDUPE_WINDOW_S = 300.0
_PAID_ENTITLEMENTS = frozenset({"premium", "front_office"})
_BILLING_START_EVENTS = frozenset({"checkout.session.completed", "customer.subscription.created"})


def _fetch_billing_webhook_events(
    *, since_ts: float | None, limit: int = 20_000
) -> list[dict[str, Any]]:
    """Processed Stripe/RevenueCat webhooks (service_role read). Fail-soft: any
    problem (table not migrated, network, auth) returns [] and sets ``billing_read_failed()`` so the report can say
    "not available" instead of showing 0."""

    _BILLING_STATE.failed = False

    try:
        config = la.load_analytics_supabase_config()
    except Exception:
        return []
    if not config.configured:
        return []
    base: dict[str, str] = {
        "select": "provider,event_id,event_type,user_id,outcome,entitlement,reason,trial_transition,received_at",
        "outcome": "eq.applied",
        "order": "received_at.asc,event_id.asc",
    }
    if since_ts is not None:
        base["received_at"] = "gte." + datetime.fromtimestamp(since_ts, tz=timezone.utc).isoformat()
    out: list[dict[str, Any]] = []
    offset = 0
    while len(out) < limit:
        page_size = min(la.SUPABASE_PAGE_SIZE, limit - len(out))
        try:
            response = supabase_http.get(
                f"{config.url}/rest/v1/{BILLING_WEBHOOK_TABLE}",
                headers=la._analytics_supabase_headers(config),
                params={**base, "limit": str(page_size), "offset": str(offset)},
                timeout=15,
            )
            if response.status_code >= 400:
                _BILLING_STATE.failed = True
                return []
            parsed = response.json()
        except Exception:
            _BILLING_STATE.failed = True
            return []
        if not isinstance(parsed, list):
            _BILLING_STATE.failed = True
            return []
        out.extend(dict(r) for r in parsed if isinstance(r, Mapping))
        if len(parsed) < page_size:
            break
        offset += len(parsed)
    return out


def _billing_lifecycle_rows(
    billing_rows: list[dict[str, Any]], existing: list[dict[str, Any]]
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Derive trial_started / subscribed / churned / feature_use trial rows from
    billing_webhook_events -- what modules.stripe_webhook / revenuecat_webhook
    used to emit through track_event before billing moved to the Supabase edge
    functions (which only write that table). A derived row is skipped when
    ``existing`` already holds the same event for the same account within
    ``_BILLING_DEDUPE_WINDOW_S`` (webhook rolled back to the Python service).

    RevenueCat rows carry no platform, so they are summarized only (not added
    to the per-platform feature table). Returns (synthetic_rows, summary)."""

    existing_ts: dict[tuple[str, str], list[float]] = {}
    for row in existing:
        name = la.normalize_event_name(str(row.get("event") or ""))
        if name in {"trial_started", "subscribed", "churned", "checkout_completed", "premium_entitlement_activated"}:
            key = (name, str(row.get("user_key") or row.get("account_hash") or ""))
            try:
                existing_ts.setdefault(key, []).append(float(row.get("ts") or 0))
            except (TypeError, ValueError):
                continue

    def _dupe(name: str, user_key: str, ts: float) -> bool:
        return any(abs(t - ts) <= _BILLING_DEDUPE_WINDOW_S for t in existing_ts.get((name, user_key), []))

    synthetic: list[dict[str, Any]] = []
    summary: dict[str, Any] = {
        "source": BILLING_WEBHOOK_TABLE,
        "stripe": {
            "trial_started": 0,
            "subscribed": 0,
            "churned": 0,
            "trial_converted": 0,
            "trial_canceled": 0,
            "checkout_completed": 0,
            "premium_entitlement_activated": 0,
        },
        "revenuecat": {"trial_started": 0, "trial_converted": 0, "trial_canceled": 0},
    }
    for raw in billing_rows:
        provider = str(raw.get("provider") or "").strip().casefold()
        event_type = str(raw.get("event_type") or "").strip()
        entitlement = str(raw.get("entitlement") or "").strip().casefold()
        transition = str(raw.get("trial_transition") or "").strip().casefold()
        user_id = str(raw.get("user_id") or "").strip()
        try:
            ts = datetime.fromisoformat(str(raw.get("received_at") or "").replace("Z", "+00:00"))
            if ts.tzinfo is None:
                ts = ts.replace(tzinfo=timezone.utc)
            ts_epoch = ts.timestamp()
        except ValueError:
            continue
        user_key = la.hash_account_id(user_id)

        def _row(event: str, props: dict[str, Any]) -> dict[str, Any]:
            return {
                "event": event,
                "ts": ts_epoch,
                "anon_id": "",
                "session_key": "",
                "user_key": user_key,
                "account_hash": user_key,
                "props": {"source_surface": BILLING_WEBHOOK_TABLE, **props},
            }

        if provider == "revenuecat":
            if transition in {"started", "converted", "canceled"}:
                summary["revenuecat"][f"trial_{transition}"] += 1
            continue
        if provider != "stripe":
            continue
        derived: list[dict[str, Any]] = []
        if entitlement in _PAID_ENTITLEMENTS and event_type in _BILLING_START_EVENTS:
            name = "trial_started" if transition == "started" else "subscribed"
            if not _dupe(name, user_key, ts_epoch):
                derived.append(_row(name, {"platform": "web", "tier": "pro" if entitlement == "premium" else entitlement}))
                summary["stripe"][name] += 1
        # checkout_completed / premium_entitlement_activated (PREMIUM_EVENTS)
        # previously only existed as a webhook-emitted track_event call that
        # no longer runs (billing moved to the Supabase edge functions, which
        # only write this table) -- derive them here the same way
        # trial_started/subscribed/churned already are, so the "Checkout
        # completed (recorded)" / "Entitlement activated (recorded)" rows
        # reflect real webhook activity instead of staying at 0 forever.
        if event_type == "checkout.session.completed":
            if not _dupe("checkout_completed", user_key, ts_epoch):
                derived.append(_row("checkout_completed", {"platform": "web"}))
                summary["stripe"]["checkout_completed"] += 1
            if entitlement in _PAID_ENTITLEMENTS and not _dupe(
                "premium_entitlement_activated", user_key, ts_epoch
            ):
                derived.append(
                    _row(
                        "premium_entitlement_activated",
                        {"platform": "web", "tier": "pro" if entitlement == "premium" else entitlement},
                    )
                )
                summary["stripe"]["premium_entitlement_activated"] += 1
        if transition in {"converted", "canceled"}:
            derived.append(_row("feature_use", {"platform": "web", "feature": "trial", "action": transition}))
            summary["stripe"][f"trial_{transition}"] += 1
        if entitlement == "free" and event_type == "customer.subscription.deleted":
            if not _dupe("churned", user_key, ts_epoch):
                derived.append(_row("churned", {"platform": "web", "reason": event_type}))
                summary["stripe"]["churned"] += 1
        synthetic.extend(derived)
    return synthetic, summary



def _storage_honesty(*, writes_enabled: bool, path: Path, source: str = "local_jsonl") -> dict[str, Any]:
    if source == "supabase":
        return {
            "kind": "supabase",
            "file_name": la.ANALYTICS_SUPABASE_TABLE,
            "directory": "supabase",
            "exists": True,
            "size_bytes": 0,
            "writes_enabled": writes_enabled,
            "retention_days": la.RETENTION_DAYS,
            "survives_render_deploy": True,
            "multi_instance": "Durable Supabase table — counts are cluster-wide across every instance.",
            "scope_label": "All app instances (Supabase-backed) — not host-local.",
        }
    exists = path.is_file()
    size_bytes = path.stat().st_size if exists else 0
    return {
        "kind": "host_local_jsonl",
        "file_name": path.name,
        "directory": path.parent.name,
        "exists": exists,
        "size_bytes": size_bytes,
        "writes_enabled": writes_enabled,
        "retention_days": la.RETENTION_DAYS,
        "survives_render_deploy": False,
        "multi_instance": "Each Render instance has its own disk file. Totals are not cluster-wide.",
        "scope_label": "This host file only — Supabase not available; not all-user totals.",
    }


# Deploy marker for pre/post-fix conversion splits. Every analytics row is already stamped server-side with
# build_identity.resolve_build_identity().revision (the same value /health reports as "build"). Past rows are never
# rewritten; rows before `date` (or from a build that predates `first_commit`) are the pre-fix cohort.
FIX_RELEASE: dict[str, Any] = {
    "id": "onboarding-fixes-2026-12-15",
    "date": "2026-12-15",
    "description": "Onboarding measurement fix (#2327) and skip-done sign-in fix (#2342).",
    "first_commit": "53388dc8a26f7a8eac3fae438ceeb136f5b7b5cc",
    "first_commit_merged_at": "2026-12-15T02:01:14Z",
}


def _events_by_build(rows: list[dict[str, Any]]) -> dict[str, int]:
    counts: dict[str, int] = {}
    for row in rows:
        build = str(row.get("build") or "").strip() or "unknown"
        counts[build] = counts.get(build, 0) + 1
    return dict(sorted(counts.items(), key=lambda kv: (-kv[1], kv[0])))


_FRESHNESS_GROUPS: tuple[str, ...] = ("page_views", "imports", "signups", "feature_use", "premium_funnel")
_PREMIUM_FRESHNESS_EVENTS = frozenset(
    {
        "premium_viewed",
        "premium_cta_clicked",
        "checkout_started",
        "checkout_completed",
        "premium_entitlement_activated",
        "portal_opened",
    }
)


def _freshness_group(row: Mapping[str, Any]) -> str | None:
    event = la.normalize_event_name(str(row.get("event") or ""))
    if event == "page_view":
        return "page_views"
    if event.startswith("league_import_"):
        return "imports"
    if event == "signup_completed":
        return "signups"
    if event in _PREMIUM_FRESHNESS_EVENTS:
        return "premium_funnel"
    if event == "feature_use":
        props = row.get("props") if isinstance(row.get("props"), Mapping) else {}
        if str(props.get("feature") or "").strip() == "league_connect":
            return "imports"
        return "feature_use"
    return None


def _iso_utc(ts: float | None) -> str | None:
    if ts is None:
        return None
    return datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _data_freshness(
    rows: list[dict[str, Any]], *, now: float, window_key: str, saving_enabled: bool, source: str
) -> dict[str, Any]:
    """Newest stored event time overall and per main group, within this report window's read. Lets a reader tell a
    stale spreadsheet (exporter) from a stale server. Timestamps and one boolean only; no identifiers."""

    newest: dict[str, float] = {}
    overall: float | None = None
    for row in rows:
        try:
            ts = float(row.get("ts") or 0)
        except (TypeError, ValueError):
            continue
        if ts <= 0:
            continue
        overall = ts if overall is None else max(overall, ts)
        group = _freshness_group(row)
        if group and ts > newest.get(group, 0.0):
            newest[group] = ts

    def entry(ts: float | None) -> dict[str, Any]:
        return {
            "newest_event_at": _iso_utc(ts),
            "age_seconds": None if ts is None else max(0, int(now - ts)),
        }

    return {
        "scope": f"Stored events inside report window {window_key!r}; use window=all for the true overall newest.",
        "window_key": window_key,
        "as_of": _iso_utc(now),
        "event_saving_enabled": bool(saving_enabled),
        "read_source": source,
        "overall": entry(overall),
        "groups": {name: entry(newest.get(name)) for name in _FRESHNESS_GROUPS},
    }


def _row_ts(row: Mapping[str, Any]) -> float:
    try:
        return float(row.get("ts") or 0)
    except (TypeError, ValueError):
        return 0.0


def _unavailable_report(
    *, window_key: str, error: str, enabled: bool, local_path: Path
) -> dict[str, Any]:
    """Report for a failed durable read. Every number is absent or ``available: False``, never 0: the host-local file is a
    different and much smaller dataset and must not be shown as the all-user count."""

    reason = f"The durable event log could not be read ({error or 'unknown error'}). Numbers are not available, not zero."
    block = {"available": False, "reason": reason}
    return {
        "window_key": window_key,
        "window_label": window_label(window_key),
        "measured": False,
        "available": False,
        "read_failed": True,
        "read_source": "unavailable",
        "read_error": error or "unknown",
        "event_count": None,
        "current_build": build_identity.resolve_build_identity().revision,
        "audience": dict(block),
        "sample_league_funnel": dict(block),
        "try_link_funnel": dict(block),
        "signup_reconciliation": dict(block),
        "onboarding_conversion": dict(block),
        "data_freshness": {**block, "window_key": window_key, "read_source": "unavailable", "event_saving_enabled": bool(enabled)},
        "platforms": {},
        "errors": {},
        "error_sessions": 0,
        "performance": {},
        "checkout_intervals": {},
        "startup_latency_buckets": {},
        "read_truncated": False,
        "bot_filtered_sessions": None,
        "sessions": None,
        "anonymous_users": None,
        "hashed_accounts": None,
        "product_modules": [],
        "decision_engagement": [],
        "premium": [],
        "feature_use": [],
        "storage": {"kind": "unavailable", "scope_label": reason, "writes_enabled": bool(enabled)},
        "unavailable": [reason],
        "partial_notes": [f"Not available: {reason}"],
    }


def build_report(
    *,
    window_key: str = "7d",
    path: Path | None = None,
    now: float | None = None,
    writes_enabled: bool | None = None,
) -> dict[str, Any]:
    local_path = path or la.analytics_path()
    enabled = la.analytics_enabled() if writes_enabled is None else bool(writes_enabled)
    since = window_since_ts(window_key, now=now)
    # The bot rule and the DAU/WAU/MAU windows are decided over at least the last 30 days whatever window was asked for,
    # so the same person is never a bot in the 24h report and a visitor in the 30d report, and MAU in a 7d report is a
    # real 30-day MAU. Every other count below is then cut back to the asked window (audit 2026-12-31, finding 14).
    audience_now_ts = float(now if now is not None else time.time())
    read_since = since if since is None else min(since, audience_now_ts - 30 * 86400.0)
    # Supabase-first, local-JSONL-fallback — see
    # modules.launch_analytics.read_events_with_source. Fetch once and reuse
    # the same rows for adoption/health below rather than issuing a second
    # (and third) Supabase round trip for the same report.
    la.reset_last_read_meta()
    rows, source = la.read_events_with_source(path=path, since_ts=read_since)
    read_meta = la.last_read_meta()
    if read_meta.get("durable_read_failed") and path is None:
        return _unavailable_report(
            window_key=window_key, error=str(read_meta.get("read_error") or ""), enabled=enabled, local_path=local_path
        )
    # Drop pytest/CI rows if a test run ever shared the durable table; legacy
    # rows with no environment stamp are kept.
    rows_read = len(rows)
    all_read_rows = rows
    rows = [r for r in rows if str(r.get("environment") or "").strip().casefold() != "test"]
    test_rows_excluded = rows_read - len(rows)
    rows, bot_filtered_sessions = _filter_bot_like_sessions(rows)
    rows, repeats_collapsed = analytics_metrics.collapse_daily_repeats(rows)
    audience_rows = rows
    if since is not None:
        rows = [r for r in rows if _row_ts(r) >= since]
    lifecycle_rows: list[dict[str, Any]] = []
    billing_lifecycle: dict[str, Any] | None = None
    billing_unavailable = False
    if path is None and source == "supabase":
        lifecycle_rows, billing_lifecycle = _billing_lifecycle_rows(
            _fetch_billing_webhook_events(since_ts=since), rows
        )
        billing_unavailable = billing_read_failed()
    event_counts: dict[str, int] = {}
    for row in rows:
        event = la.normalize_event_name(str(row.get("event") or ""))
        if event:
            event_counts[event] = event_counts.get(event, 0) + 1

    # Shared stitched audience definition (modules/analytics_metrics.py, docs/analytics-metric-definitions.md):
    # DAU/WAU/MAU + separated sessions / visitors / registered / guest / engaged, recomputed from the SAME rows
    # so history and today are like-for-like. Calendar windows need >=30 days of rows; shorter report windows
    # simply see fewer days (flagged by window_key).
    audience_now = float(now if now is not None else time.time())
    # history: only for the full-retention window, where every historical MAU day has its 30 days of rows.
    audience = analytics_metrics.compute_audience_metrics(
        audience_rows, now=audience_now, history_days=60 if window_key == "all" else 0
    )
    audience["window_note"] = (
        "DAU/WAU/MAU are trailing UTC calendar windows over at least the last 30 days of rows whatever report window was "
        "asked for; the bot rule is decided over the same rows, so the numbers do not change with the window."
    )
    sample_funnel = analytics_metrics.sample_league_funnel(rows)
    try_funnel = analytics_metrics.try_link_funnel(rows)
    accounts = None
    if path is None and source == "supabase":
        accounts = account_acquisition.fetch_accounts(since)
    reconciliation = analytics_metrics.signup_reconciliation(rows, accounts)
    account_census = auth_account_census.get_census(now=audience_now) if path is None else {
        "available": False,
        "reason": "Local JSONL report; Supabase Auth is not read.",
    }
    auth_reconciliation = auth_account_census.reconcile_with_events(
        account_census, reconciliation, window_key=window_key
    )
    conversion = onboarding_funnel.build_onboarding_conversion(
        rows,
        now=audience_now,
        excluded={
            "rows_read": rows_read,
            "test_environment_rows": test_rows_excluded,
            "bot_like_sessions": bot_filtered_sessions,
            "daily_repeats_collapsed": repeats_collapsed,
            "internal_traffic": "dropped at write time (modules.launch_analytics.is_internal_analytics_traffic); not countable",
        },
        accounts_available=accounts is not None,
        read_truncated=bool(read_meta.get("truncated")),
        account_census=account_census,
        window_key=window_key,
    )
    data_freshness = _data_freshness(
        [r for r in all_read_rows if str(r.get("environment") or "").strip().casefold() != "test"],
        now=audience_now,
        window_key=window_key,
        saving_enabled=enabled,
        source=source,
    )

    modules = []
    adoption = la.feature_adoption_summary(rows=rows)
    for name, stats in sorted(
        adoption.items(),
        key=lambda item: (-int(item[1].get("views") or 0), item[0]),
    ):
        modules.append({"module": name, **stats})

    health = la.health_summary(rows=rows)
    buckets: dict[str, int] = {}
    for row in rows:
        event = la.normalize_event_name(str(row.get("event") or ""))
        if event != "startup_complete":
            continue
        props = row.get("props") if isinstance(row.get("props"), Mapping) else {}
        bucket = str(props.get("latency_bucket") or "unknown")
        buckets[bucket] = buckets.get(bucket, 0) + 1

    return {
        "window_key": window_key,
        "window_label": window_label(window_key),
        "measured": True,
        "available": True,
        "read_failed": False,
        "read_source": source,
        "event_count": len(rows),
        "fix_release": dict(FIX_RELEASE),
        "current_build": build_identity.resolve_build_identity().revision,
        "events_by_build": _events_by_build(rows),
        "audience": audience,
        "sample_league_funnel": sample_funnel,
        "try_link_funnel": try_funnel,
        "signup_reconciliation": reconciliation,
        # AUTHORITATIVE (Supabase Auth) account counts; keep separate from the event-based numbers above.
        "account_census": account_census,
        "auth_vs_events_reconciliation": auth_reconciliation,
        "onboarding_conversion": conversion,
        "data_freshness": data_freshness,
        "read_truncated": bool(read_meta.get("truncated")),
        "sessions": _unique_ids(rows, field="session_key") or _unique_ids(rows, field="anon_id"),
        "anonymous_users": _unique_ids(rows, field="anon_id"),
        "hashed_accounts": _unique_ids(rows, field="user_key")
        or _unique_ids(rows, field="account_hash"),
        "product_modules": modules,
        "decision_engagement": _decision_engagement(rows),
        "premium": _premium_rows(rows + lifecycle_rows, billing_unavailable),
        "billing_lifecycle": billing_lifecycle,
        "bot_filtered_sessions": bot_filtered_sessions,
        "checkout_intervals": _interval_counts(rows),
        "platforms": _platform_counts(rows),
        "feature_use": _feature_use_table(rows + lifecycle_rows),
        "onboarding_funnel": _onboarding_funnel(rows),
        "espn_import_outcomes": _espn_import_outcomes(rows),
        "beginner_path": _beginner_path(rows),
        "practice_season_funnel": _practice_season_funnel(rows),
        "errors": health.get("errors_by_class") or {},
        "error_sessions": health.get("error_sessions") or 0,
        "performance": health.get("performance") or {},
        "startup_latency_buckets": buckets,
        "storage": _storage_honesty(writes_enabled=enabled, path=local_path, source=source),
        "unavailable": (
            []
            if rows or source == "supabase" or local_path.is_file()
            else ["No analytics file on this host yet."]
        ),
        "partial_notes": (
            [
                f"WARNING: the read hit the {read_meta.get('row_cap')}-row cap, so the OLDEST rows of this window "
                "were dropped and every count below is a floor. Raise ANALYTICS_MAX_READ_ROWS or use a shorter window."
            ]
            if read_meta.get("truncated")
            else []
        )
        + [
            "Counts are measured events" + (
                " from the durable Supabase log." if source == "supabase"
                else " on this instance's JSONL."
            ),
            "Conversion rates are omitted because these counts cannot represent all users.",
            (
                f"Excluded {bot_filtered_sessions} likely bot/crawler session(s) from these counts "
                "(single SEO-page view, no referrer, no further activity in this window); "
                "known bot/crawler User-Agents are also excluded at write time -- see "
                "modules.launch_analytics.is_bot_user_agent and "
                "modules.founder_analytics._filter_bot_like_sessions."
            ),
        ]
        + (
            []
            if enabled
            else ["Event saving is OFF: set DYNASTYGM_LAUNCH_ANALYTICS=1 on the API to record new events."]
        ),
    }
