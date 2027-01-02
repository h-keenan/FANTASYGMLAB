"""Fantasy Sim realism package 2 (player-model-10): game-day status that never leaks the hidden outcome, receivers on one team, rookies by slot, the shared new-game flags."""

from __future__ import annotations

import json

import numpy as np

from modules.sim import game_engine as eng_mod
from modules.sim import game_scoring, player_model, player_model_v9
from modules.sim.game_eval import Evaluator
from modules.sim.game_types import AUTOSUB_VERSION, GameSettings, STATUS_VERSION, new_game_flags
from modules.sim.game_view import player_row
from tests import test_sim_game_engine as eng
from tests.test_sim_game_model_versions import V10_ID, V9_ID

FLAGS = {"user_slot": 4, "oneseason_v": 1, "autosub_v": 1, "credit_v": 1, "fill_v": 1, "steady_v": 1, "status_v": 1}


def _start(model_id: str = V10_ID, seed: int = 5, flags=None):
    snap = eng.build_snapshot(eng.ROWS, eng.BYES, eng.GameSettings.parse(flags or FLAGS), seed, scoring_model=model_id)
    state = eng.GameState(snap)
    em = eng.Emitter(state, snap)
    ctx = eng.DraftContext(snap, state)
    eng.run_ai_picks(ctx, em, seed)
    eng.auto_for_user(ctx, em, seed)
    eng.finish_draft(em, snap, state, seed)
    return snap, state, seed


def _play_weeks(snap, state, seed, weeks):
    """Advance week by week, yielding (week about to be played, the public rows of every listed player) BEFORE each kickoff."""

    session = eng_mod.session_for(snap, seed)
    while state.status != "complete" and state.week < weeks:
        week = max(state.week, 1)
        ev = Evaluator(snap, state)
        owners = state.owner_map()
        listed = {pid: player_row(snap, state, ev, pid, owners, week=week) for pid in state.gameday}
        truth = {pid: bool(session.truth_out(pid, week)) for pid in state.gameday}
        blob = json.dumps({"rows": listed, "out": state.out, "gameday": state.gameday}, sort_keys=True, default=str)
        yield week, listed, truth, blob
        em = eng.Emitter(state, snap)
        eng.advance(em, snap, state, seed)


def test_status_v_is_only_on_fresh_games_and_the_flag_round_trips():
    assert STATUS_VERSION == 1
    assert GameSettings.parse({}).status_v == 0, "a save without the flag plays as before"
    s = GameSettings.parse({"status_v": 1})
    assert GameSettings.from_dict(s.to_dict()).status_v == 1
    assert "status_v" not in GameSettings.parse({}).to_dict() or GameSettings.parse({}).to_dict()["status_v"] == 0


def test_v9_keeps_no_game_day_and_a_game_without_the_flag_has_none():
    snap, state, seed = _start(V9_ID)
    assert not state.gameday
    snap2, state2, seed2 = _start(V10_ID, flags={**FLAGS, "status_v": 0})
    for _ in _play_weeks(snap2, state2, seed2, 8):
        assert not state2.gameday


def test_no_public_answer_carries_the_hidden_outcome():
    """Before kickoff a Questionable player who will play and one who will be scratched are the same to everybody: same status, same keys, same projection rule.
    Nothing in the public rows, the out list or the listed labels tells the two apart."""

    snap, state, seed = _start()
    played_rows, scratched_rows = [], []
    for week, listed, truth, blob in _play_weeks(snap, state, seed, 16):
        for pid, row in listed.items():
            assert row["status"] == "healthy" and row["out_weeks"] == 0 and row["game_day"] in ("questionable", "doubtful")
            assert row.get("projection_note") is None and row["projection"] >= 0.0
            assert not any(k in row for k in ("scratch", "scratched", "hidden", "truth", "plays", "will_play", "active", "inactive"))
            (scratched_rows if truth[pid] else played_rows).append(row)
        for pid, label in state.gameday.items():
            assert label in ("questionable", "doubtful") and state.out.get(pid, 0) <= 0, "a listed player is not announced out"
    assert scratched_rows and played_rows, "a 16 week game lists players who play and players who do not"
    assert {tuple(sorted(r)) for r in scratched_rows} == {tuple(sorted(r)) for r in played_rows}, "the same keys for both"


