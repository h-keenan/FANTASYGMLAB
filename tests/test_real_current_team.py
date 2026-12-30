"""A real league judges a player by the NFL team he is on now, not the team he had at the draft; a late settle moves nobody whose game started."""

from __future__ import annotations

import itertools
from datetime import datetime, timedelta, timezone

import pytest

from modules.sim import league_core as core
from modules.sim import league_views as views
from modules.sim import real_data, real_locks
from modules.sim.game_eval import Evaluator
from modules.sim.league_store import NFL_GAMES, NFL_ROSTERS
from tests.real_week_support import SEASON, make_loader, replay, settle_at
from tests.test_real_locks import (SUNDAY, THURSDAY, by_team, cid, lineup, state_now, swap, week6)

UTC = timezone.utc
SEC = timedelta(seconds=1)


@pytest.fixture(autouse=True)
def _fresh():
    core.clear_caches()
    yield
    core.clear_caches()


def move(store, pid, team, status="ACT"):
    """A roster row that says ``pid`` is on ``team`` now."""

    store.b.insert_many(NFL_ROSTERS, [{"season": SEASON, "gsis_id": pid, "name": "", "position": "", "team": team, "status": status, "birth_date": "", "updated_at": None}])


def test_a_player_who_moved_to_a_team_that_has_played_is_locked_by_his_new_team():
    store, lid, snap, _ = week6()
    s = state_now(store, lid)
    phi_rb, chi_rb, hou_rb = (by_team(snap, s, "1", t, "RB") for t in ("PHI", "CHI", "HOU"))
    assert lineup(store, lid, "ann", swap(s, "1", phi_rb, chi_rb), THURSDAY - SEC)["ok"]  # a Monday night player starts
    s = state_now(store, lid)
    move(store, chi_rb, "DAL")  # Monday night team at the draft, a Sunday team now
    locks = real_locks.load(store, store.get(lid), 6, SUNDAY - SEC, state=s, pids=[chi_rb])
    assert not locks.player_locked(snap, chi_rb)
    refused = lineup(store, lid, "ann", swap(s, "1", chi_rb, hou_rb), SUNDAY + timedelta(minutes=1))
    assert refused["reason"] == "player_locked" and refused["players"] == [chi_rb], refused


def test_a_player_who_left_a_team_that_has_played_stays_locked_by_the_team_he_had_when_the_week_opened():
    store, lid, snap, _ = week6()
    s = state_now(store, lid)
    phi_rb, hou_rb = by_team(snap, s, "1", "PHI", "RB"), by_team(snap, s, "1", "HOU", "RB")
    move(store, phi_rb, "CHI")  # Thursday at the draft, Monday night now
    assert lineup(store, lid, "ann", swap(s, "1", phi_rb, hou_rb), THURSDAY + timedelta(hours=1))["reason"] == "player_locked"
    cut = core.run_command(store, lid, "ann", {"kind": "cut", "command_id": cid(), "expected_week": 6, "player": phi_rb}, THURSDAY + timedelta(hours=1))
    assert cut["reason"] == "player_locked"


def test_the_league_answer_gives_the_kickoff_of_the_current_team_with_one_roster_read():
    store, lid, snap, _ = week6()
    s = state_now(store, lid)
    chi_rb = by_team(snap, s, "1", "CHI", "RB")
    move(store, chi_rb, "DAL")
    reads = []
    original = store.b.select
    store.b.select = lambda table, **kw: (reads.append(table), original(table, **kw))[1]
    now = SUNDAY + timedelta(minutes=1)
    locks = real_locks.load(store, store.get(lid), s.week, now, state=s, pids=s.rosters["1"])
    out = real_locks.annotate(views.lineup(snap, s, "1"), locks, snap)
    assert reads.count(NFL_ROSTERS) == 1 and reads.count(NFL_GAMES) == 1
    seen = {p["id"]: p for p in [r["player"] for r in out["slots"]] + out["bench"]}
    assert seen[chi_rb]["kickoff_at"] == "2025-10-12T17:00:00Z" and seen[chi_rb]["locked"] is True


