"""Provider interface plus a recorded-fixture provider (no network, no vendor)."""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from typing import Protocol

from modules.nba.types import Game, GameLog, Player, Team


class NbaProvider(Protocol):
    """What the rest of the module needs from any data source."""

    def teams(self) -> list: ...
    def players(self) -> list: ...
    def games(self) -> list: ...
    def game_logs(self) -> list: ...
    def availability(self) -> dict: ...  # player_id -> available|questionable|out


def _dt(text: str) -> datetime:
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


class FixtureProvider:
    """Serves a recorded JSON snapshot. Counts come entirely from the file."""

    def __init__(self, data: dict):
        self._d = data

    @classmethod
    def from_file(cls, path) -> "FixtureProvider":
        return cls(json.loads(Path(path).read_text(encoding="utf-8")))

    def teams(self) -> list:
        return [Team(t["team_id"], t.get("abbr", ""), t.get("name", ""))
                for t in self._d.get("teams", [])]

    def players(self) -> list:
        return [Player(p["player_id"], p["team_id"], p.get("name", ""), p.get("pos", ""))
                for p in self._d.get("players", [])]

    def games(self) -> list:
        return [Game(g["game_id"], g["home_team_id"], g["away_team_id"],
                     _dt(g["tip_utc"]), g.get("status", "scheduled"))
                for g in self._d.get("games", [])]

    def game_logs(self) -> list:
        return [GameLog(g["game_id"], g["player_id"], float(g.get("minutes", 0)),
                        dict(g.get("stats") or {}), bool(g.get("dnp", False)),
                        bool(g.get("final", False)))
                for g in self._d.get("game_logs", [])]

    def availability(self) -> dict:
        return dict(self._d.get("availability", {}))
