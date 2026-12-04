"""Workload / production evidence for dynasty value-change items (ad API).

Pure builders (no I/O, no clock reads): ``modules.external_ad_api`` loads the stored
``players`` table columns read-only and hands them in. Everything here is something we
already store; nothing is inferred. A field that is not stored (or not usable) becomes a
row with ``value: null`` and an ``unavailable_reason``, never a guess and never a zero.

Block shape (additive key ``workload_evidence`` on a value-change item)::

    {
      "status": "ok" | "partial" | "unavailable",
      "unavailable_reason": null | "...",
      "as_of": iso | null, "as_of_kind": "...", "age_hours": n | null,
      "stale": bool | null, "stale_after_hours": 36.0, "stale_reason": null | "...",
      "season": 2026 | null,
      "evidence": [{"source", "label", "value", "as_of", "unavailable_reason"}, ...]
    }

``as_of`` is the modified time of the players table the figures were read from (the
table is rebuilt from Sleeper by the scheduled refresh job). Sleeper season totals carry
no per-stat observation time of their own, so this file time is the only stored
timestamp; it is labelled as exactly that.
"""

from __future__ import annotations

import math
from datetime import datetime
from typing import Any, Mapping, Sequence

from modules import external_ad_evidence as EV

STALE_AFTER_HOURS = 36.0
STATS_SOURCE = "players_table_sleeper_season_stats"
USAGE_SOURCE = "players_table_usage_signals"
AS_OF_KIND = "players_table_file_modified_time"
MIN_GAMES_FOR_PPG_RANK = 4
MIN_GAMES_FOR_TREND = 4  # compute_recency_features: n>=4 reaches the display confidence gate (0.66)
RANKED_POSITIONS = ("QB", "RB", "WR", "TE")

STAT_COLUMNS = (
    "player_id", "position", "team", "stats_season", "games_played", "ppg", "snap_share", "targets", "receptions",
    "rush_attempts", "pass_attempts", "opportunity_share", "target_share", "rush_share", "route_participation",
    "recency_sample_n", "recency_usage_rate", "recency_baseline_rate", "recency_trend", "recency_confidence",
    "workload_trend", "opportunity_label", "opportunity_score", "opportunity_confidence", "opportunity_source_flags",
)


