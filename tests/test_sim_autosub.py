"""Autosub: a starter who does not play is replaced by an eligible bench player who did, and the sub's points count (modules/sim/game_autosub.py).

Covers who counts as "did not play", who may sub and in what order, the person's chosen backup, the fairness rule (the choice never reads points), the gate and
its versions (old saves and running leagues never change), the Realism update, friends-league switches, sim-to, undo and revert, real NFL weeks, the
API answers and a full-season property test."""

from __future__ import annotations

import contextlib
import dataclasses
import functools
import json
import random
import time

import pytest

from modules.sim import friend_rules
from modules.sim import game_actions as act
from modules.sim import game_autosub as asub
from modules.sim import game_engine as eng
from modules.sim import league_core as core
from modules.sim.calibration import realism_p1_report as rep
from modules.sim.game_eval import Evaluator
from modules.sim.game_state import Emitter, GameState, apply_swaps, effective_lineup, fold, seat_settings, switch_on
from modules.sim.game_types import GameError, GameSettings, slot_positions
from tests.test_sim_commissioner import post
from tests.test_sim_friend_leagues import code_of, hdr, join, make_app, run_pass, start, state_of, tid_of
from tests.test_sim_game_api import advance as api_advance
from tests.test_sim_game_api import finish_draft as api_finish_draft
from tests.test_sim_game_api import make_app as make_solo_app
from tests.test_sim_game_api import new_game as api_new_game

FLAT = "\u2014"
MINE = "/v1/sim/leagues/{}/commands"


# ---------------------------------------------------------------------------------------------------------------- helpers


def _rules(env, lid):
    """The league's stored rules without its crest slots (modules/sim/crest_slots.py): a friends league now carries its slots beside its rules."""

    return {k: v for k, v in (env.store.get(lid)["rules"] or {}).items() if k != "crest"}


@functools.lru_cache(maxsize=None)
def _base(seed: int, autosub_v: int, extra: tuple = ()):
    events: list = []
    snap, state = rep._new_game(seed, {"autosub_v": autosub_v}, dict(extra) or None, events)
    return snap, state, events


def new(seed: int = 3, autosub_v: int = 1, **extra):
    """A drafted game at week 1 (an independent copy) with its emitter; ``em.events`` holds the draft, so a replay of it is the whole game."""

    snap, state, events = _base(seed, autosub_v, tuple(sorted(extra.items())))
    state = state.clone()
    em = Emitter(state, snap)
    em.events.extend(events)
    return snap, state, em


def hurt(em, state, pid, weeks=2):
    """A pre-week injury the way the engine writes one (an event, so a replay sees it too)."""

    em.emit(state.week, "engine", "injury", items=[[pid, weeks]])


def user_of(snap):
    return snap.user_team.tid


@contextlib.contextmanager
def weeks(edit):
    """Change what ``ScoringSession.week`` returns for chosen players: ``edit(pid, res)`` gives the new result (or None to leave it)."""

    orig = eng.ScoringSession.week

    def week(self, pid, w, role_mult=None, no_injury=False):
        res = orig(self, pid, w, role_mult, no_injury)
        new_res = edit(pid, res)
        return res if new_res is None else new_res

    eng.ScoringSession.week = week
    try:
        yield
    finally:
        eng.ScoringSession.week = orig


def did_not_play(pids):
    pids = set(pids)
    return weeks(lambda pid, res: dataclasses.replace(res, active=False, points=0.0, stats={}, newly_injured=False) if pid in pids else None)


def play(em, snap, state, seed=3):
    """One advance. Returns (recap, the autosub events it wrote, {tid: swaps})."""

    n = len(em.events)
    recap = eng.advance(em, em.snap, state, seed)[0]
    subs = [e for e in em.events[n:] if e["type"] == "autosub"]
    return recap, subs, {e["payload"]["team"]: e["payload"]["swaps"] for e in subs}


def slot_with_bench(snap, state, tid, *, pos: str | None = None, skip: set | None = None):
    """A starting slot ``(index, slot, pid)`` whose position has a bench player on the team who is healthy and eligible."""

    lineup = state.lineups[tid]
    started = {p for _, p in lineup if p}
    for i, (slot, pid) in enumerate(lineup):
        if not pid or (pos and snap.players[pid].pos != pos) or (skip and pid in skip):
            continue
        if any(p not in started and snap.players[p].pos in slot_positions(slot) for p in state.rosters[tid]):
            return i, slot, pid
    raise AssertionError("no starter with a bench player")


def pool_by_pos(snap):
    out: dict[str, list[str]] = {}
    for pid in sorted(snap.players):
        out.setdefault(snap.players[pid].pos, []).append(pid)
    return out


def fake_team(snap, state, tid, starters, bench):
    """Put exact players on ``tid``: ``starters`` in slot order (None = empty) and a bench. The roster is only these."""

    state.lineups[tid] = [[slot, pid] for slot, pid in zip(snap.settings.slots, starters)]
    state.rosters[tid] = [p for p in starters if p] + list(bench)
    state.backups.pop(tid, None)
    for squad in (state.ir, state.taxi):
        squad[tid] = []
    return Evaluator(snap, state)


def healthy_set(state, ev, tid, week=None):
    week = week or max(state.week, 1)
    return {p for p in state.rosters[tid] if ev.status(p, week) == "healthy"}


# ------------------------------------------------------------------------------------------------ 1. who does not play


@pytest.mark.parametrize("reason", ["out", "suspended", "bye", "inactive", "no_team"])
def test_a_starter_who_does_not_play_gets_a_sub_whose_points_count(reason, monkeypatch):
    snap, state, em = new(3)
    user = user_of(snap)
    i, slot, pid = slot_with_bench(snap, state, user)
    played_before = set(state.rosters[user])
    if reason in ("out", "suspended"):
        state.out[pid] = 3
        if reason == "suspended":
            state.out_kind[pid] = "suspension"
        gate = contextlib.nullcontext()
    elif reason == "bye":
        real = Evaluator.on_bye
        monkeypatch.setattr(Evaluator, "on_bye", lambda self, p, w: p == pid or real(self, p, w))
        gate = contextlib.nullcontext()
    elif reason == "inactive":
        gate = did_not_play({pid})
    else:  # no team: a player the pool shows with no NFL team does not play
        snap = dataclasses.replace(snap, players={**snap.players, pid: dataclasses.replace(snap.players[pid], nfl_team="")})
        em = Emitter(state, snap)
        gate = did_not_play({pid})
    with gate:
        recap, subs, swaps = play(em, snap, state)
    mine = swaps[user]
    row = next(r for r in mine if r[0] == slot and r[1] == pid)
    sub = row[2]
    assert row[3] == reason and sub in played_before and sub not in {p for _, p in state.lineups[user]}
    assert snap.players[sub].pos in slot_positions(slot)
    # the sub played and his points are the team's: the box score row says whom he replaced and why
    assert state.points[sub][-1] is not None and state.points[pid][-1] is None
    game = recap["your_game"]
    srow = next(r for r in game["starters"] if r["player"] and r["player"]["id"] == sub)
    assert srow["slot"] == slot and srow["sub_for"]["id"] == pid and srow["sub_reason"] == reason and srow["sub_note"]
    assert not any(r["player"] and r["player"]["id"] == pid for r in game["starters"])
    assert round(sum(r["pts"] for r in game["starters"]), 2) == game["your_pts"]


