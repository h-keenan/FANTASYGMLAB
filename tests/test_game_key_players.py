"""Key players of one NFL game: ranking, touchdown guarantee, plain stat lines, honest states, the route."""

from __future__ import annotations

from unittest.mock import Mock

import pytest

from modules import game_key_players as gkp
from tests.supabase_http_patch import patch_http


def _p(name, team, pos, rank=None, **extra):
    return {"full_name": name, "team": team, "position": pos, "status": "Active", "search_rank": rank, **extra}


PLAYERS = {
    "1": _p("Ann Alpha", "WAS", "QB", 20),
    "2": _p("Bo Beta", "WAS", "WR", 30),
    "3": _p("Cy Gamma", "WAS", "WR", 400),
    "4": _p("Di Delta", "WAS", "RB", 50),
    "5": _p("Ed Epsilon", "WAS", "TE", 90),
    "6": _p("Flo Zeta", "WAS", "WR", 900),
    "7": _p("Gus Eta", "JAC", "RB", 10),
    "8": _p("Hal Theta", "JAC", "WR", 20, injury_status="Out"),
    "9": _p("Ivy Iota", "JAC", "WR", 25),
    "10": _p("Jo Kappa", "JAC", "K", 300),
    "WAS": {"position": "DEF", "team": "WAS", "status": "Active"},
    "JAX": {"position": "DEF", "team": "JAX", "status": "Active"},
}
BOARD = {
    "week": 8,
    "season": 2026,
    "season_type": "regular",
    "teams": {
        "JAX": {"state": "in", "status_name": "STATUS_IN_PROGRESS", "opponent": "WAS", "is_home": True},
        "WAS": {"state": "in", "status_name": "STATUS_IN_PROGRESS", "opponent": "JAX", "is_home": False},
    },
}


def _board(state):
    b = {"week": 8, "season": 2026, "season_type": "regular", "teams": {k: dict(v, state=state) for k, v in BOARD["teams"].items()}}
    return b


def test_parse_game_id_and_aliases():
    assert gkp.parse_game_id("2026_08_WSH_JAC") == (2026, 8, "WAS", "JAX")
    assert gkp.parse_game_id("2026_08_LA_JAC") == (2026, 8, "LAR", "JAX")
    for bad in ("", "x", "2026_8_WAS_JAX", "2026_00_WAS_JAX", "2026_08_WAS_WAS", "../etc"):
        assert gkp.parse_game_id(bad) is None


def test_stat_lines_are_plain():
    assert gkp.stat_line_text({"rec": 6, "rec_yd": 84, "rec_td": 1}, "WR") == "6 catches for 84 yards, 1 TD"
    assert gkp.stat_line_text({"rec": 1, "rec_yd": 9}, "TE") == "1 catch for 9 yards"
    assert gkp.stat_line_text({"pass_att": 27, "pass_cmp": 18, "pass_yd": 245, "pass_td": 2, "pass_int": 1}, "QB") == "18 of 27 passing, 245 yards, 2 passing TDs, 1 interception"
    assert gkp.stat_line_text({"fgm": 2, "xpm": 3}, "K") == "2 field goals, 3 extra points"
    assert gkp.stat_line_text({"sack": 3, "int": 1, "def_td": 1}, "DEF") == "3 sacks, 1 interception, 1 TD"


def test_points_use_sleeper_ppr_then_engine_never_invented():
    assert gkp.points_ppr({"pts_ppr": 12.34}) == 12.3
    assert gkp.points_ppr({"rec": 6, "rec_yd": 84, "rec_td": 1}) == 20.4
    assert gkp.points_ppr({}) is None


def test_low_ranked_touchdown_scorer_is_always_included():
    payload = {
        "1": {"pts_ppr": 25.0, "pass_att": 30, "pass_cmp": 20, "pass_yd": 300, "pass_td": 3},
        "2": {"pts_ppr": 18.0, "rec": 7, "rec_yd": 100},
        "4": {"pts_ppr": 14.0, "rush_att": 15, "rush_yd": 80},
        "5": {"pts_ppr": 11.0, "rec": 5, "rec_yd": 60},
        "3": {"pts_ppr": 9.0, "rec": 3, "rec_yd": 30},
        "6": {"pts_ppr": 6.0, "rec": 1, "rec_yd": 2, "rec_td": 1},
    }
    rows = gkp.top_performers(payload, PLAYERS, ("WAS", "JAX"))
    names = [r["name"] for r in rows]
    assert "Flo Zeta" in names  # rank 900, fifth by points, scored
    assert names.index("Ann Alpha") == 0
    flo = next(r for r in rows if r["name"] == "Flo Zeta")
    assert flo["touchdowns"] == 1 and flo["stat_line"] == "1 catch for 2 yards, 1 TD"


