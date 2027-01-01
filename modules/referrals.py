"""Referral program: a unique per-user invite link, distinct-leaguemate
connection tracking, and a capped free-month GM Pro reward.

Referral code <-> owner: a bijective base62 encoding of the Supabase auth
``user_id`` (a UUID). Decoding the code recovers the referrer's user_id
directly, so no code -> owner lookup table is ever needed — the only
"pending" state the app needs before a brand-new visitor signs up is the one
short string this module caches in ``session_state``, nothing durable.

Everything that *is* durable is a key inside the already-established
per-user ``user_settings.settings`` JSONB blob — the exact same pattern
``modules.theme_mode`` / ``modules.user_preferences`` / ``modules.
trade_eval_usage`` already use. No new Supabase table.

Two settings keys, two different row owners:

- ``REFERRAL_ATTRIBUTION_KEY`` lives on the REFERRED user's own row: which
  referrer's code brought them in, written once (idempotency guard) so a
  later reconnect can never double-count the referrer.
- ``REFERRAL_PROGRAM_KEY`` lives on the REFERRER's own row: the distinct
  referred user_ids that have completed a Sleeper connection, plus the
  reward state computed from that count (``comp_months_granted``,
  ``comp_until``).

Writing the attribution flag is an ordinary own-row write with the referred
user's own access token (same shape as every other preference write in this
app). Crediting the REFERRER is a cross-row write with no access token
available for that other account at all — this app already has exactly that
shape in ``modules.stripe_webhook`` / ``modules.revenuecat_webhook``, which
update a *different* customer's ``profiles`` row from a backend process
holding only a Supabase service-role key, never that customer's own JWT.
``grant_referral_credit`` below reuses that identical service-role
GET-then-PATCH shape for the ``user_settings`` table. This is a best-effort,
low-contention counter (one Sleeper connection landing at a time in the
overwhelming common case), not a financial ledger — the same read-merge-
write trade-off this app already accepts for every other JSONB preference
(see ``modules.user_preferences.with_onboarding_dismissal`` and siblings).

Reward: once ``REFERRALS_PER_COMP_MONTH`` (5) distinct referred leaguemates
have each connected Sleeper, the referrer's ``comp_until`` extends by 30
days, stacking up to ``MAX_COMP_MONTHS`` (3) total free months (i.e. the
cap bites at the 15th distinct connection). The count and months granted are
both stored, so lowering the rate never revokes a month already granted
(2026-12-24: rate changed from 3 to 5 friends per month). Turning a live ``comp_until``
into an actual Pro grant is ``modules.premium.effective_entitlement``'s job
— see that module's docstring additions: a comp *only ever upgrades an
otherwise-Free resolved tier*, so an active paid Stripe subscription (which
already resolves Pro/Front Office) is never touched by this module.
"""

from __future__ import annotations

import uuid
from collections.abc import Mapping, MutableMapping
from datetime import datetime, timedelta, timezone
from typing import Any

import requests

from modules import account_store
from modules import app_config
from modules import auth_supabase
from modules import user_preferences

REFERRAL_QUERY_PARAM = "ref"
REFERRAL_PROGRAM_KEY = "referral_program"
REFERRAL_ATTRIBUTION_KEY = "referral_attribution"

REFERRALS_PER_COMP_MONTH = 5
MAX_COMP_MONTHS = 3
COMP_MONTH_DAYS = 30
CREDIT_WRITE_TRIES = 3

# session_state keys — session-only, never persisted directly.
PENDING_CODE_SESSION_KEY = "_pending_referral_code"
PENDING_REFERRER_SESSION_KEY = "_pending_referrer_user_id"

_BASE62_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
_BASE62_INDEX = {char: index for index, char in enumerate(_BASE62_ALPHABET)}


def _safe_text(value: Any, default: str = "") -> str:
    if value is None:
        return default
    text = str(value).strip()
    return text if text else default


def _is_mapping(value: Any) -> bool:
    return isinstance(value, Mapping)