def test_an_empty_slot_is_filled_by_the_step_too():
    snap, state, em = new(3)
    user = user_of(snap)
    i, slot, pid = slot_with_bench(snap, state, user)
    state.lineups[user][i][1] = None  # the starter is gone and the lineup was never refilled
    state.manual_lineup_week = 0
    played = healthy_set(state, Evaluator(snap, state), user)
    swaps = asub.plan_swaps(snap, state, Evaluator(snap, state), user, played, 1)
    row = next(r for r in swaps if r[0] == slot and r[1] is None)
    assert row[3] == "empty" and row[2] in state.rosters[user]
    assert apply_swaps(state.lineups[user], swaps)[i][1] == row[2]


def test_a_starter_hurt_during_the_game_keeps_his_spot_and_points():
    snap, state, em = new(3)
    user = user_of(snap)
    i, slot, pid = slot_with_bench(snap, state, user)
    with weeks(lambda p, res: dataclasses.replace(res, active=True, newly_injured=True, out_weeks=2) if p == pid else None):
        recap, subs, swaps = play(em, snap, state)
    assert not any(r[1] == pid for r in swaps.get(user, []))
    row = next(r for r in recap["your_game"]["starters"] if r["player"] and r["player"]["id"] == pid)
    assert row["slot"] == slot and "sub_for" not in row and row["flag"] is None
    assert state.points[pid][-1] is not None and any(x["player"]["id"] == pid for x in recap["injuries"])


def test_the_out_player_scores_nothing_and_team_score_is_the_sum_of_the_effective_lineup():
    snap, state, em = new(5)
    user = user_of(snap)
    i, slot, pid = slot_with_bench(snap, state, user)
    state.out[pid] = 2
    before = [list(r) for r in state.lineups[user]]
    recap, subs, swaps = play(em, snap, state, 5)
    assert state.lineups[user] == before  # the set lineup is never rewritten: next week the starter is back in his spot
    assert state.week_subs == {}  # and a swap never carries into the next week
    week_points = {p: h[-1] for p, h in state.points.items() if h}
    game = next(g for g in state.history[-1]["games"] if user in (g["home"], g["away"]))
    score = game["home_pts"] if game["home"] == user else game["away_pts"]
    eff = apply_swaps(before, swaps[user])
    assert score == round(sum(week_points.get(p) or 0.0 for _, p in eff if p), 2)


# ---------------------------------------------------------------------------------------------- 2. chain rules


def test_one_bench_player_never_fills_two_slots():
    snap, state, _ = new(3)
    user = user_of(snap)
    pools = pool_by_pos(snap)
    rb = pools["RB"]
    ev = fake_team(snap, state, user, [pools["QB"][0], rb[0], rb[1], pools["WR"][0], pools["WR"][1], pools["TE"][0], pools["WR"][2], pools["K"][0]], [rb[2]])
    played = healthy_set(state, ev, user) - {rb[0], rb[1]}  # both RB starters do not play and one bench RB is all there is
    swaps = asub.plan_swaps(snap, state, ev, user, played, 1)
    subs = [r[2] for r in swaps]
    assert subs == [rb[2]] and len({r[2] for r in swaps}) == len(swaps)
    assert swaps[0][0] == "RB"  # the RB slot, not the FLEX, takes him


def test_the_narrow_slot_is_filled_before_the_flex_and_the_superflex():
    snap, state, _ = new(4, superflex=True)
    user = user_of(snap)
    slots = list(snap.settings.slots)
    assert "SUPER_FLEX" in slots and "FLEX" in slots
    pools = pool_by_pos(snap)
    qb, rb, wr, te = pools["QB"], pools["RB"], pools["WR"], pools["TE"]
    pick = {"QB": iter(qb), "RB": iter(rb), "WR": iter(wr), "TE": iter(te), "K": iter(pools["K"])}
    starters = []
    for s in slots:
        pos = {"FLEX": "WR", "SUPER_FLEX": "QB"}.get(s, s)
        starters.append(next(pick[pos]))
    bench = [next(pick["RB"]), next(pick["QB"])]  # one bench RB and one bench QB
    ev = fake_team(snap, state, user, starters, bench)
    lost = {starters[slots.index("RB")], starters[slots.index("FLEX")], starters[slots.index("SUPER_FLEX")]}  # an RB, the FLEX and the SUPER_FLEX do not play
    swaps = asub.plan_swaps(snap, state, ev, user, healthy_set(state, ev, user) - lost, 1)
    by_slot = {r[0]: r[2] for r in swaps}
    assert by_slot["RB"] == bench[0]  # the RB slot gets the only bench RB, so the flex cannot take him
    assert by_slot["SUPER_FLEX"] == bench[1] and "FLEX" not in by_slot  # nobody else is left for the FLEX


def test_flex_takes_the_best_projection_and_breaks_ties_by_player_id():
    snap, state, _ = new(4)
    user = user_of(snap)
    pools = pool_by_pos(snap)
    starters = [pools["QB"][0], pools["RB"][0], pools["RB"][1], pools["WR"][0], pools["WR"][1], pools["TE"][0], pools["WR"][2], pools["K"][0]]
    bench = [pools["RB"][2], pools["WR"][3], pools["TE"][1]]
    ev = fake_team(snap, state, user, starters, bench)
    flex = starters[snap.settings.slots.index("FLEX")]
    swaps = asub.plan_swaps(snap, state, ev, user, healthy_set(state, ev, user) - {flex}, 1)
    want = sorted(bench, key=lambda p: (-ev.proj(p, 1), -ev.ros_mean(p), p))[0]
    assert [r[2] for r in swaps] == [want]


def test_kicker_with_no_bench_kicker_keeps_the_slot_and_the_box_score_says_so():
    snap, state, em = new(3)
    user = user_of(snap)
    k = next(p for s, p in state.lineups[user] if s == "K")
    state.rosters[user] = [p for p in state.rosters[user] if snap.players[p].pos != "K" or p == k]  # no other kicker
    state.out[k] = 2
    recap, subs, swaps = play(em, snap, state)
    assert not any(r[1] == k for r in swaps.get(user, []))
    row = next(r for r in recap["your_game"]["starters"] if r["player"] and r["player"]["id"] == k)
    assert row["pts"] == 0.0 and row["no_sub"] is True and row["flag"] == "out" and "sub_for" not in row


def test_a_chosen_backup_is_honored_and_a_backup_who_did_not_play_falls_back_to_the_best():
    snap, state, _ = new(4)
    user = user_of(snap)
    pools = pool_by_pos(snap)
    starters = [pools["QB"][0], pools["RB"][0], pools["RB"][1], pools["WR"][0], pools["WR"][1], pools["TE"][0], pools["WR"][2], pools["K"][0]]
    bench = [pools["WR"][3], pools["WR"][4], pools["WR"][5]]
    ev = fake_team(snap, state, user, starters, bench)
    wr = starters[3]
    best = sorted(bench, key=lambda p: (-ev.proj(p, 1), -ev.ros_mean(p), p))
    chosen = best[-1]  # the worst projection on purpose
    state.backups[user] = {wr: chosen}
    ok = healthy_set(state, ev, user) - {wr}
    assert [r[2] for r in asub.plan_swaps(snap, state, ev, user, ok, 1)] == [chosen]
    swaps = asub.plan_swaps(snap, state, ev, user, ok - {chosen}, 1)  # he did not play either
    assert [r[2] for r in swaps] == [best[0]]


