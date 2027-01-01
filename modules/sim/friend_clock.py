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

import re
from datetime import date, datetime, timedelta, timezone
from typing import Any, Mapping
from zoneinfo import ZoneInfo

from modules.sim import league_core as core
from modules.sim.game_state import clear_seat_prefs, switch_on
from modules.sim.league_store import GONE, LEAGUES, LeagueStore, iso, parse_time
from modules.sim.store import SimStoreError

NOTICE_HOURS = 24
EXTEND_CHOICES = (24, 48)
EXTEND_MAX_HOURS = 48  # in total, for one game
PAUSE_MAX_HOURS = 168  # one pause ends by itself after a week, so a host who vanished cannot strand the league
PAUSE_BUDGET_HOURS = 336  # and a league can be paused for 14 days in all, however many times
GAME_HOURS = tuple(range(24))
TRIES = 4


def rev_of(row: Mapping[str, Any]) -> int:
    return int(row.get("host_rev") or 0)


def rev_where(row: Mapping[str, Any]) -> dict[str, str]:
    """The ``host_rev`` condition for a write, or nothing when the row has no such column (the commissioner SQL has not been applied)."""

    return {"host_rev": str(rev_of(row))} if "host_rev" in row else {}


def available(row: Mapping[str, Any]) -> bool:
    return "host_rev" in row


# ------------------------------------------------------------- the commissioner's time zone
#
# A friends league made before zones (or saved by an old app build) has none: its game time is a UTC hour and every snap below happens in UTC,
# exactly as before. When a commissioner saves a game time WITH a zone, the league row's ``settings.game_clock`` holds ``{"tz", "local"}`` and
# games snap to that wall-clock time in that zone, so 8:00 PM stays 8:00 PM across daylight saving. The ``game_time`` column still holds the UTC
# hour it had when saved, for anything that only reads the column.

_ZONE_NAME = re.compile(r"^[A-Za-z][A-Za-z0-9_+\-]*(/[A-Za-z0-9_+\-]+){0,2}$")
_ZONES: dict[str, ZoneInfo | None] = {}


def zone_info(name: Any) -> ZoneInfo | None:
    """The zone of an IANA name, or None for anything that is not one (a bad name is ignored, never an error)."""

    if not isinstance(name, str) or len(name) > 64 or not _ZONE_NAME.match(name):
        return None
    if name not in _ZONES:
        try:
            _ZONES[name] = ZoneInfo(name)
        except Exception:  # noqa: BLE001 - unknown name, unsafe path, missing tz data: the league stays on UTC
            _ZONES[name] = None
    return _ZONES[name]


def _hhmm(text: Any) -> tuple[int, int] | None:
    m = re.match(r"^(\d{1,2}):(\d{2})$", str(text or ""))
    if not m or int(m.group(1)) > 23 or int(m.group(2)) > 59:
        return None
    return int(m.group(1)), int(m.group(2))


def zoned_clock(row: Mapping[str, Any]) -> tuple[ZoneInfo, str] | None:
    """(zone, "HH:MM" wall clock) when the commissioner saved a game time with a zone; None for every league that has none."""

    raw = (row.get("settings") or {}).get("game_clock") if isinstance(row.get("settings"), Mapping) else None
    if not isinstance(raw, Mapping):
        return None
    zone = zone_info(raw.get("tz"))
    parts = _hhmm(raw.get("local"))
    if zone is None or parts is None:
        return None
    return zone, f"{parts[0]:02d}:{parts[1]:02d}"


def pending_clock(name: Any) -> dict[str, str] | None:
    """What a NEW friends league keeps from the commissioner's device zone before its first game is scheduled: just the zone (the wall clock is
    not known until the first game is, see ``with_first_game``). None for a missing or bad name, so the league stays on UTC as before."""

    zone = zone_info(name)
    return {"tz": zone.key} if zone is not None else None


def with_first_game(league: Mapping[str, Any], first_due: datetime) -> dict[str, Any] | None:
    """The league's ``settings`` with its wall clock filled in from the time its first game really runs, or None when it has no zone waiting.
    Every later game then keeps that local time of day across daylight saving (half-hour zones included)."""

    settings = league.get("settings") if isinstance(league.get("settings"), Mapping) else {}
    raw = settings.get("game_clock")
    if not isinstance(raw, Mapping) or raw.get("local") or (zone := zone_info(raw.get("tz"))) is None:
        return None
    return {**settings, "game_clock": {"tz": zone.key, "local": first_due.astimezone(zone).strftime("%H:%M")}}


def chosen_clock(row: Mapping[str, Any]) -> dict[str, str] | None:
    """The game time a commissioner picked in the lobby (kept in the lobby's own rules JSON, see friend_commissioner.py): ``{"tz", "local"}``.
    None when none was picked, which is every league that starts as it always has."""

    rules = row.get("rules") if isinstance(row.get("rules"), Mapping) else {}
    raw = (rules.get("lobby") or {}).get("game_clock") if isinstance(rules.get("lobby"), Mapping) else None
    if not isinstance(raw, Mapping) or (zone := zone_info(raw.get("tz"))) is None or (parts := _hhmm(raw.get("local"))) is None:
        return None
    return {"tz": zone.key, "local": f"{parts[0]:02d}:{parts[1]:02d}"}


