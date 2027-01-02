"""The automatic lineup in a real league never uses a result and never puts a player in after his own kickoff.

The rule: automatic lineups (AI GMs, people who are away, slots left empty) are decided when the week opens and looked at again only in the
10 minutes before a kickoff, from public numbers, moving only players whose game has not started. At settle nothing sets a lineup.
"""

from __future__ import annotations

import dataclasses
import itertools
from datetime import datetime, timedelta, timezone

import pytest

from modules.fantasy_stats_source import PlayerWeekStats, WeekSnapshot
from modules.sim import league_core as core
from modules.sim import real_data, real_locks
from modules.sim.game_state import fold
from tests.real_week_support import SEASON, Clock, GuardedSource, make_loader, replay, settle_at

UTC = timezone.utc
SUNDAY_EARLY = datetime(2025, 10, 12, 17, 0, tzinfo=UTC)
MONDAY_EARLY = datetime(2025, 10, 13, 23, 15, tzinfo=UTC)
_ids = itertools.count(1)
CHOICES = ("lineup_set", "cut", "trade", "waiver_result", "slot_move", "waiver_claim", "seat_set")


@pytest.fixture(autouse=True)
def _fresh():
    core.clear_caches()
    yield
    core.clear_caches()


class Poisoned:
    """A source whose stat lines for one week are wrong on purpose (every number tripled, the owners' best players made to look worst)."""

    def __init__(self, inner, week: int) -> None:
        self.inner, self.week = inner, week

    def games(self, season):
        return self.inner.games(season)

    def week_snapshot(self, season, week):
        snap = self.inner.week_snapshot(season, week)
        if snap is None or week != self.week:
            return snap
        lines = {pid: dataclasses.replace(ln, stats={k: (v * 3 if hash(pid) % 2 else v + 7) for k, v in ln.stats.items()}) for pid, ln in snap.lines.items()}
        return WeekSnapshot(snap.season, snap.week, snap.source, snap.retrieved_at, lines)


def test_nothing_before_a_weeks_score_depends_on_that_weeks_stats_and_nothing_sets_a_lineup_at_settle():
    store_a, lid_a, *_ = replay(weeks=range(1, 6))
    store_b, lid_b, *_ = replay(source_factory=lambda inner: Poisoned(inner, 5), weeks=range(1, 6))
    a, b = store_a.load_events(lid_a, 0), store_b.load_events(lid_b, 0)
    cut = next(i for i, e in enumerate(a) if e["type"] == "week_scored" and e["week"] == 5)
    assert next(i for i, e in enumerate(b) if e["type"] == "week_scored" and e["week"] == 5) == cut
    strip = lambda evs: [{k: v for k, v in e.items()} for e in evs]  # noqa: E731
    assert strip(a[:cut]) == strip(b[:cut])  # every lineup, claim and move that came before the score is the same whatever the score turned out to be
    assert a[cut]["payload"] != b[cut]["payload"]  # (the poison did change the score)
    batch = a[next(i for i, e in enumerate(a) if e["type"] == "lock_in" and e["week"] == 5):]
    assert [e["type"] for e in batch if e["week"] == 5] == ["lock_in", "week_scored", "week_advanced"]  # no lineup, cut, move or claim for week 5 at settle


def test_a_slot_left_empty_when_the_lock_comes_stays_empty_and_is_never_filled_at_settle():
    store, lid, source, clock, _ = replay(weeks=range(1, 6))
    real_data.save_games(store.b, source.games(SEASON))
    snap = core.get_snapshot(store, lid)
    state = store.load_state(lid, snap)
    atl_te = next(p for p in state.rosters["1"] if snap.players[p].nfl_team == "ATL" and snap.players[p].pos == "TE")
    assert ("TE", atl_te) in [tuple(r) for r in state.lineups["1"]]
    cut = core.run_command(store, lid, "ann", {"kind": "cut", "command_id": "cut-te-000001", "expected_week": 6, "player": atl_te}, MONDAY_EARLY - timedelta(minutes=20))
    assert cut["ok"], cut
    clock.now = MONDAY_EARLY + timedelta(minutes=1)  # after the only window that could have filled it
    out = core.run_pass(store, clock.now, make_loader(source), real_on=True, real_source=source)
    assert out["errors"] == [] and out["real_checks"]["changed"] == {}
    clock.now = settle_at(source, 6)
    out = core.run_pass(store, clock.now, make_loader(source), real_on=True, real_source=GuardedSource(source, clock))
    assert out["ticked"][0]["result"] == "settled"
    events = store.load_events(lid, 0)
    scored = next(i for i, e in enumerate(events) if e["type"] == "week_scored" and e["week"] == 6)
    at_score = fold(snap, events[:scored])  # the league exactly as the score saw it
    assert [p for s, p in at_score.lineups["1"] if s == "TE"] == [None]  # the hole is still a hole
    batch = events[next(i for i, e in enumerate(events) if e["type"] == "lock_in" and e["week"] == 6):]
    assert [e["type"] for e in batch if e["week"] == 6] == ["lock_in", "week_scored", "week_advanced"]