def test_a_chosen_backup_who_is_ineligible_or_already_used_is_skipped():
    snap, state, _ = new(4)
    user = user_of(snap)
    pools = pool_by_pos(snap)
    starters = [pools["QB"][0], pools["RB"][0], pools["RB"][1], pools["WR"][0], pools["WR"][1], pools["TE"][0], pools["WR"][2], pools["K"][0]]
    bench = [pools["WR"][3], pools["RB"][2]]
    ev = fake_team(snap, state, user, starters, bench)
    state.backups[user] = {starters[3]: pools["RB"][2], starters[4]: bench[0]}  # an RB cannot take a WR slot
    ok = healthy_set(state, ev, user) - {starters[3], starters[4]}
    swaps = asub.plan_swaps(snap, state, ev, user, ok, 1)
    by_out = {r[1]: r[2] for r in swaps}
    assert by_out == {starters[4]: bench[0]}  # an RB is no backup for a WR slot (skipped), the WR chosen for the second slot is used, and nobody is left for the first
    state.backups[user] = {starters[3]: bench[0], starters[4]: bench[0]}  # the same player chosen twice is used once
    assert [r[1] for r in asub.plan_swaps(snap, state, ev, user, ok, 1)] == [starters[3]]  # first in lineup order gets him


def test_injured_reserve_and_taxi_players_are_never_subs():
    snap, state, _ = new(4)
    user = user_of(snap)
    pools = pool_by_pos(snap)
    starters = [pools["QB"][0], pools["RB"][0], pools["RB"][1], pools["WR"][0], pools["WR"][1], pools["TE"][0], pools["WR"][2], pools["K"][0]]
    ev = fake_team(snap, state, user, starters, [])
    state.ir[user] = [pools["WR"][3]]
    state.taxi[user] = [pools["WR"][4]]
    state.backups[user] = {starters[3]: pools["WR"][3]}  # even a chosen one on IR
    played = healthy_set(state, ev, user) | set(state.ir[user]) | set(state.taxi[user]) - {starters[3]}
    assert asub.plan_swaps(snap, state, ev, user, played, 1) == []


def test_the_choice_never_reads_the_points_scored():
    """Same pre-game numbers and the same set of players who played, wildly different points: the same subs."""

    results = []
    for scale in (1.0, 5.0, 0.0):
        snap, state, em = new(6)
        user = user_of(snap)
        i, slot, pid = slot_with_bench(snap, state, user)
        state.out[pid] = 2
        rnd = random.Random(int(scale * 10))
        with weeks(lambda p, res: dataclasses.replace(res, points=round(res.points * scale + rnd.random() * 30, 2)) if res.active and not res.newly_injured else None):
            _, subs, swaps = play(em, snap, state, 6)
        results.append(json.dumps({t: s for t, s in swaps.items()}, sort_keys=True))
    assert results[0] == results[1] == results[2] and results[0] != "{}"
    assert "pts" not in asub.plan_swaps.__code__.co_varnames and "points" not in asub.plan_swaps.__code__.co_varnames


# ----------------------------------------------------------------------------------------- chosen backups and their upkeep


def test_setting_a_backup_checks_the_roster_the_slot_and_is_silent_when_nothing_changes():
    snap, state, em = new(3)
    user = user_of(snap)
    i, slot, pid = slot_with_bench(snap, state, user)
    started = {p for _, p in state.lineups[user] if p}
    bench = next(p for p in state.rosters[user] if p not in started and snap.players[p].pos in slot_positions(slot))
    assert asub.set_backup(em, user, pid, bench) == {"changed": True} and state.backups[user] == {pid: bench}
    n = len(em.events)
    assert asub.set_backup(em, user, pid, bench) == {"changed": False} and len(em.events) == n
    with pytest.raises(GameError):
        asub.set_backup(em, user, "not-mine", bench)  # not a starter
    with pytest.raises(GameError):
        asub.set_backup(em, user, pid, pid)  # a starter is not a backup
    other = next(p for p in snap.pids if p not in state.owner_map())
    with pytest.raises(GameError):
        asub.set_backup(em, user, pid, other)  # not on the roster
    assert asub.set_backup(em, user, pid, None) == {"changed": True} and user not in state.backups  # cleared: nothing stored
    off = new(3, autosub_v=0)
    with pytest.raises(GameError) as err:
        asub.set_backup(off[2], user_of(off[0]), *[off[1].lineups[user_of(off[0])][1][1], None])
    assert err.value.code == "not_available"


def test_a_backup_who_left_the_roster_is_ignored_and_cleaned_up():
    snap, state, em = new(3)
    user = user_of(snap)
    i, slot, pid = slot_with_bench(snap, state, user)
    started = {p for _, p in state.lineups[user] if p}
    bench = next(p for p in state.rosters[user] if p not in started and snap.players[p].pos in slot_positions(slot))
    asub.set_backup(em, user, pid, bench)
    state.out[pid] = 2
    act.cut_player(em, bench)  # dropped between the pick and the game
    assert state.backups[user] == {pid: bench}  # the cut alone does not touch it
    recap, subs, swaps = play(em, snap, state)
    assert state.backups.get(user) is None  # cleaned up by the step
    assert all(r[2] != bench for r in swaps.get(user, []))
    cleared = [e for e in em.events if e["type"] == "backup_set" and e["payload"]["backup"] is None and e["payload"]["starter"] == pid]
    assert cleared and cleared[-1]["actor"] == "engine"


def test_a_traded_away_starter_clears_his_backup_too():
    snap, state, em = new(3)
    user = user_of(snap)
    i, slot, pid = slot_with_bench(snap, state, user)
    started = {p for _, p in state.lineups[user] if p}
    bench = next(p for p in state.rosters[user] if p not in started and snap.players[p].pos in slot_positions(slot))
    state.backups[user] = {pid: bench}
    state.rosters[user].remove(pid)  # he is gone
    assert asub.stale_backups(state, user) == [pid]


# -------------------------------------------------------------------------------- 3. gates, versions, the Realism update


def test_a_game_without_autosub_never_writes_an_autosub_event_and_its_state_and_settings_are_as_before():
    snap, state, em = new(3, autosub_v=0)
    assert "autosub_v" not in snap.settings.to_dict() and GameSettings.parse({}).autosub_v == 0 and GameSettings.parse({"autosub_v": 1}).autosub_v == 1
    user = user_of(snap)
    i, slot, pid = slot_with_bench(snap, state, user)
    hurt(em, state, pid)
    recap, subs, swaps = play(em, snap, state)
    assert subs == [] and state.history[-1].get("subs") is None
    raw = json.loads(json.dumps(state.to_dict()))
    assert raw["week_subs"] == {} and raw["backups"] == {} and raw["autosub"] is None
    assert not any(k in json.dumps(state.digest()) for k in ("week_subs",))
    row = next(r for r in recap["your_game"]["starters"] if r["player"] and r["player"]["id"] == pid)
    assert "sub_for" not in row and "no_sub" not in row  # an old game's recap rows are exactly what they were
    assert fold(snap, em.events).digest() == state.digest()


