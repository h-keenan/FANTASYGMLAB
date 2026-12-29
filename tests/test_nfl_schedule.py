"""modules.nfl_schedule — real NFL schedule/market-line lookups.

Context-only data: these tests never assert anything about value_score,
rankings, or lineup logic — this module doesn't touch any of that.
"""

from __future__ import annotations

from unittest.mock import Mock, patch

import pandas as pd

from modules import nfl_schedule


def _games_frame() -> pd.DataFrame:
    return pd.DataFrame(
        [
            # Week 1: KC (home) vs BUF (away), played.
            {
                "season": 2026,
                "game_type": "REG",
                "week": 1,
                "home_team": "KC",
                "away_team": "BUF",
                "home_score": 24.0,
                "away_score": 20.0,
                "spread_line": 2.5,
                "total_line": 47.5,
            },
            # Week 2: BUF (home) vs LA (nflverse's Rams code), not yet played.
            {
                "season": 2026,
                "game_type": "REG",
                "week": 2,
                "home_team": "BUF",
                "away_team": "LA",
                "home_score": None,
                "away_score": None,
                "spread_line": -3.0,
                "total_line": 44.0,
            },
            # KC has a bye in week 3 — no row at all for KC.
            {
                "season": 2026,
                "game_type": "REG",
                "week": 3,
                "home_team": "BUF",
                "away_team": "NE",
                "home_score": None,
                "away_score": None,
                "spread_line": -6.0,
                "total_line": 41.0,
            },
            # A playoff row that must be excluded from the REG-only schedule.
            {
                "season": 2026,
                "game_type": "DIV",
                "week": 20,
                "home_team": "KC",
                "away_team": "BUF",
                "home_score": None,
                "away_score": None,
                "spread_line": -1.0,
                "total_line": 45.0,
            },
        ]
    )


def test_team_schedule_is_week_ordered_across_home_and_away_games():
    games = _games_frame()

    schedule = nfl_schedule.team_schedule("BUF", 2026, games=games)

    assert [row["week"] for row in schedule] == [1, 2, 3]
    assert schedule[0]["opponent"] == "KC"
    assert schedule[0]["is_home"] is False
    assert schedule[1]["opponent"] == "LAR"  # nflverse's "LA" remapped to this app's "LAR"
    assert schedule[1]["is_home"] is True


def test_spread_line_is_flipped_to_the_requested_teams_own_perspective():
    games = _games_frame()

    kc_schedule = nfl_schedule.team_schedule("KC", 2026, games=games)
    buf_schedule = nfl_schedule.team_schedule("BUF", 2026, games=games)

    kc_week1 = next(row for row in kc_schedule if row["week"] == 1)
    buf_week1 = next(row for row in buf_schedule if row["week"] == 1)
    # Published spread_line (2.5) means the home team, KC, is favored by 2.5. Ours reads negative = this team favored.
    assert kc_week1["spread_line"] == -2.5
    assert buf_week1["spread_line"] == 2.5


def test_favorite_agrees_with_the_moneyline_in_published_rows():
    """Published shape: a positive spread_line goes with a negative home moneyline. The favorite must read negative here."""
    base = {"season": 2026, "home_score": None, "away_score": None, "total_line": 44.5}
    games = pd.DataFrame([
        {**base, "week": 1, "home_team": "KC", "away_team": "BUF", "spread_line": 3.0, "home_moneyline": -155, "away_moneyline": 135},
        {**base, "week": 2, "home_team": "BUF", "away_team": "KC", "spread_line": -6.5, "home_moneyline": 240, "away_moneyline": -290},
        {**base, "week": 3, "home_team": "KC", "away_team": "BUF", "spread_line": 0.0, "home_moneyline": -110, "away_moneyline": -110},
    ])
    kc = {row["week"]: row["spread_line"] for row in nfl_schedule.team_schedule("KC", 2026, games=games)}
    buf = {row["week"]: row["spread_line"] for row in nfl_schedule.team_schedule("BUF", 2026, games=games)}
    assert kc == {1: -3.0, 2: -6.5, 3: 0.0}
    assert buf == {1: 3.0, 2: 6.5, 3: 0.0}
    assert str(kc[3]) == str(buf[3]) == "0.0"


