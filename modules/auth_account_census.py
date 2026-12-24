"""Authoritative account census from Supabase Auth (2026-12).

WHY THIS EXISTS (root cause of "1 permanent registration, 0 signup events"):
the Founder Analytics registration numbers were never read from Supabase Auth. They came from two derived,
event-driven sources, both of which only know about an account if that account's CLIENT later sent an analytics
event to this API:

  1. ``account_acquisition`` rows (modules/account_acquisition.py) are written by
     ``record_account_acquisition`` ONLY from POST /v1/analytics/event, and only when analytics writes are enabled
     (``la.analytics_enabled()``) and Supabase is configured. An account that signs up but never fires a later
     authenticated event (closed the tab, ad blocker, offline, analytics disabled on the box, event rejected by
     the bot/internal filters) never gets a row.
  2. ``fetch_accounts`` filters those rows by ``first_seen_at`` (when ANALYTICS first saw the account), not by the
     real Auth ``created_at``. Accounts created before the table existed, or first seen after the report window,
     land in the wrong window or in none.
  3. ``signup_completed`` is a CLIENT event (web-next AuthContext, mobile AuthContext), one per account per
     device, dropped when the event call fails or the session is unauthenticated. Guest upgrades emit it only
     if the client sees the upgrade transition.

``analytics_metrics.signup_reconciliation`` then derives "registered accounts" from (1), so every account that
is missing from (1) is missing from the report. Supabase Auth (GET /auth/v1/admin/users) has no such gaps, so
this module is the authority for account EXISTENCE and CREATION TIME. Event-based signup/acquisition numbers stay
in the report as a separate, clearly labelled measurement; they are never summed with these.

Privacy: only aggregate counts leave this module. Emails, user ids and names are read in memory to classify and
are never placed in the returned census. Privileged key stays server-side (same SUPABASE_URL /
SUPABASE_SERVICE_ROLE_KEY config the analytics module already uses).
"""

from __future__ import annotations

import threading
import time
from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Iterable, Mapping

from modules import supabase_http

from modules import launch_analytics as la

# Single config list for the internal/developer/test rule. Edit here only.
INTERNAL_EMAIL_DOMAINS: tuple[str, ...] = ("example.com", "yawcompany.com")
# app_metadata / user_metadata keys that flag an account as test/internal when truthy.
INTERNAL_METADATA_FLAGS: tuple[str, ...] = ("test", "is_test", "test_account", "internal", "developer")

PROVIDERS = ("email", "google", "apple", "other")
WINDOWS: tuple[tuple[str, int], ...] = (("1h", 3600), ("24h", 86400), ("7d", 7 * 86400), ("30d", 30 * 86400))
HISTORY_DAYS = 30
PAGE_SIZE = 1000
MAX_PAGES = 500
CACHE_TTL_S = 120.0
FULL_RESYNC_S = 3600.0
# An identity created more than this long after the account itself marks a guest->permanent upgrade.
CONVERSION_GRACE_S = 5.0
INCREMENTAL_OVERLAP_S = 300.0  # re-read accounts this close to the watermark (clock skew)

Fetcher = Callable[[int, int], list[dict[str, Any]] | None]


def parse_ts(value: Any) -> float | None:
    text = str(value or "").strip()
    if not text:
        return None
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.timestamp()


def _truthy_flag(meta: Any) -> bool:
    if not isinstance(meta, Mapping):
        return False
    return any(meta.get(k) is True or str(meta.get(k)).strip().casefold() in {"true", "1", "yes"} for k in INTERNAL_METADATA_FLAGS)


def is_internal(user: Mapping[str, Any]) -> bool:
    email = str(user.get("email") or "").strip().casefold()
    domain = email.rpartition("@")[2] if "@" in email else ""
    if domain and domain in {d.casefold() for d in INTERNAL_EMAIL_DOMAINS}:
        return True
    return _truthy_flag(user.get("app_metadata")) or _truthy_flag(user.get("user_metadata"))


def _provider_of(name: str) -> str:
    name = name.strip().casefold()
    return name if name in {"email", "google", "apple"} else "other"


def identity_providers(user: Mapping[str, Any]) -> list[str]:
    """Real (non-anonymous) providers, from identities first, app_metadata as fallback. Missing email is NOT a signal."""

    found: list[str] = []
    for ident in user.get("identities") or []:
        if isinstance(ident, Mapping):
            p = str(ident.get("provider") or "").strip().casefold()
            if p and p != "anonymous":
                found.append(p)
    if not found:
        meta = user.get("app_metadata") if isinstance(user.get("app_metadata"), Mapping) else {}
        providers = meta.get("providers") if isinstance(meta.get("providers"), list) else []
        found = [str(p).strip().casefold() for p in [meta.get("provider"), *providers] if str(p or "").strip()]
        found = [p for p in found if p != "anonymous"]
    return found


