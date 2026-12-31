"""One seeding rule for the standings page and the playoff odds (modules.standings_order)."""

from __future__ import annotations

from unittest.mock import patch

import numpy as np

from modules import league_standings, playoff_simulator, standings_order


def _r(rid, div, w, l, t=0, pf=1000):
    return {
        "roster_id": str(rid),
        "settings": {
            "wins": w, "losses": l, "ties": t, "division": div, "fpts": pf, "fpts_decimal": 0,
            "fpts_against": 900, "fpts_against_decimal": 0,
        },
    }


def _league(**settings):
    base = {"playoff_teams": 4, "leg": 14, "playoff_week_start": 15}
    base.update(settings)
    return {"season": "2026", "status": "in_season", "settings": base}


def _bundle(rosters, league):
    return league_standings.build_league_standings_bundle(rosters=rosters, league=league)


def test_division_winners_are_seeded_above_better_wildcards():
    rosters = [_r(1, 1, 10, 4), _r(2, 1, 10, 4), _r(3, 1, 9, 5), _r(4, 1, 9, 5), _r(5, 1, 9, 5),
               _r(6, 2, 5, 9), _r(7, 2, 4, 10), _r(8, 2, 4, 10)]
    frame = _bundle(rosters, _league(divisions=2))["frame"].set_index("roster_id")
    # The weak division's best team (5-9) is a division winner, so it holds a seed over the 9-5 wildcards.
    assert frame.loc["6", "playoff_status"].startswith("Playoff seed")
    assert frame.loc["6", "standing_rank"] <= 4
    outside = frame[frame["standing_rank"] > 4]
    assert all(s in ("On the bubble", "Outside playoff line") for s in outside["playoff_status"])
    line = frame[frame["on_playoff_line"]]
    assert len(line) == 1 and int(line.iloc[0]["standing_rank"]) == 4


def test_league_without_divisions_orders_by_wins_then_points():
    rosters = [_r(1, None, 8, 6, pf=1500), _r(2, None, 8, 6, pf=1700), _r(3, None, 9, 5, pf=1000)]
    frame = _bundle(rosters, _league(playoff_teams=2))["frame"]
    assert frame["roster_id"].tolist() == ["3", "2", "1"]


def test_tie_rule_is_wins_then_points_in_standings_and_odds():
    rosters = [_r(1, None, 8, 6, 0, 1500), _r(2, None, 7, 5, 2, 1700), _r(3, None, 5, 9, 0, 1000)]
    frame = _bundle(rosters, _league(playoff_teams=1, leg=15))["frame"]
    assert frame["roster_id"].tolist()[0] == "1"
    res = playoff_simulator.simulate_playoff_odds(
        roster_ids=["1", "2", "3"], power_scores=[0, 0, 0], current_wins=[8, 7, 5], current_losses=[6, 5, 9],
        current_ties=[0, 2, 0], points_for=[1500, 1700, 1000], points_against=[900, 900, 900],
        team_names=["a", "b", "c"], completed_games=[], remaining_games=[], playoff_teams=1, n_trials=10,
        rng=np.random.default_rng(1),
    )
    odds = {k: v["playoff_probability"] for k, v in res["teams"].items()}
    assert odds["1"] == 100.0 and odds["2"] == 0.0


def test_standings_and_odds_agree_on_the_field_with_divisions():
    rosters = [_r(1, 1, 10, 4, pf=1100), _r(2, 1, 6, 8, pf=1000), _r(3, 1, 6, 8, pf=900),
               _r(4, 2, 9, 5, pf=1050), _r(5, 2, 9, 5, pf=1040), _r(6, 2, 3, 11, pf=800)]
    frame = _bundle(rosters, _league(playoff_teams=3, divisions=2))["frame"]
    in_standings = {r for r, s in zip(frame["roster_id"], frame["playoff_status"]) if s.startswith("Playoff seed")}
    ids = [str(i) for i in range(1, 7)]
    by_id = {r["roster_id"]: r["settings"] for r in rosters}
    res = playoff_simulator.simulate_playoff_odds(
        roster_ids=ids, power_scores=[0] * 6,
        current_wins=[by_id[i]["wins"] for i in ids], current_losses=[by_id[i]["losses"] for i in ids],
        current_ties=[0] * 6, points_for=[by_id[i]["fpts"] for i in ids], points_against=[900] * 6,
        team_names=[f"t{i}" for i in ids], completed_games=[], remaining_games=[], playoff_teams=3, n_trials=10,
        rng=np.random.default_rng(1), divisions=[by_id[i]["division"] for i in ids],
    )
    in_odds = {k for k, v in res["teams"].items() if v["playoff_probability"] == 100.0}
    assert in_standings == in_odds


