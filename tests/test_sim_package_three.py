"""Fantasy Sim realism package 3 (player-model-11): the quarterback's third receiver, running-back breakouts, and the hidden outcome still hidden."""

from __future__ import annotations

import json

import numpy as np

from modules.sim import game_scoring, player_model, player_model_v10, team_roles as tr
from modules.sim.game_types import new_game_flags
from tests import test_sim_game_engine as eng
from tests.test_sim_game_model_versions import V10_ID, V11_ID
from tests.test_sim_package_two import _play_weeks, _scratch_cover, _start


def test_v11_is_the_default_of_a_fresh_game_and_v10_is_its_frozen_predecessor():
    assert game_scoring.default_model().model_id == V11_ID and player_model.MODEL_VERSION == "player-model-11"
    assert game_scoring.get_model(V10_ID)._m is player_model_v10 and player_model_v10.MODEL_VERSION == "player-model-10"
    assert game_scoring.get_model(V11_ID).role_scheme == "lead2" and game_scoring.get_model(V10_ID).role_scheme == "lead"
    assert "status_v" in new_game_flags() and game_scoring.get_model(V11_ID).game_day


def test_no_public_answer_carries_the_hidden_outcome_in_a_v11_game():
    """Same rule as player-model-10: a listed player who plays and one who is scratched have the same public row before kickoff, and the model's new shared
    normals (catches, script, efficiency) are read only by the scoring step."""

    snap, state, seed = _start(V11_ID)
    assert snap.scoring_model == V11_ID
    played_rows, scratched_rows = [], []
    for week, listed, truth, blob in _play_weeks(snap, state, seed, 16):
        for pid, row in listed.items():
            assert row["status"] == "healthy" and row["out_weeks"] == 0 and row["game_day"] in ("questionable", "doubtful")
            assert not any(k in row for k in ("scratch", "scratched", "hidden", "truth", "plays", "will_play", "active", "inactive", "team_shock"))
            (scratched_rows if truth[pid] else played_rows).append(row)
        assert "team_shock" not in blob and "shock" not in blob.lower()
    assert scratched_rows and played_rows
    assert {tuple(sorted(r)) for r in scratched_rows} == {tuple(sorted(r)) for r in played_rows}


def test_a_v11_game_day_event_has_labels_only_and_a_late_scratch_is_covered():
    snap, state, seed = _start(V11_ID)
    em = eng.Emitter(state, snap)
    eng.advance(em, snap, state, seed)
    events = [e for e in em.events if e["type"] == "game_day"]
    assert events and all(set(e["payload"]) == {"labels"} for e in events)
    assert sum(_scratch_cover(s, V11_ID) for s in (5, 6, 7, 8)) > 0


def test_a_view_of_week_one_reads_no_shared_normal_and_no_outcome():
    """The hidden expected points and every shown projection come from the plain mapping: the week's shared normals (volume, yardage, touchdowns, script,
    efficiency, catches) are only handed to the scoring draw."""

    snap, state, seed = _start(V11_ID)
    from modules.sim import game_engine as ge

    session = ge.session_for(snap, seed)
    pid = next(p for p in snap.pids if snap.players[p].pos == "WR" and snap.players[p].nfl_team)
    plain = session._mapping(pid)
    assert not any(k.startswith("team_shock") for k in plain)
    week_map = session._week_mapping(pid, 3)
    assert {"team_shock", "team_shock_yd", "team_shock_td", "team_shock_g", "team_shock_eff", "team_shock_cmp"} <= set(week_map) or session._rank(pid) > 4


