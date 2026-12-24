import copy
import functools
import hashlib
import json
import logging
import os
import sqlite3
import threading
import time
import unicodedata
from datetime import date
from collections import OrderedDict
from functools import lru_cache
from typing import Any, Dict, List, Sequence

import numpy as np
import pandas as pd

from modules import age_profile
from modules import injury_return_curves
from modules import injury_status as injury_status_table
from modules import performance
from modules import player_hydrate_stages
from modules import public_player_snapshot
from modules import redis_cache
from modules import runtime_trace
from modules import sleeper as sleeper_module
from modules.fantasycalc import FANTASYCALC_CACHE_PATH, get_dynasty_values
from modules.frame_records import frame_records
from modules.player_identity import ensure_identity_columns
from modules import player_universe
from modules.coerce import float_or_default_any
from modules.player_names import loose_name_key, player_name_key
from modules.valuation_authority import (
    AUTHORITATIVE_COLUMN,
    MODEL_DERIVED,
    PROVIDER_BACKED,
    RECONCILED_UNMODELED,
    SOURCE_COLUMN,
    STATUS_COLUMN,
    TRADE_ELIGIBLE_COLUMN,
    VALUATION_AUTHORITY_CONTRACT_VERSION,
    annotate_valuation_authority,
)
from modules.player_eligibility import (
    PLAYER_ELIGIBILITY_CONTRACT_VERSION,
    annotate_player_eligibility,
    filter_current_fantasy_players,
    player_eligibility,
)
from modules.player_state_authority import is_suspended
from modules.sleeper import (
    get_players,
    get_prior_season_player_stats,
    get_season_player_stats,
    prior_season_stats_cache_available,
    season_stats_cache_has_weekly,
)

_LOG = logging.getLogger(__name__)

FANTASY_POSITIONS = {"QB", "RB", "WR", "TE", "K"}
UNRANKED_SEARCH_RANK = 9999999
PLAYER_CACHE_METADATA_TABLE = "player_cache_metadata"
PLAYER_UNIVERSE_SIDECAR_SUFFIX = ".universe-meta.json"
_FILE_CONTENT_DIGEST_MEMO: dict[tuple[str, int, int], str] = {}
# Process-scoped canonical public frame. Requests on a warm worker reuse this
# object instead of re-hashing/copying through ``_process_cache_data``.
_PROCESS_PUBLIC_FRAMES: dict[str, pd.DataFrame] = {}
_PROCESS_PUBLIC_META: dict[str, dict[str, Any]] = {}
_PROCESS_PUBLIC_GUARD = threading.Lock()
_PROCESS_BUILD_LOCKS: dict[str, threading.Lock] = {}
_PROCESS_BUILD_OWNERS: dict[str, int] = {}
_MAX_PROCESS_PUBLIC_FRAMES = 4

# Canonical composite weights (must sum to 1.0). Market remains informed but
# independent football terms (production + depth/usage opportunity + role) grow.
COMPOSITE_WEIGHT_MARKET = 0.44
COMPOSITE_WEIGHT_AGE = 0.18
COMPOSITE_WEIGHT_PRODUCTION = 0.12
COMPOSITE_WEIGHT_SCARCITY = 0.10
COMPOSITE_WEIGHT_ROLE = 0.06
COMPOSITE_WEIGHT_OPPORTUNITY = 0.10

# Season-sample confidence for production evidence (no per-game whiplash model).
PRODUCTION_FULL_SAMPLE_GAMES = 8.0
# Prior-only evidence never claims a full current-season sample.
PRIOR_ONLY_CONFIDENCE_CAP = 0.75
PRODUCTION_SCORE_FLOOR = 0.0
PRODUCTION_SCORE_CEILING = 10000.0
# Missing production blends toward a mid-low neutral — NOT market — so absent
# NFL stats are not an implicit market re-injection and do not inflate floors.
PRODUCTION_NEUTRAL_ANCHOR = 2200.0
OPPORTUNITY_NEUTRAL_ANCHOR = 2800.0

# Positions with no meaningful "usage"/workload signal in this data feed.
# K's season/weekly snap_share is a structural artifact (offensive-line snap
# counting; kickers register 0.0 every week regardless of role — see
# modules/sleeper.py's off_snp/tm_off_snp aggregation), not a real workload
# read, and DEF is a team unit with no individual usage stats at all.
# weekly_usage_rate()/_usage_quality_from_rates() already return None for
# these positions for the targets/carries/attempts signal; this set gates
# the separate snap_share corroboration path in opportunity_profile() the
# same way, so a structurally-zero snap_share never reads as "low usage"
# for a kicker or defense.
NO_USAGE_SIGNAL_POSITIONS = {"K", "DEF"}

# Capped weekly-recency authority applied inside opportunity (not a new weight).
RECENCY_MIN_SAMPLE = 3
# "Cooling" / sell-high and the reader-facing usage-trend badge are stricter
# than the valuation blend: they need 4+ played games of baseline. A backtest
# (2024-25, as-of weeks 4-12) showed 3-game declining-role flags did not beat
# the base rate (next-4-week PPG drop >20% hit 22% vs 34% base) because one big
# game can trigger them.
RECENCY_COOLING_MIN_GAMES = 4
RECENCY_WINDOW = 4
RECENCY_WEIGHTS = (0.4, 0.3, 0.2, 0.1)  # newest → oldest inside the window
RECENCY_TREND_CLIP = 0.40
RECENCY_MAX_OPP_BUMP = 700  # opportunity points; ×0.10 weight ⇒ ≤70 composite
RECENCY_FORMULATION = "weighted4_vs_earlier_baseline"
# Display-only gate for narrating the recency read to a human (see
# recency_trend_display). Stricter than the blend's own |trend| > 0.02:
# 0.66 admits the 4-usable-games confidence tier (2/3, stored rounded to
# 0.6667) and excludes the 3-game one (0.3333), and a sub-5% usage move is
# not a story worth putting an arrow next to.
RECENCY_DISPLAY_MIN_CONFIDENCE = 0.66
RECENCY_DISPLAY_MIN_TREND = 0.05
RECENCY_DISPLAY_HIGH_CONFIDENCE = 0.99

# Continuous dynasty age curves: piecewise-linear control points (age → multiplier).
# Designed for smooth adjacent-year movement (no giant step cliffs).
#
# Each skill-position curve RISES from a young/rookie age to a realistic
# mid-career peak/plateau, THEN declines — never the other way around. (A
# prior version of every one of these four curves put its peak multiplier at
# the YOUNGEST tabulated age and declined every year after that, modeling a
# 20-year-old rookie WR as the single most valuable version of that player
# ever — backwards from real dynasty consensus and from reality. See PR that
# introduced this comment for the full calibration writeup.) The post-peak
# decline STEEPNESS for RB/WR/TE below is carried over unchanged from the
# prior curve's decline phase — only the age at which the decline begins
# (and the rise before it) moved. QB's decline phase (33→42) is likewise
# unchanged; only the 21→27 approach to peak was added.
AGE_CURVE_CONTROL_POINTS: Dict[str, tuple[tuple[float, float], ...]] = {
    "QB": (
        (21.0, 0.85),  # rookie: noticeably below peak, unproven/often not starting
        (24.0, 0.95),
        (27.0, 1.08),  # peak plateau begins
        (30.0, 1.08),  # peak plateau ends — QB prime runs long
        (33.0, 0.96),
        (35.0, 0.86),
        (37.0, 0.72),
        (40.0, 0.52),
        (42.0, 0.42),
    ),
    "RB": (
        (20.0, 0.82),  # rookie: below peak — RBs usually need a year+ to claim a role
        (22.0, 0.92),
        (24.0, 1.08),  # peak — shortest, earliest-arriving prime of any position
        (25.0, 1.03),
        (26.0, 0.97),
        (27.0, 0.89),
        (28.0, 0.79),
        (29.0, 0.67),
        (30.0, 0.55),
        (31.0, 0.44),
        (32.0, 0.35),
        (34.0, 0.26),
    ),
    "WR": (
        (20.0, 0.85),  # rookie: below peak — most WRs break out year 2-3
        (22.0, 0.96),
        (24.0, 1.10),
        (26.0, 1.16),  # peak
        (28.0, 1.14),  # plateau holds through 28 before decline
        (29.0, 1.02),
        (30.0, 0.90),
        (31.0, 0.78),
        (32.0, 0.66),
        (33.0, 0.56),
        (34.0, 0.48),
        (36.0, 0.38),
    ),
    "TE": (
        (21.0, 0.84),  # rookie: TEs break out later than any other skill position
        (23.0, 0.95),
        (26.0, 1.12),  # peak — same peak value the old (mis-placed) curve used
        (29.0, 1.00),  # plateau/early decline — unchanged from the prior curve's
        (30.0, 0.94),  # decline phase onward (29→37 values carried over as-is)
        (31.0, 0.86),
        (32.0, 0.76),
        (33.0, 0.68),
        (35.0, 0.55),
        (37.0, 0.46),
    ),
    # K is intentionally left alone: kickers don't have a real "develops into a
    # physical peak then declines" arc the way skill positions do — accuracy is
    # mechanics-driven and already stable by the earliest tracked age (24), so a
    # flat-then-slowly-declining shape is the realistic one, not a bug.
    "K": (
        (24.0, 1.00),
        (34.0, 0.98),
        (36.0, 0.92),
        (38.0, 0.84),
        (40.0, 0.70),
        (42.0, 0.58),
    ),
}
PLAYABLE_OR_INJURED_STATUSES = {
    "active",
    "questionable",
    "probable",
    "doubtful",
    "out",
    "injured reserve",
    "ir",
    "pup",
    "nfi",
    "physically unable to perform",
    "non-football injury",
    "non football injury",
    "practice squad",
}
INJURY_STATUSES = {
    "questionable",
    "doubtful",
    "out",
    "injured reserve",
    "ir",
    "pup",
    "nfi",
    "physically unable to perform",
    "non-football injury",
    "non football injury",
}


def _append_display_sentence(base: str, sentence: str) -> str:
    """Append display copy as a clean sentence without changing scoring inputs.

    Not called twice on the same row in any current pipeline, but this
    guard costs nothing and rules out a duplicated-sentence explanation
    paragraph if that ever changes.
    """
    clean_base = str(base or "").strip()
    clean_sentence = str(sentence or "").strip()
    if not clean_base:
        return clean_sentence
    if clean_sentence and clean_sentence in clean_base:
        return clean_base
    if clean_base[-1] not in ".!?":
        clean_base += "."
    return f"{clean_base} {clean_sentence}"


POSITION_REPLACEMENT_RANK = {
    "QB": 18,
    "RB": 36,
    "WR": 48,
    "TE": 18,
    "K": 12,
}
POSITION_SCARCITY_MULTIPLIER = {
    "QB": 0.90,
    "RB": 1.08,
    "WR": 1.00,
    "TE": 1.14,
    "K": 0.25,
}
PLAYER_COLUMNS = [
    "player_id",
    "name",
    "position",
    "team",
    "age",
    "value",
    "search_rank",
    "active",
    "status",
    "years_exp",
    "news_updated",
    "depth_chart_position",
    "depth_chart_order",
    "hashtag",
    "team_abbr",
    "injury_status",
    "sport",
    "fantasy_positions",
    "is_current_fantasy_eligible",
    "player_eligibility_reason",
    "injury_level",
    "injury_risk_score",
    "injury_multiplier",
    "age_penalty",
    "score",
    "news_factor",
    "fantasycalc_value",
    "market_score",
    "age_multiplier",
    "age_curve_score",
    "production_score",
    "production_confidence",
    "production_fallback",
    "production_explanation",
    "scarcity_score",
    "role_score",
    "depth_chart_slot",
    "projected_starter",
    "opportunity_label",
    "opportunity_score",
    "opportunity_confidence",
    "opportunity_signal_confidence",
    "opportunity_fallback",
    "opportunity_source_flags",
    "opportunity_explanation",
    "snap_share",
    "rush_share",
    "target_share",
    "route_participation",
    "opportunity_share",
    "workload_trend",
    "stats_season",
    "games_played",
    "targets",
    "receptions",
    "receiving_yards",
    "receiving_tds",
    "rush_attempts",
    "rushing_yards",
    "rushing_tds",
    "pass_attempts",
    "passing_yards",
    "passing_tds",
    "fantasy_points",
    "fantasy_points_half_ppr",
    "fantasy_points_ppr",
    "ppg",
    "prior_season",
    "prior_games_played",
    "prior_targets",
    "prior_receptions",
    "prior_receiving_yards",
    "prior_receiving_tds",
    "prior_rush_attempts",
    "prior_rushing_yards",
    "prior_rushing_tds",
    "prior_pass_attempts",
    "prior_passing_yards",
    "prior_passing_tds",
    "prior_fantasy_points",
    "prior_fantasy_points_half_ppr",
    "prior_fantasy_points_ppr",
    "prior_ppg",
    "prior_snap_share",
    "prior_opportunity_share",
    "prior_target_share",
    "prior_rush_share",
    "prior_route_participation",
    "recency_sample_n",
    "recency_usage_rate",
    "recency_baseline_rate",
    "recency_trend",
    "recency_confidence",
    "recency_formulation",
    "risk_multiplier",
    "valuation_blend",
    "dynasty_score",
    "value_score",
]

RECENCY_PLAYER_FIELDS = [
    "recency_sample_n",
    "recency_usage_rate",
    "recency_baseline_rate",
    "recency_trend",
    "recency_confidence",
    "recency_formulation",
]


def empty_players_table() -> pd.DataFrame:
    return pd.DataFrame(columns=PLAYER_COLUMNS)


PLAYER_STATS_FIELDS = [
    "stats_season",
    "games_played",
    "targets",
    "receptions",
    "receiving_yards",
    "receiving_tds",
    "rush_attempts",
    "rushing_yards",
    "rushing_tds",
    "pass_attempts",
    "passing_yards",
    "passing_tds",
    "fantasy_points",
    "fantasy_points_half_ppr",
    "fantasy_points_ppr",
    "ppg",
    "snap_share",
    "opportunity_share",
    "target_share",
    "rush_share",
    "route_participation",
]

# Prior-season mirror of supported aggregate fields (player_id join only).
PRIOR_STATS_SOURCE_FIELDS = [
    "stats_season",
    "games_played",
    "targets",
    "receptions",
    "receiving_yards",
    "receiving_tds",
    "rush_attempts",
    "rushing_yards",
    "rushing_tds",
    "pass_attempts",
    "passing_yards",
    "passing_tds",
    "fantasy_points",
    "fantasy_points_half_ppr",
    "fantasy_points_ppr",
    "ppg",
    "snap_share",
    "opportunity_share",
    "target_share",
    "rush_share",
    "route_participation",
]

PRIOR_STATS_FIELD_MAP = {
    "stats_season": "prior_season",
    "games_played": "prior_games_played",
    "targets": "prior_targets",
    "receptions": "prior_receptions",
    "receiving_yards": "prior_receiving_yards",
    "receiving_tds": "prior_receiving_tds",
    "rush_attempts": "prior_rush_attempts",
    "rushing_yards": "prior_rushing_yards",
    "rushing_tds": "prior_rushing_tds",
    "pass_attempts": "prior_pass_attempts",
    "passing_yards": "prior_passing_yards",
    "passing_tds": "prior_passing_tds",
    "fantasy_points": "prior_fantasy_points",
    "fantasy_points_half_ppr": "prior_fantasy_points_half_ppr",
    "fantasy_points_ppr": "prior_fantasy_points_ppr",
    "ppg": "prior_ppg",
    "snap_share": "prior_snap_share",
    "opportunity_share": "prior_opportunity_share",
    "target_share": "prior_target_share",
    "rush_share": "prior_rush_share",
    "route_participation": "prior_route_participation",
}

PRIOR_PLAYER_STATS_FIELDS = list(PRIOR_STATS_FIELD_MAP.values())

PUBLIC_PLAYER_SNAPSHOT_HYDRATION_COLUMNS = (
    "name",
    "position",
    "team",
    "age",
    "active",
    "status",
    "years_exp",
    "news_updated",
    "depth_chart_position",
    "depth_chart_order",
    "hashtag",
    "team_abbr",
    "injury_status",
    "canonical_player_id",
    "sleeper_id",
    "depth_chart_slot",
    "projected_starter",
    "snap_share",
    "rush_share",
    "target_share",
    "route_participation",
    "opportunity_share",
    "injury_level",
    "injury_risk_score",
    "injury_multiplier",
    "risk_multiplier",
    "non_injury_risk_multiplier",
    *PLAYER_STATS_FIELDS,
    *PRIOR_PLAYER_STATS_FIELDS,
    *RECENCY_PLAYER_FIELDS,
)


def _merge_stats_fields(
    enriched: pd.DataFrame,
    stats_payload: Dict[str, Dict[str, Any]],
    *,
    source_fields: Sequence[str],
    field_map: Dict[str, str] | None = None,
) -> pd.DataFrame:
    """Left-join stats by player_id. field_map renames source→destination columns."""

    mapping = field_map or {name: name for name in source_fields}
    dest_fields = [mapping[name] for name in source_fields if name in mapping]
    if not isinstance(stats_payload, dict) or not stats_payload:
        for field_name in dest_fields:
            if field_name not in enriched.columns:
                enriched[field_name] = None
        return enriched

    records = []
    for player_id, values in stats_payload.items():
        if not isinstance(values, dict):
            continue
        record: Dict[str, Any] = {"player_id": str(player_id)}
        for source_name in source_fields:
            dest_name = mapping.get(source_name)
            if not dest_name:
                continue
            if source_name in values and values.get(source_name) is not None:
                record[dest_name] = values.get(source_name)
        if len(record) > 1:
            records.append(record)

    if not records:
        for field_name in dest_fields:
            if field_name not in enriched.columns:
                enriched[field_name] = None
        return enriched

    stats_df = pd.DataFrame.from_records(records).drop_duplicates("player_id", keep="last")
    stats_df["player_id"] = stats_df["player_id"].astype(str)
    enriched = enriched.copy()
    enriched["player_id"] = enriched["player_id"].astype(str)
    joined = enriched.merge(stats_df, on="player_id", how="left", suffixes=("", "__stats"))
    for field_name in dest_fields:
        stats_field = f"{field_name}__stats"
        if stats_field not in joined.columns:
            if field_name not in joined.columns:
                joined[field_name] = None
            continue
        incoming = joined[stats_field]
        if field_name in joined.columns:
            joined[field_name] = incoming.combine_first(joined[field_name])
        else:
            joined[field_name] = incoming
        joined = joined.drop(columns=[stats_field])
    return joined


def week_observation_usable(week_row: Dict[str, Any] | None) -> bool:
    """True when a retained week is a real participation observation (not bye/DNP)."""

    if not isinstance(week_row, dict):
        return False
    try:
        gp = float(week_row.get("games_played") or 0)
    except Exception:
        gp = 0.0
    if gp >= 1:
        return True
    for key in ("targets", "receptions", "rush_attempts", "pass_attempts"):
        try:
            if float(week_row.get(key) or 0) > 0:
                return True
        except Exception:
            continue
    snap = normalize_snap_share(week_row.get("snap_share"))
    return bool(snap is not None and snap > 0.0)


def weekly_usage_rate(position: str, week_row: Dict[str, Any]) -> float | None:
    """Position-specific per-game workload from one usable week observation."""

    position = str(position or "").upper().strip()
    if not week_observation_usable(week_row):
        return None
    # Sleeper omits every zero-valued stat key, so on a week the player really
    # played (``gp``; see ``sleeper.week_row_played``) a missing count is a
    # real 0 — a WR who played with no targets had a 0-usage week, which is
    # exactly the role collapse "Cooling" must see. Off a played week, a
    # missing key stays unknown.
    played = sleeper_module.week_row_played(week_row)

    def _week_stat(key: str) -> float | None:
        if key not in week_row or week_row.get(key) is None:
            return 0.0 if played else None
        value = float_or_default_any(week_row.get(key), None)
        if value is None or not np.isfinite(value):
            return None
        return value

    targets = _week_stat("targets")
    receptions = _week_stat("receptions")
    rush = _week_stat("rush_attempts")
    pass_att = _week_stat("pass_attempts")
    if position == "RB":
        if rush is None and targets is None:
            return None
        return float((rush or 0.0) + (targets or 0.0))
    if position in {"WR", "TE"}:
        if targets is None and receptions is None:
            return None
        if targets is not None:
            return float(targets)
        scale = 1.35 if position == "WR" else 1.25
        return float((receptions or 0.0) * scale)
    if position == "QB":
        if pass_att is None:
            return None
        rush_bonus = min(6.0, max(0.0, (rush or 0.0) * 0.25))
        return float(pass_att + rush_bonus)
    return None


def _mean_usage(position: str, weeks: List[Dict[str, Any]]) -> float | None:
    rates = [weekly_usage_rate(position, week) for week in weeks]
    rates = [rate for rate in rates if rate is not None]
    if not rates:
        return None
    return float(sum(rates) / len(rates))


def _weighted_usage(position: str, weeks_newest_first: List[Dict[str, Any]]) -> float | None:
    if not weeks_newest_first:
        return None
    weights = RECENCY_WEIGHTS[: len(weeks_newest_first)]
    # Renormalize if window shorter than 4.
    weight_sum = float(sum(weights))
    total = 0.0
    used = 0.0
    for week, weight in zip(weeks_newest_first, weights):
        rate = weekly_usage_rate(position, week)
        if rate is None:
            continue
        total += rate * float(weight)
        used += float(weight)
    if used <= 0:
        return None
    return float(total / used)


def evaluate_recency_formulations(
    position: str,
    weekly: Sequence[Dict[str, Any]] | None,
) -> Dict[str, float | None]:
    """Compare candidate windows for audits/tests (not all applied in valuation)."""

    usable = [row for row in (weekly or []) if week_observation_usable(row)]
    usable = sorted(usable, key=lambda row: int(row.get("week") or 0))
    newest_first = list(reversed(usable))
    out: Dict[str, float | None] = {
        "last2": _mean_usage(position, newest_first[:2]) if len(newest_first) >= 2 else None,
        "last3": _mean_usage(position, newest_first[:3]) if len(newest_first) >= 3 else None,
        "last4": _mean_usage(position, newest_first[:4]) if len(newest_first) >= 4 else None,
        "weighted4": _weighted_usage(position, newest_first[:RECENCY_WINDOW]),
    }
    window = newest_first[:RECENCY_WINDOW]
    window_weeks = {int(row.get("week") or 0) for row in window}
    earlier = [row for row in usable if int(row.get("week") or 0) not in window_weeks]
    baseline = _mean_usage(position, earlier) if len(earlier) >= 2 else _mean_usage(position, usable)
    recent = out["weighted4"]
    if recent is None or baseline is None or baseline <= 0:
        out["recent_vs_baseline"] = None
    else:
        out["recent_vs_baseline"] = float(recent / baseline - 1.0)
    return out


def compute_recency_features(
    position: str,
    weekly: Sequence[Dict[str, Any]] | None,
    *,
    status: str = "",
    injury_status: str = "",
    injury_weeks: Dict[int, str] | None = None,
) -> Dict[str, Any]:
    """Build capped recency trend features from retained weekly observations.

    ``injury_weeks`` ({week: reason}, from ``usage_trends.injury_affected_weeks_for``)
    names games shaped by injury (listed Out/Doubtful/limited, a return game, a
    game he left early). Those games never enter the window or the baseline, so
    an injury-shortened stretch is not read as a falling role. ``None`` (no
    injury record for the week) keeps every game, as before.

    Selected formulation: weighted last-4 usable games vs earlier-season baseline.
    Major injury → fail-neutral (risk owns availability). Missing weeks (bye/DNP)
    never enter the window as zero-usage games.
    """

    empty = {
        "recency_sample_n": 0,
        "recency_usage_rate": None,
        "recency_baseline_rate": None,
        "recency_trend": 0.0,
        "recency_confidence": 0.0,
        "recency_formulation": RECENCY_FORMULATION,
    }
    injury_excluded = False
    injury_key = injury_level(status, injury_status)
    if injury_key in {"major"}:
        empty["recency_formulation"] = "fail_neutral_injury"
        return empty

    usable = [row for row in (weekly or []) if week_observation_usable(row)]
    if injury_weeks:
        healthy = [row for row in usable if int(row.get("week") or 0) not in injury_weeks]
        if len(healthy) != len(usable):
            injury_excluded = True
            usable = healthy
    usable = sorted(usable, key=lambda row: int(row.get("week") or 0))
    sample_n = len(usable)
    empty["recency_sample_n"] = int(sample_n)
    if sample_n < RECENCY_MIN_SAMPLE:
        return empty

    newest_first = list(reversed(usable))
    window = newest_first[:RECENCY_WINDOW]
    recent = _weighted_usage(position, window)
    window_weeks = {int(row.get("week") or 0) for row in window}
    earlier = [row for row in usable if int(row.get("week") or 0) not in window_weeks]
    if len(earlier) >= 2:
        baseline = _mean_usage(position, earlier)
        baseline_source = "earlier_season"
    else:
        baseline = _mean_usage(position, usable)
        baseline_source = "full_usable"
    if recent is None or baseline is None or baseline <= 0:
        return empty

    raw_trend = float(recent / baseline - 1.0)
    trend = float(max(-RECENCY_TREND_CLIP, min(RECENCY_TREND_CLIP, raw_trend)))
    # n=3 → 0.33, n=4 → 0.67, n≥5 → 1.0 — suppresses one-game-after-two spikes.
    confidence = float(min(1.0, max(0.0, (sample_n - 2) / 3.0)))
    if injury_key == "moderate" and trend < 0:
        # Avoid stacking injury absences as a role-collapse signal.
        confidence *= 0.35
    return {
        "recency_sample_n": int(sample_n),
        "recency_usage_rate": float(round(recent, 4)),
        "recency_baseline_rate": float(round(baseline, 4)),
        "recency_trend": float(round(trend, 4)),
        "recency_confidence": float(round(confidence, 4)),
        "recency_formulation": f"{RECENCY_FORMULATION}:{baseline_source}" + (":injury_games_excluded" if injury_excluded else ""),
    }


def _injury_weeks_for(player_id: str, weekly: Sequence[Dict[str, Any]] | None, values: Any) -> Dict[int, str] | None:
    """Injury-affected played weeks for one player (the usage-trend module owns the rule); None when unknown."""

    if not weekly or not player_id:
        return None
    try:
        from modules import usage_trends

        season = int((values or {}).get("stats_season") or 0) if isinstance(values, dict) else 0
        return usage_trends.injury_affected_weeks_for(player_id, weekly, season or None) or None
    except Exception:
        return None


def _recency_float(row: Any, key: str, default: float = 0.0) -> float:
    """One recency column off a Series/dict row, NaN- and type-safe."""

    try:
        raw = row.get(key)
    except AttributeError:
        return default
    if raw is None:
        return default
    try:
        if pd.isna(raw):
            return default
    except (TypeError, ValueError):
        pass
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return default
    return value if np.isfinite(value) else default


def recency_trend_display(row: Any) -> Dict[str, Any] | None:
    """Reader-facing usage-trend read off the stored recency columns.

    Presentation only: this never changes ``recency_trend``/
    ``recency_confidence`` or how valuation consumes them (see
    ``compute_recency_features`` for the one definition) — it only decides
    whether the already-computed read is strong enough to *narrate*, and in
    what words.

    The gate is deliberately stricter than the valuation blend's. Scoring
    applies any ``|trend| > 0.02`` at whatever confidence it carries, because
    a weight nudge scaled by confidence degrades gracefully; a badge telling
    a human "his usage is trending up" does not, so display requires:

    * ``recency_confidence >= RECENCY_DISPLAY_MIN_CONFIDENCE`` (0.66), i.e.
      at least 4 usable games. ``compute_recency_features`` scores n=3 at
      0.33 precisely to "suppress one-game-after-two spikes", so a 3-game
      read is exactly the sample we decline to narrate.
    * ``|recency_trend| >= RECENCY_DISPLAY_MIN_TREND`` (5% of baseline
      usage). Below that the direction is noise to someone reading it as
      buy-low / sell-high evidence.

    Moderate-injury *negative* reads are already damped upstream to 0.35x
    confidence, which drops them under the gate on their own — a player who
    simply missed time never renders as a role collapse.

    Returns ``None`` when the read does not clear the gate.
    """

    if row is None:
        return None
    sample_n = int(_recency_float(row, "recency_sample_n", 0.0))
    trend = _recency_float(row, "recency_trend", 0.0)
    confidence = _recency_float(row, "recency_confidence", 0.0)
    if sample_n < RECENCY_COOLING_MIN_GAMES:
        return None
    if confidence < RECENCY_DISPLAY_MIN_CONFIDENCE:
        return None
    if abs(trend) < RECENCY_DISPLAY_MIN_TREND:
        return None

    rising = trend > 0
    confidence_key = "high" if confidence >= RECENCY_DISPLAY_HIGH_CONFIDENCE else "moderate"
    trend_pct = int(round(trend * 100))
    magnitude = abs(trend_pct)
    label = "Usage trending up" if rising else "Usage trending down"
    window = min(RECENCY_WINDOW, sample_n)
    usage_rate = _recency_float(row, "recency_usage_rate", 0.0)
    baseline_rate = _recency_float(row, "recency_baseline_rate", 0.0)
    detail = (
        f"Weighted last {window} games vs earlier-season baseline "
        f"({sample_n} usable games)."
    )
    if usage_rate > 0 and baseline_rate > 0:
        detail = (
            f"Weighted last {window} games {usage_rate:.1f} vs "
            f"{baseline_rate:.1f} baseline ({sample_n} usable games)."
        )
    return {
        "direction": "up" if rising else "down",
        "trend": float(trend),
        "trend_pct": int(trend_pct),
        "magnitude_pct": int(magnitude),
        "confidence": float(confidence),
        "confidence_key": confidence_key,
        "confidence_label": f"{confidence_key} confidence",
        "sample_n": int(sample_n),
        "window": int(window),
        "usage_rate": float(usage_rate) if usage_rate > 0 else None,
        "baseline_rate": float(baseline_rate) if baseline_rate > 0 else None,
        "arrow": "▲" if rising else "▼",
        "tone": "positive" if rising else "negative",
        "label": label,
        "summary": f"{label} {magnitude}% ({confidence_key} confidence)",
        "detail": detail,
    }


