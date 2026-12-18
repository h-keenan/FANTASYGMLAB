"""Server-side practice-season funnel events (``feature_use`` feature=sim_game), emitted where the state changes.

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
FINISHED_STATUSES = frozenset({"complete", "offseason"})


def _emit(user_id: str, game_id: str, action: str, week: int | None, once: str) -> None:
    try:
        acct = la.hash_account_id(user_id)
        if not acct:
            return
        # Stable per-account anon id: no random anon id per event, so anonymous-user counts are not inflated.
        state: dict[str, Any] = {"auth_session": {"user_id": user_id}, la.SESSION_ANON_KEY: acct}
        extra: dict[str, Any] = {"feature": "sim_game", "action": action, "result": "server"}
        if week is not None:
            extra["week"] = int(week)
        la.track_event(
            "feature_use",
            props=la.build_context_props(state, source_surface="sim_game", extra=extra),
            once_key=f"sim:{game_id}:{once}",
            state=state,
        )
    except Exception:  # never let analytics touch a game action
        _log.warning("sim funnel event failed", exc_info=True)


def _spawn(*args: Any) -> None:
    try:
        la._spawn_background(lambda: _emit(*args))
    except Exception:
        _log.warning("sim funnel event could not be scheduled", exc_info=True)


def game_started(user_id: str, game_id: str) -> None:
    _spawn(user_id, game_id, "started", None, "started")


def weeks_played(user_id: str, game_id: str, last_week: int, status_before: str, status_after: str, season_no: int) -> None:
    """After a real (non-replayed) advance: ``last_week`` is the final week simmed. Emits week_advanced, and
    season_finished once when the game moved into a finished status."""

    _spawn(user_id, game_id, "week_advanced", int(last_week), f"week:{season_no}:{int(last_week)}")
    if status_after in FINISHED_STATUSES and status_before not in FINISHED_STATUSES:
        _spawn(user_id, game_id, "season_finished", int(last_week), f"finished:{season_no}")