def test_slot_shocks_have_six_channels_and_a_unit_variance_quarterback():
    assert player_model.N_CHANNELS == 6
    n = 4000
    qb, slots = [], {k: [] for k in player_model.SLOT_NAMES}
    for t in range(n):
        z = player_model.team_week_slot_shocks(7, f"T{t}", 5)
        assert all(len(v) == 6 for v in z.values())
        for k in slots:
            slots[k].append(z[k])
        qb.append(player_model.player_shock(7, f"T{t}", 5, "QB", 0))
    qb = np.array(qb)
    assert np.allclose(qb.std(axis=0), 1.0, atol=0.05), "the quarterback's normals keep unit variance in every channel"
    w = player_model.QB_SLOT_WEIGHT
    assert abs(sum(v * v for v in w.values()) - 1.0) < 1e-9
    assert w["WR3"] > 0.3, "the third receiver carries a real share of the passing day (v10 gave him 0.12)"
    assert w["RB1"] < w["TE1"] < w["WR2"] < w["WR1"] + 1e-9 and w["RB1"] < w["WR3"]
    for a, b in (("WR1", "WR2"), ("WR1", "WR3"), ("WR2", "WR3"), ("WR1", "TE1"), ("RB1", "WR1")):
        for c in range(6):
            x = [s[c] for s in slots[a]]; y = [s[c] for s in slots[b]]
            assert abs(float(np.corrcoef(x, y)[0, 1])) < 0.06, "receivers are independent of each other in every channel"


def _week_points(pos: str, ppg: float, team_shock, seed: int, week: int, pid: str) -> float:
    player = {"player_id": pid, "pos": pos, "age": 26.0, "team": "KC", "projection_mean_ppg": ppg, "is_rookie": False, "bye_week": 0}
    prof = player_model.draw_season_profile(player, player_model.profile_rng(seed, pid))
    keys = ("team_shock", "team_shock_yd", "team_shock_td", "team_shock_g", "team_shock_eff", "team_shock_cmp")
    mapping = {**player, **(dict(zip(keys, team_shock)) if team_shock else {})}
    prof = player_model.without_injuries(prof)
    return float(player_model.draw_week_points(mapping, prof, week, player_model.week_rng(seed, pid, week), None).points)


def test_the_quarterback_moves_with_his_third_receiver_and_receivers_do_not_move_together():
    n = 700
    rows = {k: [] for k in ("QB", "WR1", "WR2", "WR3", "TE1", "RB1")}
    specs = {"QB": ("QB", 19.0, 0), "WR1": ("WR", 17.0, 0), "WR2": ("WR", 14.0, 1), "WR3": ("WR", 10.5, 2), "TE1": ("TE", 9.0, 0), "RB1": ("RB", 14.0, 0)}
    for t in range(n):
        wk = 1 + t % 17
        for name, (pos, ppg, rank) in specs.items():
            sh = player_model.player_shock(11, f"T{t}", wk, pos, rank)
            rows[name].append(_week_points(pos, ppg, sh, 11 + t, wk, f"{name}-{t}"))
    r = {k: np.array(v) for k, v in rows.items()}
    c = lambda a, b: float(np.corrcoef(r[a], r[b])[0, 1])
    assert c("QB", "WR3") > 0.13, f"the third receiver moves with the quarterback (v10: 0.05, real 0.25), got {c('QB', 'WR3'):.3f}"
    assert c("QB", "WR1") > 0.18 and c("QB", "WR2") > 0.16 and c("QB", "TE1") > 0.12
    assert abs(c("WR1", "WR2")) < 0.08 and abs(c("WR1", "WR3")) < 0.08 and abs(c("WR2", "WR3")) < 0.08 and abs(c("WR1", "TE1")) < 0.08


def test_a_count_driven_by_the_shared_normal_keeps_its_marginal():
    """The new count draws (negative-binomial quantile, binomial quantile) are the same distributions as v10's own draws, only steered by a number the team shares."""

    rng = np.random.default_rng(3)
    u = rng.random(60000)
    for mean, cv in ((0.5, 0.45), (1.6, 0.05), (7.0, 0.3)):
        k = np.array([player_model._nb_quantile(mean, cv, float(x)) for x in u[:20000]])
        assert abs(k.mean() - mean) < 0.05 * max(mean, 1.0)
        var = mean + (cv * mean) ** 2 if cv >= 0.05 else mean
        assert abs(k.var() - var) < 0.15 * var + 0.05
    g = np.random.default_rng(1)
    k = np.array([player_model._binomial_c(g, 9, 0.6, 1.0, float(z)) for z in np.random.default_rng(2).standard_normal(20000)])
    assert abs(k.mean() - 5.4) < 0.08 and abs(k.var() - 9 * 0.6 * 0.4) < 0.2


