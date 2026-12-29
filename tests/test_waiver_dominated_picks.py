"""Waivers: a Priority Add is never a player another free agent beats on both value and production, and a depth-chart
"backup to your hurt player" link only counts when the hurt player was a lineup starter.

Found on a real league: a contender's top adds were a 32-year-old backup QB behind a benched, injured QB, while a free QB
worth three times the value and nearly twice the points per game sat on the same wire.
"""

from __future__ import annotations

import pandas as pd

from modules import waivers_logic

SCORE = "dynasty_score"


def _fa(pid, pos, team, value, ppg, age=26, **extra):
    row = {
        "player_id": pid, "name": f"Name {pid}", "position": pos, "team": team, "age": age, SCORE: value, "ppg": ppg,
        "status": "Active", "injury_status": "", "opportunity_label": "Strong Opportunity", "overall_rating": 60,
        "stale_free_agent": False, "injury_replacement_fit": False, "games_played": 12,
    }
    row.update(extra)
    return row


def _mine(pid, pos, team, value, ppg, status="Active", injury=""):
    return {
        "player_id": pid, "name": f"Mine {pid}", "position": pos, "team": team, SCORE: value, "ppg": ppg,
        "status": status, "injury_status": injury, "overall_rating": 80,
    }


def _model(*, lost=(), pos="QB", tier="secondary", wire=(), stash=None):
    entry = {
        "position": pos, "tier": tier, "injured_starters": list(lost), "ir_starters": [], "wire_verdict": "none",
        "wire": [{"player_id": pid, "ppw": ppw} for pid, ppw in wire], "stash": stash,
    }
    return {"positions": [entry], "outsized_adds": []}


def _rank(fas, mine, model, **kw):
    return waivers_logic.rank_priority_add_candidates(
        pd.DataFrame(fas), score_field=SCORE, needed_positions=[], league_settings={}, roster_df=pd.DataFrame(mine),
        needs_model=model, max_items=6, **kw,
    )


def test_backup_to_a_benched_hurt_player_is_not_a_need():
    # The hurt QB sits on the bench behind a healthy starter: the lineup model lists no lost starter at QB.
    mine = [_mine("S", "QB", "AAA", 4000, 20.0), _mine("H", "QB", "BBB", 3000, 15.0, status="Out", injury="Out")]
    fas = [_fa("B1", "QB", "BBB", 900, 6.0, age=32)]
    ranked = _rank(fas, mine, _model(lost=()))
    assert ranked.empty or not bool(ranked.iloc[0]["priority_need_fit"])
    assert ranked.empty or ranked.iloc[0]["injury_cover_for"] == ""


def test_backup_to_a_lost_starter_is_a_need_and_keeps_the_link():
    mine = [_mine("H", "QB", "BBB", 4000, 18.0, status="Out", injury="Out")]
    mine[0]["name"] = "Hurt Starter"
    fas = [_fa("B1", "QB", "BBB", 900, 6.0)]
    ranked = _rank(fas, mine, _model(lost=("Hurt Starter",)))
    assert list(ranked["player_id"]) == ["B1"]
    assert bool(ranked.iloc[0]["priority_need_fit"]) and ranked.iloc[0]["injury_cover_for"] == "Hurt Starter"


def test_backup_beaten_on_value_and_production_does_not_fill_the_hole():
    mine = [_mine("H", "QB", "BBB", 4000, 18.0, status="Out", injury="Out")]
    mine[0]["name"] = "Hurt Starter"
    fas = [_fa("B1", "QB", "BBB", 900, 6.0), _fa("BEST", "QB", "CCC", 2900, 13.0)]
    ranked = _rank(fas, mine, _model(lost=("Hurt Starter",)))
    assert "B1" not in set(ranked["player_id"])
    assert ranked[ranked["player_id"] == "BEST"].empty or ranked.iloc[0]["player_id"] == "BEST"


def _elite_ids(*fas):
    mine = [_mine("S", "WR", "AAA", 4000, 15.0)]
    return set(_rank(list(fas), mine, _model(pos="WR", tier="covered"))["player_id"])


