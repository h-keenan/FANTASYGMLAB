"""The words of every Pro-locked body, decided in one place.

A locked card must say only what is true for the person looking at it:

- the website has no free trial (web checkout never starts one), only the app
  does, and only for a person who has not used it;
- a person whose trial ran out, or whose Pro plan ended, is told so instead of
  being offered a trial they cannot get;
- a guest has no account yet, so the first step is to make one.

State is read from the person's own account (see ``lock_state``); the platform
is whoever is asking (``app``, ``web`` or ``unknown``). An older app build does
not say what it is, so it is ``unknown`` and gets words that are true for
everybody. Prices, limits, trial length and what is locked live elsewhere and
never change here.
"""

from __future__ import annotations

from typing import Any, Mapping

PLATFORM_APP = "app"
PLATFORM_WEB = "web"
PLATFORM_UNKNOWN = "unknown"
PLATFORMS = (PLATFORM_APP, PLATFORM_WEB, PLATFORM_UNKNOWN)

STATE_GUEST = "guest"
# Free account with no billing history at all: the app's own trial can still be open.
STATE_FREE_NEW = "free_new"
# Free account whose trial already ran.
STATE_TRIAL_USED = "trial_used"
# Free account whose paid Pro plan ended.
STATE_PRO_ENDED = "pro_ended"
# The profile could not be read: say nothing about the person's history.
STATE_UNKNOWN = "unknown"
STATES = (STATE_GUEST, STATE_FREE_NEW, STATE_TRIAL_USED, STATE_PRO_ENDED, STATE_UNKNOWN)

CTA_UPGRADE = "Upgrade"
CTA_TRIAL = "Start free trial"
CTA_RESUBSCRIBE = "Resubscribe"

_BILLING_KEYS = (
    "stripe_customer_id",
    "stripe_subscription_id",
    "stripe_subscription_status",
    "revenuecat_app_user_id",
)


def client_platform(client_header: str | None, origin: str | None, web_origins: Any) -> str:
    """Who is asking. The app says so in ``X-Dgm-Client``; a browser is recognised by its Origin.

    Anything else (an older app build, a script) is ``unknown``."""

    claimed = str(client_header or "").strip().casefold()
    if claimed in (PLATFORM_APP, PLATFORM_WEB):
        return claimed
    clean_origin = str(origin or "").strip().rstrip("/")
    if clean_origin and clean_origin in {str(o).strip().rstrip("/") for o in web_origins or ()}:
        return PLATFORM_WEB
    return PLATFORM_UNKNOWN


def lock_state(*, is_guest: bool, profile: Mapping[str, Any] | None, profile_ok: bool) -> str:
    """The person's own state, from the billing columns of their profile row."""

    if is_guest:
        return STATE_GUEST
    if not profile_ok or not isinstance(profile, Mapping):
        return STATE_UNKNOWN
    if str(profile.get("trial_ends_at") or "").strip():
        return STATE_TRIAL_USED
    if any(str(profile.get(key) or "").strip() for key in _BILLING_KEYS):
        return STATE_PRO_ENDED
    return STATE_FREE_NEW


def locked_words(state: str, platform: str, action: str = "unlock it") -> dict[str, str]:
    """The closing sentence and the button word of a locked body.

    ``action`` finishes "to ..." (for example "unlock it" or "use all of your leagues")."""

    state = state if state in STATES else STATE_UNKNOWN
    platform = platform if platform in PLATFORMS else PLATFORM_UNKNOWN
    if state == STATE_GUEST:
        return {"sentence": f"Create an account, then upgrade to Pro to {action}.", "cta": CTA_UPGRADE}
    if state == STATE_TRIAL_USED:
        return {"sentence": f"Your free trial has ended. Upgrade to Pro to {action}.", "cta": CTA_UPGRADE}
    if state == STATE_PRO_ENDED:
        return {"sentence": f"Your Pro plan has ended. Resubscribe to {action}.", "cta": CTA_RESUBSCRIBE}
    if state == STATE_FREE_NEW and platform == PLATFORM_APP:
        return {"sentence": f"Start your free trial to {action}.", "cta": CTA_TRIAL}
    # The website has no trial, and an unknown client or an unreadable account gets words true for everybody.
    return {"sentence": f"Upgrade to Pro to {action}.", "cta": CTA_UPGRADE}


def locked_upsell(base: Mapping[str, Any], state: str, platform: str, action: str = "unlock it") -> dict[str, str]:
    """A copy of a base upsell (title + body without a closing sentence) with the closing sentence and ``cta`` added."""

    words = locked_words(state, platform, action)
    body = str(base.get("body") or "").strip()
    return {
        "title": str(base.get("title") or ""),
        "body": f"{body} {words['sentence']}".strip(),
        "cta": words["cta"],
    }