# --------------------------------------------------------------------------
# Referral code <-> user_id (bijective, no lookup table required).


def _to_base62(number: int) -> str:
    if number <= 0:
        return _BASE62_ALPHABET[0]
    base = len(_BASE62_ALPHABET)
    digits: list[str] = []
    while number:
        number, remainder = divmod(number, base)
        digits.append(_BASE62_ALPHABET[remainder])
    return "".join(reversed(digits))


def _from_base62(text: str) -> int | None:
    base = len(_BASE62_ALPHABET)
    total = 0
    for char in text:
        digit = _BASE62_INDEX.get(char)
        if digit is None:
            return None
        total = total * base + digit
    return total


def referral_code_for_user(user_id: Any) -> str:
    """Stable, unique, reversible code for one Supabase auth ``user_id``.

    Bijective with the UUID: decoding the code *is* the owner lookup, so
    this never needs a durable code -> owner mapping of its own.
    """

    text = _safe_text(user_id)
    try:
        parsed = uuid.UUID(text)
    except (ValueError, AttributeError, TypeError):
        return ""
    return _to_base62(parsed.int)


def referrer_user_id_from_code(code: Any) -> str:
    """Inverse of ``referral_code_for_user``. "" for anything invalid."""

    text = _safe_text(code)
    if not text:
        return ""
    number = _from_base62(text)
    if number is None:
        return ""
    try:
        return str(uuid.UUID(int=number))
    except (ValueError, OverflowError):
        return ""


def referral_link(user_id: Any, *, base_url: str = "") -> str:
    """The full shareable invite URL for one signed-in user. "" if invalid."""

    code = referral_code_for_user(user_id)
    if not code:
        return ""
    clean_base = _safe_text(base_url).rstrip("/") or app_config.app_base_url()
    return f"{clean_base}/?{REFERRAL_QUERY_PARAM}={code}"


# --------------------------------------------------------------------------
# Arrival capture — session-only until the visitor authenticates.


def _first_query_value(raw: Any) -> str:
    if isinstance(raw, (list, tuple)):
        return _safe_text(raw[0]) if raw else ""
    return _safe_text(raw)


def capture_referral_code(raw_query_value: Any, session_state: MutableMapping[str, Any]) -> None:
    """Session-only capture of a visiting ``?ref=`` code.

    Pure with respect to ``session_state`` — callers read the ``?ref=`` query value
    themselves and pass it in, so this stays unit-testable with a plain dict. Never
    attributes a user to themselves, and silently ignores an invalid or
    missing code (never raises, never clears an already-pending code on a
    blank re-read).
    """

    code = _first_query_value(raw_query_value)
    if not code:
        return
    referrer_user_id = referrer_user_id_from_code(code)
    if not referrer_user_id:
        return
    auth_session = session_state.get("auth_session")
    auth_session = auth_session if _is_mapping(auth_session) else {}
    account_profile = session_state.get("account_profile")
    account_profile = account_profile if _is_mapping(account_profile) else {}
    current_user_id = _safe_text(auth_session.get("user_id") or account_profile.get("user_id"))
    if current_user_id and current_user_id == referrer_user_id:
        return
    session_state[PENDING_CODE_SESSION_KEY] = code
    session_state[PENDING_REFERRER_SESSION_KEY] = referrer_user_id


# --------------------------------------------------------------------------
# Referred user's own one-time attribution marker.


def attribution_record(user_settings: Mapping[str, Any] | None) -> dict:
    raw = user_preferences.preference_values(user_settings).get(REFERRAL_ATTRIBUTION_KEY)
    return dict(raw) if _is_mapping(raw) else {}


def with_attribution_recorded(
    user_settings: Mapping[str, Any] | None,
    *,
    referrer_user_id: str,
    code: str,
    now: datetime | None = None,
) -> dict:
    """Merge the referred user's own one-time attribution marker."""

    current_time = now or datetime.now(timezone.utc)
    merged = user_preferences.preference_values(user_settings)
    merged[REFERRAL_ATTRIBUTION_KEY] = {
        "referrer_user_id": _safe_text(referrer_user_id),
        "code": _safe_text(code),
        "connected_recorded": True,
        "attributed_at": current_time.isoformat(),
    }
    return {"settings": merged}


