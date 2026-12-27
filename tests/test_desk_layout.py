"""modules.desk_layout and its place in GET/POST /v1/preferences."""

from __future__ import annotations

from unittest.mock import Mock

import pytest

from modules import desk_layout as dl
from tests.supabase_http_patch import patch_http


def _ids(layout):
    return [s["id"] for s in layout["sections"]]


def test_default_layout_has_every_known_section_once():
    layout = dl.default_layout()
    assert _ids(layout) == list(dl.KNOWN_IDS) and len(set(_ids(layout))) == len(dl.KNOWN_IDS)
    assert {s["id"]: s["on"] for s in layout["sections"]}["news"] is True
    assert {s["id"]: s["on"] for s in layout["sections"]}["player_value_changes"] is False


def test_unknown_ids_and_duplicates_and_junk_are_ignored():
    out = dl.normalize_layout(
        {"sections": [{"id": "news", "on": True}, {"id": "bogus", "on": True}, {"id": "news", "on": False}, "x", 7, {"on": True}]}
    )
    assert "bogus" not in _ids(out)
    assert _ids(out).count("news") == 1 and {s["id"]: s["on"] for s in out["sections"]}["news"] is True
    assert dl.normalize_layout("nonsense") == dl.default_layout()
    assert dl.normalize_layout(None) == dl.default_layout()


def test_a_section_added_later_joins_at_its_default_position():
    saved = {"sections": [{"id": i, "on": True} for i in reversed(dl.KNOWN_IDS) if i != "player_value_changes"]}
    out = dl.normalize_layout(saved)
    ids = _ids(out)
    assert set(ids) == set(dl.KNOWN_IDS)
    # placed right after its default predecessor (the saved list is reversed here, so learn is already placed)
    assert ids.index("player_value_changes") == ids.index("learn") + 1
    assert {s["id"]: s["on"] for s in out["sections"]}["player_value_changes"] is False


def test_size_is_capped():
    flood = {"sections": [{"id": "news", "on": True}] * 500 + [{"id": "waiver_targets", "on": False}] * 500}
    assert len(dl.normalize_layout(flood)["sections"]) == len(dl.KNOWN_IDS)


def test_stored_layout_round_trips_with_updated_at():
    stored = dl.layout_to_store({"sections": [{"id": "news", "on": True}]}, now_ms=1234)
    assert stored["updated_at"] == 1234
    assert dl.layout_for_response(stored)["updated_at"] == 1234
    assert dl.layout_for_response(None) is None and dl.layout_for_response({}) is None


def _client(monkeypatch):
    pytest.importorskip("httpx")
    from fastapi.testclient import TestClient

    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon-key-for-tests")
    from services import mobile_api_service

    return TestClient(mobile_api_service.app)


def _post(client, settings, body):
    auth = Mock(status_code=200)
    auth.json.return_value = {"id": "user-123", "email": "gm@example.com"}
    current = Mock(status_code=200)
    current.json.return_value = [{"user_id": "user-123", "settings": settings}]
    with patch_http("get", side_effect=[auth, current]):
        with patch_http("post", return_value=Mock(status_code=200)) as mock_post:
            response = client.post("/v1/preferences", json=body, headers={"Authorization": "Bearer good-token"})
    return response, mock_post.call_args.kwargs["json"]["settings"]


def test_saving_the_layout_keeps_every_other_setting(monkeypatch):
    global client
    client = _client(monkeypatch)
    other = {"experience_level": "advanced", "push_categories": {"a": True}, "theme_mode": "light"}
    response, saved = _post(client, other, {"desk_layout": {"sections": [{"id": "news", "on": True}, {"id": "zzz", "on": True}]}})
    assert response.status_code == 200
    assert saved["experience_level"] == "advanced" and saved["push_categories"] == {"a": True} and saved["theme_mode"] == "light"
    assert "zzz" not in _ids(saved["desk_layout"]) and _ids(saved["desk_layout"]).count("news") == 1
    assert {"id": "news", "on": True} in response.json()["desk_layout"]["sections"]


def test_a_save_without_a_layout_leaves_the_saved_layout_alone_and_reset_clears_it(monkeypatch):
    global client
    client = _client(monkeypatch)
    mine = dl.layout_to_store({"sections": [{"id": "news", "on": True}]}, now_ms=5)
    _, saved = _post(client, {"desk_layout": mine}, {"experience_level": "beginner"})
    assert saved["desk_layout"] == mine and saved["experience_level"] == "beginner"
    response, saved = _post(client, {"desk_layout": mine}, {"desk_layout": {"reset": True}})
    assert "desk_layout" not in saved and response.json()["desk_layout"] is None


def test_get_returns_none_for_an_account_that_never_saved_a_layout(monkeypatch):
    client = _client(monkeypatch)
    auth = Mock(status_code=200)
    auth.json.return_value = {"id": "user-123", "email": "gm@example.com"}
    current = Mock(status_code=200)
    current.json.return_value = [{"user_id": "user-123", "settings": {}}]
    with patch_http("get", side_effect=[auth, current]):
        body = client.get("/v1/preferences", headers={"Authorization": "Bearer good-token"}).json()
    assert body["desk_layout"] is None
