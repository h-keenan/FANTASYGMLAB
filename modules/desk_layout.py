"""The saved Desk layout: which sections are on and in what order.

Stored in the account's existing user_settings JSON under "desk_layout" (next to experience_level), no migration.
Shape: {"version": 1, "sections": [{"id": "league_scores", "on": true}, ...], "updated_at": <epoch ms>}.

The client registry (web-next/src/lib/deskSections.ts and its app twin) has the same ids; this list is the server's
allow-list. Validation is forgiving on purpose: unknown ids are ignored (a newer client may know more), duplicates
collapse to the first, a section the saved layout does not mention is added at its default position (so a new
section shows up for existing accounts without a prompt), and the size is capped. Last write wins.
"""

from __future__ import annotations

import time
from typing import Any

DESK_LAYOUT_VERSION = 1
MAX_SECTIONS = 32

# (id, on by default), in default order. Football only for now; a sport joins by adding ids.
DEFAULT_SECTIONS: tuple[tuple[str, bool], ...] = (
    ("league_scores", True),
    ("needs_attention", True),
    ("players_on_now", True),
    ("trade_ideas", True),
    ("waiver_targets", True),
    ("player_value_changes", False),
    ("news", False),
    ("practice_season", True),
    ("assistant", True),
    ("connect_league", True),
    ("exposure", True),
)
KNOWN_IDS = tuple(section_id for section_id, _on in DEFAULT_SECTIONS)


def default_layout() -> dict[str, Any]:
    return {"version": DESK_LAYOUT_VERSION, "sections": [{"id": i, "on": on} for i, on in DEFAULT_SECTIONS]}


def normalize_layout(raw: Any) -> dict[str, Any]:
    """A complete, valid layout from whatever was saved or sent (None or junk gives the default)."""

    sections: list[dict[str, Any]] = []
    seen: set[str] = set()
    items = raw.get("sections") if isinstance(raw, dict) else None
    if isinstance(items, list):
        for item in items[:MAX_SECTIONS]:
            if not isinstance(item, dict):
                continue
            section_id = item.get("id")
            if not isinstance(section_id, str) or section_id not in KNOWN_IDS or section_id in seen:
                continue
            seen.add(section_id)
            sections.append({"id": section_id, "on": item.get("on") is not False})
    # Sections the saved layout never mentioned join at their default position: after the default predecessor that
    # is already placed, else first.
    defaults = list(DEFAULT_SECTIONS)
    for index, (section_id, on) in enumerate(defaults):
        if section_id in seen:
            continue
        position = 0
        for prev_id, _ in reversed(defaults[:index]):
            at = next((i for i, s in enumerate(sections) if s["id"] == prev_id), None)
            if at is not None:
                position = at + 1
                break
        sections.insert(position, {"id": section_id, "on": on})
        seen.add(section_id)
    return {"version": DESK_LAYOUT_VERSION, "sections": sections}


def layout_for_response(stored: Any) -> dict[str, Any] | None:
    """What GET returns: the normalized layout, or None when the account never saved one (client uses its default)."""

    if not isinstance(stored, dict) or not isinstance(stored.get("sections"), list):
        return None
    out = normalize_layout(stored)
    updated = stored.get("updated_at")
    if isinstance(updated, (int, float)) and not isinstance(updated, bool):
        out["updated_at"] = int(updated)
    return out


def layout_to_store(raw: Any, *, now_ms: int | None = None) -> dict[str, Any]:
    out = normalize_layout(raw)
    out["updated_at"] = int(now_ms if now_ms is not None else time.time() * 1000)
    return out