def test_unplayed_game_reports_no_scores_but_real_market_lines():
    games = _games_frame()

    schedule = nfl_schedule.team_schedule("BUF", 2026, games=games)
    week2 = next(row for row in schedule if row["week"] == 2)

    assert week2["played"] is False
    assert week2["team_score"] is None
    assert week2["opponent_score"] is None
    assert week2["total_line"] == 44.0


def test_app_team_code_lar_resolves_against_nflverses_la():
    games = _games_frame()

    schedule = nfl_schedule.team_schedule("LAR", 2026, games=games)

    assert len(schedule) == 1
    assert schedule[0]["opponent"] == "BUF"


def test_bye_week_has_no_matching_game():
    games = _games_frame()

    assert nfl_schedule.team_matchup_for_week("KC", 3, 2026, games=games) is None


def test_game_id_is_none_when_source_has_no_game_id_column():
    """`_games_frame()` (every other test in this file) has no `game_id`
    column at all — must be an honest `None`, never a synthesized guess."""

    games = _games_frame()

    schedule = nfl_schedule.team_schedule("BUF", 2026, games=games)

    assert all(row["game_id"] is None for row in schedule)


def test_game_id_passes_through_nflverses_own_published_value():
    """When the source CSV does have a real `game_id` column, it is read
    straight through — never re-derived from our own (possibly aliased,
    see TEAM_CODE_ALIASES) home_team/away_team columns."""

    games = pd.DataFrame(
        [
            {
                "season": 2026,
                "game_type": "REG",
                "week": 1,
                "home_team": "KC",
                "away_team": "BUF",
                "home_score": 24.0,
                "away_score": 20.0,
                "game_id": "2026_01_BUF_KC",
            },
            {
                "season": 2026,
                "game_type": "REG",
                "week": 2,
                "home_team": "BUF",
                "away_team": "LA",
                "home_score": None,
                "away_score": None,
                # Historical "LA" code preserved in the real nflverse id even
                # though our own home_team/away_team columns get remapped to
                # "LAR" — this must NOT be reconstructed from the remapped
                # code, only read through as-is.
                "game_id": "2026_02_LA_BUF",
            },
            # KC's week 3 game — gives KC a real gap at week 2 (its bye),
            # which `team_schedule` synthesizes a row for.
            {
                "season": 2026,
                "game_type": "REG",
                "week": 3,
                "home_team": "KC",
                "away_team": "NE",
                "home_score": None,
                "away_score": None,
                "game_id": "2026_03_NE_KC",
            },
        ]
    )

    buf_schedule = nfl_schedule.team_schedule("BUF", 2026, games=games)
    week1 = next(row for row in buf_schedule if row["week"] == 1)
    week2 = next(row for row in buf_schedule if row["week"] == 2)

    assert week1["game_id"] == "2026_01_BUF_KC"
    assert week2["game_id"] == "2026_02_LA_BUF"

    # The synthesized bye row (no real game at all) must never fabricate one.
    kc_schedule = nfl_schedule.team_schedule("KC", 2026, games=games)
    kc_bye = next(row for row in kc_schedule if row["bye"])
    assert kc_bye["game_id"] is None


