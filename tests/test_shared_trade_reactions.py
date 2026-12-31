"""Emoji reactions on Community shared trades: counts, own reactions, hidden/missing trades, missing table."""

from __future__ import annotations

from pathlib import Path
from unittest.mock import Mock, patch

import pytest

from modules import community_shared_trades as cst
from modules import community_trades
from tests.supabase_http_patch import patch_http

TRADE_ID = "11111111-2222-3333-4444-555555555555"
OTHER_ID = "99999999-2222-3333-4444-555555555555"
AUTH = {"Authorization": "Bearer good-token"}
FIRE, LAUGH, CHART = "🔥", "😂", "📈"


def _client(monkeypatch):
    pytest.importorskip("httpx")
    from fastapi.testclient import TestClient

    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon-key-for-tests")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "service-key-for-tests")
    from services import mobile_api_service

    return TestClient(mobile_api_service.app)


def _resp(status=200, payload=None):
    response = Mock(status_code=status)
    response.json.return_value = payload if payload is not None else []
    return response


def _auth():
    return _resp(200, {"id": "user-123", "email": "gm@example.com"})


def _feed_row(trade_id=TRADE_ID, **extra):
    row = {
        "id": trade_id,
        "display_name": None,
        "send": [{"asset_type": "player", "name": "A", "position": "WR", "player_id": "100"}],
        "receive": [{"asset_type": "pick", "name": "2027 1st"}],
        "grade": "ACCEPT",
        "band": "LEAN ACCEPT",
        "why": "ok",
        "created_at": "2026-10-22T00:00:00Z",
        "hidden": False,
    }
    row.update(extra)
    return row


def _calls(mock_get, needle):
    return [c for c in mock_get.call_args_list if needle in c.args[0]]


def _router(feed=None, reactions=None, visible=None):
    """Answer each GET by URL, so the order of calls (and a cached sign-in) never matters."""

    def get(target, *args, **kwargs):
        if "/auth/v1/user" in target:
            return _auth()
        if "community_shared_trade_reactions" in target:
            if isinstance(reactions, list):
                return reactions.pop(0)
            return reactions
        if "community_shared_trades" in target and "id=eq." in target:
            return visible.pop(0) if isinstance(visible, list) else visible
        return feed.pop(0) if isinstance(feed, list) else feed

    return get


MISSING = {"code": "PGRST205", "message": "Could not find the table"}


# --- the list ----------------------------------------------------------------------------------------------------


def test_list_answers_counts_and_the_viewers_own_reactions_without_who_reacted(monkeypatch):
    client = _client(monkeypatch)
    reactions = _resp(
        200,
        [
            {"trade_id": TRADE_ID, "user_id": "user-123", "emoji": FIRE},
            {"trade_id": TRADE_ID, "user_id": "someone-else", "emoji": FIRE},
            {"trade_id": TRADE_ID, "user_id": "someone-else", "emoji": CHART},
            {"trade_id": TRADE_ID, "user_id": "user-123", "emoji": "🙂"},  # not one of the five: ignored
        ],
    )
    with patch_http("get", side_effect=_router(feed=_resp(200, [_feed_row()]), reactions=reactions)) as mock_get:
        body = client.get("/v1/community/shared-trades", headers=AUTH).json()
    assert body["reactions_available"] is True
    assert body["reaction_emoji"] == list(community_trades.COMMUNITY_REACTION_EMOJI)
    trade = body["trades"][0]
    assert trade["reactions"] == {FIRE: 2, CHART: 1}
    assert trade["my_reactions"] == [FIRE]
    text = str(body)
    assert "someone-else" not in text and "user_id" not in text
    # Counts are read with the service role, for exactly the listed trades.
    (call,) = _calls(mock_get, "community_shared_trade_reactions")
    assert call.args[0].endswith("/rest/v1/community_shared_trade_reactions")
    assert call.kwargs["params"]["trade_id"] == f"in.({TRADE_ID})"
    assert call.kwargs["headers"]["Authorization"] == "Bearer service-key-for-tests"


