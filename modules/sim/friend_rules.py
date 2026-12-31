"""League rules a host sets BEFORE the draft: how many teams make the playoffs, who picks first, the trade deadline and trade review.

They sit next to the host's settings (modules/sim/friend_settings.py) but are kept apart on purpose: ``friend_settings.HOST_KEYS`` is the set
of choices ``GameSettings.parse`` checks (scoring and lineup), and those stay exactly as they were. These two are read when the league is
started (``league_core.league_snapshot`` and ``league_core.seat_order``), so they can only change while the lobby has not started: the
snapshot of players, schedule and teams is frozen at the draft and a rule that changed it afterwards would rewrite weeks already played.

Stored as ``{"playoff_teams": 6, "draft_order": {"mode": "lot"}, "trade_deadline": 10, "trade_review": "none"}`` on the lobby and copied to the league.
An optional ``"waiver": {"mode": "rolling"}`` or ``{"mode": "bidding", "budget": 100}`` is stored only when the commissioner chose something other than
worst record first, so a league that never chose one has exactly the rules it always had (the engine reads it from the snapshot's settings, see
modules/sim/game_wire.py). A lobby or league without it plays what it always did (the engine's default playoff size, seats drawn by lot). The two trade rules
(modules/sim/friend_trades.py) are read at every trade, never by the simulation, so they cannot rewrite a played week; they are still
fixed at the draft, with the other rules, so nobody agrees to a trade under one rule and finds another later. A lobby or league that never
stored them plays the defaults: the engine's own deadline week and no review.
"""

from __future__ import annotations

import hashlib
from typing import Any, Mapping

from modules.sim import draft_config
from modules.sim.game_types import GameSettings, TEAM_COUNTS, playoff_rounds
from modules.sim.game_wire import BUDGETS as WAIVER_BUDGETS, DEFAULT_BUDGET as DEFAULT_WAIVER_BUDGET, MODES as WAIVER_MODES

DRAFT_ORDERS = ("lot", "set")
# The playoff sizes the engine plays correctly for each league size. The bracket pads to a power of two with byes for the top seeds
# (``game_engine.bracket_slots``), and every size below was played through to a champion in tests/test_sim_commissioner.py.
PLAYOFF_CHOICES: dict[int, tuple[int, ...]] = {8: (4, 6), 10: (4, 6, 8), 12: (4, 6, 8), 14: (4, 6, 8)}
_ORDER_TEXT = {"lot": "Drawn by lot when the league starts", "set": "Set by the commissioner"}
TRADE_REVIEWS = ("none", "commissioner")
TRADE_DEADLINE_WEEKS = (6, 8, 10, 12)  # regular season weeks; "none" keeps trading open until the playoffs start
NO_DEADLINE = "none"
_REVIEW_TEXT = {"none": "Trades go through when both managers agree", "commissioner": "The commissioner can approve or veto every trade"}


_WAIVER_TEXT = {"worst": "Worst record first", "rolling": "Rolling order", "bidding": "Bidding"}
_WAIVER_DETAIL = {"worst": "The team with the worst record settles its claims first, every week.",
                  "rolling": "The order starts with the last team to pick in the draft. A team that wins a claim goes to the back.",
                  "bidding": "Every team has a season budget and puts a hidden bid on a claim. The highest bid wins and pays its bid."}


def default_playoff_teams(teams: int) -> int:
    return GameSettings.parse({"teams": teams}).playoff_teams


def playoff_choices(teams: int) -> tuple[int, ...]:
    return PLAYOFF_CHOICES.get(int(teams), (default_playoff_teams(int(teams)),))


def default_trade_deadline(teams: int) -> int:
    return GameSettings.parse({"teams": teams}).trade_deadline_week


def trade_deadline_choices(teams: int) -> list[Any]:
    """The deadline weeks a league may pick: a few weeks inside the regular season, or none until the playoffs."""

    regular = GameSettings.parse({"teams": teams}).regular_weeks
    return [w for w in TRADE_DEADLINE_WEEKS if w < regular] + [NO_DEADLINE]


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
    deadline = raw.get("trade_deadline")
    out = {"playoff_teams": int(pt) if pt in playoff_choices(teams) else default_playoff_teams(teams),
           "draft_order": {"mode": mode, "order": [str(r) for r in order.get("order") or []] if mode == "set" else []},
           "trade_deadline": deadline if deadline in trade_deadline_choices(teams) and not isinstance(deadline, bool) else default_trade_deadline(teams),
           "trade_review": raw.get("trade_review") if raw.get("trade_review") in TRADE_REVIEWS else "none"}
    waiver = waiver_of(row)
    if waiver["mode"] != "worst":  # only a league that chose a waiver rule carries one
        out["waiver"] = {k: v for k, v in waiver.items() if v is not None}
    live = draft_config.stored_of(row)
    if live is not None:  # only a league whose commissioner chose a live draft carries one (modules/sim/draft_config.py)
        out["draft"] = live
    return out


