"""League rules a host sets BEFORE the draft: how many teams make the playoffs, and who picks first.

They sit next to the host's settings (modules/sim/friend_settings.py) but are kept apart on purpose: ``friend_settings.HOST_KEYS`` is the set
of choices ``GameSettings.parse`` checks (scoring and lineup), and those stay exactly as they were. These two are read when the league is
started (``league_core.league_snapshot`` and ``league_core.seat_order``), so they can only change while the lobby has not started: the
snapshot of players, schedule and teams is frozen at the draft and a rule that changed it afterwards would rewrite weeks already played.

Stored as ``{"playoff_teams": 6, "draft_order": {"mode": "lot"}}`` on the lobby and copied to the league. A lobby or league without it
plays what it always did (the engine's default playoff size, seats drawn by lot).
"""

from __future__ import annotations

import hashlib
from typing import Any, Mapping

from modules.sim.game_types import GameSettings, TEAM_COUNTS, playoff_rounds

DRAFT_ORDERS = ("lot", "set")
# The playoff sizes the engine plays correctly for each league size. The bracket pads to a power of two with byes for the top seeds
# (``game_engine.bracket_slots``), and every size below was played through to a champion in tests/test_sim_commissioner.py.
PLAYOFF_CHOICES: dict[int, tuple[int, ...]] = {8: (4, 6), 10: (4, 6, 8), 12: (4, 6, 8), 14: (4, 6, 8)}
_ORDER_TEXT = {"lot": "Drawn by lot when the league starts", "set": "Set by the commissioner"}


def default_playoff_teams(teams: int) -> int:
    return GameSettings.parse({"teams": teams}).playoff_teams


def playoff_choices(teams: int) -> tuple[int, ...]:
    return PLAYOFF_CHOICES.get(int(teams), (default_playoff_teams(int(teams)),))


def member_ref(league_id: str, user_id: str) -> str:
    """An opaque, stable name for one person in one league. A page can use it to order people before the seats are dealt. It cannot be
    turned back into the account, and it is different in every league."""

    return hashlib.sha256(f"member:{league_id}:{user_id}".encode()).hexdigest()[:12]


def season_weeks(teams: int, playoff_teams: int | None = None) -> int:
    """Weeks in a season of this size and playoff field (regular weeks plus playoff rounds)."""

    return GameSettings.parse({"teams": teams}).regular_weeks + playoff_rounds(playoff_teams or default_playoff_teams(teams))


def stored(row: Mapping[str, Any]) -> dict[str, Any]:
    """The rules a lobby or league row plays, completed with the defaults for anything it never stored."""

    raw = row.get("rules") or {}
    teams = int(row["teams"])
    pt = raw.get("playoff_teams")
    order = raw.get("draft_order") or {}
    mode = order.get("mode") if order.get("mode") in DRAFT_ORDERS else "lot"
    return {"playoff_teams": int(pt) if pt in playoff_choices(teams) else default_playoff_teams(teams),
            "draft_order": {"mode": mode, "order": [str(r) for r in order.get("order") or []] if mode == "set" else []}}


def say(key: str, value: Any, *, names: Mapping[str, str] | None = None) -> str:
    if key == "playoff_teams":
        return f"{value} teams"
    mode = value.get("mode", "lot")
    if mode == "set" and names:
        return "Set by the commissioner: " + ", ".join(names.get(r, "a manager") for r in value.get("order") or []) + "."
    return _ORDER_TEXT.get(mode, "Drawn by lot when the league starts")


def parse_playoff_teams(value: Any, teams: int) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value not in playoff_choices(teams):
        raise ValueError("playoff_teams must be one of: " + ", ".join(str(n) for n in playoff_choices(teams)) + ".")
    return int(value)


def parse_draft_order(value: Any, refs: list[str]) -> dict[str, Any]:
    """``{"mode": "lot"}`` or ``{"mode": "set", "order": [every person's ref, first pick first]}``."""

    if not isinstance(value, Mapping) or value.get("mode") not in DRAFT_ORDERS:
        raise ValueError("draft_order.mode must be lot or set.")
    if value["mode"] == "lot":
        return {"mode": "lot", "order": []}
    order = value.get("order")
    if not isinstance(order, list) or not all(isinstance(r, str) for r in order):
        raise ValueError("draft_order.order must be a list of member ids.")
    if len(set(order)) != len(order) or set(order) != set(refs):
        raise ValueError("draft_order.order must list every person in the lobby exactly once.")
    return {"mode": "set", "order": list(order)}


def options(teams: int) -> dict[str, Any]:
    return {"playoff_teams": {"choices": [{"id": n, "text": say("playoff_teams", n)} for n in playoff_choices(teams)],
                              "default": default_playoff_teams(teams)},
            "draft_order": {"choices": [{"id": m, "text": _ORDER_TEXT[m]} for m in DRAFT_ORDERS], "default": "lot"}}


__all__ = ["DRAFT_ORDERS", "PLAYOFF_CHOICES", "TEAM_COUNTS", "default_playoff_teams", "playoff_choices", "member_ref", "season_weeks", "stored",
           "say", "parse_playoff_teams", "parse_draft_order", "options"]