def test_elite_value_without_production_or_youth_is_not_elite():
    assert _elite_ids(_fa("OLD", "WR", "BBB", 2800, 3.8, age=32, overall_rating=75)) == set()


def test_elite_value_is_kept_for_a_young_player_or_a_producing_veteran():
    assert _elite_ids(_fa("YNG", "WR", "CCC", 2900, 3.8, age=23, overall_rating=75)) == {"YNG"}
    assert _elite_ids(_fa("PRO", "WR", "DDD", 2700, 10.0, age=32, overall_rating=75)) == {"PRO"}


def test_a_player_beaten_on_both_numbers_is_not_added_beside_his_better():
    mine = [_mine("S", "WR", "AAA", 4000, 15.0)]
    model = _model(pos="WR", tier="covered")
    best = _fa("BEST", "WR", "BBB", 3000, 12.0, overall_rating=80)
    worse = _fa("WORSE", "WR", "CCC", 2900, 9.0, overall_rating=80)
    ids = list(_rank([best, worse], mine, model)["player_id"])
    assert ids == ["BEST"]


def test_a_stash_beaten_on_both_numbers_goes_to_the_one_who_beats_him():
    mine = [_mine("S", "RB", "AAA", 4000, 15.0)]
    model = _model(pos="RB", tier="secondary", wire=(("LOW", 0.1),), stash=None)
    model["positions"][0]["wire_verdict"] = "marginal"
    low = _fa("LOW", "RB", "BBB", 2200, 9.0, age=29, overall_rating=60)
    high = _fa("HIGH", "RB", "CCC", 3200, 10.5, age=23, overall_rating=60)
    ranked = _rank([low, high], mine, model)
    stashed = ranked[ranked["priority_stash_for_need"]]
    assert list(stashed["player_id"]) == ["HIGH"]
    assert "LOW" not in set(ranked["player_id"])


def _kickers(n):
    return [_fa(f"K{i}", "K", f"T{i}", 5000 - i * 200, 8.0 - i * 0.1, age=30) for i in range(n)]


def test_one_open_kicker_slot_gets_one_kicker_need():
    mine = [_mine("S", "QB", "AAA", 4000, 15.0)]
    fas = [
        _fa("K0", "K", "T0", 5000, 8.0, age=30), _fa("K1", "K", "T1", 4900, 8.5, age=30), _fa("K2", "K", "T2", 3000, 8.8, age=30),
    ]
    ranked = waivers_logic.rank_priority_add_candidates(
        pd.DataFrame(fas), score_field=SCORE, needed_positions=[], league_settings={"k_count": 1}, roster_df=pd.DataFrame(mine),
        needs_model=_model(pos="QB", tier="covered"), max_items=6,
    )
    assert len(ranked[ranked["position"] == "K"]) == 1


def test_two_open_kicker_slots_get_two():
    mine = [_mine("S", "QB", "AAA", 4000, 15.0)]
    fas = [
        _fa("K0", "K", "T0", 5000, 8.0, age=30), _fa("K1", "K", "T1", 4900, 8.5, age=30), _fa("K2", "K", "T2", 3000, 8.8, age=30),
    ]
    ranked = waivers_logic.rank_priority_add_candidates(
        pd.DataFrame(fas), score_field=SCORE, needed_positions=[], league_settings={"k_count": 2}, roster_df=pd.DataFrame(mine),
        needs_model=_model(pos="QB", tier="covered"), max_items=6,
    )
    assert len(ranked[ranked["position"] == "K"]) == 2


def test_an_unavailable_free_agent_does_not_beat_a_healthy_one():
    mine = [_mine("S", "WR", "AAA", 4000, 15.0)]
    healthy = _fa("OK", "WR", "BBB", 2000, 7.0, age=25, overall_rating=80)
    hurt = _fa("IR", "WR", "CCC", 3000, 12.0, age=25, overall_rating=80, status="Active", injury_status="IR")
    ids = set(_rank([healthy, hurt], mine, _model(pos="WR", tier="covered"))["player_id"])
    assert "OK" in ids