def attach_recency_features(
    player_df: pd.DataFrame,
    player_stats: Dict[str, Dict[str, Any]] | None,
) -> pd.DataFrame:
    """Attach summary recency columns from stats-cache weekly rows (no raw weeks)."""

    if player_df is None or player_df.empty:
        return player_df
    enriched = player_df.copy()
    for field_name in RECENCY_PLAYER_FIELDS:
        if field_name not in enriched.columns:
            enriched[field_name] = None

    stats_payload = player_stats if isinstance(player_stats, dict) else {}
    if not stats_payload or "player_id" not in enriched.columns:
        enriched["recency_sample_n"] = 0
        enriched["recency_trend"] = 0.0
        enriched["recency_confidence"] = 0.0
        enriched["recency_formulation"] = RECENCY_FORMULATION
        return enriched

    records = []
    for _, row in enriched.iterrows():
        player_id = str(row.get("player_id") or "")
        values = stats_payload.get(player_id) if player_id else None
        weekly = values.get("weekly") if isinstance(values, dict) else None
        weekly_rows = weekly if isinstance(weekly, list) else None
        features = compute_recency_features(
            str(row.get("position") or ""),
            weekly_rows,
            status=str(row.get("status") or ""),
            injury_status=str(row.get("injury_status") or ""),
            injury_weeks=_injury_weeks_for(player_id, weekly_rows, values),
        )
        features["player_id"] = player_id
        records.append(features)

    if not records:
        return enriched
    recency_df = pd.DataFrame.from_records(records)
    merged = enriched.drop(columns=[c for c in RECENCY_PLAYER_FIELDS if c in enriched.columns], errors="ignore")
    merged = merged.merge(recency_df, on="player_id", how="left")
    merged["recency_sample_n"] = pd.to_numeric(merged.get("recency_sample_n"), errors="coerce").fillna(0).astype(int)
    merged["recency_trend"] = pd.to_numeric(merged.get("recency_trend"), errors="coerce").fillna(0.0)
    merged["recency_confidence"] = pd.to_numeric(merged.get("recency_confidence"), errors="coerce").fillna(0.0)
    merged["recency_formulation"] = merged.get("recency_formulation", RECENCY_FORMULATION).fillna(RECENCY_FORMULATION)
    return merged


def attach_player_stats(
    player_df: pd.DataFrame,
    player_stats: Dict[str, Dict[str, Any]] | None = None,
    prior_stats: Dict[str, Dict[str, Any]] | None = None,
    *,
    load_prior: bool | None = None,
) -> pd.DataFrame:
    """Join current (+ optional prior) season stats by Sleeper player_id.

    Missing values stay missing — never invent zeroes. Prior fields are prefixed
    and kept separate from the current-season aggregate.

    When ``player_stats`` is omitted, both current and prior seasons are loaded
    from the canonical Sleeper caches. Passing an explicit current payload without
    ``prior_stats`` leaves prior columns empty unless ``load_prior=True``.
    """
    if player_df is None or player_df.empty:
        return player_df

    auto_current = player_stats is None
    stats_payload = get_season_player_stats() if auto_current else player_stats
    enriched = _merge_stats_fields(
        player_df.copy(),
        stats_payload if isinstance(stats_payload, dict) else {},
        source_fields=PLAYER_STATS_FIELDS,
    )

    if prior_stats is not None:
        prior_payload = prior_stats
    elif load_prior is False:
        prior_payload = {}
    elif load_prior is True or auto_current:
        try:
            prior_payload = get_prior_season_player_stats()
        except Exception:
            prior_payload = {}
    else:
        prior_payload = {}

    enriched = _merge_stats_fields(
        enriched,
        prior_payload if isinstance(prior_payload, dict) else {},
        source_fields=PRIOR_STATS_SOURCE_FIELDS,
        field_map=PRIOR_STATS_FIELD_MAP,
    )
    enriched = _fill_missing_ppg(enriched)
    # Compute capped recency summaries from retained weekly rows (cache-side).
    # Do not attach raw weekly lists onto the valuation/UI frame.
    return attach_recency_features(
        enriched,
        stats_payload if isinstance(stats_payload, dict) else {},
    )


def _fill_missing_ppg(frame: pd.DataFrame) -> pd.DataFrame:
    """Derive ppg = PPR points / games for rows that have both but no ppg."""

    if not {"ppg", "games_played", "fantasy_points_ppr"}.issubset(frame.columns):
        return frame
    games = pd.to_numeric(frame["games_played"], errors="coerce")
    points = pd.to_numeric(frame["fantasy_points_ppr"], errors="coerce")
    ppg = pd.to_numeric(frame["ppg"], errors="coerce")
    fill = ppg.isna() & games.gt(0) & points.notna()
    if fill.any():
        frame = frame.copy()
        frame["ppg"] = ppg
        frame.loc[fill, "ppg"] = points[fill] / games[fill]
    return frame


def rank_to_value(search_rank) -> int:
    """
    Convert Sleeper search_rank into a dynasty-ish value curve.
    Top players need meaningful separation; deep/unranked players should not
    tie with real starters.

    Three tiers share one continuous, strictly non-increasing curve. Each
    tier's ceiling is anchored to the exact value the previous tier reached
    at its final rank (rather than an independent reset constant) — a reset
    would let a worse search_rank (e.g. #251) jump to a far higher value than
    a better one (e.g. #250), which directly breaks the "should not tie with
    real starters" guarantee above.
    """
    try:
        rank = int(search_rank)
    except Exception:
        return 0

    if rank <= 0 or rank >= UNRANKED_SEARCH_RANK:
        return 0

    if rank <= 250:
        return int(round(10000 * ((251 - rank) / 250) ** 0.72))

    tier1_floor = 10000 * (1 / 250) ** 0.72  # value at rank 250
    if rank <= 500:
        return int(round(tier1_floor * ((501 - rank) / 250) ** 1.2))

    tier2_floor = tier1_floor * (1 / 250) ** 1.2  # value at rank 500
    if rank <= 900:
        return int(round(tier2_floor * ((901 - rank) / 400) ** 1.3))
    return 0


def _normalize_name(name: str) -> str:
    """Market-matching key (delegates to the single normalizer in modules.player_names)."""

    return player_name_key(name)


# Rows persisted before ages became nullable carry 99 for "unknown".
LEGACY_UNKNOWN_AGE = 90.0


def _age_curve_arrays(position: str) -> tuple[np.ndarray, np.ndarray]:
    points = AGE_CURVE_CONTROL_POINTS.get(str(position or "").upper()) or (
        (22.0, 1.0),
        (30.0, 1.0),
    )
    ages = np.asarray([float(age) for age, _ in points], dtype=float)
    multipliers = np.asarray([float(mult) for _, mult in points], dtype=float)
    return ages, multipliers


def age_multiplier(position: str, age) -> float:
    """Continuous position-aware dynasty age multiplier (piecewise-linear).

    Missing/invalid age returns 1.0 (neutral). Curves are smooth across integer
    ages — no bucket cliffs.
    """

    try:
        age_value = float(age)
    except Exception:
        return 1.0
    if not np.isfinite(age_value) or age_value >= LEGACY_UNKNOWN_AGE:
        return 1.0

    ages, multipliers = _age_curve_arrays(position)
    return float(np.interp(age_value, ages, multipliers))


def age_multiplier_series(positions: Sequence[Any], ages: Sequence[Any]) -> pd.Series:
    """Vectorized age multipliers aligned to an input index."""

    position_series = pd.Series(list(positions)).astype(str).str.upper()
    age_series = pd.to_numeric(pd.Series(list(ages)), errors="coerce")
    out = np.ones(len(position_series), dtype=float)
    age_values = age_series.to_numpy(dtype=float)
    valid_age = np.isfinite(age_values) & (age_values < LEGACY_UNKNOWN_AGE)
    for position, points in AGE_CURVE_CONTROL_POINTS.items():
        mask = (position_series.to_numpy() == position) & valid_age
        if not mask.any():
            continue
        ages_arr = np.asarray([float(a) for a, _ in points], dtype=float)
        mults = np.asarray([float(m) for _, m in points], dtype=float)
        out[mask] = np.interp(age_values[mask], ages_arr, mults)
    return pd.Series(out, index=position_series.index, dtype=float)


# A "prime window" derived directly from AGE_CURVE_CONTROL_POINTS — the same
# curve already discounting every player's dynasty value by age — rather
# than a separately invented number. Each curve above RISES to its own peak/
# plateau and then declines, so "prime" is the age range where the
# multiplier stays within this fraction of that position's peak: from the
# age where the curve first rises to the threshold through the age where it
# first drops back below it, each boundary linearly interpolated for a
# smooth edge rather than snapping to the nearest tabulated age.
#
# (An earlier version of this function assumed every curve's first control
# point WAS the peak — true only because every curve back then wrongly put
# its peak at the youngest tabulated age. Now that each curve has a real
# rise phase before the peak, the window's start must be found the same way
# its end already was: by walking the curve for a threshold crossing, not by
# assuming the first point is the start.)
PRIME_WINDOW_THRESHOLD = 0.90


def prime_window_for_position(position: str) -> tuple[float, float] | None:
    """(start_age, end_age) of the position's prime window, or None for an
    unrecognized position. See PRIME_WINDOW_THRESHOLD for the definition."""

    points = AGE_CURVE_CONTROL_POINTS.get(str(position or "").upper())
    if not points:
        return None
    peak = max(mult for _, mult in points)
    threshold = peak * PRIME_WINDOW_THRESHOLD
    start_age = points[0][0]
    end_age = points[-1][0]
    for (age_a, mult_a), (age_b, mult_b) in zip(points, points[1:]):
        if mult_a < threshold <= mult_b:
            frac = (threshold - mult_a) / (mult_b - mult_a)
            start_age = age_a + frac * (age_b - age_a)
            break
        if mult_a >= threshold:
            start_age = age_a
            break
    for (age_a, mult_a), (age_b, mult_b) in zip(points, points[1:]):
        if mult_a >= threshold and mult_b < threshold:
            frac = (mult_a - threshold) / (mult_a - mult_b)
            end_age = age_a + frac * (age_b - age_a)
            break
        if mult_b >= threshold:
            end_age = age_b
    return round(start_age, 1), round(end_age, 1)


def prime_window_status(position: str, age) -> dict[str, Any] | None:
    """start_age/end_age plus where this specific player's current age sits
    relative to their position's prime window ('before'/'in'/'after').
    Returns None when the position is unrecognized or age is missing/invalid
    — never a guessed status."""

    window = prime_window_for_position(position)
    if window is None:
        return None
    try:
        age_value = float(age)
    except (TypeError, ValueError):
        return None
    if not np.isfinite(age_value):
        return None
    start_age, end_age = window
    if age_value < start_age:
        status = "before"
    elif age_value > end_age:
        status = "after"
    else:
        status = "in"
    return {"start_age": start_age, "end_age": end_age, "status": status}


def _safe_rate(total, games) -> float | None:
    try:
        games_value = float(games)
        total_value = float(total)
    except Exception:
        return None
    if not np.isfinite(games_value) or games_value <= 0:
        return None
    if not np.isfinite(total_value):
        return None
    return total_value / games_value


def production_sample_confidence(games_played) -> float:
    """0..1 confidence from season sample size. Tiny samples do not dominate."""

    try:
        games = float(games_played)
    except Exception:
        return 0.0
    if not np.isfinite(games) or games <= 0:
        return 0.0
    return float(min(1.0, games / PRODUCTION_FULL_SAMPLE_GAMES))


def role_continuity_guard(depth_chart_slot=None, prior_quality: float | None = None) -> float:
    """Dampen prior production when current role disagrees with prior workload.

    Current role owns opportunity. Prior season only stabilizes production
    evidence — demotions and promotions must not inherit the wrong season.
    """

    if prior_quality is None:
        return 0.0
    try:
        prior_q = float(prior_quality)
    except Exception:
        return 0.0
    if not np.isfinite(prior_q):
        return 0.0
    try:
        slot = int(float(depth_chart_slot))
    except Exception:
        slot = 0

    prior_was_lead = prior_q >= 0.55
    prior_was_low = prior_q <= 0.35

    if slot == 1:
        # New/current starter: do not let a weak prior suppress them.
        return 0.20 if prior_was_low else 1.0
    if slot == 2:
        return 0.40 if prior_was_lead else 0.70
    if slot >= 3:
        # Buried now: former lead workload must not mint starter-like production.
        return 0.10 if prior_was_lead else 0.35
    # Unknown depth: modest prior trust, lower if prior looked like a lead.
    return 0.35 if prior_was_lead else 0.50


def prior_evidence_weight(current_confidence: float, prior_confidence: float, guard: float) -> float:
    """Continuous prior influence: (1 - current_conf) * prior_conf * role_guard."""

    try:
        c = float(current_confidence)
    except Exception:
        c = 0.0
    try:
        p = float(prior_confidence)
    except Exception:
        p = 0.0
    try:
        g = float(guard)
    except Exception:
        g = 0.0
    c = max(0.0, min(1.0, c if np.isfinite(c) else 0.0))
    p = max(0.0, min(1.0, p if np.isfinite(p) else 0.0))
    g = max(0.0, min(1.0, g if np.isfinite(g) else 0.0))
    return float((1.0 - c) * p * g)


def blend_production_evidence(
    *,
    current_quality: float | None,
    current_confidence: float,
    prior_quality: float | None,
    prior_confidence: float,
    role_guard: float,
) -> tuple[float, float, str]:
    """Blend current/prior observed quality toward neutral. Returns score, conf, tag.

    Not a third additive weight — prior only stabilizes the production term.
    """

    neutral = float(PRODUCTION_NEUTRAL_ANCHOR)
    c = max(0.0, min(1.0, float(current_confidence or 0.0)))
    p = max(0.0, min(1.0, float(prior_confidence or 0.0)))
    g = max(0.0, min(1.0, float(role_guard or 0.0)))
    w_prior = prior_evidence_weight(c, p, g)

    has_current = current_quality is not None and c > 0.0
    has_prior = prior_quality is not None and w_prior > 0.0

    if not has_current and not has_prior:
        return neutral, 0.0, "neutral_anchor"

    if has_current and has_prior:
        total = c + w_prior
        quality = (c * float(current_quality) + w_prior * float(prior_quality)) / total
        effective_conf = min(1.0, total)
        tag = "current_plus_prior"
    elif has_current:
        quality = float(current_quality)
        effective_conf = c
        tag = "current_only"
    else:
        quality = float(prior_quality)
        # Prior-only never claims a full current sample.
        effective_conf = min(PRIOR_ONLY_CONFIDENCE_CAP, w_prior)
        tag = "prior_only"

    observed = 1800.0 + float(quality) * 8200.0
    blended = effective_conf * observed + (1.0 - effective_conf) * neutral
    blended = max(PRODUCTION_SCORE_FLOOR, min(PRODUCTION_SCORE_CEILING, blended))
    return float(blended), float(effective_conf), tag


def _usage_quality_from_rates(position: str, *, rates: Dict[str, float | None]) -> tuple[float | None, str]:
    """Map per-game usage rates → 0..1 quality. None when evidence is insufficient."""

    position = str(position or "").upper()
    if position == "RB":
        rush = rates.get("rush_att_pg")
        tgt = rates.get("targets_pg")
        if rush is None and tgt is None:
            return None, "no RB usage rates"
        touches = (rush or 0.0) + (tgt or 0.0)
        # ~22 touches/g elite lead; ~12 solid; ~6 committee/depth
        quality = max(0.0, min(1.0, touches / 22.0))
        return quality, f"RB touches/g={touches:.1f}"
    if position == "WR":
        tgt = rates.get("targets_pg")
        rec = rates.get("receptions_pg")
        if tgt is None and rec is None:
            return None, "no WR usage rates"
        # Prefer targets; receptions as soft corroboration.
        primary = tgt if tgt is not None else (rec or 0.0) * 1.35
        quality = max(0.0, min(1.0, float(primary) / 10.0))
        return quality, f"WR targets/g={(tgt if tgt is not None else 0.0):.1f}"
    if position == "TE":
        tgt = rates.get("targets_pg")
        rec = rates.get("receptions_pg")
        if tgt is None and rec is None:
            return None, "no TE usage rates"
        primary = tgt if tgt is not None else (rec or 0.0) * 1.25
        quality = max(0.0, min(1.0, float(primary) / 7.5))
        return quality, f"TE targets/g={(tgt if tgt is not None else 0.0):.1f}"
    if position == "QB":
        att = rates.get("pass_att_pg")
        rush_yd = rates.get("rush_yd_pg")
        if att is None:
            return None, "no QB attempt rates"
        # ~34 att/g full-time starter; backups cluster much lower.
        pass_q = max(0.0, min(1.0, float(att) / 34.0))
        rush_bonus = 0.0
        if rush_yd is not None:
            rush_bonus = max(0.0, min(0.12, float(rush_yd) / 200.0))
        quality = max(0.0, min(1.0, pass_q + rush_bonus))
        return quality, f"QB pass_att/g={float(att):.1f}"
    if position == "K":
        # Kickers lack reliable usage in this feed — defer to market fallback.
        return None, "kicker usage unavailable"
    return None, "unsupported position"


def production_usage_score(
    *,
    position: str,
    market_score: float,
    games_played=None,
    targets=None,
    receptions=None,
    rush_attempts=None,
    rushing_yards=None,
    pass_attempts=None,
    years_exp=None,
    prior_games_played=None,
    prior_targets=None,
    prior_receptions=None,
    prior_rush_attempts=None,
    prior_rushing_yards=None,
    prior_pass_attempts=None,
    depth_chart_slot=None,
) -> Dict[str, Any]:
    """Build a 0..10000 production/usage component with sample-confidence blending.

    Missing or tiny samples blend toward PRODUCTION_NEUTRAL_ANCHOR (not market).
    Prior-season rates stabilize sparse current samples; they are not a separate
    composite weight. Opportunity/role remain current-owned.
    """

    try:
        market = float(market_score)
    except Exception:
        market = 0.0
    market = max(0.0, min(PRODUCTION_SCORE_CEILING, market))
    _ = market

    current_conf = production_sample_confidence(games_played)
    prior_conf = production_sample_confidence(prior_games_played)
    current_rates = {
        "targets_pg": _safe_rate(targets, games_played),
        "receptions_pg": _safe_rate(receptions, games_played),
        "rush_att_pg": _safe_rate(rush_attempts, games_played),
        "rush_yd_pg": _safe_rate(rushing_yards, games_played),
        "pass_att_pg": _safe_rate(pass_attempts, games_played),
    }
    prior_rates = {
        "targets_pg": _safe_rate(prior_targets, prior_games_played),
        "receptions_pg": _safe_rate(prior_receptions, prior_games_played),
        "rush_att_pg": _safe_rate(prior_rush_attempts, prior_games_played),
        "rush_yd_pg": _safe_rate(prior_rushing_yards, prior_games_played),
        "pass_att_pg": _safe_rate(prior_pass_attempts, prior_games_played),
    }
    current_quality, current_detail = _usage_quality_from_rates(position, rates=current_rates)
    prior_quality, prior_detail = _usage_quality_from_rates(position, rates=prior_rates)
    if current_quality is None or current_conf <= 0.0:
        current_quality = None
    if prior_quality is None or prior_conf <= 0.0:
        prior_quality = None

    guard = role_continuity_guard(depth_chart_slot, prior_quality)
    blended, effective_conf, tag = blend_production_evidence(
        current_quality=current_quality,
        current_confidence=current_conf,
        prior_quality=prior_quality,
        prior_confidence=prior_conf,
        role_guard=guard,
    )

    try:
        yexp = float(years_exp)
    except Exception:
        yexp = None
    rookie_note = ""
    if yexp is not None and yexp <= 0:
        rookie_note = " rookie/no NFL sample;"

    if tag == "neutral_anchor":
        explanation = (
            f"production deferred to neutral ({current_detail};{rookie_note} "
            f"current_conf={current_conf:.2f}; prior_conf={prior_conf:.2f}; "
            f"fallback=neutral_anchor)"
        )
        return {
            "production_score": float(round(float(PRODUCTION_NEUTRAL_ANCHOR), 2)),
            "production_confidence": 0.0,
            "production_fallback": "neutral_anchor",
            "production_explanation": explanation.strip(),
        }

    explanation = (
        f"{current_detail}; prior={prior_detail}; "
        f"blend={blended:.0f} (effective_conf={effective_conf:.2f}; "
        f"current_conf={current_conf:.2f}; prior_conf={prior_conf:.2f}; "
        f"role_guard={guard:.2f}; fallback={tag})"
    )
    return {
        "production_score": float(round(blended, 2)),
        "production_confidence": float(effective_conf),
        "production_fallback": tag,
        "production_explanation": explanation,
    }


def _position_usage_quality_series(
    position: pd.Series,
    *,
    targets_pg: pd.Series,
    receptions_pg: pd.Series,
    rush_att_pg: pd.Series,
    rush_yd_pg: pd.Series,
    pass_att_pg: pd.Series,
) -> tuple[pd.Series, pd.Series]:
    quality = pd.Series(np.nan, index=position.index, dtype=float)
    detail = pd.Series("unsupported position", index=position.index, dtype=object)

    rb = position == "RB"
    if bool(rb.any()):
        touches = rush_att_pg.where(rb).fillna(0.0) + targets_pg.where(rb).fillna(0.0)
        has = rush_att_pg.notna() | targets_pg.notna()
        quality.loc[rb & has] = (touches.loc[rb & has] / 22.0).clip(0.0, 1.0)
        detail.loc[rb & has] = touches.loc[rb & has].map(lambda v: f"RB touches/g={float(v):.1f}")
        detail.loc[rb & ~has] = "no RB usage rates"

    wr = position == "WR"
    if bool(wr.any()):
        primary = targets_pg.where(targets_pg.notna(), receptions_pg * 1.35)
        has = targets_pg.notna() | receptions_pg.notna()
        quality.loc[wr & has] = (primary.loc[wr & has] / 10.0).clip(0.0, 1.0)
        detail.loc[wr & has] = targets_pg.fillna(0.0).loc[wr & has].map(
            lambda v: f"WR targets/g={float(v):.1f}"
        )
        detail.loc[wr & ~has] = "no WR usage rates"

    te = position == "TE"
    if bool(te.any()):
        primary = targets_pg.where(targets_pg.notna(), receptions_pg * 1.25)
        has = targets_pg.notna() | receptions_pg.notna()
        quality.loc[te & has] = (primary.loc[te & has] / 7.5).clip(0.0, 1.0)
        detail.loc[te & has] = targets_pg.fillna(0.0).loc[te & has].map(
            lambda v: f"TE targets/g={float(v):.1f}"
        )
        detail.loc[te & ~has] = "no TE usage rates"

    qb = position == "QB"
    if bool(qb.any()):
        has = pass_att_pg.notna()
        pass_q = (pass_att_pg.loc[qb & has] / 34.0).clip(0.0, 1.0)
        rush_bonus = (rush_yd_pg.fillna(0.0).loc[qb & has] / 200.0).clip(0.0, 0.12)
        quality.loc[qb & has] = (pass_q + rush_bonus).clip(0.0, 1.0)
        detail.loc[qb & has] = pass_att_pg.loc[qb & has].map(
            lambda v: f"QB pass_att/g={float(v):.1f}"
        )
        detail.loc[qb & ~has] = "no QB attempt rates"

    detail.loc[position == "K"] = "kicker usage unavailable"
    return quality, detail


def production_usage_frame(df: pd.DataFrame) -> pd.DataFrame:
    """Production components for an entire player frame (vectorized rates)."""

    empty = pd.DataFrame(
        {
            "production_score": pd.Series(dtype=float),
            "production_confidence": pd.Series(dtype=float),
            "production_fallback": pd.Series(dtype=object),
            "production_explanation": pd.Series(dtype=object),
        }
    )
    if df is None or getattr(df, "empty", True):
        return empty

    if "games_played" in df.columns:
        games = pd.to_numeric(df["games_played"], errors="coerce")
    else:
        games = pd.Series(np.nan, index=df.index, dtype=float)
    if "prior_games_played" in df.columns:
        prior_games = pd.to_numeric(df["prior_games_played"], errors="coerce")
    else:
        prior_games = pd.Series(np.nan, index=df.index, dtype=float)

    current_conf = (games.fillna(0.0) / PRODUCTION_FULL_SAMPLE_GAMES).clip(lower=0.0, upper=1.0)
    current_conf = current_conf.where(games.fillna(0.0) > 0.0, 0.0)
    prior_conf = (prior_games.fillna(0.0) / PRODUCTION_FULL_SAMPLE_GAMES).clip(lower=0.0, upper=1.0)
    prior_conf = prior_conf.where(prior_games.fillna(0.0) > 0.0, 0.0)

    def _pg(col: str, denom: pd.Series) -> pd.Series:
        if col not in df.columns:
            return pd.Series(np.nan, index=df.index, dtype=float)
        totals = pd.to_numeric(df[col], errors="coerce")
        return totals / denom

    if "position" in df.columns:
        position = df["position"].astype(str).str.upper()
    else:
        position = pd.Series("", index=df.index, dtype=object)

    quality, detail = _position_usage_quality_series(
        position,
        targets_pg=_pg("targets", games),
        receptions_pg=_pg("receptions", games),
        rush_att_pg=_pg("rush_attempts", games),
        rush_yd_pg=_pg("rushing_yards", games),
        pass_att_pg=_pg("pass_attempts", games),
    )
    prior_quality, prior_detail = _position_usage_quality_series(
        position,
        targets_pg=_pg("prior_targets", prior_games),
        receptions_pg=_pg("prior_receptions", prior_games),
        rush_att_pg=_pg("prior_rush_attempts", prior_games),
        rush_yd_pg=_pg("prior_rushing_yards", prior_games),
        pass_att_pg=_pg("prior_pass_attempts", prior_games),
    )
    quality = quality.where(current_conf > 0.0, np.nan)
    prior_quality = prior_quality.where(prior_conf > 0.0, np.nan)

    if "depth_chart_slot" in df.columns:
        slots = pd.to_numeric(df["depth_chart_slot"], errors="coerce").fillna(0).astype(int)
    else:
        slots = pd.Series(0, index=df.index, dtype=int)

    guards = pd.Series(
        [
            role_continuity_guard(slot, None if pd.isna(pq) else float(pq))
            for slot, pq in zip(slots.tolist(), prior_quality.tolist())
        ],
        index=df.index,
        dtype=float,
    )
    w_prior = (1.0 - current_conf) * prior_conf * guards

    has_current = quality.notna() & (current_conf > 0.0)
    has_prior = prior_quality.notna() & (w_prior > 0.0)
    both = has_current & has_prior
    current_only = has_current & ~has_prior
    prior_only = has_prior & ~has_current
    none = ~(has_current | has_prior)

    neutral = float(PRODUCTION_NEUTRAL_ANCHOR)
    effective_conf = pd.Series(0.0, index=df.index, dtype=float)
    quality_eff = pd.Series(np.nan, index=df.index, dtype=float)
    fallback = pd.Series("neutral_anchor", index=df.index, dtype=object)

    if bool(both.any()):
        total = (current_conf + w_prior).loc[both]
        quality_eff.loc[both] = (
            current_conf.loc[both] * quality.loc[both] + w_prior.loc[both] * prior_quality.loc[both]
        ) / total
        effective_conf.loc[both] = total.clip(upper=1.0)
        fallback.loc[both] = "current_plus_prior"
    if bool(current_only.any()):
        quality_eff.loc[current_only] = quality.loc[current_only]
        effective_conf.loc[current_only] = current_conf.loc[current_only]
        fallback.loc[current_only] = "current_only"
    if bool(prior_only.any()):
        quality_eff.loc[prior_only] = prior_quality.loc[prior_only]
        effective_conf.loc[prior_only] = w_prior.loc[prior_only].clip(upper=PRIOR_ONLY_CONFIDENCE_CAP)
        fallback.loc[prior_only] = "prior_only"

    observed = 1800.0 + quality_eff.fillna(0.0) * 8200.0
    blended = effective_conf * observed + (1.0 - effective_conf) * neutral
    blended = blended.clip(lower=PRODUCTION_SCORE_FLOOR, upper=PRODUCTION_SCORE_CEILING)
    score = blended.where(~none, neutral).round(2)
    conf_out = effective_conf.where(~none, 0.0)

    if "years_exp" in df.columns:
        years = pd.to_numeric(df["years_exp"], errors="coerce")
    else:
        years = pd.Series(np.nan, index=df.index, dtype=float)

    explanation = pd.Series("", index=df.index, dtype=object)
    for idx in df.index[none]:
        y = years.loc[idx]
        rookie = ""
        try:
            if float(y) <= 0:
                rookie = " rookie/no NFL sample;"
        except Exception:
            pass
        explanation.loc[idx] = (
            f"production deferred to neutral ({detail.loc[idx]};{rookie} "
            f"current_conf={float(current_conf.loc[idx]):.2f}; "
            f"prior_conf={float(prior_conf.loc[idx]):.2f}; fallback=neutral_anchor)"
        )
    keep = ~none
    explanation.loc[keep] = [
        (
            f"{d}; prior={pd_}; blend={blend:.0f} "
            f"(effective_conf={econ:.2f}; current_conf={cconf:.2f}; "
            f"prior_conf={pconf:.2f}; role_guard={guard:.2f}; fallback={tag})"
        )
        for d, pd_, blend, econ, cconf, pconf, guard, tag in zip(
            detail.loc[keep].tolist(),
            prior_detail.loc[keep].tolist(),
            blended.loc[keep].tolist(),
            conf_out.loc[keep].tolist(),
            current_conf.loc[keep].tolist(),
            prior_conf.loc[keep].tolist(),
            guards.loc[keep].tolist(),
            fallback.loc[keep].tolist(),
        )
    ]

    return pd.DataFrame(
        {
            "production_score": score.astype(float),
            "production_confidence": conf_out.astype(float),
            "production_fallback": fallback.astype(object),
            "production_explanation": explanation.astype(object),
        },
        index=df.index,
    )


