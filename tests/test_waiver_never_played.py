"""The one "never played, no real news" waiver rule (modules.waiver_never_played), through every shared path."""

from __future__ import annotations

import pandas as pd

from modules import waiver_board, waiver_never_played as wnp, waivers_logic


def _p(pid, *, pos="WR", team="NYG", games=0.0, prior=0.0, order=None, status="Active", injury="", score=5000, name=None):
    return {
        "player_id": pid, "name": name or pid, "position": pos, "team": team, "status": status, "injury_status": injury,
        "active": True, "games_played": games, "prior_games_played": prior, "depth_chart_order": order,
        "value_score": score, "dynasty_score": score, "stale_free_agent": False, "workload_trend": "",
        "waiver_actionable": True,
    }


def _ids(frame):
    return set(frame["player_id"])


def test_zero_games_without_news_is_excluded_and_a_played_player_is_not():
    frame = pd.DataFrame([_p("vet", games=6), _p("last_year", prior=12), _p("rookie", order=1), _p("squad", status="Practice Squad")])
    assert _ids(wnp.gate(frame, snapshots={})) == {"vet", "last_year"}


def test_missing_game_data_defaults_to_exclude():
    frame = pd.DataFrame([_p("nan", games=float("nan"), prior=float("nan")), _p("vet", games=3)])
    assert _ids(wnp.gate(frame, snapshots={})) == {"vet"}


def test_a_frame_with_no_game_columns_is_not_judged():
    frame = pd.DataFrame([{"player_id": "x", "position": "WR", "team": "NYG"}])
    assert _ids(wnp.gate(frame, snapshots={})) == {"x"}


def test_a_no_role_depth_slot_and_a_good_projection_are_not_news():
    frame = pd.DataFrame([_p("deep", order=6, score=99000)])
    players = pd.concat([frame, pd.DataFrame([_p("starter", games=9, order=1)])], ignore_index=True)
    snaps = {"2026-W50": {"deep": 6}, "2026-W51": {"deep": 6}}
    assert wnp.gate(frame, players=players, snapshots=snaps).empty


def test_player_ahead_out_is_real_news_with_a_reason():
    players = pd.DataFrame([
        _p("starter", games=9, order=1, status="Injured Reserve", injury="Out", name="Sam Starter"),
        _p("next", order=2),
    ])
    out = wnp.gate(players[players.player_id == "next"], players=players, snapshots={})
    assert _ids(out) == {"next"}
    assert out.iloc[0][wnp.NEWS_COLUMN] == "Sam Starter is out, so he is next in line at WR"


def test_player_ahead_out_does_not_help_when_healthy_starters_still_sit_ahead():
    players = pd.DataFrame([
        _p("rb1", pos="RB", games=9, order=1),
        _p("rb2", pos="RB", games=9, order=2, status="Injured Reserve", injury="Out"),
        _p("rb3", pos="RB", order=3),
    ])
    assert wnp.gate(players[players.player_id == "rb3"], players=players, snapshots={}).empty


def test_a_healthy_player_ahead_is_not_news():
    players = pd.DataFrame([_p("starter", games=9, order=1), _p("next", order=2)])
    assert wnp.gate(players[players.player_id == "next"], players=players, snapshots={}).empty


def test_depth_chart_promotion_is_real_news_with_a_reason():
    frame = pd.DataFrame([_p("riser", pos="RB", order=1)])
    snaps = {"2026-W50": {"riser": 3}, "2026-W51": {"riser": 3}}
    out = wnp.gate(frame, players=frame, snapshots=snaps)
    assert out.iloc[0][wnp.NEWS_COLUMN] == "Moved up to RB1 on the depth chart this week"


def test_a_move_into_a_non_starting_slot_is_not_a_promotion():
    frame = pd.DataFrame([_p("riser", pos="RB", order=3)])
    snaps = {"2026-W50": {"riser": 5}, "2026-W51": {"riser": 5}}
    assert wnp.gate(frame, players=frame, snapshots=snaps).empty


def test_two_or_more_games_are_unaffected_and_carry_no_reason():
    frame = pd.DataFrame([_p("a", games=2), _p("b", games=1, prior=0)])
    out = wnp.gate(frame, snapshots={})
    assert _ids(out) == {"a", "b"}
    assert set(out[wnp.NEWS_COLUMN]) == {""}


def test_the_steal_rule_still_needs_two_games():
    assert waivers_logic.STEAL_MIN_GAMES == 2


def test_priority_adds_never_rank_a_zero_game_player_without_news():
    fa = pd.DataFrame([_p("played", games=5, score=2000), _p("rookie", order=1, score=9000)])
    out = waivers_logic.rank_priority_add_candidates(
        fa, score_field="value_score", needed_positions=["WR"], league_settings={}, roster_df=pd.DataFrame(),
        players_frame=fa,
    )
    assert "rookie" not in _ids(out) and "played" in _ids(out)


def test_priority_adds_keep_a_zero_game_player_with_news_and_carry_the_reason():
    players = pd.DataFrame([
        _p("starter", games=9, order=1, status="Injured Reserve", injury="Out", name="Sam Starter", team="NYG", score=100),
        _p("next", order=2, score=9000),
    ])
    fa = players[players.player_id == "next"]
    out = waivers_logic.rank_priority_add_candidates(
        fa, score_field="value_score", needed_positions=["WR"], league_settings={}, roster_df=pd.DataFrame(),
        players_frame=players,
    )
    assert _ids(out) == {"next"}
    assert out.iloc[0]["zero_game_news"] == "Sam Starter is out, so he is next in line at WR"


def test_waiver_board_rows_drop_zero_game_players_including_dynasty_upside():
    fa = pd.DataFrame([_p("played", games=4), _p("rookie", order=1)])
    ids = {r["player_id"] for r in waiver_board._fa_rows(fa, None, players=fa)}
    assert ids == {"played"}


def test_waiver_list_rows_carry_the_verdict_for_the_clients():
    from services import mobile_api_service as api

    blocked = pd.Series({**_p("rookie", order=1), wnp.BLOCKED_COLUMN: True, wnp.NEWS_COLUMN: ""})
    news = pd.Series({**_p("next", order=2), wnp.BLOCKED_COLUMN: False, wnp.NEWS_COLUMN: "Sam Starter is out, so he is next in line at WR"})
    assert api._project_waiver_list_row(blocked, "value_score")["recommendable"] is False
    out = api._project_waiver_list_row(news, "value_score")
    assert out["recommendable"] is True and out["zero_game_news"].startswith("Sam Starter is out")
    assert "recommendable" not in api._project_waiver_row(news, "value_score")  # the board's item shape is unchanged