def test_team_schedule_synthesizes_a_bye_row_for_a_gap_within_its_own_span():
    # NE has games in weeks 1 and 3 but nothing in week 2 — a real bye,
    # distinct from "this team has no game data past its last known week".
    games = pd.DataFrame(
        [
            {
                "season": 2026,
                "game_type": "REG",
                "week": 1,
                "home_team": "NE",
                "away_team": "KC",
                "home_score": 10.0,
                "away_score": 24.0,
                "spread_line": 3.0,
                "total_line": 40.0,
            },
            {
                "season": 2026,
                "game_type": "REG",
                "week": 3,
                "home_team": "BUF",
                "away_team": "NE",
                "home_score": None,
                "away_score": None,
                "spread_line": -6.0,
                "total_line": 41.0,
            },
        ]
    )

    schedule = nfl_schedule.team_schedule("NE", 2026, games=games)

    assert [row["week"] for row in schedule] == [1, 2, 3]
    bye_row = next(row for row in schedule if row["week"] == 2)
    assert bye_row["bye"] is True
    assert bye_row["opponent"] is None
    assert bye_row["played"] is False
    assert schedule[0]["bye"] is False
    assert schedule[2]["bye"] is False
    # The synthesized bye row doesn't fool the single-week lookup into
    # reporting a real opponent — it's still an explicit "this is a bye".
    matchup = nfl_schedule.team_matchup_for_week("NE", 2, 2026, games=games)
    assert matchup is not None
    assert matchup["bye"] is True
    assert matchup["opponent"] is None


def test_matchup_for_week_returns_the_one_real_game():
    games = _games_frame()

    matchup = nfl_schedule.team_matchup_for_week("KC", 1, 2026, games=games)

    assert matchup is not None
    assert matchup["opponent"] == "BUF"
    assert matchup["is_home"] is True


def test_playoff_rows_are_excluded_from_the_regular_season_schedule():
    games = _games_frame()

    kc_schedule = nfl_schedule.team_schedule("KC", 2026, games=games)

    assert all(row["week"] != 20 for row in kc_schedule)


def _defense_strength_frame() -> pd.DataFrame:
    # KC allows very few points across 3 games (tough defense); NE allows a
    # lot (weak defense); BUF sits in between (average). Only 3 teams so the
    # tough/average/weak terciles are each exactly one team.
    games = [
        {"season": 2026, "game_type": "REG", "week": 1, "home_team": "KC", "away_team": "BUF", "home_score": 30, "away_score": 24},
        {"season": 2026, "game_type": "REG", "week": 2, "home_team": "NE", "away_team": "KC", "home_score": 6, "away_score": 27},
        {"season": 2026, "game_type": "REG", "week": 3, "home_team": "KC", "away_team": "BUF", "home_score": 20, "away_score": 7},
        {"season": 2026, "game_type": "REG", "week": 1, "home_team": "NE", "away_team": "BUF", "home_score": 10, "away_score": 38},
        {"season": 2026, "game_type": "REG", "week": 3, "home_team": "NE", "away_team": "BUF", "home_score": 13, "away_score": 41},
    ]
    for game in games:
        game.setdefault("spread_line", None)
        game.setdefault("total_line", None)
    return pd.DataFrame(games)


def test_team_defense_strength_ranks_teams_by_points_allowed():
    games = _defense_strength_frame()

    strength = nfl_schedule.team_defense_strength(2026, games=games)

    # KC allowed 24, 6, 7 -> average 12.3, by far the fewest.
    # BUF allowed 30, 20 -> average 25.
    # NE allowed 27, 38, 41 -> average 35.3, by far the most.
    assert strength["KC"]["rank"] == 1
    assert strength["KC"]["tier"] == "tough"
    assert strength["NE"]["rank"] == 3
    assert strength["NE"]["tier"] == "weak"
    assert strength["BUF"]["tier"] == "average"


def test_team_defense_strength_includes_recent_games_average():
    games = _defense_strength_frame()

    strength = nfl_schedule.team_defense_strength(2026, games=games)

    # KC allows 24 (wk1, home vs BUF), 6 (wk2, away at NE), 7 (wk3, home vs BUF).
    assert strength["KC"]["games_played"] == 3
    assert strength["KC"]["points_allowed_avg"] == round((24 + 6 + 7) / 3, 1)
    # Recent-3 for KC is the same 3 games it has played.
    assert strength["KC"]["recent_points_allowed_avg"] == round((24 + 6 + 7) / 3, 1)


