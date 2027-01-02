"""Per-player locks in a real league, replaying 2025 week 6 (a Thursday game, the London morning game, a Monday double header, a moved game)."""

from __future__ import annotations

import itertools
from datetime import datetime, timedelta, timezone

import pytest

from modules.sim import league_core as core
from modules.sim import real_data, real_locks
from modules.sim.league_store import NFL_GAMES
from tests.real_week_support import SEASON, replay

UTC = timezone.utc
THURSDAY = datetime(2025, 10, 10, 0, 15, tzinfo=UTC)  # PHI at NYG
LONDON = datetime(2025, 10, 12, 13, 30, tzinfo=UTC)  # DEN at NYJ, 9:30 in the morning in New York
SUNDAY = datetime(2025, 10, 12, 17, 0, tzinfo=UTC)
MONDAY_EARLY = datetime(2025, 10, 13, 23, 15, tzinfo=UTC)  # BUF at ATL
MONDAY_LATE = datetime(2025, 10, 14, 0, 15, tzinfo=UTC)  # CHI at WAS
SEC = timedelta(seconds=1)
_ids = itertools.count(1)


@pytest.fixture(autouse=True)
def _fresh():
    core.clear_caches()
    yield
    core.clear_caches()


def cid() -> str:
    return f"lock-cmd-{next(_ids):06d}"


def week6():
    """A real league with week 6 open and the schedule in its tables. Returns (store, league id, snapshot, source)."""

    store, lid, source, _, _ = replay(weeks=range(1, 6), rules={"best_lineup": True})  # the lineups these lock tests move players in and out of are the automatic ones: the commissioner's switch is on
    real_data.save_games(store.b, source.games(SEASON))
    snap = core.get_snapshot(store, lid)
    assert store.load_state(lid, snap).week == 6
    return store, lid, snap, source


def by_team(snap, state, tid, team, pos):
    return next(p for p in state.rosters[tid] if snap.players[p].nfl_team == team and snap.players[p].pos == pos)


def swap(state, tid, out, into):
    """The lineup with ``out`` replaced by ``into`` in his slot."""

    return [[slot, into if pid == out else pid] for slot, pid in state.lineups[tid]]


def lineup(store, lid, user, slots, now, *, week=6):
    return core.run_command(store, lid, user, {"kind": "lineup", "command_id": cid(), "expected_week": week, "slots": slots}, now)


def state_now(store, lid):
    return store.load_state(lid, core.get_snapshot(store, lid))


def set_game(store, game_id, **values):
    ok_rows, err = store.b.update(NFL_GAMES, filters={"game_id": game_id}, values=values)
    assert not err and ok_rows


def test_a_player_leaving_or_entering_a_slot_is_locked_from_his_own_kickoff_to_the_second():
    store, lid, snap, _ = week6()
    s = state_now(store, lid)
    phi_rb, hou_rb = by_team(snap, s, "1", "PHI", "RB"), by_team(snap, s, "1", "HOU", "RB")
    before = lineup(store, lid, "ann", swap(s, "1", phi_rb, hou_rb), THURSDAY - SEC)
    assert before["ok"], before  # one second before kickoff he can still be moved out
    s = state_now(store, lid)
    assert hou_rb in [p for _, p in s.lineups["1"]] and phi_rb not in [p for _, p in s.lineups["1"]]
    back = lineup(store, lid, "ann", swap(s, "1", hou_rb, phi_rb), THURSDAY)  # at the instant of kickoff the PHI player cannot come back in
    assert back["reason"] == "player_locked" and back["players"] == [phi_rb] and "PHI" in back["message"], back
    assert hou_rb in [p for _, p in state_now(store, lid).lineups["1"]]  # nothing was written


def test_a_player_in_the_lineup_cannot_be_taken_out_after_his_kickoff():
    store, lid, snap, _ = week6()
    s = state_now(store, lid)
    phi_rb, hou_rb = by_team(snap, s, "1", "PHI", "RB"), by_team(snap, s, "1", "HOU", "RB")
    seq = state_now(store, lid).seq
    out = lineup(store, lid, "ann", swap(s, "1", phi_rb, hou_rb), THURSDAY)
    assert out["reason"] == "player_locked" and out["players"] == [phi_rb]
    assert state_now(store, lid).seq == seq
    # a lineup that changes nothing is not a change, so it is never refused
    assert lineup(store, lid, "ann", [list(r) for r in s.lineups["1"]], THURSDAY + timedelta(days=1))["ok"]


