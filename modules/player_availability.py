"""Player availability for the quick view: a clean label for a non-healthy
Sleeper injury status plus the real detail fields that came with it.

Only what the directory actually carries is returned. Sleeper has no
expected-return field, so ``return_note`` is the honest "No return date
reported" unless the report text itself is all we have (shown as ``report``,
never parsed into a date). The news item that may explain the status is
matched separately (see news_explaining_injury) and is never presented as the
proven cause: callers label it "Latest injury report".
"""

from __future__ import annotations

import re
from typing import Any, Iterable, Mapping

from modules import injury_status
from modules.news_signal import EVENT_INJURY, contains_phrase
from modules.player_names import GENERATIONAL_SUFFIXES, normalize_player_name

NO_RETURN_DATE = "No return date reported"
# Table ``kind`` -> the availability block's severity: "out" = not playing,
# "doubt" = likely out, "question" = game-time, "other".
_SEVERITY_BY_KIND = {
    "reserve": "out", "season_ending": "out", "suspended": "out", "out": "out",
    "game_time": "question", "not_active": "other",
}


def _text(value: Any) -> str:
    if value is None:
        return ""
    text = str(value).strip()
    return "" if text.lower() in {"nan", "none", "null"} else text


def build_availability(
    status: Any,
    body_part: Any = None,
    notes: Any = None,
) -> dict[str, Any] | None:
    """None for a healthy / unknown status, else the availability block."""

    raw = _text(status)
    if not raw:
        return None
    row = injury_status.designation(raw)
    if row is not None and not row.designation:
        return None  # Healthy / Active
    if row is not None:
        label, severity = row.label, _SEVERITY_BY_KIND.get(row.kind, "other")
        if row.kind == "game_time" and row.p_play <= injury_status.LIKELY_OUT_P_PLAY:
            severity = "doubt"
    else:
        # A tag the table has no row for: show Sleeper's own words, never parsed.
        label, severity = (raw if len(raw) <= 40 else ""), "other"
    if not label:
        return None
    return {
        "status": raw,
        "label": label,
        "severity": severity,
        "unavailable": severity in {"out", "doubt"},
        "body_part": _text(body_part) or None,
        "report": _text(notes) or None,
        "return_note": NO_RETURN_DATE,
    }


_ROUNDUP_MORE = re.compile(r"\band more\b", re.IGNORECASE)
_NAME_LIKE = re.compile(r"^(?:[A-Z][\w'.\-]*)(?:\s+[A-Z][\w'.\-]*){0,2}$")


def is_roundup_headline(title: Any) -> bool:
    """A headline that lists several players ("NFL Injury Report, Week 15: Gibbs,
    Lawrence, Irving and more") instead of reporting on one. It is a roundup when
    it says "and more" or lists three or more name-like items after its first
    separator. Such a story is never one player's injury report."""

    text = " ".join(str(title or "").split())
    if not text:
        return False
    if _ROUNDUP_MORE.search(text):
        return True
    tail = text.split(":", 1)[1] if ":" in text else text
    items = [part.strip() for part in re.split(r",|\s+and\s+|\s*&\s*", tail) if part.strip()]
    return sum(1 for part in items if _NAME_LIKE.match(part)) >= 3


def headline_names_player(title: Any, player_name: str) -> bool:
    """True when the HEADLINE (not the body) names this player: his full name or
    his surname as a whole word."""

    tokens = normalize_player_name(player_name).split()
    if not tokens or not str(title or "").strip():
        return False
    if contains_phrase(str(title), " ".join(tokens)):
        return True
    surname = next((t for t in reversed(tokens) if t not in GENERATIONAL_SUFFIXES), "")
    return len(tokens) > 1 and len(surname) >= 3 and contains_phrase(str(title), surname)


def news_explaining_injury(
    items: Iterable[Mapping[str, Any]],
    *,
    now_ts: float,
    max_age_days: int = 30,
    player_name: str | None = None,
) -> Mapping[str, Any] | None:
    """Most recent injury-type item within the window, else None. Items must
    already be matched to the player and carry ``event_type`` and
    ``published_ts``; an undated item is never picked.

    With ``player_name`` the item's HEADLINE must name that player and must not
    be a multi-player roundup: a body-only mention (the article matcher accepts
    those for the player's news list) is not that player's injury report."""

    cutoff = now_ts - max_age_days * 86400
    best: Mapping[str, Any] | None = None
    best_ts = 0.0
    for item in items:
        if item.get("event_type") != EVENT_INJURY or item.get("speculative"):
            continue
        if player_name is not None and (
            not headline_names_player(item.get("title"), player_name) or is_roundup_headline(item.get("title"))
        ):
            continue
        try:
            ts = float(item.get("published_ts") or 0)
        except (TypeError, ValueError):
            continue
        if ts >= cutoff and ts > best_ts:
            best, best_ts = item, ts
    return best