def role_score(
    position: str,
    depth_chart_position,
    market_score: float = 0.0,
    depth_chart_order=None,
) -> int:
    """Depth-structure role score. Market is unused when depth is present."""

    position = str(position or "").upper()
    depth = str(depth_chart_position or "").upper().strip()
    if not depth:
        # Unknown depth → neutral structural role (not market-inferred starter).
        return 3800

    if depth in {"1", f"{position}1"} or depth.endswith("1"):
        return 8500
    if depth in {"2", f"{position}2"} or depth.endswith("2"):
        return 5600
    if depth in {"3", f"{position}3"} or depth.endswith("3"):
        return 3300
    if "START" in depth or "FIRST" in depth:
        return 8000
    if "BACKUP" in depth:
        return 3600

    # ``depth`` is non-empty but matched none of the recognized patterns —
    # e.g. Sleeper slot/specialist labels like "SWR" (slot WR), "RWR"/"LWR",
    # "NB" (nickel back). This used to fall straight through to a flat 4200
    # default *regardless of* ``depth_chart_order`` — a real structural
    # signal Sleeper supplies right alongside ``depth_chart_position`` (and
    # the exact one ``depth_chart_slot``/``opportunity_profile`` already
    # consult for this same "unrecognized string" case). Real-world bug this
    # produced: Chimere Dike (2026 WR, TEN) — depth_chart_position "SWR",
    # depth_chart_order 5, 7% snap share, 2 targets in 3 games — got role_score
    # 4200, HIGHER than an explicitly recognized BACKUP (3600) or numeric WR3
    # (3300), purely because his real "5th string" signal was never read.
    # Consult it now, with the same slot->score ladder used above, before
    # giving up and returning the neutral default.
    order = _safe_int(depth_chart_order)
    if order and order > 0:
        if order == 1:
            return 8500
        if order == 2:
            return 5600
        if order == 3:
            return 3300
        return 2200
    return 4200


def _safe_int(value, default: int | None = None) -> int | None:
    try:
        return int(float(value))
    except Exception:
        return default


def _append_source_flag(flags: list[str], flag: str):
    flag = str(flag or "").strip().lower()
    if flag and flag not in flags:
        flags.append(flag)


def _source_flag_string(flags: list[str]) -> str:
    return "|".join(str(flag).strip().lower() for flag in flags if str(flag).strip())


def depth_chart_slot(position: str, depth_chart_position, depth_chart_order=None) -> int | None:
    position = str(position or "").upper().strip()
    depth = str(depth_chart_position or "").upper().strip()
    if not depth:
        order_value = _safe_int(depth_chart_order)
        return order_value if order_value and order_value > 0 else None

    if depth in {"1", f"{position}1"} or depth.endswith("1"):
        return 1
    if depth in {"2", f"{position}2"} or depth.endswith("2"):
        return 2
    if depth in {"3", f"{position}3"} or depth.endswith("3"):
        return 3
    if "START" in depth or "FIRST" in depth:
        return 1
    if "BACKUP" in depth or "SECOND" in depth:
        return 2
    if "THIRD" in depth:
        return 3

    digits = "".join(ch for ch in depth if ch.isdigit())
    if digits:
        try:
            return max(1, int(digits[0]))
        except Exception:
            order_value = _safe_int(depth_chart_order)
            return order_value if order_value and order_value > 0 else None
    order_value = _safe_int(depth_chart_order)
    return order_value if order_value and order_value > 0 else None


def _team_starting_qb_candidate_pass_rate(record: Dict[str, Any]) -> float | None:
    """A QB candidate row's season pass-attempts-per-game, preferring an
    already-computed ``pass_att_pg`` column (if a caller's frame has one)
    and otherwise deriving it from ``pass_attempts``/``games_played`` via
    the same ``_safe_rate`` helper ``production_usage_score`` uses."""

    direct = record.get("pass_att_pg")
    if direct is not None:
        try:
            value = float(direct)
            if np.isfinite(value):
                return value
        except Exception:
            pass
    return _safe_rate(record.get("pass_attempts"), record.get("games_played"))


def _team_starting_qb_best_by_pass_rate(candidates: List[Dict[str, Any]]) -> Dict[str, Any] | None:
    rated = [
        (record, _team_starting_qb_candidate_pass_rate(record))
        for record in candidates
    ]
    rated = [(record, rate) for record, rate in rated if rate is not None]
    if not rated:
        return None
    rated.sort(key=lambda pair: pair[1], reverse=True)
    return rated[0][0]


def team_starting_qb_quality(
    team: str,
    players_df: pd.DataFrame,
) -> tuple[float | None, Dict[str, Any]]:
    """0..1 "team passing-offense tier" signal for ``team``'s current
    starting QB — reuses ``_usage_quality_from_rates``'s existing QB-quality
    scoring rather than reimplementing it, so a WR/TE's weekly projection
    can be nudged by whether their own team's passing offense is elite or
    thin (see ``modules.player_projections.project_player_week``'s
    ``team_qb_quality_multiplier``, the only caller of this signal — never
    wired into ``value_score``/dynasty valuation, which is explicitly out
    of scope here).

    Selection: among ``players_df`` rows with ``position == "QB"`` and
    ``team == team``, picks the one with the lowest (best) real
    ``depth_chart_slot`` (via the existing ``depth_chart_slot`` helper). A
    tie at the best slot, or no usable depth-chart data at all for any
    candidate, falls back to whichever candidate has the highest season
    ``pass_att_pg`` (direct column if present, else derived from
    ``pass_attempts``/``games_played``).

    Returns ``(quality, info)``:
    - ``quality`` — the selected QB's ``_usage_quality_from_rates`` score
      (0..1), or ``None`` when no team/position match exists, or when a QB
      was identified but has no usable passing-volume evidence at all
      (e.g. a true rookie backup with zero recorded attempts).
    - ``info`` — a transparent debug dict: ``team``, ``qb_count``,
      ``selected_player_id``, ``selection_method`` ("depth_chart" |
      "depth_chart_tie_broken_by_pass_att_pg" | "depth_chart_tie_unresolved"
      | "pass_att_pg_fallback" | "no_signal" | None when there is no QB on
      the roster at all), ``pass_att_pg``, and ``quality_detail`` (the
      human-readable string ``_usage_quality_from_rates`` returns).

    Never raises on a missing/empty frame or missing columns — returns
    ``(None, info)`` instead, matching this module's "never fabricate a
    signal from nothing" convention (see ``_opponent_multiplier`` in
    ``modules.player_projections`` for the analogous pattern on the
    opponent-defense side).
    """

    team_norm = str(team or "").strip().upper()
    info: Dict[str, Any] = {
        "team": team_norm or None,
        "qb_count": 0,
        "selected_player_id": None,
        "selection_method": None,
        "pass_att_pg": None,
        "quality_detail": None,
    }
    if not team_norm or players_df is None or getattr(players_df, "empty", True):
        return None, info
    if not {"position", "team"}.issubset(set(players_df.columns)):
        return None, info

    position_series = players_df["position"].astype(str).str.upper()
    team_series = players_df["team"].astype(str).str.upper()
    qbs = players_df.loc[(position_series == "QB") & (team_series == team_norm)]
    records = qbs.to_dict("records")
    info["qb_count"] = len(records)
    if not records:
        return None, info

    slotted = [
        (depth_chart_slot("QB", record.get("depth_chart_position"), record.get("depth_chart_order")), record)
        for record in records
    ]
    slotted = [(slot, record) for slot, record in slotted if slot is not None]

    chosen: Dict[str, Any] | None = None
    selection_method: str | None = None
    if slotted:
        best_slot = min(slot for slot, _record in slotted)
        tied = [record for slot, record in slotted if slot == best_slot]
        if len(tied) == 1:
            chosen = tied[0]
            selection_method = "depth_chart"
        else:
            tie_broken = _team_starting_qb_best_by_pass_rate(tied)
            if tie_broken is not None:
                chosen = tie_broken
                selection_method = "depth_chart_tie_broken_by_pass_att_pg"
            else:
                chosen = tied[0]
                selection_method = "depth_chart_tie_unresolved"

    if chosen is None:
        fallback = _team_starting_qb_best_by_pass_rate(records)
        if fallback is not None:
            chosen = fallback
            selection_method = "pass_att_pg_fallback"

    if chosen is None:
        # A QB is on the roster but neither depth-chart nor pass-volume
        # data distinguishes one — still report who, just with no signal.
        chosen = records[0]
        selection_method = "no_signal"

    pass_rate = _team_starting_qb_candidate_pass_rate(chosen)
    quality, detail = _usage_quality_from_rates(
        "QB",
        rates={
            "pass_att_pg": pass_rate,
            "rush_yd_pg": _safe_rate(chosen.get("rushing_yards"), chosen.get("games_played")),
        },
    )
    info.update(
        {
            "selected_player_id": chosen.get("player_id"),
            "selection_method": selection_method,
            "pass_att_pg": round(pass_rate, 2) if pass_rate is not None else None,
            "quality_detail": detail,
        }
    )
    return quality, info


def normalize_snap_share(snap_share) -> float | None:
    """Normalize Sleeper season snap share to a 0..1 fraction. None when absent/invalid."""

    if snap_share is None:
        return None
    if isinstance(snap_share, str) and not str(snap_share).strip():
        return None
    try:
        value = float(snap_share)
    except (TypeError, ValueError):
        return None
    if not np.isfinite(value) or value < 0:
        return None
    # Sleeper aggregate is 0..1; tolerate accidental 0..100 percentages.
    if value > 1.0 and value <= 100.0:
        value = value / 100.0
    if value > 1.0:
        return None
    return float(value)


def opportunity_profile(
    position: str,
    depth_chart_position,
    market_score: float = 0.0,
    depth_chart_order=None,
    years_exp=None,
    age=None,
    status: str = "",
    injury_status: str = "",
    games_played=None,
    targets=None,
    receptions=None,
    rush_attempts=None,
    rushing_yards=None,
    pass_attempts=None,
    snap_share=None,
    rush_share=None,
    target_share=None,
    route_participation=None,
    recency_trend=None,
    recency_confidence=None,
    recency_sample_n=None,
    recency_usage_rate=None,
    recency_baseline_rate=None,
) -> Dict[str, Any]:
    """Depth-primary opportunity / access score with optional usage corroboration.

    Market is intentionally unused for scoring (kept only for API compatibility).
    Production measures demonstrated workload; this factor measures role access.
    Snap share (when present on the season aggregate) is a bounded access
    corroboration — never a market substitute and never invented.
    Weekly recency is a capped trend modifier on opportunity — not a new weight.
    """

    _ = market_score  # compatibility; do not score from market
    position = str(position or "").upper().strip()
    slot = depth_chart_slot(position, depth_chart_position, depth_chart_order)
    starter = slot == 1
    injury_key = _injury_level_cached(
        str(status or "").strip().lower(),
        str(injury_status or "").strip().lower(),
    )
    source_flags: list[str] = []
    try:
        years_exp = float(years_exp)
    except Exception:
        years_exp = 99.0
    try:
        age = float(age)
    except Exception:
        age = 99.0

    young_upside = age <= age_profile.YOUNG_UPSIDE_MAX_AGE or years_exp <= 2
    if str(depth_chart_position or "").strip() or _safe_int(depth_chart_order):
        _append_source_flag(source_flags, "sleeper_depth")
    if _safe_int(depth_chart_order):
        _append_source_flag(source_flags, "depth_chart_order")

    # Depth-only base (independent of market).
    if starter:
        label = "Elite Opportunity"
        score = 8800
        explanation = "Depth chart lists this player as the primary option at the position."
        confidence = 88
        fallback = "depth_slot"
    elif slot == 2:
        if position == "RB":
            label = "Committee Back" if young_upside else "Backup With Upside"
            score = 5200 if young_upside else 4300
            explanation = "Player sits second on the depth chart: rotation/committee access."
            confidence = 78
        else:
            label = "Backup With Upside" if young_upside else "Buried Depth"
            score = 4200 if young_upside else 2600
            explanation = "Player sits second on the depth chart without a locked starting role."
            confidence = 74
        fallback = "depth_slot"
    elif slot and slot >= 3:
        label = "Backup With Upside" if young_upside else "Buried Depth"
        score = 2800 if young_upside else 1800
        explanation = "Player is buried on the current depth chart."
        confidence = 70
        fallback = "depth_slot"
    else:
        label = "Buried Depth"
        score = int(OPPORTUNITY_NEUTRAL_ANCHOR)
        explanation = (
            "Depth-chart role is unclear; opportunity stays near neutral rather than "
            "inferring from market price."
        )
        confidence = 36
        fallback = "neutral_anchor"
        _append_source_flag(source_flags, "depth_unknown")

    # Usage corroborates access — does not replace depth, and is not the same
    # continuous production score (bounded role bump only).
    usage_conf = production_sample_confidence(games_played)
    rates = {
        "targets_pg": _safe_rate(targets, games_played),
        "receptions_pg": _safe_rate(receptions, games_played),
        "rush_att_pg": _safe_rate(rush_attempts, games_played),
        "rush_yd_pg": _safe_rate(rushing_yards, games_played),
        "pass_att_pg": _safe_rate(pass_attempts, games_played),
    }
    usage_quality, usage_detail = _usage_quality_from_rates(position, rates=rates)
    usage_applied = False
    if usage_quality is not None and usage_conf > 0:
        _append_source_flag(source_flags, "season_usage_rates")
        # Map usage to a role-access bump (±1200 max), not a second production term.
        usage_center = 0.45
        bump = int(round((float(usage_quality) - usage_center) * 2400 * usage_conf))
        score = int(max(800, min(9800, score + bump)))
        explanation = f"{explanation} Usage corroboration: {usage_detail}."
        confidence = int(max(confidence, min(92, confidence + int(10 * usage_conf))))
        if slot == 2 and usage_quality >= 0.55 and position == "RB":
            label = "Committee Back"
        if slot and slot >= 2 and usage_quality >= 0.70:
            label = "Strong Opportunity"
            explanation += " Workload rates imply larger weekly access than depth alone."
        fallback = "depth_plus_usage"
        usage_applied = True
    else:
        _append_source_flag(source_flags, "usage_unavailable")

    # Preserve/consume season snap_share already aggregated from Sleeper weeks.
    # Do not invent shares; do not null a reliable attached field. Excluded for
    # K/DEF: their snap_share is not a real usage signal (see
    # NO_USAGE_SIGNAL_POSITIONS) and must never corroborate opportunity up or
    # down for those positions.
    snap_val = None if position in NO_USAGE_SIGNAL_POSITIONS else normalize_snap_share(snap_share)
    if snap_val is not None and (usage_conf > 0 or snap_val > 0.0):
        # Require a season sample (games_played) before letting zero/low snaps
        # pull opportunity down — avoids punishing players with no GP evidence.
        snap_conf = usage_conf if usage_conf > 0 else (0.35 if snap_val > 0.0 else 0.0)
        if snap_conf > 0:
            snap_center = 0.45  # solid every-down WR2 / RB committee access
            snap_bump = int(round((snap_val - snap_center) * 1800 * snap_conf))
            if usage_applied:
                # Usage already moved opportunity; keep snap as a smaller orthogonal bump.
                snap_bump = int(round(snap_bump * 0.40))
            if snap_bump != 0:
                score = int(max(800, min(9800, score + snap_bump)))
                explanation = (
                    f"{explanation} Snap-share corroboration: "
                    f"season_snap_share={snap_val:.0%}."
                )
                confidence = int(max(confidence, min(94, confidence + int(6 * snap_conf))))
                _append_source_flag(source_flags, "season_snap_share")
                if fallback == "depth_slot":
                    fallback = "depth_plus_snap"
                elif fallback == "depth_plus_usage":
                    fallback = "depth_plus_usage_snap"
                elif fallback == "neutral_anchor":
                    fallback = "snap_corroboration"
                if slot and slot >= 2 and snap_val >= 0.70 and label in {
                    "Backup With Upside",
                    "Committee Back",
                    "Buried Depth",
                }:
                    label = "Strong Opportunity"

    # Capped weekly trend corroboration (requires ≥3 usable games; max ±700).
    try:
        r_trend = float(recency_trend)
    except Exception:
        r_trend = 0.0
    try:
        r_conf = float(recency_confidence)
    except Exception:
        r_conf = 0.0
    try:
        r_n = int(float(recency_sample_n or 0))
    except Exception:
        r_n = 0
    if (
        r_n >= RECENCY_MIN_SAMPLE
        and r_conf > 0.0
        and np.isfinite(r_trend)
        and abs(r_trend) > 0.02
    ):
        r_trend = float(max(-RECENCY_TREND_CLIP, min(RECENCY_TREND_CLIP, r_trend)))
        r_conf = float(max(0.0, min(1.0, r_conf)))
        recency_bump = int(round(r_trend * RECENCY_MAX_OPP_BUMP * r_conf))
        # Depth guard: buried players cannot mint starter opportunity from a short spike.
        if slot and slot >= 3 and recency_bump > 0:
            recency_bump = int(round(recency_bump * 0.35))
        if slot == 1 and recency_bump < 0:
            # Soften temporary dips for structured starters (injury handled separately).
            recency_bump = int(round(recency_bump * 0.70))
        if recency_bump != 0:
            score = int(max(800, min(9800, score + recency_bump)))
            explanation = (
                f"{explanation} Weekly-recency corroboration: "
                f"trend={r_trend:+.0%} over {r_n} usable games "
                f"(recent={recency_usage_rate}, baseline={recency_baseline_rate})."
            )
            confidence = int(max(confidence, min(94, confidence + int(8 * r_conf))))
            _append_source_flag(source_flags, "weekly_recency")
            if r_trend >= 0.12 and label in {"Backup With Upside", "Committee Back", "Buried Depth"}:
                label = "Strong Opportunity"
                workload_rising = True
            else:
                workload_rising = False
            if fallback in {"depth_slot", "depth_plus_usage", "depth_plus_snap", "depth_plus_usage_snap"}:
                fallback = f"{fallback}_recency"
            elif fallback == "neutral_anchor":
                fallback = "recency_corroboration"
        else:
            workload_rising = False
    else:
        workload_rising = False

    # Injury overlays short-term access only; Starter At Risk owns the major haircut.
    if starter and injury_key in {"major", "moderate"}:
        label = "Starter At Risk"
        score = 6600 if injury_key == "major" else 7200
        explanation = (
            "Player projects as the starter, but current injury status makes the "
            "workload less stable than a normal lead option."
        )
        confidence = max(28, confidence - (12 if injury_key == "major" else 8))
        _append_source_flag(source_flags, "injury_overlay")
    elif injury_key == "major":
        score = int(round(score * 0.82))
        explanation += " Current injury status materially suppresses near-term opportunity."
        confidence = max(28, confidence - 10)
        _append_source_flag(source_flags, "injury_overlay")
    elif injury_key == "moderate":
        score = int(round(score * 0.90))
        explanation += " Injury risk is pulling down short-term workload confidence."
        confidence = max(32, confidence - 6)
        _append_source_flag(source_flags, "injury_overlay")
    elif injury_key == "minor":
        score = int(round(score * 0.96))
        confidence = max(36, confidence - 3)
        _append_source_flag(source_flags, "injury_overlay")

    if label == "Elite Opportunity":
        workload_trend = "Stable"
    elif label in {"Strong Opportunity", "Committee Back"}:
        workload_trend = "Rising" if workload_rising else "Stable"
    elif label in {"Starter At Risk"}:
        workload_trend = "Fragile"
    elif label == "Backup With Upside":
        # "Backup With Upside" is assigned purely from age/experience
        # (``young_upside``) independent of any real recent-usage trend —
        # it describes long-term age-based optimism, not "this player's
        # workload is rising right now." This used to hardcode "Rising"
        # unconditionally (inconsistent with the Strong Opportunity/
        # Committee Back branch directly above, which correctly checks
        # ``workload_rising``), so a young player with a buried, flat, or
        # declining real workload still got told his role was "Rising."
        # That silently defeated both: waivers_logic.rank_priority_add_
        # candidates' own ``workload_trend == "Blocked"`` gate (added in
        # the "Gate role-blocked, zero-usage players out of waiver Priority
        # Adds" fix), and anything downstream judging current role off this
        # field — a near-zero-usage young backup (e.g. Chimere Dike: 7%
        # snap share, 2 targets in 3 games) was mislabeled "Rising" instead
        # of reflecting that he has no live path to touches right now. Only
        # claim "Rising" when there is an actual substantiating trend
        # signal (``workload_rising``, the same bump-sign flag used above);
        # otherwise fall through to "Blocked" like every other no-current-
        # role label.
        workload_trend = "Rising" if workload_rising else "Blocked"
    elif label == "Handcuff":
        workload_trend = "Contingent"
    else:
        workload_trend = "Blocked"
    if r_n >= RECENCY_COOLING_MIN_GAMES and r_conf > 0 and r_trend <= -0.12:
        workload_trend = "Cooling"

    def _passthrough_share(raw) -> float | None:
        return normalize_snap_share(raw)

    return {
        "depth_chart_slot": int(slot or 0),
        "projected_starter": bool(starter),
        "opportunity_label": label,
        "opportunity_score": int(max(0, min(10000, score))),
        "opportunity_confidence": int(max(0, min(100, confidence))),
        "opportunity_signal_confidence": float(max(0.0, min(1.0, confidence / 100.0))),
        "opportunity_fallback": fallback,
        "opportunity_source_flags": _source_flag_string(source_flags),
        "opportunity_explanation": explanation,
        "snap_share": snap_val,
        "rush_share": _passthrough_share(rush_share),
        "target_share": _passthrough_share(target_share),
        "route_participation": _passthrough_share(route_participation),
        "opportunity_share": None,
        "workload_trend": workload_trend,
    }


def _opportunity_group_sort_key_values(
    slot,
    projected_starter,
    market_score,
    age,
) -> tuple:
    slot_num = pd.to_numeric(slot, errors="coerce")
    slot_num = 99.0 if pd.isna(slot_num) or float(slot_num) <= 0 else float(slot_num)
    projected = 0 if bool(projected_starter) else 1
    market = pd.to_numeric(market_score, errors="coerce")
    market = 0.0 if pd.isna(market) else -float(market)
    age_num = pd.to_numeric(age, errors="coerce")
    age_num = 99.0 if pd.isna(age_num) else float(age_num)
    return (slot_num, projected, market, age_num)


def _normalize_opportunity_inputs(enriched: pd.DataFrame) -> None:
    enriched["opportunity_label"] = enriched.get("opportunity_label", "").fillna("").astype(str)
    enriched["opportunity_explanation"] = enriched.get("opportunity_explanation", "").fillna("").astype(str)
    enriched["workload_trend"] = enriched.get("workload_trend", "Unknown").fillna("Unknown").astype(str)
    enriched["opportunity_score"] = pd.to_numeric(enriched.get("opportunity_score"), errors="coerce").fillna(0).astype(int)
    enriched["opportunity_confidence"] = pd.to_numeric(
        enriched.get("opportunity_confidence", pd.Series(0, index=enriched.index)),
        errors="coerce",
    ).fillna(0).astype(int)
    enriched["opportunity_source_flags"] = enriched.get(
        "opportunity_source_flags",
        pd.Series("", index=enriched.index, dtype="object"),
    ).fillna("").astype(str)
    enriched["market_score"] = pd.to_numeric(
        enriched.get("market_score", pd.Series(0.0, index=enriched.index)),
        errors="coerce",
    ).fillna(0.0)
    enriched["depth_chart_slot"] = pd.to_numeric(
        enriched.get("depth_chart_slot", pd.Series(0, index=enriched.index)),
        errors="coerce",
    ).fillna(0).astype(int)
    enriched["depth_chart_order"] = pd.to_numeric(
        enriched.get("depth_chart_order", pd.Series(0, index=enriched.index)),
        errors="coerce",
    ).fillna(0).astype(int)
    enriched["years_exp"] = pd.to_numeric(
        enriched.get("years_exp", pd.Series(99.0, index=enriched.index)),
        errors="coerce",
    ).fillna(99.0)
    # Missing age stays NaN (null) rather than a 99 sentinel; comparisons such
    # as ``age <= 24`` are False for NaN and the sort key maps NaN to last.
    enriched["age"] = pd.to_numeric(
        enriched.get("age", pd.Series(np.nan, index=enriched.index)),
        errors="coerce",
    )