def test_the_london_morning_game_locks_on_its_own_clock_and_the_afternoon_games_stay_open():
    store, lid, snap, _ = week6()
    s = state_now(store, lid)
    den_rb, hou_rb = by_team(snap, s, "1", "DEN", "RB"), by_team(snap, s, "1", "HOU", "RB")
    dal_rb = by_team(snap, s, "1", "DAL", "RB")
    assert lineup(store, lid, "ann", swap(s, "1", den_rb, hou_rb), LONDON)["reason"] == "player_locked"  # 9:30 in New York
    still = lineup(store, lid, "ann", swap(s, "1", dal_rb, hou_rb), LONDON)  # DAL kicks off at 13:00 in New York: still his to move
    assert still["ok"], still
    s = state_now(store, lid)
    assert lineup(store, lid, "ann", swap(s, "1", hou_rb, dal_rb), SUNDAY)["reason"] == "player_locked"


def test_monday_night_players_stay_movable_until_their_own_kickoff():
    store, lid, snap, _ = week6()
    s = state_now(store, lid)
    phi_rb, hou_rb, chi_rb = by_team(snap, s, "1", "PHI", "RB"), by_team(snap, s, "1", "HOU", "RB"), by_team(snap, s, "1", "CHI", "RB")
    assert lineup(store, lid, "ann", swap(s, "1", phi_rb, hou_rb), THURSDAY - SEC)["ok"]  # a bye player holds the slot over the weekend
    s = state_now(store, lid)
    into = lineup(store, lid, "ann", swap(s, "1", hou_rb, chi_rb), MONDAY_EARLY + timedelta(minutes=30))  # Monday, after the first game began
    assert into["ok"], into
    s = state_now(store, lid)
    assert lineup(store, lid, "ann", swap(s, "1", chi_rb, hou_rb), MONDAY_LATE - SEC)["ok"]  # a second before his own kickoff he is still movable
    s = state_now(store, lid)
    assert lineup(store, lid, "ann", swap(s, "1", hou_rb, chi_rb), MONDAY_LATE)["reason"] == "player_locked"
    assert lineup(store, lid, "ann", swap(s, "1", hou_rb, chi_rb), MONDAY_LATE + timedelta(hours=3))["reason"] == "player_locked"


def test_two_commands_at_the_instant_of_kickoff_are_both_judged_by_the_schedule_not_by_who_arrives_first():
    store, lid, snap, _ = week6()
    s = state_now(store, lid)
    phi_rb, hou_rb = by_team(snap, s, "1", "PHI", "RB"), by_team(snap, s, "1", "HOU", "RB")
    s2 = state_now(store, lid)
    ben_out = next(p for _, p in s2.lineups["2"] if p and snap.players[p].nfl_team in ("PHI", "NYG"))  if any(
        p and snap.players[p].nfl_team in ("PHI", "NYG") for _, p in s2.lineups["2"]) else None
    first = lineup(store, lid, "ann", swap(s, "1", phi_rb, hou_rb), THURSDAY)
    second = lineup(store, lid, "ann", swap(s, "1", phi_rb, hou_rb), THURSDAY)
    assert first["reason"] == second["reason"] == "player_locked"
    if ben_out:  # the other manager, the same instant: the same answer
        slot = next(sl for sl, p in s2.lineups["2"] if p == ben_out)
        fill = next(p for p in s2.rosters["2"] if p not in {x for _, x in s2.lineups["2"]} and snap.players[p].pos == snap.players[ben_out].pos)
        assert lineup(store, lid, "ben", swap(s2, "2", ben_out, fill), THURSDAY)["reason"] == "player_locked", slot
    ok = lineup(store, lid, "ann", swap(s, "1", phi_rb, hou_rb), THURSDAY - SEC)  # a command that arrives with the clock a second earlier goes through
    assert ok["ok"]