def snap_first_game(league: Mapping[str, Any], first_due: datetime) -> datetime:
    """The first game of a league whose commissioner picked a game time before the start: the first time the wall clock shows it at or after
    the usual first game (one week length after the start), so it never comes earlier than members were told. Any other league: unchanged."""

    zoned = zoned_clock(league)
    if zoned is None:
        return first_due
    zone, local = zoned
    at = _zoned_day(first_due, local, zone)
    return at if at >= first_due else _zoned_day(first_due, local, zone, 1)


def _resolve(day: date, hhmm: str, zone: ZoneInfo) -> datetime:
    """The UTC instant of ``hhmm`` on a calendar day in ``zone``. A time the clocks skip (spring forward) runs after the gap; a doubled time
    (fall back) runs at its first pass. So every day has exactly one game time."""

    hour, minute = _hhmm(hhmm) or (0, 0)
    return datetime(day.year, day.month, day.day, hour, minute, tzinfo=zone).astimezone(timezone.utc)


def _zoned_day(at: datetime, hhmm: str, zone: ZoneInfo, offset_days: int = 0) -> datetime:
    return _resolve(at.astimezone(zone).date() + timedelta(days=offset_days), hhmm, zone)


def _zoned_nearest(base: datetime, hhmm: str, zone: ZoneInfo) -> datetime:
    """The game time (in the zone) closest to ``base``: a game at 11:30 PM that daylight saving pushes past midnight still lands on its own day."""

    return min((_zoned_day(base, hhmm, zone, d) for d in (-1, 0, 1)), key=lambda c: abs((c - base).total_seconds()))


def local_from_utc_hour(hour: int, zone: ZoneInfo, now: datetime) -> str:
    """The wall clock a UTC ``hour`` is in ``zone`` on the day of ``now`` (what the person's own picker showed when they chose it)."""

    utc = datetime(now.year, now.month, now.day, hour, 0, tzinfo=timezone.utc)
    return utc.astimezone(zone).strftime("%H:%M")


def game_time(row: Mapping[str, Any], now: datetime | None = None) -> str:
    """The time of day (UTC) games run, ``HH:MM``. For a league with a zone: its wall clock in UTC on the day of ``now`` (today's offset)."""

    zoned = zoned_clock(row)
    if zoned is not None:
        zone, local = zoned
        at = now or datetime.now(timezone.utc)
        return _resolve(at.astimezone(zone).date(), local, zone).strftime("%H:%M")
    return str(row.get("game_time") or parse_time(row["starts_at"]).strftime("%H:%M"))


def _at(day: datetime, hhmm: str) -> datetime:
    hour, minute = (int(p) for p in hhmm.split(":"))
    return day.replace(hour=hour, minute=minute, second=0, microsecond=0)


def _is_on_schedule(scheduled: datetime, hhmm: str, zone: ZoneInfo) -> bool:
    return _zoned_day(scheduled, hhmm, zone) == scheduled.replace(second=0, microsecond=0)


def next_after(scheduled: datetime, row: Mapping[str, Any], now: datetime | None = None) -> datetime:
    """The game after the one scheduled for ``scheduled``: one week length later, at the league's game time.

    Members were told ``scheduled + week length``. Snapping to the game time may only move the game LATER than that, unless the earlier time is
    still ``NOTICE_HOURS`` from ``now`` (the moment the week was played, ``scheduled`` when unknown); otherwise it goes to the game time on the
    following day. So two games are always at least a week length apart, and never less than ``NOTICE_HOURS``.

    In a league with a zone the snap is the wall clock in that zone. A game that was already on the wall clock keeps it when daylight saving
    changes the hours between (no notice rule: it is the same time of day for everyone in the zone); a game that the commissioner's new time
    has not reached yet follows the notice rule above, with "the following day" meaning the next calendar day in the zone."""

    base = scheduled + timedelta(hours=int(row["cadence_hours"]))
    zoned = zoned_clock(row)
    if zoned is not None:
        zone, local = zoned
        if _is_on_schedule(scheduled, local, zone):
            snapped = _zoned_nearest(base, local, zone)
            return snapped if snapped > scheduled else _zoned_day(snapped, local, zone, 1)
        snapped = _zoned_day(base, local, zone)
        if snapped < base and snapped < max(scheduled, now or scheduled) + timedelta(hours=NOTICE_HOURS):
            snapped = _zoned_day(snapped, local, zone, 1)
        return snapped
    if not row.get("game_time"):
        return base
    snapped = _at(base, str(row["game_time"]))
    if snapped < base and snapped < max(scheduled, now or scheduled) + timedelta(hours=NOTICE_HOURS):
        snapped += timedelta(days=1)
    return snapped


