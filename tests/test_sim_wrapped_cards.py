"""Season Wrapped deck: shape, Pro locks enforced server-side, partial decks, nothing invented."""

from __future__ import annotations

import json

import pytest

from modules.sim.game_wrapped import PRO_CARDS, build_wrapped
from tests.test_sim_wrapped_data import _play


@pytest.fixture(scope="module")
def played():
    return _play(1, 5)


def _fake_moves(snap, state):
    user = snap.user_team.tid
    mine = [p["pid"] for p in state.picks if p["team"] == user]
    other_t = next(t for t in snap.tids if t != user)
    theirs = [p["pid"] for p in state.picks if p["team"] == other_t]
    trade = {"type": "trade", "actor": "user", "week": 3, "payload": {"team_a": user, "team_b": other_t, "give": [mine[0]], "get": [theirs[0]]}}
    waiver = {"type": "waiver_result", "actor": "user", "week": 4, "payload": {"team": user, "ok": True, "add": theirs[1], "drop": mine[1]}}
    return [trade, waiver]


def test_full_deck_for_pro(played):
    snap, state, em = played
    deck = build_wrapped(snap, state, _fake_moves(snap, state), None, is_pro=True)
    json.dumps(deck, allow_nan=False)
    ids = [c["id"] for c in deck["cards"]]
    assert ids[0] == "intro" and ids[-1] == "persona"
    assert {"mvp", "weeks", "rival", "close", "luck", "journey", "grade", "trades", "waiver"} <= set(ids)
    assert not any(c["locked"] for c in deck["cards"])
    assert deck["partial"] is False


def test_free_viewer_gets_no_data_for_pro_cards(played):
    snap, state, em = played
    deck = build_wrapped(snap, state, _fake_moves(snap, state), None, is_pro=False)
    for c in deck["cards"]:
        if c["id"] in PRO_CARDS:
            assert c["pro"] and c["locked"] and c["data"] is None
        else:
            assert not c["locked"] and c["data"] is not None
    assert "persona" in [c["id"] for c in deck["cards"]]  # the personality card is free


def test_no_moves_means_no_trade_or_waiver_cards(played):
    snap, state, em = played
    ids = [c["id"] for c in build_wrapped(snap, state, [], None, is_pro=True)["cards"]]
    assert "trades" not in ids and "waiver" not in ids and "persona" in ids


def test_so_far_deck_is_partial_and_names_itself(played):
    snap, state, em = played
    import copy

    mid = copy.deepcopy(state)
    mid.status = "in_season"
    for k in [k for k in mid.recaps if int(k) > 6]:
        del mid.recaps[k]
    mid.history = [w for w in mid.history if w["week"] <= 6]
    deck = build_wrapped(snap, mid, [], None, is_pro=True)
    assert deck["partial"] is True
    grade = next(c for c in deck["cards"] if c["id"] == "grade")
    assert grade["eyebrow"] == "GRADE SO FAR"
    assert next(c for c in deck["cards"] if c["id"] == "intro")["data"]["weeks"] == 6


def test_too_early_has_no_cards(played):
    snap, state, em = played
    import copy

    early = copy.deepcopy(state)
    early.recaps = {}
    assert build_wrapped(snap, early, [], None, is_pro=True)["cards"] == []


def test_wrapped_endpoint_phases_and_pro_gate():
    from tests.test_sim_game_api import advance, finish_draft, hdr, make_app, new_game

    client, _, _ = make_app(pro=("pro",))
    gid = new_game(client, "pro", teams=8, user_slot=2)["game"]["id"]
    assert client.get(f"/v1/sim/games/{gid}/wrapped", headers=hdr("pro")).json().get("reason") == "wrong_phase"
    finish_draft(client, gid)
    for _ in range(4):
        advance(client, gid)
    body = client.get(f"/v1/sim/games/{gid}/wrapped", headers=hdr("pro")).json()
    assert body["wrapped"]["partial"] is True and body["wrapped"]["cards"][0]["id"] == "intro"