def _enrich_opportunity_context_full(df: pd.DataFrame) -> pd.DataFrame:
    if df is None or df.empty:
        return df

    enriched = df.copy()
    if "team" not in enriched.columns or "position" not in enriched.columns:
        return enriched

    _normalize_opportunity_inputs(enriched)


    for (_, _), group in enriched.groupby(
        [
            enriched["team"].fillna("").astype(str).str.upper(),
            enriched["position"].fillna("").astype(str).str.upper(),
        ],
        sort=False,
    ):
        if group.empty:
            continue
        if len(group) == 1:
            idx = group.index[0]
            label = str(enriched.at[idx, "opportunity_label"] or "")
            if label in {"Strong Opportunity", "Elite Opportunity"} and enriched.at[idx, "workload_trend"] == "Stable":
                enriched.at[idx, "opportunity_explanation"] = (
                    str(enriched.at[idx, "opportunity_explanation"]).rstrip(".")
                    + " Depth-chart competition looks light inside the current team feed."
                )
                enriched.at[idx, "opportunity_confidence"] = int(
                    max(0, min(100, int(enriched.at[idx, "opportunity_confidence"] or 0) + 4))
                )
            continue

        ordered = sorted(
            group.index.tolist(),
            key=lambda idx: _opportunity_group_sort_key_values(
                enriched.at[idx, "depth_chart_slot"] if "depth_chart_slot" in enriched.columns else 99,
                enriched.at[idx, "projected_starter"] if "projected_starter" in enriched.columns else False,
                enriched.at[idx, "market_score"],
                enriched.at[idx, "age"],
            ),
        )
        status_col = enriched["status"] if "status" in enriched.columns else None
        injury_col = enriched["injury_status"] if "injury_status" in enriched.columns else None
        ahead_injury_flags = []
        for order_idx, idx in enumerate(ordered):
            status_val = "" if status_col is None else status_col.at[idx]
            injury_val = "" if injury_col is None else injury_col.at[idx]
            level = _injury_level_cached(
                str(status_val or "").strip().lower(),
                str(injury_val or "").strip().lower(),
            )
            ahead_injury_flags.append(level in {"major", "moderate"})
        for order_idx, idx in enumerate(ordered):
            current_slot = int(enriched.at[idx, "depth_chart_slot"] or (order_idx + 1))
            label = str(enriched.at[idx, "opportunity_label"] or "")
            explanation = str(enriched.at[idx, "opportunity_explanation"] or "").rstrip(".")
            workload_trend = str(enriched.at[idx, "workload_trend"] or "Unknown")
            score = int(enriched.at[idx, "opportunity_score"] or 0)
            confidence = int(enriched.at[idx, "opportunity_confidence"] or 0)
            market = float(enriched.at[idx, "market_score"] or 0.0)
            source_flags = [
                part.strip().lower()
                for part in str(enriched.at[idx, "opportunity_source_flags"] or "").split("|")
                if part.strip()
            ]
            ahead_injury = any(ahead_injury_flags[:order_idx])
            next_idx = ordered[order_idx + 1] if order_idx + 1 < len(ordered) else None
            next_market = float(enriched.at[next_idx, "market_score"] or 0.0) if next_idx is not None else 0.0
            young_upside = float(enriched.at[idx, "age"] or 99.0) <= 24 or float(enriched.at[idx, "years_exp"] or 99.0) <= 2

            if current_slot == 1:
                if next_idx is not None and next_market >= market * 0.72 and label in {"Strong Opportunity", "Elite Opportunity"}:
                    label = "Starter At Risk"
                    score = max(6200, int(round(score * 0.88)))
                    explanation = (
                        "Player is still the projected starter, but the next option on the depth chart carries enough weight to threaten a truly secure workload"
                    )
                    workload_trend = "Fragile"
                    confidence = min(100, max(confidence, 82))
                    _append_source_flag(source_flags, "team_competition")
                elif label == "Starter At Risk" and next_idx is not None:
                    explanation = explanation + " There is also credible pressure behind him on the current depth chart"
                    workload_trend = "Fragile"
                    confidence = min(100, max(confidence, 80))
                    _append_source_flag(source_flags, "team_competition")
            else:
                if ahead_injury and label in {"Backup With Upside", "Handcuff", "Committee Back"}:
                    score = min(10000, score + (900 if label == "Backup With Upside" else 650))
                    workload_trend = "Rising"
                    if label == "Handcuff" and young_upside:
                        label = "Backup With Upside"
                    explanation = _append_display_sentence(
                        explanation,
                        "Player benefits from injury uncertainty ahead on the depth chart.",
                    )
                    confidence = min(100, max(confidence, 78))
                    _append_source_flag(source_flags, "team_competition")
                    _append_source_flag(source_flags, "injury_overlay")
                elif label == "Backup With Upside" and current_slot == 2:
                    explanation = _append_display_sentence(
                        explanation,
                        "Player projects for increased opportunity if the room softens or the starter misses time.",
                    )
                    workload_trend = "Rising"
                    confidence = min(100, max(confidence, 76))
                    _append_source_flag(source_flags, "team_competition")
                elif label == "Buried Depth" and current_slot >= 3 and any(
                    ahead_injury_flags[max(0, order_idx - 2) : order_idx]
                ):
                    explanation = _append_display_sentence(
                        explanation,
                        "There is at least some injury-driven path to short-term opportunity ahead.",
                    )
                    workload_trend = "Rising"
                    confidence = min(100, max(confidence, 68))
                    _append_source_flag(source_flags, "team_competition")
                    _append_source_flag(source_flags, "injury_overlay")

            enriched.at[idx, "opportunity_label"] = label
            enriched.at[idx, "opportunity_score"] = int(max(0, min(10000, score)))
            enriched.at[idx, "opportunity_confidence"] = int(max(0, min(100, confidence)))
            enriched.at[idx, "opportunity_source_flags"] = _source_flag_string(source_flags)
            enriched.at[idx, "opportunity_explanation"] = explanation.rstrip(".") + "."
            enriched.at[idx, "workload_trend"] = workload_trend

    return enriched


# Per-(team, position) group memo for enrich_opportunity_context. Each group's
# output is a pure function of its rows' inputs (see _opportunity_group_memo_key),
# the row order, and this module's code, so a refresh that changes a handful of
# players only recomputes the groups those players belong to.
_OPP_GROUP_MEMO: "OrderedDict[bytes, tuple]" = OrderedDict()
_OPP_GROUP_MEMO_MAX = 4096
_OPP_GROUP_MEMO_LOCK = threading.Lock()
_OPP_GROUP_MEMO_STATS = {"hits": 0, "misses": 0, "uncacheable": 0}
_OPP_CODE_DIGEST: list[str] = []
_OPP_OUTPUT_COLUMNS = (
    "opportunity_label",
    "opportunity_score",
    "opportunity_confidence",
    "opportunity_source_flags",
    "opportunity_explanation",
    "workload_trend",
)


def clear_opportunity_group_memo() -> None:
    with _OPP_GROUP_MEMO_LOCK:
        _OPP_GROUP_MEMO.clear()
        for key in _OPP_GROUP_MEMO_STATS:
            _OPP_GROUP_MEMO_STATS[key] = 0


def opportunity_group_memo_stats() -> dict[str, int]:
    return dict(_OPP_GROUP_MEMO_STATS)


def _opportunity_code_digest() -> str:
    if not _OPP_CODE_DIGEST:
        try:
            with open(__file__, "rb") as handle:
                _OPP_CODE_DIGEST.append(hashlib.sha256(handle.read()).hexdigest())
        except OSError:
            _OPP_CODE_DIGEST.append("")
    if not _OPP_CODE_DIGEST[0]:
        return ""
    behavior = (
        _opportunity_group_sort_key_values,
        _injury_level_cached,
        _append_source_flag,
        _append_display_sentence,
        _source_flag_string,
    )
    return _OPP_CODE_DIGEST[0] + "|" + ",".join(str(id(fn)) for fn in behavior)


def _single_row_opportunity(row: tuple) -> tuple:
    label, explanation, score, confidence, flags, trend = row[:6]
    if str(label or "") in {"Strong Opportunity", "Elite Opportunity"} and trend == "Stable":
        explanation = (
            str(explanation).rstrip(".")
            + " Depth-chart competition looks light inside the current team feed."
        )
        confidence = int(max(0, min(100, int(confidence or 0) + 4)))
    return (label, score, confidence, flags, explanation, trend)


def _multi_row_opportunity(rows: list[tuple]) -> list[tuple]:
    ordered = sorted(
        range(len(rows)),
        key=lambda i: _opportunity_group_sort_key_values(
            rows[i][6], rows[i][7], rows[i][8], rows[i][9]
        ),
    )
    ahead_injury_flags = []
    for i in ordered:
        level = _injury_level_cached(
            str(rows[i][11] or "").strip().lower(),
            str(rows[i][12] or "").strip().lower(),
        )
        ahead_injury_flags.append(level in {"major", "moderate"})
    out: list[tuple | None] = [None] * len(rows)
    for order_idx, i in enumerate(ordered):
        row = rows[i]
        current_slot = int(row[6] or (order_idx + 1))
        label = str(row[0] or "")
        explanation = str(row[1] or "").rstrip(".")
        workload_trend = str(row[5] or "Unknown")
        score = int(row[2] or 0)
        confidence = int(row[3] or 0)
        market = float(row[8] or 0.0)
        source_flags = [
            part.strip().lower()
            for part in str(row[4] or "").split("|")
            if part.strip()
        ]
        ahead_injury = any(ahead_injury_flags[:order_idx])
        next_row = rows[ordered[order_idx + 1]] if order_idx + 1 < len(ordered) else None
        next_market = float(next_row[8] or 0.0) if next_row is not None else 0.0
        young_upside = float(row[9] or 99.0) <= 24 or float(row[10] or 99.0) <= 2

        if current_slot == 1:
            if next_row is not None and next_market >= market * 0.72 and label in {"Strong Opportunity", "Elite Opportunity"}:
                label = "Starter At Risk"
                score = max(6200, int(round(score * 0.88)))
                explanation = (
                    "Player is still the projected starter, but the next option on the depth chart carries enough weight to threaten a truly secure workload"
                )
                workload_trend = "Fragile"
                confidence = min(100, max(confidence, 82))
                _append_source_flag(source_flags, "team_competition")
            elif label == "Starter At Risk" and next_row is not None:
                explanation = explanation + " There is also credible pressure behind him on the current depth chart"
                workload_trend = "Fragile"
                confidence = min(100, max(confidence, 80))
                _append_source_flag(source_flags, "team_competition")
        else:
            if ahead_injury and label in {"Backup With Upside", "Handcuff", "Committee Back"}:
                score = min(10000, score + (900 if label == "Backup With Upside" else 650))
                workload_trend = "Rising"
                if label == "Handcuff" and young_upside:
                    label = "Backup With Upside"
                explanation = _append_display_sentence(
                    explanation,
                    "Player benefits from injury uncertainty ahead on the depth chart.",
                )
                confidence = min(100, max(confidence, 78))
                _append_source_flag(source_flags, "team_competition")
                _append_source_flag(source_flags, "injury_overlay")
            elif label == "Backup With Upside" and current_slot == 2:
                explanation = _append_display_sentence(
                    explanation,
                    "Player projects for increased opportunity if the room softens or the starter misses time.",
                )
                workload_trend = "Rising"
                confidence = min(100, max(confidence, 76))
                _append_source_flag(source_flags, "team_competition")
            elif label == "Buried Depth" and current_slot >= 3 and any(
                ahead_injury_flags[max(0, order_idx - 2) : order_idx]
            ):
                explanation = _append_display_sentence(
                    explanation,
                    "There is at least some injury-driven path to short-term opportunity ahead.",
                )
                workload_trend = "Rising"
                confidence = min(100, max(confidence, 68))
                _append_source_flag(source_flags, "team_competition")
                _append_source_flag(source_flags, "injury_overlay")

        out[i] = (
            label,
            int(max(0, min(10000, score))),
            int(max(0, min(100, confidence))),
            _source_flag_string(source_flags),
            explanation.rstrip(".") + ".",
            workload_trend,
        )
    return out  # type: ignore[return-value]


def _opportunity_group_memo_key(rows: list[tuple], code_digest: str) -> bytes | None:
    if not code_digest:
        return None
    try:
        tokens = [
            (
                *row[:6],
                row[6],
                bool(row[7]),
                row[8],
                row[9],
                row[10],
                str(row[11] or "").strip().lower(),
                str(row[12] or "").strip().lower(),
            )
            for row in rows
        ]
    except Exception:
        return None
    return hashlib.sha256((code_digest + "\x00" + repr(tokens)).encode("utf-8", "surrogatepass")).digest()


def enrich_opportunity_context(df: pd.DataFrame) -> pd.DataFrame:
    """Same result as _enrich_opportunity_context_full, computed per
    (team, position) group over plain lists, with a per-group memo."""

    if df is None or df.empty:
        return df
    if "team" not in df.columns or "position" not in df.columns:
        return df.copy()
    if not df.index.is_unique or not df.columns.is_unique:
        return _enrich_opportunity_context_full(df)

    enriched = df.copy()
    _normalize_opportunity_inputs(enriched)
    size = len(enriched)
    teams = enriched["team"].fillna("").astype(str).str.upper().tolist()
    positions = enriched["position"].fillna("").astype(str).str.upper().tolist()
    groups: dict[tuple[str, str], list[int]] = {}
    for i, key in enumerate(zip(teams, positions)):
        groups.setdefault(key, []).append(i)

    outputs = {col: enriched[col].tolist() for col in _OPP_OUTPUT_COLUMNS}
    slots = enriched["depth_chart_slot"].tolist()
    markets = enriched["market_score"].tolist()
    ages = enriched["age"].tolist()
    years = enriched["years_exp"].tolist()
    starters = enriched["projected_starter"].tolist() if "projected_starter" in enriched.columns else [False] * size
    statuses = enriched["status"].tolist() if "status" in enriched.columns else [""] * size
    injuries = enriched["injury_status"].tolist() if "injury_status" in enriched.columns else [""] * size

    code_digest = _opportunity_code_digest()
    hits = misses = uncacheable = 0
    fresh: list[tuple[bytes, tuple]] = []
    for members in groups.values():
        rows = [
            (
                outputs["opportunity_label"][i],
                outputs["opportunity_explanation"][i],
                outputs["opportunity_score"][i],
                outputs["opportunity_confidence"][i],
                outputs["opportunity_source_flags"][i],
                outputs["workload_trend"][i],
                slots[i],
                starters[i],
                markets[i],
                ages[i],
                years[i],
                statuses[i],
                injuries[i],
            )
            for i in members
        ]
        if len(rows) == 1:
            result = [_single_row_opportunity(rows[0])]
        else:
            key = _opportunity_group_memo_key(rows, code_digest)
            cached = None
            if key is not None:
                with _OPP_GROUP_MEMO_LOCK:
                    cached = _OPP_GROUP_MEMO.get(key)
                    if cached is not None:
                        _OPP_GROUP_MEMO.move_to_end(key)
            if cached is not None:
                hits += 1
                result = list(cached)
            else:
                result = _multi_row_opportunity(rows)
                if key is None:
                    uncacheable += 1
                else:
                    misses += 1
                    fresh.append((key, tuple(result)))
        for i, (label, score, confidence, flags, explanation, trend) in zip(members, result):
            outputs["opportunity_label"][i] = label
            outputs["opportunity_score"][i] = score
            outputs["opportunity_confidence"][i] = confidence
            outputs["opportunity_source_flags"][i] = flags
            outputs["opportunity_explanation"][i] = explanation
            outputs["workload_trend"][i] = trend

    if fresh or hits or uncacheable:
        with _OPP_GROUP_MEMO_LOCK:
            for key, value in fresh:
                _OPP_GROUP_MEMO[key] = value
            while len(_OPP_GROUP_MEMO) > _OPP_GROUP_MEMO_MAX:
                _OPP_GROUP_MEMO.popitem(last=False)
            _OPP_GROUP_MEMO_STATS["hits"] += hits
            _OPP_GROUP_MEMO_STATS["misses"] += misses
            _OPP_GROUP_MEMO_STATS["uncacheable"] += uncacheable

    for col in _OPP_OUTPUT_COLUMNS:
        enriched[col] = pd.Series(outputs[col], index=enriched.index, dtype=enriched[col].dtype)
    return enriched


@runtime_trace.traced(
    "injury_level",
    phase="injury_processing",
    counter="injury_parsing",
)
def injury_level(status: str, injury_status: str = "") -> str:
    """Classify injury severity from status strings.

    Presentation/parsing helper only — cached because identical status pairs are
    evaluated thousands of times per cold load without changing outcomes.
    """

    return _injury_level_cached(
        str(status or "").strip().lower(),
        str(injury_status or "").strip().lower(),
    )


@lru_cache(maxsize=4096)
def _injury_level_cached(status: str, injury_status: str) -> str:
    # Severity bucket from the one injury table (modules.injury_status):
    # whole-word matching, one row per Sleeper designation, "Sus" / "NA" / "DNR"
    # and the roster statuses all decided there rather than here.
    return injury_status_table.category(status, injury_status)


def is_ruled_out(status: str, injury_status: str = "") -> bool:
    """True when a player is confirmed unavailable, not merely uncertain.

    Straight from the injury table's ``ruled_out`` column (IR / PUP / NFI /
    suspended / inactive / a flat "Out" are; "Doubtful", "Questionable" and
    "Probable" are not): they stay startable because they are genuinely
    uncertain, and auto-benching them would take a real judgement call away
    from the GM.

    "Doubtful" is flagged as unavailable for lineup-check and waiver
    purposes by ``injury_status.is_unavailable`` (the one shared rule);
    this function stays the stricter lineup-engine auto-bench rule.

    This is the availability question ("can they play at all this week?"),
    deliberately separate from the value question every score column
    answers.
    """

    return injury_status_table.is_ruled_out(status, injury_status)


def injury_display_label(status: str, injury_status: str = "") -> str:
    """The short injury tag to show next to a player's name ("" when healthy).

    Prefers Sleeper's own weekly tag (`injury_status`, e.g. "Questionable"),
    falls back to a non-Active roster `status` (e.g. "Injured Reserve" —
    which is where season-ending unavailability lives, with `injury_status`
    often blank), and only then to the engine's severity word. Gated on
    injury_level() so a healthy player never gets a tag from a junk value
    like "None".
    """

    level = injury_level(status, injury_status)
    if level == "healthy":
        return ""
    if is_suspended(status, injury_status):
        return "Suspended"
    tag = str(injury_status or "").strip()
    if tag:
        return tag
    raw_status = str(status or "").strip()
    if raw_status and raw_status.lower() != "active":
        return raw_status
    return level.title()


def injury_multiplier(status: str, injury_status: str = "") -> float:
    return injury_status_table.DYNASTY_VALUE_MULTIPLIER.get(injury_level(status, injury_status), 1.0)


# Dynasty-aware injury discount: a season-ending injury costs a 23-year-old
# star little long-term value, but a 33-year-old may never come back.
_INJURY_AGE_CURVE = {
    "major": ((24.0, 0.80), (27.0, 0.70), (30.0, 0.52), (34.0, 0.45)),
    "moderate": ((24.0, 0.88), (28.0, 0.80), (32.0, 0.70)),
}


# Data-truth follow-up 2026-11-19 (docs/audits/2026-11-injury-discount.md): the dynasty injury discount was a flat
# severity multiplier (an IR'd 25-year-old lost ~23% of his whole composite), and an injury also stacked the status-derived
# 0.72 roster-presence penalty (Sleeper reports IR'd players as "Inactive"). Backtest 2021-2025: injured players' market value
# did not fall further relative to healthy peers by more than ~0-9% after the market had priced the injury. Flag
# DYNASTYGM_INJURY_HORIZON_V1 (default ON since the out-of-sample backtest; was OFF) scales the dynasty discount by what an injury actually costs a multi-year
# horizon: expected games lost over the horizon, times the age durability already in the curve (relative to its youngest
# anchor), and counts the injury once (the status that IS the injury no longer adds the 0.72 penalty).
INJURY_HORIZON_ENV_KEY = "DYNASTYGM_INJURY_HORIZON_V1"
DYNASTY_HORIZON_GAMES = 3 * 17


def injury_horizon_enabled() -> bool:
    # Default ON since 2026-11-19 (out-of-sample backtest, docs/audits/2026-11-injury-discount.md); "0" is the kill switch.
    from modules.experimental_graduation import graduated_kill_switch_enabled

    return graduated_kill_switch_enabled(INJURY_HORIZON_ENV_KEY, default=True)


def injury_multiplier_for_age(status: str, injury_status: str = "", age=None) -> float:
    """Injury multiplier scaled by age; null/invalid age falls back to the flat value."""

    flat = injury_multiplier(status, injury_status)
    level = injury_level(status, injury_status)
    points = _INJURY_AGE_CURVE.get(level)
    try:
        age_value = float(age)
    except (TypeError, ValueError):
        age_value = float("nan")
    if injury_horizon_enabled() and level != "healthy":
        weeks = injury_status_table.classify(status, injury_status).weeks_out
        if injury_return_curves.dynasty_feed_enabled():
            # Evidence-based expected games lost (DYNASTYGM_INJURY_RETURN_CURVES_DYNASTY_V1, default OFF) replaces the table's weeks_out.
            fitted_games = injury_return_curves.expected_games_lost(status, injury_status)
            if fitted_games is not None:
                weeks = fitted_games
        if weeks is not None:
            games_cost = min(1.0, float(weeks) / DYNASTY_HORIZON_GAMES)
            durability = 1.0
            if points is not None and np.isfinite(age_value):
                durability = min(1.0, float(np.interp(age_value, [a for a, _ in points], [m for _, m in points])) / points[0][1])
            return float((1.0 - games_cost) * durability)
    if points is None or not np.isfinite(age_value):
        return flat
    ages = [a for a, _ in points]
    mults = [m for _, m in points]
    return float(np.interp(age_value, ages, mults))


def injury_risk_score(status: str, injury_status: str = "") -> float:
    return injury_status_table.RISK_SCORE.get(injury_level(status, injury_status), 0.0)


# Owner decision 2026-11-19 (docs/audits/2026-11-injury-discount.md): an injury is discounted ONCE. Sleeper reports an IR'd
# player's roster status as "Inactive", and that status is the injury itself, yet it also cost the 0.72 roster-presence
# penalty on top of the injury severity/age curve (a double count in dynasty `risk_multiplier`, in the opportunity factor's
# `non_injury_risk_multiplier`, and in redraft's `current_availability_multiplier`). The one source for an injured player's
# availability discount is the injury table (`injury_status`: severity bucket, age curve, current-season factor); the status
# penalty stays for non-injury statuses (retired, unknown, no team) and the no-team / unranked floors are untouched.
INJURY_SINGLE_COUNT_ENV_KEY = "DYNASTYGM_INJURY_SINGLE_COUNT_V1"


def injury_single_count_enabled() -> bool:
    from modules.experimental_graduation import graduated_kill_switch_enabled

    return graduated_kill_switch_enabled(INJURY_SINGLE_COUNT_ENV_KEY, default=True)


def _status_for_roster_risk(status: str, injury_status: str = "") -> str:
    """The status string the roster-presence penalty should see: blank when the status IS the injury already priced elsewhere."""

    if (injury_single_count_enabled() or injury_horizon_enabled()) and injury_level(status, injury_status) != "healthy":
        return ""
    return status


def non_injury_risk_multiplier(status: str, team: str, search_rank, injury_status: str = "") -> float:
    """Roster-presence/status/searchability risk only — no injury component.

    Same components as risk_multiplier() below, minus injury_multiplier().
    compose_composite_score() applies this (not the full risk_multiplier)
    to the role/opportunity factors, since apply_role_and_opportunity()
    already bakes its own injury adjustment into those two factors — the
    "no team" / "bad status" / "unranked" risk captured here is still real
    for role/opportunity (an unsigned player genuinely has no NFL role),
    it's only the injury double-count that needs excluding. With ``injury_status`` given, a non-Active status that is itself
    the injury (Sleeper "Inactive" for IR) no longer adds the roster-presence penalty (DYNASTYGM_INJURY_SINGLE_COUNT_V1).
    """
    status = str(_status_for_roster_risk(status, injury_status) or "").strip().lower()
    if not team or not str(team).strip():
        return 0.35
    base_risk = 1.0
    if status and status not in PLAYABLE_OR_INJURED_STATUSES and status != "active":
        base_risk = 0.72
    try:
        rank = int(float(search_rank))
    except Exception:
        rank = UNRANKED_SEARCH_RANK
    if rank >= UNRANKED_SEARCH_RANK:
        base_risk = min(base_risk, 0.80)
    return base_risk


def risk_multiplier(status: str, team: str, search_rank, injury_status: str = "", age=None) -> float:
    if not team or not str(team).strip():
        return 0.35
    injury_risk = injury_multiplier_for_age(status, injury_status, age)
    # The non-Active status (Sleeper "Inactive" for IR) IS the injury: non_injury_risk_multiplier counts it once.
    base_risk = non_injury_risk_multiplier(status, team, search_rank, injury_status)
    return min(base_risk, injury_risk)


def current_availability_multiplier(status: str, team: str, search_rank, injury_status: str = "") -> float:
    """
    Current-season availability should be more sensitive to injury than dynasty value.
    This is intentionally harsher than risk_multiplier() and is only used for
    current/team-strength style calculations.
    """
    status = str(status or "").strip().lower()
    if not team or not str(team).strip():
        return 0.35

    base_risk = 1.0
    if _status_for_roster_risk(status, injury_status) and status not in PLAYABLE_OR_INJURED_STATUSES and status != "active":
        base_risk = 0.72
    try:
        rank = int(float(search_rank))
    except Exception:
        rank = UNRANKED_SEARCH_RANK
    if rank >= UNRANKED_SEARCH_RANK:
        base_risk = min(base_risk, 0.80)

    injury_risk = injury_status_table.CURRENT_SEASON_MULTIPLIER.get(injury_level(status, injury_status), 1.0)
    if injury_return_curves.enabled():
        # Fitted next-4-games production fraction (DYNASTYGM_INJURY_RETURN_CURVES_V1); statuses with no fitted evidence keep the static factor.
        fitted_fraction = injury_return_curves.expected_production_fraction(status, injury_status)
        if fitted_fraction is not None:
            injury_risk = fitted_fraction
    return min(base_risk, injury_risk)


def is_injury_status(row_or_status) -> bool:
    if isinstance(row_or_status, dict):
        raw_status = row_or_status.get("status")
        raw_injury_status = row_or_status.get("injury_status")
    else:
        try:
            raw_status = row_or_status.get("status")
            raw_injury_status = row_or_status.get("injury_status")
        except Exception:
            raw_status = row_or_status
            raw_injury_status = ""

    return injury_level(raw_status, raw_injury_status) != "healthy"


def _scalar_number(value) -> float:
    if value is None:
        return float("nan")
    if isinstance(value, bool):
        return float("nan")
    if isinstance(value, (int, float)):
        return float(value)
    try:
        if pd.isna(value):
            return float("nan")
    except Exception:
        pass
    try:
        return float(value)
    except (TypeError, ValueError):
        return float("nan")


def _row_get(row, key, default=None):
    try:
        return row.get(key, default)
    except Exception:
        return default


_INJURY_VALUE_FIELDS = ("market_score", "dynasty_score", "value_score", "score", "role_score", "value")


def _injury_value_scale(players_df) -> float:
    """Raw-score ceiling the injury model should normalize against.

    Production valuation columns are 0..PRODUCTION_SCORE_CEILING (10,000);
    the injury math (impact scores, replacement cover) is built on a 0..100
    scale. It used to cap the raw value at 100 instead of rescaling it, so
    every player worth more than 100/10,000 (i.e. every real starter) read as
    a flat 100 and any roster with a few injured starters summed to "crisis".
    A frame whose values never exceed 100 (small synthetic/legacy frames) is
    already on the 0..100 scale.
    """

    try:
        peak = 0.0
        for field in _INJURY_VALUE_FIELDS:
            if field in players_df.columns:
                column = pd.to_numeric(players_df[field], errors="coerce")
                if len(column):
                    peak = max(peak, float(column.max(skipna=True) or 0.0))
        return PRODUCTION_SCORE_CEILING if peak > 100.0 else 100.0
    except Exception:
        return PRODUCTION_SCORE_CEILING


def _injury_value_score(row, scale: float = 100.0) -> tuple[float, str]:
    for field in _INJURY_VALUE_FIELDS:
        value = _scalar_number(_row_get(row, field))
        if value == value and value > 0:
            return min(100.0, float(value) * 100.0 / float(scale or 100.0)), field
    return 0.0, ""


def _format_injury_number(value) -> str:
    number = _scalar_number(value)
    if number != number:
        return "0"
    return str(int(round(float(number))))


def _injury_freshness(news_updated, *, now: float | None = None) -> tuple[float, str, float | None]:
    updated_at = _scalar_number(news_updated)
    if updated_at != updated_at or updated_at <= 0:
        return 0.70, "update unknown", None
    updated_at = float(updated_at)
    if updated_at > 10_000_000_000:
        updated_at /= 1000.0
    age_days = max(0.0, ((time.time() if now is None else now) - updated_at) / (24 * 60 * 60))
    if age_days <= 14:
        return 1.0, "current", age_days
    if age_days <= 45:
        return 0.90, "recent", age_days
    if age_days <= 60:
        return 0.75, "aging", age_days
    return 0.55, "stale", age_days


def _injury_future_asset_profile(row) -> bool:
    age = _scalar_number(_row_get(row, "age"))
    years_exp = _scalar_number(_row_get(row, "years_exp"))
    young_asset = (age == age and age <= age_profile.FUTURE_ASSET_MAX_AGE) or (
        years_exp == years_exp and years_exp <= 1.0
    )
    if not young_asset:
        return False

    role_text = " ".join(
        str(row.get(field) or "").strip().lower()
        for field in (
            "role",
            "role_label",
            "player_tier",
            "tier_label",
            "opportunity_label",
            "workload_trend",
        )
    )
    depth_slot = _scalar_number(
        _row_get(row, "depth_chart_slot", _row_get(row, "depth_chart_order"))
    )
    source_flags = str(_row_get(row, "opportunity_source_flags") or "").lower()
    future_labels = (
        "developmental",
        "rookie",
        "prospect",
        "stash",
        "backup with upside",
        "buried depth",
        "handcuff",
        "blocked",
    )
    return (
        any(label in role_text for label in future_labels)
        or (depth_slot == depth_slot and float(depth_slot) >= 2.0)
        or ("depth_unknown" in source_flags and years_exp == years_exp and float(years_exp) <= 1.0)
    )


def _injury_weekly_role(row) -> bool:
    if _injury_future_asset_profile(row):
        return False
    opportunity = str(_row_get(row, "opportunity_label") or "").strip().lower()
    depth_slot = _scalar_number(
        _row_get(row, "depth_chart_slot", _row_get(row, "depth_chart_order"))
    )
    return bool(
        _row_get(row, "projected_starter")
        or (depth_slot == depth_slot and float(depth_slot) == 1.0)
        or opportunity
        in {
            "elite opportunity",
            "strong opportunity",
            "starter at risk",
            "committee back",
        }
    )


def _injury_level_from_row(row) -> str:
    return _injury_level_cached(
        str(_row_get(row, "status") or "").strip().lower(),
        str(_row_get(row, "injury_status") or "").strip().lower(),
    )


