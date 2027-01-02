"""The commissioner's draft choice for a friend or real league: ``auto`` (the one-step draft, the default) or a ``live`` room.

Stored on the lobby and league ``rules`` as ``"draft": {"type": "live", "start_at": "2027-08-28T23:00:00Z", "seconds": 90}``, and ONLY when
the commissioner chose a live draft, so a lobby or league that never did has exactly the rules it always had (the same pattern as the waiver
rule in friend_rules.py). Times are stored in UTC and always shown with an Eastern text next to the ISO time.

A live draft may have no time up front ("when I start it"). In the LOBBY that is ``"start_at": null``. When the lobby is started the league gets a
concrete ``start_at`` (the lobby's start plus ``MANUAL_FALLBACK_HOURS``, clamped for a real league to finish before kickoff) and ``"manual": true``:
the commissioner starts the draft from the room, and if nobody does it starts by itself at that time. So only lobby readers ever see a null start.

A start time is checked here and nowhere else: it must be in the future, not absurdly far away, a time that exists and is not ambiguous on the
Eastern clock, and (for a real NFL league) the draft must be able to finish, with every pick taking its full clock, before the season's first kickoff.
"""

from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone
from typing import Any, Mapping
from zoneinfo import ZoneInfo

from modules.sim.game_types import GameSettings

EASTERN = ZoneInfo("America/New_York")
TYPES = ("auto", "live")
SECONDS_CHOICES = (15, 30, 45, 60, 90, 120, 180, 300)
DEFAULT_SECONDS = 90
MIN_LEAD_SECONDS = 120  # a start time must be at least this far away when it is set
MAX_LEAD_DAYS = 400
MANUAL_FALLBACK_HOURS = 24
WHENS = ("manual", "set")
_DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

AUTO_TEXT = "Automatic: the computer drafts every team in seconds when the league starts"

MESSAGES = {
    "draft_time_required": "Pick a start time, or choose \"When I start it\".",
    "draft_time_passed": "The draft start time has already passed. Pick a new time.",
    "draft_too_late": "The draft could not finish before the first kickoff of the season at that time. Pick an earlier start or a shorter clock.",
    "draft_time_too_soon": "Pick a start time at least a few minutes from now.",
    "draft_time_too_far": "Pick a start time within the next year.",
    "draft_time_missing": "That clock time does not exist because the clocks go forward then. Pick another time.",
    "draft_time_twice": "That clock time happens twice when the clocks go back. Pick another time.",
}


def eastern_text(moment: datetime) -> str:
    """``Saturday, Aug 28 at 7:00 PM ET`` for a moment, on the Eastern clock of that day (daylight saving included)."""

    local = moment.astimezone(EASTERN)
    hour = local.hour % 12 or 12
    return f"{_DAYS[local.weekday()]}, {_MONTHS[local.month - 1]} {local.day} at {hour}:{local.minute:02d} {'AM' if local.hour < 12 else 'PM'} ET"