def _strip_player_objects(node):
    """Drop the player briefs (their full ``name`` is data the clients shorten); what is left is body copy."""
    if isinstance(node, dict):
        if "headshot_id" in node:
            return None
        return {k: _strip_player_objects(v) for k, v in node.items()}
    if isinstance(node, list):
        return [_strip_player_objects(v) for v in node]
    return node


def test_body_copy_never_carries_a_full_player_name(played):
    from modules.sim.game_wrapped import short_name

    snap, state, em = played
    deck = build_wrapped(snap, state, _fake_moves(snap, state), None, is_pro=True)
    persona = next(c for c in deck["cards"] if c["id"] == "persona")
    assert any("alone was worth" in line for line in persona["data"]["lines"])
    copy = json.dumps(_strip_player_objects(deck["cards"]))
    for p in snap.players.values():
        if " " in p.name:
            assert p.name not in copy, p.name
    assert short_name("Owen Tillery") == "O. Tillery"
    assert short_name("Marvin Harrison Jr.") == "M. Harrison Jr."


def test_deck_carries_points_for_week_series_and_rival(played):
    snap, state, em = played
    cards = {c["id"]: c["data"] for c in build_wrapped(snap, state, _fake_moves(snap, state), None, is_pro=True)["cards"]}
    assert cards["intro"]["points_for"] > 0 and cards["intro"]["teams"] == len(snap.tids)
    assert len(cards["weeks"]["series"]) == cards["intro"]["weeks"]
    rival = cards["rival"]
    assert rival["opponent"] and rival["meetings"] >= 1
    assert rival["wins"] + rival["losses"] + rival["ties"] == rival["meetings"]


# ---- extras: lineup calls (bench), playoff path, best move ----

@pytest.fixture(scope="module")
def playoff_runs():
    import dataclasses

    from modules.sim import game_scoring

    from tests import test_sim_game_engine as eng
    from tests import test_sim_wrapped_data as wd

    out = {}
    orig = wd._with_flag
    pin = pytest.MonkeyPatch()  # the seed-5 story (slot 9 champion, slot 10 out first) was found on player-model-8; a fresh game now gets model 9
    pin.setattr(game_scoring, "default_model", lambda: game_scoring.get_model("player_model-player-model-8"))
    try:
        for slot in (9, 10):  # seed 5: slot 9 wins the title, slot 10 loses its first playoff game
            def run(seed=5, slot=slot):
                snap0 = eng.make_snapshot(seed, user_slot=slot)
                return dataclasses.replace(snap0, settings=dataclasses.replace(snap0.settings, wrapped_v=1))

            wd._with_flag = lambda v, run=run: run
            out[slot] = wd._play(1, 5)
    finally:
        wd._with_flag = orig
        pin.undo()
    return out


def _card(deck, cid):
    return next((c for c in deck["cards"] if c["id"] == cid), None)


def test_bench_card_numbers_come_from_the_games(played):
    snap, state, em = played
    card = _card(build_wrapped(snap, state, [], None, is_pro=False), "bench")
    d = card["data"]
    assert not card["pro"] and not card["locked"]
    games = [g["your_game"] for k, rc in sorted(state.recaps.items(), key=lambda kv: int(kv[0])) if rc.get("kind") == "regular" and (g := rc) and g["your_game"]]
    left = sum(max(0.0, g["optimal_pts"] - g["your_pts"]) for g in games)
    assert d["left_total"] == pytest.approx(left, abs=0.06 * len(games)) and d["weeks"] == len(games)
    assert d["per_week"] == pytest.approx(d["left_total"] / d["weeks"], abs=0.06)
    assert 0 < d["started_pct"] <= 100 and d["cost_wins"] == len(d["cost_weeks"])
    assert d["miss"]["player"]["id"] and d["miss"]["pts"] > 0


def test_bench_card_hidden_when_nothing_was_left(played):
    import copy

    snap, state, em = played
    perfect = copy.deepcopy(state)
    for rc in perfect.recaps.values():
        g = rc.get("your_game")
        if g and "your_pts" in g:
            g["optimal_pts"] = g["your_pts"]
    assert _card(build_wrapped(snap, perfect, [], None, is_pro=True), "bench") is None


