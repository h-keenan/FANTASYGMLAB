"""The clock of a friend league: when the next game runs, and the rules for changing it.

A league's clock is two things on its row: ``next_due_at`` (the next game; null while paused) and ``cadence_hours`` (how far apart games
are), plus ``game_time`` (the hour of day games run, null = the hour the league started). The simulation never reads any of them: a week
plays the same whenever it runs, so changing the clock can never rewrite a week already played.

Every commissioner change to the clock is one conditional update on the row (its ``host_rev``, the game it was read for, and "nobody holds the
timer's lease"), so two devices, a double tap and the timer running at the same moment cannot move a game twice. The timer's own write
(``after_tick``) is conditional on the same ``host_rev``: if a change landed while a week was being played it reads the row again and works
out the following game from the new values.

The two promises to members: a game is never moved EARLIER than they were told unless that is at least ``NOTICE_HOURS`` away, and a
game already inside its command cutoff does not move at all (the change applies from the game after it).
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any, Mapping

from modules.sim import league_core as core
from modules.sim.league_store import LEAGUES, LeagueStore, iso, parse_time
from modules.sim.store import SimStoreError

NOTICE_HOURS = 24
EXTEND_CHOICES = (24, 48)
EXTEND_MAX_HOURS = 48  # in total, for one game
PAUSE_MAX_HOURS = 168  # a pause ends by itself after a week, so a host who vanished cannot strand the league
GAME_HOURS = tuple(range(24))
TRIES = 4


def rev_of(row: Mapping[str, Any]) -> int:
    return int(row.get("host_rev") or 0)


def rev_where(row: Mapping[str, Any]) -> dict[str, str]:
    """The ``host_rev`` condition for a write, or nothing when the row has no such column (the commissioner SQL has not been applied)."""

    return {"host_rev": str(rev_of(row))} if "host_rev" in row else {}


def available(row: Mapping[str, Any]) -> bool:
    return "host_rev" in row


def game_time(row: Mapping[str, Any]) -> str:
    """The time of day (UTC) games run, ``HH:MM``."""

    return str(row.get("game_time") or parse_time(row["starts_at"]).strftime("%H:%M"))


def _at(day: datetime, hhmm: str) -> datetime:
    hour, minute = (int(p) for p in hhmm.split(":"))
    return day.replace(hour=hour, minute=minute, second=0, microsecond=0)


def next_after(scheduled: datetime, row: Mapping[str, Any]) -> datetime:
    """The game after the one scheduled for ``scheduled``: one week length later, at the league's game time."""

    base = scheduled + timedelta(hours=int(row["cadence_hours"]))
    return _at(base, str(row["game_time"])) if row.get("game_time") else base


def pause_remaining(row: Mapping[str, Any]) -> int:
    return int(row.get("pause_remaining_s") or 0)


def pause_ends_by(row: Mapping[str, Any]) -> str | None:
    return iso(parse_time(row["paused_at"]) + timedelta(hours=PAUSE_MAX_HOURS)) if row.get("paused_at") else None


# ------------------------------------------------------------------ the timer side


def after_tick(store: LeagueStore, league: Mapping[str, Any], values: dict[str, Any], scheduled: datetime) -> None:
    """The timer finished a week of a friend league: write the league's next game. Conditional on ``host_rev``; when a commissioner change
    landed meanwhile, read the row again and work the next game out from the new week length and game time (a pause keeps the clock still)."""

    lid = str(league["id"])
    row: Mapping[str, Any] = league
    for _ in range(TRIES):
        due = next_after(scheduled, row)
        out = {**values, "next_due_at": iso(due)}
        if "extended_hours" in row and row.get("extended_hours"):
            out["extended_hours"] = 0  # a push back belongs to the game it was for
        if row.get("paused_at"):
            out["next_due_at"] = None
            out["pause_remaining_s"] = max(0, int((due - parse_time(row["paused_at"])).total_seconds()))
        if store.set_league(lid, out, where=rev_where(row)):
            return
        fresh = store.get(lid)
        if fresh is None:
            return
        row = fresh
    raise SimStoreError("The league clock changed again and again.")


def resume_due(store: LeagueStore, now: datetime) -> int:
    """Timer step: a pause longer than ``PAUSE_MAX_HOURS`` ends by itself. Returns how many leagues it resumed."""

    from modules.sim import friend_commissioner as tools  # late: it reads this module

    n = 0
    for row in store._rows(LEAGUES, filters={"variant": "private", "status": "playing", "paused_at": f"lte.{iso(now - timedelta(hours=PAUSE_MAX_HOURS))}"}):
        if tools.resume_league(store, row, None, now, reason="pause_limit")["ok"]:
            n += 1
    return n


# ------------------------------------------------------------- the plans (pure)


def plan_week_length(row: Mapping[str, Any], hours: int, now: datetime) -> tuple[datetime, str]:
    """Where the next game goes when the week length changes, and a plain note when it did not move. A game inside its cutoff stays; a game
    that would move earlier moves only if it stays at least ``NOTICE_HOURS`` away; otherwise it stays and the new length starts after it."""

    due = parse_time(row["next_due_at"])
    if now >= due - core_cutoff():
        return due, "The next game is about to run, so the new week length starts with the game after it."
    moved = due + timedelta(hours=hours - int(row["cadence_hours"]))
    if moved < due and moved < now + timedelta(hours=NOTICE_HOURS):
        return due, f"The next game stays where it is, because members need {NOTICE_HOURS} hours' notice before a game moves earlier. The new week length starts with the game after it."
    return moved, ""


def plan_game_time(row: Mapping[str, Any], hhmm: str, now: datetime) -> tuple[datetime, str]:
    """Where the next game goes when the time of day changes: the same day at the new time. Earlier than told needs ``NOTICE_HOURS`` notice,
    otherwise it goes to the new time on the next day (later than told, never earlier). A game inside its cutoff does not move."""

    due = parse_time(row["next_due_at"])
    if now >= due - core_cutoff():
        return due, "The next game is about to run, so the new time starts with the game after it."
    moved = _at(due, hhmm)
    if moved < due and moved < now + timedelta(hours=NOTICE_HOURS):
        return moved + timedelta(days=1), "The next game moves to the new time on the following day, because members need 24 hours' notice before a game moves earlier."
    return moved, ""


def core_cutoff() -> timedelta:
    return timedelta(minutes=core.CUTOFF_MINUTES)
