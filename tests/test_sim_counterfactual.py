"""Decisions that mattered: what YOUR team would have done without a move, everybody else's season as it happened.

The old answer replayed the whole league without the move, so other teams' trades, waivers and lineups changed too and that luck was
credited to the move (and one replay cost as much as playing the season). These tests pin the new meaning and that nothing replays.
"""

from __future__ import annotations

import json

import pytest

from modules.sim import game_actions as act
from modules.sim import game_api, game_counterfactual as cf, game_result, game_scoring
from modules.sim.game_counterfactual import MADE_PLAYOFFS, WeekTape, alt_lineup, bracket_label, record_tape, without_move
from modules.sim.game_draft import DraftContext, auto_for_user, run_ai_picks
from modules.sim.game_engine import advance, finish_draft
from modules.sim.game_eval import Evaluator
from modules.sim.game_setup import build_snapshot
from modules.sim.game_state import Emitter, GameState
from modules.sim.game_types import GameError, GameSettings
from modules.sim.lineup import _eligible_positions
from modules.sim.synthetic import build_synthetic_pool
from tests.test_sim_game_api import advance as api_advance, finish_draft as api_finish_draft, hdr, make_app, new_game

ROWS, BYES = build_synthetic_pool(7)
OLD_KEYS = {"season_value", "wins", "points_per_game", "playoff_result_with", "playoff_result_without"}


def play_season(seed, max_claims=6, slot=4):
    """A season under the current default rules in which the user claims a free agent every other week (up to ``max_claims``)."""

    snap = build_snapshot(ROWS, BYES, GameSettings.parse({"user_slot": slot}), seed, scoring_model=game_scoring.default_model().model_id)
    state = GameState(snap)
    em = Emitter(state, snap)
    ctx = DraftContext(snap, state)
    run_ai_picks(ctx, em, seed)
    auto_for_user(ctx, em, seed)
    finish_draft(em, snap, state, seed)
    user = snap.user_team.tid
    claims = 0
    while state.status != "complete":
        if state.status == "in_season" and claims < max_claims and state.week % 2 == 1:
            ev = Evaluator(snap, state)
            fa = max(state.free_agents(snap), key=ev.ros_mean)
            drop = min((p for p in state.rosters[user] if snap.players[p].pos not in ("K", "DEF", "QB")), key=ev.ros_mean, default=None)
            try:
                act.queue_claim(em, fa, drop, None)
                claims += 1
            except (ValueError, GameError):
                pass
        advance(em, snap, state, seed)
    return snap, state, em


@pytest.fixture(scope="module")
def played():
    return play_season(5)


# ----------------------------------------------------------------- no replay


def test_build_result_replays_nothing_and_does_bounded_work(played, monkeypatch):
    snap, state, em = played
    calls = {"tape": 0, "events": 0, "lineups": 0}

    def no_replay(*a, **k):
        raise AssertionError("the decisions must not replay the league")

    real_tape, real_apply, real_alt = cf.record_tape, cf.apply_event, cf.alt_lineup

    def counted_tape(*a, **k):
        calls["tape"] += 1
        return real_tape(*a, **k)

    def counted_apply(*a, **k):
        calls["events"] += 1
        return real_apply(*a, **k)

    def counted_alt(*a, **k):
        calls["lineups"] += 1
        return real_alt(*a, **k)

    monkeypatch.setattr(game_result, "replay_game", no_replay)
    monkeypatch.setattr(cf, "record_tape", counted_tape)
    monkeypatch.setattr(game_result, "record_tape", counted_tape)
    monkeypatch.setattr(cf, "apply_event", counted_apply)
    monkeypatch.setattr(cf, "alt_lineup", counted_alt)
    result = game_result.build_result(snap, 5, em.events, state)
    moves = sum(1 for e in em.events if e["type"] == "waiver_result" and e["payload"]["ok"] and e["payload"]["team"] == snap.user_team.tid)
    moves += sum(1 for e in em.events if e["type"] == "trade" and e["actor"] == "user")
    assert moves >= 3 and result["decisions_version"] == game_result.DECISIONS_VERSION
    assert not hasattr(cf, "replay_game")
    # One pass over the log, and at most one alternative lineup per move per week: the work cannot grow with a replay.
    assert calls["tape"] == 1
    assert calls["events"] == len(em.events)
    assert calls["lineups"] <= moves * len(state.history)


# ------------------------------------------------------------- the playoffs


