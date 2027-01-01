"""One delivery for a person: phone (Expo) and browser (web push) together.

Every sender (the sweep for injury, digest, waiver and sim alerts, the trade follow-up, the test push) hands a person's
phone tokens and browser subscriptions to ``deliver`` and reads ONE answer back. That keeps the rules per person, not per
channel:

- a person is reached if ANY channel accepted the push, and then the push is logged once (one push toward the caps, and
  nothing repeats on the next sweep, even when the phone channel failed and the browser one went out);
- if no channel accepted it, nothing is logged, so the existing retry rule applies unchanged: the items are re-derived
  and tried again at the next sweep;
- a channel the person has no devices on is "none", not a failure.

Pure orchestration: the two senders are passed in, so this module does no I/O of its own.
"""

from __future__ import annotations

from typing import Any, Callable, Mapping, Sequence

CHANNEL_NONE = "none"
CHANNEL_ACCEPTED = "accepted"
CHANNEL_FAILED = "failed"


def deliver(
    tokens: Sequence[str],
    web_subscriptions: Sequence[Mapping[str, str]],
    *,
    title: str,
    body: str,
    data: Mapping[str, Any],
    send_expo: Callable[..., Mapping[str, Any]],
    send_web: Callable[..., Mapping[str, Any] | None],
) -> dict[str, Any]:
    """Send to every channel the person has. Never raises for a failed channel (the senders fail soft).

    Returns the Expo result's own keys (``invalid_tokens``, ``ticket_errors``, ``ticket_ids``, ``sent``) plus:
    ``ok`` (any channel accepted), ``accepted`` (devices that took it), ``phone`` / ``browser`` (channel states),
    ``phone_error``, ``expired_endpoints`` and ``error`` (why nothing was accepted, "" when something was)."""

    expo: Mapping[str, Any] = {}
    phone_state = CHANNEL_NONE
    phone_accepted = 0
    phone_error = ""
    if tokens:
        expo = send_expo(tokens, title=title, body=body, data=dict(data)) or {}
        phone_accepted = max(0, int(expo.get("sent") or 0) - len(expo.get("ticket_errors") or [])) if expo.get("ok") else 0
        phone_state = CHANNEL_ACCEPTED if phone_accepted > 0 else CHANNEL_FAILED
        if phone_state == CHANNEL_FAILED:
            phone_error = str(expo.get("error") or "") or "all devices rejected the push"

    web: Mapping[str, Any] = {}
    browser_state = CHANNEL_NONE
    web_accepted = 0
    if web_subscriptions:
        web = send_web(web_subscriptions, title=title, body=body, data=dict(data)) or {}
        web_accepted = int(web.get("sent") or 0)
        browser_state = CHANNEL_ACCEPTED if web_accepted > 0 else CHANNEL_FAILED

    accepted = phone_accepted + web_accepted
    result: dict[str, Any] = dict(expo)
    result.update(
        {
            "ok": accepted > 0,
            "accepted": accepted,
            "phone": phone_state,
            "browser": browser_state,
            "phone_error": phone_error,
            "expired_endpoints": list(web.get("expired") or []),
            "error": "" if accepted > 0 else (phone_error or str(web.get("error") or "") or "no registered device"),
        }
    )
    return result