def test_an_unreadable_roster_falls_back_to_the_last_known_team_and_refuses_only_when_that_team_started():
    store, lid, snap, _ = week6()
    s = state_now(store, lid)
    phi_rb, chi_rb, hou_rb = (by_team(snap, s, "1", t, "RB") for t in ("PHI", "CHI", "HOU"))
    original = store.b.select

    def broken(table, **kw):
        return ([], "down") if table == NFL_ROSTERS else original(table, **kw)

    store.b.select = broken
    after_thursday = THURSDAY + timedelta(hours=1)
    assert lineup(store, lid, "ann", swap(s, "1", phi_rb, hou_rb), after_thursday)["reason"] == "player_locked"
    assert lineup(store, lid, "ann", swap(s, "1", chi_rb, hou_rb), after_thursday)["ok"]


def test_a_player_moved_to_a_bye_team_is_a_bye_and_the_log_replays_to_the_same_state():
    store, lid, snap, _ = week6()
    s = state_now(store, lid)
    chi_rb = by_team(snap, s, "1", "CHI", "RB")
    assert Evaluator(snap, s).status(chi_rb, 6) == "healthy"
    em = core.Emitter(s, snap)
    em.emit(6, "engine", "real_teams", now={chi_rb: "HOU"})  # HOU is on its bye in week 6
    assert Evaluator(snap, s).status(chi_rb, 6) == "bye"
    store.append_events(lid, em.events)
    core.clear_caches()
    again = state_now(store, lid)
    assert again.digest() == s.digest() and again.real_teams == {chi_rb: "HOU"}
    assert views.lineup(snap, again, "1")  # the answer reads the same state


def late_settle():
    """Weeks 1 to 5 settled on time, then week 6 settles after the week 7 Thursday game (PIT at CIN) has kicked off."""

    store, lid, source, clock, _ = replay(weeks=range(1, 6))
    snap = core.get_snapshot(store, lid)
    s = state_now(store, lid)
    return store, lid, source, clock, snap, s


def test_a_late_settle_moves_nobody_whose_game_has_started_and_holds_a_claim_with_a_plain_reason():
    store, lid, source, clock, snap, s = late_settle()
    owned = s.owner_map()
    free_pit = next(p for p in snap.pids if p not in owned and snap.players[p].nfl_team == "PIT" and snap.players[p].pos == "WR")
    drop = next(p for p in s.rosters["1"] if snap.players[p].nfl_team not in ("PIT", "CIN"))
    real_data.save_games(store.b, source.games(SEASON))
    claim = core.run_command(store, lid, "ann", {"kind": "claim", "command_id": cid(), "expected_week": 6, "add": free_pit, "drop": drop}, clock.now + timedelta(hours=1))
    assert claim["ok"], claim
    before = {t: list(s.rosters[t]) for t in s.rosters}
    late = datetime(2025, 10, 17, 1, 0, tzinfo=UTC)  # the week 7 Thursday game kicked off at 00:15
    clock.now = late
    out = core.run_pass(store, late, make_loader(source), real_on=True, real_source=source)
    assert out["errors"] == [] and out["ticked"][0]["result"] == "settled", out
    events = store.load_events(lid, s.seq)
    kinds = [e["type"] for e in events]
    opened = next(e for e in events if e["type"] == "real_teams" and e["payload"].get("opened"))
    locked = set(opened["payload"]["locked"])
    assert locked and all(snap.players[p].nfl_team in ("PIT", "CIN") for p in locked if not p.startswith("DEF:"))
    assert "real_hold" in kinds and next(e for e in events if e["type"] == "real_hold")["payload"]["reason"].endswith("waits for the next waiver run.")
    for e in events:
        if e["type"] in ("trade", "cut", "drop"):
            pytest.fail(f"a late settle must not move players: {e['type']}")
        if e["type"] == "waiver_result":
            assert e["payload"]["add"] not in locked and (e["payload"].get("drop") or "") not in locked
        if e["type"] == "lineup_set":
            old = dict(enumerate(r[1] for r in s.lineups[e["payload"]["team"]]))
            new = dict(enumerate(r[1] for r in e["payload"]["slots"]))
            assert all(old[i] == new[i] for i in old if old[i] in locked or new[i] in locked)
    after = state_now(store, lid)
    assert free_pit not in after.owner_map() and [c["add"] for c in after.claims] == [free_pit]  # held for the next opening, not lost
    assert {t: [p for p in after.rosters[t] if p in locked] for t in after.rosters} == {t: [p for p in before[t] if p in locked] for t in before}