def test_the_game_day_event_carries_labels_only():
    snap, state, seed = _start()
    em = eng.Emitter(state, snap)
    eng.advance(em, snap, state, seed)
    events = [e for e in em.events if e["type"] == "game_day"]
    assert events
    for e in events:
        assert set(e["payload"]) == {"labels"} and set(e["payload"]["labels"].values()) <= {"questionable", "doubtful"}


def test_a_late_scratch_is_covered_by_autosub_and_never_becomes_the_sub():
    covered = 0
    for seed in (5, 6, 7, 8):
        covered += _scratch_cover(seed)
        if covered:
            break
    assert covered > 0, "the test games have a late scratch among the user's starters"


def _scratch_cover(seed: int, model_id: str = V10_ID) -> int:
    snap, state, seed = _start(model_id, seed=seed)
    session = eng_mod.session_for(snap, seed)
    user = snap.user_team.tid
    covered = 0
    for _ in range(16):
        if state.status == "complete":
            break
        week = max(state.week, 1)
        starters = {pid for _, pid in state.lineups[user] if pid}
        scratched = {pid for pid in state.gameday if session.truth_out(pid, week) and pid in starters}
        em = eng.Emitter(state, snap)
        eng.advance(em, snap, state, seed)
        subs = [sw for e in em.events if e["type"] == "autosub" and e["payload"].get("team") == user and e["week"] == week for sw in e["payload"]["swaps"]]
        assert not any(sw[2] in state.gameday and session.truth_out(sw[2], week) for sw in subs), "a scratched player is never the sub"
        for pid in scratched:
            assert any(sw[1] == pid for sw in subs) or not any(p for p in state.rosters[user] if p not in starters), "a scratched starter is replaced while the bench has anybody"
            covered += 1
    return covered


def test_slot_shocks_tie_the_quarterback_to_his_receivers_not_the_receivers_to_each_other():
    n = 6000
    wr1, wr2, te, rb, qb = [], [], [], [], []
    for team in range(n):
        g = lambda pos, rank: (player_model.player_shock(1, f"T{team}", 3, pos, rank) or (0.0, 0.0, 0.0))[0]
        wr1.append(g("WR", 0)); wr2.append(g("WR", 1)); te.append(g("TE", 0)); rb.append(g("RB", 0)); qb.append(g("QB", 0))
    c = lambda a, b: float(np.corrcoef(a, b)[0, 1])
    assert abs(c(wr1, wr2)) < 0.05 and abs(c(wr1, te)) < 0.05 and abs(c(rb, wr1)) < 0.05
    assert c(qb, wr1) > 0.12 and c(qb, te) > 0.08 and c(qb, rb) > 0.0
    assert player_model.player_shock(1, "T1", 3, "WR", 3) in (None, {}), "the fourth receiver has no shared shock"
    assert not hasattr(player_model_v9, "player_shock")


def test_rookie_fit_is_a_v10_thing_and_keeps_the_real_order_of_slots():
    fit = player_model.ROOKIE_SLOT_FIT
    assert set(fit) == {"RB", "WR"} and all(len(v) == 3 for v in fit.values())
    assert fit["RB"][0] > fit["RB"][1] > 0 and fit["RB"][0] < 1.0, "a first-round back's year-one opportunity is cut toward the real one"
    assert getattr(game_scoring.get_model(V9_ID), "rookie_fit", None) is None
    assert game_scoring.get_model(V10_ID).rookie_fit == fit


def test_new_game_flags_are_one_list_with_named_exceptions():
    solo = new_game_flags()
    assert solo["status_v"] == STATUS_VERSION and solo["autosub_v"] == AUTOSUB_VERSION and {"fill_v", "credit_v", "steady_v", "dtrade_v", "oneseason_v"} <= set(solo)
    shared = new_game_flags(shared=True)
    assert {"oneseason_v", "autosub_v", "status_v"} <= set(shared) and "fill_v" not in shared and "steady_v" not in shared and "dtrade_v" not in shared
    assert new_game_flags(shared=True, live_draft=True)["dtrade_v"] and new_game_flags(shared=True, seats=True)["seat_reserve_v"] == 1
    real = new_game_flags(shared=True, real=True, seats=True)
    assert set(real) == {"oneseason_v", "seat_reserve_v"}, "a real NFL league gets no simulated-week flags"
    assert set(new_game_flags(shared=True)) <= set(solo)