def persist_attribution(
    *,
    config: dict,
    session_state: MutableMapping[str, Any],
    referrer_user_id: str,
    code: str,
) -> str:
    """Persist the referred user's own attribution marker. "" on success."""

    user_id = auth_supabase.current_user_id(session_state)
    access_token = auth_supabase.current_access_token(session_state)
    if not user_id or not access_token:
        return "Authentication is required."
    updated = with_attribution_recorded(
        session_state.get("account_user_settings"),
        referrer_user_id=referrer_user_id,
        code=code,
    )
    payload = account_store.build_user_settings_payload(user_id=user_id, settings=updated["settings"])
    saved, error = account_store.upsert_user_settings(config, access_token, payload)
    if saved:
        session_state["account_user_settings"] = payload
        return ""
    return error


# --------------------------------------------------------------------------
# Referrer's own reward state — distinct connected count + comp window.


def program_state(user_settings: Mapping[str, Any] | None) -> dict:
    raw = user_preferences.preference_values(user_settings).get(REFERRAL_PROGRAM_KEY)
    return dict(raw) if _is_mapping(raw) else {}


def _parse_iso(value: Any) -> datetime | None:
    text = _safe_text(value)
    if not text:
        return None
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def with_referral_connection_recorded(
    referrer_settings: Mapping[str, Any] | None,
    *,
    referred_user_id: str,
    now: datetime | None = None,
) -> dict:
    """Pure reward computation, the single source of truth for the 5-referral
    threshold and the 3-free-month cap. ``grant_referral_credit`` persists
    exactly what this returns; keep the two in lockstep.

    Idempotent: re-recording an already-counted ``referred_user_id`` is a
    no-op (``already_counted=True``) so a retried/duplicate credit call can
    never inflate the count or grant an extra month.
    """

    current_time = now or datetime.now(timezone.utc)
    merged = user_preferences.preference_values(referrer_settings)
    program = program_state(referrer_settings)
    referred_ids = [
        _safe_text(value) for value in (program.get("referred_user_ids") or []) if _safe_text(value)
    ]
    referred_clean = _safe_text(referred_user_id)
    if not referred_clean or referred_clean in referred_ids:
        return {"settings": merged, "already_counted": True, "program": program}

    referred_ids.append(referred_clean)
    connected_count = len(referred_ids)
    comp_months_granted = max(0, int(program.get("comp_months_granted") or 0))
    comp_until = _parse_iso(program.get("comp_until"))

    if connected_count % REFERRALS_PER_COMP_MONTH == 0 and comp_months_granted < MAX_COMP_MONTHS:
        comp_months_granted += 1
        base = comp_until if comp_until and comp_until > current_time else current_time
        comp_until = base + timedelta(days=COMP_MONTH_DAYS)

    new_program = {
        "referred_user_ids": referred_ids,
        "connected_count": connected_count,
        "comp_months_granted": comp_months_granted,
        "comp_until": comp_until.isoformat() if comp_until else None,
    }
    merged[REFERRAL_PROGRAM_KEY] = new_program
    return {"settings": merged, "already_counted": False, "program": new_program}


_VERIFIED_PROVIDERS = frozenset({"apple", "google"})


def referred_user_counts(user: Mapping[str, Any] | None) -> bool:
    """Whether a referred account may earn its referrer credit.

    Anonymous guests never count. A real account counts once it has a verified email, or signed in with Apple or
    Google (those providers verify the identity themselves). ``user`` is the GoTrue user the bearer token resolved to.
    """

    if not _is_mapping(user):
        return False
    if user.get("is_anonymous") is True:
        return False
    if _safe_text(user.get("email_confirmed_at")) or _safe_text(user.get("confirmed_at")):
        return True
    metadata = user.get("app_metadata") if _is_mapping(user.get("app_metadata")) else {}
    providers = {_safe_text(metadata.get("provider")).lower()}
    providers.update(_safe_text(p).lower() for p in (metadata.get("providers") or []) if isinstance(p, str))
    for identity in user.get("identities") or []:
        if _is_mapping(identity):
            providers.add(_safe_text(identity.get("provider")).lower())
    return bool(providers & _VERIFIED_PROVIDERS)