def test_an_old_save_replays_to_the_pinned_digest_with_the_gate_off():
    """The same golden digests the Realism update tests pin (a save from before every gate): nothing autosub adds changes them."""

    from tests import test_sim_realism_update as ru

    snap, state, em = ru._redraft(upgrade_after=None, weeks=6)
    assert snap.settings.autosub_v == 0 and state.digest() == ru.GOLDEN_OLD["redraft"]
    assert not {e["type"] for e in em.events} & {"autosub", "autosub_set", "backup_set"}
    assert fold(snap, em.events).digest() == ru.GOLDEN_OLD["redraft"]


def test_autosub_fields_stay_out_of_the_digest_until_used():
    snap, state, em = new(3, autosub_v=0)
    before = state.digest()
    state.week_subs = {}
    state.backups = {}
    state.autosub = None
    assert state.digest() == before
    state.autosub = False
    assert state.digest() != before  # a real choice is part of the game


def test_the_realism_update_turns_it_on_from_the_next_simulated_week_only():
    snap, state, em = new(3, autosub_v=0)
    user = user_of(snap)
    from modules.sim import game_rules

    assert game_rules.pending_flags(snap.settings, state.rules)["autosub_v"] == 1
    assert game_rules.UPGRADABLE_FLAGS["autosub_v"][1] == game_rules.WEEK and "Autosub" in game_rules.FLAGS["autosub_v"]["label"]
    i, slot, pid = slot_with_bench(snap, state, user)
    hurt(em, state, pid)
    recap1, subs1, _ = play(em, snap, state)  # week 1: not on yet
    assert subs1 == []
    row = next(r for r in recap1["your_game"]["starters"] if r["player"] and r["player"]["id"] == pid)
    assert "no_sub" not in row
    digest_week1 = json.dumps(state.recaps["1"]["your_game"], sort_keys=True)
    act.upgrade_realism(em)
    assert em.snap.settings.autosub_v == 1 and state.week == 2
    i, slot, pid = slot_with_bench(snap, state, user, skip={pid})
    hurt(em, state, pid)
    _, subs2, swaps2 = play(em, snap, state)
    assert swaps2[user], "week 2 runs the step"
    assert json.dumps(state.recaps["1"]["your_game"], sort_keys=True) == digest_week1  # week 1 stays as it was
    assert fold(snap, em.events).digest() == state.digest()


def test_solo_switch_turns_it_off_and_on_and_only_for_the_person():
    snap, state, em = new(3)
    user = user_of(snap)
    assert asub.team_on(snap, state, user) is True
    asub.set_solo_switch(em, False)
    assert asub.team_on(snap, state, user) is False and asub.team_on(snap, state, "1" if user != "1" else "2") is True  # AI teams follow the game
    i, slot, pid = slot_with_bench(snap, state, user)
    state.out[pid] = 2
    _, _, swaps = play(em, snap, state)
    assert user not in swaps
    asub.set_solo_switch(em, True)
    assert asub.team_on(snap, state, user) is True
    with pytest.raises(GameError):
        asub.set_solo_switch(new(3, autosub_v=0)[2], True)


def test_ai_teams_get_the_same_step():
    snap, state, em = new(3)
    ai = next(t for t in snap.tids if t != user_of(snap))
    assert all(asub.team_on(snap, state, t) for t in snap.tids)
    # the AI team's lineup is set inside the week: its starting QB turns out not to play (a surprise inactive nobody knew about before kickoff)
    with weeks(lambda pid, res: dataclasses.replace(res, active=False, points=0.0, stats={}, newly_injured=False)
               if pid == next(p for s, p in state.lineups[ai] if s == "RB") else None):
        _, _, swaps = play(em, snap, state)
    assert ai in swaps and swaps[ai][0][0] == "RB" and swaps[ai][0][3] == "inactive"
    off_snap, off_state, off_em = new(3, autosub_v=0)
    with weeks(lambda pid, res: dataclasses.replace(res, active=False, points=0.0, stats={}, newly_injured=False)
               if pid == next(p for s, p in off_state.lineups[ai] if s == "RB") else None):
        _, _, none = play(off_em, off_snap, off_state)
    assert none == {}


# ------------------------------------------------------------------------------ 4. friends leagues: switches and seat choices


def league(old: bool = False, **lobby):
    env = make_app()
    code = code_of(env, teams=8, week_hours=24)
    for user, team in (("ann", "Ann FC"), ("ben", "Ben FC")):
        assert join(env, code, user, team)["ok"]
    lid = start(env, code)["lobby"]["league_id"]
    if old:  # a league made before autosub: its settings never carried the gate
        row = env.store.get(lid)
        env.store.set_league(lid, {"settings": {k: v for k, v in row["settings"].items() if k != "autosub_v"}})
    run_pass(env, env.clock[0])
    return env, code, lid


def cmd(env, user, lid, **body):
    env.n = getattr(env, "n", 0) + 1
    week = state_of(env, lid).week
    return env.client.post(MINE.format(lid), json={"command_id": f"as{env.n:06d}x", "expected_week": week, **body}, headers=hdr(user)).json()


def game_caps(env, user, lid):
    return env.client.get(f"/v1/sim/leagues/{lid}/game", headers=hdr(user)).json()["capabilities"]


def snap_of(env, lid):
    return core.get_snapshot(env.store, lid)


def test_a_new_league_has_it_on_by_default_and_nothing_stored():
    env, _, lid = league()
    snap, state = snap_of(env, lid), state_of(env, lid)
    assert snap.settings.autosub_v == 1 and state.switches == {} and asub.league_on(snap, state)
    caps = game_caps(env, "ann", lid)["my_settings"]
    assert caps["autosub"] == {"on": True, "by_commissioner": False}
    assert post(env, "host", lid, "rules", autosub=True)["changed"] is False  # saying the default again changes nothing
    home = env.client.get(f"/v1/sim/leagues/{lid}", headers=hdr("host")).json()["friend"]
    assert home["rules"]["autosub"]["current"] is True and home["rules"]["autosub"]["label"] == "Autosub"
    assert FLAT not in json.dumps(home["rules"]["autosub"]) and "host" not in home["rules"]["autosub"]["text"].lower().split()


def test_the_commissioner_turns_it_off_and_on_in_a_new_league_and_the_seat_cannot_override():
    env, _, lid = league()
    out = post(env, "host", lid, "rules", autosub=False)
    assert out["ok"] and out["changed"] and out["switches"]["autosub"] is False and "next week that runs" in out["takes_effect"]["autosub"]
    state = state_of(env, lid)
    assert state.switches == {"autosub": False} and not asub.team_on(snap_of(env, lid), state, tid_of(env, lid, "ann"))
    assert game_caps(env, "ann", lid)["my_settings"]["autosub"] == {"on": False, "by_commissioner": True}
    refused = cmd(env, "ann", lid, kind="my_settings", autosub=True)
    assert refused["ok"] is False and refused["reason"] == "commissioner_off"
    assert _rules(env, lid) == {"autosub": False}
    assert post(env, "host", lid, "rules", autosub=True)["changed"] and state_of(env, lid).switches == {}
    assert _rules(env, lid) == {}
    assert asub.team_on(snap_of(env, lid), state_of(env, lid), tid_of(env, lid, "ann"))


