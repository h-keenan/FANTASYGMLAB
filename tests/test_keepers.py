from unittest.mock import Mock, patch
from tests.supabase_http_patch import patch_http

import pandas as pd
import pytest

from modules import keepers


def _valued(n=60):
    return pd.DataFrame(
        [
            {"player_id": f"p{i}", "name": f"P{i}", "position": "WR", "team": "KC", "dynasty_score": 10000 - i * 100}
            for i in range(n)
        ]
    )


def _report(**kw):
    base = dict(
        roster={"roster_id": 1, "players": ["p0", "p30", "p50", "undrafted"], "keepers": ["p0"]},
        valued=_valued(),
        score_field="dynasty_score",
        num_teams=10,
        max_keepers=2,
        current_picks=[],
        previous_picks=[
            {"player_id": "p0", "round": 8, "roster_id": 1},
            {"player_id": "p30", "round": 2, "roster_id": 1},
            {"player_id": "p50", "round": 1, "roster_id": 1},
        ],
    )
    base.update(kw)
    return keepers.build_keeper_report(**base)


def test_surplus_uses_last_draft_round_and_flags_declared_keeper():
    r = _report()
    p0 = r["players"]["p0"]
    assert p0["is_keeper"] and p0["cost_round"] == 8 and p0["surplus"] > 0
    assert r["players"]["p50"]["surplus"] < 0
    assert r["players"]["undrafted"]["cost_round"] is None and r["players"]["undrafted"]["surplus"] is None
    assert r["unpriced_count"] == 1


def test_recommendations_capped_at_keep_count_and_positive_only():
    r = _report()
    assert r["keep_count"] == 2 and r["keep_count_basis"] == "league_setting"
    assert r["recommended_ids"][0] == "p0"
    assert "p50" not in r["recommended_ids"]


def test_round_penalty_lowers_cost_round():
    r = _report(round_penalty=1)
    assert r["players"]["p0"]["cost_round"] == 7
    assert r["players"]["p50"]["cost_round"] == 1


def test_keeper_pick_round_wins_and_previous_draft_overrides_low_setting():
    cur = [{"player_id": "p0", "round": 3, "roster_id": 1, "is_keeper": True}]
    prev = [{"player_id": f"x{i}", "round": 1, "roster_id": 1, "is_keeper": True} for i in range(3)]
    r = _report(current_picks=cur, max_keepers=1, previous_picks=prev)
    assert r["players"]["p0"]["cost_source"] == "keeper_pick" and r["players"]["p0"]["kept_round"] == 3
    assert r["keep_count"] == 3 and r["keep_count_basis"] == "previous_draft"


def test_empty_frame():
    r = _report(valued=pd.DataFrame())
    assert r["candidates"] == [] and r["keep_count"] == 0


def test_keepers_endpoint_non_keeper_league(monkeypatch):
    from tests.test_mobile_api_service import _TRADE_ANALYZER_LEAGUE, _client

    client = _client(monkeypatch)
    auth = Mock(status_code=200)
    auth.json.return_value = {"id": "user-123", "email": "gm@example.com"}
    prof = Mock(status_code=200)
    prof.json.return_value = [{"entitlement": "free", "sleeper_username": "gm_dynasty"}]
    with patch_http("get", side_effect=[auth, prof]):
        with patch("modules.sleeper_leagues.resolve_sleeper_user_id", return_value="u1"):
            with patch(
                "modules.sleeper.get_rosters",
                return_value=[{"roster_id": 1, "owner_id": "u1", "players": ["a"]}],
            ):
                with patch("modules.sleeper.get_league", return_value=_TRADE_ANALYZER_LEAGUE):
                    r = client.get("/v1/leagues/abc/keepers", headers={"Authorization": "Bearer good-token"})
    assert r.status_code == 200
    assert r.json()["is_keeper_league"] is False


def _get_keepers_with_settings(monkeypatch, settings_result):
    from tests.test_mobile_api_service import _TRADE_ANALYZER_LEAGUE, _client, _fake_roster_frame

    league = {
        **_TRADE_ANALYZER_LEAGUE,
        "previous_league_id": "prev",
        "settings": {**_TRADE_ANALYZER_LEAGUE.get("settings", {}), "type": 1, "max_keepers": 2},
    }
    client = _client(monkeypatch)
    monkeypatch.setattr("modules.account_store.fetch_user_settings", lambda *a, **k: settings_result)
    auth = Mock(status_code=200)
    auth.json.return_value = {"id": "user-123", "email": "gm@example.com"}
    prof = Mock(status_code=200)
    prof.json.return_value = [{"entitlement": "free", "sleeper_username": "gm_dynasty"}]
    roster = {"roster_id": 1, "owner_id": "u1", "players": ["my1", "my2", "my3"], "keepers": ["my1"]}
    drafts = {"abc": [], "prev": [{"draft_id": "d1", "season": "2025"}]}
    picks = [{"player_id": "my1", "round": 9, "roster_id": 1}, {"player_id": "my2", "round": 1, "roster_id": 1}]
    with patch_http("get", side_effect=[auth, prof]):
        with patch("modules.sleeper_leagues.resolve_sleeper_user_id", return_value="u1"):
            with patch("modules.sleeper.get_rosters", return_value=[roster]):
                with patch("modules.sleeper.get_league", return_value=league):
                    with patch("modules.sleeper.get_league_drafts", side_effect=lambda lid: drafts.get(lid, [])):
                        with patch("modules.sleeper.get_draft_picks", return_value=picks):
                            with patch("modules.rankings.load_players", return_value=_fake_roster_frame()):
                                with patch(
                                    "modules.player_eligibility.filter_current_fantasy_players",
                                    side_effect=lambda df, **kwargs: df,
                                ):
                                    r = client.get(
                                        "/v1/leagues/abc/keepers", headers={"Authorization": "Bearer good-token"}
                                    )
    return r