def test_points_from_too_few_games_do_not_beat_a_season():
    mine = [_mine("S", "WR", "AAA", 4000, 15.0)]
    season = _fa("SEASON", "WR", "BBB", 2000, 7.0, age=25, overall_rating=80, games_played=14)
    one_game = _fa("ONE", "WR", "CCC", 3000, 25.0, age=25, overall_rating=80, games_played=1)
    ids = set(_rank([season, one_game], mine, _model(pos="WR", tier="covered"))["player_id"])
    assert "SEASON" in ids


def test_lost_starter_is_matched_by_id_not_by_a_shared_name():
    mine = [_mine("H1", "QB", "BBB", 4000, 18.0, status="Out", injury="Out")]
    mine[0]["name"] = "Same Name"
    model = _model(lost=("Same Name",))
    model["positions"][0]["injured_starter_ids"] = ["SOMEONE_ELSE"]
    fas = [_fa("B1", "QB", "BBB", 900, 6.0)]
    ranked = _rank(fas, mine, model)
    assert ranked.empty or not bool(ranked.iloc[0]["priority_need_fit"])


def test_a_top_free_agent_stays_on_the_board_when_another_already_fills_the_slot():
    # One open WR slot, two real answers, neither better on both numbers. The second is not a need any more, but he is still
    # one of the best free agents in the league: he stays, on his own value, below the need pick.
    mine = [_mine("H", "WR", "ZZZ", 4000, 15.0, status="Out", injury="Out")]
    mine[0]["name"] = "Hurt Starter"
    model = _model(pos="WR", tier="primary", lost=("Hurt Starter",), wire=(("A", 4.0), ("B", 3.5)))
    model["positions"][0].update({"wire_verdict": "helps", "starters": 1, "healthy_count": 0})
    fas = [_fa("A", "WR", "BBB", 3000, 13.0, overall_rating=80), _fa("B", "WR", "CCC", 3400, 12.0, overall_rating=80)]
    ranked = _rank(fas, mine, model)
    assert set(ranked["player_id"]) == {"A", "B"}
    assert int(ranked["priority_need_fit"].sum()) == 1
    second = ranked.iloc[1]
    assert not bool(second["priority_need_fit"]) and bool(second["priority_value_opportunity"])


def test_a_stash_among_near_equal_values_goes_to_the_higher_scorer():
    mine = [_mine("S", "TE", "AAA", 4000, 12.0)]
    model = _model(pos="TE", tier="secondary", wire=(("TOP", 0.0),), stash=None)
    model["positions"][0]["wire_verdict"] = "none"
    model["positions"][0]["stash"] = {"player_id": "TOP"}
    top = _fa("TOP", "TE", "BBB", 3541, 4.1, age=23, overall_rating=70)
    close = _fa("CLOSE", "TE", "CCC", 3513, 7.1, age=22, overall_rating=70)
    far = _fa("FAR", "TE", "DDD", 2500, 9.0, age=22, overall_rating=70)
    ranked = _rank([top, close, far], mine, model)
    assert list(ranked[ranked["priority_stash_for_need"]]["player_id"]) == ["CLOSE"]


def test_a_highly_rated_spare_kicker_is_not_elite_value():
    mine = [_mine("S", "QB", "AAA", 4000, 15.0)]
    fas = [_fa("K0", "K", "T0", 5000, 8.0, age=30, overall_rating=90), _fa("K1", "K", "T1", 4900, 8.5, age=30, overall_rating=90)]
    ranked = waivers_logic.rank_priority_add_candidates(
        pd.DataFrame(fas), score_field=SCORE, needed_positions=[], league_settings={"k_count": 1}, roster_df=pd.DataFrame(mine),
        needs_model=_model(pos="QB", tier="covered"), max_items=6,
    )
    assert len(ranked) == 1 and bool(ranked.iloc[0]["priority_need_fit"])