def iso_z(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_time(text: str) -> datetime:
    return datetime.strptime(text, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)


def _local(text: str) -> datetime:
    """``2027-08-28 19:00`` on the Eastern clock. A time that does not exist (spring forward) or happens twice (fall back) is refused."""

    try:
        naive = datetime.strptime(text.strip().replace("T", " "), "%Y-%m-%d %H:%M")
    except ValueError:
        raise ValueError("start_local must look like 2027-08-28 19:00 (Eastern time).") from None
    first = naive.replace(tzinfo=EASTERN, fold=0)
    second = naive.replace(tzinfo=EASTERN, fold=1)
    if first.astimezone(timezone.utc).astimezone(EASTERN).replace(tzinfo=None) != naive:
        raise ValueError(MESSAGES["draft_time_missing"])
    if first.utcoffset() != second.utcoffset():
        raise ValueError(MESSAGES["draft_time_twice"])
    return first.astimezone(timezone.utc)


def parse_start(raw: Mapping[str, Any]) -> datetime | None:
    """The start moment (UTC) from ``start_at`` (ISO with ``Z`` or an offset) or ``start_local`` (Eastern text), or None when neither was sent."""

    at, local = raw.get("start_at"), raw.get("start_local")
    if at is not None and local is not None:
        raise ValueError("Send start_at or start_local, not both.")
    if local is not None:
        if not isinstance(local, str):
            raise ValueError("start_local must be text.")
        return _local(local)
    if at is None:
        return None
    if not isinstance(at, str):
        raise ValueError("start_at must be an ISO time.")
    try:
        moment = datetime.fromisoformat(at.strip().replace("Z", "+00:00"))
    except ValueError:
        raise ValueError("start_at must be an ISO time such as 2027-08-29T00:00:00Z.") from None
    if moment.tzinfo is None:
        raise ValueError("start_at must say which time zone it is in (end it with Z or an offset), or send start_local.")
    return moment.astimezone(timezone.utc).replace(microsecond=0)


def rounds_of(host: Mapping[str, Any], teams: int) -> int:
    return GameSettings.parse({**dict(host), "teams": teams}).rounds


def worst_case_end(start: datetime, teams: int, rounds: int, seconds: int) -> datetime:
    """When the draft ends if every pick uses its whole clock."""

    return start + timedelta(seconds=teams * rounds * seconds)


def check_start(start: datetime, *, now: datetime, teams: int, rounds: int, seconds: int, kickoff: datetime | None, lead: int = MIN_LEAD_SECONDS) -> str:
    """"" when the start time is fine, else the reason (a key of MESSAGES)."""

    if start < now + timedelta(seconds=lead):
        return "draft_time_passed" if start <= now else "draft_time_too_soon"
    if start > now + timedelta(days=MAX_LEAD_DAYS):
        return "draft_time_too_far"
    if kickoff is not None and worst_case_end(start, teams, rounds, seconds) >= kickoff:
        return "draft_too_late"
    return ""


def stored_of(row: Mapping[str, Any]) -> dict[str, Any] | None:
    """The live draft a lobby or league row carries, or None (auto)."""

    raw = (row.get("rules") or {}).get("draft")
    if not isinstance(raw, Mapping) or raw.get("type") != "live":
        return None
    seconds = raw.get("seconds")
    out: dict[str, Any] = {"type": "live", "start_at": str(raw["start_at"]) if raw.get("start_at") else None,
                           "seconds": seconds if seconds in SECONDS_CHOICES else DEFAULT_SECONDS}
    if raw.get("manual") is True and out["start_at"]:
        out["manual"] = True
    return out


def is_live(row: Mapping[str, Any]) -> bool:
    return stored_of(row) is not None


def is_manual(draft: Mapping[str, Any]) -> bool:
    """A live draft the commissioner starts (no time was chosen): in a lobby its start is null, in a league it is only the fallback."""

    return draft.get("start_at") is None or bool(draft.get("manual"))


def manual_text(fallback: str | None) -> str:
    """The room's words for a draft with no chosen time."""

    base = "Starts when the commissioner starts it."
    return f"{base} If nobody does, it starts by itself {eastern_text(parse_time(fallback))}." if fallback else base


def pick_time(seconds: int) -> str:
    """"45 seconds", "90 seconds", then "2 minutes", "3 minutes"."""

    s = int(seconds)
    return f"{s} seconds" if s < 120 or s % 60 else f"{s // 60} minutes"


def say(draft: Mapping[str, Any] | None) -> str:
    if not draft:
        return AUTO_TEXT
    if is_manual(draft):
        return f"Live draft, the commissioner starts it, {pick_time(draft['seconds'])} a pick"
    return f"Live draft, {eastern_text(parse_time(draft['start_at']))}, {pick_time(draft['seconds'])} a pick"


def view(row: Mapping[str, Any], *, editable: bool = False) -> dict[str, Any]:
    d = stored_of(row)
    manual = d is not None and is_manual(d)
    out: dict[str, Any] = {"type": "live" if d else "auto", "text": say(d), "seconds": d["seconds"] if d else DEFAULT_SECONDS, "editable": editable,
                           "when": "manual" if manual else ("set" if d else None),
                           "when_text": manual_text(d["start_at"] if d and d.get("manual") else None) if manual else (f"Starts {eastern_text(parse_time(d['start_at']))}." if d else None),
                           "start_at": d["start_at"] if d else None, "start_text": eastern_text(parse_time(d["start_at"])) if d and d["start_at"] else None}
    return out


def options() -> dict[str, Any]:
    return {"types": [{"id": "live", "text": "Live draft: everyone picks their own players in a draft room, one at a time. AI teams fill empty seats."},
                      {"id": "auto", "text": "Automatic: the computer drafts every team for you in seconds when the league starts."}], "default_type": "live",
            "whens": [{"id": "manual", "text": "When I start it"}, {"id": "set", "text": "At a set time"}], "default_when": "manual",
            "seconds": [{"id": s, "text": f"{pick_time(s)} a pick"} for s in SECONDS_CHOICES], "default_seconds": DEFAULT_SECONDS,
            "start": "For a set time send when set with start_local (Eastern, like 2027-08-28 19:00) or start_at (ISO), and the draft must finish before the first kickoff. "
                     "Send when manual and no time to start it yourself from the draft room.",
            "order": "Random by default, or set by the commissioner with draft_order before the draft starts."}


def concrete_start(started_at: datetime, *, teams: int, rounds: int, seconds: int, kickoff: datetime | None) -> datetime:
    """The time a no-time live draft starts by itself: a day after the lobby started, and for a real league early enough to finish before kickoff.
    Pure in its inputs, so repeating the lobby's start gives the same time."""

    at = started_at.astimezone(timezone.utc).replace(microsecond=0) + timedelta(hours=MANUAL_FALLBACK_HOURS)
    if kickoff is not None:
        latest = kickoff - timedelta(seconds=teams * rounds * seconds + 60)
        at = min(at, latest.astimezone(timezone.utc).replace(microsecond=0))
    return at


def edit(row: Mapping[str, Any], raw: Any, *, teams: int, host: Mapping[str, Any], now: datetime, kickoff: datetime | None) -> tuple[dict[str, Any] | None, bool]:
    """The commissioner's ``draft`` choice applied to the row's current one. Returns (new stored draft or None for auto, changed).
    Raises ValueError with a plain message for a bad choice."""

    if not isinstance(raw, Mapping):
        raise ValueError("draft must be an object.")
    unknown = [k for k in raw if k not in ("type", "when", "start_at", "start_local", "seconds")]
    if unknown:
        raise ValueError("draft can only hold type, when, start_at, start_local and seconds.")
    old = stored_of(row)
    kind = raw.get("type", "live" if old else "auto")
    if kind not in TYPES:
        raise ValueError("draft type must be auto or live.")
    if kind == "auto":
        if any(k in raw for k in ("when", "start_at", "start_local", "seconds")):
            raise ValueError("An automatic draft has no start time or clock.")
        return None, old is not None
    seconds = raw.get("seconds", old["seconds"] if old else DEFAULT_SECONDS)
    if isinstance(seconds, bool) or seconds not in SECONDS_CHOICES:
        raise ValueError("seconds must be one of: " + ", ".join(str(s) for s in SECONDS_CHOICES) + ".")
    when = raw.get("when")
    if when is not None and when not in WHENS:
        raise ValueError("when must be manual or set.")
    start = parse_start(raw)
    if when == "manual" and start is not None:
        raise ValueError("A draft you start yourself has no start time.")
    if when == "manual" or (when is None and start is None and old is not None and is_manual(old)):
        new = {"type": "live", "start_at": None, "seconds": int(seconds)}
        if new == old:
            return old, False
        # no time to check, but the draft must still be able to finish before a real league's first kickoff
        why = check_start(now + timedelta(seconds=MIN_LEAD_SECONDS), now=now, teams=teams, rounds=rounds_of(host, teams), seconds=int(seconds),
                          kickoff=kickoff)
        if why:
            raise ValueError(MESSAGES[why])
        return new, True
    if start is None:
        if old is None or is_manual(old):
            raise ValueError(MESSAGES["draft_time_required"])
        start = parse_time(old["start_at"])
    new = {"type": "live", "start_at": iso_z(start), "seconds": int(seconds)}
    if new == old:
        return old, False
    why = check_start(start, now=now, teams=teams, rounds=rounds_of(host, teams), seconds=int(seconds), kickoff=kickoff)
    if why:
        raise ValueError(MESSAGES[why])
    return new, True


def change_line(old: Mapping[str, Any] | None, new: Mapping[str, Any] | None) -> dict[str, Any]:
    return {"field": "draft", "label": "Draft", "from_text": say(old), "to_text": say(new)}


def epoch(text: str) -> int:
    return int(math.floor(parse_time(text).timestamp()))