def test_a_running_league_made_before_autosub_reads_off_until_the_commissioner_turns_it_on_and_nothing_replays_differently():
    env, _, lid = league(old=True)
    snap, state = snap_of(env, lid), state_of(env, lid)
    assert snap.settings.autosub_v == 0 and state.switches == {} and switch_on(state, "autosub", snap) is False
    assert not asub.team_on(snap, state, tid_of(env, lid, "ann")) and not asub.team_on(snap, state, tid_of(env, lid, "host"))
    assert game_caps(env, "ann", lid)["my_settings"]["autosub"] == {"on": False, "by_commissioner": True}
    home = env.client.get(f"/v1/sim/leagues/{lid}", headers=hdr("host")).json()["friend"]
    assert home["rules"]["autosub"]["current"] is False
    digest_before = state.digest()
    run_pass(env, state_of(env, lid) and __import__("modules.sim.league_store", fromlist=["parse_time"]).parse_time(env.store.get(lid)["next_due_at"]))
    assert not [e for e in env.store.load_events(lid, 0) if e["type"] == "autosub"]
    assert post(env, "host", lid, "rules", autosub=True)["changed"]
    state = state_of(env, lid)
    assert state.switches == {"autosub": True} and asub.team_on(snap_of(env, lid), state, tid_of(env, lid, "ann"))  # on for people and AI teams alike
    assert _rules(env, lid) == {"autosub": True}
    assert cmd(env, "ann", lid, kind="my_settings", autosub=False)["settings"]["autosub"]["on"] is False  # the person can still opt out
    assert post(env, "host", lid, "rules", autosub=False)["changed"] and state_of(env, lid).switches == {}
    assert _rules(env, lid) == {} and digest_before
    snap = snap_of(env, lid)
    final = state_of(env, lid)
    assert fold(snap, env.store.load_events(lid, 0)).digest() == final.digest()


def test_a_person_can_turn_their_own_team_off_and_on_and_an_old_app_is_not_affected():
    env, _, lid = league()
    ann = tid_of(env, lid, "ann")
    out = cmd(env, "ann", lid, kind="my_settings", autosub=False)
    assert out["ok"] and out["changed"] == ["autosub"] and out["settings"]["autosub"] == {"on": False, "by_commissioner": False}
    assert not asub.team_on(snap_of(env, lid), state_of(env, lid), ann)
    assert asub.team_on(snap_of(env, lid), state_of(env, lid), tid_of(env, lid, "ben"))  # one person's choice is not another's
    # an older app sends only the three keys it knows and reads only those: both still work and autosub is simply not touched
    old = cmd(env, "ann", lid, kind="my_settings", ai_cover=False)
    assert old["ok"] and old["changed"] == ["ai_cover"] and all(k in old["settings"] for k in ("ai_cover", "ai_trades", "best_lineup"))
    assert cmd(env, "ann", lid, kind="my_settings", autosub=True)["changed"] == ["autosub"]
    assert asub.team_on(snap_of(env, lid), state_of(env, lid), ann)
    week = state_of(env, lid).week
    bad = env.client.post(MINE.format(lid), json={"kind": "my_settings", "command_id": "autosub-bad-1", "expected_week": week, "autosub": "yes"}, headers=hdr("ann"))
    assert bad.status_code == 422


def test_backup_command_in_a_league_and_its_privacy():
    env, _, lid = league()
    ann = tid_of(env, lid, "ann")
    snap, state = snap_of(env, lid), state_of(env, lid)
    i, slot, pid = slot_with_bench(snap, state, ann)
    started = {p for _, p in state.lineups[ann] if p}
    bench = next(p for p in state.rosters[ann] if p not in started and snap.players[p].pos in slot_positions(slot))
    out = cmd(env, "ann", lid, kind="backup", starter=pid, backup=bench)
    assert out["ok"] and out["changed"] is True and state_of(env, lid).backups[ann] == {pid: bench}
    assert cmd(env, "ann", lid, kind="backup", starter=pid, backup=bench)["changed"] is False
    bad = cmd(env, "ann", lid, kind="backup", starter=pid, backup=pid)
    assert bad["ok"] is False and bad["reason"] == "bad_backup"
    ben = tid_of(env, lid, "ben")
    assert ben not in state_of(env, lid).backups  # one person's backup is never another's
    # another seat's log view never carries the backup event
    from modules.sim import league_recaps

    log = league_recaps.seat_log(env.store.load_events(lid, 0), ben)
    assert not [e for e in log if e["type"] == "backup_set"]
    assert cmd(env, "ann", lid, kind="backup", starter=pid, backup=None)["changed"] is True and ann not in state_of(env, lid).backups
    assert cmd(env, "ann", lid, kind="backup", starter=pid)["changed"] is False  # a missing backup is a clear, and it was already clear
    week = state_of(env, lid).week
    assert env.client.post(MINE.format(lid), json={"kind": "backup", "command_id": "backup-bad-1", "expected_week": week, "backup": bench}, headers=hdr("ann")).status_code == 422


def test_a_league_plays_weeks_with_subs_and_replays_to_the_same_digest_and_a_seats_box_score_shows_its_sub():
    from modules.sim import league_recaps
    from modules.sim.league_store import parse_time

    env, _, lid = league()
    snap = snap_of(env, lid)
    ann = tid_of(env, lid, "ann")
    drafted = state_of(env, lid)
    ev = Evaluator(snap, drafted)
    rbs = sorted((p for p in drafted.rosters[ann] if snap.players[p].pos == "RB"), key=lambda p: (-ev.ros_mean(p), p))
    assert len(rbs) >= 3
    with did_not_play(set(rbs[:2])):  # her two best backs do not play in any week: whoever is the next back plays for them
        while env.store.get(lid)["status"] == "playing":
            run_pass(env, parse_time(env.store.get(lid)["next_due_at"]))
    events = env.store.load_events(lid, 0)
    final = state_of(env, lid)
    assert fold(snap, events).digest() == final.digest()
    subs = [e for e in events if e["type"] == "autosub"]
    assert subs, "a league's teams (people and AI) lose a starter who does not play in a season"
    for e in subs:  # the week's history row carries who was swapped in, and AI and people alike
        row = next(h for h in final.history if h["week"] == e["week"])
        assert row["subs"][e["payload"]["team"]] == e["payload"]["swaps"]
    tids = {e["payload"]["team"] for e in subs}
    assert ann in tids and all(r[3] in asub.REASONS for e in subs for r in e["payload"]["swaps"])
    first = next(e for e in subs if e["payload"]["team"] == ann)
    team = ann
    root = core.viewer_snapshot(snap, lid, team, env.store.get(lid))
    derived = league_recaps.derive_weeks(root, events, team, {int(first["week"])})
    rows = derived[int(first["week"])]["your_game"]["starters"]
    want = {r[2]: r[1] for r in first["payload"]["swaps"]}
    got = {r["player"]["id"]: (r["sub_for"] or {}).get("id") for r in rows if r["player"] and "sub_for" in r}
    assert got == want and tids