def test_a_moved_game_moves_its_lock_with_the_schedule_row():
    store, lid, snap, _ = week6()
    s = state_now(store, lid)
    dal_rb, hou_rb = by_team(snap, s, "1", "DAL", "RB"), by_team(snap, s, "1", "HOU", "RB")
    assert lineup(store, lid, "ann", swap(s, "1", dal_rb, hou_rb), SUNDAY + timedelta(hours=1))["reason"] == "player_locked"
    set_game(store, "2025_06_DAL_CAR", kickoff_at="2025-10-14T00:15:00Z")  # moved to Monday night
    assert lineup(store, lid, "ann", swap(s, "1", dal_rb, hou_rb), SUNDAY + timedelta(hours=1))["ok"]
    s = state_now(store, lid)
    assert lineup(store, lid, "ann", swap(s, "1", hou_rb, dal_rb), MONDAY_LATE)["reason"] == "player_locked"


def test_a_cancelled_game_unlocks_its_players_and_a_game_without_a_kickoff_is_never_locked():
    store, lid, snap, _ = week6()
    s = state_now(store, lid)
    den_rb, hou_rb = by_team(snap, s, "1", "DEN", "RB"), by_team(snap, s, "1", "HOU", "RB")
    assert lineup(store, lid, "ann", swap(s, "1", den_rb, hou_rb), MONDAY_LATE)["reason"] == "player_locked"
    set_game(store, "2025_06_DEN_NYJ", status="cancelled", reason="weather")
    assert lineup(store, lid, "ann", swap(s, "1", den_rb, hou_rb), MONDAY_LATE)["ok"]
    s = state_now(store, lid)
    dal_rb = by_team(snap, s, "1", "DAL", "RB")
    set_game(store, "2025_06_DAL_CAR", kickoff_at=None, status="scheduled")  # no kickoff time: not started, never guessed
    assert lineup(store, lid, "ann", swap(s, "1", dal_rb, den_rb), MONDAY_LATE + timedelta(days=1))["ok"]


def test_a_missing_schedule_table_refuses_a_lineup_change_and_a_week_with_no_rows_locks_nobody():
    store, lid, snap, _ = week6()
    s = state_now(store, lid)
    phi_rb, hou_rb = by_team(snap, s, "1", "PHI", "RB"), by_team(snap, s, "1", "HOU", "RB")
    store.b.tables[NFL_GAMES].clear()
    assert lineup(store, lid, "ann", swap(s, "1", phi_rb, hou_rb), THURSDAY + timedelta(days=5))["ok"]  # no rows: nothing is known to have started
    store.b.missing = {NFL_GAMES}
    s = state_now(store, lid)
    out = lineup(store, lid, "ann", swap(s, "1", hou_rb, phi_rb), THURSDAY - SEC)
    assert out["reason"] == "schedule_unavailable" and out["message"]


def test_dropping_or_trading_a_started_player_is_refused_and_a_claim_waits_for_the_next_waiver_run():
    store, lid, snap, _ = week6()
    s = state_now(store, lid)
    phi_rb, hou_rb = by_team(snap, s, "1", "PHI", "RB"), by_team(snap, s, "1", "HOU", "RB")
    cut = core.run_command(store, lid, "ann", {"kind": "cut", "command_id": cid(), "expected_week": 6, "player": phi_rb}, THURSDAY)
    assert cut["reason"] == "player_locked" and phi_rb in state_now(store, lid).rosters["1"]
    assert core.run_command(store, lid, "ann", {"kind": "cut", "command_id": cid(), "expected_week": 6, "player": hou_rb}, THURSDAY)["ok"]  # a bye player is not in a game
    owned = state_now(store, lid).owner_map()
    free = next(p for p in snap.pids if p not in owned and snap.players[p].pos == "RB")
    claim = core.run_command(store, lid, "ann", {"kind": "claim", "command_id": cid(), "expected_week": 6, "add": free, "drop": phi_rb}, THURSDAY + timedelta(days=1))
    assert claim["ok"], claim  # queued, and it only resolves when the next week opens
    s = state_now(store, lid)
    assert [c["add"] for c in s.claims] == [free] and phi_rb in s.rosters["1"]
    ai = next(t for t in snap.tids if t not in s.seats)
    theirs = s.rosters[ai][0]
    trade = core.run_command(store, lid, "ann", {"kind": "trade_offer", "command_id": cid(), "expected_week": 6, "partner": ai, "give": [phi_rb], "get": [theirs]}, THURSDAY)
    assert trade["reason"] == "player_locked" and phi_rb in state_now(store, lid).rosters["1"]
    unlocked = core.run_command(store, lid, "ann", {"kind": "trade_offer", "command_id": cid(), "expected_week": 6, "partner": ai, "give": [phi_rb], "get": [theirs]}, THURSDAY - SEC)
    assert unlocked["reason"] != "player_locked"  # before kickoff the AI GM answers on the deal itself