def test_the_same_settle_on_time_opens_the_week_the_usual_way():
    store, lid, source, clock, snap, s = late_settle()
    clock.now = settle_at(source, 6)
    out = core.run_pass(store, clock.now, make_loader(source), real_on=True, real_source=source)
    assert out["ticked"][0]["result"] == "settled"
    events = store.load_events(lid, s.seq)
    opened = next(e for e in events if e["type"] == "real_teams" and e["payload"].get("opened"))
    assert opened["payload"]["locked"] == [] and not any(e["type"] == "real_hold" for e in events)


class WithPublic:
    """The file source plus today's teams and injuries read from the league database, as the table source gives them."""

    def __init__(self, inner):
        self.inner, self.backend = inner, None

    def __getattr__(self, name):
        return getattr(self.inner, name)

    def public_info(self, season, week):
        if self.backend is None:
            raise RuntimeError("no database yet")
        return real_data.TableSource(self.backend).public_info(season, week)


def test_the_settled_week_records_the_team_it_judged_each_moved_player_by():
    holder: list[WithPublic] = []
    moved: dict[str, str] = {}

    def hook(store, lid, week, clock):
        holder[0].backend = store.b
        if week == 4:
            snap = core.get_snapshot(store, lid)
            s = state_now(store, lid)
            moved["pid"] = by_team(snap, s, "1", "CHI", "RB")
            move(store, moved["pid"], "DAL")

    store, lid, source, clock, _ = replay(lambda inner: holder.append(WithPublic(inner)) or holder[0], weeks=range(1, 7), after_week=hook)
    s_before = store.load_events(lid, 0)
    opened = [e for e in s_before if e["type"] == "real_teams" and e["payload"].get("opened")]
    assert opened[-1]["payload"]["now"] == {moved["pid"]: "DAL"}
    scored = [e for e in s_before if e["type"] == "week_scored" and e["week"] == 6][0]["payload"]
    assert scored["real"]["teams"] == {moved["pid"]: {"opened": "DAL", "now": "DAL"}}


def _count_reads(store):
    reads: list[str] = []
    original = store.b.select
    store.b.select = lambda table, **kw: (reads.append(table), original(table, **kw))[1]
    return reads


def _clones(store, lid, n, **changes):
    row = store.get(lid)
    for i in range(n):
        ok, err = store.b.insert_many("sim_leagues", [{**row, "id": f"clone-{i:03d}", "slot_key": f"clone-{i:03d}", **changes}])
        assert ok, err


@pytest.mark.parametrize("leagues", [1, 50])
def test_the_pre_kickoff_pass_reads_the_schedule_once_and_nothing_per_league_outside_a_window(leagues):
    store, lid, snap, source = week6()
    _clones(store, lid, leagues - 1)
    table = real_data.TableSource(store.b)
    reads = _count_reads(store)
    out = real_locks.recheck_pass(store, SUNDAY - timedelta(hours=3), table)  # no kickoff in the next ten minutes
    assert out["errors"] == [] and reads.count(NFL_GAMES) == 1
    assert [t for t in reads if t != NFL_GAMES] == ["sim_leagues"]  # the list of leagues, and no read per league
    reads.clear()
    real_locks.recheck_pass(store, SUNDAY - timedelta(minutes=5), table)  # inside the window: still one schedule read, one roster read, one injury read
    assert reads.count(NFL_GAMES) == 1 and reads.count(NFL_ROSTERS) == 1 and reads.count("nfl_player_status") == 1


