"""The one "never played, no news" rule for every waiver recommendation.

coridian_ (product owner): "we just need to make sure that we're not recommending players that haven't played a
game ever and have no real news to back them up that they're even gonna play."

A waiver pickup with no recorded NFL game (this season or last) is never recommended unless a documented signal in
our own data says he is about to play:

* ``ahead_out``  the player ahead of him on his team's depth chart at his position is injured or out, and he is the
                 next healthy player in line for a starting slot;
* ``promoted``   his depth-chart slot moved up since the previous weekly snapshot (``modules.depth_chart_history``)
                 into a starting-level slot at his position.

Practice-squad status, a no-role depth-chart slot, a draft pedigree or a good projection are NOT news. No news signal
is inferred from anything else. Missing data is never read as "he has played": a row with no recorded games and no
documented news is excluded, which is also what happens to a veteran whose last two seasons have no games (career
games before that are not in the player frame, so they cannot be proven).

Callers use ``gate`` (drop the rows) or ``annotate`` (keep the rows, flag them). Every row that survives with zero
recorded games carries ``zero_game_news``, one short plain clause saying why he is recommended.
"""

from __future__ import annotations

import json
import os
from typing import Any, Mapping

import pandas as pd

from modules import injury_status
from modules.coerce import float_finite_or_none

NEWS_COLUMN = "zero_game_news"
BLOCKED_COLUMN = "never_played_blocked"
GAME_COLUMNS = frozenset({"games_played", "prior_games_played"})

# Healthy players at his position who may sit ahead of him and still leave him a starting-level slot.
STARTING_SLOTS = {"QB": 1, "RB": 1, "TE": 1, "K": 1, "WR": 3}

_REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


_num = float_finite_or_none


def _text(value: Any) -> str:
    if value is None:
        return ""
    try:
        if value != value:
            return ""
    except Exception:
        pass
    return str(value).strip()


def recorded_games(row: Mapping[str, Any]) -> float:
    """Games on record this season plus last season. 0 means none recorded (or no data, which is the same here)."""

    return (_num(row.get("games_played")) or 0.0) + (_num(row.get("prior_games_played")) or 0.0)


def has_played(row: Mapping[str, Any]) -> bool:
    return recorded_games(row) > 0


def _is_out(row: Mapping[str, Any]) -> bool:
    return bool(injury_status.is_unavailable(_text(row.get("status")), _text(row.get("injury_status"))))


def _order(row: Mapping[str, Any]) -> int | None:
    value = _num(row.get("depth_chart_order"))
    return int(value) if value is not None and value >= 1 else None


def _ahead_out_reason(row: Mapping[str, Any], players: pd.DataFrame | None) -> str:
    order = _order(row)
    team, pos = _text(row.get("team")).upper(), _text(row.get("position")).upper()
    if order is None or not team or pos not in STARTING_SLOTS or players is None or players.empty:
        return ""
    if not {"team", "position", "depth_chart_order", "player_id"}.issubset(players.columns):
        return ""
    pid = _text(row.get("player_id"))
    same = players[
        (players["team"].astype(str).str.upper() == team)
        & (players["position"].astype(str).str.upper() == pos)
        & (players["player_id"].astype(str) != pid)
    ]
    ahead = same[pd.to_numeric(same["depth_chart_order"], errors="coerce") < order].copy()
    ahead["_o"] = pd.to_numeric(ahead["depth_chart_order"], errors="coerce")
    ahead = ahead[ahead["_o"] >= 1].sort_values("_o")
    if ahead.empty:
        return ""
    out_rows = [r for r in ahead.to_dict("records") if _is_out(r)]
    healthy_ahead = len(ahead) - len(out_rows)
    if not out_rows or healthy_ahead >= STARTING_SLOTS[pos] or _is_out(row):
        return ""
    name = _text(out_rows[0].get("name")) or "The starter ahead of him"
    return f"{name} is out, so he is next in line at {pos}"


def _promotion_reason(row: Mapping[str, Any], snapshots: Mapping[str, Any] | None) -> str:
    order = _order(row)
    pos = _text(row.get("position")).upper()
    pid = _text(row.get("player_id"))
    if order is None or pos not in STARTING_SLOTS or not pid or not snapshots or _is_out(row):
        return ""
    weeks = sorted(k for k, v in snapshots.items() if isinstance(v, Mapping))
    if len(weeks) < 2:
        return ""
    previous = _num((snapshots[weeks[-2]] or {}).get(pid))
    if previous is None or previous <= order or order > STARTING_SLOTS[pos]:
        return ""
    return f"Moved up to {pos}{order} on the depth chart this week"


def news_reason(
    row: Mapping[str, Any], *, players: pd.DataFrame | None = None, snapshots: Mapping[str, Any] | None = None
) -> str:
    """The plain-words reason a player with no recorded game is still worth recommending, or "" when there is none."""

    return _ahead_out_reason(row, players) or _promotion_reason(row, snapshots)


def load_snapshots() -> dict:
    """The weekly depth-chart snapshots (``modules.depth_chart_history``); {} when missing or unreadable."""

    path = os.path.join(_REPO_ROOT, "data", "depth_chart_snapshots.json")
    try:
        with open(path, "r", encoding="utf-8") as handle:
            data = json.load(handle)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def annotate(
    frame: pd.DataFrame | None,
    *,
    players: pd.DataFrame | None = None,
    snapshots: Mapping[str, Any] | None = None,
) -> pd.DataFrame | None:
    """A copy with ``never_played_blocked`` (zero games, no news) and ``zero_game_news`` (the reason, "" if none).

    ``players`` is the full player frame (rostered players included) used to find the starter ahead of a candidate;
    when None the candidate frame itself is used. ``snapshots`` defaults to the weekly file, read only when a
    zero-game row actually needs it."""

    if frame is None or frame.empty:
        return frame
    out = frame.copy()
    if players is None and {BLOCKED_COLUMN, NEWS_COLUMN}.issubset(out.columns):
        return out  # already judged against the full player frame by an upstream caller
    if not GAME_COLUMNS.intersection(out.columns):
        # No game-count column at all: this is not the player table (every production frame carries them), so there is
        # nothing to judge. A row with the column but a missing value is judged below, and is excluded.
        out[BLOCKED_COLUMN] = False
        out[NEWS_COLUMN] = ""
        return out
    records = out.to_dict("records")
    blocked: list[bool] = []
    reasons: list[str] = []
    pool = players if players is not None else out
    loaded: dict[str, Any] | None = snapshots if snapshots is None else dict(snapshots)
    for row in records:
        if has_played(row):
            blocked.append(False)
            reasons.append("")
            continue
        reason = _ahead_out_reason(row, pool)
        if not reason:
            if loaded is None:
                loaded = load_snapshots()
            reason = _promotion_reason(row, loaded)
        blocked.append(not reason)
        reasons.append(reason)
    out[BLOCKED_COLUMN] = blocked
    out[NEWS_COLUMN] = reasons
    return out


def gate(
    frame: pd.DataFrame | None,
    *,
    players: pd.DataFrame | None = None,
    snapshots: Mapping[str, Any] | None = None,
) -> pd.DataFrame | None:
    """``frame`` without the players who have never played and have no real news; survivors carry their reason."""

    out = annotate(frame, players=players, snapshots=snapshots)
    if out is None or out.empty:
        return out
    return out[~out[BLOCKED_COLUMN].astype(bool)].copy()


def recommendable(row: Mapping[str, Any], *, players: pd.DataFrame | None = None, snapshots: Mapping[str, Any] | None = None) -> bool:
    return has_played(row) or bool(news_reason(row, players=players, snapshots=snapshots))
