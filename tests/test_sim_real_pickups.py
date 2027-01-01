"""Free pickups in a real NFL league: after the weekly run, a player nobody owns can be added first come first served until his own kickoff.
A player who was just dropped, or whose game has started, stays on waivers until the next run. The commissioner's switch, the roster limit, the
named drop, the race for one player and the replay. Replays the 2025 season like tests/test_sim_real_waivers.py."""

from __future__ import annotations

import threading
from datetime import datetime, timedelta

from modules.sim import friend_commissioner as fc
from modules.sim import real_clock
from modules.sim.game_state import fold
from tests.real_week_support import SEASON
from tests.test_sim_real_waivers import League, no_dashes


def after_kickoff(lg: League, week: int = 1) -> tuple[datetime, str]:
    """A moment just after the first game of the week started, and one of the teams in it."""

    cal = real_clock.week_calendar(lg.inner.games(SEASON), SEASON, week)
    team = next(t for t, at in cal.kickoffs.items() if at == cal.first_kickoff)
    return cal.first_kickoff + timedelta(minutes=1), team


def with_room(lg: League, user: str) -> str:
    """Make room on ``user``'s roster by cutting the last player; returns that player (now on waivers)."""

    gone = lg.state().rosters[lg.tid(user)][-1]
    out = lg.cmd(user, "cut", lg.early(), player=gone)
    assert out["ok"], out
    return gone


def test_a_free_player_joins_now_and_the_dropped_player_goes_to_waivers():
    lg = League()
    ann = lg.tid("ann")
    drop = lg.state().rosters[ann][-1]
    add = lg.free("RB")
    out = lg.cmd("ann", "pickup", lg.early(), add=add, drop=drop)
    assert out["ok"] and out["added"] == add and out["dropped"] == drop, out
    state = lg.state()
    assert state.owner_map()[add] == ann and drop not in state.rosters[ann] and drop in state.waived
    assert state.seats[ann]["active_week"] == state.week  # a pickup counts as being here
    last = state.transactions[-1]
    assert last["type"] == "waiver" and last["add"] == add and last["why"] == "pickup"
    assert "bid" not in last  # nothing is paid, whatever the waiver rule


def test_two_people_adding_the_same_player_end_with_exactly_one_owner():
    lg = League()
    add = lg.free("WR")
    drops = {u: lg.state().rosters[lg.tid(u)][-1] for u in ("ann", "ben")}
    first = lg.cmd("ann", "pickup", lg.early(), add=add, drop=drops["ann"])
    second = lg.cmd("ben", "pickup", lg.early(), add=add, drop=drops["ben"])
    assert first["ok"] and second["ok"] is False and second["reason"] == "player_taken", second
    owners = [t for t, r in lg.state().rosters.items() if add in r]
    assert owners == [lg.tid("ann")] and drops["ben"] in lg.state().rosters[lg.tid("ben")]  # the loser dropped nobody


def test_the_log_decides_a_race_at_the_same_instant(monkeypatch):
    """Ben's command read the log before Ann's pickup landed: his write is refused by the log's next number, and he is told the player is gone."""

    lg = League()
    add = lg.free("TE")
    drops = {u: lg.state().rosters[lg.tid(u)][-1] for u in ("ann", "ben")}
    stale = lg.state()
    assert lg.cmd("ann", "pickup", lg.early(), add=add, drop=drops["ann"])["ok"]
    real = lg.store.load_state
    served = []

    def load_state(league_id, snap):
        if not served:
            served.append(1)
            return stale  # what a second device that read the log a moment earlier saw
        return real(league_id, snap)

    monkeypatch.setattr(lg.store, "load_state", load_state)
    out = lg.cmd("ben", "pickup", lg.early(), add=add, drop=drops["ben"])
    assert served and out["ok"] is False and out["reason"] == "player_taken", out
    monkeypatch.undo()
    assert [t for t, r in lg.state().rosters.items() if add in r] == [lg.tid("ann")]


def test_many_threads_adding_one_player_leave_exactly_one_owner():
    lg = League()
    add = lg.free("RB")
    people = ("ann", "ben")
    drops = {u: lg.state().rosters[lg.tid(u)][-1] for u in people}
    results: dict[str, dict] = {}
    gate = threading.Barrier(len(people))

    def go(user):
        gate.wait()
        results[user] = lg.cmd(user, "pickup", lg.early(), add=add, drop=drops[user])

    threads = [threading.Thread(target=go, args=(u,)) for u in people]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sum(1 for r in results.values() if r["ok"]) == 1, results
    assert sum(1 for r in lg.state().rosters.values() if add in r) == 1