def test_the_nightly_cutoff_does_not_apply_but_the_settle_cutoff_does():
    store, lid, snap, _ = week6()
    s = state_now(store, lid)
    phi_rb, hou_rb = by_team(snap, s, "1", "PHI", "RB"), by_team(snap, s, "1", "HOU", "RB")
    row = store.get(lid)
    due = real_data.real_clock.parse_utc(row["next_due_at"])
    assert due == datetime(2025, 10, 15, 10, 0, tzinfo=UTC)  # Wednesday 6:00 AM in New York
    # 01:00 UTC is the sim's nightly game time: a real league has none, so a command then is fine
    assert lineup(store, lid, "ann", swap(s, "1", phi_rb, hou_rb), datetime(2025, 10, 9, 0, 56, tzinfo=UTC))["ok"]
    late = core.run_command(store, lid, "ann", {"kind": "claim", "command_id": cid(), "expected_week": 6, "add": next(p for p in snap.pids if p not in state_now(store, lid).owner_map())},
                            due - timedelta(minutes=4))
    assert late["reason"] == "week_locked"


def test_the_lineup_answer_gives_every_player_a_kickoff_and_a_lock_from_one_read_of_the_schedule():
    from modules.sim import league_views as views

    store, lid, snap, _ = week6()
    s = state_now(store, lid)
    reads = []
    original = store.b.select

    def counting(table, **kw):
        reads.append(table)
        return original(table, **kw)

    store.b.select = counting
    now = SUNDAY + timedelta(minutes=1)
    out = real_locks.annotate(views.lineup(snap, s, "1"), real_locks.load(store, store.get(lid), s.week, now), snap)
    assert reads.count(NFL_GAMES) == 1
    seen = [r["player"] for r in out["slots"]] + out["bench"]
    assert len(seen) == len(s.rosters["1"]) and all("kickoff_at" in p and isinstance(p["locked"], bool) for p in seen)
    by = {p["id"]: p for p in seen}
    phi, hou, dal, chi = (by_team(snap, s, "1", t, "RB") for t in ("PHI", "HOU", "DAL", "CHI"))
    assert by[phi]["locked"] and by[phi]["kickoff_at"] == "2025-10-10T00:15:00Z"
    assert by[dal]["locked"] and by[chi]["locked"] is False and by[chi]["kickoff_at"] == "2025-10-14T00:15:00Z"
    assert by[hou]["locked"] is False and by[hou]["kickoff_at"] is None  # a bye: no game, nothing to lock


def test_a_replay_with_a_fake_clock_never_lets_a_locked_player_move_for_the_whole_week():
    """Every minute from the Wednesday the week opened to the settle moment, the same lineup change is tried: it is allowed exactly while both players' games have not started."""

    store, lid, snap, source = week6()
    s = state_now(store, lid)
    phi_rb, chi_rb = by_team(snap, s, "1", "PHI", "RB"), by_team(snap, s, "1", "CHI", "RB")
    games = {g["game_id"]: g for g in source.games(SEASON) if g["week"] == 6}
    start = datetime(2025, 10, 8, 14, 0, tzinfo=UTC)
    stop = datetime(2025, 10, 15, 13, 50, tzinfo=UTC)
    slots = swap(s, "1", phi_rb, chi_rb)
    first_block = None
    now = start
    while now < stop:
        locks = real_locks.Locks.from_games(list(games.values()), 6, now)
        want = not (locks.team_locked("PHI") or locks.team_locked("CHI"))
        try:
            real_locks.check_command("lineup", locks, snap, s, "1", {"slots": slots})
            got = True
        except Exception:
            got = False
        assert got == want, now
        if not got and first_block is None:
            first_block = now
        now += timedelta(minutes=7)
    assert THURSDAY <= first_block < THURSDAY + timedelta(minutes=7)
