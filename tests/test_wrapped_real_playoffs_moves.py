"""Season Wrapped for real leagues: the playoff path and the best move, from Sleeper-shaped bracket, matchup and transaction data."""

from __future__ import annotations

from modules.wrapped_real import build_real_wrapped
from modules.wrapped_real_moves import NONE_ADDED, NO_POINTS, UNREADABLE, best_move, short_name
from modules.wrapped_real_playoffs import NO_PLAYOFFS, NOT_STARTED, playoff_path, playoff_unavailable
from modules.wrapped_real_playoffs import UNREADABLE as BRACKET_UNREADABLE

PROFILES = {str(i): {"team_name": f"Team {i}"} for i in range(1, 9)}


def _week(pairs, over=None, bye=()):
    over = over or {}
    rows = []
    for mid, (a, b) in enumerate(pairs, start=1):
        for rid in (a, b):
            rows.append({"roster_id": rid, "matchup_id": mid, "points": float(over.get(rid, 100 - rid * 3)), "starters": [], "players_points": None})
    for rid in bye:
        rows.append({"roster_id": rid, "matchup_id": None, "points": 0.0, "starters": [], "players_points": None})
    return rows


def _season():
    reg = [_week([(1, 8), (2, 7), (3, 6), (4, 5)]) for _ in range(3)]
    wk4 = _week([(3, 6), (4, 5)], bye=(1, 2, 7, 8))
    wk5 = _week([(1, 4), (2, 3)], bye=(5, 6, 7, 8))
    wk6 = _week([(1, 2), (4, 3)], {1: 90, 2: 99, 3: 70, 4: 60}, bye=(5, 6, 7, 8))
    return reg + [wk4, wk5, wk6]


WINNERS = [
    {"r": 1, "m": 1, "t1": 3, "t2": 6, "w": 3, "l": 6}, {"r": 1, "m": 2, "t1": 4, "t2": 5, "w": 4, "l": 5},
    {"r": 2, "m": 3, "t1": 1, "t2": 4, "w": 1, "l": 4}, {"r": 2, "m": 4, "t1": 2, "t2": 3, "w": 2, "l": 3},
    {"r": 3, "m": 5, "t1": 1, "t2": 2, "w": 2, "l": 1, "p": 1}, {"r": 3, "m": 6, "t1": 4, "t2": 3, "w": 3, "l": 4, "p": 3},
]
SETTINGS = {"playoff_week_start": 4, "playoff_teams": 6}


def test_bye_seed_and_final_loss():
    d = playoff_path(_season(), 1, WINNERS, None, SETTINGS, PROFILES)
    assert d["seed"] == 1 and d["bye"] is True and d["complete"] is True
    assert [r["result"] for r in d["rounds"]] == ["bye", "win", "loss"]
    assert d["rounds"][1]["opponent"] == "Team 4" and d["rounds"][1]["week"] == 5
    assert d["rounds"][2]["pts"] == 90.0 and d["rounds"][2]["opp_pts"] == 99.0
    assert d["outcome"] == "Lost in the final by 9.0 and finished 2nd" and d["finish"] == 2
    assert all(k in d["rounds"][0] for k in ("week", "round", "result", "pts", "opp_pts", "opponent", "mvp", "left_on_bench"))


def test_champion_third_place_and_no_guessed_seed():
    champ = playoff_path(_season(), 2, WINNERS, None, SETTINGS, PROFILES)
    assert champ["outcome"] == "Won the title" and champ["bye"] is True
    third = playoff_path(_season(), 3, WINNERS, None, SETTINGS, PROFILES)
    assert [r["round"] for r in third["rounds"]] == ["Quarterfinal", "Semifinal", "Game for 3rd place"] and third["finish"] == 3
    odd = [_week([(1, 8), (2, 7), (3, 6), (4, 5)], {5: 200, 6: 200}) for _ in range(3)] + _season()[3:]
    assert playoff_path(odd, 1, WINNERS, None, SETTINGS, PROFILES)["seed"] is not None  # 5 and 6 still outrank 7 and 8
    swapped = [_week([(1, 8), (2, 7), (3, 6), (4, 5)], {7: 500, 8: 500}) for _ in range(3)] + _season()[3:]
    got = playoff_path(swapped, 1, WINNERS, None, SETTINGS, PROFILES)
    assert got["seed"] is None and "seed_note" in got


def test_unfinished_playoffs_and_missed_and_consolation():
    live = [dict(m) for m in WINNERS]
    live[4].update(w=None, l=None)
    live[5].update(w=None, l=None)
    d = playoff_path(_season()[:5], 1, live, None, SETTINGS, PROFILES)
    assert d["outcome"] == "Still alive" and d["rounds"][-1]["result"] == "pending"
    assert playoff_path(_season(), 7, WINNERS, None, SETTINGS, PROFILES) is None
    losers = [{"r": 1, "m": 1, "t1": 7, "t2": 8, "w": 7, "l": 8}]
    c = playoff_path(_season(), 7, WINNERS, losers, SETTINGS, PROFILES)
    assert c["outcome"] == "Missed the playoffs" and c["rounds"][0]["kind"] == "consolation" and c["rounds"][0]["result"] == "win"