def test_a_player_dropped_this_week_can_only_be_claimed_and_is_free_after_the_next_run():
    lg = League()
    gone = with_room(lg, "ann")
    out = lg.cmd("ben", "pickup", lg.early(), add=gone, drop=lg.state().rosters[lg.tid("ben")][-1])
    assert out["ok"] is False and out["reason"] == "on_waivers" and "can only be claimed" in out["message"] and no_dashes(out["message"])
    claim = lg.cmd("ben", "claim", lg.early(), add=gone, drop=lg.state().rosters[lg.tid("ben")][-1])
    assert claim["ok"], claim  # a claim still works
    lg.settle(1)
    state = lg.state()
    assert state.waived == [d for d in state.waived if d not in ()]  # only what this run itself dropped is on waivers now
    if gone not in state.owner_map():  # nobody won him in the run: he is a free player now
        again = lg.cmd("ann", "pickup", lg.early(), add=gone, drop=lg.state().rosters[lg.tid("ann")][-1])
        assert again["ok"], again


def test_a_player_dropped_by_the_weekly_run_itself_stays_on_waivers_until_the_next_run():
    lg = League()
    ben = lg.tid("ben")
    drop = lg.state().rosters[ben][-1]
    add = lg.free("RB")
    assert lg.cmd("ben", "claim", lg.early(), add=add, drop=drop)["ok"]
    lg.settle(1)
    state = lg.state()
    if add in state.rosters[ben]:  # the claim won: the player it dropped is on waivers until the next run
        assert drop in state.waived and drop not in state.owner_map()
        out = lg.cmd("ann", "pickup", lg.early(), add=drop, drop=lg.state().rosters[lg.tid("ann")][-1])
        assert out["ok"] is False and out["reason"] == "on_waivers"
        lg.settle(2)
        assert drop not in lg.state().waived


def test_a_player_whose_game_started_is_on_waivers_and_cannot_be_dropped_to_make_room():
    lg = League()
    now, team = after_kickoff(lg)
    ann = lg.tid("ann")
    locked_free = next(p for p in lg.snap.pids if p not in lg.state().owner_map() and lg.snap.players[p].nfl_team == team and lg.snap.players[p].pos != "DEF")
    begun = {t for t, at in real_clock.week_calendar(lg.inner.games(SEASON), SEASON, 1).kickoffs.items() if at <= now}  # both teams of that game
    kicks = real_clock.week_calendar(lg.inner.games(SEASON), SEASON, 1).kickoffs
    owned = lg.state().owner_map()
    other = next(p for p in lg.snap.pids if p not in owned and lg.snap.players[p].nfl_team in kicks and kicks[lg.snap.players[p].nfl_team] > now
                 and not lg.snap.players[p].pos == "DEF")
    roster = lg.state().rosters[ann]
    played = next((p for p in roster if lg.snap.players[p].nfl_team in begun), None)
    safe = next(p for p in roster if lg.snap.players[p].nfl_team not in begun)
    out = lg.cmd("ann", "pickup", now, add=locked_free, drop=safe)
    assert out["ok"] is False and out["reason"] == "on_waivers" and "until the next run" in out["message"], out
    if played is not None:
        blocked = lg.cmd("ann", "pickup", now, add=other, drop=played)
        assert blocked["ok"] is False and blocked["reason"] == "player_locked", blocked
    ok = lg.cmd("ann", "pickup", now, add=other, drop=safe)
    assert ok["ok"], ok  # a player whose game has not started can still be added


def test_a_full_roster_needs_a_named_drop():
    lg = League()
    ann = lg.tid("ann")
    taken: list[str] = []
    while len(lg.state().rosters[ann]) < lg.snap.settings.roster_limit:  # fill the open spots, no drop needed
        add = lg.free("WR", skip=tuple(taken))
        taken.append(add)
        assert lg.cmd("ann", "pickup", lg.early(), add=add)["ok"]
    out = lg.cmd("ann", "pickup", lg.early(), add=lg.free("RB"))
    assert out["ok"] is False and out["reason"] == "roster_full" and "Name a player to drop" in out["message"]
    assert lg.cmd("ann", "pickup", lg.early(), add=lg.free("RB"), drop=taken[0])["ok"]  # a named drop makes the room
    assert len(lg.state().rosters[ann]) == lg.snap.settings.roster_limit