def test_someone_elses_reaction_is_not_mine(monkeypatch):
    client = _client(monkeypatch)
    reactions = _resp(200, [{"trade_id": TRADE_ID, "user_id": "someone-else", "emoji": LAUGH}])
    with patch_http("get", side_effect=_router(feed=_resp(200, [_feed_row()]), reactions=reactions)):
        trade = client.get("/v1/community/shared-trades", headers=AUTH).json()["trades"][0]
    assert trade["reactions"] == {LAUGH: 1}
    assert trade["my_reactions"] == []


def test_missing_reactions_table_keeps_the_list_and_says_reactions_are_unavailable(monkeypatch):
    client = _client(monkeypatch)
    with patch_http("get", side_effect=_router(feed=_resp(200, [_feed_row()]), reactions=_resp(404, MISSING))):
        body = client.get("/v1/community/shared-trades", headers=AUTH).json()
    assert body["available"] is True and body["reactions_available"] is False
    assert [t["id"] for t in body["trades"]] == [TRADE_ID]
    assert body["trades"][0]["reactions"] == {} and body["trades"][0]["my_reactions"] == []


def test_reactions_unavailable_when_the_service_key_is_not_set_or_the_read_fails(monkeypatch):
    client = _client(monkeypatch)
    # Patched, not env-deleted: the loader would otherwise fall back to a developer's local config file.
    monkeypatch.setattr(community_trades, "load_community_feed_config", lambda: community_trades.CommunityFeedConfig())
    with patch_http("get", side_effect=_router(feed=_resp(200, [_feed_row()]))):
        assert client.get("/v1/community/shared-trades", headers=AUTH).json()["reactions_available"] is False
    monkeypatch.undo()
    client = _client(monkeypatch)
    with patch_http("get", side_effect=_router(feed=_resp(200, [_feed_row()]), reactions=_resp(500, {}))):
        assert client.get("/v1/community/shared-trades", headers=AUTH).json()["reactions_available"] is False


def test_hidden_trades_are_not_listed_so_get_no_reaction_counts(monkeypatch):
    client = _client(monkeypatch)
    rows = [_feed_row(), _feed_row(OTHER_ID, hidden=True)]
    with patch_http("get", side_effect=_router(feed=_resp(200, rows), reactions=_resp(200, []))) as mock_get:
        body = client.get("/v1/community/shared-trades", headers=AUTH).json()
    assert [t["id"] for t in body["trades"]] == [TRADE_ID]
    assert _calls(mock_get, "community_shared_trade_reactions")[0].kwargs["params"]["trade_id"] == f"in.({TRADE_ID})"


def test_more_than_one_page_of_reaction_rows_is_all_counted(monkeypatch):
    monkeypatch.setattr(cst, "REACTION_PAGE", 2)
    client = _client(monkeypatch)
    page1 = _resp(200, [{"trade_id": TRADE_ID, "user_id": f"u{i}", "emoji": FIRE} for i in range(2)])
    page2 = _resp(200, [{"trade_id": TRADE_ID, "user_id": "u9", "emoji": FIRE}])
    with patch_http("get", side_effect=_router(feed=_resp(200, [_feed_row()]), reactions=[page1, page2])):
        assert client.get("/v1/community/shared-trades", headers=AUTH).json()["trades"][0]["reactions"] == {FIRE: 3}


def test_unavailable_feed_response_is_unchanged(monkeypatch):
    client = _client(monkeypatch)
    with patch_http("get", side_effect=_router(feed=_resp(404, MISSING))):
        assert client.get("/v1/community/shared-trades", headers=AUTH).json() == {"ok": True, "available": False, "trades": []}


# --- reacting ----------------------------------------------------------------------------------------------------


