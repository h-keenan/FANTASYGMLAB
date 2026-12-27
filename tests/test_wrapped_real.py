from modules.wrapped_real import build_real_wrapped


def _week(a, b, c, d, bench=True):
    def row(rid, mid, pts):
        r = {"roster_id": rid, "matchup_id": mid, "points": pts, "starters": ["11", "12"] if rid == 1 else [], "players_points": None}
        if rid == 1 and bench:
            r["players_points"] = {"11": pts * 0.6, "12": pts * 0.4, "13": 22.0}
        return r

    return [row(1, 1, a), row(2, 1, b), row(3, 2, c), row(4, 2, d)]


LOOKUP = {"11": {"name": "Jalen Pruitt", "position": "WR", "team": "CIN"}, "13": {"name": "Eli Vasquez", "position": "WR", "team": "NYJ"}}
PROFILES = {"2": {"team_name": "Harbor Hawks"}, "3": {"team_name": "Summit Wolves"}}


def _deck(weeks, partial=False):
    return build_real_wrapped(weeks, 1, season="2026", team_name="Lake City Comets", profiles=PROFILES, lookup=LOOKUP, partial=partial)


def test_real_deck_cards_and_nothing_invented():
    deck = _deck([_week(100, 90, 80, 70), _week(60, 90, 80, 70), _week(120, 90, 80, 70), _week(0, 0, 0, 0)])
    ids = [c["id"] for c in deck["cards"]]
    assert ids == ["intro", "mvp", "weeks", "rival", "close", "luck", "journey"]
    assert deck["kind"] == "real" and not any(c["locked"] or c["pro"] for c in deck["cards"])
    intro = deck["cards"][0]["data"]
    assert intro["record"] == "2-1" and intro["weeks"] == 3
    assert intro["points_for"] == 280.0 and intro["teams"] == 4
    mvp = deck["cards"][1]["data"]
    assert mvp["player"]["name"] == "Jalen Pruitt" and mvp["over_proj"] is None
    assert deck["cards"][2]["data"]["worst"]["opponent"] == "Harbor Hawks"


def test_partial_flag_and_too_early():
    assert _deck([_week(100, 90, 80, 70), _week(60, 90, 80, 70)], partial=True)["partial"] is True
    assert _deck([_week(100, 90, 80, 70)])["cards"] == []


def test_no_per_player_points_drops_close_and_mvp():
    ids = [c["id"] for c in _deck([_week(100, 90, 80, 70, bench=False), _week(60, 90, 80, 70, bench=False)])["cards"]]
    assert "mvp" not in ids and "close" not in ids and "luck" in ids


def test_weeks_series_and_rival_come_from_played_games_only():
    deck = _deck([_week(100, 90, 80, 70), _week(60, 90, 80, 70), _week(120, 90, 80, 70), _week(0, 0, 0, 0)])
    cards = {c["id"]: c["data"] for c in deck["cards"]}
    assert cards["weeks"]["series"] == [{"week": 1, "pts": 100.0}, {"week": 2, "pts": 60.0}, {"week": 3, "pts": 120.0}]
    rival = cards["rival"]
    assert rival["opponent"] == "Harbor Hawks" and rival["meetings"] == 3
    assert (rival["wins"], rival["losses"]) == (2, 1)
    assert rival["my_pts"] == 280.0 and rival["their_pts"] == 270.0
    assert rival["closest_win"] == {"week": 1, "margin": 10.0} and rival["closest_loss"] == {"week": 2, "margin": 30.0}


def _bench_week(my_pts, opp_pts, starters, players_points):
    return [
        {"roster_id": 1, "matchup_id": 1, "points": my_pts, "starters": starters, "players_points": players_points},
        {"roster_id": 2, "matchup_id": 1, "points": opp_pts, "starters": [], "players_points": None},
    ]


BENCH_LOOKUP = {
    "11": {"name": "Jalen Pruitt", "position": "WR", "team": "CIN"}, "12": {"name": "Dan Okafor", "position": "WR", "team": "SEA"},
    "13": {"name": "Eli Vasquez", "position": "WR", "team": "NYJ"}, "14": {"name": "Gus Hale", "position": "QB", "team": "BUF"},
}


def _bench_deck(weeks, lookup=BENCH_LOOKUP, positions=("QB", "WR", "WR", "BN", "BN")):
    return build_real_wrapped(weeks, 1, season="2026", team_name="Lake City Comets", profiles={}, lookup=lookup, partial=False, roster_positions=list(positions))


def test_real_bench_card_uses_league_slots_and_counts_a_cost_win():
    weeks = [
        _bench_week(50.0, 55.0, ["14", "11", "12"], {"14": 20.0, "11": 20.0, "12": 10.0, "13": 25.0}),  # 25 sat while 10 started: lost by 5, left 15
        _bench_week(60.0, 40.0, ["14", "11", "12"], {"14": 20.0, "11": 20.0, "12": 20.0, "13": 5.0}),  # perfect lineup
    ]
    deck = _bench_deck(weeks)
    card = next(c for c in deck["cards"] if c["id"] == "bench")
    d = card["data"]
    assert d["left_total"] == 15.0 and d["weeks"] == 2 and d["per_week"] == 7.5
    assert d["cost_wins"] == 1 and d["cost_weeks"] == [1]
    assert d["started_pct"] == round(100 * 110 / 125)
    assert d["miss"]["week"] == 1 and d["miss"]["pts"] == 25.0 and d["miss"]["player"]["name"] == "Eli Vasquez"
    assert d["your_points"] == 110.0 and d["best_possible"] == 125.0
    assert [(m["week"], m["pts"], m["slot"], m["player"]["name"]) for m in d["top_misses"]] == [(1, 25.0, "WR", "Eli Vasquez")]
    assert d["week_rows"] == [{"week": 1, "pts": 50.0, "best": 65.0, "left": 15.0}, {"week": 2, "pts": 60.0, "best": 60.0, "left": 0.0}]
    assert not card["pro"] and not card["locked"]


def test_real_bench_card_hidden_without_slots_positions_or_loss():
    weeks = [
        _bench_week(50.0, 55.0, ["14", "11", "12"], {"14": 20.0, "11": 20.0, "12": 10.0, "13": 25.0}),
        _bench_week(60.0, 40.0, ["14", "11", "12"], {"14": 20.0, "11": 20.0, "12": 20.0, "13": 5.0}),
    ]
    assert "bench" not in [c["id"] for c in build_real_wrapped(weeks, 1, season="2026", team_name="T", profiles={}, lookup=BENCH_LOOKUP, partial=False)["cards"]]
    unknown = {k: v for k, v in BENCH_LOOKUP.items() if k != "13"}  # a scoring player with no known position: those weeks are skipped, not guessed
    assert "bench" not in [c["id"] for c in _bench_deck(weeks, lookup=unknown)["cards"]]
    perfect = [_bench_week(60.0, 40.0, ["14", "11", "12"], {"14": 20.0, "11": 20.0, "12": 20.0, "13": 5.0})] * 2
    assert "bench" not in [c["id"] for c in _bench_deck(perfect)["cards"]]