# ----------------------------------------------------------------------- sim-to, undo, revert, season rollover


def test_sim_to_does_not_stop_for_a_starter_a_bench_player_can_replace_and_stops_when_nobody_can():
    from modules.sim import game_simto as simto

    snap, state, em = new(3)
    user = user_of(snap)
    i, slot, pid = slot_with_bench(snap, state, user)
    state.out[pid] = 2
    ev = Evaluator(snap, state)
    assert simto.stop_reason(snap, state, ev, pro=True, paywalled=False) is None  # his sub will play
    k = next(p for s, p in state.lineups[user] if s == "K")
    state.rosters[user] = [p for p in state.rosters[user] if snap.players[p].pos != "K" or p == k]
    state.out[k] = 2
    ev = Evaluator(snap, state)
    got = simto.stop_reason(snap, state, ev, pro=True, paywalled=False)
    assert got and got["code"] == "starter_out" and got["player_id"] == k and "Nobody on your bench" in got["message"] and FLAT not in got["message"]
    off_snap, off_state, _ = new(3, autosub_v=0)  # without autosub the old stop stays as it was
    i, slot, pid = slot_with_bench(off_snap, off_state, user_of(off_snap))
    off_state.out[pid] = 2
    old = simto.stop_reason(off_snap, off_state, Evaluator(off_snap, off_state), pro=True, paywalled=False)
    assert old and old["code"] == "starter_out" and "Nobody on your bench" not in old["message"]


def test_solo_api_backup_switch_lineup_read_and_undo():
    client, backend, _ = make_solo_app()
    gid = api_new_game(client, user="pro", user_slot=4, seed=21)["game"]["id"]
    api_finish_draft(client, gid)
    line = client.get(f"/v1/sim/games/{gid}/lineup", headers=hdr("pro")).json()
    assert line["autosub"] == {"on": True, "by_commissioner": False}
    assert all("backup" in r and "sub" in r for r in line["slots"])
    slot0 = next(r for r in line["slots"] if r["player"])
    starter = slot0["player"]["id"]
    eligible = [b for b in line["bench"] if b["pos"] in slot_positions(slot0["slot"])]
    assert eligible
    put = client.put(f"/v1/sim/games/{gid}/backup", json={"starter": starter, "backup": eligible[0]["id"]}, headers=hdr("pro"))
    assert put.status_code == 200
    got = next(r for r in put.json()["slots"] if r["slot"] == slot0["slot"] and r["player"]["id"] == starter)
    assert got["backup"]["id"] == eligible[0]["id"] and "delta" in put.json()
    cleared = client.put(f"/v1/sim/games/{gid}/backup", json={"starter": starter, "backup": None}, headers=hdr("pro")).json()
    assert next(r for r in cleared["slots"] if r["player"] and r["player"]["id"] == starter)["backup"] is None
    assert client.put(f"/v1/sim/games/{gid}/backup", json={"starter": "nobody", "backup": None}, headers=hdr("pro")).status_code == 422
    assert client.put(f"/v1/sim/games/{gid}/backup", json={"starter": eligible[0]["id"], "backup": None}, headers=hdr("pro")).json()["reason"] == "not_a_starter"
    assert client.put(f"/v1/sim/games/{gid}/backup", json={"starter": starter, "backup": starter}, headers=hdr("pro")).json()["reason"] == "bad_backup"
    assert client.put(f"/v1/sim/games/{gid}/autosub", json={"on": False}, headers=hdr("pro")).json()["autosub"]["on"] is False
    assert client.put(f"/v1/sim/games/{gid}/autosub", json={"on": True}, headers=hdr("pro")).json()["autosub"]["on"] is True
    client.put(f"/v1/sim/games/{gid}/backup", json={"starter": starter, "backup": eligible[0]["id"]}, headers=hdr("pro"))
    api_advance(client, gid)
    first = next(e for e in sorted(backend.tables["sim_events"], key=lambda r: r["seq"]) if e["type"] == "advance" and e["game_id"] == gid)
    api_advance(client, gid)
    res = client.post(f"/v1/sim/games/{gid}/undo-sim", json={"from_seq": first["seq"]}, headers=hdr("pro")).json()
    assert res["undone"] is True and res["game"]["week"] == 1
    assert not [e for e in backend.tables["sim_events"] if e["game_id"] == gid and e["type"] == "autosub"]
    again = client.get(f"/v1/sim/games/{gid}/lineup", headers=hdr("pro")).json()
    assert next(r for r in again["slots"] if r["player"] and r["player"]["id"] == starter)["backup"]["id"] == eligible[0]["id"]  # a pick made before the week stays


def test_solo_realism_update_offers_autosub_and_an_old_save_has_no_autosub_block():
    from tests.test_sim_realism_update import _get, _old_game

    client, backend, _ = make_solo_app()
    gid = _old_game(client, backend)
    api_finish_draft(client, gid)
    line = client.get(f"/v1/sim/games/{gid}/lineup", headers=hdr("pro")).json()
    assert "autosub" not in line and all("backup" not in r for r in line["slots"])
    g = _get(client, gid)
    assert "autosub_v" in {r["flag"] for r in g["rules"]["pending"]}
    assert client.put(f"/v1/sim/games/{gid}/autosub", json={"on": True}, headers=hdr("pro")).json()["reason"] == "not_available"
    assert client.put(f"/v1/sim/games/{gid}/backup", json={"starter": next(r for r in line["slots"] if r["player"])["player"]["id"], "backup": None}, headers=hdr("pro")).json()["reason"] == "not_available"
    api_advance(client, gid)  # week 1 plays with no step
    assert not [e for e in backend.tables["sim_events"] if e["game_id"] == gid and e["type"] == "autosub"]
    done = client.post(f"/v1/sim/games/{gid}/realism-upgrade", headers=hdr("pro")).json()
    assert done["upgraded"] is True and "autosub_v" in done["flags"]
    line = client.get(f"/v1/sim/games/{gid}/lineup", headers=hdr("pro")).json()
    assert line["autosub"] == {"on": True, "by_commissioner": False}


def test_undo_and_revert_take_a_weeks_swaps_with_the_week_and_the_switch_like_auto_manage():
    snap, state, em = new(3)
    user = user_of(snap)
    i, slot, pid = slot_with_bench(snap, state, user)
    hurt(em, state, pid)
    n0 = len(em.events)
    asub.set_solo_switch(em, False)
    asub.set_solo_switch(em, True)
    play(em, snap, state)
    kept = em.events[: n0 + 2]  # the draft, the injury and the two switch events: the week itself is cut off
    cut = fold(snap, kept)  # cutting the log back to before the week (what undo and revert do) leaves no sub, no stored swap and no week played
    assert cut.week == 1 and cut.week_subs == {} and "subs" not in (cut.history[-1] if cut.history else {})
    again = fold(snap, em.events)
    assert again.digest() == state.digest() and again.history[-1].get("subs")