def comp_is_active(user_settings: Mapping[str, Any] | None, *, now: datetime | None = None) -> bool:
    """True when this account currently holds a live referral comp window."""

    current_time = now or datetime.now(timezone.utc)
    comp_until = _parse_iso(program_state(user_settings).get("comp_until"))
    return bool(comp_until and comp_until > current_time)


def comp_months_remaining_capacity(user_settings: Mapping[str, Any] | None) -> int:
    """How many more comp months this account could still earn (0..MAX)."""

    granted = max(0, int(program_state(user_settings).get("comp_months_granted") or 0))
    return max(0, MAX_COMP_MONTHS - granted)


def reward_progress(connected_count: Any, comp_months_granted: Any) -> dict:
    """Progress toward the next free month, for the invite card.

    ``progress_toward_next_month`` is "2" in "2 of 5"; ``referrals_needed_for_next_month``
    is 0 once the month cap is reached. Grant timing in
    ``with_referral_connection_recorded`` is the next multiple of
    ``REFERRALS_PER_COMP_MONTH``, so this stays correct for accounts that
    earned months under the older 3-per-month rule.
    """

    count = max(0, int(connected_count or 0))
    granted = max(0, int(comp_months_granted or 0))
    if granted >= MAX_COMP_MONTHS:
        progress, needed = 0, 0
    else:
        progress = count % REFERRALS_PER_COMP_MONTH
        needed = REFERRALS_PER_COMP_MONTH - progress
    return {
        "progress_toward_next_month": progress,
        "referrals_needed_for_next_month": needed,
        "max_referrals_rewarded": REFERRALS_PER_COMP_MONTH * MAX_COMP_MONTHS,
    }


# --------------------------------------------------------------------------
# Cross-row referrer credit via Supabase service role. Same shape as
# modules.stripe_webhook.update_profile_entitlement / modules.
# revenuecat_webhook writing a *different* account's row from a backend
# process holding no access token for that account.


def _service_role_config(*, environ: dict | None = None, secrets: Any = None) -> dict:
    return {
        "url": app_config.config_value("SUPABASE_URL", environ=environ, secrets=secrets),
        "service_role_key": app_config.config_value(
            "SUPABASE_SERVICE_ROLE_KEY", environ=environ, secrets=secrets
        ),
    }


def _service_role_headers(config: Mapping[str, Any]) -> dict:
    key = _safe_text(config.get("service_role_key"))
    return {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
    }


