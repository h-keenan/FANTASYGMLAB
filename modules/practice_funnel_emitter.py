"""Real analytics emitter for the Fantasy Sim practice-season funnel (injected into the sim package via GameApiCtx.on_event;
that package itself never imports analytics, see tests/test_sim_isolation.py).

Server-side practice-season funnel events (``feature_use`` feature=sim_game), emitted where the state changes.

Same event shape as the client twins (web-next/src/lib/simAnalyticsCore.ts, mobile simAnalytics): action
started | week_advanced | season_finished, ``week`` a small int. The Founder report counts distinct people, so a client
event and its server twin never double count; the server copy exists so a user whose client dropped the event (or who
plays on an old build) is still in the funnel. Identity is the hashed account key only (no raw id, no email).

Idempotent per process by ``once_key`` (game id + action [+ week]); across restarts the report's distinct-person
counting absorbs a repeat. Fire-and-forget: runs on a background thread, every error is swallowed and logged, and the
caller's response is never delayed or failed by analytics.
"""

from __future__ import annotations

import logging
from typing import Any

from modules import launch_analytics as la

_log = logging.getLogger(__name__)


# The only extra fields a Daily Season event may carry: the day, its mode and the result. Never a name or an id.
DAILY_PROPS = ("day", "mode", "finish", "wins", "losses", "minutes")


def _emit(user_id: str, game_id: str, action: str, week: int | None, once: str, props: dict[str, Any] | None = None) -> None:
    try:
        acct = la.hash_account_id(user_id)
        if not acct:
            return
        # Stable per-account anon id: no random anon id per event, so anonymous-user counts are not inflated.
        state: dict[str, Any] = {"auth_session": {"user_id": user_id}, la.SESSION_ANON_KEY: acct}
        extra: dict[str, Any] = {"feature": "sim_game", "action": action, "result": "server"}
        if week is not None:
            extra["week"] = int(week)
        extra.update({f"daily_{k}": v for k, v in (props or {}).items() if k in DAILY_PROPS})
        la.track_event(
            "feature_use",
            props=la.build_context_props(state, source_surface="sim_game", extra=extra),
            once_key=f"sim:{game_id}:{once}",
            state=state,
        )
    except Exception:  # never let analytics touch a game action
        _log.warning("sim funnel event failed", exc_info=True)


def emit(user_id: str, game_id: str, action: str, week: int | None, once: str, props: dict[str, Any] | None = None) -> None:
    """Fire-and-forget; never raises."""

    _spawn(user_id, game_id, action, week, once, props)


def _spawn(*args: Any) -> None:
    try:
        la._spawn_background(lambda: _emit(*args))
    except Exception:
        _log.warning("sim funnel event could not be scheduled", exc_info=True)
