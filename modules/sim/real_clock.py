"""The calendar of a real NFL week: when it starts, who plays when, who is on a bye and when it settles.

Everything is a pure function of the schedule rows (``nfl_games`` shape) and the moment ``now`` the caller passes in; nothing here
reads a wall clock, a database or the network. A week SETTLES on the first Wednesday at 6:00 AM America/New_York that is at least
``MIN_GAP_HOURS`` after its last kickoff (daylight saving is handled by the time zone, not by a fixed UTC offset), and only when every
game that was not cancelled is final and the week's stats are loaded. A week that is not complete does not settle: it waits and says
why. There is no argument, flag or role that settles a week early; ``readiness`` is the only gate and it never looks at who asks.

Game rows are plain dicts: ``game_id, season, week, away_team, home_team, kickoff_at`` (UTC, ``2025-09-05T00:20:00Z``), ``status``
(``scheduled`` | ``final`` | ``cancelled``), ``away_score, home_score``, ``updated_at``, ``reason``. ``games_from_nflverse`` builds them
from nflverse ``games.csv`` rows (the kickoff there is Eastern clock time).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Iterable, Mapping, Sequence
from zoneinfo import ZoneInfo

SETTLE_TZ = "America/New_York"
SETTLE_WEEKDAY = 2  # Wednesday (Monday = 0)
SETTLE_HOUR = 6
MIN_GAP_HOURS = 30  # a week never settles sooner than this after its last kickoff
RETRY_MINUTES = 15  # a complete-looking week that is still missing something is looked at again this often
STATUSES = ("scheduled", "final", "cancelled")
WEEK_WINDOW_DAYS = 6  # a game that is not final and kicks off later than this after the week's first kickoff has been moved out of the week (postponed)
_GAME_TZ = ZoneInfo("America/New_York")  # nflverse publishes gametime on the Eastern clock


def _utc_text(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
MONTHS = ("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December")


def eastern_text(moment: datetime) -> str:
    """A moment the way a league reads it: ``Wednesday, October 15 at 10:00 AM Eastern`` (the weekday and month are fixed English words, so the
    text never depends on the machine's language or time zone)."""

    at = moment.astimezone(ZoneInfo(SETTLE_TZ))
    return f"{DAYS[at.weekday()]}, {MONTHS[at.month - 1]} {at.day} at {at.hour % 12 or 12}:{at.minute:02d} {'AM' if at.hour < 12 else 'PM'} Eastern"


def parse_utc(text: Any) -> datetime | None:
    if not text:
        return None
    try:
        return datetime.strptime(str(text), "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _blank(value: Any) -> bool:
    return str(value if value is not None else "").strip() in ("", "NA", "nan", "None")


def kickoff_utc(gameday: Any, gametime: Any) -> str | None:
    """UTC text for an Eastern ``gameday`` + ``gametime``, or None when either is missing (never guessed)."""

    if _blank(gameday) or _blank(gametime):
        return None
    try:
        local = datetime.strptime(f"{str(gameday).strip()} {str(gametime).strip()}", "%Y-%m-%d %H:%M").replace(tzinfo=_GAME_TZ)
    except ValueError:
        return None
    return _utc_text(local)


def games_from_nflverse(rows: Iterable[Mapping[str, Any]], *, updated_at: str | None = None,
                        cancelled: Mapping[str, str] | None = None) -> list[dict[str, Any]]:
    """``nfl_games`` rows from nflverse ``games.csv`` rows (regular season only). A game is ``final`` when both scores are there;
    ``cancelled`` maps ``game_id`` to the official reason for a game that was cancelled (nflverse itself has no such column)."""

    out: list[dict[str, Any]] = []
    for row in rows:
        if str(row.get("game_type") or "REG") != "REG":
            continue
        gid = str(row.get("game_id") or "")
        if not gid:
            continue
        done = not _blank(row.get("home_score")) and not _blank(row.get("away_score"))
        reason = (cancelled or {}).get(gid, "")
        out.append({
            "game_id": gid, "season": int(float(row["season"])), "week": int(float(row["week"])),
            "away_team": str(row["away_team"]), "home_team": str(row["home_team"]),
            "kickoff_at": kickoff_utc(row.get("gameday"), row.get("gametime")),
            "status": "cancelled" if reason else "final" if done else "scheduled",
            "away_score": int(float(row["away_score"])) if done and not reason else None,
            "home_score": int(float(row["home_score"])) if done and not reason else None,
            "updated_at": updated_at, "reason": reason,
        })
    return sorted(out, key=lambda g: (g["season"], g["week"], str(g["kickoff_at"]), g["game_id"]))


@dataclass(frozen=True)
class SettleRule:
    tz: str = SETTLE_TZ
    weekday: int = SETTLE_WEEKDAY
    hour: int = SETTLE_HOUR
    min_gap_hours: int = MIN_GAP_HOURS


DEFAULT_RULE = SettleRule()


def settle_moment(last_kickoff: datetime, rule: SettleRule = DEFAULT_RULE) -> datetime:
    """The first ``rule.weekday`` at ``rule.hour`` local time that is at least ``rule.min_gap_hours`` after ``last_kickoff`` (UTC)."""

    zone = ZoneInfo(rule.tz)
    day: date = last_kickoff.astimezone(zone).date()
    for _ in range(15):
        if day.weekday() == rule.weekday:
            at = datetime.combine(day, time(rule.hour, 0), tzinfo=zone).astimezone(timezone.utc)
            if at - last_kickoff >= timedelta(hours=rule.min_gap_hours):
                return at
        day += timedelta(days=1)
    raise ValueError("no settle moment found")  # unreachable: a week has a Wednesday


@dataclass(frozen=True)
class WeekCalendar:
    season: int
    week: int
    games: tuple[Mapping[str, Any], ...]
    kickoffs: Mapping[str, datetime]  # NFL team -> its kickoff (UTC)
    byes: tuple[str, ...]  # teams with no game this week (from the season's own schedule, never invented)
    first_kickoff: datetime | None
    last_kickoff: datetime | None
    settle_at: datetime | None
    cancelled: tuple[Mapping[str, Any], ...]
    postponed: tuple[Mapping[str, Any], ...] = ()  # games moved past the week's window and not played: the week does not wait for them, their players score 0

    @property
    def postponed_teams(self) -> dict[str, str]:
        """NFL team -> the plain note for a game that was moved out of the week (those players score 0 this week)."""

        out: dict[str, str] = {}
        for g in self.postponed:
            at = parse_utc(g.get("kickoff_at"))
            note = "The game was moved to " + (eastern_text(at) if at is not None else "a later date") + " and was not played this week, so these players score 0."
            out[str(g["home_team"])] = out[str(g["away_team"])] = note
        return out

    @property
    def cancelled_teams(self) -> dict[str, str]:
        """NFL team -> the official reason its game was cancelled (those players score 0)."""

        out: dict[str, str] = {}
        for g in self.cancelled:
            reason = str(g.get("reason") or "cancelled")
            out[str(g["home_team"])] = reason
            out[str(g["away_team"])] = reason
        return out


def week_calendar(games: Sequence[Mapping[str, Any]], season: int, week: int, rule: SettleRule = DEFAULT_RULE) -> WeekCalendar | None:
    """The week's calendar, or None when the schedule has no game for it (a week nobody loaded yet is never guessed)."""

    this = [g for g in games if int(g["season"]) == season and int(g["week"]) == week]
    if not this:
        return None
    teams = {str(t) for g in games if int(g["season"]) == season for t in (g["home_team"], g["away_team"])}
    playing = {str(t) for g in this for t in (g["home_team"], g["away_team"])}
    kicks: dict[str, datetime] = {}
    moments: list[datetime] = []
    firsts = [at for g in this if g.get("status") != "cancelled" and (at := parse_utc(g.get("kickoff_at"))) is not None]
    edge = min(firsts) + timedelta(days=WEEK_WINDOW_DAYS) if firsts else None
    moved = tuple(g for g in this if edge is not None and g.get("status") == "scheduled" and (at := parse_utc(g.get("kickoff_at"))) is not None and at > edge)
    for g in this:
        at = parse_utc(g.get("kickoff_at"))
        if at is None:
            continue
        if g in moved:
            continue  # moved out of the week: it neither moves the settle moment nor keeps the week waiting
        moments.append(at)
        kicks[str(g["home_team"])] = at
        kicks[str(g["away_team"])] = at
    last = max(moments) if moments else None
    return WeekCalendar(
        season, week, tuple(sorted(this, key=lambda g: str(g["game_id"]))), dict(sorted(kicks.items())), tuple(sorted(teams - playing)),
        min(moments) if moments else None, last, settle_moment(last, rule) if last else None,
        tuple(g for g in this if g.get("status") == "cancelled"), moved,
    )


def bye_weeks(games: Sequence[Mapping[str, Any]], season: int, last_week: int) -> dict[str, int]:
    """NFL team -> its bye week within weeks ``1..last_week``, read from the schedule (a team with no bye in that range is left out)."""

    out: dict[str, int] = {}
    for week in range(1, last_week + 1):
        cal = week_calendar(games, season, week)
        for team in (cal.byes if cal else ()):
            out.setdefault(team, week)
    return out


@dataclass(frozen=True)
class Readiness:
    ready: bool
    reasons: tuple[str, ...]
    retry_at: datetime | None

    def say(self) -> str:
        """The first reason as plain words (what a screen or a log line shows)."""

        return explain(self.reasons[0]) if self.reasons else ""


def _game_words(game_id: str) -> str:
    """``2025_01_DAL_PHI`` (nflverse: season, week, away, home) as "DAL at PHI"; any other id is shown as it is."""

    parts = game_id.split("_")
    return f"{parts[2]} at {parts[3]}" if len(parts) == 4 and parts[0].isdigit() and parts[1].isdigit() else game_id


def explain(reason: str) -> str:
    """One waiting reason (``kind`` or ``kind:what``) as a plain sentence for a person."""

    kind, _, what = reason.partition(":")
    return {
        "no_schedule": "The schedule for this week is not loaded yet.",
        "no_kickoff": "A game in this week has no kickoff time yet.",
        "before_settle_time": f"The week settles {what}.",
        "game_not_final": f"The week waits for {_game_words(what)}, which is not final yet." if what else "The week waits for a game that is not final yet.",
        "stats_not_loaded": "The week's stats are not loaded yet.",
        "stats_missing": f"The week waits for the stats of {what}, which are not in yet." if what else "The week waits for stats that are not in yet.",
    }.get(kind, reason)


def team_has_lines(snapshot: Any, team: str) -> bool:
    return any(ln.team == team and not str(pid).startswith("DEF:") for pid, ln in snapshot.lines.items())


def readiness(cal: WeekCalendar | None, now: datetime, snapshot: Any = None) -> Readiness:
    """Can this week settle at ``now``? Never early, whoever asks. ``snapshot`` is the week's ``WeekSnapshot`` (None = not loaded)."""

    if cal is None:
        return Readiness(False, ("no_schedule",), None)
    if cal.settle_at is None:
        return Readiness(False, ("no_kickoff",), None)
    if now < cal.settle_at:
        return Readiness(False, (f"before_settle_time:{_utc_text(cal.settle_at)}",), cal.settle_at)
    retry = now + timedelta(minutes=RETRY_MINUTES)
    reasons = [f"game_not_final:{g['game_id']}" for g in cal.games if g.get("status") == "scheduled" and g not in cal.postponed]
    if reasons:
        return Readiness(False, tuple(reasons), retry)
    if snapshot is None:
        return Readiness(False, ("stats_not_loaded",), retry)
    missing = [f"stats_missing:{t}" for g in cal.games if g.get("status") == "final"
               for t in sorted((str(g["away_team"]), str(g["home_team"]))) if not team_has_lines(snapshot, t)]
    if missing:
        return Readiness(False, tuple(missing), retry)
    return Readiness(True, (), None)


__all__ = [
    "SETTLE_TZ", "SETTLE_WEEKDAY", "SETTLE_HOUR", "MIN_GAP_HOURS", "RETRY_MINUTES", "SettleRule", "DEFAULT_RULE", "WeekCalendar", "Readiness",
    "games_from_nflverse", "bye_weeks", "kickoff_utc", "parse_utc", "settle_moment", "week_calendar", "readiness", "explain", "team_has_lines",
]
