import pytest

from modules import league_value_settings, nfl_teams, season_clock, sports, trade_lineup_model


def test_default_is_nfl():
    assert sports.DEFAULT_SPORT == "nfl"
    assert sports.get_sport() is sports.NFL
    assert sports.get_sport("") is sports.NFL
    assert sports.get_sport(None) is sports.NFL
    assert sports.get_sport(" NFL ") is sports.NFL


def test_unknown_sport_raises():
    with pytest.raises(ValueError):
        sports.get_sport("mlb")


def test_nba_registered_but_disabled():
    assert sports.sport_ids() == ("nfl", "nba")
    assert sports.enabled_sport_ids() == ("nfl",)
    assert sports.get_sport("nba").enabled is False


def test_nfl_parity_with_owning_modules():
    n = sports.NFL
    assert n.positions == tuple(trade_lineup_model.SCORED_POSITIONS)
    assert n.regular_season_weeks == season_clock.REGULAR_SEASON_WEEKS == 18
    assert n.team_codes == nfl_teams.NFL_TEAM_CODES
    d = league_value_settings.DEFAULT_LEAGUE_VALUE_SETTINGS
    assert dict(n.roster_presets["default"]) == {
        "QB": d["qb_count"], "RB": d["rb_count"], "WR": d["wr_count"], "TE": d["te_count"], "FLEX": d["flex_count"],
    }
    assert n.calendar["week_rollover_weekday"] == season_clock.WEEK_ROLLOVER_WEEKDAY
    assert n.calendar["sleeper_state_url"] == season_clock.SLEEPER_STATE_URL


def test_nba_definitions_consistent():
    b = sports.NBA
    assert b.positions == ("PG", "SG", "SF", "PF", "C")
    for slot, allowed in b.flex_slots.items():
        assert set(allowed) <= set(b.positions)
    for preset in b.roster_presets.values():
        for slot in preset:
            assert slot in b.positions or slot in b.flex_slots or slot == "BN"
    kinds = {p["kind"] for p in b.scoring_presets.values()}
    assert kinds == {"points", "categories"}
    assert "to" in b.scoring_presets["categories_9"]["lower_is_better"]


def test_registry_is_immutable():
    with pytest.raises(TypeError):
        sports.NFL.calendar["x"] = 1


def test_nba_format_neutral():
    b = sports.NBA
    assert b.regular_season_weeks is None
    assert b.schedule_granularity == "game_night"
    assert {"game_night", "week", "series_game"} <= set(b.scoring_period_units)
    assert "weekly_matchups_typical" not in b.calendar
    night = sports.GameNight("2026-12-17", frozenset({"BOS", "NYK"}))
    period = sports.ScoringPeriod("game_night", (night.day,))
    assert period.nights == ("2026-12-17",)


def test_nfl_periods_unchanged():
    assert sports.NFL.scoring_period_units == ("week",)
    assert sports.NFL.schedule_granularity == "week"


def test_pick_record_definition():
    period = sports.ScoringPeriod("week", ("2026-12-14", "2026-12-15"))
    pick = sports.PlayerGamePick("p1", period, "2026-12-15", "g1", False, "Home game, well rested")
    assert pick.period.unit == "week" and pick.locked is False