def test_the_bracket_replay_reproduces_every_real_playoff_result(played):
    snap, state, em = played
    assert state.playoff and snap.settings.playoff_weeks >= 2
    tape = record_tape(snap, em.events, state, set(), 999)
    seeds = list(state.playoff["seeds"])
    total = snap.settings.playoff_weeks
    for tid in seeds:
        assert bracket_label(snap, tape, seeds, tid, {}, total) == state.playoff["results"][tid], tid


def test_the_bracket_says_only_made_the_playoffs_when_the_users_lineup_is_unknown(played):
    snap, state, em = played
    tape = record_tape(snap, em.events, state, set(), 999)
    seeds = list(state.playoff["seeds"])
    loser = next(t for t in seeds if state.playoff["results"][t] == "lost_round_1")
    # he was really alive for one round only: if he wins it with a big score, his next lineup is not a real one
    weeks = {snap.settings.regular_weeks + 1: 10_000.0}
    assert bracket_label(snap, tape, seeds, loser, weeks, 1) == MADE_PLAYOFFS
    assert bracket_label(snap, tape, seeds, loser, {}, 1) == "lost_round_1"


def test_a_move_that_changes_nothing_is_not_listed(played):
    snap, state, em = played
    user = snap.user_team.tid
    tape = record_tape(snap, em.events, state, set(), 1)
    started = {pid for rec in tape.weeks.values() for _, pid in rec.lineup if pid}
    benched = sorted({pid for rec in tape.weeks.values() for pid in rec.roster} - started)
    assert benched and user
    assert without_move(snap, state, tape, 1, {benched[0]}, set()) is None


def test_removing_a_starter_recomputes_wins_from_the_real_opponent_scores(played):
    snap, state, em = played
    user = snap.user_team.tid
    tape = record_tape(snap, em.events, state, set(), 1)
    star = max((p for rec in tape.weeks.values() for _, p in rec.lineup if p), key=lambda p: sum(x or 0.0 for x in state.points[p]))
    change = without_move(snap, state, tape, 1, {star}, set())
    assert change is not None
    # the wins the move made are exactly the games whose result flipped, against the opponents' real scores
    if not change["ties"]:
        assert change["wins"] == sum(f["delta"] for f in change["flips"])
    assert abs(change["wins"] + 0.5 * change["ties"]) <= len(change["flips"])
    assert change["pf"] > 0 and user


# --------------------------------------------------------- the lineup rule


def _lineup(snap, pool):
    """A full starting lineup out of ``pool`` ({pid: proj}), best projected first into each slot."""

    taken: set[str] = set()
    rows = []
    for slot in snap.settings.slots:
        ok = _eligible_positions(slot)
        pick = next((p for p in sorted(pool, key=lambda p: (-pool[p], p)) if p not in taken and snap.players[p].pos in ok), None)
        rows.append((slot, pick))
        if pick:
            taken.add(pick)
    return rows


def _by_pos(snap, pos, n):
    return [p for p in sorted(snap.players) if snap.players[p].pos == pos][:n]


def _tape(snap, lineup, roster, proj, status=None):
    return WeekTape(lineup=lineup, roster=list(roster), proj=dict(proj), status={p: (status or {}).get(p, "healthy") for p in proj})


def test_without_a_move_the_open_spot_is_filled_by_the_projection_not_the_points(played):
    snap, _, _ = played
    rbs = _by_pos(snap, "RB", 6)
    others = [p for pos in ("QB", "WR", "TE", "K", "DEF") for p in _by_pos(snap, pos, 4)]
    proj = {p: 5.0 for p in others}
    proj.update({rbs[0]: 15.0, rbs[1]: 14.0, rbs[2]: 13.0, rbs[3]: 6.0, rbs[4]: 4.0})  # rbs[3] is the pickup who started
    lineup = _lineup(snap, {**proj, rbs[3]: 99.0})
    rec = _tape(snap, lineup, [p for p in proj if p != rbs[4]] + [rbs[4]], proj)
    out = alt_lineup(snap, rec, {rbs[3]}, set())
    # two bench backs: the one projected 13 goes in (not the one projected 4), and nothing else about the lineup moves
    assert [p for _, p in out] == [rbs[2] if p == rbs[3] else p for _, p in lineup]


