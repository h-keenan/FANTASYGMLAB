"""Build weekly periods from a schedule. Zero-game weeks become skip periods."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from modules.nba.types import CANCELLED, Game, Period


def _local_week_start(d: datetime, tz: ZoneInfo, week_start_weekday: int) -> date:
    local = d.astimezone(tz).date()
    return local - timedelta(days=(local.weekday() - week_start_weekday) % 7)


def _utc_midnight(day: date, tz: ZoneInfo) -> datetime:
    return datetime.combine(day, time.min, tzinfo=tz).astimezone(timezone.utc)


def build_periods(games, season: str, tz_name: str = "America/New_York",
                  week_start_weekday: int = 0) -> list:
    """Group games into local calendar weeks.

    Every week between the first and last game is returned, so a break week with
    no playable games shows up as kind="skip" with no code naming it. Cancelled
    games never count toward a week; postponed games stay listed with the week
    their current tip-off falls in.
    """
    tz = ZoneInfo(tz_name)
    by_week: dict = {}
    for g in games:
        by_week.setdefault(_local_week_start(g.tip_utc, tz, week_start_weekday), []).append(g)
    if not by_week:
        return []
    first, last = min(by_week), max(by_week)
    out, day = [], first
    while day <= last:
        in_week = sorted(by_week.get(day, []), key=lambda g: (g.tip_utc, g.game_id))
        playable = [g for g in in_week if g.status != CANCELLED]
        out.append(Period(
            period_id=f"{season}-{day.isoformat()}",
            label=f"Week of {day.strftime('%b')} {day.day}",
            start_utc=_utc_midnight(day, tz),
            end_utc=_utc_midnight(day + timedelta(days=7), tz),
            kind="week" if playable else "skip",
            game_ids=tuple(g.game_id for g in in_week),
        ))
        day += timedelta(days=7)
    return out


def games_per_team(period: Period, games_by_id: dict) -> dict:
    """team_id -> number of playable games in the period (data, never assumed)."""
    counts: dict = {}
    for gid in period.game_ids:
        g = games_by_id[gid]
        if g.status == CANCELLED:
            continue
        for t in (g.home_team_id, g.away_team_id):
            counts[t] = counts.get(t, 0) + 1
    return counts