def test_playoff_path_for_a_champion_and_a_first_round_exit(playoff_runs):
    snap, state, _ = playoff_runs[9]
    card = _card(build_wrapped(snap, state, [], None, is_pro=False), "playoffs")
    d = card["data"]
    assert not card["pro"] and card["title"] == "Your road to the final" and card["sub"] == "Seed 5"
    assert d["outcome"] == "Won the title" and [r["round"] for r in d["rounds"]] == ["Quarterfinal", "Semifinal", "Final"]
    assert all(r["result"] == "win" and r["pts"] > r["opp_pts"] and r["opponent"] for r in d["rounds"])
    assert all(r["left_on_bench"] is None or r["left_on_bench"] >= 0.5 for r in d["rounds"])
    snap2, state2, _ = playoff_runs[10]
    d2 = _card(build_wrapped(snap2, state2, [], None, is_pro=False), "playoffs")
    assert d2["title"] == "Your playoff run" and d2["data"]["outcome"].startswith("Lost in the quarterfinal by ")
    assert [r["result"] for r in d2["data"]["rounds"]] == ["loss"]


def test_playoff_path_shows_a_bye_and_is_hidden_for_a_team_that_missed(played, playoff_runs):
    import copy

    snap, state, _ = playoff_runs[9]
    user = snap.user_team.tid
    bye = copy.deepcopy(state)
    first = next(w for w in bye.history if w["kind"] == "playoff")
    first["games"] = [g for g in first["games"] if user not in (g["home"], g["away"])]
    d = _card(build_wrapped(snap, bye, [], None, is_pro=True), "playoffs")["data"]
    assert d["bye"] is True and d["rounds"][0]["result"] == "bye" and d["rounds"][0]["pts"] is None
    s2, st2, _ = played  # this team missed the playoffs
    assert _card(build_wrapped(s2, st2, [], None, is_pro=True), "playoffs") is None


def _positive_moves(snap, state):
    from modules.sim.game_review import _sum_from

    user = snap.user_team.tid
    mine = [p["pid"] for p in state.picks if p["team"] == user]
    others = [p["pid"] for p in state.picks if p["team"] != user]
    best = max(others, key=lambda i: _sum_from(state.points, i, 4))
    worst = min(mine, key=lambda i: _sum_from(state.points, i, 4))
    other_t = next(p["team"] for p in state.picks if p["pid"] == best)
    swap = next(i for i in others if i != best and _sum_from(state.points, i, 3) < _sum_from(state.points, best, 3) and next(p["team"] for p in state.picks if p["pid"] == i) == other_t)
    waiver = {"type": "waiver_result", "actor": "user", "week": 4, "payload": {"team": user, "ok": True, "add": best, "drop": worst}}
    trade = {"type": "trade", "actor": "user", "week": 3, "payload": {"team_a": user, "team_b": other_t, "give": [worst], "get": [swap]}}
    return waiver, trade


def test_best_move_picks_the_biggest_gain_and_gates_only_trades(played):
    snap, state, _ = played
    waiver, trade = _positive_moves(snap, state)
    only_pickup = _card(build_wrapped(snap, state, [waiver], None, is_pro=False), "bestmove")
    assert only_pickup["data"]["type"] == "pickup" and only_pickup["data"]["net"] > 0 and not only_pickup["locked"]
    assert only_pickup["data"]["player"]["id"] == waiver["payload"]["add"] and only_pickup["data"]["runner_up"] is None
    both = build_wrapped(snap, state, [waiver, trade], None, is_pro=True)
    bm = _card(both, "bestmove")["data"]
    assert bm["type"] in ("trade", "pickup") and bm["runner_up"] and bm["runner_up"]["type"] != bm["type"]
    assert bm["net"] >= bm["runner_up"]["net"] > 0
    free = _card(build_wrapped(snap, state, [trade], None, is_pro=False), "bestmove")
    if free is not None:
        assert free["pro"] == (free["locked"]) and (free["data"] is None) == free["locked"]
        assert free["data"] is None or free["data"]["type"] == "pickup"


def test_best_move_hidden_without_a_move_that_gained_points(played):
    snap, state, _ = played
    assert _card(build_wrapped(snap, state, [], None, is_pro=True), "bestmove") is None
