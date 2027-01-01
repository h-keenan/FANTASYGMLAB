"""Server-controlled minimum supported mobile app version.

The mobile app asks `GET /v1/app-config` on launch and shows a blocking
"Update required" screen when its own BUILD NUMBER (iOS build / Android version
code) is below the minimum for its platform. The marketing version (1.0.0) is not
what is compared: it stays the same across many builds. Operators raise the floor
by setting env vars (no code deploy):

    MIN_BUILD_IOS            e.g. "75"  the lowest iOS build number allowed
    MIN_BUILD_ANDROID        e.g. "15"  the lowest Android version code allowed
                             (unset/empty/not a whole number = no floor)
    MIN_APP_VERSION_IOS      OLD builds only: they compare the marketing version.
    MIN_APP_VERSION_ANDROID  Leave unset: it is sent as before so old installs keep
                             working, but current builds ignore it.
    APP_STORE_URL_IOS        App Store listing URL (set once the iOS app is live)
    APP_STORE_URL_ANDROID    defaults to the Play Store listing

Unset means "no gate", so deploying this is a no-op until someone opts in. An
unparseable value is ignored (fail open) rather than locking every user out.
"""

from __future__ import annotations

import os
import re
from typing import Any, Mapping

ANDROID_PACKAGE = "com.fantasygmlab.app"
DEFAULT_ANDROID_STORE_URL = f"https://play.google.com/store/apps/details?id={ANDROID_PACKAGE}"

_VERSION_RE = re.compile(r"^\d+(\.\d+){0,3}$")


def normalize_version(raw: Any) -> str:
    text = str(raw or "").strip().lstrip("vV")
    return text if _VERSION_RE.match(text) else ""


def normalize_build(raw: Any) -> str:
    """A positive whole build number as text, or "" (no floor) for anything else."""
    text = str(raw or "").strip()
    return text if re.fullmatch(r"\d{1,9}", text) and int(text) > 0 else ""


def build_app_config(environ: Mapping[str, str] | None = None) -> dict[str, Any]:
    env = environ if environ is not None else os.environ

    def get(key: str) -> str:
        return str(env.get(key) or "").strip()

    return {
        "min_app_version": {
            "ios": normalize_version(get("MIN_APP_VERSION_IOS")),
            "android": normalize_version(get("MIN_APP_VERSION_ANDROID")),
        },
        "min_build": {
            "ios": normalize_build(get("MIN_BUILD_IOS")),
            "android": normalize_build(get("MIN_BUILD_ANDROID")),
        },
        "store_urls": {
            "ios": get("APP_STORE_URL_IOS"),
            "android": get("APP_STORE_URL_ANDROID") or DEFAULT_ANDROID_STORE_URL,
        },
    }