def test_the_season_finishes_and_a_dynasty_rolls_into_the_next_season_with_subs_on():
    snap, state, em = new(3, mode="dynasty", seasons=3, start_year=2026, rookie_rounds=2)
    assert snap.settings.autosub_v == 1
    n = 0
    while state.status not in ("complete", "offseason") and n < 40:
        eng.advance(em, em.snap, state, 3)
        n += 1
    assert state.status in ("complete", "offseason") and state.week_subs == {}
    assert fold(snap, em.events).digest() == state.digest()


# ----------------------------------------------------------------------------------------------------- 5. real leagues


def test_close_week_never_takes_swaps_in_a_real_week_and_the_default_is_no_swaps():
    import inspect

    sig = inspect.signature(eng._close_week)
    assert sig.parameters["swaps"].default is None
    from modules.sim import real_week

    src = inspect.getsource(real_week)
    assert "autosub" not in src and "apply_autosubs" not in src
    assert "real" in inspect.getsource(eng._close_week).split("swaps = None")[0][-200:]


def test_a_real_week_settled_from_the_nfl_never_writes_a_sub(monkeypatch):
    from tests.real_week_support import replay

    core.clear_caches()
    store, lid, source, clock, results = replay(weeks=range(1, 4))
    snap = core.get_snapshot(store, lid)
    events = store.load_events(lid, 0)
    assert snap.settings.autosub_v == 0 and "autosub_v" not in (store.get(lid).get("settings") or {})
    assert [e for e in events if e["type"] == "week_scored"]
    assert not [e for e in events if e["type"] in ("autosub", "backup_set", "autosub_set")]
    state = fold(snap, events)
    assert state.week_subs == {} and state.backups == {} and all("subs" not in h for h in state.history) and asub.is_real_league(state)
    assert not any(asub.team_on(snap, state, t) for t in snap.tids)
    core.clear_caches()


def test_even_if_a_sub_were_asked_for_a_real_week_scores_the_lineup_as_set(monkeypatch):
    """``_close_week`` is shared with real weeks: a real week's payload says so and the swaps are dropped (and the default is none)."""

    snap, state, em = new(3)
    user = user_of(snap)
    i, slot, pid = slot_with_bench(snap, state, user)
    hurt(em, state, pid)
    real_close = eng._close_week
    monkeypatch.setattr(eng, "_close_week", lambda *a, **kw: real_close(*a, **{**kw, "extra_payload": {"real": {}}}))
    recap, subs, swaps = play(em, snap, state)
    assert swaps[user], "the step itself ran (it is run_week's)"
    row = next(r for r in recap["your_game"]["starters"] if r["player"] and r["player"]["id"] == pid)
    assert row["slot"] == slot and "sub_for" not in row and row["pts"] == 0.0


def test_a_real_leagues_log_never_gets_the_step():
    snap, state, em = new(3)
    assert asub.is_real_league(state) is False
    state.real_seen = []  # what a real league's log carries after its first read
    assert asub.is_real_league(state) is True
    assert not asub.team_on(snap, state, user_of(snap)) and asub.lineup_block(snap, state, Evaluator(snap, state), user_of(snap), 1) is None
    i, slot, pid = slot_with_bench(snap, state, user_of(snap))
    state.out[pid] = 2
    ev = Evaluator(snap, state)
    assert asub.apply_autosubs(em, snap, state, ev, {p for p in state.rosters[user_of(snap)] if p != pid}) == {}
    assert not [e for e in em.events if e["type"] == "autosub"]
    assert friend_rules.parse_switch("best_lineup", True, real=True) is True
    with pytest.raises(ValueError):
        friend_rules.parse_switch("autosub", True, real=True)
    assert "autosub" not in friend_rules.switch_view({"real_season": 2025, "rules": {}}, real=True)
    assert "autosub" in friend_rules.switch_view({"rules": {}}, real=False)


# --------------------------------------------------------------------------------------------- 6. answers and words


def test_lineup_read_shape_for_a_game_with_a_starter_out():
    snap, state, em = new(3)
    user = user_of(snap)
    i, slot, pid = slot_with_bench(snap, state, user)
    state.out[pid] = 2
    from modules.sim import game_view as view

    body = view.lineup_view(snap, state, 3)
    assert body["autosub"] == {"on": True, "by_commissioner": False}
    row = body["slots"][i]
    assert row["player"]["id"] == pid and row["backup"] is None
    assert row["sub"]["player"]["id"] in {p["id"] for p in body["bench"]} and row["sub"]["reason"] == "out" and row["sub"]["note"].startswith("Out")
    assert all(set(r) >= {"slot", "player", "backup", "sub"} for r in body["slots"])
    assert sum(1 for r in body["slots"] if r["sub"]) >= 1
    off_snap, off_state, _ = new(3, autosub_v=0)
    assert "autosub" not in view.lineup_view(off_snap, off_state, 3) and all("sub" not in r for r in view.lineup_view(off_snap, off_state, 3)["slots"])


def test_two_empty_spots_of_one_position_and_one_sub_show_and_cover_only_one_spot():
    from modules.sim import game_simto as simto
    from modules.sim import game_view as view

    snap, state, em = new(3)
    user = user_of(snap)
    rows = [i for i, (slot, _) in enumerate(state.lineups[user]) if slot == "RB"]
    assert len(rows) >= 2
    gone = {state.lineups[user][i][1] for i in rows[:2]}
    started = {p for _, p in state.lineups[user] if p}
    spare = next(p for p in pool_by_pos(snap)["RB"] if p not in started and Evaluator(snap, state).status(p, 1) == "healthy")
    for i in rows[:2]:
        state.lineups[user][i][1] = None
    for tid in snap.tids:
        state.rosters[tid] = [p for p in state.rosters[tid] if p != spare]
    state.rosters[user] = [p for p in state.rosters[user] if p not in gone and (p in started or snap.players[p].pos != "RB")] + [spare]
    subs = [view.lineup_view(snap, state, 3)["slots"][i]["sub"] for i in rows[:2]]
    assert [bool(s) for s in subs] == [True, False] and subs[0]["player"]["id"] == spare
    got = simto.stop_reason(snap, state, Evaluator(snap, state), pro=True, paywalled=False)
    assert got and got["code"] == "empty_slot" and "Nobody on your bench" in got["message"]


def test_alert_sentence_is_plain_words_and_empty_without_a_swap():
    snap, state, em = new(3)
    user = user_of(snap)
    i, slot, pid = slot_with_bench(snap, state, user)
    state.out[pid] = 2
    assert asub.alert_sentence(snap, state, user) == ""
    play(em, snap, state)
    text = asub.alert_sentence(snap, state, user)
    sub = state.history[-1]["subs"][user][0][2]
    assert text == f"Autosub put {snap.players[sub].name} in for {snap.players[pid].name}." and FLAT not in text
    state.history[-1]["subs"][user] = [["RB", "a", "b", "out"], ["WR", None, "c", "empty"]]
    two = {"a": snap.players[pid], "b": snap.players[sub], "c": snap.players[pid]}
    monkey = dict(snap.players)
    monkey.update(two)
    assert asub.alert_sentence(dataclasses.replace(snap, players=monkey), state, user).startswith("Autosub put ")
    assert asub.alert_sentence(snap, state, "no-such-team") == ""