def waiver_of(row: Mapping[str, Any]) -> dict[str, Any]:
    """The waiver rule a lobby or league plays: ``{"mode": "worst" | "rolling" | "bidding", "budget": 100 | 200 | None}``."""

    raw = (row.get("rules") or {}).get("waiver") or {}
    mode = raw.get("mode") if raw.get("mode") in WAIVER_MODES else "worst"
    budget = raw.get("budget") if raw.get("budget") in WAIVER_BUDGETS and not isinstance(raw.get("budget"), bool) else DEFAULT_WAIVER_BUDGET
    return {"mode": mode, "budget": budget if mode == "bidding" else None}


def waiver_text(waiver: Mapping[str, Any]) -> str:
    """The rule on one line, for the rules list and the join page."""

    if waiver["mode"] == "bidding":
        return f"Bidding: a budget of {waiver.get('budget') or DEFAULT_WAIVER_BUDGET} a season, the highest hidden bid wins"
    if waiver["mode"] == "rolling":
        return "Rolling order: a team that wins a claim goes to the back"
    return "Worst record first"


def say(key: str, value: Any, *, names: Mapping[str, str] | None = None) -> str:
    if key == "playoff_teams":
        return f"{value} teams"
    if key == "trade_deadline":
        return "No deadline until the playoffs" if value == NO_DEADLINE else f"After week {value}"
    if key == "trade_review":
        return _REVIEW_TEXT[value]
    if key == "waiver":
        return waiver_text(value)
    mode = value.get("mode", "lot")
    if mode == "set" and names:
        return "Set by the commissioner: " + ", ".join(names.get(r, "a manager") for r in value.get("order") or []) + "."
    return _ORDER_TEXT.get(mode, "Drawn by lot when the league starts")


def parse_waiver(mode: Any, budget: Any, old: Mapping[str, Any]) -> dict[str, Any]:
    """The commissioner's waiver choice. ``mode`` and ``budget`` are what the request carried (None = not sent); what was not sent stays as it
    was. A budget only goes with bidding."""

    new_mode = old["mode"] if mode is None else mode
    if isinstance(new_mode, bool) or new_mode not in WAIVER_MODES:
        raise ValueError("waiver_mode must be one of: " + ", ".join(WAIVER_MODES) + ".")
    if budget is not None and (isinstance(budget, bool) or budget not in WAIVER_BUDGETS):
        raise ValueError("waiver_budget must be one of: " + ", ".join(str(b) for b in WAIVER_BUDGETS) + ".")
    if budget is not None and new_mode != "bidding":
        raise ValueError("waiver_budget only goes with waiver_mode bidding.")
    if new_mode != "bidding":
        return {"mode": new_mode, "budget": None}
    return {"mode": "bidding", "budget": budget if budget is not None else (old.get("budget") or DEFAULT_WAIVER_BUDGET)}


def parse_playoff_teams(value: Any, teams: int) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value not in playoff_choices(teams):
        raise ValueError("playoff_teams must be one of: " + ", ".join(str(n) for n in playoff_choices(teams)) + ".")
    return int(value)


def parse_trade_deadline(value: Any, teams: int) -> Any:
    if isinstance(value, bool) or value not in trade_deadline_choices(teams):
        raise ValueError("trade_deadline must be one of: " + ", ".join(str(c) for c in trade_deadline_choices(teams)) + ".")
    return value


def parse_trade_review(value: Any) -> str:
    if value not in TRADE_REVIEWS:
        raise ValueError("trade_review must be none or commissioner.")
    return str(value)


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
            "draft_order": {"choices": [{"id": m, "text": _ORDER_TEXT[m]} for m in DRAFT_ORDERS], "default": "lot"},
            "trade_deadline": {"choices": [{"id": c, "text": say("trade_deadline", c)} for c in trade_deadline_choices(teams)],
                               "default": default_trade_deadline(teams)},
            "trade_review": {"choices": [{"id": m, "text": _REVIEW_TEXT[m]} for m in TRADE_REVIEWS], "default": "none"},
            "waiver": {"choices": [{"id": m, "text": _WAIVER_TEXT[m], "detail": _WAIVER_DETAIL[m]} for m in WAIVER_MODES], "default": "worst",
                       "budgets": list(WAIVER_BUDGETS), "default_budget": DEFAULT_WAIVER_BUDGET}}


__all__ = ["DRAFT_ORDERS", "PLAYOFF_CHOICES", "TEAM_COUNTS", "default_playoff_teams", "playoff_choices", "member_ref", "season_weeks", "stored",
           "say", "parse_playoff_teams", "parse_draft_order", "options", "default_trade_deadline", "trade_deadline_choices", "parse_trade_deadline",
           "parse_trade_review", "TRADE_REVIEWS", "NO_DEADLINE", "waiver_of", "waiver_text", "parse_waiver", "WAIVER_MODES", "WAIVER_BUDGETS"]