def test_a_returned_player_who_would_have_started_takes_the_weakest_spot_he_can_fill(played):
    snap, _, _ = played
    rbs = _by_pos(snap, "RB", 5)
    others = [p for pos in ("QB", "WR", "TE", "K", "DEF") for p in _by_pos(snap, pos, 4)]
    proj = {p: 5.0 for p in others}
    proj.update({rbs[0]: 15.0, rbs[1]: 14.0, rbs[2]: 13.0, rbs[3]: 8.0})
    lineup = _lineup(snap, proj)
    roster = [p for p in proj if p != rbs[4]]
    strong = {**proj, rbs[4]: 20.0}  # sent away, would have been the best back
    out = alt_lineup(snap, _tape(snap, lineup, roster, strong), set(), {rbs[4]})
    assert rbs[4] in [p for _, p in out]
    weak = {**proj, rbs[4]: 1.0}  # sent away, not worth starting
    assert alt_lineup(snap, _tape(snap, lineup, roster, weak), set(), {rbs[4]}) == [(s, p) for s, p in lineup]


def test_a_returned_player_who_is_hurt_or_on_a_bye_does_not_start_and_nothing_changes(played):
    snap, _, _ = played
    rbs = _by_pos(snap, "RB", 4)
    others = [p for pos in ("QB", "WR", "TE", "K", "DEF") for p in _by_pos(snap, pos, 4)]
    proj = {p: 5.0 for p in others}
    proj.update({rbs[0]: 15.0, rbs[1]: 14.0, rbs[2]: 13.0, rbs[3]: 30.0})
    lineup = _lineup(snap, {**proj, rbs[3]: 0.0})
    roster = [p for p in proj if p != rbs[3]]
    for state_of in ("out", "bye"):
        rec = _tape(snap, lineup, roster, proj, {rbs[3]: state_of})
        assert alt_lineup(snap, rec, set(), {rbs[3]}) == [(s, p) for s, p in lineup]


def test_a_returned_player_picked_up_by_another_team_is_still_treated_as_the_users(played):
    snap, _, _ = played
    rbs = _by_pos(snap, "RB", 4)
    others = [p for pos in ("QB", "WR", "TE", "K", "DEF") for p in _by_pos(snap, pos, 4)]
    proj = {p: 5.0 for p in others}
    proj.update({rbs[0]: 15.0, rbs[1]: 14.0, rbs[2]: 13.0, rbs[3]: 25.0})
    lineup = _lineup(snap, {**proj, rbs[3]: 0.0})
    rec = _tape(snap, lineup, [p for p in proj if p != rbs[3]], proj)  # rbs[3] is on nobody's roster list of the user's
    assert rbs[3] in [p for _, p in alt_lineup(snap, rec, set(), {rbs[3]})]


# ----------------------------------------------------------------- the text


def _impact(**kw):
    base = {"season_value": 0.0, "wins": 0, "ties": 0, "points_per_game": 0.0, "playoff_result_with": "missed", "playoff_result_without": "missed",
            "seed_with": None, "seed_without": None, "flipped_weeks": []}
    return {**base, **kw}


def test_the_text_leaves_out_every_part_that_is_zero():
    text = game_result._impact_text(_impact(wins=2, points_per_game=0.02))
    assert text == " (+2 wins)." and "points per game" not in text and "0.0" not in text
    assert game_result._impact_text(_impact(points_per_game=-1.34)) == " (-1.3 points per game)."
    both = game_result._impact_text(_impact(wins=-1, points_per_game=-2.5, flipped_weeks=[{"week": 6, "delta": -1}]))
    assert both == " (-1 win, -2.5 points per game). It cost you Week 6."


def test_a_flipped_close_game_names_the_week_when_the_points_barely_moved():
    text = game_result._impact_text(_impact(wins=1, points_per_game=0.1, flipped_weeks=[{"week": 6, "delta": 1}]))
    assert text == " (+1 win, +0.1 points per game). It won you Week 6."
    two = game_result._impact_text(_impact(wins=2, flipped_weeks=[{"week": 4, "delta": 1}, {"week": 9, "delta": 1}]))
    assert two == " (+2 wins). It won you Weeks 4 and 9."


