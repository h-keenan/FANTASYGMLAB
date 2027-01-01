from modules import position_season_stats, sleeper

_RAW_KICKER = ({"gp": 1, "fgm": 3, "fga": 4, "xpm": 2, "xpa": 2, "pts_ppr": 11.0}, {"gp": 1, "xpm": 1, "xpa": 2, "pts_ppr": 1.0}, {"fga": 5})
_RAW_DEFENDER = (
    {"gp": 1, "def_snp": 60, "tm_def_snp": 60, "idp_tkl": 7, "idp_tkl_solo": 5, "idp_sack": 1.5},
    {"gp": 1, "def_snp": 30, "tm_def_snp": 60, "idp_tkl": 2, "idp_tkl_solo": 2},
)


def _stats(raw_weeks):
    rows = [sleeper._extract_week_observation(week, raw) for week, raw in enumerate(raw_weeks, start=1)]
    return {"weekly": [row for row in rows if row]}


def _pairs(items):
    return [(item.label, item.value) for item in items]


def test_kicker_totals_count_only_games_he_played():
    assert _pairs(position_season_stats.kicking_items(_stats(_RAW_KICKER))) == [
        ("Field Goals", "3/4"), ("Field Goal %", "75%"), ("Extra Points", "3/4"),
    ]


def test_kicker_with_no_attempts_gets_no_made_up_row():
    assert position_season_stats.kicking_items(_stats(({"gp": 1, "pts_ppr": 0.0},))) == ()
    assert position_season_stats.kicking_items(None) == ()


def test_defender_season_shows_real_zeros_and_hides_empty_extras():
    view = position_season_stats.defender_season(_stats(_RAW_DEFENDER), 2026)
    assert view is not None and view.games == 2 and view.season == 2026
    assert _pairs(view.key_stats) == [("Games", "2"), ("Tackles", "9"), ("Solo Tackles", "7"), ("Sacks", "1.5"), ("Interceptions", "0")]
    assert _pairs(view.usage) == [("Snap Share", "75%")]
    assert view.fantasy == ()


def test_no_defensive_data_is_no_season():
    assert position_season_stats.defender_season(_stats(({"gp": 1, "rec": 3},)), 2026) is None
    assert position_season_stats.defender_season({}, 2026) is None


def test_team_defense_season_per_game_and_takeaways():
    raw = (
        {"gp": 1, "pts_allow": 27, "yds_allow": 394, "sack": 3, "int": 1, "fum_rec": 1, "def_td": 1, "pts_ppr": 4},
        {"gp": 1, "pts_allow": 0, "yds_allow": 216, "sack": 2, "def_st_td": 1, "pts_ppr": 20},
    )
    view = position_season_stats.team_defense_season(_stats(raw), 2026)
    assert view is not None
    assert _pairs(view.key_stats) == [
        ("Games", "2"), ("Points Allowed/Gm", "13.5"), ("Yards Allowed/Gm", "305"), ("Sacks", "5"),
        ("Takeaways", "2"), ("Interceptions", "1"), ("Touchdowns", "2"),
    ]


def test_only_team_rows_keep_team_defense_fields():
    row = sleeper._extract_week_observation(1, {"gp": 1, "pass_att": 30, "int": 2, "sack": 4, "pts_ppr": 10})
    assert not any(key.startswith("team_def_") for key in row)
    assert position_season_stats.team_defense_season({"weekly": [row]}, 2026) is None


def test_points_per_game_follow_the_leagues_scoring():
    row = {"position": "TE", "games_played": 2, "fantasy_points_ppr": 30.0, "receptions": 10, "passing_tds": 0}
    half = {"scoring_settings": {"rec": 0.5, "pass_td": 4}}
    assert position_season_stats.league_points_per_game(row, half) == 12.5
    premium = {"scoring_settings": {"rec": 1.0, "bonus_rec_te": 0.5, "pass_td": 4}}
    assert position_season_stats.league_points_per_game(row, premium) == 17.5
    passer = {"position": "QB", "games_played": 2, "fantasy_points_ppr": 40.0, "passing_tds": 5}
    assert position_season_stats.league_points_per_game(passer, {"scoring_settings": {"rec": 0.5, "pass_td": 6}}) == 25.0


def test_no_league_points_when_they_would_be_a_guess():
    row = {"position": "WR", "games_played": 2, "fantasy_points_ppr": 30.0, "receptions": 10}
    assert position_season_stats.league_points_per_game(row, None) is None
    assert position_season_stats.league_points_per_game({**row, "position": "K"}, {"scoring_settings": {"rec": 1}}) is None
    assert position_season_stats.league_points_per_game({**row, "games_played": 0}, {"scoring_settings": {"rec": 1}}) is None
