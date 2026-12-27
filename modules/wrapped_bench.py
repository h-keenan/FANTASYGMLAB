"""The Season Wrapped "lineup calls" (bench) card, shared by the Fantasy Sim deck and the real-league deck.

Input is one row per played week: the points the lineup scored, the points the best possible lineup would have scored (``left`` is the
difference, never negative) and the margin of the result (``None`` when the week had no opponent). Nothing here is estimated: a season
with no points left on the bench returns ``None`` and the card is not built.
"""

from __future__ import annotations

from typing import Any, Mapping, Sequence

from modules.coerce import float_finite_or_none

MIN_LEFT_PTS = 0.05  # under this the lineup was effectively perfect and there is no story to tell


def bench_card_data(
    weeks: Sequence[Mapping[str, Any]], miss: Mapping[str, Any] | None, misses: Sequence[Mapping[str, Any]] | None = None,
) -> dict[str, Any] | None:
    """``weeks``: ``{"week", "pts", "left", "margin"}`` per played week. ``miss``: ``{"player", "week", "pts"}`` or None.
    ``misses``: optional ``{"player", "week", "pts", "slot"}`` bench players that belonged in the best lineup (the top three are kept).
    When ``misses`` is given the result also carries ``your_points``, ``best_possible``, ``top_misses`` and one ``week_rows`` row per week."""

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
    out = {
        "left_total": round(left_total, 1), "per_week": round(left_total / len(rows), 1), "weeks": len(rows),
        "started_pct": int(round(100.0 * scored / (scored + left_total))) if scored + left_total > 0 else None,
        "cost_wins": len(cost_wins), "cost_weeks": cost_wins,
        "miss": None if not miss or not miss.get("player") else {"player": miss["player"], "week": int(miss.get("week") or 0), "pts": round(float(miss["pts"]), 1)},
    }
    if misses is not None:
        top = sorted((m for m in misses if m.get("player") and float_finite_or_none(m.get("pts")) is not None),
                     key=lambda m: (-float(m["pts"]), int(m.get("week") or 0)))[:3]
        out["your_points"] = round(scored, 1)
        out["best_possible"] = round(scored + left_total, 1)
        out["top_misses"] = [{"player": m["player"], "week": int(m.get("week") or 0), "slot": str(m.get("slot") or ""), "pts": round(float(m["pts"]), 1)} for m in top]
        out["week_rows"] = [{"week": r[0], "pts": round(r[1], 1), "best": round(r[1] + r[2], 1), "left": round(r[2], 1)} for r in sorted(rows)]
    return out


__all__ = ["bench_card_data"]
