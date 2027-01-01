"""The Trade Analyzer says so when the send side holds a player marked untouchable, and changes nothing else."""

from unittest.mock import Mock

import pytest

from modules import trade_cautions
from tests.test_mobile_api_service import (
    _TRADE_ANALYZER_LEAGUE,
    _client,
    _draft_picks_fixture_context,
    _fake_roster_frame,
    _routed_requests_get,
    offline_nfl_schedule,  # noqa: F401  (fixture)
    patch_http,
)
from unittest.mock import patch


def _analyze(monkeypatch, untouchable, user_id="user-123"):
    from services import mobile_api_service as svc

    client = _client(monkeypatch)
    calls = []

    def fake_ids(*args, **kwargs):
        calls.append(args)
        return (), tuple(untouchable)

    monkeypatch.setattr(svc, "_fetch_gm_target_player_ids", fake_ids)
    fake_rosters, fake_users = _draft_picks_fixture_context()
    fake_get = _routed_requests_get(profile=[{"entitlement": "free", "sleeper_username": "gm_dynasty"}])
    with patch_http("get", side_effect=fake_get), \
            patch("modules.sleeper_leagues.resolve_sleeper_user_id", return_value="sleeper-user-1"), \
            patch("modules.sleeper.get_league", return_value=_TRADE_ANALYZER_LEAGUE), \
            patch("modules.sleeper.get_rosters", return_value=fake_rosters), \
            patch("modules.sleeper.get_users", return_value=fake_users), \
            patch("modules.sleeper.get_traded_picks", return_value=[]), \
            patch("modules.rankings.load_players", return_value=_fake_roster_frame()), \
            patch("modules.player_eligibility.filter_current_fantasy_players", side_effect=lambda df, **kw: df):
        headers = {"Authorization": "Bearer good-token"}
        pick_id = client.get("/v1/leagues/abc/draft-picks", headers=headers).json()["picks"][0]["pick_id"]
        response = client.post(
            "/v1/leagues/abc/trade-analyzer",
            json={"send_player_ids": ["my_bench_rb"], "receive_pick_ids": [pick_id], "strategy": "contender"},
            headers=headers,
        )
    assert response.status_code == 200
    return response.json()["verdict"], calls


def test_untouchable_sent_adds_one_line_naming_the_player_and_nothing_else_changes(monkeypatch, offline_nfl_schedule):  # noqa: F811
    plain, _ = _analyze(monkeypatch, [])
    marked, calls = _analyze(monkeypatch, ["my_bench_rb"])
    assert calls, "the cached GM Targets read is used"
    lines = [c for c in marked["cautions"] if c["code"] == trade_cautions.CAUTION_UNTOUCHABLE_SENT]
    assert len(lines) == 1
    assert "Bench Runner" in lines[0]["tag"] and lines[0]["softened"] is False
    # The grade is untouched: every field except the added caution is identical.
    assert {k: v for k, v in marked.items() if k != "cautions"} == {k: v for k, v in plain.items() if k != "cautions"}
    assert [c for c in marked["cautions"] if c["code"] != trade_cautions.CAUTION_UNTOUCHABLE_SENT] == plain["cautions"]


def test_no_line_when_the_list_is_empty_or_does_not_hold_the_sent_player(monkeypatch, offline_nfl_schedule):  # noqa: F811
    for untouchable in ([], ["someone_else"]):
        verdict, _ = _analyze(monkeypatch, untouchable)
        assert not [c for c in verdict["cautions"] if c["code"] == trade_cautions.CAUTION_UNTOUCHABLE_SENT]


def test_caution_helper_names_up_to_two_players_then_counts():
    def asset(pid, name):
        return {"asset_type": "player", "player_id": pid, "name": name}

    assets = [asset("1", "A One"), asset("2", "B Two"), asset("3", "C Three"), {"asset_type": "pick", "player_id": "", "name": "R1"}]
    assert trade_cautions.untouchable_sent(assets, ["1"])["tag"] == "You marked A One untouchable"
    assert trade_cautions.untouchable_sent(assets, ["1", "2"])["tag"] == "You marked A One and B Two untouchable"
    assert trade_cautions.untouchable_sent(assets, ["1", "2", "3"])["tag"] == "You marked A One and 2 more untouchable"
    assert trade_cautions.untouchable_sent(assets, []) is None
    assert trade_cautions.untouchable_sent(assets, ["9"]) is None
    assert trade_cautions.untouchable_sent(None, ["1"]) is None
