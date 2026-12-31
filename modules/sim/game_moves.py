"""Fantasy Sim weekly recap extras (display only, derived, never part of the digest).

* ``your_moves``: 1-3 short factual lines about the user's own earlier decisions (a pickup, a trade, a hand-set lineup), read from the
  transactions and the week's points the engine already has. Nothing here is estimated: every number is a score from the week.
* ``rival_of`` / ``rival_line``: a deterministic rival for the user's team, from data already stored (head-to-head record, the
  season archives, the transaction log), so it carries across seasons with no new state.
"""

from __future__ import annotations

from typing import Any, Mapping

from modules.sim.types import is_pick_id

MAX_MOVES = 3
MOVE_WINDOW = 3  # a move is "recent" for this many weeks (the week it was made plus the two after)
MIN_MEETINGS = 2  # a most-played rival needs a real series


_SUFFIXES = {"jr", "jr.", "sr", "sr.", "ii", "iii", "iv", "v"}


def short_name(name: str | None) -> str:
    """"Jalen Pruitt" -> "J. Pruitt" (the same rule as game_wrapped.short_name, kept here so this module stays import-light)."""

    parts = str(name or "").split()
    if len(parts) < 2:
        return parts[0] if parts else ""
    last = " ".join(parts[-2:]) if parts[-1].lower() in _SUFFIXES and len(parts) > 2 else parts[-1]
    return f"{parts[0][0].upper()}. {last}"


def _f(v: float) -> str:
    return f"{v:.1f}"


def _recent_transactions(state: Any, week: int) -> list[dict[str, Any]]:
    """This season's transactions from the last ``MOVE_WINDOW`` weeks, newest first. The log spans seasons and carries only a week
    number, so the walk stops when the week jumps back up (a season boundary) instead of mixing seasons."""

    out: list[dict[str, Any]] = []
    prev = week
    for tx in reversed(state.transactions):
        w = int(tx.get("week", 0))
        if w > prev or w <= week - MOVE_WINDOW:
            break
        prev = w
        out.append(tx)
    return out


def _side(snap: Any, pids: list[str], pts: Mapping[str, float]) -> tuple[str, float] | None:
    """(label, points) for the players on one side of a trade; None when it holds no players (picks only)."""

    players = [p for p in pids if not is_pick_id(p) and p in snap.players]
    if not players:
        return None
    total = sum(pts.get(p, 0.0) for p in players)
    top = max(players, key=lambda p: (pts.get(p, 0.0), p))
    label = short_name(snap.players[top].name) if len(players) == 1 else f"{short_name(snap.players[top].name)} and {len(players) - 1} more"
    return label, total


def your_moves(snap: Any, state: Any, week: int, pts: Mapping[str, float], your_game: Mapping[str, Any] | None) -> list[dict[str, str]]:
    user = snap.user_team.tid
    lines: list[dict[str, str]] = []
    started = {r["player"]["id"] for r in (your_game or {}).get("starters", ()) if r.get("player") and r.get("flag") is None}
    recent = _recent_transactions(state, week)

    for tx in recent:  # pickups that played for you this week
        if tx.get("type") != "waiver" or tx.get("team") != user or tx.get("add") not in started:
            continue
        add = tx["add"]
        text = f"Your Week {tx['week']} pickup {short_name(snap.players[add].name)} scored {_f(pts.get(add, 0.0))} in your lineup."
        drop = tx.get("drop")
        if drop in snap.players and drop in pts and drop not in state.holdings(user):
            text = text[:-1] + f"; {short_name(snap.players[drop].name)}, who you dropped, scored {_f(pts[drop])}."
        lines.append({"kind": "pickup", "text": text})
        break

    for tx in recent:  # the latest trade, both sides' scoring this week
        if tx.get("type") != "trade" or user not in (tx.get("team_a"), tx.get("team_b")):
            continue
        mine_a = tx["team_a"] == user
        partner = snap.team(tx["team_b"] if mine_a else tx["team_a"]).name
        got = _side(snap, list(tx["get"] if mine_a else tx["give"]), pts)
        sent = _side(snap, list(tx["give"] if mine_a else tx["get"]), pts)
        if got is None or sent is None or got[1] + sent[1] <= 0:
            continue
        lines.append({"kind": "trade", "text": f"Your Week {tx['week']} trade with {partner}: {got[0]} scored {_f(got[1])} for you, {sent[0]} scored {_f(sent[1])} for them."})
        break

    g = your_game or {}
    manual = (state.seats.get(user) or {}).get("manual_week") if state.seats else state.manual_lineup_week  # a shared league marks it per seat
    if manual == week and g.get("result") == "loss" and g.get("optimal_pts") is not None:
        margin = round(g["opp_pts"] - g["your_pts"], 1)
        left = round(g["optimal_pts"] - g["your_pts"], 1)
        if margin > 0 and left > margin:
            lines.append({"kind": "lineup", "text": f"Your lineup left {_f(left)} points on the bench, more than the {_f(margin)} you lost by."})
    return lines[:MAX_MOVES]


