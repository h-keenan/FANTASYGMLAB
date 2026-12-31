"""The calendar of a real NFL week: kickoffs, byes, the settle moment (daylight saving included) and why a week waits."""

from __future__ import annotations

import os
import time
from datetime import datetime, timedelta, timezone

import pytest

from modules.fantasy_stats_source import PlayerWeekStats, WeekSnapshot
from modules.sim import real_clock as rc
from modules.sim.real_data import FileSource
from tests.real_week_support import GAMES, SEASON, STATS


@pytest.fixture(scope="module")
def games():
    return FileSource(str(STATS), str(GAMES)).games(SEASON)


def utc(*parts):
    return datetime(*parts, tzinfo=timezone.utc)


def test_week_one_kickoffs_and_the_first_settle_moment(games):
    cal = rc.week_calendar(games, SEASON, 1)
    assert cal.first_kickoff == utc(2025, 9, 5, 0, 20)  # Thursday 20:20 Eastern
    assert cal.last_kickoff == utc(2025, 9, 9, 0, 15)  # Monday 20:15 Eastern
    assert cal.settle_at == utc(2025, 9, 10, 10, 0)  # Wednesday 6:00 AM Eastern daylight time
    assert cal.byes == ()
    assert cal.kickoffs["DAL"] == cal.kickoffs["PHI"] == utc(2025, 9, 5, 0, 20)
    assert len(cal.kickoffs) == 32


def test_settle_moment_follows_daylight_saving_not_a_fixed_offset(games):
    # Eastern time ended daylight saving on Sunday 2 Nov 2025: Wednesday 6:00 AM is 10:00 UTC before it and 11:00 UTC after it.
    assert rc.week_calendar(games, SEASON, 8).settle_at == utc(2025, 10, 29, 10, 0)
    assert rc.week_calendar(games, SEASON, 9).settle_at == utc(2025, 11, 5, 11, 0)
    # and the spring change (8 Mar 2026), with a made-up week whose last game is Monday 9 Mar
    before = [{"game_id": "a", "season": 2026, "week": 9, "away_team": "A", "home_team": "B", "kickoff_at": "2026-03-03T01:15:00Z", "status": "final"}]
    after = [{"game_id": "b", "season": 2026, "week": 9, "away_team": "A", "home_team": "B", "kickoff_at": "2026-03-10T00:15:00Z", "status": "final"}]
    assert rc.week_calendar(before, 2026, 9).settle_at == utc(2026, 3, 4, 11, 0)
    assert rc.week_calendar(after, 2026, 9).settle_at == utc(2026, 3, 11, 10, 0)


@pytest.mark.parametrize("zone", ["UTC", "America/Los_Angeles", "Asia/Tokyo", "Pacific/Auckland"])
def test_the_calendar_does_not_depend_on_the_machine_time_zone(games, zone):
    old = os.environ.get("TZ")
    os.environ["TZ"] = zone
    time.tzset()
    try:
        got = [(c.first_kickoff, c.last_kickoff, c.settle_at, c.byes) for c in (rc.week_calendar(games, SEASON, w) for w in range(1, 19))]
    finally:
        if old is None:
            os.environ.pop("TZ", None)
        else:
            os.environ["TZ"] = old
        time.tzset()
    assert got == [(c.first_kickoff, c.last_kickoff, c.settle_at, c.byes) for c in (rc.week_calendar(games, SEASON, w) for w in range(1, 19))]
    assert got[0][2] == utc(2025, 9, 10, 10, 0)


def test_every_2025_week_settles_on_a_wednesday_morning_eastern_at_least_30_hours_after_the_last_game(games):
    from zoneinfo import ZoneInfo

    for week in range(1, 19):
        cal = rc.week_calendar(games, SEASON, week)
        local = cal.settle_at.astimezone(ZoneInfo("America/New_York"))
        assert (local.weekday(), local.hour, local.minute) == (2, 6, 0), week
        assert cal.settle_at - cal.last_kickoff >= timedelta(hours=30), week


