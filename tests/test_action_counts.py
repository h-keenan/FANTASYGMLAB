"""Main-action counts: written only when the action really succeeded, never with text or names."""

from __future__ import annotations

import asyncio
import json

from modules import action_counts as ac
from modules import launch_analytics as la


def test_paths_map_to_actions_and_auto_lineup_is_not_a_manual_set():
    assert ac.action_for("PUT", "/v1/sim/games/g1/lineup") == "lineup_set"
    assert ac.action_for("POST", "/v1/sim/games/g1/lineup/auto") == ""
    assert ac.action_for("POST", "/v1/sim/leagues/L/chat") == "chat_message_sent"
    assert ac.action_for("POST", "/v1/sim/leagues/L/chat/read") == ""
    assert ac.action_for("POST", "/v1/push/web/register") == "web_alerts_opt_in"
    assert ac.action_for("GET", "/v1/push/web/register") == ""


def test_success_needs_a_2xx_and_no_failure_flag():
    body = lambda d: json.dumps(d).encode()
    assert ac.succeeded(200, body({"ok": True}))
    assert not ac.succeeded(200, body({"ok": False, "reason": "not_yours"}))
    assert not ac.succeeded(200, body({"ok": True, "duplicate": True}))
    assert not ac.succeeded(500, body({"ok": True}))
    assert not ac.succeeded(200, b"not json")


def _run(_unused, method, path, status, payload, auth=True):
    sent = []

    async def app(scope, receive, send):
        await send({"type": "http.response.start", "status": status, "headers": []})
        await send({"type": "http.response.body", "body": json.dumps(payload).encode()})

    async def send(message):
        sent.append(message)

    scope = {"type": "http", "method": method, "path": path, "headers": [(b"authorization", b"Bearer tok")] if auth else []}
    asyncio.run(ac.ActionCountMiddleware(app, user_id_for=lambda t: "user-1")(scope, None, send))
    return sent


def test_middleware_counts_only_real_successes_without_touching_the_response(monkeypatch, tmp_path):
    monkeypatch.setattr(la, "ENABLED", True)
    monkeypatch.setenv("DYNASTYGM_ANALYTICS_ENV", "production")
    monkeypatch.setattr(la, "ANALYTICS_PATH", str(tmp_path / "e.jsonl"))
    monkeypatch.setattr(la, "_spawn_background", lambda fn: fn())
    monkeypatch.setattr(la, "_queue_supabase_write", lambda payload: None)
    sent = _run(None, "POST", "/v1/sim/leagues/L/chat", 200, {"ok": True, "message": "secret text"})
    assert [m["type"] for m in sent] == ["http.response.start", "http.response.body"]
    _run(None, "POST", "/v1/sim/leagues/L/chat", 200, {"ok": False, "reason": "muted"})
    _run(None, "POST", "/v1/sim/leagues/L/join", 500, {"ok": True})
    _run(None, "POST", "/v1/sim/leagues/L/chat", 200, {"ok": True}, auth=False)
    rows = [json.loads(x) for x in (tmp_path / "e.jsonl").read_text().splitlines()]
    assert len(rows) == 1
    props = rows[0]["props"]
    assert props["feature"] == "action_count" and props["action"] == "chat_message_sent"
    blob = json.dumps(rows[0])
    assert "secret text" not in blob and "user-1" not in blob and "/L/" not in blob
