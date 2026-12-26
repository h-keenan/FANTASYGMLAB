"""Pick lifecycle: open, locked, voided, settled. Pure; the caller supplies now.

A pick locks at its own game's tip-off (strict, server time). A scratch before
tip-off voids it. A postponed game reopens it. A void or a change never edits
history: the old pick is marked superseded and a new one takes its place.
"""

from __future__ import annotations

from dataclasses import replace
from datetime import datetime
from typing import Optional

from modules.nba.scoring import ScoringConfig, score_log
from modules.nba.types import (
    CANCELLED, FINAL, LOCKED, OPEN, OUT, POSTPONED, SCHEDULED, SETTLED, VOIDED,
    Game, GameLog, Pick)


class PickError(ValueError):
    """A change was refused (locked, settled, or the target already tipped)."""


def has_tipped(game: Game, now: datetime) -> bool:
    return now >= game.tip_utc


def eligible_games(games, team_id: str, now: datetime) -> list:
    """Games a pick could still point at: this team's, scheduled, not tipped."""
    out = [g for g in games
           if team_id in (g.home_team_id, g.away_team_id)
           and g.status == SCHEDULED and not has_tipped(g, now)]
    return sorted(out, key=lambda g: (g.tip_utc, g.game_id))


def reconcile(pick: Pick, game: Optional[Game], now: datetime,
              availability: str = "available", log: Optional[GameLog] = None,
              config: Optional[ScoringConfig] = None) -> Pick:
    """Advance one pick given the latest game, availability and box score."""
    if pick.superseded or pick.state in (SETTLED,) or game is None:
        return pick
    if game.status == CANCELLED:
        return pick if pick.state == VOIDED else replace(
            pick, state=VOIDED, void_reason="cancelled")
    if game.status == POSTPONED:
        # Reopen: changeable until the replacement tip-off is known and passes.
        if pick.state == VOIDED:
            return pick
        return replace(pick, state=OPEN, locked_at=None, reopened=True, void_reason="")
    if game.status == FINAL:
        if pick.state == VOIDED:
            return pick
        if log is None or not log.final:
            return pick if pick.state == LOCKED else replace(pick, state=LOCKED, locked_at=game.tip_utc)
        if log.dnp:
            return replace(pick, state=VOIDED, void_reason="dnp", points=0.0)
        if config is None:
            raise PickError("a scoring config is required to settle a pick")
        return replace(pick, state=SETTLED, points=score_log(log, config))
    # scheduled or live
    if pick.state == VOIDED:
        return pick
    if not has_tipped(game, now) and game.status == SCHEDULED:
        if pick.state == LOCKED:  # tip-off moved later: open again
            return replace(pick, state=OPEN, locked_at=None, reopened=True)
        if availability == OUT:
            return replace(pick, state=VOIDED, void_reason="late_scratch", points=0.0)
        return pick
    if pick.state == OPEN:
        return replace(pick, state=LOCKED, locked_at=game.tip_utc)
    return pick


def needs_repick(pick: Pick, game: Optional[Game]) -> bool:
    """True when the pick has no playable game and should be re-chosen."""
    if pick.superseded:
        return False
    if pick.state == VOIDED:
        return True
    return bool(game is not None and game.status != SCHEDULED
                and pick.state == OPEN and pick.reopened)


def replace_pick(old: Pick, game: Game, now: datetime, source: str,
                 reason_code: str, reason_text: str) -> tuple:
    """Supersede `old` with a pick on `game`. Returns (old_superseded, new)."""
    if old.state in (LOCKED, SETTLED) or old.superseded:
        raise PickError("pick is locked")
    if game.status != SCHEDULED or has_tipped(game, now):
        raise PickError("that game has already started")
    new = Pick(user_id=old.user_id, period_id=old.period_id, player_id=old.player_id,
               game_id=game.game_id, source=source, reason_code=reason_code,
               reason_text=reason_text, state=OPEN, reopened=old.reopened or old.state == VOIDED)
    return replace(old, superseded=True), new


def change_pick(old: Pick, current_game: Optional[Game], new_game: Game, now: datetime) -> tuple:
    """User changes a pick. Refused once the current pick's game has tipped."""
    if (current_game is not None and old.state == OPEN and current_game.status == SCHEDULED
            and has_tipped(current_game, now)):
        raise PickError("pick is locked")
    return replace_pick(old, new_game, now, "user", "user_choice", "Your choice")


def week_complete(picks) -> bool:
    """Every live pick is settled, or voided with no game left to re-pick."""
    live = [p for p in picks if not p.superseded]
    return all(p.state in (SETTLED, VOIDED) for p in live)