def test_byes_come_from_the_schedule_and_never_from_a_guess(games):
    assert rc.week_calendar(games, SEASON, 5).byes == ("ATL", "CHI", "GB", "PIT")
    assert rc.week_calendar(games, SEASON, 8).byes == ("ARI", "DET", "JAX", "LA", "LV", "SEA")
    table = rc.bye_weeks(games, SEASON, 14)
    assert table["GB"] == 5 and table["SF"] == 14 and len(table) == 32
    assert rc.week_calendar(games, SEASON, 30) is None  # a week the schedule does not hold is None, not invented


def test_a_game_that_is_not_final_holds_the_week_and_says_which(games):
    cal = rc.week_calendar(games, SEASON, 3)
    rows = [dict(g) for g in cal.games]
    rows[0].update(status="scheduled", home_score=None, away_score=None)
    held = rc.week_calendar(rows, SEASON, 3)
    ready = rc.readiness(held, held.settle_at + timedelta(hours=1), _snapshot_for(held))
    assert not ready.ready and ready.reasons == (f"game_not_final:{rows[0]['game_id']}",)
    assert "not final" in ready.say()
    assert ready.retry_at == held.settle_at + timedelta(hours=1, minutes=rc.RETRY_MINUTES)


def test_missing_stats_hold_the_week_and_name_the_team(games):
    cal = rc.week_calendar(games, SEASON, 3)
    now = cal.settle_at
    assert rc.readiness(cal, now, None).reasons == ("stats_not_loaded",)
    snap = _snapshot_for(cal, skip="KC")
    ready = rc.readiness(cal, now, snap)
    assert ready.reasons == ("stats_missing:KC",) and "KC" in ready.say()
    assert rc.readiness(cal, now, _snapshot_for(cal)).ready


def test_a_week_never_settles_before_its_moment_whoever_asks(games):
    cal = rc.week_calendar(games, SEASON, 3)
    for moment in (cal.first_kickoff, cal.last_kickoff, cal.settle_at - timedelta(seconds=1)):
        ready = rc.readiness(cal, moment, _snapshot_for(cal))
        assert not ready.ready and ready.reasons[0].startswith("before_settle_time:") and ready.retry_at == cal.settle_at
    assert rc.readiness(cal, cal.settle_at, _snapshot_for(cal)).ready
    assert not rc.readiness(None, cal.settle_at).ready and rc.readiness(None, cal.settle_at).reasons == ("no_schedule",)


def test_a_cancelled_game_does_not_hold_the_week_and_names_its_teams(games):
    cal = rc.week_calendar(games, SEASON, 3)
    gid = cal.games[0]["game_id"]
    rows = rc.games_from_nflverse(_csv_rows(), cancelled={gid: "weather"})
    held = rc.week_calendar(rows, SEASON, 3)
    away, home = cal.games[0]["away_team"], cal.games[0]["home_team"]
    assert held.cancelled_teams == {away: "weather", home: "weather"}
    assert [g["status"] for g in held.games if g["game_id"] == gid] == ["cancelled"]
    assert away not in held.byes and home not in held.byes
    assert rc.readiness(held, held.settle_at, _snapshot_for(held, skip=None, skip_teams={away, home})).ready


def test_a_moved_game_moves_the_settle_moment(games):
    cal = rc.week_calendar(games, SEASON, 3)
    rows = [dict(g) for g in cal.games]
    rows[-1]["kickoff_at"] = "2025-09-25T00:15:00Z"  # postponed from Monday night to the next Wednesday evening local time
    moved = rc.week_calendar(rows, SEASON, 3)
    assert moved.settle_at > cal.settle_at and moved.settle_at - moved.last_kickoff >= timedelta(hours=30)


def _csv_rows():
    import csv

    with open(GAMES, newline="") as fh:
        return [r for r in csv.DictReader(fh) if r["season"] == str(SEASON)]