def grant_referral_credit(
    *,
    config: Mapping[str, Any],
    referrer_user_id: str,
    referred_user_id: str,
    request_session: Any = requests,
    now: datetime | None = None,
) -> tuple[bool, str]:
    """Best-effort cross-row credit to the referrer. Never raises.

    Fail-soft by design, the same posture every other growth/analytics
    counter in this app takes: the caller (``handle_sleeper_connected``)
    always lets the referred user's own Sleeper connection succeed
    regardless of what this returns.
    """

    url = _safe_text(config.get("url"))
    service_role_key = _safe_text(config.get("service_role_key"))
    referrer_clean = _safe_text(referrer_user_id)
    referred_clean = _safe_text(referred_user_id)
    if not url or not service_role_key:
        return False, "Referral credit is not configured."
    if not referrer_clean or not referred_clean or referrer_clean == referred_clean:
        return False, "Invalid referral pair."

    base = auth_supabase.normalize_supabase_project_url(url)
    headers = _service_role_headers(config)
    rows_url = (
        f"{base}/rest/v1/user_settings?user_id=eq.{referrer_clean}&select=user_id,settings&limit=1"
    )

    def read_settings() -> tuple[dict | None, str]:
        try:
            response = request_session.get(rows_url, headers=headers, timeout=15)
        except Exception:
            return None, "Could not reach Supabase table storage."
        if response.status_code >= 400:
            return None, f"HTTP {response.status_code}"
        try:
            rows = response.json()
        except Exception:
            rows = []
        if isinstance(rows, list) and rows and isinstance(rows[0], Mapping) and _is_mapping(rows[0].get("settings")):
            return {"settings": rows[0]["settings"]}, ""
        return {}, ""

    # The row is read, merged and written whole (no new SQL for a compare-and-set), so two friends landing at the same
    # moment could overwrite each other. Each write is therefore read back, and a credit that is not there is applied again
    # on a fresh read (a few times at most). What stays: a lost update that also loses all of those re-checks, which the
    # friend's own retry (the marker is only written after a credit that is confirmed) then repairs.
    last_error = "The credit could not be confirmed."
    for _attempt in range(CREDIT_WRITE_TRIES):
        current_settings, read_error = read_settings()
        if current_settings is None:
            return False, read_error
        updated = with_referral_connection_recorded(current_settings, referred_user_id=referred_clean, now=now)
        if updated.get("already_counted"):
            return True, ""
        payload = {"user_id": referrer_clean, "settings": updated["settings"]}
        try:
            write_response = request_session.post(
                f"{base}/rest/v1/user_settings?on_conflict=user_id",
                headers={**headers, "Prefer": "resolution=merge-duplicates,return=minimal"},
                json=payload,
                timeout=15,
            )
        except Exception:
            return False, "Could not reach Supabase table storage."
        if write_response.status_code >= 400:
            return False, f"HTTP {write_response.status_code}"
        confirmed, read_error = read_settings()
        if confirmed is None:
            return False, read_error
        if referred_clean in (program_state(confirmed).get("referred_user_ids") or []):
            return True, ""
    return False, last_error


def settle_referral(
    *,
    config: dict,
    session_state: MutableMapping[str, Any],
    referrer_user_id: str,
    code: str,
    referred_user_id: str,
    service_config: Mapping[str, Any] | None = None,
) -> tuple[bool, str]:
    """Credit the referrer, THEN write the friend's own marker. (settled, customer-safe error).

    The credit is idempotent on the friend's id (a repeat is a no-op that still answers success), the marker is what stops
    later calls, and it is written last. So whichever step fails, a retry finishes the job: a failed credit leaves no
    marker, a failed marker leaves a credit that the retry finds already counted. They can never end up out of step in
    the one direction that loses a friend (marker present, credit missing)."""

    credit_config = service_config if service_config is not None else _service_role_config()
    granted, credit_error = grant_referral_credit(
        config=credit_config, referrer_user_id=referrer_user_id, referred_user_id=referred_user_id,
    )
    if not granted:
        return False, credit_error or "The invite could not be credited yet."
    attribution_error = persist_attribution(
        config=config, session_state=session_state, referrer_user_id=referrer_user_id, code=code,
    )
    if attribution_error:
        return False, attribution_error
    return True, ""