def test_keepers_endpoint_keeper_league(monkeypatch):
    r = _get_keepers_with_settings(monkeypatch, ({"settings": {}}, ""))
    body = r.json()
    assert r.status_code == 200 and body["is_keeper_league"] is True
    assert body["players"]["my1"]["is_keeper"] and body["players"]["my1"]["cost_round"] == 9
    assert body["keep_count"] == 2 and "estimate_note" in body


def test_keepers_endpoint_is_a_retryable_503_when_the_penalty_cannot_be_read(monkeypatch):
    r = _get_keepers_with_settings(monkeypatch, ({}, "Could not reach Supabase table storage."))
    assert r.status_code == 503
    assert r.json()["degraded_reason"] == "keeper_settings_failed" and r.headers["Retry-After"]


def test_keeper_adjusted_values_reward_surplus_and_skip_unknown_cost():
    prev = [
        {"player_id": "p0", "round": 8, "roster_id": 1},
        {"player_id": "p50", "round": 1, "roster_id": 1},
    ]
    adj = keepers.keeper_adjusted_values(
        valued=_valued(), score_field="dynasty_score", num_teams=10, current_picks=[], previous_picks=prev
    )
    assert 10000 < adj["p0"] <= 10000 * 1.25
    assert adj["p50"] < 10000 - 50 * 100
    assert "p30" not in adj  # no known cost -> normal value
    out = keepers.apply_keeper_values(_valued(), "dynasty_score", adj)
    assert out.loc[out.player_id == "p30", "dynasty_score"].iloc[0] == 10000 - 3000


def test_stored_round_penalty_reads_user_settings_and_falls_back_to_zero():
    from services import mobile_api_service as svc

    blob = {"settings": {"keeper_round_penalty_by_league": {"L1": 2, "L2": 99}}}
    with patch.object(svc.account_store, "fetch_user_settings", return_value=(blob, "")):
        assert svc._stored_keeper_round_penalty({}, "u", "t", "L1") == 2
        assert svc._stored_keeper_round_penalty({}, "u", "t", "L2") == keepers.MAX_ROUND_PENALTY
        assert svc._stored_keeper_round_penalty({}, "u", "t", "other") == 0
    # No stored setting is 0; a failed read is NOT 0 (it would misprice and cache).
    with patch.object(svc.account_store, "fetch_user_settings", return_value=({}, "")):
        assert svc._stored_keeper_round_penalty({}, "u", "t", "L1") == 0
    assert svc._stored_keeper_round_penalty({}, "", "t", "L1") == 0
    with patch.object(svc.account_store, "fetch_user_settings", return_value=({}, "boom")):
        with pytest.raises(svc.model_status.KeeperPricingUnavailable):
            svc._stored_keeper_round_penalty({}, "u", "t", "L1")
    with patch.object(svc.account_store, "fetch_user_settings", side_effect=OSError("down")):
        with pytest.raises(svc.model_status.KeeperPricingUnavailable):
            svc._stored_keeper_round_penalty({}, "u", "t", "L1")


def test_trade_idea_penalty_is_zero_for_non_keeper_leagues_and_raises_for_keeper_lookup_failure():
    from services import mobile_api_service as svc

    user = {"id": "u", "_access_token": "t"}
    with patch.object(svc.sleeper, "get_league", return_value={"settings": {}}):
        assert svc._trade_idea_keeper_round_penalty(user, "L1") == 0
    keeper_league = {"settings": {"type": 1}}
    with patch.object(svc.sleeper, "get_league", return_value=keeper_league), patch.object(
        svc.league_value_settings, "detect_league_value_settings_from_payload", return_value={"_keeper_mode": True}
    ), patch.object(svc.account_store, "fetch_user_settings", return_value=({}, "boom")):
        with pytest.raises(svc.model_status.KeeperPricingUnavailable):
            svc._trade_idea_keeper_round_penalty(user, "L1")


def test_round_penalty_never_raises_adjusted_value_and_is_clamped():
    prev = [{"player_id": "p0", "round": 8, "roster_id": 1}]
    kwargs = dict(valued=_valued(), score_field="dynasty_score", num_teams=10, current_picks=[], previous_picks=prev)
    base = keepers.keeper_adjusted_values(**kwargs)
    pen = keepers.keeper_adjusted_values(**kwargs, round_penalty=3)
    assert pen["p0"] <= base["p0"]
    assert keepers.clamp_round_penalty(99) == keepers.MAX_ROUND_PENALTY


def test_keepers_endpoint_says_which_season_the_cost_rounds_come_from(monkeypatch):
    body = _get_keepers_with_settings(monkeypatch, ({"settings": {}}, "")).json()
    assert "Cost rounds are read from the" in body["estimate_note"]
    assert "draft." in body["estimate_note"]


def test_cost_basis_note_names_the_draft_season_and_the_unrenewed_case(monkeypatch):
    from services import mobile_api_service as svc

    monkeypatch.setattr(svc.sleeper, "get_league", lambda lid: {"season": "2025"})
    picks = [{"player_id": "a", "round": 2}]
    renewed = svc._keeper_cost_basis_note({"previous_league_id": "p", "status": "pre_draft"}, picks)
    assert renewed == "Cost rounds are read from the 2025 draft."
    unrenewed = svc._keeper_cost_basis_note({"previous_league_id": "p", "status": "complete"}, picks)
    assert unrenewed.startswith("Cost rounds are read from the 2025 draft.") and "not rolled into a new season" in unrenewed
    assert "No earlier draft" in svc._keeper_cost_basis_note({"previous_league_id": "0"}, [])
