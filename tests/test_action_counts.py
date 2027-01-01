"""Main-action counts: written only when the action really succeeded, never with text or names."""

from __future__ import annotations

import asyncio
import json
import re
from pathlib import Path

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


def _written(monkeypatch, tmp_path):
    monkeypatch.setattr(la, "ENABLED", True)
    monkeypatch.setenv("DYNASTYGM_ANALYTICS_ENV", "production")
    monkeypatch.setattr(la, "ANALYTICS_PATH", str(tmp_path / "e.jsonl"))
    monkeypatch.setattr(la, "_spawn_background", lambda fn: fn())
    monkeypatch.setattr(la, "_queue_supabase_write", lambda payload: None)

    def actions():
        file = tmp_path / "e.jsonl"
        return [json.loads(x)["props"]["action"] for x in file.read_text().splitlines()] if file.exists() else []

    return actions


def _command(kind, answer):
    """A shared league command whose body arrives in two pieces; the app must still read all of it."""
    body = json.dumps({"kind": kind, "command_id": "abcdefgh", "slots": []}).encode()
    pieces = [{"type": "http.request", "body": body[:9], "more_body": True}, {"type": "http.request", "body": body[9:], "more_body": False}]
    got = []

    async def app(scope, receive, send):
        while True:
            message = await receive()
            got.append(message["body"])
            if not message["more_body"]:
                break
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": json.dumps(answer).encode()})

    async def receive():
        return pieces.pop(0)

    async def send(_message):
        return None

    scope = {"type": "http", "method": "POST", "path": "/v1/sim/leagues/L/commands", "headers": [(b"authorization", b"Bearer tok")]}
    asyncio.run(ac.ActionCountMiddleware(app, user_id_for=lambda t: "user-1")(scope, receive, send))
    assert b"".join(got) == body


def test_a_friends_league_lineup_counts_and_other_commands_do_not(monkeypatch, tmp_path):
    actions = _written(monkeypatch, tmp_path)
    _command("claim", {"ok": True})
    _command("lineup", {"ok": False, "reason": "week_locked"})
    _command("lineup", {"ok": True, "duplicate": True})
    assert actions() == []
    _command("lineup", {"ok": True})
    assert actions() == ["lineup_set"]


def test_reopening_a_league_is_not_joining_it():
    assert ac.action_for("POST", "/v1/sim/lobbies/ABC/enter") == ""
    assert ac.action_for("POST", "/v1/sim/lobbies/ABC/join") == "league_joined"


def test_every_counted_address_is_a_real_route():
    """A pattern that matches nothing counts nothing and nobody notices, so each one is checked against the routes as written."""
    root = Path(__file__).resolve().parents[1]
    routes = set()
    for file in (root / "modules" / "sim").glob("*.py"):
        for method, path in re.findall(r'@\w+\.(get|post|put)\("([^"]+)"', file.read_text()):
            routes.add((method.upper(), "/v1/sim" + re.sub(r"\{[^}]+\}", "x1", path)))
    for method, path in re.findall(r'@app\.(post|put)\("([^"]+)"', (root / "services" / "mobile_api_service.py").read_text()):
        routes.add((method.upper(), re.sub(r"\{[^}]+\}", "x1", path)))
    assert len(routes) > 100
    for method, pattern, action in (*ac.ACTION_ROUTES, ("POST", ac.COMMAND_PATH, "command")):
        assert [r for r in routes if r[0] == method and pattern.match(r[1])], f"{action}: {pattern.pattern} matches no route"