def redeem_for_account(
    *,
    config: dict,
    user: Mapping[str, Any],
    code: Any,
    settings_row: Mapping[str, Any] | None,
    has_sleeper_league: bool,
    service_config: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """The one redeem decision, made only from what the server holds about this account.

    A friend counts once their account is real (not a guest, verified email or Apple/Google) AND a Sleeper league is saved on
    it (``has_sleeper_league``, read by the caller from the account's own saved leagues). Never the referrer themselves.
    ``settled`` tells the client it may forget the code: true for a credit made now, one made before, a code that can never
    count (invalid, own); false when it should be kept and tried again (not a real account yet, no Sleeper league yet, a
    storage hiccup). Safe to call any number of times, from any number of devices."""

    clean = _safe_text(code)
    referrer = referrer_user_id_from_code(clean)
    if not clean or not referrer:
        return {"status": "invalid", "settled": True, "ok": False, "message": ""}
    user_id = _safe_text(user.get("id")) if _is_mapping(user) else ""
    if not user_id:
        return {"status": "not_real", "settled": False, "ok": False, "message": ""}
    if user_id == referrer:
        return {"status": "self", "settled": True, "ok": False, "message": ""}
    if not referred_user_counts(user):
        return {"status": "not_real", "settled": False, "ok": False, "message": ""}
    if attribution_record(settings_row).get("connected_recorded"):
        return {"status": "already", "settled": True, "ok": True, "message": ""}
    if not has_sleeper_league:
        return {"status": "no_league", "settled": False, "ok": False, "message": ""}
    session_state: dict[str, Any] = {
        "auth_session": {"user_id": user_id, "access_token": _safe_text(user.get("_access_token"))},
        "account_user_settings": settings_row,
    }
    settled, error = settle_referral(
        config=config, session_state=session_state, referrer_user_id=referrer, code=clean,
        referred_user_id=user_id, service_config=service_config,
    )
    if not settled:
        return {"status": "error", "settled": False, "ok": False, "message": error}
    return {"status": "counted", "settled": True, "ok": True, "message": ""}


# --------------------------------------------------------------------------
# Wiring: call right after the existing `sleeper_connected` analytics event.


def handle_sleeper_connected(
    *,
    config: dict,
    session_state: MutableMapping[str, Any],
    service_config: Mapping[str, Any] | None = None,
) -> str:
    """Attribute + credit a pending referral once Sleeper connects.

    Call this right after the existing ``sleeper_connected`` analytics
    event fires (``app.load_leagues_for_username``). Idempotent and
    fail-soft: every branch either does nothing or persists a one-time
    marker, so a repeated call (the same session re-submitting the same
    username, or a later session reconnecting) can never double-count the
    referrer. Returns "" on success or benign no-op; a non-empty string is
    a customer-safe error that never blocks the caller's own Sleeper
    connection — it is purely informational.
    """

    pending_code = _safe_text(session_state.get(PENDING_CODE_SESSION_KEY))
    pending_referrer = _safe_text(session_state.get(PENDING_REFERRER_SESSION_KEY)) or (
        referrer_user_id_from_code(pending_code)
    )
    if not pending_code or not pending_referrer:
        return ""

    referred_user_id = auth_supabase.current_user_id(session_state)
    access_token = auth_supabase.current_access_token(session_state)
    if not referred_user_id or not access_token:
        # Not authenticated yet (guest Sleeper lookup) — keep the pending
        # marker for the rerun right after sign-up/sign-in completes.
        return ""
    if referred_user_id == pending_referrer:
        session_state.pop(PENDING_CODE_SESSION_KEY, None)
        session_state.pop(PENDING_REFERRER_SESSION_KEY, None)
        return ""

    if attribution_record(session_state.get("account_user_settings")).get("connected_recorded"):
        session_state.pop(PENDING_CODE_SESSION_KEY, None)
        session_state.pop(PENDING_REFERRER_SESSION_KEY, None)
        return ""

    credit_config = service_config if service_config is not None else _service_role_config()
    settled, settle_error = settle_referral(
        config=config, session_state=session_state, referrer_user_id=pending_referrer, code=pending_code,
        referred_user_id=referred_user_id, service_config=credit_config,
    )
    if not settled:
        return settle_error  # the pending code stays: the next try credits (idempotently) and then marks
    session_state.pop(PENDING_CODE_SESSION_KEY, None)
    session_state.pop(PENDING_REFERRER_SESSION_KEY, None)

    try:
        from modules import launch_analytics

        launch_analytics.track_event(
            "referral_connected",
            props=launch_analytics.build_context_props(
                session_state, source_surface="sleeper_connect"
            ),
            once_key=f"referral_connected:{referred_user_id}",
            state=session_state,
        )
    except Exception:
        pass

    return ""
