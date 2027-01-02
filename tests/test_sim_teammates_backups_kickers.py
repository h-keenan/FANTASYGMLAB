"""player-model-9: teammates move together, a backup inherits the lead role, kickers and injuries near real.

Model-level tests (no engine), the shock plumbing through the game's scoring session, and the "lead" role scheme. The frozen
player-model-8 is the reference for everything that must not change."""

from __future__ import annotations

from types import SimpleNamespace

import numpy as np

from modules.sim import game_scoring, player_model as pm, player_model_v8 as v8, player_model_v9 as pm9
from modules.sim import team_roles as tr
from modules.sim.game_engine import ScoringSession
from modules.sim.game_setup import build_snapshot
from modules.sim.game_types import GameSettings
from tests.test_sim_game_engine import BYES, ROWS

V8_ID = "player_model-player-model-8"
V9_ID = "player_model-player-model-9"


def _player(pid, pos, proj, age=26.0, team="KC"):
    return {"player_id": pid, "pos": pos, "age": age, "team": team, "projection_mean_ppg": proj, "is_rookie": False, "bye_week": 0}


def _healthy_profile(mod, pl, seed=1):
    return mod.without_injuries(mod.draw_season_profile(pl, mod.profile_rng(seed, pl["player_id"])))


# ------------------------------------------------------------------ the shock


def test_the_team_shock_is_one_set_of_numbers_per_seed_team_and_week():
    a = pm.team_week_shocks(7, "KC", 3)
    assert a == pm.team_week_shocks(7, "KC", 3) and len(a) == 3
    assert a[0] == pm.team_week_shock(7, "KC", 3)  # the first is the scalar shock
    assert a != pm.team_week_shocks(7, "KC", 4) and a != pm.team_week_shocks(7, "BUF", 3) and a != pm.team_week_shocks(8, "KC", 3)
    z = np.array([pm.team_week_shocks(9, f"T{i}", w) for i in range(60) for w in range(1, 18)])
    assert abs(z.mean()) < 0.06 and np.all(np.abs(z.std(axis=0) - 1.0) < 0.06)  # three standard normals
    assert np.all(np.abs(np.corrcoef(z.T) - np.eye(3)) < 0.1)  # independent of each other


def test_the_engine_hands_every_player_of_a_team_the_same_shock_and_the_ai_never_sees_it():
    settings = GameSettings.parse({"user_slot": 4})
    snap = build_snapshot(ROWS, BYES, settings, 11, scoring_model=V9_ID)
    session = ScoringSession(snap, 11, game_scoring.get_model(V9_ID))
    by_team: dict[str, list[str]] = {}
    for pid, p in snap.players.items():
        by_team.setdefault(p.nfl_team, []).append(pid)
    team = next(t for t, ps in by_team.items() if t and len(ps) >= 2)
    other = next(t for t in by_team if t and t != team)
    a, b = (session._week_mapping(p, 5) for p in by_team[team][:2])
    c = session._week_mapping(by_team[other][0], 5)
    keys = ("team_shock", "team_shock_yd", "team_shock_td")
    assert all(k in a for k in keys) and [a[k] for k in keys] == [b[k] for k in keys] and [a[k] for k in keys] != [c[k] for k in keys]
    assert [a[k] for k in keys] == list(pm.team_week_shocks(11, team, 5))
    assert [a[k] for k in keys] != [session._week_mapping(by_team[team][0], 6)[k] for k in keys]
    # hidden outcome: the mapping AI evaluation and the season profile read has no shock, and the expected points do not move with it
    plain = session._mapping(by_team[team][0])
    assert not any(k in plain for k in keys)
    prof = session.profile(by_team[team][0])
    mod = game_scoring.get_model(V9_ID)._m
    assert mod.expected_week_points(plain, prof, 5) == mod.expected_week_points(a, prof, 5)


def test_a_v8_game_gets_no_shock():
    snap = build_snapshot(ROWS, BYES, GameSettings.parse({"user_slot": 4}), 11, scoring_model=V8_ID)
    session = ScoringSession(snap, 11, game_scoring.get_model(V8_ID))
    pid = next(p for p, pl in snap.players.items() if pl.nfl_team)
    assert "team_shock" not in session._week_mapping(pid, 5)
    assert game_scoring.get_model(V8_ID).team_shock is False and game_scoring.get_model(V9_ID).team_shock is True