def test_words_have_no_em_dash_and_say_commissioner():
    for key in friend_rules.SWITCHES:
        blob = " ".join([friend_rules.switch_label(key), friend_rules.switch_text(key, True), friend_rules.switch_text(key, False), friend_rules.options(8)["switches"][key]["detail"]])
        assert FLAT not in blob and "\u2013" not in blob
        assert " host " not in f" {blob.lower()} "
    for reason in asub.REASONS:
        snap, state, _ = new(3)
        assert FLAT not in asub.reason_text(state, "x", reason)
    from modules.sim import game_rules

    assert FLAT not in json.dumps(game_rules.FLAGS["autosub_v"])
    assert asub.reason_text(state, "x", "bye") == "On a bye" and asub.reason_text(state, "x", "inactive") == "Did not play"
    state.out_kind["x"] = "hamstring"
    assert asub.reason_text(state, "x", "out") == "Out (hamstring)"


# --------------------------------------------------------------------- 7. a whole season, several seeds (property test)


def _check_week(snap, state, swaps_by_team, played_points, rosters, lineups, ir):
    for tid, rows in swaps_by_team.items():
        used = set()
        roster = set(rosters[tid])
        started = {p for _, p in lineups[tid] if p}
        for slot, out, inn, reason in rows:
            assert inn in roster and inn not in started, "a sub is on the active roster and was not a starter"
            assert inn not in ir.get(tid, ()) and inn not in state.taxi.get(tid, ())
            assert inn in played_points, "a sub played"
            assert out is None or out not in played_points, "the out player did not play"
            assert snap.players[inn].pos in slot_positions(slot), "a sub is eligible for the slot"
            assert inn not in used, "used once"
            used.add(inn)


@pytest.mark.parametrize("seed", [3, 7, 11])
def test_full_season_property_in_a_shared_league_style_run(seed):
    snap, state, em = new(seed)
    total_swaps = 0
    while state.status not in ("complete", "offseason"):
        W = state.week
        n0 = len(em.events)
        eng.check_can_advance(snap, state)
        em.emit(state.week, "user", "advance", week=state.week)
        eng.run_week(em, em.snap, state, seed)  # one week at a time (an Advance plays several once the person is out of the playoffs)
        rosters = {t: list(r) for t, r in state.rosters.items()}  # waivers, trades and lineups are all done before scoring, and nothing moves them after it
        lineups = {t: [list(r) for r in l] for t, l in state.lineups.items()}
        new_events = em.events[n0:]
        swaps = {e["payload"]["team"]: e["payload"]["swaps"] for e in new_events if e["type"] == "autosub"}
        scored = next(e for e in new_events if e["type"] == "week_scored")["payload"]
        _check_week(snap, state, swaps, scored["points"], rosters, lineups, state.ir)
        games = {(g["home"], g["away"]): g for g in scored["games"]}
        for g in scored["games"]:
            for side, key in ((g["home"], "home_pts"), (g["away"], "away_pts")):
                eff = apply_swaps(lineups[side], swaps.get(side))
                assert g[key] == round(sum(scored["points"].get(p, 0.0) for _, p in eff if p), 2), f"week {W} team {side}"
        total_swaps += sum(len(v) for v in swaps.values())
        replay = fold(snap, em.events)
        assert replay.week == state.week
    assert total_swaps > 0
    assert fold(snap, em.events).digest() == state.digest()  # replay equals live


def test_a_weeks_run_time_does_not_grow_noticeably():
    def run(av):
        snap, state, em = new(5, autosub_v=av)
        t = time.perf_counter()
        for _ in range(6):
            eng.advance(em, em.snap, state, 5)
        return time.perf_counter() - t

    run(0)  # warm the model caches
    base = min(run(0) for _ in range(2))
    with_it = min(run(1) for _ in range(2))
    assert with_it < base * 1.25 + 0.05, (base, with_it)


def test_picking_a_backup_is_not_a_counted_action():
    from modules import action_counts as ac

    assert ac.action_for("PUT", "/v1/sim/games/g1/backup") == "" and ac.action_for("PUT", "/v1/sim/games/g1/autosub") == ""
    assert ac.command_action(json.dumps({"kind": "backup", "starter": "a", "backup": "b"}).encode()) == ""
    assert ac.command_action(json.dumps({"kind": "lineup"}).encode()) == "lineup_set"  # the one that is counted still is


def test_a_covered_starter_is_not_a_lineup_problem_anywhere_and_an_uncovered_one_is():
    """One rule (``open_warnings``) for the lineup page, the header count, the checklist, the alerts and the "sim to" stop."""

    from modules.sim import game_home, game_notifications, game_view

    def counts(snap, state):
        lineup = [w["player_id"] for w in game_view.lineup_view(snap, state)["warnings"]]
        header = game_view.pending_block(snap, state)["lineup_warnings"]
        item = next(i for i in game_home.home_view(snap, state, 3)["checklist"] if i["id"] == "lineup")
        alerts = [i["headline"] for i in game_notifications.derive(snap, state, [])["items"] if i["kind"] == "lineup"]
        assert len(alerts) == (1 if header else 0) and item["done"] is (header == 0) and len(lineup) == header  # every place says the same
        return lineup, header

    snap, state, em = new(3)
    user = user_of(snap)
    _i, slot, pid = slot_with_bench(snap, state, user)
    before = counts(snap, state)[1]
    state.out[pid] = 2
    lineup, header = counts(snap, state)
    assert pid not in lineup and header == before
    em.emit(state.week, "user", "autosub_set", on=False)  # off: he scores nothing, so he is a problem again
    lineup, header = counts(snap, state)
    assert pid in lineup and header == before + 1
    em.emit(state.week, "user", "autosub_set", on=True)
    keep = {p for _, p in state.lineups[user] if p}
    for other in [p for p in state.rosters[user] if p not in keep and snap.players[p].pos in slot_positions(slot)]:
        state.out[other] = 2  # nobody left to step in
    lineup, header = counts(snap, state)
    assert pid in lineup and header >= before + 1


def test_a_backup_quarterback_who_will_not_play_is_never_promised_as_the_sub():
    """A game where a healthy quarterback behind the one who plays sits (world_v 1+): the page says what the week then does."""

    from modules.sim import game_view as view

    snap, state, em = new(3, 1, world_v=1)
    user = user_of(snap)
    ev = Evaluator(snap, state)
    row = next(i for i, (slot, pid) in enumerate(state.lineups[user]) if slot == "QB" and pid)
    qb = state.lineups[user][row][1]
    sits = next(p for p in pool_by_pos(snap)["QB"] if p != qb and ev.status(p, 1) == "healthy" and ev.sits_behind(p, 1))
    for tid in snap.tids:
        state.rosters[tid] = [p for p in state.rosters[tid] if p != sits]
    state.rosters[user] = [p for p in state.rosters[user] if snap.players[p].pos != "QB" or p == qb] + [sits]
    state.manual_lineup_week = 1
    hurt(em, state, qb, 3)
    body = view.lineup_view(snap, state, 3)
    assert body["slots"][row]["sub"] is None and qb in [w["player_id"] for w in body["warnings"]]
    _recap, _subs, swaps = play(em, snap, state, 3)
    assert not [r for r in swaps.get(user) or [] if r[1] == qb]