def last_playoff_loss(state: Any, user: str) -> str | None:
    """The team that beat ``user`` in the most recent playoff game he lost this season, or None."""

    for entry in reversed(state.history):
        if entry.get("kind") != "playoff":
            continue
        for g in entry.get("games", ()):
            if user in (g["home"], g["away"]) and g.get("winner") not in (None, user):
                return g["away"] if g["home"] == user else g["home"]
    return None


def rival_of(snap: Any, state: Any) -> dict[str, Any] | None:
    """The user's rival: the most-played opponent (a series of at least two, then the closest game, then the id), else the team
    that knocked him out of the playoffs last time, else his latest trade partner. Deterministic, read from stored state."""

    user = snap.user_team.tid
    series = []
    for tid, rec in state.h2h_user.items():
        games = rec["w"] + rec["l"] + rec["t"]
        if games >= MIN_MEETINGS and tid != user:
            closest = rec["closest"][0] if rec.get("closest") else 999.0
            series.append((-games, closest, tid))
    if series:
        series.sort()
        tid = series[0][2]
        return {"team_id": tid, "name": snap.team(tid).name, "reason": "most_played", "meetings": -series[0][0]}
    for a in reversed(state.seasons):
        lost_to = (a.get("you") or {}).get("lost_to")
        if lost_to and lost_to != user:
            return {"team_id": lost_to, "name": snap.team(lost_to).name, "reason": "playoff_loss"}
    for tx in reversed(state.transactions):
        if tx.get("type") == "trade" and user in (tx.get("team_a"), tx.get("team_b")):
            tid = tx["team_b"] if tx["team_a"] == user else tx["team_a"]
            return {"team_id": tid, "name": snap.team(tid).name, "reason": "trade_partner"}
    return None


_WHY = {
    "most_played": lambda r: f"you have met {r['meetings']} times",
    "playoff_loss": lambda r: "they knocked you out of the playoffs",
    "trade_partner": lambda r: "your latest trade partner",
}


def rival_line(rival: Mapping[str, Any] | None, your_game: Mapping[str, Any] | None) -> dict[str, Any] | None:
    """The recap's rival entry, only in a week the rival is the opponent."""

    if not rival or not your_game or your_game.get("opponent_id") != rival["team_id"] or your_game.get("result") not in ("win", "loss", "tie"):
        return None
    verb = {"win": "You beat them", "loss": "They beat you", "tie": "You tied them"}[your_game["result"]]
    hi, lo = sorted((float(your_game["your_pts"]), float(your_game["opp_pts"])), reverse=True)  # the winner's score first
    text = f"Rival game: {rival['name']} ({_WHY[rival['reason']](rival)}). {verb} {_f(hi)} to {_f(lo)}."
    return {"team_id": rival["team_id"], "name": rival["name"], "reason": rival["reason"], "text": text}