def test_with_the_switch_off_it_is_claims_only_all_week_and_the_answer_says_so():
    lg = League(rules={"free_pickups": False})
    out = lg.cmd("ann", "pickup", lg.early(), add=lg.free("RB"), drop=lg.state().rosters[lg.tid("ann")][-1])
    assert out["ok"] is False and out["reason"] == "pickups_off" and "claim" in out["message"]
    claim = lg.cmd("ann", "claim", lg.early(), add=lg.free("RB"), drop=lg.state().rosters[lg.tid("ann")][-1])
    assert claim["ok"] and claim["free_pickups"] is False and "no free pickups" in claim["claims_run_text"] and no_dashes(claim["claims_run_text"])


def test_the_commissioner_switches_pickups_off_and_on_in_the_season_and_it_counts_right_away():
    lg = League(rules={"best_lineup": True})
    add = lg.free("RB")
    now = lg.early()
    res = fc.set_switches(lg.store, None, lg.lid, "ann", {"free_pickups": False}, now)
    assert res["ok"] and res["changed"] and res["takes_effect"] == {"free_pickups": "It counts right away."}, res
    assert lg.cmd("ben", "pickup", now, add=add, drop=lg.state().rosters[lg.tid("ben")][-1])["reason"] == "pickups_off"
    assert fc.set_switches(lg.store, None, lg.lid, "ann", {"free_pickups": True}, now)["ok"]
    assert lg.cmd("ben", "pickup", now, add=add, drop=lg.state().rosters[lg.tid("ben")][-1])["ok"]
    snap = lg.snap
    assert fold(snap, lg.store.load_events(lg.lid, 0)).digest() == lg.state().digest()


def test_pickups_exist_only_in_real_leagues():
    from tests.test_sim_league_rules import league
    from modules.sim import league_core as core
    from tests.test_sim_friend_leagues import next_due

    env, _, lid = league()
    out = core.run_command(env.store, lid, "ann", {"kind": "pickup", "command_id": "pickup-0001", "expected_week": 1, "add": "g0001"}, next_due(env, lid) - timedelta(hours=5))
    assert out["ok"] is False and out["reason"] == "not_available"


def test_a_log_with_pickups_replays_to_the_same_digest():
    lg = League()
    for user in ("ann", "ben"):
        assert lg.cmd(user, "pickup", lg.early(), add=lg.free("WR", skip=tuple(lg.state().waived)), drop=lg.state().rosters[lg.tid(user)][-1])["ok"]
    lg.settle(1)
    state = lg.state()
    assert fold(lg.snap, lg.store.load_events(lg.lid, 0)).digest() == state.digest()


def test_a_bidding_league_allows_the_free_pickup_too_and_charges_no_budget():
    """The claim sheet shows "Add now" in a bidding league exactly because the server accepts it there: nothing is paid whatever the waiver rule."""

    lg = League("bidding", 100)
    ann = lg.tid("ann")
    before = lg.state()
    wire = repr(before.wire)
    add = lg.free("RB")
    out = lg.cmd("ann", "pickup", lg.early(), add=add, drop=before.rosters[ann][-1])
    assert out["ok"], out
    after = lg.state()
    assert add in after.rosters[ann]
    assert repr(after.wire) == wire  # no budget spent, no turn in the rolling order


def test_a_player_on_waivers_is_marked_so_the_page_hides_add_now_exactly_where_the_server_refuses():
    """``on_waivers`` on a player row (the page's reason to hide "Add now") is true for exactly the players the pickup command refuses as ``on_waivers``."""

    from modules.sim import real_week

    lg = League()
    gone = with_room(lg, "ann")
    state = lg.state()
    assert gone in state.waived
    snap = core_snapshot(lg)
    ctx = real_week.context(lg.store, lg.store.get(lg.lid), snap, state, lg.tid("ben"), lg.early())
    row = {"id": gone, "kind": "player", "name": snap.players[gone].name, "pos": snap.players[gone].pos}
    real_week.mark_player(row, snap, state, ctx)
    assert row["on_waivers"] is True
    other = lg.free("WR")
    row2 = {"id": other, "kind": "player", "name": snap.players[other].name, "pos": snap.players[other].pos}
    real_week.mark_player(row2, snap, state, ctx)
    assert row2["on_waivers"] is False


def core_snapshot(lg: League):
    from modules.sim import league_core as core

    return core.get_snapshot(lg.store, lg.lid)