def test_team_defense_strength_omits_teams_with_no_completed_games():
    games = pd.DataFrame(
        [
            {
                "season": 2026,
                "game_type": "REG",
                "week": 1,
                "home_team": "KC",
                "away_team": "BUF",
                "home_score": None,
                "away_score": None,
                "spread_line": -2.5,
                "total_line": 47.5,
            }
        ]
    )

    strength = nfl_schedule.team_defense_strength(2026, games=games)

    assert strength == {}


def test_load_games_falls_back_to_disk_cache_on_fetch_failure(tmp_path):
    cache_path = tmp_path / "nfl_games.csv"
    _games_frame().to_csv(cache_path, index=False)

    with (
        patch.object(nfl_schedule, "GAMES_CACHE_PATH", str(cache_path)),
        patch.object(nfl_schedule, "requests") as mock_requests,
    ):
        mock_requests.get.side_effect = Exception("network down")
        result = nfl_schedule.load_games(refresh=True)

    assert not result.empty
    assert set(result["home_team"]) == {"KC", "BUF"}


def test_load_games_returns_empty_frame_with_no_cache_and_no_network(tmp_path):
    cache_path = tmp_path / "does_not_exist.csv"

    with (
        patch.object(nfl_schedule, "GAMES_CACHE_PATH", str(cache_path)),
        patch.object(nfl_schedule, "requests") as mock_requests,
    ):
        mock_requests.get.side_effect = Exception("network down")
        result = nfl_schedule.load_games(refresh=True)

    assert result.empty


def test_load_games_does_not_reparse_disk_within_the_in_process_ttl_window(tmp_path):
    # Two plain (refresh=False) calls within the same in-process cache
    # bucket must only hit the disk/CSV-parse path once — this is the
    # "don't look it up every time" fix itself, not just a behavior check.
    nfl_schedule.clear_load_games_cache()
    cache_path = tmp_path / "nfl_games.csv"
    _games_frame().to_csv(cache_path, index=False)

    with patch.object(nfl_schedule, "GAMES_CACHE_PATH", str(cache_path)):
        with patch.object(nfl_schedule.pd, "read_csv", wraps=pd.read_csv) as mock_read_csv:
            first = nfl_schedule.load_games()
            second = nfl_schedule.load_games()

    assert mock_read_csv.call_count == 1
    assert first is second  # same cached object, not just equal content
    nfl_schedule.clear_load_games_cache()


def test_load_games_refresh_true_always_bypasses_the_in_process_cache(tmp_path):
    nfl_schedule.clear_load_games_cache()
    cache_path = tmp_path / "nfl_games.csv"
    _games_frame().to_csv(cache_path, index=False)

    with (
        patch.object(nfl_schedule, "GAMES_CACHE_PATH", str(cache_path)),
        patch.object(nfl_schedule, "requests") as mock_requests,
    ):
        mock_requests.get.side_effect = Exception("network down")
        nfl_schedule.load_games()  # warms the in-process cache
        with patch.object(nfl_schedule.pd, "read_csv", wraps=pd.read_csv) as mock_read_csv:
            nfl_schedule.load_games(refresh=True)

    assert mock_read_csv.call_count == 1  # re-read from disk, not served from cache
    nfl_schedule.clear_load_games_cache()


def test_defensive_ratings_see_newly_completed_games_despite_the_schedule_cache(tmp_path):
    # The in-process schedule cache must never freeze team_defense_strength:
    # once new game results land on disk and the cache is refreshed, the
    # very next call must reflect them (ratings have their own cadence —
    # they are never themselves cached by LOAD_GAMES_INPROCESS_TTL_SECONDS).
    nfl_schedule.clear_load_games_cache()
    cache_path = tmp_path / "nfl_games.csv"
    _defense_strength_frame().to_csv(cache_path, index=False)

    with patch.object(nfl_schedule, "GAMES_CACHE_PATH", str(cache_path)):
        before = nfl_schedule.team_defense_strength(2026)
        assert before["KC"]["tier"] == "tough"

        # KC just allowed a blowout in a newly-completed week 4 game —
        # simulates the disk cache refreshing with new results.
        updated = pd.concat(
            [
                _defense_strength_frame(),
                pd.DataFrame(
                    [
                        {
                            "season": 2026,
                            "game_type": "REG",
                            "week": 4,
                            "home_team": "KC",
                            "away_team": "NE",
                            "home_score": 3,
                            "away_score": 60,
                            "spread_line": None,
                            "total_line": None,
                        }
                    ]
                ),
            ],
            ignore_index=True,
        )
        updated.to_csv(cache_path, index=False)
        nfl_schedule.clear_load_games_cache()  # same rotation the live TTL bucket does

        after = nfl_schedule.team_defense_strength(2026)

    assert after["KC"]["games_played"] == 4
    assert after["KC"]["points_allowed_avg"] > before["KC"]["points_allowed_avg"]
    nfl_schedule.clear_load_games_cache()