def test_both_teams_capped_and_zero_lines_dropped():
    payload = {"1": {"pts_ppr": 5.0, "pass_att": 3, "pass_cmp": 2, "pass_yd": 20}, "7": {"pts_ppr": 8.0, "rush_att": 10, "rush_yd": 50}, "9": {"pts_ppr": 0.0, "rec_tgt": 1}, "JAX": {"pts_ppr": 4.0, "sack": 2}}
    rows = gkp.top_performers(payload, PLAYERS, ("WAS", "JAX"))
    assert [r["name"] for r in rows] == ["Gus Eta", "Ann Alpha", "JAX defense"]
    assert {r["team"] for r in rows} == {"WAS", "JAX"}


def test_before_kickoff_names_only_no_numbers_and_skips_out_players():
    out = gkp.build("2026_08_WAS_JAX", board=_board("pre"), payload=None, players=PLAYERS)
    assert out["mode"] == "watch" and out["state"] == "before"
    names = [r["name"] for r in out["players"]]
    assert "Hal Theta" not in names and "Gus Eta" in names and "Ann Alpha" in names
    assert all(r["points"] is None and r["stat_line"] == "" for r in out["players"])


def test_live_without_stats_says_so_never_old_numbers():
    out = gkp.build("2026_08_WAS_JAX", board=_board("in"), payload=None, players=PLAYERS, stored_final={"1": {"rec": 9}})
    assert out["mode"] == "none" and out["reason"] == "stats_unavailable" and out["players"] == []


def test_final_may_use_the_stored_last_line():
    out = gkp.build("2026_08_WAS_JAX", board=_board("post"), payload=None, players=PLAYERS, stored_final={"2": {"rec": 6, "rec_yd": 84, "rec_td": 1}})
    assert out["state"] == "final" and out["mode"] == "performers"
    assert out["players"][0]["points"] == 20.4


def test_other_week_board_is_not_trusted():
    stale = dict(_board("in"), week=7)
    out = gkp.build("2026_08_WAS_JAX", board=stale, payload={"1": {"pts_ppr": 9.0, "rec": 3}}, players=PLAYERS)
    assert out["mode"] == "none" and out["reason"] == "unknown_game" and out["state"] is None
    wrong_pair = gkp.build("2026_08_WAS_DAL", board=_board("in"), payload={}, players=PLAYERS)
    assert wrong_pair["reason"] == "unknown_game"


def _client(monkeypatch):
    pytest.importorskip("httpx")
    from fastapi.testclient import TestClient

    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon-key-for-tests")
    from services import mobile_api_service

    return TestClient(mobile_api_service.app)


def test_route_requires_auth_and_404s_bad_ids(monkeypatch):
    client = _client(monkeypatch)
    assert client.get("/v1/nfl/games/2026_08_WAS_JAX/key-players").status_code == 401
    auth = Mock(status_code=200)
    auth.json.return_value = {"id": "user-123", "email": "gm@example.com"}
    with patch_http("get", side_effect=[auth]):
        assert client.get("/v1/nfl/games/nope/key-players", headers={"Authorization": "Bearer t"}).status_code == 404


def test_route_returns_performers(monkeypatch):
    from services import mobile_api_service as svc

    monkeypatch.setattr(svc.live_scoreboard, "current_board", lambda: BOARD)
    monkeypatch.setattr(svc.sleeper, "get_players", lambda *a, **k: PLAYERS)
    monkeypatch.setattr(svc.live_stat_lines, "week_payload", lambda s, w: {"2": {"pts_ppr": 12.0, "rec": 5, "rec_yd": 70}})
    monkeypatch.setattr(svc.live_policy, "poll_hint_seconds", lambda week, now=None: 30)
    auth = Mock(status_code=200)
    auth.json.return_value = {"id": "user-123", "email": "gm@example.com"}
    with patch_http("get", side_effect=[auth]):
        res = _client(monkeypatch).get("/v1/nfl/games/2026_08_WAS_JAX/key-players", headers={"Authorization": "Bearer t"})
    body = res.json()
    assert res.status_code == 200 and body["mode"] == "performers" and body["players"][0]["name"] == "Bo Beta"
    assert body["state"] == "live" and body["poll_hint_seconds"] == 30


def test_touchdown_by_a_lineman_or_defender_counts_and_none_is_ever_dropped():
    players = {**PLAYERS, "50": _p("Big Blocker", "WAS", "OT"), "51": _p("Quick Corner", "JAC", "CB"), "52": _p("Quiet Corner", "JAC", "CB")}
    line = {"rec": 1, "rec_yd": 2, "rec_td": 1, "pts_ppr": 7.2}
    payload = {str(i): dict(line) for i in range(1, 7)}
    payload |= {str(i): dict(line) for i in range(60, 66)}
    players |= {str(i): _p(f"Deep Bench{i}", "WAS", "WR") for i in range(60, 66)}
    payload |= {"50": dict(line), "51": {"def_td": 1, "pts_ppr": 0}, "52": {"idp_tkl": 9, "pts_ppr": 0}}
    rows = {r["player_id"]: r for r in gkp.top_performers(payload, players, ("WAS", "JAX"))}
    assert {str(i) for i in range(60, 66)} | {"50", "51"} <= rows.keys()
    assert rows["51"]["stat_line"] == "1 TD"
    assert "52" not in rows