def test_an_empty_slot_is_filled_in_the_ten_minutes_before_a_kickoff_with_a_player_who_has_not_started():
    store, lid, source, clock, _ = replay(weeks=range(1, 6), rules={"best_lineup": True})  # only with the commissioner's "Best lineup every week" on (it is off by default: next test)
    real_data.save_games(store.b, source.games(SEASON))
    snap = core.get_snapshot(store, lid)
    state = store.load_state(lid, snap)
    jax_wr = next(p for p in state.rosters["1"] if snap.players[p].nfl_team == "JAX" and snap.players[p].pos == "WR")
    cut = core.run_command(store, lid, "ann", {"kind": "cut", "command_id": "cut-wr-000001", "expected_week": 6, "player": jax_wr}, SUNDAY_EARLY - timedelta(hours=5))
    assert cut["ok"], cut
    seq = store.load_state(lid, snap).seq
    clock.now = SUNDAY_EARLY - timedelta(hours=1)  # outside the window: nobody looks yet
    quiet = core.run_pass(store, clock.now, make_loader(source), real_on=True, real_source=source)
    assert quiet["real_checks"]["changed"] == {} and store.load_state(lid, snap).seq == seq
    clock.now = SUNDAY_EARLY - timedelta(minutes=5)  # the window before the 1pm games
    out = core.run_pass(store, clock.now, make_loader(source), real_on=True, real_source=source)
    assert out["real_checks"]["changed"] == {lid: ["1"]}, out
    after = store.load_state(lid, snap)
    filled = [p for s, p in after.lineups["1"] if s == "WR"]
    assert None not in filled and jax_wr not in filled
    came_in = set(filled) - {p for s, p in state.lineups["1"] if s == "WR"}
    locks = real_locks.Locks.from_games(source.games(SEASON), 6, clock.now)
    assert len(came_in) == 1 and not locks.player_locked(snap, came_in.pop())  # somebody whose game has not started
    assert store.load_events(lid, 0)[-1]["actor"] == "engine" and store.load_events(lid, 0)[-1]["payload"]["auto"] is True
    again = core.run_pass(store, clock.now + timedelta(minutes=1), make_loader(source), real_on=True, real_source=source)
    assert again["real_checks"]["changed"] == {}  # nothing left to change


def test_a_lineup_a_person_set_by_hand_is_never_replaced_only_a_hole_is_filled():
    store, lid, source, clock, _ = replay(weeks=range(1, 6))
    real_data.save_games(store.b, source.games(SEASON))
    snap = core.get_snapshot(store, lid)
    state = store.load_state(lid, snap)
    same = [list(r) for r in state.lineups["1"]]
    done = core.run_command(store, lid, "ann", {"kind": "lineup", "command_id": "lineup-same-01", "expected_week": 6, "slots": same}, SUNDAY_EARLY - timedelta(days=1))
    assert done["ok"]
    em = real_locks.Emitter(store.load_state(lid, snap), snap)
    now = SUNDAY_EARLY - timedelta(minutes=3)
    locks = real_locks.Locks.from_games(source.games(SEASON), 6, now)
    assert real_locks.refresh_lineups(em, snap, em.state, locks, 6) == [] and em.events == []


def test_a_postponed_game_is_looked_at_before_its_new_kickoff():
    store, lid, source, clock, _ = replay(weeks=range(1, 6))
    games = [dict(g) for g in source.games(SEASON)]
    for g in games:
        if g["game_id"] == "2025_06_DAL_CAR":
            g["kickoff_at"] = "2025-10-14T00:15:00Z"
    assert real_locks.in_window([g for g in games if g["week"] == 6], 6, datetime(2025, 10, 14, 0, 10, tzinfo=UTC))
    assert not real_locks.in_window([g for g in games if g["game_id"] == "2025_06_DAL_CAR"], 6, SUNDAY_EARLY - timedelta(minutes=5))
    assert not real_locks.in_window([{**g, "status": "cancelled"} for g in games if g["game_id"] == "2025_06_DAL_CAR"], 6, datetime(2025, 10, 14, 0, 10, tzinfo=UTC))
    assert not real_locks.in_window([{**g, "kickoff_at": None} for g in games if g["week"] == 6], 6, datetime(2025, 10, 14, 0, 10, tzinfo=UTC))