def _draw(mod, pos, proj, n, shock, seed=3):
    """n player-seasons x 14 weeks for one position, one shared team per season (shock = draw one per team-week)."""

    pts = []
    for i in range(n):
        pl = _player(f"{pos}{i}", pos, proj)
        prof = _healthy_profile(mod, pl, seed)
        row = []
        for w in range(1, 15):
            q = dict(pl)
            if shock:
                q["team_shock"], q["team_shock_yd"], q["team_shock_td"] = mod.team_week_shocks(seed + i, "KC", w)
            row.append(mod.draw_week_points(q, prof, w, mod.week_rng(seed, pl["player_id"], w), {}).points)
        pts.append(row)
    return np.array(pts)


def test_a_shock_moves_teammates_together_without_changing_a_players_own_spread():
    """The player-model-9 shock (one shared normal per team-week; frozen in player_model_v9). player-model-10 ties receivers through slots: tests/test_sim_package2.py."""

    n = 220
    qb_s, wr_s = _draw(pm9, "QB", 20.0, n, True), _draw(pm9, "WR", 16.0, n, True)
    qb_0, wr_0 = _draw(pm9, "QB", 20.0, n, False), _draw(pm9, "WR", 16.0, n, False)
    # own marginal: mean and spread of one player's weeks stay within a few percent
    for a, b in ((qb_s, qb_0), (wr_s, wr_0)):
        assert abs(a.mean() / b.mean() - 1.0) < 0.04 and abs(a.std() / b.std() - 1.0) < 0.06
        assert abs(np.percentile(a, 99) / np.percentile(b, 99) - 1.0) < 0.07
    # the teammates' weeks now move together (real 2021-25 QB1-WR1 about .30), and do not without the shock
    r = lambda x, y: float(np.mean([np.corrcoef(x[i] - x[i].mean(), y[i] - y[i].mean())[0, 1] for i in range(n)]))  # noqa: E731
    assert 0.18 < r(qb_s, wr_s) < 0.45
    assert abs(r(qb_0, wr_0)) < 0.08


def test_without_a_shock_a_skill_player_draws_exactly_what_v8_drew():
    for pos, proj in (("QB", 19.0), ("RB", 13.0), ("WR", 14.0), ("TE", 9.0)):
        pl = _player("x", pos, proj)
        prof = _healthy_profile(pm, pl)
        for w in (1, 4, 9, 14):
            a = pm.draw_week_points(pl, prof, w, pm.week_rng(5, "x", w), {})
            b = v8.draw_week_points(pl, prof, w, v8.week_rng(5, "x", w), {})
            assert a.points == b.points and dict(a.stats) == dict(b.stats)


def test_a_shocked_week_still_respects_the_single_game_bounds():
    worst = 0.0
    for i in range(300):
        pl = _player(f"w{i}", "WR", 19.0)
        prof = _healthy_profile(pm9, pl)
        for w in range(1, 15):
            q = {**pl, "team_shock": 2.6, "team_shock_yd": 2.6, "team_shock_td": 2.6}
            worst = max(worst, pm9.draw_week_points(q, prof, w, pm9.week_rng(1, pl["player_id"], w), {}).points)
    assert worst < 62.0  # the real record for a receiver is 55.6 (test_sim_single_game_tail)


# ------------------------------------------------------------------ kickers and injuries


def test_kickers_have_real_duds_and_no_absurd_games():
    rs = np.random.default_rng(3)
    pts = []
    for i in range(500):
        pl = _player(f"k{i}", "K", float(np.clip(rs.normal(8.0, 0.95), 5.5, 10.5)), age=28.0)
        prof = _healthy_profile(pm, pl)
        pts += [pm.draw_week_points(pl, prof, w, pm.week_rng(3, pl["player_id"], w), {}).points for w in range(1, 15)]
    a = np.array(pts)
    # real 2021-25 kickers (1,813 games): mean 7.9, sd 4.6, 7.0 percent at one point or less, 25 percent under five, max 26
    assert 7.3 < a.mean() < 8.5 and 4.2 < a.std() < 5.1
    assert 0.05 < np.mean(a <= 1.0) < 0.10 and 0.20 < np.mean(a < 5.0) < 0.33
    assert np.mean(a >= 25.0) < 0.004 and a.max() <= 31.0