def test_react_requires_auth_and_checks_input(monkeypatch):
    client = _client(monkeypatch)
    url = f"/v1/community/shared-trades/{TRADE_ID}/react"
    assert client.post(url, json={"emoji": FIRE}).status_code == 401
    with patch_http("get", return_value=_auth()):
        assert client.post(url, json={"emoji": "🙂"}, headers=AUTH).status_code == 422
        assert client.post(url, json={"emoji": FIRE, "action": "toggle"}, headers=AUTH).status_code == 422
        assert client.post("/v1/community/shared-trades/not-a-uuid/react", json={"emoji": FIRE}, headers=AUTH).status_code == 422


def test_react_add_writes_only_the_callers_own_row_with_the_callers_token(monkeypatch):
    client = _client(monkeypatch)
    url = f"/v1/community/shared-trades/{TRADE_ID}/react"
    with patch_http("get", side_effect=_router(visible=_resp(200, [{"id": TRADE_ID}]))) as mock_get:
        with patch_http("post", return_value=_resp(201)) as mock_post:
            body = client.post(url, json={"emoji": FIRE, "action": "add"}, headers=AUTH).json()
    assert body == {"ok": True, "reason": ""}
    sent = mock_post.call_args.kwargs
    assert sent["json"] == {"trade_id": TRADE_ID, "user_id": "user-123", "emoji": FIRE}
    assert "community_shared_trade_reactions" in mock_post.call_args.args[0]
    assert "resolution=ignore-duplicates" in sent["headers"]["Prefer"]
    assert sent["headers"]["Authorization"] == "Bearer good-token"
    (visible,) = _calls(mock_get, "id=eq.")
    visible_url = visible.args[0]
    assert f"id=eq.{TRADE_ID}" in visible_url and "hidden=eq.false" in visible_url


def test_body_cannot_name_another_user(monkeypatch):
    client = _client(monkeypatch)
    url = f"/v1/community/shared-trades/{TRADE_ID}/react"
    with patch_http("get", side_effect=_router(visible=_resp(200, [{"id": TRADE_ID}]))):
        with patch_http("post", return_value=_resp(201)) as mock_post:
            client.post(url, json={"emoji": FIRE, "user_id": "victim"}, headers=AUTH)
    assert mock_post.call_args.kwargs["json"]["user_id"] == "user-123"


def test_react_remove_deletes_only_the_callers_row(monkeypatch):
    client = _client(monkeypatch)
    url = f"/v1/community/shared-trades/{TRADE_ID}/react"
    with patch_http("get", side_effect=_router(visible=_resp(200, [{"id": TRADE_ID}]))):
        with patch_http("delete", return_value=_resp(204)) as mock_delete:
            body = client.post(url, json={"emoji": FIRE, "action": "remove"}, headers=AUTH).json()
    assert body["ok"] is True
    target = mock_delete.call_args.args[0]
    assert f"trade_id=eq.{TRADE_ID}" in target and "user_id=eq.user-123" in target and "emoji=eq.%F0%9F%94%A5" in target


def test_react_to_a_hidden_or_missing_trade_is_refused_and_writes_nothing(monkeypatch):
    client = _client(monkeypatch)
    url = f"/v1/community/shared-trades/{TRADE_ID}/react"
    with patch_http("get", side_effect=_router(visible=_resp(200, []))):
        with patch_http("post") as mock_post:
            response = client.post(url, json={"emoji": FIRE}, headers=AUTH)
    assert response.status_code == 404
    mock_post.assert_not_called()


def test_repeat_taps_are_harmless(monkeypatch):
    client = _client(monkeypatch)
    url = f"/v1/community/shared-trades/{TRADE_ID}/react"

    def get(target, *args, **kwargs):
        return _auth() if "/auth/v1/user" in target else _resp(200, [{"id": TRADE_ID}])

    with patch_http("get", side_effect=get):
        with patch_http("post", return_value=_resp(201)) as mock_post:
            first = client.post(url, json={"emoji": FIRE}, headers=AUTH).json()
            second = client.post(url, json={"emoji": FIRE}, headers=AUTH).json()
        assert first == second == {"ok": True, "reason": ""}
        assert mock_post.call_count == 2  # the unique key ignores the duplicate; each tap is a plain upsert
        with patch_http("delete", return_value=_resp(204)):
            assert client.post(url, json={"emoji": FIRE, "action": "remove"}, headers=AUTH).json()["ok"] is True
            assert client.post(url, json={"emoji": FIRE, "action": "remove"}, headers=AUTH).json()["ok"] is True


