"""Which season a player's Schedule tab shows, and whose games (modules.player_schedule)."""

from __future__ import annotations

from unittest.mock import patch

import pandas as pd

from modules import nfl_schedule, player_schedule, season_clock


def _rows(team: str, season: int, *, played: bool, weeks: int = 3):
    return [
        {"week": w, "opponent": f"{team}-opp{w}", "is_home": True, "played": played, "bye": False,
         "team_score": 20.0 if played else None, "opponent_score": 17.0 if played else None}
        for w in range(1, weeks + 1)
    ]


def test_offseason_without_the_new_schedule_says_so_and_labels_the_old_games():
    store = {("AAA", 2026): _rows("AAA", 2026, played=True)}
    view = player_schedule.build_player_schedule(
        team="AAA", clock_season=2026, regular_season_now=False,
        schedule_for=lambda t, s: store.get((t, s), []), team_by_week=lambda s: None,
    )
    assert view["season_state"] == "finished"
    assert view["heading"] == "2026 season (finished)"
    assert view["notice"] == "The 2027 schedule is not out yet."
    assert len(view["weeks"]) == 3


def test_published_next_schedule_is_the_schedule():
    store = {("AAA", 2026): _rows("AAA", 2026, played=True), ("AAA", 2027): _rows("AAA", 2027, played=False)}
    view = player_schedule.build_player_schedule(
        team="AAA", clock_season=2026, regular_season_now=False,
        schedule_for=lambda t, s: store.get((t, s), []), team_by_week=lambda s: None,
    )
    assert view["season"] == 2027 and view["season_state"] == "current"
    assert view["heading"] == "2027 season" and view["notice"] == ""


def test_in_season_shows_the_current_season():
    store = {("AAA", 2026): _rows("AAA", 2026, played=True, weeks=2) + [dict(_rows("AAA", 2026, played=False, weeks=3)[2])]}
    view = player_schedule.build_player_schedule(
        team="AAA", clock_season=2026, regular_season_now=True,
        schedule_for=lambda t, s: store.get((t, s), []), team_by_week=lambda s: None,
    )
    assert view["heading"] == "2026 season" and view["season_state"] == "current"


def test_a_player_who_changed_teams_shows_his_own_games_for_the_past_season():
    store = {("AAA", 2026): _rows("AAA", 2026, played=True), ("BBB", 2026): _rows("BBB", 2026, played=True)}
    # Now on BBB; weeks 1 and 2 were with AAA, week 3 with BBB.
    view = player_schedule.build_player_schedule(
        team="BBB", clock_season=2026, regular_season_now=False,
        schedule_for=lambda t, s: store.get((t, s), []), team_by_week=lambda s: {1: "AAA", 2: "AAA", 3: "BBB"},
    )
    assert [w["opponent"] for w in view["weeks"]] == ["AAA-opp1", "AAA-opp2", "BBB-opp3"]
    assert "team he played for that week" in view["notice"]


def test_nothing_published_and_nothing_played_says_so():
    view = player_schedule.build_player_schedule(
        team="AAA", clock_season=2026, regular_season_now=False, schedule_for=lambda t, s: [], team_by_week=lambda s: None,
    )
    assert view["season_state"] == "not_published" and view["weeks"] == []
    assert view["notice"] == "The 2027 schedule is not out yet."


def test_endpoint_offseason_labels_the_season_and_does_not_fetch_next_season_stats():
    from tests.test_mobile_api_service import _client, patch_http
    from unittest.mock import Mock

    import pytest

    mp = pytest.MonkeyPatch()
    try:
        client = _client(mp)
        auth = Mock(status_code=200)
        auth.json.return_value = {"id": "user-123", "email": "gm@example.com"}
        players_df = pd.DataFrame([{"player_id": "9001", "name": "Test Runner", "position": "RB", "team": "KC"}])
        clock = season_clock.SeasonClock(2026, season_clock.PHASE_OFFSEASON, None, "calendar")
        with patch_http("get", return_value=auth), patch("modules.rankings.load_players", return_value=players_df), patch(
            "modules.season_clock.season_clock", return_value=clock
        ), patch.object(nfl_schedule, "team_schedule", side_effect=lambda t, s: _rows("KC", s, played=True) if s == 2026 else []), patch.object(
            nfl_schedule, "team_defense_strength", return_value={}
        ), patch("modules.sleeper.get_season_player_stats") as stats:
            response = client.get("/v1/players/9001/schedule", headers={"Authorization": "Bearer good-token"})
        body = response.json()
        assert body["heading"] == "2026 season (finished)"
        assert body["notice"] == "The 2027 schedule is not out yet."
        stats.assert_not_called()
    finally:
        mp.undo()
