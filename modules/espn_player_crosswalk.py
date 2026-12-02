"""Platform player id -> Sleeper player id crosswalks for league import.

FantasyDesk's canonical player id is the Sleeper id, so an exact id crosswalk is
the most reliable way to map an ESPN / Yahoo player. The ids come from our own
map, ``data/player_id_map.csv`` (``modules.player_id_map``), built daily from
Sleeper's public dump and the open nflverse rosters/players data. No third-party
id table is fetched at runtime or by CI.

For ESPN the map is also merged with the live Sleeper dump the caller already
holds (it may be newer than the committed map). A platform id that maps to more
than one Sleeper id is dropped, so the caller falls back to name matching
instead of guessing. MFL and Fleaflicker ids are not carried by either of our
sources, so those imports map by name + position + team only.
"""

from __future__ import annotations

from typing import Any, Mapping

from modules import player_id_map
from modules.player_identity import normalize_player_id

_MISSING_VALUES = {"", "na", "nan", "none", "null"}


def _clean_id(value: Any) -> str:
    text = normalize_player_id(value)
    return "" if text.casefold() in _MISSING_VALUES else text


def sleeper_dump_pairs(sleeper_players: Mapping[str, Any] | None) -> list[tuple[str, str]]:
    """(espn_id, sleeper_id) rows from Sleeper's own players/nfl dump."""

    pairs: list[tuple[str, str]] = []
    for sleeper_id, record in (sleeper_players or {}).items():
        if isinstance(record, Mapping):
            pairs.append((_clean_id(record.get("espn_id")), _clean_id(record.get("player_id") or sleeper_id)))
    return pairs


def id_map_pairs(field: str) -> list[tuple[str, str]]:
    """(platform id, sleeper_id) rows from data/player_id_map.csv."""

    return [(_clean_id(platform), sid) for platform, sid in player_id_map.platform_to_sleeper(field).items()]


def build_crosswalk(*pair_sources: list[tuple[str, str]]) -> dict[str, str]:
    """Merge (platform_id, sleeper_id) sources, dropping ids that disagree."""

    seen: dict[str, set[str]] = {}
    for pairs in pair_sources:
        for platform_id, sleeper_id in pairs or []:
            if platform_id and sleeper_id:
                seen.setdefault(platform_id, set()).add(sleeper_id)
    return {platform_id: next(iter(ids)) for platform_id, ids in seen.items() if len(ids) == 1}


def load_espn_crosswalk(sleeper_players: Mapping[str, Any] | None = None) -> dict[str, str]:
    """ESPN id -> Sleeper id from the live dump plus our id map. Never raises."""

    try:
        return build_crosswalk(sleeper_dump_pairs(sleeper_players), id_map_pairs("espn_id"))
    except Exception:
        return build_crosswalk(sleeper_dump_pairs(sleeper_players))


def load_platform_crosswalk(field: str) -> dict[str, str]:
    """{platform id -> Sleeper id} from our id map for ``field`` (e.g. ``yahoo_id``).

    Fields the map does not carry (``mfl_id``, ``fleaflicker_id``) give ``{}``.
    Never raises."""

    if field not in player_id_map.ID_FIELDS:
        return {}
    try:
        return build_crosswalk(id_map_pairs(field))
    except Exception:
        return {}