def test_two_week_rounds_add_both_weeks():
    weeks = [_week([(1, 4), (2, 3)]) for _ in range(2)] + [_week([(1, 4), (2, 3)], {1: 50, 4: 40}) for _ in range(2)] + [_week([(1, 2)], {1: 70, 2: 60}) for _ in range(2)]
    bracket = [{"r": 1, "m": 1, "t1": 1, "t2": 4, "w": 1, "l": 4}, {"r": 1, "m": 2, "t1": 2, "t2": 3, "w": 2, "l": 3},
               {"r": 2, "m": 3, "t1": 1, "t2": 2, "w": 1, "l": 2, "p": 1}]
    d = playoff_path(weeks, 1, bracket, None, {"playoff_week_start": 3, "playoff_teams": 4}, PROFILES)
    first, final = d["rounds"][0], d["rounds"][1]
    assert first["weeks"] == [3, 4] and first["pts"] == 100.0 and first["opp_pts"] == 80.0
    assert final["weeks"] == [5, 6] and final["pts"] == 140.0 and d["outcome"] == "Won the title"


def test_no_score_when_sleeper_never_paired_them():
    weeks = _season()
    weeks[4] = _week([(1, 3), (2, 4)])  # not the bracket's pairing
    d = playoff_path(weeks, 1, WINNERS, None, SETTINGS, PROFILES)
    r = d["rounds"][1]
    assert r["result"] == "win" and r["pts"] is None and r["week"] is None


def test_unavailable_reasons_are_plain():
    assert playoff_unavailable([], {"playoff_teams": 0}, 17) == NO_PLAYOFFS
    assert playoff_unavailable(None, SETTINGS, 17) == BRACKET_UNREADABLE
    assert playoff_unavailable([], SETTINGS, 2) == NOT_STARTED
    assert playoff_unavailable(WINNERS, SETTINGS, 17) is None
    for text in (NO_PLAYOFFS, BRACKET_UNREADABLE, NOT_STARTED, UNREADABLE, NO_POINTS, NONE_ADDED):
        assert "—" not in text and "–" not in text


# ------------------------------------------------------------------ best move

LOOKUP = {"a": {"name": "Jalen Pruitt", "position": "WR", "team": "CIN"}, "b": {"name": "Eli Vasquez", "position": "WR", "team": "NYJ"},
          "c": {"name": "Marcus Ortega", "position": "RB", "team": "DAL"}, "d": {"name": "Dan Ames Jr.", "position": "TE", "team": "SEA"},
          "e": {"name": "Ray Holt", "position": "QB", "team": "BUF"}}


def _row(rid, starters, pts, players=None):
    return {"roster_id": rid, "matchup_id": 1, "points": sum(pts.get(s, 0) for s in starters), "starters": starters, "players_points": pts,
            "players": players or list(pts)}


def _weeks_for_moves():
    out = []
    for wk in range(1, 5):
        mine_starters = ["e"] + (["a"] if wk >= 2 else []) + (["c"] if wk >= 3 else []) + (["d"] if wk < 3 else [])
        pts = {"e": 18.0 if wk > 1 else 5.0, "b": 5.0, "d": 6.0}
        if wk >= 2:
            pts["a"] = 20.0
        if wk >= 3:
            pts["c"] = 15.0
        mine = _row(1, mine_starters, pts)
        other = _row(2, ["d"] if wk >= 3 else [], {"d": 10.0} if wk >= 3 else {"x": 1.0})
        out.append([mine, other])
    return out


TX = {
    1: [], 2: [{"type": "waiver", "status": "complete", "leg": 2, "roster_ids": [1], "adds": {"a": 1}, "drops": {"b": 1}}],
    3: [{"type": "trade", "status": "complete", "leg": 3, "roster_ids": [1, 2], "adds": {"c": 1, "d": 2}, "drops": {"c": 2, "d": 1}}],
    4: [{"type": "waiver", "status": "failed", "leg": 4, "roster_ids": [1], "adds": {"e": 1}, "drops": None}],
}


def test_best_move_is_chosen_by_points_added_and_explained():
    move, why = best_move(_weeks_for_moves(), 1, TX, LOOKUP)
    assert why is None and move["type"] == "pickup"
    assert move["week"] == 2 and move["points"] == 45.0 and move["weeks_started"] == [2, 3, 4]  # 3 starts x (20 - the 5 a WR left on the bench)
    assert move["baseline"] == 15.0 and move["player"]["name"] == "Jalen Pruitt" and move["complete"] is True
    assert "J. Pruitt" in move["reason"] and "Jalen" not in move["reason"] and "—" not in move["reason"]
    assert move["runner_up"]["type"] == "trade" and move["runner_up"]["net"] == 10.0  # got 30 in starts, sent a TE who scored 20 elsewhere
    assert "D. Ames Jr." in move["runner_up"]["reason"]


