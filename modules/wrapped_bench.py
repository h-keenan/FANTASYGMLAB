"""The Season Wrapped "lineup calls" (bench) card, shared by the Fantasy Sim deck and the real-league deck.

Input is one row per played week: the points the lineup scored, the points the best possible lineup would have scored (``left`` is the
difference, never negative) and the margin of the result (``None`` when the week had no opponent). Nothing here is estimated: a season
with no points left on the bench returns ``None`` and the card is not built.
"""

from __future__ import annotations

from typing import Any, Mapping, Sequence

from modules.coerce import float_finite_or_none

MIN_LEFT_PTS = 0.05  # under this the lineup was effectively perfect and there is no story to tell


def bench_card_data(weeks: Sequence[Mapping[str, Any]], miss: Mapping[str, Any] | None) -> dict[str, Any] | None:
    """``weeks``: ``{"week", "pts", "left", "margin"}`` per played week. ``miss``: ``{"player", "week", "pts"}`` or None."""

    rows = []
    for w in weeks:
        pts, left = float_finite_or_none(w.get("pts")), float_finite_or_none(w.get("left"))
        if pts is None or left is None:
            continue
        rows.append((int(w.get("week") or 0), pts, max(0.0, left), float_finite_or_none(w.get("margin"))))
    if not rows:
        return None
    left_total = sum(r[2] for r in rows)
    if left_total < MIN_LEFT_PTS:
        return None
    scored = sum(r[1] for r in rows)
    cost_wins = [r[0] for r in rows if r[3] is not None and r[3] < 0 and r[2] > -r[3]]
    return {
        "left_total": round(left_total, 1), "per_week": round(left_total / len(rows), 1), "weeks": len(rows),
        "started_pct": int(round(100.0 * scored / (scored + left_total))) if scored + left_total > 0 else None,
        "cost_wins": len(cost_wins), "cost_weeks": cost_wins,
        "miss": None if not miss or not miss.get("player") else {"player": miss["player"], "week": int(miss.get("week") or 0), "pts": round(float(miss["pts"]), 1)},
    }


__all__ = ["bench_card_data"]