def test_a_kicker_keeps_his_job_all_season():
    for i in range(200):
        pl = _player(f"k{i}", "K", 8.0, age=28.0)
        assert not pm.draw_season_profile(pl, pm.profile_rng(2, pl["player_id"])).role_changes


def test_injuries_are_rarer_than_v8_and_as_long_and_the_return_is_gentle():
    def runs(mod, pos):
        r = p = 0
        for i in range(600):
            pl = _player(f"{pos}{i}", pos, 13.0, age=float(22 + i % 12))
            prof = mod.draw_season_profile(pl, mod.profile_rng(4, pl["player_id"]))
            reason, mask = prof.unavailable_reason, prof.games_available_mask
            r += sum(1 for k, x in enumerate(reason) if x == "injury" and (k == 0 or reason[k - 1] != "injury"))
            p += sum(mask)
        return 100.0 * r / p
    for pos, lo, hi in (("QB", 4.6, 7.4), ("RB", 4.4, 6.9), ("WR", 4.4, 6.9), ("TE", 4.4, 6.9)):
        new = runs(pm, pos)
        assert lo < new < hi and new < runs(v8, pos) - 0.3, (pos, new)
    pl = _player("r", "WR", 14.0)
    prof = _healthy_profile(pm, pl)
    from dataclasses import replace
    reason = list(prof.unavailable_reason)
    mask = list(prof.games_available_mask)
    for w in (4, 5):  # out in weeks 4 and 5: week 6 is the first game back, week 7 the second
        mask[w - 1], reason[w - 1] = False, "injury"
    hurt = replace(prof, games_available_mask=tuple(mask), unavailable_reason=tuple(reason))
    base = pm.expected_week_points(pl, prof, 6)
    first, second, third = (pm.expected_week_points(pl, hurt, w) / pm.expected_week_points(pl, prof, w) for w in (6, 7, 8))
    assert abs(first - pm.INSEASON.return_ramp) < 0.01 and abs(second - pm.INSEASON.return_ramp2) < 0.01 and abs(third - 1.0) < 1e-9 and base > 0


# ------------------------------------------------------------------ the lead role scheme


def M(pid, pos, mean, order):
    return tr.Member(pid=pid, pos=pos, team="PHI", mean=mean, market=0.0, order=order, starts_out=False)


def _avail(*down):
    return lambda pid: pid not in down


def _additive(ordered, down, scheme="lead"):
    return tr.resolve_group_additive(ordered, _avail(*down), lambda pid: next(m.mean for m in ordered if m.pid == pid), scheme)


def test_the_second_back_takes_the_lead_role_and_nobody_else_moves():
    rbs = tr.depth_order([M(f"rb{i}", "RB", m, i) for i, m in enumerate((16.0, 10.0, 5.0, 3.0), 1)])
    slots = _additive(rbs, ("rb1",), scheme="")
    lead = _additive(rbs, ("rb1",))
    assert slots["rb2"].kind == "starter" and slots["rb3"].kind == "fill_in"  # player-model-3 to 8: the third back inherits a small share
    assert lead["rb1"].kind == "out" and lead["rb2"].kind == "fill_in" and lead["rb2"].covering == "rb1"
    assert [p for p, r in lead.items() if r.kind == "fill_in"] == ["rb2"]  # one clear inheritor
    # the next back sees a committee share (no role, no label), never more than the inheritor; everybody further down is unchanged
    assert lead["rb3"].kind == "bench" and 0.0 < lead["rb3"].add <= lead["rb2"].add and lead["rb3"].covering == ""
    assert lead["rb4"] == tr.Role("bench")
    level = 10.0 * lead["rb2"].mult + lead["rb2"].add
    assert 10.0 < level <= 16.0 + 1e-9  # a real uplift, never above the starter he replaces