def _num(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        out = float(str(value).strip())
    except (TypeError, ValueError):
        return None
    return out if math.isfinite(out) else None


def _txt(value: Any) -> str | None:
    text = "" if value is None else str(value).strip()
    return text or None


def _r(value: float, places: int = 2) -> float:
    return round(value, places)


def _row(source: str, label: str, value: Any, as_of: str | None, reason: str | None = None) -> dict[str, Any]:
    return {"source": source, "label": label, "value": value, "as_of": as_of, "unavailable_reason": None if value is not None else (reason or "not_stored")}


def ppg_pool(rows: Sequence[Mapping[str, Any]]) -> dict[tuple[str, int], list[float]]:
    """(position, season) -> sorted-descending PPG of every rostered skill player with enough games."""

    pool: dict[tuple[str, int], list[float]] = {}
    for r in rows:
        pos, season = str(r.get("position") or "").upper(), _num(r.get("stats_season"))
        if not _txt(r.get("team")):
            continue
        ppg, gp = _num(r.get("ppg")), _num(r.get("games_played"))
        if pos in RANKED_POSITIONS and season is not None and ppg is not None and gp is not None and gp >= MIN_GAMES_FOR_PPG_RANK:
            pool.setdefault((pos, int(season)), []).append(ppg)
    for values in pool.values():
        values.sort(reverse=True)
    return pool


def freshness_of(as_of: datetime | None, now: datetime, *, missing_reason: str = "players_table_modified_time_unavailable") -> dict[str, Any]:
    if as_of is None:
        return {"as_of": None, "as_of_kind": AS_OF_KIND, "age_hours": None, "stale": None, "stale_after_hours": STALE_AFTER_HOURS,
                "stale_reason": "cannot_prove_fresh_without_a_timestamp", "unavailable_reason": missing_reason}
    age = round((now - as_of).total_seconds() / 3600.0, 1)
    stale = age > STALE_AFTER_HOURS
    return {"as_of": EV._iso(as_of), "as_of_kind": AS_OF_KIND, "age_hours": max(0.0, age), "stale": stale, "stale_after_hours": STALE_AFTER_HOURS,
            "stale_reason": f"players_table_{age:.1f}h_old_older_than_{STALE_AFTER_HOURS:g}h" if stale else None, "unavailable_reason": None}


def build_workload_evidence(
    rec: Mapping[str, Any] | None,
    *,
    pool: Mapping[tuple[str, int], Sequence[float]] | None,
    table_as_of: datetime | None,
    now: datetime,
) -> dict[str, Any]:
    fresh = freshness_of(table_as_of, now)
    as_of = fresh["as_of"]
    base = {"status": "unavailable", "unavailable_reason": None, "as_of": as_of, "as_of_kind": AS_OF_KIND, "age_hours": fresh["age_hours"],
            "stale": fresh["stale"], "stale_after_hours": STALE_AFTER_HOURS, "stale_reason": fresh["stale_reason"], "season": None, "evidence": []}
    if rec is None:
        base["unavailable_reason"] = "player_not_in_players_table"
        return base
    pos = str(rec.get("position") or "").upper()
    season_f = _num(rec.get("stats_season"))
    season = int(season_f) if season_f is not None else None
    base["season"] = season
    gp = _num(rec.get("games_played"))
    rows: list[dict[str, Any]] = []

    # --- season production
    ppg = _num(rec.get("ppg"))
    if ppg is None:
        rows.append(_row(STATS_SOURCE, "season PPR points per game", None, as_of, "ppg_not_stored_for_player"))
    else:
        rows.append(_row(STATS_SOURCE, "season PPR points per game", {"ppg": _r(ppg), "games_played": int(gp) if gp is not None else None, "season": season}, as_of))
    values = (pool or {}).get((pos, season)) if season is not None else None
    if ppg is None or season is None:
        rows.append(_row(STATS_SOURCE, f"{pos or 'position'} PPG rank (stored season)", None, as_of, "ppg_not_stored_for_player"))
    elif gp is None or gp < MIN_GAMES_FOR_PPG_RANK:
        rows.append(_row(STATS_SOURCE, f"{pos} PPG rank (stored season)", None, as_of, f"fewer_than_{MIN_GAMES_FOR_PPG_RANK}_games_played"))
    elif not values:
        rows.append(_row(STATS_SOURCE, f"{pos} PPG rank (stored season)", None, as_of, "no_position_pool_for_season"))
    else:
        rank = 1 + sum(1 for v in values if v > ppg)
        rows.append(_row(STATS_SOURCE, f"{pos} PPG rank (stored season)", {"rank": rank, "of": len(values), "min_games": MIN_GAMES_FOR_PPG_RANK,
                                                                         "pool": f"{pos} players on an NFL team with at least {MIN_GAMES_FOR_PPG_RANK} games in the stored season"}, as_of))

    # --- workload counts
    snap = _num(rec.get("snap_share"))
    rows.append(_row(STATS_SOURCE, "season offensive snap share", _r(snap, 3) if snap is not None else None, as_of, "snap_share_not_stored_for_player"))
    per_game = lambda total: _r(total / gp, 2) if (total is not None and gp) else None  # noqa: E731
    count_labels = {"targets": ("targets", ("RB", "WR", "TE")), "rush_attempts": ("carries", ("RB", "QB")), "pass_attempts": ("pass attempts", ("QB",))}
    for col, (label, positions) in count_labels.items():
        if pos not in positions:
            continue
        total = _num(rec.get(col))
        rows.append(_row(STATS_SOURCE, f"season {label}", {"total": int(total), "per_game": per_game(total), "games_played": int(gp) if gp is not None else None} if total is not None else None,
                         as_of, f"{col}_not_stored_for_player"))

    # --- usage share and the stored usage signal
    shares = {k: _num(rec.get(k)) for k in ("target_share", "rush_share", "opportunity_share", "route_participation")}
    present = {k: v for k, v in shares.items() if v is not None}
    rows.append(_row(USAGE_SOURCE, "usage shares (target / rush / opportunity / route participation)", present or None, as_of, "share_fields_not_stored_in_players_table"))
    label, score, conf = _txt(rec.get("opportunity_label")), _num(rec.get("opportunity_score")), _num(rec.get("opportunity_confidence"))
    flags = [f for f in (_txt(rec.get("opportunity_source_flags")) or "").replace("|", ",").split(",") if f.strip()]
    rows.append(_row(USAGE_SOURCE, "opportunity usage signal", {"label": label, "score": _r(score, 1) if score is not None else None,
                                                                "confidence": _r(conf, 2) if conf is not None else None, "source_flags": [f.strip() for f in flags]} if label else None,
                     as_of, "opportunity_signal_not_stored_for_player"))

    # --- last-4 trend (the model's recency read: weighted last-4 usable games vs earlier-season baseline)
    n = _num(rec.get("recency_sample_n"))
    trend, rate, baseline, rconf = (_num(rec.get(k)) for k in ("recency_trend", "recency_usage_rate", "recency_baseline_rate", "recency_confidence"))
    if n is None or n < MIN_GAMES_FOR_TREND or trend is None or rate is None:
        rows.append(_row(USAGE_SOURCE, "last-4 usage trend", None, as_of, f"fewer_than_{MIN_GAMES_FOR_TREND}_usable_games" if (n is not None and n < MIN_GAMES_FOR_TREND) else "recency_trend_not_stored_for_player"))
    else:
        rows.append(_row(USAGE_SOURCE, "last-4 usage trend", {"trend_vs_baseline": _r(trend, 4), "recent_usage_per_game": _r(rate, 2),
                                                              "baseline_usage_per_game": _r(baseline, 2) if baseline is not None else None,
                                                              "label": _txt(rec.get("workload_trend")), "usable_games": int(n),
                                                              "confidence": _r(rconf, 2) if rconf is not None else None,
                                                              "usage_unit": "RB carries+targets, WR/TE targets, QB attempts (+rush bonus) per game"}, as_of))
    base["evidence"] = rows
    have = sum(1 for r in rows if r["value"] is not None)
    base["status"] = "unavailable" if have == 0 else ("ok" if have == len(rows) else "partial")
    if have == 0:
        base["unavailable_reason"] = "no_workload_or_production_fields_stored_for_player"
    return base