def build_player_injury_index(
    players_df: pd.DataFrame,
    *,
    now: float | None = None,
) -> dict[str, dict[str, Any]]:
    """Player-invariant injury truth keyed by player_id.

    Lineup starter membership is applied later per team. Freshness uses one
    clock so a league of team summaries shares the same age buckets.
    """

    index: dict[str, dict[str, Any]] = {}
    if players_df is None or getattr(players_df, "empty", True):
        return index
    clock = time.time() if now is None else now
    value_scale = _injury_value_scale(players_df)
    for mapping in frame_records(players_df):
        player_id = str(mapping.get("player_id") or "").strip()
        if not player_id:
            continue
        level = _injury_level_from_row(mapping)
        player_value, value_field = _injury_value_score(mapping, value_scale)
        opportunity = str(mapping.get("opportunity_label") or "").strip().lower()
        future_asset = _injury_future_asset_profile(mapping)
        weekly_role = _injury_weekly_role(mapping)
        role_text = " ".join(
            str(mapping.get(field) or "").strip().lower()
            for field in ("role", "role_label", "player_tier", "tier_label")
        )
        core_asset = any(label in role_text for label in ("core", "elite", "star", "untouchable"))
        contributor = any(label in role_text for label in ("starter", "contributor", "flex"))
        cover_capable = bool(
            weekly_role
            or player_value >= 35.0
            or opportunity in {"backup with upside", "handcuff"}
        )
        freshness_multiplier, freshness_label, freshness_days = _injury_freshness(
            mapping.get("news_updated"),
            now=clock,
        )
        risk_number = _scalar_number(mapping.get("injury_risk_score"))
        if risk_number != risk_number:
            risk_number = (
                2.0
                if level == "major"
                else 1.0
                if level in {"moderate", "minor"}
                else 0.0
            )
        index[player_id] = {
            "player_id": player_id,
            "name": str(mapping.get("name") or "").strip(),
            "position": str(mapping.get("position") or "").strip().upper(),
            "team": str(mapping.get("team") or "").strip().upper(),
            "status": str(mapping.get("status") or "").strip(),
            "injury_status": str(mapping.get("injury_status") or "").strip(),
            # Same canonical player_tier column every other player-identity
            # surface reads (e.g. _project_ranking_row's "tier") — carried
            # through so injury-impact cards can render the same prestige
            # ring/tier chip as everywhere else, not a second tier scheme.
            "player_tier": str(mapping.get("player_tier") or "").strip(),
            "injury_level": level,
            "injury_risk_score": float(risk_number),
            "player_value": player_value,
            "value_field": value_field,
            "future_asset": future_asset,
            "weekly_role": weekly_role,
            "core_asset": core_asset,
            "contributor": contributor,
            "cover_capable": cover_capable,
            "freshness_multiplier": freshness_multiplier,
            "freshness_label": freshness_label,
            "freshness_days": freshness_days,
        }
    return index


def _healthy_position_cover_from_index(
    records: list[dict[str, Any]],
    injured_id: str,
    position: str,
) -> bool:
    position = str(position or "").strip().upper()
    if not position:
        return False
    for record in records:
        if record.get("player_id") == injured_id:
            continue
        if str(record.get("position") or "").strip().upper() != position:
            continue
        if str(record.get("injury_level") or "healthy") != "healthy":
            continue
        if record.get("cover_capable"):
            return True
    return False


# --- Team injury tiers -------------------------------------------------------
# The tiers are scored against the lineup the injuries actually cost, not the
# roster that happens to carry injured names: the share of the full-health
# starting lineup's value that is unavailable AFTER the best healthy
# replacement on the bench steps in (see _lineup_injury_loss). Taxi / IR-slot
# players and depth that never start cost nothing; a starter with a healthy
# same-position backup costs only the gap between them.
#
# Thresholds are percent of full-health lineup value. They were calibrated on
# a sweep of real Sleeper leagues (see PR description): "Crisis" lands on the
# worst few percent of rosters, and league-relative standing is applied on top
# of it wherever a whole league is in view
# (modules.league_rankings.apply_league_relative_injury_tiers).
INJURY_CRISIS_LOSS_PCT = 28.0
INJURY_HIT_LOSS_PCT = 14.0
INJURY_WATCH_LOSS_PCT = 6.0
# A lineup player counts as "out" for the tier when he is unavailable with at
# least this probability (a flat Out/IR is 1.0, Doubtful 0.85, Questionable 0.15).
INJURY_PLAYER_OUT_AVAILABILITY_LOSS = 0.5
# Crisis needs this many lineup players out, so one superstar on IR with a
# healthy bench is never a "crisis" by himself.
INJURY_CRISIS_MIN_PLAYERS_OUT = 2
# Value of the waiver-wire body that fills a slot when nobody on the roster can.
INJURY_WAIVER_REPLACEMENT_VALUE = 5.0
# One loss-percent point == this much of the legacy "injury_burden" scale
# (Crisis 6 / Hit 3 on that scale: team archetypes and trade fit still read
# burden thresholds of 3-4).
INJURY_BURDEN_PER_LOSS_PCT = 0.25
_INJURY_FLEX_POSITIONS = frozenset({"RB", "WR", "TE"})
_INJURY_PERSISTENT_KINDS = frozenset({"reserve", "season_ending", "suspended", "inactive"})


def _injury_availability_loss(record: dict[str, Any]) -> tuple[float, bool]:
    """(share of next-game availability lost, long-term absence) for a record."""

    cls = injury_status_table.classify(record.get("status"), record.get("injury_status"))
    if cls.row.category == "healthy":
        return 0.0, False
    loss = 1.0 if cls.ruled_out else max(0.0, min(1.0, 1.0 - float(cls.p_play)))
    long_term = cls.kind in {"reserve", "season_ending"} or (
        cls.weeks_out is not None and float(cls.weeks_out) >= 4.0
    )
    if cls.kind not in _INJURY_PERSISTENT_KINDS:
        # A game-day designation with an aging / stale update is decaying
        # evidence; one that is simply untimed is not discounted.
        if record.get("freshness_days") is not None:
            loss *= float(record.get("freshness_multiplier") or 1.0)
    return loss, long_term


def _lineup_injury_loss(
    records: list[dict[str, Any]],
    starter_ids: set[str],
    parked_ids: set[str],
) -> dict[str, Any]:
    """Value of the starting lineup lost to injury after replacement cover.

    ``starter_ids`` is the full-health starting lineup (players the lineup
    started plus anyone it benched only because he is ruled out).
    ``parked_ids`` are players on taxi / the IR slot: they can never be the
    replacement. Replacement is the best healthy non-starter at the same
    position (a RB/WR/TE may be covered by any healthy RB/WR/TE bench body at
    a flex discount), else a waiver-level body.
    """

    by_id = {str(r.get("player_id")): r for r in records}
    starters = [by_id[pid] for pid in starter_ids if pid in by_id]
    full_value = sum(float(r.get("player_value") or 0.0) for r in starters)
    pool = [
        r
        for r in records
        if str(r.get("player_id")) not in starter_ids
        and str(r.get("player_id")) not in parked_ids
        and _injury_availability_loss(r)[0] == 0.0
    ]
    pool.sort(key=lambda r: float(r.get("player_value") or 0.0), reverse=True)
    used: set[str] = set()
    entries: list[dict[str, Any]] = []
    injured = []
    for record in starters:
        loss, long_term = _injury_availability_loss(record)
        if loss > 0.0:
            injured.append((float(record.get("player_value") or 0.0), record, loss, long_term))
    injured.sort(key=lambda item: item[0], reverse=True)
    for value, record, loss, long_term in injured:
        position = str(record.get("position") or "").upper()
        replacement = None
        replacement_value = INJURY_WAIVER_REPLACEMENT_VALUE
        for candidate in pool:
            cid = str(candidate.get("player_id"))
            if cid in used:
                continue
            cpos = str(candidate.get("position") or "").upper()
            if cpos == position:
                factor = 1.0
            elif position in _INJURY_FLEX_POSITIONS and cpos in _INJURY_FLEX_POSITIONS:
                factor = 0.85
            else:
                continue
            candidate_value = float(candidate.get("player_value") or 0.0) * factor
            if candidate_value > replacement_value:
                replacement, replacement_value = candidate, candidate_value
                if factor == 1.0:
                    break
        if replacement is not None and loss >= INJURY_PLAYER_OUT_AVAILABILITY_LOSS:
            used.add(str(replacement.get("player_id")))
        lost_value = loss * max(0.0, value - replacement_value)
        entries.append(
            {
                "player_id": str(record.get("player_id") or ""),
                "position": position,
                "injury_level": str(record.get("injury_level") or ""),
                "availability_loss": round(loss, 2),
                "long_term": long_term,
                "player_value": value,
                "replacement_value": round(replacement_value, 1),
                "lost_value": lost_value,
                "player_out": loss >= INJURY_PLAYER_OUT_AVAILABILITY_LOSS,
            }
        )
    lost = sum(item["lost_value"] for item in entries)
    pct = (lost / full_value * 100.0) if full_value > 0 else 0.0
    return {
        "entries": entries,
        "lost_value": lost,
        "full_value": full_value,
        "pct": max(0.0, min(100.0, pct)),
        "players_out": sum(1 for item in entries if item["player_out"]),
        "long_term_players": sum(1 for item in entries if item["long_term"] and item["player_out"]),
    }


def team_injury_tiers(
    loss_pct: float,
    players_out: int,
    *,
    major_starter_loss_pct: float = 0.0,
) -> tuple[str, str]:
    """(health_flag, lineup-based injury_impact_flag or "") from lineup loss.

    The second value is "" unless a lineup-based impact tier applies; the
    caller falls back to the value-weighted / data-quality tiers then.
    """

    crisis = loss_pct >= INJURY_CRISIS_LOSS_PCT and players_out >= INJURY_CRISIS_MIN_PLAYERS_OUT
    if crisis:
        return "Injury Crisis", "Injury Crisis"
    hit = loss_pct >= INJURY_HIT_LOSS_PCT
    if major_starter_loss_pct >= 4.0:
        impact = "Major Starter Absence"
    elif hit:
        impact = "Significant Injury Impact"
    elif players_out >= 1 and loss_pct >= INJURY_WATCH_LOSS_PCT:
        impact = "Starter Availability Concern"
    else:
        impact = ""
    if hit:
        return "Injury Hit", impact
    if loss_pct >= INJURY_WATCH_LOSS_PCT / 2.0:
        return "Health Watch", impact
    return "Stable", impact


def _empty_team_injury_summary() -> Dict[str, Any]:
    return {
        "injured_roster": 0,
        "injured_starters": 0,
        "major_absences": 0,
        "injury_risk_total": 0.0,
        "injury_burden": 0.0,
        "injured_bench_players": 0,
        "major_injury_count": 0,
        "major_injured_starters": 0,
        "active_injured_starters": 0,
        "lineup_injured_starters": 0,
        "future_asset_injury_count": 0,
        "covered_future_injury_count": 0,
        "injury_impact_score": 0.0,
        "injury_value_impact": 0.0,
        "active_injury_impact_score": 0.0,
        "future_injury_impact_score": 0.0,
        "injury_impact_flag": "Injury Data Unavailable",
        "injury_data_quality": "missing",
        "injury_data_note": "No roster injury data is available.",
        "injured_positions": [],
        "injury_need_positions": set(),
        "active_injury_positions": [],
        "future_injury_positions": [],
        "covered_future_injury_positions": [],
        "key_injuries": [],
        "top_injury_impact_players": [],
        "top_injury_impact_summary": "",
        "actionable_injury_players": [],
        "actionable_injury_summary": "",
        "health_flag": "Stable",
        "lineup_injury_loss_pct": 0.0,
        "lineup_injury_loss_value": 0.0,
        "lineup_players_out": 0,
        "long_term_lineup_absences": 0,
    }


@runtime_trace.traced("summarize_team_injuries", phase="injury_processing")
def summarize_team_injuries(
    roster_df: pd.DataFrame,
    lineup_df: pd.DataFrame | None = None,
    player_injury_index: dict[str, dict[str, Any]] | None = None,
    taxi_player_ids: Sequence[object] | None = None,
    reserve_player_ids: Sequence[object] | None = None,
) -> Dict[str, Any]:
    if roster_df is None or roster_df.empty:
        return _empty_team_injury_summary()

    # coridian_, 2026-10-18: "If someone's in taxi squad they don't need to
    # be always listed especially if it's not a crazy injury." A taxi
    # player can't be started/sat regardless of health, so a minor tag
    # (questionable/minor) has no decision attached to it — only a real
    # (major) injury is worth calling out by name. Same modules.roster_needs
    # convention for identifying taxi membership (the roster's own `taxi`
    # list of player_ids); omitted entirely by a caller without taxi data,
    # same graceful degradation that module's own taxi_player_ids param
    # documents.
    taxi_ids = {str(player_id).strip() for player_id in (taxi_player_ids or ()) if str(player_id).strip()}

    # Players parked on the IR slot (Sleeper's roster "reserve" list) are
    # already handled by their manager and can never be a replacement.
    reserve_ids = {
        str(player_id).strip() for player_id in (reserve_player_ids or ()) if str(player_id).strip()
    }
    index = player_injury_index or build_player_injury_index(roster_df)
    roster_ids: list[str] = []
    if "player_id" in roster_df.columns:
        roster_ids = [
            str(player_id).strip()
            for player_id in roster_df["player_id"].tolist()
            if str(player_id).strip()
        ]
    records = [index[player_id] for player_id in roster_ids if player_id in index]
    if not records and roster_ids:
        index = build_player_injury_index(roster_df)
        records = [index[player_id] for player_id in roster_ids if player_id in index]

    starter_ids: set[str] = set()
    injured_positions: list[str] = []
    injured_starters = 0
    lineup_source = lineup_df if lineup_df is not None else pd.DataFrame()
    if (
        not lineup_source.empty
        and "suggested_starter" in lineup_source.columns
        and "player_id" in lineup_source.columns
    ):
        starter_mask = lineup_source["suggested_starter"].fillna(False).astype(bool)
        if "displaced_by_injury" in lineup_source.columns:
            # A player the lineup benched ONLY because he is ruled out still
            # counts as an injured starter here: the injury cost this roster a
            # starting-caliber player, and suggest_optimal_lineup quietly
            # routing around him must not make the team read as healthier.
            starter_mask = starter_mask | lineup_source["displaced_by_injury"].fillna(False).astype(bool)
        starter_rows = lineup_source.loc[starter_mask, ["player_id"]]
        if "position" in lineup_source.columns:
            starter_rows = lineup_source.loc[starter_mask, ["player_id", "position"]]
        for row in starter_rows.itertuples(index=False):
            player_id = str(getattr(row, "player_id", "") or "").strip()
            if not player_id:
                continue
            starter_ids.add(player_id)
            record = index.get(player_id)
            if record is None:
                continue
            if str(record.get("injury_level") or "healthy") == "healthy":
                continue
            injured_starters += 1
            position = str(
                getattr(row, "position", record.get("position")) or ""
            ).strip().upper()
            if position:
                injured_positions.append(position)
    unique_positions = [pos for pos in dict.fromkeys(injured_positions) if pos]

    injured_roster = 0
    major_absences = 0
    injury_risk_total = 0.0
    for record in records:
        injury_risk_total += float(record.get("injury_risk_score") or 0.0)
        level = str(record.get("injury_level") or "healthy")
        if level != "healthy":
            injured_roster += 1
        if level == "major":
            major_absences += 1

    severity_multipliers = {"major": 1.0, "moderate": 0.55, "minor": 0.12, "healthy": 0.0}
    injury_impacts: list[dict[str, Any]] = []
    injured_bench_players = 0
    major_injured_starters = 0
    for record in records:
        level = str(record.get("injury_level") or "healthy")
        if level == "healthy":
            continue
        player_id = str(record.get("player_id") or "")
        injured_starter = player_id in starter_ids
        if not injured_starter:
            injured_bench_players += 1
        if injured_starter and level == "major":
            major_injured_starters += 1
        if record.get("future_asset"):
            relevance_multiplier, relevance_label = 1.05, "future asset"
        elif injured_starter or record.get("weekly_role"):
            relevance_multiplier, relevance_label = 1.35, "starter"
        elif record.get("core_asset"):
            relevance_multiplier, relevance_label = 1.20, "core asset"
        elif record.get("contributor"):
            relevance_multiplier, relevance_label = 0.90, "contributor"
        else:
            relevance_multiplier, relevance_label = 0.65, "depth"
        future_asset = relevance_label == "future asset"
        # A depth-chart "role" only makes a player a weekly asset while he is
        # on the active roster: someone parked on taxi / the IR slot who would
        # not have started anyway is not a weekly-lineup problem.
        parked = player_id in taxi_ids or player_id in reserve_ids
        active_weekly_player = not future_asset and (
            injured_starter or (bool(record.get("weekly_role")) and not parked)
        )
        has_position_cover = _healthy_position_cover_from_index(
            records,
            player_id,
            str(record.get("position") or ""),
        )
        severity_multiplier = severity_multipliers.get(level, 0.12)
        player_value = float(record.get("player_value") or 0.0)
        freshness_multiplier = float(record.get("freshness_multiplier") or 0.70)
        contribution = (
            player_value * severity_multiplier * relevance_multiplier * freshness_multiplier
        )
        status_context = str(
            record.get("injury_status") or record.get("status") or level
        ).strip()
        injury_impacts.append(
            {
                "player_id": player_id,
                "name": str(record.get("name") or "").strip(),
                "position": str(record.get("position") or "").strip().upper(),
                "team": str(record.get("team") or "").strip().upper(),
                "player_tier": str(record.get("player_tier") or "").strip(),
                "injury_level": level,
                "injury_status": status_context,
                "player_value_score": round(player_value, 1),
                "value_field": str(record.get("value_field") or ""),
                "roster_relevance": relevance_label,
                "future_asset": future_asset,
                "active_weekly_player": active_weekly_player,
                "suggested_starter": injured_starter and not future_asset,
                "has_position_cover": has_position_cover,
                "severity_multiplier": severity_multiplier,
                "relevance_multiplier": relevance_multiplier,
                "freshness_multiplier": freshness_multiplier,
                "freshness_label": str(record.get("freshness_label") or ""),
                "freshness_days": (
                    round(float(record["freshness_days"]), 1)
                    if record.get("freshness_days") is not None
                    else None
                ),
                "impact_contribution": round(contribution, 1),
            }
        )
    # A valuable non-taxi player hurt but off the lineup (bench / IR slot) is
    # not a lineup problem, but is worth a "Health Watch" nudge.
    injury_bench_asset_watch = any(
        item["player_value_score"] >= 60.0
        and item["injury_level"] in {"major", "moderate"}
        and str(item["player_id"]) not in taxi_ids
        for item in injury_impacts
    )
    injury_impacts.sort(
        key=lambda item: (
            float(item.get("impact_contribution") or 0),
            float(item.get("player_value_score") or 0),
        ),
        reverse=True,
    )
    injury_impact_score = float(
        sum(float(item.get("impact_contribution") or 0) for item in injury_impacts)
    )
    active_injury_impacts = [
        item for item in injury_impacts if bool(item.get("active_weekly_player"))
    ]
    future_injury_impacts = [
        item for item in injury_impacts if bool(item.get("future_asset"))
    ]
    active_injury_impact_score = float(
        sum(float(item.get("impact_contribution") or 0) for item in active_injury_impacts)
    )
    future_injury_impact_score = float(
        sum(float(item.get("impact_contribution") or 0) for item in future_injury_impacts)
    )
    active_injured_starters = len(active_injury_impacts)
    lineup_injured_starters = sum(
        1
        for item in active_injury_impacts
        if bool(item.get("suggested_starter"))
    )
    future_asset_injury_count = len(future_injury_impacts)
    covered_future_injury_count = sum(
        1 for item in future_injury_impacts if bool(item.get("has_position_cover"))
    )
    active_injury_positions = list(
        dict.fromkeys(
            str(item.get("position") or "").upper()
            for item in active_injury_impacts
            if str(item.get("position") or "").strip()
        )
    )
    future_injury_positions = list(
        dict.fromkeys(
            str(item.get("position") or "").upper()
            for item in future_injury_impacts
            if str(item.get("position") or "").strip()
        )
    )
    covered_future_injury_positions = list(
        dict.fromkeys(
            str(item.get("position") or "").upper()
            for item in future_injury_impacts
            if item.get("has_position_cover") and str(item.get("position") or "").strip()
        )
    )
    injury_need_positions = {
        str(item.get("position") or "").upper()
        for item in active_injury_impacts
        if not item.get("has_position_cover") and str(item.get("position") or "").strip()
    }
    top_injury_impact_players = injury_impacts[:3]

    has_status_fields = any(column in roster_df.columns for column in ("status", "injury_status"))
    status_values = []
    for column in ("status", "injury_status"):
        if column in roster_df.columns:
            status_values.extend(
                roster_df[column].fillna("").astype(str).str.strip().str.lower().tolist()
            )
    has_status_values = any(value for value in status_values)
    injury_data_quality = "available"
    injury_data_note = "Current roster status fields are available."
    if not has_status_fields:
        injury_data_quality = "missing"
        injury_data_note = "Player injury status fields are unavailable."
    elif not has_status_values:
        injury_data_quality = "uncertain"
        injury_data_note = "Player injury status fields are present but contain no current status values."
    elif injury_impacts:
        freshness_labels = {str(item.get("freshness_label") or "") for item in injury_impacts}
        if freshness_labels == {"update unknown"}:
            injury_data_quality = "uncertain"
            injury_data_note = "Injury flags are present, but their update timing is unavailable."
        elif freshness_labels == {"stale"}:
            injury_data_quality = "stale"
            injury_data_note = "All identified injury updates are more than 60 days old."
        elif "update unknown" in freshness_labels or "stale" in freshness_labels:
            injury_data_quality = "uncertain"
            injury_data_note = "Some identified injuries have missing or stale supporting updates."

    actionable_injury_players = [
        item
        for item in injury_impacts
        if (
            float(item.get("impact_contribution") or 0) >= 10.0
            or (
                item.get("roster_relevance") == "starter"
                and item.get("injury_level") in {"major", "moderate"}
            )
        )
        # A taxi-squad player can't be started/sat regardless of health, so
        # only a real (major) injury is worth naming — a questionable/
        # minor tag has no decision attached to it.
        and not (str(item.get("player_id")) in taxi_ids and item.get("injury_level") != "major")
    ][:3]

    major_active_injured_starters = sum(
        1
        for item in active_injury_impacts
        if item.get("injury_level") == "major"
    )
    # Lineup-based severity: what the injuries cost the starting lineup after
    # the bench covers, and how many lineup players are actually unavailable.
    lineup_loss = _lineup_injury_loss(records, starter_ids, taxi_ids | reserve_ids)
    lineup_loss_pct = float(lineup_loss["pct"])
    lineup_full_value = float(lineup_loss["full_value"]) or 1.0
    major_starter_loss_pct = max(
        (
            float(entry["lost_value"]) / lineup_full_value * 100.0
            for entry in lineup_loss["entries"]
            if entry["injury_level"] == "major" and entry["player_out"]
        ),
        default=0.0,
    )
    health_flag, lineup_impact_flag = team_injury_tiers(
        lineup_loss_pct,
        int(lineup_loss["players_out"]),
        major_starter_loss_pct=major_starter_loss_pct,
    )
    if lineup_impact_flag:
        injury_impact_flag = lineup_impact_flag
    elif future_injury_impact_score >= 35.0:
        injury_impact_flag = "Future Asset Health Watch"
    elif injury_impact_score >= 18.0:
        injury_impact_flag = "Health Watch"
    elif injury_data_quality == "missing":
        injury_impact_flag = "Injury Data Unavailable"
    elif injury_data_quality in {"uncertain", "stale"}:
        injury_impact_flag = "Health Status Uncertain"
    else:
        injury_impact_flag = "Stable"

    key_injuries = []
    for item in top_injury_impact_players:
        name = str(item.get("name") or "").strip()
        position = str(item.get("position") or "").strip().upper()
        if name:
            key_injuries.append(f"{name} ({position or 'Player'})")
    top_injury_impact_summary = " | ".join(
        (
            f"{item.get('name')} ({item.get('position') or 'Player'}"
            + (f", {item.get('team')}" if item.get("team") else "")
            + f") - {item.get('injury_status') or item.get('injury_level')}"
            + f", value {_format_injury_number(item.get('player_value_score'))}"
            + f", impact {_format_injury_number(item.get('impact_contribution'))}"
            + f", {item.get('freshness_label')}"
        )
        for item in top_injury_impact_players
        if item.get("name")
    )
    actionable_injury_summary = " | ".join(
        (
            f"{item.get('name')} ({item.get('position') or 'Player'}"
            + (f", {item.get('team')}" if item.get("team") else "")
            + f") - {item.get('injury_status') or item.get('injury_level')}"
            + f", {item.get('roster_relevance')}"
            + f", impact {_format_injury_number(item.get('impact_contribution'))}"
            + f", {item.get('freshness_label')}"
        )
        for item in actionable_injury_players
        if item.get("name")
    )

    # Lineup-weighted burden (Crisis ~7 / Hit ~3.5 on this scale) instead of
    # the old whole-roster tally of every tagged player, which a deep dynasty
    # roster crossed with a couple of Questionable tags.
    injury_burden = round(lineup_loss_pct * INJURY_BURDEN_PER_LOSS_PCT, 2)
    if health_flag == "Stable" and injury_bench_asset_watch:
        health_flag = "Health Watch"

    return {
        "injured_roster": injured_roster,
        "injured_starters": injured_starters,
        "major_absences": major_absences,
        "injury_risk_total": injury_risk_total,
        "injury_burden": injury_burden,
        "injured_bench_players": injured_bench_players,
        "major_injury_count": major_absences,
        "major_injured_starters": major_injured_starters,
        "major_active_injured_starters": major_active_injured_starters,
        "active_injured_starters": active_injured_starters,
        "lineup_injured_starters": lineup_injured_starters,
        "future_asset_injury_count": future_asset_injury_count,
        "covered_future_injury_count": covered_future_injury_count,
        "injury_impact_score": float(injury_impact_score),
        "injury_value_impact": float(injury_impact_score),
        "active_injury_impact_score": active_injury_impact_score,
        "future_injury_impact_score": future_injury_impact_score,
        "injury_impact_flag": injury_impact_flag,
        "injury_data_quality": injury_data_quality,
        "injury_data_note": injury_data_note,
        "injured_positions": unique_positions,
        "injury_need_positions": injury_need_positions,
        "active_injury_positions": active_injury_positions,
        "future_injury_positions": future_injury_positions,
        "covered_future_injury_positions": covered_future_injury_positions,
        "key_injuries": key_injuries,
        "top_injury_impact_players": top_injury_impact_players,
        "top_injury_impact_summary": top_injury_impact_summary,
        "actionable_injury_players": actionable_injury_players,
        "actionable_injury_summary": actionable_injury_summary,
        "health_flag": health_flag,
        "lineup_injury_loss_pct": round(lineup_loss_pct, 2),
        "lineup_injury_loss_value": round(float(lineup_loss["lost_value"]), 1),
        "lineup_players_out": int(lineup_loss["players_out"]),
        "long_term_lineup_absences": int(lineup_loss["long_term_players"]),
    }


def _prepare_fantasycalc_values() -> pd.DataFrame:
    csv_started = time.perf_counter()
    fc = get_dynasty_values()
    performance.record_timing(
        "public_player_fantasycalc_csv_parse",
        (time.perf_counter() - csv_started) * 1000,
        category="data",
    )
    return _normalize_fantasycalc_values(fc)


def _clean_provider_id(series: pd.Series) -> pd.Series:
    """Provider ids as stable strings ("7567", never "7567.0"/"nan")."""

    def clean(value: Any) -> str:
        if value is None:
            return ""
        try:
            if pd.isna(value):
                return ""
        except (TypeError, ValueError):
            pass
        text = str(value).strip()
        if text.endswith(".0") and text[:-2].isdigit():
            text = text[:-2]
        return "" if text.casefold() in {"nan", "none", "null"} else text

    return series.map(clean)


FANTASYCALC_NORMALIZED_COLUMNS = [
    "fc_key",
    "fantasycalc_value",
    "fc_sleeper_id",
    "fc_mfl_id",
    "fc_key_unique",
    "fc_loose_key",
    "fc_position",
]


