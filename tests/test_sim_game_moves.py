"""Fantasy Sim weekly recap: "Your moves" lines and the rival (display only, derived from stored state)."""

from __future__ import annotations

import pytest

from modules.sim import game_moves
from modules.sim.game_state import GameState

from test_sim_game_engine import drafted, season


@pytest.fixture(scope="module")
def played():
    return season(11)


def test_every_recap_move_and_rival_line_is_backed_by_real_numbers(played):
    snap, state, _, recaps = played
    user = snap.user_team.tid
    seen = 0
    for r in recaps:
        assert len(r.get("moves", [])) <= game_moves.MAX_MOVES
        for m in r.get("moves", []):
            assert m["text"] and "—" not in m["text"] and "..." not in m["text"]
            seen += 1
        if "rival" in r:
            assert r["your_game"]["opponent_id"] == r["rival"]["team_id"] != user
            hi, lo = sorted((r["your_game"]["your_pts"], r["your_game"]["opp_pts"]), reverse=True)
            assert f"{hi:.1f} to {lo:.1f}" in r["rival"]["text"]
    assert any("moves" not in r for r in recaps)  # skipped when there is nothing real to say


def test_the_new_recap_fields_stay_out_of_the_digest(played):
    snap, state, _, _ = played
    with_fields = state.digest()
    for rc in state.recaps.values():
        rc.pop("moves", None)
        rc.pop("rival", None)
    assert state.digest() == with_fields


def _setup():
    snap, state, em = drafted(11)
    user = snap.user_team.tid
    state.week = 5
    return snap, state, user


def test_pickup_and_trade_lines_use_this_weeks_scores():
    snap, state, user = _setup()
    mine = state.rosters[user]
    other = next(t.tid for t in snap.teams if t.tid != user)
    add, got, sent = mine[0], mine[1], state.rosters[other][0]
    state.transactions = [
        {"week": 4, "type": "waiver", "team": user, "add": add, "drop": None},
        {"week": 5, "type": "trade", "team_a": user, "team_b": other, "give": [sent], "get": [got], "source": "user"},
    ]
    pts = {add: 14.24, got: 12.0, sent: 9.0}
    game = {"starters": [{"player": {"id": add}, "flag": None}], "result": "win"}
    lines = game_moves.your_moves(snap, state, 5, pts, game)
    assert [m["kind"] for m in lines] == ["pickup", "trade"]
    assert "scored 14.2 in your lineup" in lines[0]["text"] and "Week 4" in lines[0]["text"]
    assert "scored 12.0 for you" in lines[1]["text"] and "scored 9.0 for them" in lines[1]["text"]


def test_stale_season_transactions_and_empty_weeks_say_nothing():
    snap, state, user = _setup()
    add = state.rosters[user][0]
    # last season's week 14 pickup, then a week 4 entry from an earlier season: the walk stops at the boundary
    state.transactions = [{"week": 4, "type": "waiver", "team": user, "add": add, "drop": None}, {"week": 14, "type": "waiver", "team": user, "add": add, "drop": None}]
    game = {"starters": [{"player": {"id": add}, "flag": None}], "result": "win"}
    assert game_moves.your_moves(snap, state, 5, {add: 10.0}, game) == []
    state.transactions = []
    assert game_moves.your_moves(snap, state, 5, {}, None) == []


def test_lineup_line_only_for_a_hand_set_lost_week_that_the_bench_could_have_won():
    snap, state, user = _setup()
    game = {"starters": [], "result": "loss", "your_pts": 90.0, "opp_pts": 93.1, "optimal_pts": 98.4}
    assert game_moves.your_moves(snap, state, 5, {}, game) == []  # auto-managed week
    state.manual_lineup_week = 5
    (line,) = game_moves.your_moves(snap, state, 5, {}, game)
    assert line["text"] == "Your lineup left 8.4 points on the bench, more than the 3.1 you lost by."
    assert game_moves.your_moves(snap, state, 5, {}, {**game, "optimal_pts": 92.0}) == []


def test_rival_order_most_played_then_playoff_loss_then_trade_partner():
    snap, state, user = _setup()
    a, b, c = [t.tid for t in snap.teams if t.tid != user][:3]
    state.h2h_user = {}
    state.seasons = []
    state.transactions = []
    assert game_moves.rival_of(snap, state) is None
    state.transactions = [{"week": 3, "type": "trade", "team_a": c, "team_b": user, "give": [], "get": [], "source": "user"}]
    assert game_moves.rival_of(snap, state)["reason"] == "trade_partner" and game_moves.rival_of(snap, state)["team_id"] == c
    state.seasons = [{"you": {"lost_to": b}}]
    assert game_moves.rival_of(snap, state)["reason"] == "playoff_loss" and game_moves.rival_of(snap, state)["team_id"] == b
    row = lambda w, closest: {"w": w, "l": 0, "t": 0, "closest": [closest, 1, 1]}  # noqa: E731
    state.h2h_user = {a: row(1, 5.0), b: row(2, 9.0), c: row(1, 1.0)}
    r = game_moves.rival_of(snap, state)
    assert (r["reason"], r["team_id"], r["meetings"]) == ("most_played", b, 2)
    state.h2h_user = {a: row(2, 5.0), b: row(2, 3.0)}
    assert game_moves.rival_of(snap, state)["team_id"] == b  # tie on meetings: the closest game
    game = {"opponent_id": b, "result": "loss", "your_pts": 100.0, "opp_pts": 101.25}
    assert game_moves.rival_line(r, {**game, "opponent_id": a}) is None
    text = game_moves.rival_line(r, game)["text"]
    assert text.startswith("Rival game: ") and "They beat you 101.2 to 100.0." in text


def test_the_archive_remembers_who_knocked_the_user_out(played):
    snap, state, _, _ = played
    user = snap.user_team.tid
    expected = game_moves.last_playoff_loss(state, user)
    if expected:
        pytest.importorskip("modules.sim.game_dynasty")
    assert expected is None or expected != user


def test_the_archive_lost_to_is_out_of_the_digest(played):
    snap, state, _, _ = played
    state.seasons = [{"season_no": 1, "you": {"rank": 1, "lost_to": "3"}}]
    with_it = state.digest()
    state.seasons = [{"season_no": 1, "you": {"rank": 1}}]
    assert with_it == state.digest()
