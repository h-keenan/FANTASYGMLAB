"""Practice-season funnel hooks for the interactive game: pure, no analytics import (sim isolation).

The service injects ``GameApiCtx.on_event(user_id, game_id, action, week, once_key)`` (see
modules/practice_funnel_emitter.py). Absent or failing emitters never touch the game action: every call is wrapped.
"""

from __future__ import annotations

import logging
from typing import Any, Callable

_log = logging.getLogger(__name__)
FINISHED_STATUSES = frozenset({"complete", "offseason"})
Emit = Callable[[str, str, str, "int | None", str], Any]


def _call(emit: Emit | None, *args: Any) -> None:
    if emit is None:
        return
    try:
        emit(*args)
    except Exception:
        _log.warning("sim funnel event failed", exc_info=True)


def daily_started(emit: Emit | None, user_id: str, game_id: str, day_key: str, mode: str) -> None:
    """A person started a Daily Season (once per person per day). Carries the day key and mode only: no name, no id beyond the usual."""

    _call(emit, user_id, game_id, "daily_started", None, f"daily_started:{day_key}", {"day": day_key, "mode": mode})


def daily_finished(emit: Emit | None, user_id: str, game_id: str, day_key: str, mode: str, finish: str, wins: int, losses: int,
                   minutes: int) -> None:
    """A Daily Season finished (once per person per day): how far it got, the record, and minutes from start to finish."""

    _call(emit, user_id, game_id, "daily_finished", None, f"daily_finished:{day_key}",
          {"day": day_key, "mode": mode, "finish": finish, "wins": int(wins), "losses": int(losses), "minutes": int(minutes)})


def game_started(emit: Emit | None, user_id: str, game_id: str) -> None:
    _call(emit, user_id, game_id, "started", None, "started")


def weeks_played(emit: Emit | None, user_id: str, game_id: str, last_week: int, status_before: str, status_after: str, season_no: int) -> None:
    """After a real (non-replayed) advance: ``last_week`` is the final week simmed. Emits week_advanced, and
    season_finished once when the game moved into a finished status."""

    _call(emit, user_id, game_id, "week_advanced", int(last_week), f"week:{season_no}:{int(last_week)}")
    if status_after in FINISHED_STATUSES and status_before not in FINISHED_STATUSES:
        _call(emit, user_id, game_id, "season_finished", int(last_week), f"finished:{season_no}")