def _normalize_fantasycalc_values(fc: pd.DataFrame) -> pd.DataFrame:
    """Normalize already-loaded FantasyCalc rows without provider access.

    Rows keep their provider ids (``fc_sleeper_id`` / ``fc_mfl_id``) so the join
    can be id-based; the name key is only a fallback and ``fc_key_unique`` says
    whether it is unambiguous inside the provider list itself.
    """

    if fc is None or fc.empty:
        return pd.DataFrame(columns=["fc_key", "fantasycalc_value"])

    fc = fc.copy()
    fc["name_key"] = fc["name"].map(_normalize_name)
    fc["position_key"] = fc["position"].astype(str).str.upper()
    fc["fc_key"] = fc["name_key"] + "|" + fc["position_key"]
    fc["fc_loose_key"] = fc["name"].map(loose_name_key) + "|" + fc["position_key"]
    fc["fantasycalc_value"] = pd.to_numeric(fc["value"], errors="coerce").fillna(0)
    for source, target in (("sleeper_id", "fc_sleeper_id"), ("mfl_id", "fc_mfl_id")):
        fc[target] = _clean_provider_id(fc[source]) if source in fc.columns else ""
    fc["fc_position"] = fc["position_key"]
    fc = fc[fc["fantasycalc_value"] > 0]
    if fc.empty:
        return pd.DataFrame(columns=["fc_key", "fantasycalc_value"])

    fc = fc.sort_values("fantasycalc_value", ascending=False)
    fc["fc_key_unique"] = ~fc.duplicated("fc_key", keep=False)
    return fc[FANTASYCALC_NORMALIZED_COLUMNS].reset_index(drop=True)


def _fantasycalc_position_overrides(fc: pd.DataFrame) -> dict[str, str]:
    """Sleeper id -> market position, for players the provider positions as a
    fantasy position (WR/RB/QB/TE/K) even though Sleeper's primary position is
    not one (e.g. Travis Hunter: Sleeper DB, FantasyCalc WR)."""

    if fc is None or fc.empty or "fc_sleeper_id" not in fc.columns:
        return {}
    usable = fc[(fc["fc_sleeper_id"] != "") & fc["fc_position"].isin(FANTASY_POSITIONS)]
    return dict(zip(usable["fc_sleeper_id"], usable["fc_position"]))


def join_fantasycalc(df: pd.DataFrame, fc: pd.DataFrame) -> pd.DataFrame:
    """Attach ``fantasycalc_value`` by provider id, with a guarded name fallback.

    1. **Id join**: the provider's Sleeper id against ``player_id``. Authoritative.
    2. **Name fallback**, only for provider rows that carry no usable id (an id-less
       row, or an id absent from this pool) and only when the match is unambiguous:
       the ``name|position`` key must be unique in the provider list AND among the
       still-unmatched pool rows, and the pool row must not already have an id match.
       Every fallback match is logged. A provider row whose id resolves to a pool
       row is never name-matched onto a different (same-name) record.

    Join accounting is left in ``df.attrs["fantasycalc_join"]``.
    """

    df = df.drop(columns=["fantasycalc_value"], errors="ignore")
    if fc is None or fc.empty:
        df["fantasycalc_value"] = 0.0
        df.attrs["fantasycalc_join"] = {"by_id": 0, "by_name_fallback": 0, "fallback_players": []}
        return df
    ids = df["player_id"].fillna("").astype(str) if "player_id" in df.columns else pd.Series("", index=df.index)
    values = pd.Series(np.nan, index=df.index, dtype=float)

    has_ids = "fc_sleeper_id" in fc.columns
    pool_ids = set(ids)
    if has_ids:
        by_id = (
            fc[fc["fc_sleeper_id"] != ""]
            .drop_duplicates("fc_sleeper_id")
            .set_index("fc_sleeper_id")["fantasycalc_value"]
        )
        id_matched = ids.isin(by_id.index)
        values[id_matched] = ids[id_matched].map(by_id).astype(float)
        fallback_fc = fc[(fc["fc_sleeper_id"] == "") | ~fc["fc_sleeper_id"].isin(pool_ids)]
    else:
        id_matched = pd.Series(False, index=df.index)
        fallback_fc = fc
    fallback_fc = fallback_fc[fallback_fc["fc_key_unique"].fillna(True).astype(bool)] if "fc_key_unique" in fallback_fc.columns else fallback_fc
    fallback_fc = fallback_fc.drop_duplicates("fc_key")

    candidates = df.index[~id_matched]
    cand_keys = df.loc[candidates, "name"].map(_normalize_name) + "|" + df.loc[candidates, "position"].astype(str).str.upper()
    unique_in_pool = ~cand_keys.duplicated(keep=False)
    by_name = fallback_fc.set_index("fc_key")["fantasycalc_value"]
    name_hit = cand_keys.isin(by_name.index) & unique_in_pool
    fallback_index = cand_keys.index[name_hit]
    if len(fallback_index):
        values[fallback_index] = cand_keys[name_hit].map(by_name).astype(float).to_numpy()
    fallback_players = [str(df.at[i, "name"]) for i in fallback_index]
    if fallback_players:
        _LOG.info("fantasycalc name-fallback matches (%d): %s", len(fallback_players), ", ".join(fallback_players[:25]))
    df["fantasycalc_value"] = pd.to_numeric(values, errors="coerce").fillna(0)
    df.attrs["fantasycalc_join"] = {
        "by_id": int(id_matched.sum()),
        "by_name_fallback": len(fallback_players),
        "fallback_players": fallback_players,
    }
    return df


def _apply_lifecycle_valuation(df: pd.DataFrame, replacement_values: dict[str, float]) -> pd.DataFrame:
    """Popularity (Sleeper ``search_rank``) is not evidence of a current NFL role.

    Replaces the flat ``TEAMLESS_VETERAN_VALUE_CAP`` hack with rules driven by the
    lifecycle state (modules.player_universe) and market evidence:

    * ``retired_or_unknown`` with no market print: no current evidence of an NFL
      career, so there is nothing to value (0, flagged unmodeled by the caller).
    * ``free_agent`` / ``inactive`` with no market print: available to anyone, so
      by definition not worth more than replacement level at his position.
      The ceiling is the pool's own replacement value, not a magic constant.
    * Team-held players (roster, reserve, practice squad) and anyone with a market
      print are untouched.
    """

    state = df["lifecycle_state"]
    no_market = pd.to_numeric(df["fantasycalc_value"], errors="coerce").fillna(0) <= 0
    unknown = state.eq(player_universe.RETIRED_OR_UNKNOWN) & no_market
    unheld = state.isin([player_universe.FREE_AGENT, player_universe.INACTIVE]) & no_market
    for column in ("value", "market_score"):
        df.loc[unknown, column] = 0.0
    if unheld.any():
        ceiling = df["position"].astype(str).str.upper().map(replacement_values)
        for column in ("value", "market_score"):
            capped = np.minimum(df.loc[unheld, column].astype(float), ceiling[unheld].fillna(np.inf))
            df.loc[unheld, column] = capped
    return df


def _apply_market_valuation_context(
    frame: pd.DataFrame,
    fantasycalc_values: pd.DataFrame,
    *,
    reference_frame: pd.DataFrame | None = None,
) -> pd.DataFrame:
    """Apply the canonical market normalization, age curve, and VORP context."""

    df = frame.copy()
    df["value"] = pd.to_numeric(df["value"], errors="coerce").fillna(0).astype(float)
    df["search_rank_num"] = pd.to_numeric(df["search_rank"], errors="coerce").fillna(UNRANKED_SEARCH_RANK)
    df["name_key"] = df["name"].map(_normalize_name)
    df["position_key"] = df["position"].astype(str).str.upper()
    df["fc_key"] = df["name_key"] + "|" + df["position_key"]

    df = join_fantasycalc(df, fantasycalc_values)
    df["lifecycle_state"] = player_universe.annotate_lifecycle(df)

    reference_fc = pd.Series(dtype=float)
    if reference_frame is not None and "fantasycalc_value" in reference_frame.columns:
        reference_fc = pd.to_numeric(reference_frame["fantasycalc_value"], errors="coerce").fillna(0)
    fc_max = max(float(df["fantasycalc_value"].max() or 0), float(reference_fc.max() or 0))
    if fc_max > 0:
        df["fantasycalc_score"] = (df["fantasycalc_value"] / fc_max * 10000).clip(0, 11000)
        has_fc = df["fantasycalc_score"] > 0
        df["market_score"] = df["value"].astype(float)
        df.loc[has_fc, "market_score"] = (
            df.loc[has_fc, "value"] * 0.42 + df.loc[has_fc, "fantasycalc_score"] * 0.58
        )
        df["valuation_blend"] = "Sleeper rank + FantasyCalc market + age/VORP/role"
        df.loc[~has_fc, "valuation_blend"] = "Sleeper rank + age/VORP/role"
    else:
        df["fantasycalc_score"] = 0
        df["market_score"] = df["value"].astype(float)
        df["valuation_blend"] = "Sleeper rank + age/VORP/role"

    market_context = df.loc[
        player_universe.is_rankable(df["lifecycle_state"]), ["position", "market_score"]
    ].copy()
    if reference_frame is not None and {"position", "market_score"}.issubset(reference_frame.columns):
        market_context = pd.concat(
            [reference_frame[["position", "market_score"]], market_context],
            ignore_index=True,
        )
    replacement_values = {}
    for pos, replacement_rank in POSITION_REPLACEMENT_RANK.items():
        pos_values = (
            pd.to_numeric(
                market_context.loc[market_context["position"].astype(str).str.upper() == pos, "market_score"],
                errors="coerce",
            )
            .dropna()
            .sort_values(ascending=False)
            .reset_index(drop=True)
        )
        replacement_values[pos] = (
            0.0
            if pos_values.empty
            else float(pos_values.iloc[min(max(replacement_rank - 1, 0), len(pos_values) - 1)])
        )

    df = _apply_lifecycle_valuation(df, replacement_values)
    df["age_multiplier"] = age_multiplier_series(df["position"], df.get("age"))
    df["age_curve_score"] = (df["market_score"] * df["age_multiplier"]).clip(0, 12000)
    df["scarcity_score"] = df.apply(
        lambda row: max(
            0.0,
            float(row["market_score"])
            - replacement_values.get(str(row["position"]).upper(), 0.0),
        )
        * POSITION_SCARCITY_MULTIPLIER.get(str(row["position"]).upper(), 1.0),
        axis=1,
    ).clip(0, 10000)
    return df


def effective_market_linkage_series(df: pd.DataFrame) -> pd.Series:
    """Estimate effective market linkage fraction of the pre-risk composite.

    Counts:
    - full market + age_curve (age is market×multiplier)
    - scarcity (VORP vs market replacement)
    - production only when fallback was market (legacy); neutral fallback → 0
    - role/opportunity are treated as independent when depth/usage driven
    """

    if df is None or getattr(df, "empty", True):
        return pd.Series(dtype=float)

    prod_conf = pd.to_numeric(df.get("production_confidence"), errors="coerce").fillna(0.0)
    prod_fallback = df.get("production_fallback")
    if prod_fallback is None:
        # Legacy rows without fallback metadata: residual toward market.
        prod_market_frac = 1.0 - prod_conf.clip(0.0, 1.0)
    else:
        fallback = prod_fallback.fillna("neutral_anchor").astype(str)
        # Neutral-anchor blending means the production term is not market-sourced.
        prod_market_frac = np.where(
            fallback.str.contains("neutral", case=False),
            0.0,
            np.where(
                fallback.str.contains("market", case=False),
                1.0,
                (1.0 - prod_conf.clip(0.0, 1.0)).to_numpy(),
            ),
        )

    opp_flags = df.get("opportunity_source_flags")
    if opp_flags is None:
        opp_market_frac = 0.7
    else:
        flags = opp_flags.fillna("").astype(str)
        opp_market_frac = np.where(flags.str.contains("market_inference"), 0.85, 0.05)

    linked = (
        COMPOSITE_WEIGHT_MARKET
        + COMPOSITE_WEIGHT_AGE
        + COMPOSITE_WEIGHT_SCARCITY
        + COMPOSITE_WEIGHT_PRODUCTION * pd.Series(prod_market_frac, index=df.index)
        + COMPOSITE_WEIGHT_ROLE * 0.05  # depth-only residual
        + COMPOSITE_WEIGHT_OPPORTUNITY * pd.Series(opp_market_frac, index=df.index)
    )
    return linked.clip(0.0, 1.0).astype(float)


def recency_supported_by_available_data() -> bool:
    """True when the active-season cache retains weekly observation series."""

    try:
        return bool(season_stats_cache_has_weekly())
    except Exception:
        return False


def prior_season_stats_supported_by_available_data() -> bool:
    """True when a prior-season Sleeper aggregate is retained on disk."""

    return bool(prior_season_stats_cache_available())


def draft_capital_supported_by_available_data() -> bool:
    """NFL draft round/pick is not present on the Sleeper player payload we store.

    Raw Sleeper records may include identity fields such as ``college`` and
    ``metadata.rookie_year``, but those are not draft capital and are not part
    of the canonical player frame. See docs/rookie-prenfl-valuation-evidence-audit.md.
    """

    return False


def football_evidence_confidence_cohort(df: pd.DataFrame) -> pd.Series:
    """Classify rows by independent football evidence strength (not market).

    HIGH: strong production sample + nonzero season snap share
    MEDIUM: moderate production sample, nonzero snap share, or prior-stabilized evidence
    LOW: some depth/order or tiny production sample
    NONE: no independent football evidence beyond identity/age/market
    """

    if df is None or getattr(df, "empty", True):
        return pd.Series(dtype=object)

    prod_conf = pd.to_numeric(df.get("production_confidence"), errors="coerce")
    if not isinstance(prod_conf, pd.Series):
        prod_conf = pd.Series(prod_conf, index=df.index, dtype=float)
    prod_conf = prod_conf.fillna(0.0)

    if "snap_share" in df.columns:
        snap = pd.to_numeric(df["snap_share"], errors="coerce")
    else:
        snap = pd.Series(np.nan, index=df.index, dtype=float)

    if "prior_games_played" in df.columns:
        prior_gp = pd.to_numeric(df["prior_games_played"], errors="coerce")
    else:
        prior_gp = pd.Series(np.nan, index=df.index, dtype=float)
    if "prior_snap_share" in df.columns:
        prior_snap = pd.to_numeric(df["prior_snap_share"], errors="coerce")
    else:
        prior_snap = pd.Series(np.nan, index=df.index, dtype=float)

    if "depth_chart_order" in df.columns:
        depth_order = pd.to_numeric(df["depth_chart_order"], errors="coerce")
    else:
        depth_order = pd.Series(np.nan, index=df.index, dtype=float)
    if "depth_chart_slot" in df.columns:
        depth_slot = pd.to_numeric(df["depth_chart_slot"], errors="coerce")
    else:
        depth_slot = pd.Series(np.nan, index=df.index, dtype=float)

    depth_pos = df["depth_chart_position"] if "depth_chart_position" in df.columns else None
    if depth_pos is None:
        has_depth_pos = pd.Series(False, index=df.index)
    else:
        has_depth_pos = depth_pos.fillna("").astype(str).str.strip().ne("")
    # fillna(0) during enrich must not count as evidence
    has_depth = has_depth_pos | (depth_order.fillna(0) > 0) | (depth_slot.fillna(0) > 0)
    has_prior = (prior_gp.fillna(0.0) > 0.0) | (prior_snap.fillna(0.0) > 0.0)

    cohorts = pd.Series("NONE", index=df.index, dtype=object)
    low_mask = has_depth | (prod_conf > 0) | has_prior
    cohorts.loc[low_mask] = "LOW"
    medium_mask = (prod_conf >= 0.4) | (snap.fillna(0.0) > 0.0) | (
        has_prior & (prod_conf >= 0.25)
    )
    cohorts.loc[medium_mask] = "MEDIUM"
    high_mask = (prod_conf >= 0.75) & (snap.fillna(0.0) > 0.0)
    cohorts.loc[high_mask] = "HIGH"
    return cohorts


def composite_market_mass_series(df: pd.DataFrame) -> pd.Series:
    """Share of pre-risk composite coming from market-derived terms.

    market + age_curve + scarcity are market-rooted; production/role/opportunity
    are treated as football terms when present on the frame.
    """

    if df is None or getattr(df, "empty", True):
        return pd.Series(dtype=float)

    market = pd.to_numeric(df.get("factor_market"), errors="coerce").fillna(0.0)
    age = pd.to_numeric(df.get("factor_age"), errors="coerce").fillna(0.0)
    scarcity = pd.to_numeric(df.get("factor_scarcity"), errors="coerce").fillna(0.0)
    production = pd.to_numeric(df.get("factor_production"), errors="coerce").fillna(0.0)
    role = pd.to_numeric(df.get("factor_role"), errors="coerce").fillna(0.0)
    opportunity = pd.to_numeric(df.get("factor_opportunity"), errors="coerce").fillna(0.0)
    market_part = market + age + scarcity
    total = market_part + production + role + opportunity
    return (market_part / total.where(total > 0, np.nan)).clip(0.0, 1.0).astype(float)


def apply_role_and_opportunity(df: pd.DataFrame) -> pd.DataFrame:
    """Recompute role + opportunity from current structured state and usage.

    Canonical owner shared by ``apply_valuation_model`` and local structured
    refresh. Does not fetch FantasyCalc, stats, or news.
    """

    if df is None or df.empty:
        return df

    work = df.copy()
    n = len(work)
    positions = work["position"].tolist() if "position" in work.columns else [None] * n
    depths = (
        work["depth_chart_position"].tolist()
        if "depth_chart_position" in work.columns
        else [None] * n
    )
    markets = work["market_score"].tolist() if "market_score" in work.columns else [0.0] * n
    depth_orders = (
        work["depth_chart_order"].tolist() if "depth_chart_order" in work.columns else [None] * n
    )
    work["role_score"] = [
        role_score(
            position,
            depth,
            market if pd.notna(market) else 0.0,
            depth_order,
        )
        for position, depth, market, depth_order in zip(positions, depths, markets, depth_orders)
    ]

    def _values(column: str):
        if column not in work.columns:
            return [None] * n
        return work[column].tolist()

    opportunity_records = [
        opportunity_profile(
            position,
            depth,
            market,
            depth_order,
            years_exp,
            age,
            status,
            injury_status,
            games_played,
            targets,
            receptions,
            rush_attempts,
            rushing_yards,
            pass_attempts,
            snap_share,
            rush_share,
            target_share,
            route_participation,
            recency_trend,
            recency_confidence,
            recency_sample_n,
            recency_usage_rate,
            recency_baseline_rate,
        )
        for (
            position,
            depth,
            market,
            depth_order,
            years_exp,
            age,
            status,
            injury_status,
            games_played,
            targets,
            receptions,
            rush_attempts,
            rushing_yards,
            pass_attempts,
            snap_share,
            rush_share,
            target_share,
            route_participation,
            recency_trend,
            recency_confidence,
            recency_sample_n,
            recency_usage_rate,
            recency_baseline_rate,
        ) in zip(
            positions,
            depths,
            markets,
            _values("depth_chart_order"),
            _values("years_exp"),
            _values("age"),
            _values("status"),
            _values("injury_status"),
            _values("games_played"),
            _values("targets"),
            _values("receptions"),
            _values("rush_attempts"),
            _values("rushing_yards"),
            _values("pass_attempts"),
            _values("snap_share"),
            _values("rush_share"),
            _values("target_share"),
            _values("route_participation"),
            _values("recency_trend"),
            _values("recency_confidence"),
            _values("recency_sample_n"),
            _values("recency_usage_rate"),
            _values("recency_baseline_rate"),
        )
    ]
    opportunity_df = pd.DataFrame(opportunity_records, index=work.index)
    for column in opportunity_df.columns:
        work[column] = opportunity_df[column]
    return enrich_opportunity_context(work)


def apply_injury_risk_fields(df: pd.DataFrame) -> pd.DataFrame:
    """Recompute canonical injury/risk columns from status + injury_status."""

    if df is None or df.empty:
        return df

    work = df.copy()
    n = len(work)
    status_values = work["status"].tolist() if "status" in work.columns else [None] * n
    injury_values = (
        work["injury_status"].tolist() if "injury_status" in work.columns else [None] * n
    )
    team_values = work["team"].tolist() if "team" in work.columns else [None] * n
    rank_values = (
        work["search_rank"].tolist() if "search_rank" in work.columns else [None] * n
    )
    work["injury_level"] = [
        injury_level(status, injury) for status, injury in zip(status_values, injury_values)
    ]
    work["injury_risk_score"] = [
        injury_risk_score(status, injury)
        for status, injury in zip(status_values, injury_values)
    ]
    age_values = work["age"].tolist() if "age" in work.columns else [None] * n
    work["injury_multiplier"] = [
        injury_multiplier_for_age(status, injury, age)
        for status, injury, age in zip(status_values, injury_values, age_values)
    ]
    work["risk_multiplier"] = [
        risk_multiplier(status, team, rank, injury, age=age)
        for status, team, rank, injury, age in zip(
            status_values, team_values, rank_values, injury_values, age_values
        )
    ]
    work["non_injury_risk_multiplier"] = [
        non_injury_risk_multiplier(status, team, rank, injury)
        for status, team, rank, injury in zip(status_values, team_values, rank_values, injury_values)
    ]
    return work


# Rest-of-season production term: how far a player's points-per-game rank sits
# from his market rank, trusted more as games accumulate and hard-capped so no
# single week (or short run) can swing a value by more than IN_SEASON_MAX_SWING.
IN_SEASON_MIN_GAMES = 3
IN_SEASON_MIN_POSITION_SAMPLE = 12
IN_SEASON_TRUST_HALF_GAMES = 8.0   # weight = 0.5 * g / (g + 8)
IN_SEASON_MAX_WEIGHT = 0.5
IN_SEASON_MAX_SWING = 0.12         # fraction of max(score, floor)
IN_SEASON_SWING_FLOOR = 3000.0


def _in_season_production_adjustment(
    work: pd.DataFrame,
    market: pd.Series,
    composite: pd.Series,
    risk: pd.Series,
) -> pd.Series:
    """Bounded points added to the composite from current-season ppg.

    Quantile-maps each player's ppg rank within his position onto the market
    score distribution of that position, then moves the composite a
    games-played-weighted fraction of the way there. Zero when the frame lacks
    ppg/games, the position sample is small, or the player is injured/inactive
    (risk < 1 already discounts him).
    """

    zero = pd.Series(0.0, index=work.index)
    if not {"ppg", "games_played", "position"}.issubset(work.columns):
        return zero
    games = pd.to_numeric(work["games_played"], errors="coerce")
    ppg = pd.to_numeric(work["ppg"], errors="coerce")
    eligible = games.ge(IN_SEASON_MIN_GAMES) & ppg.notna() & risk.ge(0.999)
    if not eligible.any():
        return zero
    position = work["position"].astype(str).str.upper()
    adj = zero.copy()
    for pos in position[eligible].unique():
        if pos not in ("QB", "RB", "WR", "TE"):
            continue
        in_pos = eligible & position.eq(pos)
        if int(in_pos.sum()) < IN_SEASON_MIN_POSITION_SAMPLE:
            continue
        pct = ppg[in_pos].rank(pct=True, method="average")
        pos_market = np.sort(market[position.eq(pos) & market.gt(0)].to_numpy(dtype=float))
        if pos_market.size < IN_SEASON_MIN_POSITION_SAMPLE:
            continue
        # Same-percentile market value among this position's valued players.
        target = np.quantile(pos_market, pct.clip(0, 1).to_numpy())
        g = games[in_pos].clip(upper=17)
        weight = IN_SEASON_MAX_WEIGHT * g / (g + IN_SEASON_TRUST_HALF_GAMES)
        delta = weight * (pd.Series(target, index=pct.index) - market[in_pos])
        bound = IN_SEASON_MAX_SWING * composite[in_pos].clip(lower=IN_SEASON_SWING_FLOOR)
        adj.loc[in_pos] = delta.clip(lower=-bound, upper=bound)
    return adj


def compose_composite_score(df: pd.DataFrame) -> pd.DataFrame:
    """Compose football score from existing factor columns × current risk.

    Same weights and clipping as ``apply_valuation_model``. Does not rescale an
    old score by a risk ratio — opportunity/role changes enter the composite
    before risk is applied. Does not refetch market or production.
    """

    if df is None or df.empty:
        return df

    work = df.copy()

    def _factor(column: str, default: float) -> pd.Series:
        if column not in work.columns:
            return pd.Series(float(default), index=work.index, dtype="float64")
        return pd.to_numeric(work[column], errors="coerce").fillna(float(default))

    prod_series = _factor("production_score", PRODUCTION_NEUTRAL_ANCHOR)
    opp_series = _factor("opportunity_score", OPPORTUNITY_NEUTRAL_ANCHOR)
    market = _factor("market_score", 0.0)
    age_curve = _factor("age_curve_score", 0.0)
    scarcity = _factor("scarcity_score", 0.0)
    role = _factor("role_score", 0.0)
    risk = _factor("risk_multiplier", 1.0)
    # opportunity_score already carries its own injury adjustment from
    # apply_role_and_opportunity's opportunity_profile() (e.g. a major-injury
    # starter is set to the fixed "Starter At Risk" opportunity score, not
    # scaled by a separate multiplier) — applying the full risk_multiplier
    # (which folds injury_multiplier in via min()) to that factor as well
    # would double-count injury specifically. non_injury_risk_multiplier
    # carries the same roster-presence/status/searchability risk minus that
    # injury component, so it's what applies to opportunity instead — an
    # unsigned/unranked player's opportunity is still discounted, just not
    # for injury twice.
    #
    # role_score is purely depth-chart structural (see role_score()) and has
    # NO injury adjustment baked in anywhere — unlike opportunity_score, an
    # IR/season-ending-injury starter and a fully healthy starter at the same
    # depth-chart slot get the identical role_score. It must receive the
    # same full risk_multiplier as market/age/production/scarcity, or the
    # role factor would silently ignore injury severity entirely.
    opportunity_risk = _factor("non_injury_risk_multiplier", 1.0)
    work["factor_market"] = market * COMPOSITE_WEIGHT_MARKET
    work["factor_age"] = age_curve * COMPOSITE_WEIGHT_AGE
    work["factor_production"] = prod_series * COMPOSITE_WEIGHT_PRODUCTION
    work["factor_scarcity"] = scarcity * COMPOSITE_WEIGHT_SCARCITY
    work["factor_role"] = role * COMPOSITE_WEIGHT_ROLE
    work["factor_opportunity"] = opp_series * COMPOSITE_WEIGHT_OPPORTUNITY
    risk_sensitive = (
        work["factor_market"]
        + work["factor_age"]
        + work["factor_production"]
        + work["factor_scarcity"]
        + work["factor_role"]
    )
    composite = (risk_sensitive * risk) + (work["factor_opportunity"] * opportunity_risk)
    composite = composite + _in_season_production_adjustment(work, market, composite, risk)
    work["score"] = composite.clip(lower=0).round().astype(int)
    work["age_penalty"] = (age_curve - market).round().astype(int)
    work["news_factor"] = 0.0
    work["dynasty_score"] = work["score"]
    work["value_score"] = work["score"]
    return work


def _compose_and_scrub_public_score(df: pd.DataFrame) -> pd.DataFrame:
    """compose_composite_score(), without introducing the diagnostic
    factor_*/opportunity_signal_confidence/opportunity_fallback breakdown
    columns into a frame that did not already carry them.

    The public-player snapshot contract (see
    ``public_player_snapshot.FORBIDDEN_SNAPSHOT_OUTPUT_COLUMNS``) forbids
    those columns from ever appearing in this hydration path's output —
    compose_composite_score() always (re)creates them as a side effect of
    recomposing "score", so a cheap risk-only refresh here must not let that
    leak a schema change into the persisted/snapshotted public frame.
    """

    original_columns = set(df.columns)
    composed = compose_composite_score(df)
    introduced_forbidden = [
        column
        for column in public_player_snapshot.FORBIDDEN_SNAPSHOT_OUTPUT_COLUMNS
        if column in composed.columns and column not in original_columns
    ]
    if introduced_forbidden:
        composed = composed.drop(columns=introduced_forbidden)
    return composed


def apply_local_structured_valuation(df: pd.DataFrame) -> pd.DataFrame:
    """Role + opportunity + injury + composite score without provider calls.

    Decision: do not call ``apply_valuation_model`` here — that path fetches
    FantasyCalc via ``_prepare_fantasycalc_values``. Reuse the extracted local
    stages against already-loaded market/age/production/scarcity columns.
    """

    if df is None or df.empty:
        return df
    with player_hydrate_stages.stage("role_and_opportunity", kind="cpu"):
        work = apply_role_and_opportunity(df)
    with player_hydrate_stages.stage("injury_risk_fields", kind="cpu"):
        work = apply_injury_risk_fields(work)
    with player_hydrate_stages.stage("compose_composite_score", kind="cpu"):
        return compose_composite_score(work)