def classify(user: Mapping[str, Any]) -> dict[str, Any] | None:
    """Compact, identifier-free record for one Auth user, or None when it has no usable created_at."""

    created = parse_ts(user.get("created_at"))
    if created is None:
        return None
    providers = identity_providers(user)
    # Anonymous = GoTrue's own flag (or no real identity AND an explicit anonymous provider). Never "no email".
    anon_flag = user.get("is_anonymous") is True
    meta = user.get("app_metadata") if isinstance(user.get("app_metadata"), Mapping) else {}
    anon = anon_flag or (not providers and str(meta.get("provider") or "").casefold() == "anonymous")
    provider = _provider_of(providers[0]) if providers else "other"
    converted_at: float | None = None
    if not anon and providers:
        ident_times = [
            parse_ts(i.get("created_at"))
            for i in user.get("identities") or []
            if isinstance(i, Mapping) and str(i.get("provider") or "").casefold() != "anonymous"
        ]
        ident_times = [t for t in ident_times if t is not None]
        if ident_times and min(ident_times) - created > CONVERSION_GRACE_S:
            converted_at = min(ident_times)
    banned = parse_ts(user.get("banned_until"))
    return {
        "created": created,
        "kind": "anonymous" if anon else "permanent",
        "provider": "anonymous" if anon else provider,
        "internal": is_internal(user),
        "converted_at": converted_at,
        "disabled": banned is not None and banned > time.time(),
        "deleted": bool(user.get("deleted_at")),
    }


def _day(ts: float) -> str:
    return datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%Y-%m-%d")


