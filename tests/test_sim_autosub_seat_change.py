"""A manager's chosen autosub backups go with them when the seat changes hands (through the log, so a replay agrees)."""

from modules.sim import friend_league as fl
from modules.sim import game_state as gs
from modules.sim.game_state import Emitter, GameState, apply_event, fold
from tests.test_sim_autosub import Evaluator, asub, cmd, league, slot_with_bench, snap_of, state_of, tid_of, slot_positions


def _with_backup():
    env, _, lid = league()
    ann = tid_of(env, lid, "ann")
    snap, state = snap_of(env, lid), state_of(env, lid)
    _i, slot, pid = slot_with_bench(snap, state, ann)
    started = {p for _, p in state.lineups[ann] if p}
    bench = next(p for p in state.rosters[ann] if p not in started and snap.players[p].pos in slot_positions(slot))
    assert cmd(env, "ann", lid, kind="backup", starter=pid, backup=bench)["ok"]
    assert state_of(env, lid).backups.get(ann) == {pid: bench}
    return env, lid, ann, pid, bench


def test_leaving_clears_the_backups_and_the_seat_shows_none_for_the_next_manager():
    env, lid, ann, _pid, _bench = _with_backup()
    assert fl.leave_started(env.store, lid, "ann", env.clock[0])["ok"]
    state = state_of(env, lid)
    assert ann not in state.backups
    block = asub.lineup_block(snap_of(env, lid), state, Evaluator(snap_of(env, lid), state), ann, state.week)
    assert not [row for row in block["slots"] if row["backup"]]


def test_the_cleared_seat_replays_to_the_same_state():
    env, lid, ann, _pid, _bench = _with_backup()
    fl.leave_started(env.store, lid, "ann", env.clock[0])
    snap = snap_of(env, lid)
    rebuilt = GameState(snap)
    fold(snap, env.store.load_events(lid, 0), rebuilt)
    assert rebuilt.digest() == state_of(env, lid).digest()
    assert ann not in rebuilt.backups


def test_a_seat_without_backups_writes_the_very_same_event_as_before():
    env, _, lid = league()
    ann = tid_of(env, lid, "ann")
    snap, state = snap_of(env, lid), state_of(env, lid)
    state.seats[ann]["prefs"] = {"ai_cover": False}
    em = Emitter(state, snap)
    assert gs.clear_seat_prefs(em, state, ann)
    assert [e["payload"] for e in em.events if e["type"] == "seat_prefs"] == [{"tid": ann, "clear": True}]


def test_an_event_from_before_this_change_keeps_its_old_meaning():
    env, lid, ann, pid, bench = _with_backup()
    snap = snap_of(env, lid)
    state = state_of(env, lid)
    old = gs.make_event(state, state.week, "engine", "seat_prefs", tid=ann, clear=True)  # no "backups" key: how every logged event reads
    apply_event(state, snap, old)
    assert state.backups.get(ann) == {pid: bench}


def test_a_deleted_accounts_seat_loses_its_backups_at_the_next_heal():
    from modules.sim import friend_clock

    env, lid, ann, _pid, _bench = _with_backup()
    env.store.set_member(lid, "ann", {"status": "left"})  # the account went: no member holds the seat
    snap, state = snap_of(env, lid), state_of(env, lid)
    em = Emitter(state, snap)
    friend_clock.heal_seats(env.store, lid, em, state)
    assert ann not in state.backups
    clears = [e["payload"] for e in em.events if e["type"] == "seat_prefs"]
    assert clears == [{"tid": ann, "clear": True, "backups": True}]