def apply_valuation_model(df: pd.DataFrame) -> pd.DataFrame:
    if df.empty:
        return df

    fc = _prepare_fantasycalc_values()
    df = _apply_market_valuation_context(df, fc)
    df = apply_role_and_opportunity(df)
    production_df = production_usage_frame(df)
    for column in production_df.columns:
        df[column] = production_df[column]
    df = apply_injury_risk_fields(df)
    df = compose_composite_score(df)
    if "news_factor" not in df.columns:
        df["news_factor"] = 0.0
    df["valuation_blend"] = (
        df["valuation_blend"].astype(str) + " + production/usage + depth opportunity"
    )
    df["effective_market_linkage"] = effective_market_linkage_series(df)

    # Stamp provenance on the main build path too (previously only the
    # structured-refresh paths did, leaving authority NULL on every row).
    has_provider = pd.to_numeric(df["fantasycalc_value"], errors="coerce").fillna(0).gt(0)
    df[STATUS_COLUMN] = MODEL_DERIVED
    df.loc[has_provider, STATUS_COLUMN] = PROVIDER_BACKED
    df[SOURCE_COLUMN] = "canonical_model"
    df.loc[has_provider, SOURCE_COLUMN] = "fantasycalc_plus_canonical_model"
    df[AUTHORITATIVE_COLUMN] = True
    df[TRADE_ELIGIBLE_COLUMN] = True
    # No current evidence of an NFL career and no market print: kept as a row (never
    # deleted) but explicitly unmodeled, never valued from popularity.
    no_evidence = df["lifecycle_state"].eq(player_universe.RETIRED_OR_UNKNOWN) & ~has_provider
    if no_evidence.any():
        df.loc[no_evidence, STATUS_COLUMN] = RECONCILED_UNMODELED
        df = annotate_valuation_authority(df)

    cleanup_cols = ["search_rank_num", "name_key", "position_key", "fc_key", "fantasycalc_score"]
    return df.drop(columns=[col for col in cleanup_cols if col in df.columns])


def _read_cached_json_mapping(path: str) -> dict[str, Any]:
    """Read an existing local cache without refresh or provider fallback."""

    try:
        with open(path, "r", encoding="utf-8") as handle:
            payload = json.load(handle)
        return payload if isinstance(payload, dict) else {}
    except (OSError, ValueError, TypeError):
        return {}


def _fingerprint_stat(path: str):
    """os.stat for cache-key fingerprints. A seam so the test suite can hold the shared repo data/ files steady."""
    return os.stat(path)


def reconciled_valuation_cache_versions() -> tuple:
    """(path, mtime_ns, size) for each disk cache
    hydrate_reconciled_valuations_from_cache reads, so a caller caching its
    output can key on the exact input versions (a refreshed file is a
    different key, never a stale hit)."""

    paths = (
        FANTASYCALC_CACHE_PATH,
        sleeper_module.PLAYER_STATS_CACHE_TEMPLATE.format(season=sleeper_module.default_player_stats_season()),
        sleeper_module.PLAYER_STATS_CACHE_TEMPLATE.format(season=sleeper_module.prior_player_stats_season()),
    )
    versions = []
    for path in paths:
        try:
            stat = _fingerprint_stat(path)
            versions.append((path, stat.st_mtime_ns, stat.st_size))
        except OSError:
            versions.append((path, None, None))
    return tuple(versions)


def hydrate_reconciled_valuations_from_cache(
    reference_frame: pd.DataFrame,
    candidates: pd.DataFrame,
) -> pd.DataFrame:
    """Run newly reconciled identities through canonical local valuation stages.

    This path is disk-only: provider market and season inputs are read directly
    from their existing cache artifacts. Existing modeled rows supply market/VORP
    calibration and are never rewritten.
    """

    if candidates is None or candidates.empty:
        return candidates
    try:
        cached_fc = pd.read_csv(FANTASYCALC_CACHE_PATH)
    except (OSError, ValueError, pd.errors.ParserError):
        cached_fc = pd.DataFrame()
    fc = _normalize_fantasycalc_values(cached_fc)
    current_path = sleeper_module.PLAYER_STATS_CACHE_TEMPLATE.format(
        season=sleeper_module.default_player_stats_season()
    )
    prior_path = sleeper_module.PLAYER_STATS_CACHE_TEMPLATE.format(
        season=sleeper_module.prior_player_stats_season()
    )
    current_stats = _read_cached_json_mapping(current_path)
    prior_stats = _read_cached_json_mapping(prior_path)
    candidate_keys = (
        candidates["name"].map(_normalize_name)
        + "|"
        + candidates["position"].astype(str).str.upper()
    )
    provider_keys = set(fc.get("fc_key", pd.Series(dtype=str)).astype(str))
    player_ids = candidates["player_id"].fillna("").astype(str)
    provider_ids = set(fc.get("fc_sleeper_id", pd.Series(dtype=str)).astype(str)) - {""}
    provider_supported = candidate_keys.isin(provider_keys) | player_ids.isin(provider_ids)
    model_supported = player_ids.isin(set(current_stats) | set(prior_stats))
    locally_supported = provider_supported | model_supported
    # Rank-only identities are not enough to promote an actionable value here.
    if not locally_supported.any():
        return candidates
    unsupported = candidates.loc[~locally_supported].copy()
    work = candidates.loc[locally_supported].copy()
    original_index = work.index.copy()
    work = attach_player_stats(
        work,
        current_stats,
        prior_stats=prior_stats,
    )
    work = _apply_market_valuation_context(work, fc, reference_frame=reference_frame)

    has_provider = pd.to_numeric(work.get("fantasycalc_value"), errors="coerce").fillna(0).gt(0)
    work_ids = work["player_id"].fillna("").astype(str)
    has_model_evidence = work_ids.isin(set(current_stats) | set(prior_stats))
    sufficient = has_provider | has_model_evidence

    work = apply_role_and_opportunity(work)
    production_df = production_usage_frame(work)
    for column in production_df.columns:
        work[column] = production_df[column]
    work = apply_injury_risk_fields(work)
    work = compose_composite_score(work)
    if "news_factor" not in work.columns:
        work["news_factor"] = 0.0
    work["valuation_blend"] = (
        work["valuation_blend"].astype(str) + " + production/usage + depth opportunity"
    )
    work["effective_market_linkage"] = effective_market_linkage_series(work)
    work[STATUS_COLUMN] = MODEL_DERIVED
    work.loc[has_provider, STATUS_COLUMN] = PROVIDER_BACKED
    work[SOURCE_COLUMN] = "canonical_model"
    work.loc[has_provider, SOURCE_COLUMN] = "fantasycalc_plus_canonical_model"
    work[AUTHORITATIVE_COLUMN] = sufficient
    work[TRADE_ELIGIBLE_COLUMN] = sufficient

    work.index = original_index
    return pd.concat([unsupported, work], axis=0, sort=False).sort_index(kind="stable")


def normalize_player_record(
    pid: str,
    p: Dict[str, Any],
    *,
    position_override: str | None = None,
    as_of: date | None = None,
) -> Dict[str, Any]:
    name = p.get("full_name") or p.get("name") or ""
    position = (position_override or p.get("position") or "").upper()
    if position == "PK":
        position = "K"
    team = p.get("team") or ""
    age = p.get("age")
    status_raw = str(p.get("status") or "").strip()
    status = status_raw.lower()
    years_exp = p.get("years_exp")
    news_updated = p.get("news_updated")
    depth_chart_position = p.get("depth_chart_position") or ""
    depth_chart_order = p.get("depth_chart_order")
    hashtag = p.get("hashtag") or ""
    team_abbr = p.get("team_abbr") or ""
    injury_status = p.get("injury_status") or p.get("injury_notes") or ""

    try:
        age = float(age) if age is not None else None
    except Exception:
        age = None
    # Sleeper's ``age`` is frozen for non-active records; the birth date is not.
    birth_date = p.get("birth_date") or ""
    age = player_universe.resolve_age(birth_date, age, as_of=as_of)

    fantasy_positions = FANTASY_POSITIONS

    if position not in fantasy_positions:
        base_value = 0
    else:
        base_value = rank_to_value(p.get("search_rank"))
        if position == "K":
            try:
                rank = int(float(p.get("search_rank")))
            except Exception:
                rank = None
            if rank is not None and rank > 0 and rank < UNRANKED_SEARCH_RANK:
                if rank <= 40:
                    base_value = max(base_value, 3200)
                elif rank <= 80:
                    base_value = max(base_value, 2600)
                elif rank <= 120:
                    base_value = max(base_value, 2100)
                elif rank <= 180:
                    base_value = max(base_value, 1600)
                elif rank <= 260:
                    base_value = max(base_value, 1200)
                elif rank <= 360:
                    base_value = max(base_value, 900)
                elif rank <= 500:
                    base_value = max(base_value, 600)
                elif rank <= 700:
                    base_value = max(base_value, 400)
                elif rank <= 900:
                    base_value = max(base_value, 250)
                else:
                    base_value = max(base_value, 150)

    return {
        "player_id": pid,
        "name": name,
        "position": position,
        "team": team,
        "age": age,
        "birth_date": birth_date,
        "value": base_value,
        "search_rank": p.get("search_rank"),
        "active": p.get("active"),
        "status": status_raw,
        "years_exp": years_exp,
        "news_updated": news_updated,
        "depth_chart_position": depth_chart_position,
        "depth_chart_order": depth_chart_order,
        "hashtag": hashtag,
        "team_abbr": team_abbr,
        "injury_status": injury_status,
        # Context for modules.trade_grade's injury-duration estimate. Sleeper
        # never fills injury_start_date, so body part and notes are the only
        # duration evidence it gives.
        "injury_body_part": p.get("injury_body_part") or "",
        "injury_notes": p.get("injury_notes") or "",
        "sport": p.get("sport") or "",
        "fantasy_positions": "|".join(str(pos).upper() for pos in (p.get("fantasy_positions") or []) if pos),
    }


@runtime_trace.traced("player_metadata_construction", phase="loading_data")
def build_players_table(db_path: str, refresh: bool = False) -> pd.DataFrame:
    """
    Fetch all players from Sleeper, engineer dynasty metrics, save to SQLite,
    and return a DataFrame of active fantasy players.[web:4]
    """
    sleeper_started = time.perf_counter()
    players = get_players(refresh=refresh)
    performance.record_timing(
        "public_player_sleeper_json_parse",
        (time.perf_counter() - sleeper_started) * 1000,
        category="data",
    )
    normalization_started = time.perf_counter()
    records = []
    # Market positions for players Sleeper does not position as a fantasy position
    # (Travis Hunter: Sleeper DB, FantasyCalc WR) so they are admitted and valued.
    market_positions = _fantasycalc_position_overrides(_prepare_fantasycalc_values())
    for pid, p in players.items():
        override = None
        if str(p.get("position") or "").upper() not in FANTASY_POSITIONS:
            override = market_positions.get(str(pid))
        rec = normalize_player_record(pid, p, position_override=override)
        if not rec["name"]:
            continue
        if rec["position"] not in FANTASY_POSITIONS:
            continue
        records.append(rec)

    df = pd.DataFrame.from_records(records)
    performance.record_timing(
        "public_player_record_normalization",
        (time.perf_counter() - normalization_started) * 1000,
        category="data",
    )
    if df.empty:
        return empty_players_table()

    eligibility_started = time.perf_counter()
    df = filter_current_fantasy_players(df, surface="public_player_build")
    performance.record_timing(
        "public_player_eligibility",
        (time.perf_counter() - eligibility_started) * 1000,
        category="data",
    )
    if df.empty:
        return empty_players_table()

    df["status"] = df["status"].astype(object)
    df["years_exp"] = df["years_exp"].astype(object)
    df["news_updated"] = df["news_updated"].astype(object)
    df["depth_chart_position"] = df["depth_chart_position"].astype(object)
    df["depth_chart_order"] = df["depth_chart_order"].astype(object)
    df["hashtag"] = df["hashtag"].astype(object)
    df["team_abbr"] = df["team_abbr"].astype(object)
    df["injury_status"] = df["injury_status"].astype(object)

    copy_started = time.perf_counter()
    df = ensure_identity_columns(df)
    performance.record_timing(
        "public_player_identity_copy",
        (time.perf_counter() - copy_started) * 1000,
        category="data",
    )
    # Attach current + prior season usage before valuation. Prior is fail-neutral.
    stats_started = time.perf_counter()
    player_stats = get_season_player_stats()
    prior_stats = get_prior_season_player_stats()
    performance.record_timing(
        "public_player_stats_json_parse",
        (time.perf_counter() - stats_started) * 1000,
        category="data",
    )
    merge_started = time.perf_counter()
    df = attach_player_stats(df, player_stats, prior_stats=prior_stats)
    performance.record_timing(
        "public_player_stats_merge",
        (time.perf_counter() - merge_started) * 1000,
        category="data",
    )
    valuation_started = time.perf_counter()
    df = apply_valuation_model(df)
    performance.record_timing(
        "public_player_value_normalization_and_merge",
        (time.perf_counter() - valuation_started) * 1000,
        category="data",
    )

    os.makedirs(os.path.dirname(db_path), exist_ok=True)
    # Persist the universe a load would reconcile to anyway. Otherwise every
    # load after this write finds the "current but filtered out" identities
    # missing and rewrites players.db again (_persist_reconciled_player_universe),
    # so each refresh cycle rewrote the file twice and a later build always
    # differed from what was on disk.
    persisted, stored_form = _persistable_players_frame(df, players)
    if _persisted_players_are_identical(db_path, stored_form):
        # A rewrite would change the file's size/mtime, which is part of the
        # public-player fingerprint, and so rebuild every derived frame for
        # content that did not change. Re-stamp the sidecar only.
        _stamp_player_universe_sidecar(db_path)
        return ensure_identity_columns(df)
    conn = sqlite3.connect(db_path)
    persisted.to_sql("players", conn, if_exists="replace", index=False)
    _write_player_universe_cache_metadata(conn, db_path=db_path)
    conn.close()

    return ensure_identity_columns(df)


def _sqlite_round_trip(frame: pd.DataFrame) -> pd.DataFrame:
    probe = sqlite3.connect(":memory:")
    try:
        frame.to_sql("players", probe, if_exists="replace", index=False)
        return pd.read_sql_query("SELECT * FROM players", probe)
    finally:
        probe.close()