def pause_remaining(row: Mapping[str, Any]) -> int:
    return int(row.get("pause_remaining_s") or 0)


def pause_used(row: Mapping[str, Any]) -> int:
    return int(row.get("pause_used_s") or 0)


def pause_left_s(row: Mapping[str, Any]) -> int:
    """Seconds of pause the league has left in the whole season."""

    return max(0, PAUSE_BUDGET_HOURS * 3600 - pause_used(row))


def pause_cap_s(row: Mapping[str, Any]) -> int:
    """The longest the pause that is on (or would start now) can last: a week, or what is left of the budget."""

    return min(PAUSE_MAX_HOURS * 3600, pause_left_s(row))


def pause_ends_by(row: Mapping[str, Any]) -> str | None:
    return iso(parse_time(row["paused_at"]) + timedelta(seconds=pause_cap_s(row))) if row.get("paused_at") else None


# ------------------------------------------------------------------ the timer side


def after_tick(store: LeagueStore, league: Mapping[str, Any], values: dict[str, Any], scheduled: datetime, now: datetime | None = None) -> None:
    """The timer finished a week of a friend league: write the league's next game. Conditional on ``host_rev``; when a commissioner change
    landed meanwhile, read the row again and work the next game out from the new week length and game time (a pause keeps the clock still)."""

    lid = str(league["id"])
    row: Mapping[str, Any] = league
    told = next_after(scheduled, league, now)  # what members were told when the week started
    for _ in range(TRIES):
        due = next_after(scheduled, row, now)
        if due < told and due < max(scheduled, now or scheduled) + timedelta(hours=NOTICE_HOURS):
            due = told  # a shorter week length that landed mid-week never pulls the next game earlier than a day's notice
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
    for row in store._rows(LEAGUES, filters={"variant": "private", "status": "playing", "paused_at": f"lte.{iso(now)}"}):
        if row.get("paused_at") and pause_ends_by(row) <= iso(now) and tools.resume_league(store, row, None, now, reason="pause_limit")["ok"]:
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


def plan_game_time(row: Mapping[str, Any], hhmm: str, now: datetime, zone: ZoneInfo | None = None, local: str | None = None) -> tuple[datetime, str]:
    """Where the next game goes when the time of day changes: the same day at the new time. Earlier than told needs ``NOTICE_HOURS`` notice,
    otherwise it goes to the new time on the next day (later than told, never earlier). A game inside its cutoff does not move.
    With a ``zone`` (and the wall clock ``local``) "the same day" and "the next day" are calendar days in that zone."""

    due = parse_time(row["next_due_at"])
    if now >= due - core_cutoff():
        return due, "The next game is about to run, so the new time starts with the game after it."
    if zone is not None and local:
        moved = _zoned_day(due, local, zone)
        if moved < due and moved < now + timedelta(hours=NOTICE_HOURS):
            return _zoned_day(moved, local, zone, 1), "The next game moves to the new time on the following day, because members need 24 hours' notice before a game moves earlier."
        return moved, ""
    moved = _at(due, hhmm)
    if moved < due and moved < now + timedelta(hours=NOTICE_HOURS):
        return moved + timedelta(days=1), "The next game moves to the new time on the following day, because members need 24 hours' notice before a game moves earlier."
    return moved, ""


def core_cutoff() -> timedelta:
    return timedelta(minutes=core.CUTOFF_MINUTES)


# --------------------------------------------------------------------- seats


def heal_seats(store: LeagueStore, league_id: str, em: Any, state: Any) -> list[str]:
    """Before a week is played: any seat run by hand that no active member holds (a removal or hand-over that stopped halfway, or a deleted
    account) goes to autopilot, as events in the same write as the week. Idempotent, and the log decides: nothing depends on the wall clock."""

    held = {str(m["tid"]) for m in store.members([league_id])[league_id] if m.get("tid") and m.get("status", "active") not in GONE}
    healed = [tid for tid, seat in sorted(state.seats.items()) if seat["mode"] == "human" and tid not in held]
    for tid in healed:
        em.emit(state.week, "engine", "seat_set", tid=tid, mode="autopilot")
    for tid, seat in sorted(state.seats.items()):  # a person's own choices go with them: a deleted account whose seat was already on autopilot, too
        if (seat.get("prefs") or state.backups.get(tid)) and tid not in held:
            clear_seat_prefs(em, state, tid)  # the same event a leave writes: it also empties the seat's autosub backups
    return healed


def open_untouched(store: LeagueStore, league_id: str, state: Any, tids: list[str]) -> None:
    """After a week's events are in the log: a healed seat that no AI GM runs ("AI GM takes over" is off) is an open team, so a new manager can take it."""

    from modules.sim import friend_commissioner  # late: it reads this module

    for tid in tids:
        if not switch_on(state, "ai_takeover"):
            friend_commissioner._set_open(store, league_id, tid, add=True)
