"""Season twists for ranked shared leagues: one small rule change per rank season, the same for every league and every person in it.

* Free, never sold, never random per person, and announced before anybody joins. Rank season 1 has no twist ("Classic") so people learn
  the normal game first; every later season takes the next twist of ``ROTATION``, a fixed list owned by the server.
* A twist is only what ``GameSettings`` already understands (scoring preset, TE premium, superflex, flex type, WR slots, bench). The
  engine, the playoffs, the points for rank and the draft are not touched: a twist changes the starting lineup or the scoring and nothing else.
* The twist is decided by the rank season of the Monday a league opens and is FROZEN into the league row (``rules.twist``: id, name,
  sentence and the exact settings) when the league is created. Editing ``TWISTS`` or ``ROTATION`` later never changes a league that exists.
  ``rules`` is the league's existing JSON column for per-league rules (no new column); a database without it simply has no twists.
* ``SIM_TWISTS_ENABLED`` (default off). Off: no twist is chosen, stored or shown, and every league is created exactly as before.
"""

from __future__ import annotations

import os
from datetime import datetime, date
from typing import Any, Mapping

from modules.sim import league_ranks as ranks
from modules.sim.game_types import GameSettings

ENV_FLAG = "SIM_TWISTS_ENABLED"

# The GameSettings keys a twist may set (anything else stored on a row is ignored, never passed to the engine).
ALLOWED = ("scoring", "te_premium", "superflex", "flex_type", "wr_slots", "bench")

TWISTS: dict[str, dict[str, Any]] = {
    "superflex": {"name": "Superflex", "text": "One extra starting spot that a quarterback can fill, so quarterbacks matter more.",
                  "settings": {"superflex": True}},
    "te_bonus": {"name": "Tight end bonus", "text": "Tight ends score an extra half point for every catch.",
                 "settings": {"te_premium": 0.5}},
    "short_bench": {"name": "Short bench", "text": "Only 5 bench spots instead of 8, so every roster spot counts.",
                    "settings": {"bench": 5}},
    "full_catch": {"name": "Every catch counts", "text": "Every catch scores a full point instead of half a point.",
                   "settings": {"scoring": "ppr"}},
    "three_wr": {"name": "Three receivers", "text": "Start three wide receivers instead of two.",
                 "settings": {"wr_slots": 3}},
    "no_te_flex": {"name": "Backs and receivers flex", "text": "The flex spot takes running backs and receivers only, not tight ends.",
                   "settings": {"flex_type": "rb_wr"}},
}
# Rank season 1 (index 0) is Classic; season 2 takes the first entry, and the list then repeats.
ROTATION = ("superflex", "te_bonus", "short_bench", "full_catch", "three_wr", "no_te_flex")


def enabled(environ: Mapping[str, str] | None = None) -> bool:
    value = (environ if environ is not None else os.environ).get(ENV_FLAG, "")
    return str(value).strip().lower() in {"1", "true", "yes", "on"}


def twist_id_for(season: int) -> str | None:
    """The twist of a 0-based rank season: None for season 1 (Classic), then the rotation in order."""

    return None if season <= 0 else ROTATION[(season - 1) % len(ROTATION)]


def frozen_for_season(season: int) -> dict[str, Any] | None:
    """What a league created in this rank season stores: the id, the words and the settings, copied (so the list can change later)."""

    tid = twist_id_for(season)
    if tid is None:
        return None
    t = TWISTS[tid]
    return {"id": tid, "name": t["name"], "text": t["text"], "settings": dict(t["settings"])}


def row_rules(opens_at: datetime | date) -> dict[str, Any] | None:
    """The ``rules`` value for a ranked league about to open (None = nothing to store: flag off, or a Classic season)."""

    if not enabled():
        return None
    frozen = frozen_for_season(ranks.season_of(opens_at))
    return {"twist": frozen} if frozen else None


def stored(row: Mapping[str, Any]) -> dict[str, Any] | None:
    """The twist frozen into a ranked league row, or None. Never raises: an old row, a missing column or a twist this code no longer
    knows all answer with what the row itself says (its stored name and sentence) or with nothing."""

    if not row.get("ranked") or row.get("variant") == "private":
        return None
    raw = (row.get("rules") or {}).get("twist") if isinstance(row.get("rules"), Mapping) else None
    return raw if isinstance(raw, Mapping) and raw.get("id") else None


def settings_of(row: Mapping[str, Any]) -> dict[str, Any]:
    """The GameSettings overrides a ranked league plays: only the allowed keys, and only when they still parse (a damaged row plays Classic
    rather than failing to start)."""

    raw = stored(row)
    given = raw.get("settings") if raw else None
    if not isinstance(given, Mapping):
        return {}
    out = {k: given[k] for k in ALLOWED if k in given}
    try:
        GameSettings.parse(out)
    except ValueError:
        return {}
    return out


def view(row: Mapping[str, Any]) -> dict[str, str] | None:
    """What a page shows for a league's twist: id, name, one sentence. Falls back to the catalog by id, then to nothing."""

    raw = stored(row)
    if raw is None or (raw.get("settings") and not settings_of(row)):  # settings the league cannot play: it plays Classic, so nothing is announced
        return None
    known = TWISTS.get(str(raw["id"])) or {}
    name, text = str(raw.get("name") or known.get("name") or ""), str(raw.get("text") or known.get("text") or "")
    return {"id": str(raw["id"]), "name": name, "text": text} if name and text else None


def season_block(season: int) -> dict[str, Any]:
    """The rank page: this season's twist (None in a Classic season) and the next one with the day it starts."""

    def one(s: int) -> dict[str, Any] | None:
        tid = twist_id_for(s)
        return None if tid is None else {"id": tid, "name": TWISTS[tid]["name"], "text": TWISTS[tid]["text"]}

    nxt = one(season + 1)
    return {"this": one(season), "next": {**nxt, "starts_on": ranks.season_window(season + 1)[0].isoformat()} if nxt else None}