def _snapshot_for(cal, skip=None, skip_teams=()):
    lines = {}
    for g in cal.games:
        for team in (g["away_team"], g["home_team"]):
            if team == skip or team in skip_teams:
                continue
            pid = f"00-{team}"
            lines[pid] = PlayerWeekStats(pid, pid, "QB", team, "", {"pass_yd": 1.0})
    return WeekSnapshot(cal.season, cal.week, "nflverse", None, lines)


def _week(status_of_last="final", kickoff="2025-11-04T01:15:00Z"):
    first = (datetime.strptime(kickoff, "%Y-%m-%dT%H:%M:%SZ") - timedelta(days=2)).strftime("%Y-%m-%dT%H:%M:%SZ")
    return [{"game_id": "x1", "season": 2025, "week": 9, "away_team": "A", "home_team": "B", "kickoff_at": first, "status": "final"},
            {"game_id": "x2", "season": 2025, "week": 9, "away_team": "C", "home_team": "D", "kickoff_at": kickoff, "status": status_of_last}]


@pytest.mark.parametrize("last,before,at", [
    ("2025-09-09T00:15:00Z", utc(2025, 9, 10, 9, 59, 59), utc(2025, 9, 10, 10, 0)),  # Eastern daylight time: 6:00 AM is 10:00 UTC
    ("2025-11-04T01:15:00Z", utc(2025, 11, 5, 10, 59, 59), utc(2025, 11, 5, 11, 0)),  # after daylight saving ended (2 Nov 2025): 6:00 AM is 11:00 UTC
    ("2026-03-10T00:15:00Z", utc(2026, 3, 11, 9, 59, 59), utc(2026, 3, 11, 10, 0)),  # after it began again (8 Mar 2026): back to 10:00 UTC
])
def test_the_week_settles_at_6_am_eastern_across_both_daylight_saving_changes(last, before, at):
    rows = [{**g, "season": 2025 if "2025" in last else 2026} for g in _week(kickoff=last)]
    cal = rc.week_calendar(rows, rows[0]["season"], 9)
    assert cal.settle_at == at and rc.SETTLE_HOUR == 6
    assert rc.explain(f"before_settle_time:{rc._utc_text(at)}") == f"The week settles {rc._utc_text(at)}."
    assert rc.readiness(cal, before, None).reasons[0].startswith("before_settle_time")  # one second early: it waits


def test_a_week_with_a_game_that_is_not_final_at_6_am_still_waits_and_never_settles_early():
    rows = _week("scheduled")
    cal = rc.week_calendar(rows, 2025, 9)
    got = rc.readiness(cal, cal.settle_at, None)
    assert got.ready is False and got.reasons == ("game_not_final:x2",) and got.retry_at == cal.settle_at + timedelta(minutes=rc.RETRY_MINUTES)
    final = rc.week_calendar(_week(), 2025, 9)
    assert rc.readiness(final, final.settle_at, None).reasons == ("stats_not_loaded",)  # final games, stats not in yet: still waits
    assert rc.readiness(final, final.settle_at - timedelta(seconds=1), None).ready is False
    assert rc.MIN_GAP_HOURS == 30 and final.settle_at - final.last_kickoff >= timedelta(hours=30)


def test_every_waiting_reason_reads_as_a_plain_sentence_for_a_person():
    words = {
        "no_schedule": "The schedule for this week is not loaded yet.",
        "no_kickoff": "A game in this week has no kickoff time yet.",
        "game_not_final:2025_01_DAL_PHI": "The week waits for DAL at PHI, which is not final yet.",
        "game_not_final:odd-id": "The week waits for odd-id, which is not final yet.",
        "game_not_final": "The week waits for a game that is not final yet.",
        "stats_not_loaded": "The week's stats are not loaded yet.",
        "stats_missing:BUF": "The week waits for the stats of BUF, which are not in yet.",
        "stats_missing": "The week waits for stats that are not in yet.",
    }
    for reason, text in words.items():
        assert rc.explain(reason) == text
        assert "(" not in text and "\u2014" not in text and "\u2013" not in text