def test_react_with_missing_table_fails_soft(monkeypatch):
    client = _client(monkeypatch)
    url = f"/v1/community/shared-trades/{TRADE_ID}/react"
    with patch_http("get", side_effect=_router(visible=_resp(200, [{"id": TRADE_ID}]))):
        with patch_http("post", return_value=_resp(404, MISSING)):
            assert client.post(url, json={"emoji": FIRE}, headers=AUTH).json() == {"ok": False, "reason": "not_available"}


def test_react_falls_back_to_the_table_before_the_privacy_view_exists(monkeypatch):
    client = _client(monkeypatch)
    url = f"/v1/community/shared-trades/{TRADE_ID}/react"
    with patch_http("get", side_effect=_router(visible=[_resp(404, MISSING), _resp(200, [{"id": TRADE_ID}])])) as mock_get:
        with patch_http("post", return_value=_resp(201)):
            assert client.post(url, json={"emoji": FIRE}, headers=AUTH).json()["ok"] is True
    assert "community_shared_trades?" in _calls(mock_get, "id=eq.")[-1].args[0]


# --- the SQL and the emoji ---------------------------------------------------------------------------------------


def test_sql_matches_the_existing_reactions_table_and_can_run_twice():
    docs = Path(__file__).resolve().parents[1] / "docs"
    sql = (docs / "supabase_shared_trade_reactions.sql").read_text(encoding="utf-8")
    assert "create table if not exists public.community_shared_trade_reactions" in sql
    assert "references public.community_shared_trades(id) on delete cascade" in sql
    assert "references auth.users(id) on delete cascade" in sql
    assert "unique (trade_id, user_id, emoji)" in sql
    assert "enable row level security" in sql
    assert sql.count("drop policy if exists") == sql.count("create policy") == 3
    assert "to anon" not in sql and "for update" not in sql
    assert sql.count("using (auth.uid() = user_id)") == 2 and "with check (auth.uid() = user_id)" in sql
    check_line = next(line for line in sql.splitlines() if "check (emoji in" in line)
    for emoji in community_trades.COMMUNITY_REACTION_EMOJI:
        assert f"'{emoji}'" in check_line
    assert "create index if not exists" in sql
    assert cst.REACTION_EMOJI == community_trades.COMMUNITY_REACTION_EMOJI


# --- team on assets and plain stored reasons -------------------------------------------------------------------


def test_team_is_kept_when_sent_and_looked_up_when_missing_and_absent_when_unknown():
    row = {
        "id": TRADE_ID,
        "send": [
            {"asset_type": "player", "name": "A", "player_id": "100", "team": "phi"},
            {"asset_type": "player", "name": "B", "player_id": "200"},
            {"asset_type": "player", "name": "C", "player_id": "300"},
            {"asset_type": "pick", "name": "2027 1st"},
        ],
        "receive": [],
    }
    teams = {"200": "DAL"}
    item = cst.project_item(row, "", lambda pid: teams.get(pid, ""))
    assert [a.get("team") for a in item["send"]] == ["PHI", "DAL", None, None]


def test_served_reason_text_is_plain_but_nothing_else_changes():
    old = "Helps because it wins on raw value. net +0 lineup pts over Weeks 9-17. Posture rebuild weights real lineup points x1.05."
    item = cst.project_item({"id": TRADE_ID, "why": old, "grade": "ACCEPT", "band": "B"}, "")
    assert item["why"] == "Helps because it wins on raw value."
    assert item["grade"] == "ACCEPT" and item["band"] == "B"