def _persistable_players_frame(
    df: pd.DataFrame,
    players: Any,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """(frame to write, what reading it back from SQLite yields).

    The frame to write is ``df`` plus the reconciled unmodeled rows that
    ``reconcile_current_player_universe`` would add on the first load.
    """

    try:
        from modules.structured_player_refresh import reconcile_current_player_universe

        reconciled = reconcile_current_player_universe(_sqlite_round_trip(df), players)
        return reconciled, _sqlite_round_trip(reconciled)
    except Exception:
        return df, _sqlite_round_trip(df)


def _persisted_players_are_identical(db_path: str, stored_form: pd.DataFrame) -> bool:
    """True when ``db_path`` already holds exactly ``stored_form`` (the frame as
    read back from SQLite) and the current metadata."""

    if not os.path.exists(db_path):
        return False
    try:
        with sqlite3.connect(db_path) as existing_conn:
            existing = pd.read_sql_query("SELECT * FROM players", existing_conn)
            stored_meta = _read_player_universe_metadata_row(db_path)
        expected_meta = _player_universe_metadata_payload()
        if any(stored_meta.get(key) != str(value or "") for key, value in expected_meta.items()):
            return False
        return bool(list(existing.columns) == list(stored_form.columns) and existing.equals(stored_form))
    except Exception:
        return False


def _public_result(frame):
    # The persisted engine table can contain internal factor/fallback columns.
    # They are excluded at the public boundary, matching snapshot output policy.
    return ensure_identity_columns(frame.drop(columns=list(public_player_snapshot.FORBIDDEN_SNAPSHOT_OUTPUT_COLUMNS), errors="ignore"))


def _load_players_without_snapshot(db_path: str) -> pd.DataFrame:
    if not os.path.exists(db_path):
        return _public_result(build_players_table(db_path))

    sqlite_started = time.perf_counter()
    with player_hydrate_stages.stage("sqlite_query", kind="disk"):
        conn = sqlite3.connect(db_path)
        try:
            df = pd.read_sql_query("SELECT * FROM players", conn)
        finally:
            conn.close()
    performance.record_timing(
        "public_player_sqlite_query",
        (time.perf_counter() - sqlite_started) * 1000,
        category="data",
    )

    if df.empty:
        return _public_result(build_players_table(db_path, refresh=True))

    required_meta = [
        "status",
        "years_exp",
        "news_updated",
        "depth_chart_position",
        "depth_chart_order",
        "hashtag",
        "team_abbr",
        "injury_status",
        "fantasycalc_value",
        "market_score",
        "age_curve_score",
        "scarcity_score",
        "role_score",
        "depth_chart_slot",
        "projected_starter",
        "opportunity_label",
        "opportunity_score",
        "opportunity_confidence",
        "opportunity_source_flags",
        "opportunity_explanation",
        "snap_share",
        "rush_share",
        "target_share",
        "route_participation",
        "opportunity_share",
        "workload_trend",
        "injury_risk_score",
        "risk_multiplier",
        "valuation_blend",
    ]
    if any(col not in df.columns for col in required_meta):
        return _public_result(build_players_table(db_path, refresh=True))

    if "position" not in df.columns:
        return _public_result(build_players_table(db_path, refresh=True))

    for col in required_meta:
        if col not in df.columns:
            df[col] = None

    stats_started = time.perf_counter()
    with player_hydrate_stages.stage("stats_json_parse", kind="disk"):
        player_stats = get_season_player_stats()
        prior_stats = get_prior_season_player_stats()
    performance.record_timing(
        "public_player_stats_json_parse",
        (time.perf_counter() - stats_started) * 1000,
        category="data",
    )
    merge_started = time.perf_counter()
    with player_hydrate_stages.stage("stats_merge", kind="cpu"):
        df = attach_player_stats(df, player_stats, prior_stats=prior_stats)
    performance.record_timing(
        "public_player_stats_merge",
        (time.perf_counter() - merge_started) * 1000,
        category="data",
    )

    normalization_started = time.perf_counter()
    with player_hydrate_stages.stage("injury_normalization", kind="cpu"):
        # Recompute every injury/risk-derived column canonically (this used to
        # refresh injury_level/injury_risk_score/injury_multiplier/risk_multiplier
        # via ad hoc per-row applies, leave non_injury_risk_multiplier stale, and
        # rebuild "score" by dividing out the *old* risk_multiplier and
        # reapplying the *new* one uniformly across the whole composite. That
        # is only correct when risk_multiplier == non_injury_risk_multiplier
        # (a healthy player) — compose_composite_score() applies risk_multiplier
        # to the market/age/production/scarcity factors but
        # non_injury_risk_multiplier (which excludes the injury component) to
        # the role/opportunity factors, so whenever an injury actually changes
        # — exactly what this refresh exists for — the old ratio silently
        # mis-weighted the role/opportunity portion of the score. Recomputing
        # the risk fields canonically and recomposing from the existing
        # sub-scores is both simpler and provably consistent with the full
        # apply_valuation_model path.
        df = apply_injury_risk_fields(df)
        if {"market_score", "age_curve_score", "scarcity_score", "role_score"}.issubset(df.columns):
            df = _compose_and_scrub_public_score(df)

        for col in ["dynasty_score", "value_score", "news_factor"]:
            if col not in df.columns:
                if col == "news_factor":
                    df[col] = 0.0
                else:
                    df[col] = df.get("score", 0)

    performance.record_timing(
        "public_player_normalization",
        (time.perf_counter() - normalization_started) * 1000,
        category="data",
    )
    eligibility_started = time.perf_counter()
    with player_hydrate_stages.stage("eligibility_annotation", kind="cpu"):
        df = annotate_player_eligibility(df)
    performance.record_timing(
        "public_player_eligibility",
        (time.perf_counter() - eligibility_started) * 1000,
        category="data",
    )

    kicker_is_stale = False
    if "position" in df.columns and "search_rank" in df.columns:
        kicker_mask = df["position"].astype(str).str.upper() == "K"
        kicker_ranks = pd.to_numeric(df.loc[kicker_mask, "search_rank"], errors="coerce")
        kicker_valid = kicker_mask & kicker_ranks.lt(UNRANKED_SEARCH_RANK)
        if "lifecycle_state" in df.columns:
            # The player universe deliberately zeroes value for names that are
            # not rankable (retired_or_unknown, inactive, ...) while leaving a
            # stale search_rank on them. Only a kicker the universe says can
            # carry value counts as evidence of a stale kicker valuation;
            # otherwise every load rebuilds the whole table from scratch.
            kicker_valid &= player_universe.is_rankable(df["lifecycle_state"]).astype(bool)
        if kicker_valid.any():
            kicker_is_stale = (df.loc[kicker_valid, "value"].fillna(0) == 0).any()

    if (
        "search_rank" not in df.columns
        or df["dynasty_score"].max() <= 100
        or "K" not in df["position"].astype(str).str.upper().unique()
        or kicker_is_stale
    ):
        return _public_result(build_players_table(db_path, refresh=True))

    return _public_result(df)


def _refresh_risk_adjusted_scores(df: pd.DataFrame) -> pd.DataFrame:
    """Recompose "score" from existing sub-scores plus the frame's current
    risk_multiplier/non_injury_risk_multiplier (already refreshed onto ``df``
    by the snapshot merge).

    Previously this divided the stored score by an *old* risk_multiplier and
    reapplied the *new* one uniformly. That is only exact when
    risk_multiplier == non_injury_risk_multiplier (a healthy player) —
    compose_composite_score() applies risk_multiplier to the market/age/
    production/scarcity factors but non_injury_risk_multiplier (which
    excludes the injury component) to the role/opportunity factors. Whenever
    an injury actually changed between snapshots — exactly the case this
    refresh exists for — the old ratio silently mis-weighted the
    role/opportunity portion of the score. Recomposing directly from the
    canonical formula is both simpler and provably consistent with the full
    apply_valuation_model path.
    """

    refreshed = df.copy()
    if {"market_score", "age_curve_score", "scarcity_score", "role_score"}.issubset(refreshed.columns):
        refreshed = _compose_and_scrub_public_score(refreshed)
    for column in ("dynasty_score", "value_score", "news_factor"):
        if column not in refreshed.columns:
            refreshed[column] = 0.0 if column == "news_factor" else refreshed.get("score", 0)
    return refreshed


def _load_snapshot_base_frame(db_path: str) -> pd.DataFrame | None:
    if not os.path.exists(db_path):
        return None
    started = time.perf_counter()
    try:
        conn = sqlite3.connect(db_path)
        try:
            frame = pd.read_sql_query("SELECT * FROM players", conn)
        finally:
            conn.close()
    except Exception:
        return None
    performance.record_timing(
        "public_player_snapshot_sqlite_query",
        (time.perf_counter() - started) * 1000,
        category="data",
    )
    return frame if not frame.empty and "player_id" in frame.columns else None


def _load_players_from_snapshot(
    db_path: str,
    source_fingerprint: tuple[tuple[str, bool, int, int], ...],
) -> pd.DataFrame | None:
    started = time.perf_counter()
    with player_hydrate_stages.stage("snapshot_pickle_decode", kind="disk"):
        snapshot = public_player_snapshot.load_public_player_snapshot(
            db_path,
            source_fingerprint=source_fingerprint,
        )
    if snapshot is None:
        return None
    with player_hydrate_stages.stage("snapshot_sqlite_base", kind="disk"):
        base = _load_snapshot_base_frame(db_path)
    if base is None:
        public_player_snapshot.invalidate_public_player_snapshot(db_path)
        return None
    base_player_ids = base["player_id"].fillna("").astype(str).reset_index(drop=True)
    snapshot_player_ids = (
        snapshot.frame["player_id"].fillna("").astype(str).reset_index(drop=True)
    )
    if not base_player_ids.equals(snapshot_player_ids):
        public_player_snapshot.invalidate_public_player_snapshot(db_path)
        return None
    with player_hydrate_stages.stage("snapshot_merge", kind="cpu"):
        hydrated = base.copy()
        for column in snapshot.frame.columns:
            if column != "player_id":
                hydrated[column] = snapshot.frame[column].reset_index(drop=True)
        hydrated = _refresh_risk_adjusted_scores(hydrated)
    with player_hydrate_stages.stage("eligibility_annotation", kind="cpu"):
        hydrated = annotate_player_eligibility(hydrated)
    with player_hydrate_stages.stage("identity_columns", kind="cpu"):
        hydrated = ensure_identity_columns(hydrated)
    if (
        not snapshot.output_columns
        or any(column not in hydrated.columns for column in snapshot.output_columns)
    ):
        public_player_snapshot.invalidate_public_player_snapshot(db_path)
        return None
    hydrated = hydrated.loc[:, list(snapshot.output_columns)]
    performance.record_timing(
        "public_player_snapshot_load",
        (time.perf_counter() - started) * 1000,
        category="data",
    )
    return hydrated


def _save_players_snapshot(
    db_path: str,
    hydrated: pd.DataFrame,
    source_fingerprint: tuple[tuple[str, bool, int, int], ...],
) -> None:
    started = time.perf_counter()
    try:
        hydration_columns = [
            column
            for column in PUBLIC_PLAYER_SNAPSHOT_HYDRATION_COLUMNS
            if column in hydrated.columns
        ]
        snapshot = public_player_snapshot.build_public_player_snapshot(
            hydrated,
            hydration_columns=hydration_columns,
        )
        metadata = public_player_snapshot.save_public_player_snapshot(
            db_path,
            snapshot,
            source_fingerprint=source_fingerprint,
            output_columns=hydrated.columns,
        )
        performance.record_timing(
            "public_player_snapshot_build",
            (time.perf_counter() - started) * 1000,
            category="data",
            result_size=int(metadata.get("row_count") or 0),
        )
    except Exception:
        public_player_snapshot.invalidate_public_player_snapshot(db_path)


def _snapshot_frame_without_refresh_extras(
    patched: pd.DataFrame,
    schema: pd.DataFrame,
) -> pd.DataFrame:
    """Persist the pre-refresh public schema so snapshot output_columns stay stable."""

    columns = [column for column in schema.columns if column in patched.columns]
    return patched.loc[:, columns]


def _persist_reconciled_player_universe(
    db_path: str,
    before: pd.DataFrame,
    after: pd.DataFrame,
) -> bool:
    """Persist derived-cache membership only when structured authority changed it."""

    if (
        before is None
        or after is None
        or "player_id" not in before.columns
        or "player_id" not in after.columns
    ):
        return False
    before_ids = frozenset(before["player_id"].fillna("").astype(str))
    after_ids = frozenset(after["player_id"].fillna("").astype(str))
    if before_ids == after_ids:
        # Identity membership is unchanged; do not rewrite SQLite (that would
        # change DB mtime and bust the in-process Streamlit cache key). Stamp
        # the sidecar so a valid runtime copy still counts as current.
        _stamp_player_universe_sidecar(db_path)
        return False
    try:
        os.makedirs(os.path.dirname(db_path) or ".", exist_ok=True)
        with sqlite3.connect(db_path) as connection:
            after.to_sql("players", connection, if_exists="replace", index=False)
            _write_player_universe_cache_metadata(connection, db_path=db_path)
        public_player_snapshot.invalidate_public_player_snapshot(db_path)
        return True
    except Exception:
        return False


def _player_universe_sidecar_path(db_path: str) -> str:
    root, _ext = os.path.splitext(db_path)
    return f"{root}{PLAYER_UNIVERSE_SIDECAR_SUFFIX}"


def _public_file_content_digest(path: str) -> str:
    """SHA-256 prefix of file bytes. Memoized by path/size/mtime to avoid repeat I/O."""

    try:
        stat = os.stat(path)
    except OSError:
        return "0"
    size = int(stat.st_size)
    mtime_ns = int(stat.st_mtime_ns)
    memo_key = (os.path.abspath(path), size, mtime_ns)
    cached = _FILE_CONTENT_DIGEST_MEMO.get(memo_key)
    if cached is not None:
        return cached
    digest = hashlib.sha256()
    try:
        with open(path, "rb") as handle:
            while True:
                chunk = handle.read(1024 * 1024)
                if not chunk:
                    break
                digest.update(chunk)
    except OSError:
        return "0"
    token = digest.hexdigest()[:16]
    _FILE_CONTENT_DIGEST_MEMO[memo_key] = token
    if len(_FILE_CONTENT_DIGEST_MEMO) > 24:
        oldest = next(iter(_FILE_CONTENT_DIGEST_MEMO))
        if oldest != memo_key:
            _FILE_CONTENT_DIGEST_MEMO.pop(oldest, None)
    return token


def _public_file_currency_token(path: str) -> str:
    exists, size, _mtime_ns = _public_file_fingerprint(path)
    if not exists:
        return "0:0:0"
    return f"1:{size}:{_public_file_content_digest(path)}"


def _public_file_legacy_mtime_token(path: str) -> str:
    exists, size, mtime_ns = _public_file_fingerprint(path)
    return f"{int(exists)}:{size}:{mtime_ns}"


def _player_universe_input_paths() -> tuple[tuple[str, str], ...]:
    stats_path = sleeper_module.PLAYER_STATS_CACHE_TEMPLATE.format(
        season=sleeper_module.default_player_stats_season()
    )
    return (
        ("sleeper_metadata", sleeper_module.PLAYERS_CACHE_PATH),
        ("fantasycalc", FANTASYCALC_CACHE_PATH),
        ("season_stats", stats_path),
    )


def _sleeper_universe_cache_key() -> str:
    return _public_file_currency_token(sleeper_module.PLAYERS_CACHE_PATH)


def _player_universe_input_cache_key() -> str:
    """Digest non-SQLite canonical inputs by content, not mtime.

    Render copies the prepared image onto a new filesystem and changes
    ``st_mtime_ns`` even when bytes are identical. Mtime keys then force
    ``sqlite_reconcile`` on every cold process.
    """

    digest_started = time.perf_counter()
    payload = tuple(
        (name, _public_file_currency_token(path))
        for name, path in _player_universe_input_paths()
    )
    performance.record_timing(
        "public_player_canonical_input_digest",
        (time.perf_counter() - digest_started) * 1000,
        category="data",
    )
    return hashlib.sha256(repr(payload).encode("utf-8")).hexdigest()


def _player_universe_legacy_input_cache_key() -> str:
    payload = tuple(
        (name, *_public_file_fingerprint(path))
        for name, path in _player_universe_input_paths()
    )
    return hashlib.sha256(repr(payload).encode("utf-8")).hexdigest()


def _player_universe_metadata_payload() -> dict[str, str]:
    return {
        "eligibility_contract": PLAYER_ELIGIBILITY_CONTRACT_VERSION,
        "sleeper_universe": _sleeper_universe_cache_key(),
        "canonical_inputs": _player_universe_input_cache_key(),
        "valuation_authority": VALUATION_AUTHORITY_CONTRACT_VERSION,
    }


def _stamp_player_universe_sidecar(db_path: str) -> None:
    if not db_path:
        return
    try:
        sidecar = _player_universe_sidecar_path(db_path)
        parent = os.path.dirname(sidecar)
        if parent:
            os.makedirs(parent, exist_ok=True)
        tmp_path = f"{sidecar}.tmp"
        with open(tmp_path, "w", encoding="utf-8") as handle:
            json.dump(_player_universe_metadata_payload(), handle, sort_keys=True)
        os.replace(tmp_path, sidecar)
    except OSError:
        return


def _write_player_universe_cache_metadata(
    connection: sqlite3.Connection,
    db_path: str = "",
) -> None:
    metadata = pd.DataFrame([_player_universe_metadata_payload()])
    metadata.to_sql(
        PLAYER_CACHE_METADATA_TABLE,
        connection,
        if_exists="replace",
        index=False,
    )
    if db_path:
        _stamp_player_universe_sidecar(db_path)


def _read_player_universe_sqlite_metadata_row(db_path: str) -> dict[str, str]:
    try:
        with sqlite3.connect(db_path) as connection:
            metadata = pd.read_sql_query(
                f"SELECT * FROM {PLAYER_CACHE_METADATA_TABLE} LIMIT 1",
                connection,
            )
        if not metadata.empty:
            raw = metadata.iloc[0].to_dict()
            return {str(key): str(value or "") for key, value in raw.items()}
    except Exception:
        pass
    return {}


def _read_player_universe_sidecar_row(db_path: str) -> dict[str, str]:
    sidecar = _player_universe_sidecar_path(db_path)
    try:
        with open(sidecar, encoding="utf-8") as handle:
            payload = json.load(handle)
    except (OSError, ValueError, TypeError):
        return {}
    if not isinstance(payload, dict):
        return {}
    return {str(key): str(value or "") for key, value in payload.items()}


def _read_player_universe_metadata_row(db_path: str) -> dict[str, str]:
    return _read_player_universe_sqlite_metadata_row(db_path) or _read_player_universe_sidecar_row(db_path)


def _stored_token_matches(stored: str, current: str, legacy: str) -> bool:
    return bool(stored) and stored in {current, legacy}


def _player_universe_cache_currency_report(db_path: str) -> dict[str, Any]:
    check_started = time.perf_counter()
    report: dict[str, Any] = {
        "current": False,
        "reason": "missing_db",
        "source": "",
    }
    if not os.path.exists(db_path):
        report["elapsed_ms"] = (time.perf_counter() - check_started) * 1000
        return report
    # Two stamps can exist: the row inside SQLite and the sidecar JSON.
    # ``_persist_reconciled_player_universe`` deliberately leaves SQLite
    # untouched (no mtime bump) when reconciliation did not change membership
    # and only refreshes the sidecar, so the SQLite row alone goes stale as
    # soon as a non-membership input (e.g. the hourly injury sync rewriting
    # sleeper_players.json) changes. The most recently written stamp is
    # authoritative: the sidecar when it is at least as new as the database
    # file, otherwise the row inside SQLite (e.g. a rebuild that rewrote it).
    sqlite_row = _read_player_universe_sqlite_metadata_row(db_path)
    sidecar_row = _read_player_universe_sidecar_row(db_path)
    try:
        sidecar_is_newer = os.stat(_player_universe_sidecar_path(db_path)).st_mtime_ns >= os.stat(
            db_path
        ).st_mtime_ns
    except OSError:
        sidecar_is_newer = False
    ordered = (sidecar_row, sqlite_row) if sidecar_is_newer else (sqlite_row, sidecar_row)
    rows = [row for row in ordered[:1] if row] or [row for row in ordered[1:] if row]
    if not rows:
        report["reason"] = "missing_metadata"
        report["elapsed_ms"] = (time.perf_counter() - check_started) * 1000
        return report
    expected = _player_universe_metadata_payload()
    sleeper_legacy = _public_file_legacy_mtime_token(sleeper_module.PLAYERS_CACHE_PATH)
    inputs_legacy = _player_universe_legacy_input_cache_key()
    def _mismatch(row: dict[str, str]) -> str:
        valuation_stored = str(row.get("valuation_authority") or "")
        if str(row.get("eligibility_contract") or "") != expected["eligibility_contract"]:
            return "eligibility_contract_mismatch"
        if valuation_stored and valuation_stored != expected["valuation_authority"]:
            return "valuation_authority_mismatch"
        if not _stored_token_matches(
            str(row.get("sleeper_universe") or ""),
            expected["sleeper_universe"],
            sleeper_legacy,
        ):
            return "sleeper_universe_mismatch"
        if not _stored_token_matches(
            str(row.get("canonical_inputs") or ""),
            expected["canonical_inputs"],
            inputs_legacy,
        ):
            return "canonical_inputs_mismatch"
        return ""

    reason = _mismatch(rows[0])
    report["reason"] = reason or "validated"
    if not reason:
        report["current"] = True
        report["source"] = "sqlite_or_sidecar"
        # The sidecar was re-stamped for new inputs without rewriting SQLite, so
        # the persisted rows still hold the previous structured state (team,
        # status, injury, eligibility, ...). Membership is current; field
        # values are not, so raw SQLite rows must not be served as-is.
        report["requires_structured_refresh"] = bool(
            sqlite_row and rows[0] is sidecar_row and _mismatch(sqlite_row)
        )
    report["elapsed_ms"] = (time.perf_counter() - check_started) * 1000
    performance.record_timing(
        "public_player_metadata_validation",
        float(report["elapsed_ms"]),
        category="data",
    )
    return report


def _player_universe_cache_is_current(db_path: str) -> bool:
    return bool(_player_universe_cache_currency_report(db_path).get("current"))


def _annotate_player_load_path(frame: pd.DataFrame, load_path: str, **extra: Any) -> pd.DataFrame:
    frame.attrs["public_player_load_path"] = load_path
    for key, value in extra.items():
        frame.attrs[key] = value
    return frame


def _load_players_uncached(db_path: str) -> pd.DataFrame:
    from modules.structured_player_refresh import refresh_structured_player_state_from_disk

    fingerprint_started = time.perf_counter()
    with player_hydrate_stages.stage("source_fingerprint", kind="disk"):
        source_fingerprint = public_player_source_fingerprint(db_path)
    performance.record_timing(
        "public_player_source_fingerprint",
        (time.perf_counter() - fingerprint_started) * 1000,
        category="data",
    )
    with player_hydrate_stages.stage("metadata_validation", kind="cpu"):
        currency = _player_universe_cache_currency_report(db_path)
    reconcile_universe = not bool(currency.get("current"))
    required = {
        "player_id",
        "is_current_fantasy_eligible",
        "valuation_authority_status",
        "score",
        "dynasty_score",
        "value_score",
    }
    # A sidecar-only stamp certifies the inputs were reconciled, not that the
    # SQLite rows hold the reconciled values (membership-unchanged runs never
    # rewrite SQLite), so only a SQLite-validated stamp may serve raw rows.
    if not reconcile_universe and not currency.get("requires_structured_refresh"):
        fast_started = time.perf_counter()
        with player_hydrate_stages.stage("sqlite_validated_read", kind="disk"):
            current = _load_snapshot_base_frame(db_path)
        performance.record_timing(
            "public_player_sqlite_validated_read",
            (time.perf_counter() - fast_started) * 1000,
            category="data",
            result_size=int(len(current)) if current is not None else 0,
        )
        if current is not None and required.issubset(current.columns):
            identity_started = time.perf_counter()
            with player_hydrate_stages.stage("identity_columns", kind="cpu"):
                current = _public_result(current)
            performance.record_timing(
                "public_player_identity_columns",
                (time.perf_counter() - identity_started) * 1000,
                category="data",
                result_size=int(len(current)),
            )
            performance.record_timing(
                "public_player_metadata_current_load",
                (time.perf_counter() - fast_started) * 1000,
                category="data",
                result_size=int(len(current)),
            )
            return _annotate_player_load_path(
                current,
                "metadata_current_sqlite",
                public_player_currency_reason=currency.get("reason"),
            )
        currency = {
            **currency,
            "current": False,
            "reason": "missing_required_columns",
        }
        reconcile_universe = True
    snapshot_started = time.perf_counter()
    snapshot_frame = _load_players_from_snapshot(db_path, source_fingerprint)
    performance.record_timing(
        "public_player_snapshot_probe",
        (time.perf_counter() - snapshot_started) * 1000,
        category="data",
        result_size=int(len(snapshot_frame)) if snapshot_frame is not None else 0,
    )
    if snapshot_frame is not None:
        schema = _load_snapshot_base_frame(db_path)
        schema = schema if schema is not None else snapshot_frame
        refresh_started = time.perf_counter()
        with player_hydrate_stages.stage("structured_refresh", kind="cpu"):
            patched = refresh_structured_player_state_from_disk(
                snapshot_frame,
                reconcile_universe=reconcile_universe,
                # Stored role/opportunity/score derive from the SQLite rows'
                # structured state, not the snapshot's already-patched one.
                scores_baseline_frame=schema,
            )
        performance.record_timing(
            "public_player_structured_refresh",
            (time.perf_counter() - refresh_started) * 1000,
            category="data",
            result_size=int(len(patched)),
        )
        persist_started = time.perf_counter()
        _persist_reconciled_player_universe(db_path, schema, patched)
        performance.record_timing(
            "public_player_universe_persist",
            (time.perf_counter() - persist_started) * 1000,
            category="data",
        )
        refreshed_fingerprint = public_player_source_fingerprint(db_path)
        snapshot_save_started = time.perf_counter()
        _save_players_snapshot(
            db_path,
            _snapshot_frame_without_refresh_extras(patched, schema),
            refreshed_fingerprint,
        )
        performance.record_timing(
            "public_player_snapshot_save",
            (time.perf_counter() - snapshot_save_started) * 1000,
            category="data",
        )
        return _annotate_player_load_path(
            patched,
            "snapshot_reconcile",
            public_player_currency_reason=currency.get("reason"),
        )
    hydrate_started = time.perf_counter()
    with player_hydrate_stages.stage("sqlite_hydrate_without_snapshot", kind="cpu"):
        hydrated = _load_players_without_snapshot(db_path)
    performance.record_timing(
        "public_player_sqlite_hydrate_without_snapshot",
        (time.perf_counter() - hydrate_started) * 1000,
        category="data",
        result_size=int(len(hydrated)),
    )
    refresh_started = time.perf_counter()
    with player_hydrate_stages.stage("structured_refresh", kind="cpu"):
        patched = refresh_structured_player_state_from_disk(
            hydrated,
            reconcile_universe=reconcile_universe,
        )
    performance.record_timing(
        "public_player_structured_refresh",
        (time.perf_counter() - refresh_started) * 1000,
        category="data",
        result_size=int(len(patched)),
    )
    persist_started = time.perf_counter()
    _persist_reconciled_player_universe(db_path, hydrated, patched)
    performance.record_timing(
        "public_player_universe_persist",
        (time.perf_counter() - persist_started) * 1000,
        category="data",
    )
    refreshed_fingerprint = public_player_source_fingerprint(db_path)
    snapshot_save_started = time.perf_counter()
    _save_players_snapshot(
        db_path,
        _snapshot_frame_without_refresh_extras(patched, hydrated),
        refreshed_fingerprint,
    )
    performance.record_timing(
        "public_player_snapshot_save",
        (time.perf_counter() - snapshot_save_started) * 1000,
        category="data",
    )
    return _annotate_player_load_path(
        patched,
        "sqlite_reconcile",
        public_player_currency_reason=currency.get("reason"),
    )


def _public_file_fingerprint(path: str) -> tuple[bool, int, int]:
    try:
        stat = _fingerprint_stat(path)
        return True, int(stat.st_size), int(stat.st_mtime_ns)
    except OSError:
        return False, 0, 0


def public_player_source_fingerprint(db_path: str) -> tuple[tuple[str, bool, int, int], ...]:
    """Fingerprint public-only inputs without user, league, roster, or auth state.

    ``sleeper_metadata`` (JSON mtime/size) is the structured status/injury/depth
    invalidation input. A Sleeper file change misses this cache even when sqlite
    has not been rebuilt yet; ``refresh_structured_player_state_from_disk`` then
    patches the persisted frame before lens/ranks.
    """
    stats_path = sleeper_module.PLAYER_STATS_CACHE_TEMPLATE.format(
        season=sleeper_module.default_player_stats_season()
    )
    sources = (
        ("sqlite", db_path),
        ("sleeper_metadata", sleeper_module.PLAYERS_CACHE_PATH),
        ("fantasycalc", "data/fantasycalc_values.csv"),
        ("season_stats", stats_path),
    )
    file_fingerprints = tuple(
        (category, *_public_file_fingerprint(path))
        for category, path in sources
    )
    contract_digest = int(
        hashlib.sha256(PLAYER_ELIGIBILITY_CONTRACT_VERSION.encode("utf-8")).hexdigest()[:15],
        16,
    )
    return (
        *file_fingerprints,
        (
            "player_eligibility_contract",
            True,
            len(PLAYER_ELIGIBILITY_CONTRACT_VERSION),
            contract_digest,
        ),
    )


def public_player_fingerprint_category(
    fingerprint: tuple[tuple[str, bool, int, int], ...],
) -> str:
    digest = hashlib.sha256(repr(fingerprint).encode("utf-8")).hexdigest()[:8]
    present = sum(1 for _, exists, _, _ in fingerprint if exists)
    return f"pub{present}of{len(fingerprint)}_{digest}"


def _process_cache_data(*, max_entries: int):
    """Small in-process keyed cache that hands every caller a private copy.

    Replaces the former Streamlit ``cache_data`` decorator with the same
    contract this module relied on: results are keyed by the (hashable)
    arguments, bounded to ``max_entries`` (oldest evicted first), each caller
    gets its own deep copy so mutating a returned frame never poisons the
    cache, and ``.clear()`` empties it.
    """

    def decorator(func):
        store: OrderedDict = OrderedDict()
        guard = threading.Lock()

        @functools.wraps(func)
        def wrapper(*args, **kwargs):
            key = (args, tuple(sorted(kwargs.items())))
            with guard:
                if key in store:
                    store.move_to_end(key)
                    return copy.deepcopy(store[key])
            value = func(*args, **kwargs)
            with guard:
                store[key] = value
                store.move_to_end(key)
                while len(store) > max(1, int(max_entries)):
                    store.popitem(last=False)
            return copy.deepcopy(value)

        def clear() -> None:
            with guard:
                store.clear()

        wrapper.clear = clear
        return wrapper

    return decorator


@_process_cache_data(max_entries=4)
def _cached_public_players(
    db_path: str,
    source_fingerprint: tuple[tuple[str, bool, int, int], ...],
) -> tuple[pd.DataFrame, dict[str, Any]]:
    del source_fingerprint
    created_ns = time.time_ns()
    frame = _load_players_uncached(db_path)
    return frame, {
        "created_ns": created_ns,
        "row_count": int(len(frame)),
        "memory_bytes": int(frame.memory_usage(index=True, deep=True).sum()),
        "load_path": str(frame.attrs.get("public_player_load_path") or "unknown"),
        "currency_reason": str(frame.attrs.get("public_player_currency_reason") or ""),
    }


# Self-hosted deployment runs this service across several worker processes
# (docker-compose.yml's mobile-api comment) — every other expensive,
# shared-across-requests computation in this app (valued-players frame,
# trade-idea search, league rankings) already got a Redis layer so all
# workers share one answer instead of each independently paying for its
# own (see modules.redis_cache's module docstring). This builder was the
# one gap: `_cached_public_players` above is a `_process_cache_data` wrapper,
# which — like `_PROCESS_PUBLIC_FRAMES` below — lives in ONE process's
# memory, so a request landing on a worker that hasn't built this yet pays
# the full cost alone: live Sleeper season-stat fetches plus per-player
# trust validation, measured directly at several seconds even for this
# app's ~1,700-player pool, on a request path (the Dashboard) opened on
# every session. TTL matches .github/workflows/players-db-refresh.yml's
# 6-hour cadence: the real invalidation signal is the fingerprint
# changing (a new players.db/Sleeper-metadata snapshot), this TTL is only
# a safety net against an unbounded-stale shared entry if that signal is
# ever missed.
_REDIS_PUBLIC_PLAYERS_TTL_SECONDS = 21600
_REDIS_PUBLIC_PLAYERS_LOCK_TIMEOUT_SECONDS = 30.0


def _redis_public_players_cache_key(db_path: str, fingerprint: object) -> str:
    return redis_cache.build_cache_key(
        "public_players_frame", os.path.abspath(str(db_path or "")), repr(fingerprint)
    )


def _redis_shared_public_players(
    db_path: str,
    fingerprint: tuple[tuple[str, bool, int, int], ...],
) -> tuple[pd.DataFrame, dict[str, Any], bool]:
    """`_cached_public_players`, shared across worker processes via Redis
    (fail-open on any Redis error — see modules.redis_cache's docstring,
    "behave like the old single-process code").

    Returns ``(frame, metadata, served_from_redis)`` — the third value
    lets `load_players` tell a true cross-process Redis hit (this process
    never touched `_cached_public_players` at all) apart from a
    same-process Streamlit-cache hit, for `cache_status` instrumentation.
    """

    computed_locally = {"value": False}

    def _compute() -> tuple[pd.DataFrame, dict[str, Any]]:
        computed_locally["value"] = True
        return _cached_public_players(db_path, fingerprint)

    frame, metadata = redis_cache.redis_single_flight_cache(
        cache_key=_redis_public_players_cache_key(db_path, fingerprint),
        ttl_seconds=_REDIS_PUBLIC_PLAYERS_TTL_SECONDS,
        compute=_compute,
        lock_timeout_seconds=_REDIS_PUBLIC_PLAYERS_LOCK_TIMEOUT_SECONDS,
    )
    return frame, metadata, not computed_locally["value"]


def _public_process_key(db_path: str, fingerprint: object) -> str:
    return (
        hashlib.sha256(
            f"{os.path.abspath(str(db_path or ''))}|{repr(fingerprint)}".encode("utf-8")
        ).hexdigest()[:32]
    )


def _store_process_public_frame(key: str, frame: pd.DataFrame, metadata: dict[str, Any]) -> None:
    with _PROCESS_PUBLIC_GUARD:
        if key not in _PROCESS_PUBLIC_FRAMES and len(_PROCESS_PUBLIC_FRAMES) >= _MAX_PROCESS_PUBLIC_FRAMES:
            oldest = next(iter(_PROCESS_PUBLIC_FRAMES))
            _PROCESS_PUBLIC_FRAMES.pop(oldest, None)
            _PROCESS_PUBLIC_META.pop(oldest, None)
        _PROCESS_PUBLIC_FRAMES[key] = frame
        _PROCESS_PUBLIC_META[key] = dict(metadata or {})


def _process_frame_locked(key: str) -> tuple[pd.DataFrame | None, dict[str, Any]]:
    with _PROCESS_PUBLIC_GUARD:
        frame = _PROCESS_PUBLIC_FRAMES.get(key)
        meta = dict(_PROCESS_PUBLIC_META.get(key) or {})
    if isinstance(frame, pd.DataFrame) and not frame.empty:
        return frame, meta
    return None, {}


def _build_lock_for(key: str) -> threading.Lock:
    with _PROCESS_PUBLIC_GUARD:
        lock = _PROCESS_BUILD_LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _PROCESS_BUILD_LOCKS[key] = lock
        return lock


def _annotate_hydrate_frame(
    frame: pd.DataFrame,
    *,
    cache_status: str,
    metadata: dict[str, Any],
    fingerprint: object,
    process_store_before: bool,
    wait_ms: float,
    builder_ms: float,
    elapsed_ms: float,
) -> pd.DataFrame:
    load_path = str(
        metadata.get("load_path")
        or frame.attrs.get("public_player_load_path")
        or "unknown"
    )
    prefix = public_player_fingerprint_category(fingerprint)
    frame.attrs["public_player_cache_status"] = cache_status
    frame.attrs["public_player_cache_elapsed_ms"] = round(elapsed_ms, 1)
    frame.attrs["public_player_load_path"] = load_path
    frame.attrs["public_player_currency_reason"] = str(
        metadata.get("currency_reason") or frame.attrs.get("public_player_currency_reason") or ""
    )
    frame.attrs["public_player_fingerprint_prefix"] = prefix
    frame.attrs["public_player_process_store_before"] = bool(process_store_before)
    frame.attrs["public_player_wait_ms"] = round(float(wait_ms), 1)
    frame.attrs["public_player_builder_ms"] = round(float(builder_ms), 1)
    player_hydrate_stages.note_outcome(
        cache_status=cache_status,
        load_path=load_path,
        elapsed_ms=elapsed_ms,
        fingerprint_prefix=prefix,
        process_store_before=bool(process_store_before),
        wait_ms=wait_ms,
        builder_ms=builder_ms,
    )
    return frame


def clear_process_public_frames() -> None:
    """Drop only the in-process public frame (tests: Streamlit cache may remain)."""

    with _PROCESS_PUBLIC_GUARD:
        _PROCESS_PUBLIC_FRAMES.clear()
        _PROCESS_PUBLIC_META.clear()


def clear_public_player_cache() -> None:
    _cached_public_players.clear()
    clear_process_public_frames()
    player_hydrate_stages.reset()


def load_players(db_path: str) -> pd.DataFrame:
    """Return a mutation-isolated cached normalized public-player frame."""
    player_hydrate_stages.begin_hydrate()
    fingerprint = public_player_source_fingerprint(db_path)
    key = _public_process_key(db_path, fingerprint)
    started_ns = time.time_ns()
    started = time.perf_counter()
    process_store_before = False
    with _PROCESS_PUBLIC_GUARD:
        process_store_before = bool(
            key in _PROCESS_PUBLIC_FRAMES
            and isinstance(_PROCESS_PUBLIC_FRAMES.get(key), pd.DataFrame)
            and not _PROCESS_PUBLIC_FRAMES[key].empty
        )
    cached, process_meta = _process_frame_locked(key)
    if cached is not None:
        with player_hydrate_stages.stage("process_frame_copy", kind="cpu") as meta:
            frame = cached.copy()
            meta["cache_status"] = "process_hit"
        elapsed_ms = (time.perf_counter() - started) * 1000
        return _finish_load_players(
            frame,
            metadata=process_meta,
            fingerprint=fingerprint,
            cache_status="process_hit",
            process_store_before=True,
            wait_ms=0.0,
            builder_ms=0.0,
            elapsed_ms=elapsed_ms,
        )

    lock = _build_lock_for(key)
    ident = threading.get_ident()
    waited = False
    wait_started = time.perf_counter()
    reentrant = _PROCESS_BUILD_OWNERS.get(key) == ident
    acquired = True
    if not reentrant:
        acquired = lock.acquire(blocking=False)
        if not acquired:
            waited = True
            with player_hydrate_stages.stage("process_singleflight_wait", kind="cpu") as meta:
                lock.acquire()
                meta["cache_status"] = "process_wait_hit"
            acquired = True
    wait_ms = (time.perf_counter() - wait_started) * 1000 if waited else 0.0
    if acquired and not reentrant:
        _PROCESS_BUILD_OWNERS[key] = ident
    try:
        cached, process_meta = _process_frame_locked(key)
        if cached is not None:
            with player_hydrate_stages.stage("process_frame_copy", kind="cpu") as meta:
                frame = cached.copy()
                meta["cache_status"] = "process_wait_hit" if waited else "process_hit"
            elapsed_ms = (time.perf_counter() - started) * 1000
            return _finish_load_players(
                frame,
                metadata=process_meta,
                fingerprint=fingerprint,
                cache_status="process_wait_hit" if waited else "process_hit",
                process_store_before=process_store_before,
                wait_ms=wait_ms,
                builder_ms=0.0,
                elapsed_ms=elapsed_ms,
            )
        builder_started = time.perf_counter()
        with player_hydrate_stages.stage("streamlit_cache_data", kind="cpu") as meta:
            frame, metadata, redis_hit = _redis_shared_public_players(db_path, fingerprint)
            if redis_hit:
                cache_status = "redis_hit"
            else:
                streamlit_hit = int((metadata or {}).get("created_ns") or 0) < started_ns
                cache_status = "streamlit_hit" if streamlit_hit else "reconcile_miss"
            meta["cache_status"] = cache_status
        builder_ms = (time.perf_counter() - builder_started) * 1000
        stored = frame.copy()
        _store_process_public_frame(key, stored, metadata if isinstance(metadata, dict) else {})
        frame = stored.copy()
        elapsed_ms = (time.perf_counter() - started) * 1000
        return _finish_load_players(
            frame,
            metadata=metadata if isinstance(metadata, dict) else {},
            fingerprint=fingerprint,
            cache_status=cache_status,
            process_store_before=process_store_before,
            wait_ms=wait_ms,
            builder_ms=builder_ms,
            elapsed_ms=elapsed_ms,
        )
    finally:
        if acquired and not reentrant:
            _PROCESS_BUILD_OWNERS.pop(key, None)
            lock.release()


def _finish_load_players(
    frame: pd.DataFrame,
    *,
    metadata: dict[str, Any],
    fingerprint: object,
    cache_status: str,
    process_store_before: bool,
    wait_ms: float,
    builder_ms: float,
    elapsed_ms: float,
) -> pd.DataFrame:
    metadata = metadata if isinstance(metadata, dict) else {}
    performance.record_timing(
        "public_player_cache_retrieval",
        elapsed_ms,
        category="data",
    )
    performance.record_cache_event(
        "public_player_data",
        cache_status,
        elapsed_ms=elapsed_ms,
        result_size=int(metadata.get("row_count") or len(frame)),
        result_memory_bytes=int(metadata.get("memory_bytes") or 0),
        fingerprint_category=public_player_fingerprint_category(fingerprint),
        invalidation_reason=(
            ""
            if cache_status in {"process_hit", "process_wait_hit", "streamlit_hit"}
            else "source_fingerprint_changed_or_process_cold"
        ),
    )
    return _annotate_hydrate_frame(
        frame,
        cache_status=cache_status,
        metadata=metadata,
        fingerprint=fingerprint,
        process_store_before=process_store_before,
        wait_ms=wait_ms,
        builder_ms=builder_ms,
        elapsed_ms=elapsed_ms,
    )


def is_probably_stale_free_agent(row) -> bool:
    """Identify free agents that are likely stale/retired and should be deprioritized."""
    if not player_eligibility(row)["eligible"]:
        return True
    position = str(row.get("position") or "").upper()
    if position == "K":
        return False

    status = str(row.get("status") or "").strip().lower()
    if status and status not in PLAYABLE_OR_INJURED_STATUSES:
        return True

    age = row.get("age")
    try:
        age = float(age) if age is not None else None
    except Exception:
        age = None

    if age is not None and age >= age_profile.STALE_FA_RETIRED_MIN_AGE:
        return True

    search_rank = row.get("search_rank")
    try:
        search_rank = int(float(search_rank))
    except Exception:
        search_rank = None

    news_updated = row.get("news_updated")
    if news_updated is not None:
        try:
            last_updated = float(news_updated) / 1000.0
        except Exception:
            last_updated = None
        if last_updated is not None and time.time() - last_updated > 365 * 24 * 60 * 60:
            if search_rank is None or search_rank >= 150:
                return True
            if age is not None and age >= age_profile.STALE_FA_VETERAN_MIN_AGE and search_rank >= 120:
                return True
            depth_position = str(row.get("depth_chart_position") or "").strip()
            if not depth_position and search_rank is not None and search_rank >= 100:
                return True

    years_exp = row.get("years_exp")
    try:
        years_exp = int(years_exp) if years_exp is not None else None
    except Exception:
        years_exp = None
    if years_exp is not None and years_exp >= 12 and age is not None and age >= age_profile.STALE_FA_LONG_CAREER_MIN_AGE:
        if search_rank is None or search_rank >= 120:
            return True

    return False