def build_census(records: Iterable[Mapping[str, Any]], *, now: float | None = None) -> dict[str, Any]:
    """Pure aggregation over classified records. Internal/test and deleted accounts are excluded from every headline
    number and reported once, separately, under ``excluded``."""

    now = float(now if now is not None else time.time())
    recs = list(records)
    counted = [r for r in recs if not r["internal"] and not r["deleted"]]
    perm = [r for r in counted if r["kind"] == "permanent"]
    anon = [r for r in counted if r["kind"] == "anonymous"]
    converted = [r for r in perm if r["converted_at"] is not None]

    def in_range(items: Iterable[Mapping[str, Any]], key: str, lo: float, hi: float) -> int:
        return sum(1 for r in items if r[key] is not None and lo <= r[key] < hi)

    windows: dict[str, Any] = {}
    for key, secs in WINDOWS:
        cur_lo, prev_lo = now - secs, now - 2 * secs
        windows[key] = {
            "new_permanent": in_range(perm, "created", cur_lo, now + 1),
            "new_permanent_previous": in_range(perm, "created", prev_lo, cur_lo),
            "new_anonymous": in_range(anon, "created", cur_lo, now + 1),
            "new_anonymous_previous": in_range(anon, "created", prev_lo, cur_lo),
            "guest_conversions": in_range(converted, "converted_at", cur_lo, now + 1),
            "guest_conversions_previous": in_range(converted, "converted_at", prev_lo, cur_lo),
            "new_permanent_by_provider": {
                p: sum(1 for r in perm if r["provider"] == p and cur_lo <= r["created"] < now + 1) for p in PROVIDERS
            },
        }

    today = datetime.fromtimestamp(now, tz=timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    days = [(today - timedelta(days=i)).strftime("%Y-%m-%d") for i in range(HISTORY_DAYS - 1, -1, -1)]
    hist: dict[str, Counter] = {d: Counter() for d in days}
    for r in perm:
        d = _day(r["created"])
        if d in hist:
            hist[d]["permanent"] += 1
            hist[d]["permanent_" + r["provider"]] += 1
    for r in anon:
        d = _day(r["created"])
        if d in hist:
            hist[d]["anonymous"] += 1
    for r in converted:
        d = _day(r["converted_at"])
        if d in hist:
            hist[d]["conversions"] += 1
    history = [
        {
            "date": d,
            "new_permanent": hist[d]["permanent"],
            "new_anonymous": hist[d]["anonymous"],
            "guest_conversions": hist[d]["conversions"],
            "new_permanent_by_provider": {p: hist[d]["permanent_" + p] for p in PROVIDERS},
        }
        for d in days
    ]
    return {
        "total_permanent": len(perm),
        "total_anonymous": len(anon),
        "total_guest_conversions": len(converted),
        "permanent_by_provider": {p: sum(1 for r in perm if r["provider"] == p) for p in PROVIDERS},
        "disabled_permanent": sum(1 for r in perm if r["disabled"]),
        "windows": windows,
        "daily_history": history,
        "excluded": {
            "internal_test_permanent": sum(1 for r in recs if r["internal"] and r["kind"] == "permanent" and not r["deleted"]),
            "internal_test_anonymous": sum(1 for r in recs if r["internal"] and r["kind"] == "anonymous" and not r["deleted"]),
            "deleted": sum(1 for r in recs if r["deleted"]),
            "internal_email_domains": list(INTERNAL_EMAIL_DOMAINS),
        },
    }


class _Store:
    """In-process compact store (id -> record) so a refresh can be incremental. Never serialised or returned."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.records: dict[str, dict[str, Any]] = {}
        self.last_full = 0.0
        self.watermark = 0.0
        self.census: dict[str, Any] | None = None
        self.census_at = 0.0


_STORE = _Store()


def reset_cache() -> None:
    global _STORE
    _STORE = _Store()


def _admin_fetcher() -> Fetcher | None:
    config = la.load_analytics_supabase_config()
    if not config.configured:
        return None

    def fetch(page: int, per_page: int) -> list[dict[str, Any]] | None:
        try:
            resp = supabase_http.get(
                f"{config.url.rstrip('/')}/auth/v1/admin/users",
                headers=la._analytics_supabase_headers(config),
                params={"page": str(page), "per_page": str(per_page)},
                timeout=20,
            )
            if resp.status_code >= 400:
                return None
            body = resp.json()
            users = body.get("users") if isinstance(body, dict) else body
            return [u for u in users if isinstance(u, dict)] if isinstance(users, list) else None
        except Exception:
            return None

    return fetch


def refresh(fetcher: Fetcher, *, now: float, full: bool) -> bool:
    """Page through Auth. Incremental mode stops at the first page whose users were ALL created before the watermark
    (GoTrue lists newest first); a periodic full pass picks up upgrades/deletions of older accounts."""

    store = _STORE
    seen: dict[str, dict[str, Any]] = {}
    newest = store.watermark
    for page in range(1, MAX_PAGES + 1):
        users = fetcher(page, PAGE_SIZE)
        if users is None:
            return False
        page_new = False
        for u in users:
            rec = classify(u)
            uid = str(u.get("id") or "")
            if rec is None or not uid:
                continue
            seen[uid] = rec
            newest = max(newest, rec["created"])
            if full or rec["created"] >= store.watermark - INCREMENTAL_OVERLAP_S:
                page_new = True
        if len(users) < PAGE_SIZE or (not full and not page_new):
            break
    with store.lock:
        if full:
            store.records = seen
            store.last_full = now
        else:
            store.records.update(seen)
        store.watermark = newest
    return True


def get_census(*, now: float | None = None, fetcher: Fetcher | None = None) -> dict[str, Any]:
    """Cached census. Never raises; ``available`` False with a reason when Auth cannot be read."""

    now = float(now if now is not None else time.time())
    store = _STORE
    if store.census is not None and now - store.census_at < CACHE_TTL_S:
        return store.census
    fetch = fetcher or _admin_fetcher()
    if fetch is None:
        return {"available": False, "reason": "Supabase service configuration is not present on this host."}
    full = now - store.last_full >= FULL_RESYNC_S or not store.records
    if not refresh(fetch, now=now, full=full):
        if store.census is not None:
            return {**store.census, "stale": True}
        return {"available": False, "reason": "Supabase Auth admin listing failed."}
    with store.lock:
        census = build_census(store.records.values(), now=now)
    census.update(
        {
            "available": True,
            "source": "supabase_auth_admin",
            "generated_at": datetime.fromtimestamp(now, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "refresh_mode": "full" if full else "incremental",
            "accounts_read": len(store.records),
        }
    )
    store.census, store.census_at = census, now
    return census


def reconcile_with_events(
    census: Mapping[str, Any], event_reconciliation: Mapping[str, Any], *, window_key: str
) -> dict[str, Any]:
    """Side-by-side of Auth truth vs the event/acquisition measurements for the SAME report window.

    ``gap`` is Auth permanent accounts minus what the event-based pipeline saw: the size of the measurement hole,
    not a count of real accounts. Windows other than 24h/7d/30d (and "all") have no Auth equivalent here.
    """

    if not census.get("available"):
        return {"available": False, "reason": census.get("reason", "Auth census unavailable.")}
    if window_key == "all":
        auth_n = census.get("total_permanent")
    else:
        auth_n = (census.get("windows", {}).get(window_key) or {}).get("new_permanent")
    if auth_n is None:
        return {"available": False, "reason": f"No Auth window for {window_key}."}
    events = event_reconciliation.get("signup_events_distinct")
    acq = event_reconciliation.get("accounts_created_registered")
    out: dict[str, Any] = {
        "available": True,
        "window_key": window_key,
        "auth_permanent_accounts": auth_n,
        "signup_completed_events_distinct": events,
        "acquisition_registered_accounts": acq,
        "gap_vs_signup_events": max(0, auth_n - int(events or 0)),
        "gap_vs_acquisition": None if acq is None else max(0, auth_n - int(acq)),
        "note": "Auth counts exclude internal/test accounts; event counts are client-reported and incomplete by design.",
    }
    return out
