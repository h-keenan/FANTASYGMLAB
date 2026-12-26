"""Plain data types shared by the basketball modules."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Optional

# Game statuses, as stored in bb_game.status.
SCHEDULED, LIVE, FINAL, POSTPONED, CANCELLED = (
    "scheduled", "live", "final", "postponed", "cancelled")

# Pick states, as stored in bb_pick.state.
OPEN, LOCKED, VOIDED, SETTLED = "open", "locked", "voided", "settled"

# Availability labels from the provider.
AVAILABLE, QUESTIONABLE, OUT = "available", "questionable", "out"


@dataclass(frozen=True)
class Team:
    team_id: str
    abbr: str
    name: str


@dataclass(frozen=True)
class Player:
    player_id: str
    team_id: str
    name: str
    pos: str = ""


@dataclass(frozen=True)
class Game:
    game_id: str
    home_team_id: str
    away_team_id: str
    tip_utc: datetime  # timezone-aware; can change, always re-read
    status: str = SCHEDULED


@dataclass(frozen=True)
class Period:
    period_id: str
    label: str
    start_utc: datetime
    end_utc: datetime
    kind: str  # "week" or "skip"
    game_ids: tuple = ()


@dataclass(frozen=True)
class GameLog:
    game_id: str
    player_id: str
    minutes: float = 0.0
    stats: Optional[dict] = None  # stat name -> value, e.g. {"pts": 20}
    dnp: bool = False
    final: bool = False


@dataclass(frozen=True)
class Pick:
    user_id: str
    period_id: str
    player_id: str
    game_id: Optional[str]
    source: str  # "auto" or "user"
    reason_code: str = ""
    reason_text: str = ""
    state: str = OPEN
    void_reason: str = ""
    locked_at: Optional[datetime] = None
    points: Optional[float] = None
    reopened: bool = False
    superseded: bool = False
    confirmed: bool = False  # user tapped "keep our pick" on an auto pick
