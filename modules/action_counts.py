"""Server-side counts of main user actions, written only when the action really succeeded (2026-12-31).

Each count is one ``feature_use`` event (feature ``action_count``, action = the name below) carrying the hashed account key,
the client (``source_surface`` web or app, from the request headers the server already reads) and nothing else: never message
text, team or league names, or raw ids. Fire-and-forget: the emit runs on a background thread, every error is swallowed and
logged without personal data, and nothing here can slow down or fail a request.

``ActionCountMiddleware`` is pure ASGI. It only looks at the response of the few matched POST/PUT paths (small JSON bodies),
forwards every byte untouched, and decides success from the status code and the ``ok`` field the routes already answer with.
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any, Mapping

from modules import launch_analytics as la

_log = logging.getLogger(__name__)
FEATURE = "action_count"

# (method, path pattern, action name). Lineup set counts a manual save, not the auto-set button.
ACTION_ROUTES: tuple[tuple[str, "re.Pattern[str]", str], ...] = tuple(
    (method, re.compile(pattern), action)
    for method, pattern, action in (
        ("PUT", r"^/v1/sim/games/[^/]+/lineup$", "lineup_set"),
        ("POST", r"^/v1/sim/leagues/[^/]+/draft/start$", "draft_started"),
        ("POST", r"^/v1/sim/games$", "solo_game_started"),
        ("POST", r"^/v1/sim/lobbies$", "league_created"),
        # Not /enter: that reopens a league the person is already in.
        ("POST", r"^/v1/sim/lobbies/[^/]+/join$", "league_joined"),
        ("POST", r"^/v1/sim/leagues/[^/]+/join$", "league_joined"),
        ("POST", r"^/v1/sim/leagues/[^/]+/chat$", "chat_message_sent"),
        ("POST", r"^/v1/push/web/register$", "web_alerts_opt_in"),
    )
)
# A shared league takes every team move at one address, and the request's own ``kind`` says which. Only that word is read.
COMMAND_PATH = re.compile(r"^/v1/sim/leagues/[^/]+/commands$")
COMMAND_ACTIONS: dict[str, str] = {"lineup": "lineup_set"}
_COMMAND = "command"
_MAX_BODY = 64 * 1024


def action_for(method: str, path: str) -> str:
    for m, pattern, action in ACTION_ROUTES:
        if m == method and pattern.match(path):
            return action
    return _COMMAND if method == "POST" and COMMAND_PATH.match(path) else ""


def command_action(body: bytes) -> str:
    """The action a shared league command counts as, from its ``kind``; ``""`` for the ones that are not counted."""

    try:
        parsed = json.loads(body.decode("utf-8"))
    except Exception:
        return ""
    return COMMAND_ACTIONS.get(str(parsed.get("kind") or ""), "") if isinstance(parsed, Mapping) else ""


def succeeded(status: int, body: bytes) -> bool:
    """A 2xx answer whose JSON does not say it failed (``ok`` false, or a repeated send marked ``duplicate``)."""

    if not 200 <= int(status) < 300:
        return False
    try:
        parsed = json.loads(body.decode("utf-8")) if body else {}
    except Exception:
        return False
    if not isinstance(parsed, Mapping):
        return False
    if parsed.get("ok") is False or parsed.get("duplicate") is True or parsed.get("error"):
        return False
    return parsed.get("ok") is True or ("ok" not in parsed and not parsed.get("reason"))


def count(user_id: str, action: str, *, client: str = "", resolve=None) -> None:
    """Fire-and-forget; never raises. ``resolve`` (optional) turns a bearer token into the user id on the background thread, so
    a cache miss can never hold up the response."""

    try:
        la._spawn_background(lambda: _emit(user_id, action, client, resolve))
    except Exception:
        _log.warning("action count could not be scheduled")


def _emit(user_id: str, action: str, client: str, resolve=None) -> None:
    try:
        if resolve is not None:
            user_id = str(resolve(user_id) or "")
        acct = la.hash_account_id(user_id)
        if not acct:
            return
        state: dict[str, Any] = {"auth_session": {"user_id": user_id}, la.SESSION_ANON_KEY: acct}
        extra: dict[str, Any] = {"feature": FEATURE, "action": action, "result": "server"}
        la.track_event(
            "feature_use",
            props=la.build_context_props(state, source_surface=client or "server", extra=extra),
            state=state,
        )
    except Exception:
        _log.warning("action count failed")


def _bearer(headers: list[tuple[bytes, bytes]]) -> str:
    for key, value in headers:
        if key == b"authorization":
            scheme, _, token = value.decode("latin-1").strip().partition(" ")
            if scheme.lower() == "bearer":
                return token.strip()
    return ""


def _client_of(headers: list[tuple[bytes, bytes]]) -> str:
    for key, value in headers:
        if key == b"x-dgm-client" and value.strip():
            return "app"
    return "web"


class ActionCountMiddleware:
    def __init__(self, app, *, user_id_for=None):
        self.app = app
        self.user_id_for = user_id_for

    async def __call__(self, scope, receive, send):
        action = ""
        if scope.get("type") == "http":
            try:
                action = action_for(str(scope.get("method") or ""), str(scope.get("path") or ""))
            except Exception:
                action = ""
        if not action:
            await self.app(scope, receive, send)
            return
        state: dict[str, Any] = {"status": 0, "chunks": [], "size": 0, "over": False}
        headers = list(scope.get("headers") or ())
        asked: dict[str, Any] = {"chunks": [], "size": 0}

        async def watching_receive():
            message = await receive()
            try:
                if message.get("type") == "http.request" and asked["size"] <= _MAX_BODY:
                    chunk = message.get("body") or b""
                    asked["size"] += len(chunk)
                    asked["chunks"].append(chunk)
            except Exception:
                _log.warning("action count check failed")
            return message

        async def watching_send(message):
            try:
                if message.get("type") == "http.response.start":
                    state["status"] = int(message.get("status") or 0)
                elif message.get("type") == "http.response.body":
                    chunk = message.get("body") or b""
                    state["size"] += len(chunk)
                    if state["size"] > _MAX_BODY:
                        state["over"] = True
                    elif chunk:
                        state["chunks"].append(chunk)
                    if not message.get("more_body") and not state["over"]:
                        if succeeded(state["status"], b"".join(state["chunks"])):
                            token = _bearer(headers)
                            name = command_action(b"".join(asked["chunks"])) if action == _COMMAND else action
                            if token and name:
                                count(token, name, client=_client_of(headers), resolve=self.user_id_for)
            except Exception:
                _log.warning("action count check failed")
            await send(message)

        await self.app(scope, watching_receive if action == _COMMAND else receive, watching_send)
