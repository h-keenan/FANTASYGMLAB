"""A friends league whose commissioner saved a game time with a time zone keeps its wall-clock time across daylight saving.
A league without a zone (every league before this, and saves from old app builds) behaves exactly as it always did, on UTC."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest

from modules.sim import friend_clock as clock
from modules.sim.league_store import iso, parse_time
from tests.test_sim_commissioner import _row, due, home, post, started
from tests.test_sim_friend_leagues import hdr

H = timedelta(hours=1)
NY = ZoneInfo("America/New_York")
UTC = timezone.utc


def zrow(cadence, local, tz="America/New_York"):
    return {**_row(cadence, "01:00"), "settings": {"game_clock": {"tz": tz, "local": local}}}


def local(at):
    return at.astimezone(NY).strftime("%a %H:%M")


def run(row, first, games):
    out = [first]
    for _ in range(games):
        out.append(clock.next_after(out[-1], row, out[-1] + timedelta(seconds=30)))
    return out


def test_eight_pm_stays_eight_pm_across_the_spring_change_weekly():
    first = datetime(2027, 3, 7, 20, tzinfo=NY).astimezone(UTC)  # Sunday, the week before the clocks go forward
    games = run(zrow(168, "20:00"), first, 3)
    assert [local(g) for g in games] == ["Sun 20:00"] * 4
    assert games[1] - games[0] == 167 * H  # the week that lost an hour
    assert games[2] - games[1] == 168 * H and games[3] - games[2] == 168 * H


def test_eight_pm_stays_eight_pm_across_the_fall_change_weekly():
    first = datetime(2027, 10, 31, 20, tzinfo=NY).astimezone(UTC)
    games = run(zrow(168, "20:00"), first, 2)
    assert [local(g) for g in games] == ["Sun 20:00"] * 3
    assert games[1] - games[0] == 169 * H and games[2] - games[1] == 168 * H


@pytest.mark.parametrize("cadence", (24, 48, 72))
def test_a_short_week_across_the_change_never_skips_or_doubles_a_game(cadence):
    for start in (datetime(2027, 3, 1, 20, tzinfo=NY), datetime(2027, 10, 25, 20, tzinfo=NY)):
        games = run(zrow(cadence, "20:00"), start.astimezone(UTC), 12)
        assert all(local(g)[4:] == "20:00" for g in games)
        gaps = [(b - a) / H for a, b in zip(games, games[1:])]
        assert all(cadence - 1 <= g <= cadence + 1 for g in gaps), gaps


def test_a_game_near_midnight_that_the_change_pushes_over_midnight_keeps_its_own_day():
    first = datetime(2027, 3, 7, 23, 30, tzinfo=NY).astimezone(UTC)
    games = run(zrow(168, "23:30"), first, 2)
    assert [local(g) for g in games] == ["Sun 23:30", "Sun 23:30", "Sun 23:30"]


def test_the_nonexistent_and_the_doubled_hour_give_one_game_a_day():
    spring = run(zrow(24, "02:30"), datetime(2027, 3, 13, 2, 30, tzinfo=NY).astimezone(UTC), 3)  # 2:30 AM does not exist on Mar 14
    assert spring[1].astimezone(NY).strftime("%d %H:%M") == "14 03:30"  # it runs after the gap
    assert spring[2].astimezone(NY).strftime("%d %H:%M") == "15 02:30"
    fall = run(zrow(24, "01:30"), datetime(2027, 11, 6, 1, 30, tzinfo=NY).astimezone(UTC), 3)  # 1:30 AM happens twice on Nov 7
    assert [g.astimezone(NY).strftime("%d %H:%M") for g in fall] == ["06 01:30", "07 01:30", "08 01:30", "09 01:30"]
    assert fall[1].utcoffset() == timedelta(0) and (fall[1] - fall[0]) / H == 24  # the first pass of the doubled hour


def test_a_league_without_a_zone_behaves_exactly_as_before():
    base = datetime(2027, 1, 4, tzinfo=UTC)
    for cadence in (24, 48, 72):
        for hour in range(0, 24, 5):
            row = _row(cadence, f"{hour:02d}:00")
            assert clock.zoned_clock(row) is None
            assert clock.next_after(base + 3 * H, row, base + 3 * H) == clock.next_after(base + 3 * H, {**row, "settings": {"x": 1}}, base + 3 * H)
            assert clock.game_time(row) == f"{hour:02d}:00"
    assert clock.next_after(base, _row(24, "20:00")) == datetime(2027, 1, 5, 20, tzinfo=UTC)  # UTC snap, no daylight-saving correction


@pytest.mark.parametrize("bad", (None, "", "Nowhere/City", "../etc/passwd", "America/New_York/../x", "x" * 200, 5, ["UTC"], "America//New_York", "zone.tab"))
def test_a_bad_zone_name_is_ignored(bad):
    assert clock.zone_info(bad) is None
    row = {**_row(24, "20:00"), "settings": {"game_clock": {"tz": bad, "local": "20:00"}}}
    assert clock.zoned_clock(row) is None
    assert clock.game_time(row) == "20:00"


def test_a_bad_local_time_is_ignored():
    row = {**_row(24, "20:00"), "settings": {"game_clock": {"tz": "America/New_York", "local": "25:99"}}}
    assert clock.zoned_clock(row) is None


def test_the_commissioner_saves_a_zone_and_the_clock_keeps_the_wall_time():
    env, code, lid = started()
    d0 = due(env, lid)
    env.clock[0] = d0 - 3 * 24 * H
    utc_hour = datetime(env.clock[0].year, env.clock[0].month, env.clock[0].day, 0, tzinfo=NY).astimezone(UTC).hour  # midnight New York
    out = post(env, "host", lid, "game-time", game_hour=(utc_hour + 20) % 24, time_zone="America/New_York")
    assert out["changed"]
    row = env.store.get(lid)
    assert row["settings"]["game_clock"] == {"tz": "America/New_York", "local": "20:00"} and row["settings"]["oneseason_v"]
    assert clock.zoned_clock(row)[1] == "20:00"
    assert local(parse_time(row["next_due_at"]))[4:] == "20:00"
    assert home(env, lid)["league"]["game_time_utc"] == clock.game_time(row, env.clock[0])
    again = post(env, "host", lid, "game-time", game_hour=(utc_hour + 20) % 24, time_zone="America/New_York")
    assert again["changed"] is False  # the same wall time in the same zone is not a change


def test_a_save_without_a_zone_from_an_old_build_goes_back_to_utc():
    env, code, lid = started()
    env.clock[0] = due(env, lid) - 3 * 24 * H
    post(env, "host", lid, "game-time", game_hour=1, time_zone="America/New_York")
    assert clock.zoned_clock(env.store.get(lid)) is not None
    out = post(env, "host", lid, "game-time", game_hour=2)
    assert out["changed"] and clock.zoned_clock(env.store.get(lid)) is None and env.store.get(lid)["game_time"] == "02:00"


def test_an_unknown_zone_in_the_request_keeps_the_utc_behaviour_and_does_not_fail():
    env, code, lid = started()
    env.clock[0] = due(env, lid) - 3 * 24 * H
    for bad in ("Nowhere/City", "../../x", 5):
        r = env.client.post(f"/v1/sim/leagues/{lid}/commissioner/game-time", json={"game_hour": 20, "time_zone": bad}, headers=hdr("host"))
        assert r.status_code == 200
    assert clock.zoned_clock(env.store.get(lid)) is None and env.store.get(lid)["game_time"] == "20:00"


def test_the_timer_schedules_the_next_game_on_the_wall_clock_after_a_change():
    env, code, lid = started()
    lg = env.store.get(lid)
    env.store.set_league(lid, {"cadence_hours": 168, "game_time": "01:00", "settings": {**lg["settings"], "game_clock": {"tz": "America/New_York", "local": "20:00"}},
                               "next_due_at": iso(datetime(2027, 3, 7, 20, tzinfo=NY).astimezone(UTC))})
    claimed = {**env.store.get(lid)}
    scheduled = parse_time(claimed["next_due_at"])
    clock.after_tick(env.store, claimed, {"locked_until": "1970-01-01T00:00:00Z"}, scheduled, scheduled + timedelta(seconds=40))
    assert local(due(env, lid)) == "Sun 20:00" and due(env, lid) - scheduled == 167 * H


# ---- a NEW league gets its zone when it starts

def _started(**body):
    from tests.test_sim_friend_leagues import code_of, join, make_app, run_pass

    env = make_app()
    code = code_of(env)
    for user, team in (("ann", "Ann FC"), ("ben", "Ben FC")):
        assert join(env, code, user, team)["ok"]
    out = env.client.post(f"/v1/sim/lobbies/{code}/start", json=body, headers=hdr("host")).json()
    assert out["ok"], out
    lid = out["lobby"]["league_id"]
    assert run_pass(env, env.clock[0])["errors"] == []
    return env, code, lid


def test_with_first_game_fills_the_wall_clock_from_the_first_game_including_half_hour_zones():
    first = datetime(2027, 3, 1, 14, 30, tzinfo=UTC)  # 20:00 in Kolkata
    league = {"settings": {"game_clock": clock.pending_clock("Asia/Kolkata"), "oneseason_v": 1}}
    out = clock.with_first_game(league, first)
    assert out["game_clock"] == {"tz": "Asia/Kolkata", "local": "20:00"} and out["oneseason_v"] == 1
    assert clock.zoned_clock({"settings": out})[1] == "20:00"
    assert clock.with_first_game({"settings": out}, first) is None  # already filled in: never rewritten
    assert clock.with_first_game({"settings": {"oneseason_v": 1}}, first) is None  # no zone: nothing to do
    assert clock.pending_clock("Nowhere/City") is None and clock.pending_clock(None) is None


def test_a_new_friends_league_started_with_a_zone_keeps_its_first_games_wall_clock():
    env, code, lid = _started(time_zone="America/New_York")
    row = env.store.get(lid)
    zone, local = clock.zoned_clock(row)
    assert zone.key == "America/New_York"
    assert local == parse_time(row["next_due_at"]).astimezone(NY).strftime("%H:%M")


def test_a_new_friends_league_without_a_zone_or_with_a_bad_one_stays_on_utc():
    for kw in ({}, {"time_zone": "Nowhere/City"}, {"time_zone": 7}):
        env, code, lid = _started(**kw)
        assert "game_clock" not in env.store.get(lid)["settings"]