def test_best_move_degrades_without_breaking():
    partial = dict(TX)
    partial[3] = None
    move, _ = best_move(_weeks_for_moves(), 1, partial, LOOKUP)
    assert move["complete"] is False and move["incomplete_weeks"] == [3] and move["type"] == "pickup"
    assert best_move(_weeks_for_moves(), 1, {1: None, 2: None}, LOOKUP) == (None, UNREADABLE)
    blank = [[{"roster_id": 1, "matchup_id": 1, "points": 10.0, "starters": [], "players_points": None}] for _ in range(3)]
    assert best_move(blank, 1, TX, LOOKUP) == (None, NO_POINTS)


def test_bench_promotion_counts_as_a_start_not_a_pickup():
    weeks = []
    for wk in range(1, 5):
        pts = {"e": 25.0, "b": 4.0, "a": 9.0}
        starters = ["a"] if wk >= 2 else ["b"]
        weeks.append([_row(1, starters, pts, ["a", "b", "e"])])
    move, why = best_move(weeks, 1, {1: [], 2: []}, LOOKUP)
    assert why is None and move["type"] == "start" and move["player"]["id"] == "a" and move["week"] == 2


def test_deck_carries_both_cards_and_plain_gaps():
    weeks = _season()
    deck = build_real_wrapped(weeks, 1, season="2026", team_name="Team 1", profiles=PROFILES, lookup=LOOKUP, partial=False,
                              playoff_data={"winners": WINNERS, "losers": [], "settings": SETTINGS}, transactions=None)
    ids = [c["id"] for c in deck["cards"]]
    assert "playoffs" in ids and "bestmove" not in ids
    card = next(c for c in deck["cards"] if c["id"] == "playoffs")
    assert card["pro"] is False and card["locked"] is False and card["sub"] == "Seed 1, first-round bye"
    gap = build_real_wrapped(weeks, 7, season="2026", team_name="Team 7", profiles=PROFILES, lookup=LOOKUP, partial=False,
                             playoff_data={"winners": WINNERS, "losers": [], "settings": SETTINGS}, transactions={1: None})
    assert "playoffs" not in [c["id"] for c in gap["cards"]]
    assert gap["unavailable"]["playoffs"] == "Your team did not make the playoffs." and "bestmove" in gap["unavailable"]
    old = build_real_wrapped(weeks, 1, season="2026", team_name="Team 1", profiles=PROFILES, lookup=LOOKUP, partial=False)
    assert "unavailable" not in old and "playoffs" not in [c["id"] for c in old["cards"]]


def test_short_name_rules():
    assert short_name("Jalen Pruitt") == "J. Pruitt" and short_name("Dan Ames Jr.") == "D. Ames Jr." and short_name("") == "A player"


# ------------------------------------------------------- service request budget


def test_service_reads_are_bounded_isolated_and_skipped_for_imported_leagues(monkeypatch):
    from services import mobile_api_service as svc

    calls = {"winners": 0, "losers": 0, "tx": []}

    def winners(_lid):
        calls["winners"] += 1
        raise RuntimeError("bracket down")

    def tx(_lid, week):
        calls["tx"].append(week)
        if week == 2:
            raise RuntimeError("one week down")
        return []

    monkeypatch.setattr(svc.sleeper, "get_winners_bracket", winners)
    monkeypatch.setattr(svc.sleeper, "get_losers_bracket", lambda _l: calls.__setitem__("losers", calls["losers"] + 1))
    monkeypatch.setattr(svc.sleeper, "get_transactions_or_none", tx)
    league = {"settings": {"playoff_week_start": 15, "playoff_teams": 6}, "status": "in_season"}

    early = svc._wrapped_playoff_data("123", league, 5)  # playoffs not reached: no bracket request at all
    assert early["winners"] == [] and calls["winners"] == 0
    late = svc._wrapped_playoff_data("123", league, 17)  # a failing bracket never raises
    assert late["winners"] is None and calls["winners"] == 1 and calls["losers"] == 0
    assert svc._wrapped_playoff_data("espn:1:2026", league, 17) is None

    rows = [[{"roster_id": 1, "players_points": {"a": 1.0}}] for _ in range(30)]
    got = svc._wrapped_transactions("123", rows, 1, 30)
    assert sorted(got) == list(range(1, 19)) and got[2] is None and got[1] == []  # capped at 18 weeks, one failure isolated
    assert svc._wrapped_transactions("123", [[{"roster_id": 1, "players_points": None}]], 1, 1) is None  # no per-player points: no requests
    assert svc._wrapped_transactions("yahoo:9", rows, 1, 5) is None
