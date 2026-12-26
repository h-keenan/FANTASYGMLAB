"""Squad settings and validation. Every bound comes from settings, never a literal."""

from __future__ import annotations

import os
from typing import Any, Mapping, Optional

ENV_SQUAD_SIZE = "BASKETBALL_SQUAD_SIZE"
ENV_MAX_PER_TEAM = "BASKETBALL_MAX_PER_TEAM"
ENV_SCORING_VERSION = "BASKETBALL_SCORING_VERSION"
DEFAULT_MODE = "beginner"
MODES = ("beginner", "advanced")


class SquadError(ValueError):
    """The requested squad breaks a rule. `code` is the stable reason clients key on."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def _int(value: Any) -> Optional[int]:
    try:
        n = int(str(value).strip())
    except (TypeError, ValueError):
        return None
    return n if n > 0 else None


def resolve_settings(stored: Optional[Mapping], environ: Optional[Mapping] = None) -> dict:
    """Stored squad settings win; the server config fills what is missing.

    squad_size and max_per_team stay None when neither source sets them (no
    guessed default): editing the squad then answers `squad_not_configured`."""
    env = environ if environ is not None else os.environ
    stored = dict(stored or {})
    mode = stored.get("mode")
    return {
        "squad_size": _int(stored.get("squad_size")) or _int(env.get(ENV_SQUAD_SIZE)),
        "max_per_team": _int(stored.get("max_per_team")) or _int(env.get(ENV_MAX_PER_TEAM)),
        "scoring_version": str(stored.get("scoring_version")
                               or env.get(ENV_SCORING_VERSION) or "v1"),
        "mode": mode if mode in MODES else DEFAULT_MODE,
        "tz": stored.get("tz") or "",
    }


def validate_squad(player_ids, players_by_id: Mapping, settings: Mapping) -> list:
    """Return the cleaned id list or raise SquadError. `players_by_id` maps id -> Player."""
    size = settings.get("squad_size")
    if not size:
        raise SquadError("squad_not_configured", "The squad size has not been set up yet.")
    ids = [str(p).strip() for p in (player_ids or [])]
    if any(not p for p in ids):
        raise SquadError("bad_player", "Every player id must be filled in.")
    if len(set(ids)) != len(ids):
        raise SquadError("duplicate_player", "A player can only be on the squad once.")
    if len(ids) > size:
        raise SquadError("squad_too_large", f"A squad holds at most {size} players.")
    missing = [p for p in ids if p not in players_by_id]
    if missing:
        raise SquadError("unknown_player", "Some players could not be found.")
    cap = settings.get("max_per_team")
    if cap:
        counts: dict = {}
        for p in ids:
            team = players_by_id[p].team_id
            counts[team] = counts.get(team, 0) + 1
            if counts[team] > cap:
                raise SquadError("too_many_from_team", f"At most {cap} players from one team.")
    return ids