def _replay_to_week6(out_for=None):
    """Weeks 1 to 5 settled; if ``out_for`` is given, the injury report lists the player it names (an AI team's best player in week 5) as Out for week 6."""

    holder: list[WithPublic] = []
    seen: dict[str, str] = {}

    def hook(store, lid, week, clock):
        holder[0].backend = store.b
        if week == 4:
            snap = core.get_snapshot(store, lid)
            s = state_now(store, lid)
            ai = next(t for t in snap.tids if t not in s.seats)
            pid = next(p for slot, p in s.lineups[ai] if slot == "RB")
            seen.update(tid=ai, pid=pid)
            if out_for:
                store.b.insert_many("nfl_player_status", [{"season": SEASON, "week": 6, "gsis_id": pid, "status": out_for, "source": "nflverse", "updated_at": None}])

    store, lid, source, clock, _ = replay(lambda inner: holder.append(WithPublic(inner)) or holder[0], weeks=range(1, 6), after_week=hook)
    return store, lid, seen


def test_an_ai_lineup_leaves_out_a_player_the_public_report_lists_as_out_and_the_answer_says_why():
    base_store, base_lid, base_seen = _replay_to_week6(None)
    base = state_now(base_store, base_lid)
    assert base_seen["pid"] in [p for _, p in base.lineups[base_seen["tid"]]]  # without the report he starts, so the report is what benches him
    core.clear_caches()
    store, lid, seen = _replay_to_week6("Out")
    snap = core.get_snapshot(store, lid)
    s = state_now(store, lid)
    pid, tid = seen["pid"], seen["tid"]
    assert seen == base_seen and pid in s.rosters[tid]
    assert s.real_out.get(pid) == "Out" and pid not in [p for _, p in s.lineups[tid]]
    row = next(p for p in views.lineup(snap, s, tid)["bench"] if p["id"] == pid)
    assert row["status"] == "out" and row["injury"] == "Out"


def test_a_questionable_player_is_not_benched_by_the_automatic_lineup():
    store, lid, seen = _replay_to_week6("Questionable")
    s = state_now(store, lid)
    assert seen["pid"] not in s.real_out


def test_two_leagues_in_different_weeks_each_get_their_own_weeks_injury_list(monkeypatch):
    """A league that settled late is a week behind the others: it must not be judged by the next week's injury report."""

    class Rows:
        def select(self, table, **kw):
            return [{"id": "a", "status": "playing", "real_season": SEASON, "current_week": 5}, {"id": "b", "status": "playing", "real_season": SEASON, "current_week": 6},
                    {"id": "c", "status": "playing", "real_season": SEASON, "current_week": 6}], ""

    class Source:
        asked: list[int] = []

        def games(self, season):
            return [{"week": 5}, {"week": 6}]

        def public_info(self, season, week):
            self.asked.append(week)
            return real_data.PublicInfo({}, {"player": f"week {week}"})

    got = {}
    monkeypatch.setattr(real_locks, "in_window", lambda games, week, now: True)
    monkeypatch.setattr(real_locks, "recheck_league", lambda store, league, now, games, public: got.update({league["id"]: public.out["player"]}) or [])
    out = real_locks.recheck_pass(type("S", (), {"b": Rows()})(), SUNDAY, Source())
    assert out["errors"] == [] and got == {"a": "week 5", "b": "week 6", "c": "week 6"} and Source.asked == [5, 6]


def test_the_refusal_names_the_team_he_is_on_now():
    store, lid, snap, source = week6()
    pid = next(iter(snap.players))
    locks = real_locks.Locks(6, frozenset(), {}, now_team={pid: "NEW"}, opened_team={})
    assert "(NEW)" in str(real_locks.locked_error(snap, [pid], "Not changed:", locks))
    assert "(" not in real_locks._names(snap, [pid])  # with no team known for today, none is claimed