def test_the_playoff_part_says_only_what_is_known():
    miss = game_result._impact_text(_impact(wins=2, playoff_result_with="semifinal", playoff_result_without="missed"))
    assert miss.endswith("Without it you would have missed the playoffs.")
    unknown = game_result._impact_text(_impact(wins=2, playoff_result_with="semifinal", playoff_result_without=MADE_PLAYOFFS))
    assert "playoffs" not in unknown  # he made them either way and the depth without it is not known
    made = game_result._impact_text(_impact(wins=-1, playoff_result_with="missed", playoff_result_without=MADE_PLAYOFFS))
    assert made.endswith("Without it you would have made the playoffs.")
    assert game_result._moved(_impact(playoff_result_with="semifinal", playoff_result_without="missed"))
    assert not game_result._moved(_impact(playoff_result_with="semifinal", playoff_result_without=MADE_PLAYOFFS))
    assert not game_result._moved(_impact(points_per_game=0.04))


def test_every_listed_decision_changed_something_and_reads_sensibly(played):
    snap, state, em = played
    decisions = game_result.evaluate_decisions(snap, em.events, state)
    for d in decisions:
        i = d["impact"]
        assert OLD_KEYS <= set(i) and game_result._moved(i)
        assert "+0 " not in d["detail"] and "0.0 points" not in d["detail"] and " 0 wins" not in d["detail"] and "vs " not in d["detail"]
        assert d["detail"].startswith(("That pickup", "That deal")) and d["detail"].count("(") <= 1
        if i["wins"]:
            assert i["flipped_weeks"] or i["ties"]  # a win never appears without a game that changed
    json.dumps(decisions, allow_nan=False)


# --------------------------------------------------- the stored results


def _complete_game(client):
    gid = new_game(client)["game"]["id"]
    api_finish_draft(client, gid)
    for _ in range(20):
        if api_advance(client, gid)["game"]["status"] == "complete":
            return gid
    raise AssertionError("game did not complete")


def test_an_old_stored_result_gets_new_decisions_and_keeps_its_grade():
    client, backend, _ = make_app()
    gid = _complete_game(client)
    first = client.get(f"/v1/sim/games/{gid}/result", headers=hdr()).json()["result"]
    assert first["decisions_version"] == game_result.DECISIONS_VERSION
    old = {k: v for k, v in first.items() if k != "decisions_version"}
    old["decisions_that_mattered"] = [{"kind": "waiver", "title": "old", "detail": "old", "impact": {"season_value": 9.0}}]
    backend.tables["sim_games"][0]["result"] = old
    again = client.get(f"/v1/sim/games/{gid}/result", headers=hdr()).json()
    result = again["result"]
    assert result["decisions_version"] == game_result.DECISIONS_VERSION
    assert [d["title"] for d in result["decisions_that_mattered"]] == [d["title"] for d in first["decisions_that_mattered"]]
    assert result["grade"] == first["grade"] and again["game"]["grade_letter"] == first["grade"]["letter"]
    stored = backend.tables["sim_games"][0]
    assert stored["result"]["decisions_version"] == game_result.DECISIONS_VERSION and stored["grade_letter"] == first["grade"]["letter"]


def test_a_failed_decisions_backfill_serves_the_stored_result(monkeypatch):
    client, backend, _ = make_app()
    gid = _complete_game(client)
    first = client.get(f"/v1/sim/games/{gid}/result", headers=hdr()).json()["result"]
    old = {k: v for k, v in first.items() if k != "decisions_version"}
    old["decisions_that_mattered"] = [{"kind": "waiver", "title": "old", "detail": "old", "impact": {"season_value": 1.0}}]
    backend.tables["sim_games"][0]["result"] = old

    def boom(*a, **k):
        raise RuntimeError("nope")

    monkeypatch.setattr(game_api, "all_decisions", boom)
    body = client.get(f"/v1/sim/games/{gid}/result", headers=hdr()).json()
    assert body["result"]["decisions_that_mattered"] == old["decisions_that_mattered"] and "decisions_version" not in body["result"]
    assert body["result"]["grade"] == first["grade"]


def test_play_round_is_the_one_bracket_rule():
    from modules.sim.game_engine import play_round

    seeds = ["a", "b", "c", "d"]
    games, nxt, out = play_round(["a", "d", "b", "c"], {"a": 90.0, "d": 90.0, "b": 80.0, "c": 95.5}, seeds, 1, 3)
    assert nxt == ["a", "c"] and out == {"d": "lost_round_1", "b": "lost_round_1"}  # a tie goes to the better seed
    assert [g["winner"] for g in games] == ["a", "c"]
    _, nxt, out = play_round(["a", None, "b", "c"], {"a": 1.0, "b": 2.0, "c": 3.0}, seeds, 2, 3)  # a bye moves on without a game
    assert nxt == ["a", "c"] and out == {"b": "semifinal"}