def test_the_running_back_inherits_more_of_a_lead_back_who_is_out_than_in_v10_and_nobody_else_changes():
    order = [tr.Member("A", "RB", "KC", 15.0, order=1), tr.Member("B", "RB", "KC", 4.0, order=2), tr.Member("C", "RB", "KC", 2.0, order=3)]
    level = lambda p: {"A": 15.0, "B": 4.0, "C": 2.0}[p]  # (the inheritor's role never passes the lead back's own level: a 9-point back is capped at 6 in both schemes)
    out = lambda pid: pid != "A"
    r10 = tr.resolve_group_additive(order, out, level, "lead")["B"].add
    r11 = tr.resolve_group_additive(order, out, level, "lead2")["B"].add
    assert r11 > r10 and abs(r11 - 0.48 * 15.0) < 1e-6 and abs(r10 - 0.40 * 15.0) < 1e-6
    for pos in ("QB", "WR", "TE"):
        assert tr.LEAD2_ABSORB[pos] == tr.LEAD_ABSORB[pos]


def test_a_back_below_the_top_24_changes_role_like_a_depth_back_and_nobody_else_does():
    def rate(model, pos, ppg, rookie=False, n=600):
        total = 0
        for i in range(n):
            pl = {"player_id": f"p{i}", "pos": pos, "age": 25.0, "team": "KC", "projection_mean_ppg": ppg, "is_rookie": rookie, "bye_week": 0}
            total += len(model.draw_season_profile(pl, model.profile_rng(5, f"p{i}")).role_changes)
        return total / n

    assert rate(player_model, "RB", 9.5) > rate(player_model_v10, "RB", 9.5) + 0.2, "a back projected 9.5 points a game sees more job changes"
    assert abs(rate(player_model, "RB", 16.0) - rate(player_model_v10, "RB", 16.0)) < 0.15, "a top-12 back is untouched"
    assert abs(rate(player_model, "WR", 9.5) - rate(player_model_v10, "WR", 9.5)) < 0.15, "receivers already match the real breakouts"
    assert abs(rate(player_model, "RB", 9.5, rookie=True) - rate(player_model_v10, "RB", 9.5, rookie=True)) < 0.15, "a rookie back keeps his own first-year terms"


def test_a_v11_game_keeps_its_model_in_the_settings_and_a_v10_game_is_not_touched():
    snap, state, seed = _start(V11_ID)
    assert snap.scoring_model == V11_ID
    snap10, state10, seed10 = _start(V10_ID)
    assert snap10.scoring_model == V10_ID and game_scoring.get_model(snap10.scoring_model).role_scheme == "lead"
    assert json.loads(json.dumps(snap.settings.to_dict()))["status_v"] == 1


def test_a_daily_day_stored_under_player_model_10_keeps_playing_under_it_and_a_new_day_gets_model_11():
    """The day's definition stores the model id with the frozen snapshot: the day already stored before player-model-11 keeps its model for everybody who
    starts it later; a day built now gets the newest."""

    from tests.test_sim_daily import D_GAMES, DEFS, TAKEOVER_DAY, Rig, GameSnapshot

    rig = Rig()
    started = rig.start("a")
    snap_a = GameSnapshot.from_dict(next(r for r in rig.daily.tables[D_GAMES] if r["user_id"] == "a")["snapshot"])
    stored = rig.store.get_def(TAKEOVER_DAY)
    assert stored["snapshot"]["scoring_model"] == V11_ID, "a day built now plays under the newest model"
    assert started
    for row in rig.daily.tables[DEFS]:
        row["snapshot"]["scoring_model"] = V10_ID  # the same day, as it was stored before player-model-11
    assert rig.store.get_def(TAKEOVER_DAY)["snapshot"]["scoring_model"] == V10_ID
    later = rig.start("b")
    assert later
    game_b = next(r for r in rig.daily.tables[D_GAMES] if r["user_id"] == "b")
    assert game_b["snapshot"]["scoring_model"] == V10_ID
    assert game_scoring.get_model(game_b["snapshot"]["scoring_model"])._m is player_model_v10
    assert snap_a.scoring_model == V11_ID