def test_top_seeds_get_byes_in_a_six_team_field():
    rosters = [_r(i, None, 12 - i, i, pf=2000 - i) for i in range(1, 9)]
    frame = _bundle(rosters, _league(playoff_teams=6, playoff_type=0, playoff_round_type=0))["frame"]
    status = dict(zip(frame["standing_rank"], frame["playoff_status"]))
    assert status[1] == "Playoff seed #1, first-round bye"
    assert status[2] == "Playoff seed #2, first-round bye"
    assert status[3] == "Playoff seed #3"
    assert standings_order.byes_for(6) == 2 and standings_order.byes_for(4) == 0 and standings_order.byes_for(7) == 1


def test_finished_league_shows_the_real_bracket_field():
    rosters = [_r(1, None, 10, 4), _r(2, None, 9, 5), _r(3, None, 8, 6), _r(4, None, 7, 7), _r(5, None, 6, 8)]
    league = {**_league(playoff_teams=2), "status": "complete", "league_id": "123"}
    # The bracket really held rosters 1, 4 (not the top two by record).
    winners = [{"r": 1, "m": 1, "t1": 1, "t2": 4}]
    with patch("modules.sleeper.get_winners_bracket", return_value=winners):
        frame = _bundle(rosters, league)["frame"]
    seeds = dict(zip(frame["roster_id"], frame["standing_rank"]))
    assert {seeds["1"], seeds["4"]} == {1, 2}
    assert frame.set_index("roster_id").loc["4", "playoff_status"].startswith("Playoff seed")
    assert frame.set_index("roster_id").loc["2", "playoff_status"] == "On the bubble"


def test_live_league_does_not_read_the_bracket():
    rosters = [_r(1, None, 10, 4), _r(2, None, 9, 5)]
    with patch("modules.sleeper.get_winners_bracket") as bracket:
        _bundle(rosters, {**_league(playoff_teams=1), "league_id": "123"})
    bracket.assert_not_called()


def test_guillotine_league_has_no_playoff_words_and_no_odds():
    rosters = [_r(1, None, 8, 6, pf=1500), _r(2, None, 9, 5, pf=1700), _r(3, None, 5, 9, pf=1000), _r(4, None, 4, 10, pf=900)]
    league = {**_league(playoff_teams=2), "name": "Sunday Guillotine"}
    bundle = _bundle(rosters, league)
    assert bundle["is_guillotine"] is True and bundle["playoff_teams"] is None
    frame = bundle["frame"]
    assert set(frame["playoff_status"]) == {""} and not frame["on_playoff_line"].any()
    # The same league without the guillotine name keeps its seeds.
    plain = _bundle(rosters, _league(playoff_teams=2))
    assert plain["is_guillotine"] is False and plain["frame"]["playoff_status"].str.startswith("Playoff seed").any()


def test_guillotine_league_odds_say_so(monkeypatch):
    rosters = [_r(1, None, 8, 6), _r(2, None, 9, 5)]
    league = {**_league(playoff_teams=1), "name": "Chopped League", "league_id": "9"}
    monkeypatch.setattr(playoff_simulator.sleeper, "get_league", lambda lid: league)
    monkeypatch.setattr(playoff_simulator.sleeper, "get_rosters", lambda lid: rosters)
    monkeypatch.setattr(playoff_simulator.sleeper, "get_league_roster_profiles", lambda lid: {})
    import pandas as pd

    monkeypatch.setattr(
        playoff_simulator.league_rankings, "build_league_rankings_frame_cached",
        lambda **k: pd.DataFrame([{"roster_id": "1", "power_score": 1.0, "team_name": "A"}, {"roster_id": "2", "power_score": 2.0, "team_name": "B"}]),
    )
    out = playoff_simulator.build_league_playoff_odds("9", players_db_path="unused")
    assert out["reason"] == "guillotine" and out["teams"] == []
