"""An empty roster says whether the draft could still be running: only a league before or during its draft may say that."""

from __future__ import annotations

from unittest.mock import Mock, patch

import pytest

from tests.supabase_http_patch import patch_http
from tests.test_mobile_api_service import _client


def _dashboard(monkeypatch, status, *, league_raises=False):
    from services import mobile_api_service

    client = _client(monkeypatch)
    auth = Mock(status_code=200)
    auth.json.return_value = {"id": "user-123", "email": "gm@example.com"}
    profile = Mock(status_code=200)
    profile.json.return_value = [{"entitlement": "free", "sleeper_username": "gm_dynasty"}]
    raw = Mock(side_effect=RuntimeError("down")) if league_raises else Mock(return_value={"status": status})
    with patch_http("get", side_effect=[auth, profile]), patch("modules.sleeper_leagues.resolve_sleeper_user_id", return_value="u1"), patch(
        "modules.sleeper.get_rosters", return_value=[{"roster_id": 1, "owner_id": "u1", "players": []}]
    ), patch.object(mobile_api_service.sleeper, "get_league", Mock(return_value={"status": status})), patch.object(
        mobile_api_service.sleeper, "get_league_raw", raw
    ):
        response = client.get("/v1/leagues/abc/dashboard", headers={"Authorization": "Bearer good-token"})
    assert response.status_code == 200
    return response.json(), raw


@pytest.mark.parametrize("status", ("in_season", "complete"))
def test_a_live_or_finished_league_with_no_players_does_not_offer_the_draft(monkeypatch, status):
    body, raw = _dashboard(monkeypatch, status)
    assert body["reason"] == "empty_roster" and body["league_status"] == status and body["this_week"] is None
    assert raw.call_count == 1  # one cached league read, nothing more


@pytest.mark.parametrize("status", ("pre_draft", "drafting"))
def test_a_league_before_or_in_its_draft_keeps_the_draft_action(monkeypatch, status):
    body, _ = _dashboard(monkeypatch, status)
    assert body["league_status"] == status and body["this_week"]["next_action"]["route"] == "draft_center"


def test_an_unreadable_league_status_keeps_the_old_answer_and_never_fails(monkeypatch):
    body, _ = _dashboard(monkeypatch, "", league_raises=True)
    assert body["reason"] == "empty_roster" and "league_status" not in body and body["this_week"]["next_action"]["route"] == "draft_center"