# --- per-frame schedule index (perf audit 2026-10-21) -----------------------


def test_team_schedule_builds_each_season_once_per_games_frame():
    games = _games_frame()
    with patch.object(nfl_schedule, "_build_season_schedule_index", wraps=nfl_schedule._build_season_schedule_index) as build:
        first = [nfl_schedule.team_schedule(team, 2026, games=games) for team in ("BUF", "KC", "LAR", "NE")]
        second = [nfl_schedule.team_schedule(team, 2026, games=games) for team in ("BUF", "KC", "LAR", "NE")]
    assert build.call_count == 1
    assert first == second


def test_team_schedule_rows_are_independent_copies():
    games = _games_frame()
    rows = nfl_schedule.team_schedule("BUF", 2026, games=games)
    rows[0]["opponent"] = "MUTATED"
    rows.clear()
    again = nfl_schedule.team_schedule("BUF", 2026, games=games)
    assert again and again[0]["opponent"] == "KC"


def test_team_schedule_never_reuses_an_index_across_different_frames():
    games = _games_frame()
    assert nfl_schedule.team_schedule("BUF", 2026, games=games)[0]["spread_line"] == 2.5
    changed = _games_frame()
    changed.loc[changed["week"] == 1, "spread_line"] = 7.0
    # A refreshed frame (new object) must read its own data, not the old index.
    assert nfl_schedule.team_schedule("BUF", 2026, games=changed)[0]["spread_line"] == 7.0
    assert nfl_schedule.team_schedule("BUF", 2026, games=games)[0]["spread_line"] == 2.5


def test_team_schedule_index_matches_a_per_team_rebuild_for_every_team():
    games = _games_frame()
    for team in ("KC", "BUF", "LAR", "LA", "NE", "ZZZ"):
        expected = nfl_schedule._build_season_schedule_index(games, 2026).get(
            nfl_schedule.TEAM_CODE_ALIASES.get(team, team), []
        )
        assert nfl_schedule.team_schedule(team, 2026, games=games) == expected
    assert nfl_schedule.team_schedule("BUF", 2031, games=games) == []

def test_game_phase_tracks_scheduled_in_progress_and_final():
    from datetime import datetime, timezone

    row = {"played": False, "kickoff_at": "2026-10-18T17:00:00+00:00"}
    before = datetime(2026, 10, 18, 16, 0, tzinfo=timezone.utc)
    during = datetime(2026, 10, 18, 18, 30, tzinfo=timezone.utc)
    long_after = datetime(2026, 10, 18, 22, 0, tzinfo=timezone.utc)

    assert nfl_schedule.game_phase(row, now=before) == "scheduled"
    assert nfl_schedule.game_phase(row, now=during) == "in_progress"
    # nflverse can lag hours behind the final whistle; past the window the
    # game reads as final even before a score is published.
    assert nfl_schedule.game_phase(row, now=long_after) == "final"
    assert nfl_schedule.game_phase({**row, "played": True}, now=during) == "final"
    # Unknown stays unknown: a bye (no row) or a row with no kickoff time.
    assert nfl_schedule.game_phase(None) is None
    assert nfl_schedule.game_phase({"played": False, "kickoff_at": None}) is None