def test_a_backup_never_projects_above_the_starter_he_replaces():
    for pos, means in (("RB", (16.0, 15.0, 5.0)), ("WR", (20.0, 19.5, 12.0, 4.0)), ("TE", (12.0, 11.0)), ("QB", (22.0, 21.0, 8.0))):
        g = tr.depth_order([M(f"p{i}", pos, m, i) for i, m in enumerate(means, 1)])
        roles = _additive(g, ("p1",))
        inheritor = next(p for p, r in roles.items() if r.kind == "fill_in")
        own = dict((f"p{i}", m) for i, m in enumerate(means, 1))[inheritor]
        assert roles[inheritor].mult * own + roles[inheritor].add <= means[0] + 1e-9, pos


def test_two_vacated_starters_get_two_inheritors_and_a_returning_starter_restores_the_chart():
    wrs = tr.depth_order([M(f"wr{i}", "WR", m, i) for i, m in enumerate((15.0, 13.0, 11.0, 6.0, 3.0, 1.0), 1)])
    roles = _additive(wrs, ("wr1", "wr2"))
    assert {p for p, r in roles.items() if r.kind == "fill_in"} == {"wr3", "wr4"}
    assert roles["wr3"].covering == "wr1" and roles["wr4"].covering == "wr2"
    assert all(r.kind in ("starter", "bench") for p, r in _additive(wrs, ()).items())
    assert _additive(wrs, ("wr3",))["wr4"].covering == "wr3"  # a slot-3 starter out: the next man up


def test_qb_lead_role_keeps_the_bench_qb_rule():
    qbs = tr.depth_order([M("a", "QB", 20.0, 1), M("b", "QB", 12.0, 2), M("c", "QB", 8.0, 3)])
    roles = _additive(qbs, ("a",))
    assert roles["b"].kind == "fill_in" and roles["c"].kind == "backup"
    assert roles["b"].mult == tr.BACKUP_QB_SHARE and roles["b"].add <= 20.0 - tr.BACKUP_QB_SHARE * 12.0 + 1e-9


def test_week_one_roles_follow_the_scheme_of_the_model():
    assert game_scoring.get_model(V9_ID).role_scheme == "lead" and game_scoring.get_model(V8_ID).role_scheme == ""
    players = {
        f"rb{i}": SimpleNamespace(pos="RB", nfl_team="PHI", extra={"depth_chart_order": i}, mean=m, market=0.0, injury_weeks=(1 if i == 1 else 0))
        for i, m in enumerate((16.0, 10.0, 5.0), 1)
    }
    lead, old = tr.week_one_roles(players, scheme="lead"), tr.week_one_roles(players)
    assert lead["rb2"].kind == "fill_in" and old["rb2"].kind == "starter" and old["rb3"].kind == "fill_in"


def test_what_the_ai_and_the_user_see_is_what_the_engine_plays_when_the_lead_back_is_out():
    from modules.sim.game_eval import Evaluator
    from modules.sim.game_state import GameState

    snap = build_snapshot(ROWS, BYES, GameSettings.parse({"user_slot": 4}), 11, scoring_model=V9_ID)
    state = GameState(snap)
    book = Evaluator(snap, state).book
    assert book is not None and book.scheme == "lead"
    key = next(k for k, ms in book.groups.items() if k[1] == "RB" and len(ms) >= 2)
    lead, second = book.groups[key][0].pid, book.groups[key][1].pid
    healthy = Evaluator(snap, state)
    week = state.week or 1
    own = healthy.week_mean(second, week)
    state.out[lead] = 3
    ev = Evaluator(snap, state)
    role = ev.role(second, week)
    assert role is not None and role.kind == "fill_in" and role.covering == lead
    info = ev.role_info(second, week)
    assert info and info["label"].startswith("Filling in for") and info["covering"] == lead  # the explanation the player pages show stays true
    boosted = ev.week_mean(second, week)
    assert boosted > own and boosted <= ev.level(lead) + 1e-9  # a real uplift, never above the starter he replaces
    # the engine hands the model exactly the role the projection used
    scale, add = ev.role_param(second, week)
    f = ev.matchup(second, week)  # the opponent-defense factor (defense_v) scales the role, the rest is the role itself
    assert (scale, add) == (role.mult * f, role.add * f)
