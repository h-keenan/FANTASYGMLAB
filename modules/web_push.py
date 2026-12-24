"""Browser (Web Push) subscriptions and delivery.

Twin of modules/push_tokens.py for browsers. Everything is a no-op until the
flag DYNASTYGM_WEB_PUSH_V1 is on AND the VAPID keys are set, so merging this
changes nothing in production. Delivery needs the optional ``pywebpush``
package; without it the sender reports "not_available" instead of raising.

Env (set on the box): DYNASTYGM_WEB_PUSH_V1=1, DYNASTYGM_VAPID_PUBLIC_KEY,
DYNASTYGM_VAPID_PRIVATE_KEY, DYNASTYGM_VAPID_SUBJECT (mailto: or https: URL).
Table: docs/supabase_web_push_subscriptions.sql.
"""

from __future__ import annotations

import json
from typing import Any, Mapping

from modules import account_store, app_config

SUBSCRIPTIONS_TABLE = "web_push_subscriptions"
FLAG = "DYNASTYGM_WEB_PUSH_V1"
PUBLIC_KEY_ENV = "DYNASTYGM_VAPID_PUBLIC_KEY"
PRIVATE_KEY_ENV = "DYNASTYGM_VAPID_PRIVATE_KEY"
SUBJECT_ENV = "DYNASTYGM_VAPID_SUBJECT"


def _text(value: object) -> str:
    return str(value).strip() if value is not None else ""


def public_key() -> str:
    return _text(app_config.config_value(PUBLIC_KEY_ENV))


def enabled() -> bool:
    """Flag on and both VAPID keys present."""

    return bool(
        app_config.config_bool(FLAG)
        and public_key()
        and _text(app_config.config_value(PRIVATE_KEY_ENV))
    )


def is_valid_endpoint(value: object) -> bool:
    return _text(value).startswith("https://")


def register_subscription(
    config: Mapping[str, Any],
    access_token: str,
    *,
    user_id: str,
    endpoint: str,
    p256dh: str,
    auth: str,
    user_agent: str = "",
) -> tuple[bool, str]:
    if not enabled():
        return False, "disabled"
    ep, uid, key, secret = _text(endpoint), _text(user_id), _text(p256dh), _text(auth)
    if not uid or not key or not secret or not is_valid_endpoint(ep):
        return False, "invalid_subscription"
    payload = {
        "endpoint": ep,
        "user_id": uid,
        "p256dh": key,
        "auth": secret,
        "user_agent": _text(user_agent)[:200],
    }
    return account_store.upsert_row(dict(config), access_token, SUBSCRIPTIONS_TABLE, payload, on_conflict="endpoint")


def unregister_subscription(
    config: Mapping[str, Any], access_token: str, *, user_id: str, endpoint: str
) -> tuple[bool, str]:
    ep, uid = _text(endpoint), _text(user_id)
    if not uid or not is_valid_endpoint(ep):
        return False, "invalid_subscription"
    return account_store.delete_rows(
        dict(config),
        access_token,
        SUBSCRIPTIONS_TABLE,
        query=f"user_id=eq.{uid}&endpoint=eq.{account_store.pg_eq(ep)}",
    )


def fetch_subscriptions_for_user(
    config: Mapping[str, Any], access_token: str, *, user_id: str
) -> tuple[list[dict[str, str]], str]:
    rows, error = account_store.fetch_rows(
        dict(config), access_token, SUBSCRIPTIONS_TABLE, user_id=user_id, extra_query="select=endpoint,p256dh,auth"
    )
    if error:
        return [], error
    subs = [
        {"endpoint": _text(r.get("endpoint")), "p256dh": _text(r.get("p256dh")), "auth": _text(r.get("auth"))}
        for r in rows
        if isinstance(r, Mapping) and _text(r.get("endpoint")) and _text(r.get("p256dh")) and _text(r.get("auth"))
    ]
    return subs, ""


def send_web_push(
    subscriptions: list[Mapping[str, str]],
    *,
    title: str,
    body: str,
    data: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """Deliver to browser subscriptions. Never raises. ``expired`` lists endpoints
    the push service said are gone (404/410) so the caller can delete them."""

    if not enabled():
        return {"ok": False, "sent": 0, "expired": [], "error": "disabled"}
    if not subscriptions:
        return {"ok": False, "sent": 0, "expired": [], "error": "no_subscriptions"}
    try:
        from pywebpush import WebPushException, webpush  # type: ignore[import-not-found]
    except Exception:
        return {"ok": False, "sent": 0, "expired": [], "error": "sender_not_installed"}
    message = json.dumps({"title": title, "body": body, "data": dict(data or {})})
    claims = {"sub": _text(app_config.config_value(SUBJECT_ENV)) or "mailto:support@fantasygmlab.com"}
    private_key = _text(app_config.config_value(PRIVATE_KEY_ENV))
    sent = 0
    expired: list[str] = []
    for sub in subscriptions:
        try:
            webpush(
                subscription_info={
                    "endpoint": sub["endpoint"],
                    "keys": {"p256dh": sub["p256dh"], "auth": sub["auth"]},
                },
                data=message,
                vapid_private_key=private_key,
                vapid_claims=dict(claims),
                timeout=10,
            )
            sent += 1
        except WebPushException as exc:
            status = getattr(getattr(exc, "response", None), "status_code", None)
            if status in (404, 410):
                expired.append(sub["endpoint"])
        except Exception:
            continue
    return {"ok": sent > 0, "sent": sent, "expired": expired, "error": "" if sent else "delivery_failed"}
