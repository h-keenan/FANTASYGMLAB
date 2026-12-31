import pandas as pd
from typing import List, Dict, Any, Iterable, Mapping, Sequence
from collections import defaultdict
from contextlib import contextmanager
from copy import deepcopy
from itertools import combinations
from math import exp
from types import MappingProxyType
from hashlib import sha256
import functools
import inspect
import json
import logging
import time

from modules.platforms.sleeper import get_sleeper_adapter

logger = logging.getLogger(__name__)
from modules.league_format_context import (
    future_picks_are_trade_capital,
    lead_with_franchise_construction,
    one_season_for_settings,
    pick_is_actionable_capital,
)
from modules.record_signal import (
    RECORD_SIGNAL_WEIGHT_CEILING,
    RECORD_SIGNAL_WEIGHT_FLOOR,
    RECORD_SIGNAL_WEIGHT_SEASON_SLOPE,
    blend_percentile_with_record,
    record_signal_weight as _record_signal_weight,
    season_progress_fraction as _season_progress_fraction,
)
from modules.team_eval import (
    MAX_KNOWN_PLAYER_AGE,
    REPLACEMENT_LEVEL,
    get_team_vs_league,
    normalize_team_strategy,
    suggest_optimal_lineup,
    team_strategy_label,
    team_strategy_mode,
)
from modules import manager_start_rate, posture_model, roster_ownership, season_clock
from modules import roster_value_model
from modules.roster_needs import SHALLOW_POSITIONS, assessment_from_model, room_records, true_shallow_position_needs
from modules.rankings import (
    build_player_injury_index,
    injury_display_label,
    injury_level,
    is_injury_status,
    summarize_team_injuries,
)
from modules.player_state_authority import (
    NFL_NON_ACTIONABLE_STATUSES,
    waiver_actionable_player_pool,
)
from modules.waivers_logic import select_top_waiver_opportunity
from modules.performance import debug_enabled, record_timing
from modules import age_profile, model_status, partner_context, playoff_context, runtime_trace, usage_roles_targets
from modules import drop_candidates, target_viability, trade_cautions, trade_grade, trade_posture
from modules import team_stance as team_stance_module
from modules import value_scale
from modules.coerce import float_or_default_any

# Absolute point thresholds below are written on the production value scale. ``_vs`` expresses one on the active
# league's scale (``modules/value_scale.py``, flag DYNASTYGM_SCALE_AWARE_THRESHOLDS_V1): with the flag OFF it returns
# its argument untouched, so every comparison is bit-identical to the plain literal.
_vs = value_scale.scaled


def _with_league_value_scale(fn):
    """Run an idea builder under the league's value scale, measured from its own ``df_players`` / ``score_field``."""

    sig = inspect.signature(fn)

    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        if not value_scale.enabled():
            return fn(*args, **kwargs)
        bound = sig.bind_partial(*args, **kwargs)
        arguments = bound.arguments
        with value_scale.scope(arguments.get("df_players"), str(arguments.get("score_field") or "value_score")):
            return fn(*args, **kwargs)

    return wrapper


# Calibrated to what a pick turns into (docs/audits/2026-11-trade-advice-backtest.md, scripts/
# trade_advice_backtest.py): the engine-scale dynasty score of the slot-th rookie of the 2021-2025 classes
# at the Aug-20 rookie-draft snapshot, by round and early (slots 1-4) / mid (5-8) / late (9-12) tier. The
# previous table (6500 / 3200 / 1400 for a mid pick) priced a mid 1st at 2.3x, a 2nd at 1.7x what the
# same pick had become, and the realized rookies produced ~0 points over replacement (mid/late 1sts)
# or less (2nds). The league-format, team-strength, future-discount and class-strength multipliers
# below are unchanged (the Superflex 1st-round uplift matches the realized +10-12%).
BASE_PICK_VALUES = {
    1: 2900,
    2: 1850,
    3: 1450,
    4: 650,
}
PICK_TIER_BASE_VALUES = {
    1: {"early": 4200, "mid": 2900, "late": 2300},
    2: {"early": 2000, "mid": 1850, "late": 1700},
    3: {"early": 1600, "mid": 1450, "late": 1350},
    4: {"early": 850, "mid": 650, "late": 500},
}
# The league's own rookie-draft length decides which rounds exist; this only bounds a startup-style draft setting (25+ rounds)
# so the pick list stays a sane size. Rounds past 4 are priced by _round_tier_base_value's existing curve.
MAX_PICK_ROUNDS = 10
PICK_TIER_MULTIPLIERS = {
    "early": 1.10,
    "mid": 1.0,
    "late": 0.90,
}
DEFAULT_PICK_LEAGUE_SETTINGS = {
    "league_format": "Dynasty",
    "qb_format": "1QB",
    "te_premium": False,
    "league_size": 12,
    "starter_count": 9,
    "flex_count": 2,
    "bench_count": 0,
    "taxi_count": 0,
    "ir_count": 0,
    "superflex_count": 0,
    "qb_count": 1,
    "rb_count": 2,
    "wr_count": 3,
    "te_count": 1,
}
# Editorial, consensus-based class-strength multipliers keyed by rookie draft
# season (NOT derived from any live data feed/model — there is no automated
# signal for "how good is this incoming draft class" today). Values are
# clamped to [0.8, 1.25] by _rookie_class_strength_multiplier; 1.0 is neutral.
#
# 2026: widely covered by fantasy/dynasty analysts as an unusually strong,
# top-heavy rookie class (multiple consensus first-round-caliber WRs/RBs and
# a deeper-than-usual QB group). 1.15 signals "notably above average" without
# maxing out the clamp for a single editorial data point.
#
# Add future years here as classes are evaluated (e.g. `2025: 1.0` would be a
# placeholder/example for an "average" class — not an asserted real grade;
# do not add a year unless there's an actual editorial basis for its value).
DEFAULT_CLASS_STRENGTH_BY_YEAR: Dict[int, float] = {
    2026: 1.15,
}
# Team-strength ("team_modifier") band: how much a team's own standing can
# move its own pick's value. Widened from a hard-coded 0.96-1.04 (+/-4%,
# barely enough to register a real 0-2 record) to +/-12%, sized against this
# same formula's sibling multipliers -- comparable to one year of
# future_discount decay (0.88x per years_out step), but well inside
# class/prospect-strength's +/-20-25% ceiling so it never dominates the
# overall score on its own.
TEAM_MODIFIER_BASE = 0.88
# Sleeper league statuses that mean this season's own draft is finished.
_SEASON_DRAFT_DONE_STATUSES = frozenset({"in_season", "post_season", "complete"})
TEAM_MODIFIER_RANGE = 0.24
# How much a team's real win-loss record outweighs its roster-value
# percentile once it has actually played at least one game -- floor/ceiling/
# slope now live in modules.record_signal (shared with team_eval's posture
# classification) and are re-exported here unchanged so existing call sites
# and tests keep working. A floor well above zero so a couple of results
# already move the number (this is directly coridian_'s "I'm 0-2 and it's
# not being taken into account" complaint) and a ceiling below 1.0 so roster
# talent -- which is also what out-year picks are keyed off of -- never
# loses all say, even in Week 17.
CORE_POSITIONS = ("QB", "RB", "WR", "TE")
POSITION_MINIMUMS = {"QB": 1, "RB": 3, "WR": 4, "TE": 1}
PRIMARY_REASON_TAGS = {
    "Need-Based",
    "Contender Move",
    "Rebuild Move",
    "Draft Capital Move",
    "Age Optimization",
    "Roster Consolidation",
    "Value Arbitrage",
    "Temporary Injury Need",
}
TIER_MARKET_RANK = {
    "developmental": 0,
    "depth": 1,
    "contributor": 2,
    "starter": 3,
    "core starter": 4,
    "star": 5,
    "elite": 6,
}
MARKET_REALISM_LIKELY_MIN = 82
MARKET_REALISM_PLAUSIBLE_MIN = 68
MARKET_REALISM_THIN_MIN = 55
TRADE_CONFIDENCE_HIGH_MIN = 78
TRADE_CONFIDENCE_MEDIUM_MIN = 60
TRADE_HEADLINE_REALISM_MIN = 76


def _safe_int(value, default=0) -> int:
    try:
        return int(value)
    except Exception:
        return default


def _roster_players_map(rosters: List[Dict[str, Any]]) -> Dict[int, List[str]]:
    return {
        _safe_int(roster.get("roster_id")): [
            str(player_id)
            for player_id in roster.get("players", []) or []
            if str(player_id or "").strip()
        ]
        for roster in rosters or []
        if _safe_int(roster.get("roster_id")) > 0
    }


def _ordinal_round(round_num: int) -> str:
    if round_num == 1:
        return "1st"
    if round_num == 2:
        return "2nd"
    if round_num == 3:
        return "3rd"
    return f"{round_num}th"


def _clamp_float(value: float, lower: float = 0.0, upper: float = 1.0) -> float:
    return max(lower, min(upper, float_or_default_any(value, lower)))


def _pick_league_settings(league_settings: Dict[str, Any] | None = None) -> Dict[str, Any]:
    settings = dict(DEFAULT_PICK_LEAGUE_SETTINGS)
    settings.update(league_settings or {})
    settings["league_format"] = str(settings.get("league_format") or "Dynasty")
    settings["qb_format"] = str(settings.get("qb_format") or "1QB")
    settings["te_premium"] = bool(settings.get("te_premium"))
    settings["league_size"] = max(8, min(32, _safe_int(settings.get("league_size"), 12) or 12))
    for key, default in {
        "starter_count": 9,
        "flex_count": 2,
        "bench_count": 0,
        "taxi_count": 0,
        "ir_count": 0,
        "max_roster_size": 0,
        "superflex_count": 0,
        "qb_count": 1,
        "rb_count": 2,
        "wr_count": 3,
        "te_count": 1,
    }.items():
        settings[key] = max(0, _safe_int(settings.get(key), default))
    if not settings.get("taxi_count") and settings.get("taxi_slots"):
        settings["taxi_count"] = max(0, _safe_int(settings.get("taxi_slots"), 0))
    return settings


_BENCH_DEPTH_CREDIT_SLOTS = 2


def _team_position_minimums(league_settings: Dict[str, Any] | None = None) -> Dict[str, int]:
    minimums = dict(POSITION_MINIMUMS)
    if not league_settings:
        return minimums
    settings = _pick_league_settings(league_settings)
    qb_minimum = max(1, settings.get("qb_count", 1))
    if settings.get("qb_format") == "2QB":
        qb_minimum = max(2, qb_minimum)
    elif settings.get("qb_format") == "Superflex" or settings.get("superflex_count", 0) > 0:
        qb_minimum = max(2, qb_minimum + 1)

    flex_bonus = 1 if settings.get("flex_count", 0) > 0 else 0
    minimums["QB"] = qb_minimum
    minimums["RB"] = max(2, settings.get("rb_count", 2) + flex_bonus)
    minimums["WR"] = max(3, settings.get("wr_count", 3) + flex_bonus)
    minimums["TE"] = max(1, settings.get("te_count", 1))
    return minimums


def _team_roster_size_context(
    df_team: pd.DataFrame | None,
    league_settings: Dict[str, Any] | None = None,
) -> Dict[str, int | bool]:
    settings = _pick_league_settings(league_settings)
    starter_count = int(settings.get("starter_count") or 0)
    bench_count = int(settings.get("bench_count") or 0)
    taxi_count = int(settings.get("taxi_count") or 0)
    ir_count = int(settings.get("ir_count") or 0)
    total_rostered = int(len(df_team)) if df_team is not None else 0
    active_limit = int(settings.get("max_roster_size") or 0) or starter_count + bench_count
    total_limit = active_limit + taxi_count + ir_count
    active_or_total_limit = active_limit or total_limit
    return {
        "rostered_player_count": total_rostered,
        "active_roster_limit": active_limit,
        "total_roster_limit": total_limit,
        "roster_at_limit": bool(active_or_total_limit > 0 and total_rostered >= active_or_total_limit),
        "roster_over_limit": bool(active_or_total_limit > 0 and total_rostered > active_or_total_limit),
    }


def _round_tier_base_value(round_num: int, tier_bucket: str) -> int:
    tier_bucket = tier_bucket if tier_bucket in {"early", "mid", "late"} else "mid"
    tier_values = PICK_TIER_BASE_VALUES.get(round_num)
    if tier_values:
        return int(tier_values.get(tier_bucket, tier_values.get("mid", 0)))
    base = BASE_PICK_VALUES.get(round_num, max(150, 650 - ((round_num - 4) * 150)))
    return int(round(base * PICK_TIER_MULTIPLIERS.get(tier_bucket, 1.0)))


_PICK_VALUE_KEYS = ("current_value", "value_score", "dynasty_score", "score", "base_score")
# Slot-percentile stand-ins for a declared early/late projection hint when no
# league context is available (1.0 = weakest team = earliest pick).
_PICK_HINT_SLOT_PERCENTILE = {"early": 0.85, "mid": 0.5, "late": 0.15}


def pick_identity_key(pick: Mapping[str, Any]) -> tuple[int, int, int] | None:
    """(season, round, original_roster_id): the identity a traded pick keeps."""

    season = _safe_int(pick.get("season"), 0)
    round_num = _safe_int(pick.get("round"), 0)
    original = _safe_int(pick.get("original_roster_id", pick.get("roster_id")), 0)
    if season <= 0 or round_num <= 0 or original <= 0:
        return None
    return season, round_num, original


def index_pick_assets(
    assets: Iterable[Mapping[str, Any]] | Mapping[Any, Iterable[Mapping[str, Any]]] | None,
) -> Dict[tuple[int, int, int], Mapping[str, Any]]:
    """Index league pick assets (``list_draft_pick_assets`` rows, or the
    ``_build_roster_pick_assets`` owner map) by pick identity so a pick moved
    in a past trade resolves to the ORIGINAL owner's projected-slot value."""

    if isinstance(assets, Mapping):
        flat = [a for group in assets.values() for a in (group or ())]
    else:
        flat = list(assets or ())
    index: Dict[tuple[int, int, int], Mapping[str, Any]] = {}
    for asset in flat:
        if str(asset.get("asset_type") or "") != "pick":
            continue
        key = pick_identity_key(asset)
        if key:
            index[key] = asset
    return index


def canonical_pick_identity_value(
    pick: Mapping[str, Any],
    pick_index: Mapping[tuple[int, int, int], Mapping[str, Any]] | None = None,
    *,
    league_settings: Dict[str, Any] | None = None,
    next_draft_year: int | None = None,
) -> int | None:
    """THE pick price: every surface that values a draft pick resolves it here
    (History/trade grades, League Integrity, Team Profile, Trade Analyzer, Trade
    Ideas), all through :func:`pick_value_components`.

    Resolution order:
    1. an exact value the canonical asset owner already supplied;
    2. the league's own priced asset for this pick identity (``pick_index``
       from :func:`index_pick_assets`) -- the ORIGINAL owner's projected
       finish, slot probabilities, years-out discount, format and class;
    3. the same model with a neutral league context: a declared early/mid/late
       projection hint if present, otherwise the neutral mid slot, always with
       the per-year future discount when the pick's season is known.
    """

    for key in _PICK_VALUE_KEYS:
        value = _safe_int(pick.get(key), 0)
        if value > 0:
            return value
    round_num = _safe_int(pick.get("round"), 0)
    if round_num <= 0:
        return None
    identity = pick_identity_key(pick)
    if pick_index and identity and identity in pick_index:
        indexed = _safe_int(pick_index[identity].get("score"), 0)
        if indexed > 0:
            return indexed
    hint = str(
        pick.get("projected_range")
        or pick.get("projected_slot")
        or pick.get("slot_tier")
        or ""
    ).casefold()
    tier = next((label for label in ("early", "mid", "late") if label in hint), "mid")
    season = _safe_int(pick.get("season"), 0)
    if season <= 0:
        return _round_tier_base_value(round_num, tier)
    percentile = _PICK_HINT_SLOT_PERCENTILE[tier]
    components = pick_value_components(
        season,
        round_num,
        identity[2] if identity else 0,
        pd.DataFrame(),
        league_settings=league_settings,
        team_context={"tier_bucket": tier, "team_modifier": 1.0, "slot_percentile": percentile},
        next_draft_year=next_draft_year,
    )
    return int(components["score"]) or None


def _normalize_bucket_probabilities(weights: Dict[str, float]) -> Dict[str, float]:
    buckets = ("early", "mid", "late")
    normalized = {bucket: max(0.0, float_or_default_any(weights.get(bucket), 0.0)) for bucket in buckets}
    total = sum(normalized.values())
    if total <= 0:
        return {bucket: 1 / 3 for bucket in buckets}
    return {bucket: normalized[bucket] / total for bucket in buckets}


def _pick_team_context(
    original_roster_id: int,
    df_summary: pd.DataFrame,
    *,
    roster_record: Mapping[str, Any] | None = None,
    season_progress: float | None = None,
    odds_percentile: float | None = None,
) -> Dict[str, float | str]:
    """Blend roster-value percentile (talent, from `total_score`) with the
    team's REAL win-loss record (from Sleeper's own roster settings, via
    `roster_record` = {"wins", "losses", "ties"}) into a single slot
    percentile used both for this pick's projected range (Bug 1's model) and
    its `team_modifier` (Bug 2's fix).

    Previously this used roster talent only -- a team could be 0-2 with a
    talented roster and see almost no movement, which is exactly
    coridian_'s reported bug ("I am 0 and 2 ... nothing's being taken into
    account"). Win-loss is blended in, weighted by how much of the season
    has actually been played (`season_progress`): early on a couple of
    results are noisy, so roster value still leads; late in the season the
    record is close to determining final draft order, so it leads instead.
    """

    if df_summary.empty or "roster_id" not in df_summary.columns or "total_score" not in df_summary.columns:
        return {"tier_bucket": "mid", "team_modifier": 1.0, "slot_percentile": 0.5}

    roster_ids = pd.to_numeric(df_summary["roster_id"], errors="coerce")
    scores = pd.to_numeric(df_summary["total_score"], errors="coerce")
    valid = df_summary.copy()
    valid["_roster_id_key"] = roster_ids
    valid["_total_score_key"] = scores
    valid = valid.dropna(subset=["_roster_id_key", "_total_score_key"])
    if valid.empty:
        return {"tier_bucket": "mid", "team_modifier": 1.0, "slot_percentile": 0.5}

    team_row = valid[valid["_roster_id_key"] == original_roster_id]
    if team_row.empty:
        return {"tier_bucket": "mid", "team_modifier": 1.0, "slot_percentile": 0.5}

    ranked = valid[["_roster_id_key", "_total_score_key"]].copy()
    ranked["strength_rank"] = ranked["_total_score_key"].rank(method="average", ascending=False)
    team_rank = float(ranked.loc[ranked["_roster_id_key"] == original_roster_id, "strength_rank"].iloc[0])
    total_teams = max(1, int(len(ranked)))
    roster_value_percentile = (team_rank - 1) / max(total_teams - 1, 1)

    # Real win-loss signal: 0.0 = best possible record, 1.0 = worst -- same
    # orientation as roster_value_percentile (0 = strongest roster) so the
    # two blend directly. A weaker team (by wins) means an earlier/more
    # valuable pick for that roster, exactly like a weaker team by talent.
    # Shared with team_eval's posture classification via modules.record_signal
    # so both call sites use the identical floor/ceiling/slope blend.
    slot_percentile, record_weight = blend_percentile_with_record(
        roster_value_percentile,
        roster_record,
        season_progress,
        record_strength_is_high=False,
    )
    # Handshake item 9: the simulated finish (playoff odds, median wins, seed) joins
    # the roster-value / record blend. None (flag off, off-season, Free surface)
    # leaves the percentile exactly as before.
    if odds_percentile is not None:
        slot_percentile = playoff_context.blend_slot_percentile(slot_percentile, odds_percentile)

    if slot_percentile >= 0.67:
        tier_bucket = "early"
    elif slot_percentile >= 0.34:
        tier_bucket = "mid"
    else:
        tier_bucket = "late"
    team_modifier = TEAM_MODIFIER_BASE + (slot_percentile * TEAM_MODIFIER_RANGE)
    return {
        "tier_bucket": tier_bucket,
        "team_modifier": float(team_modifier),
        "slot_percentile": float(slot_percentile),
        "roster_value_percentile": float(roster_value_percentile),
        "record_weight": float(record_weight),
    }


def _pick_range_projection(
    current_slot_percentile: float,
    years_out: int,
    round_num: int,
) -> Dict[str, Any]:
    current_slot = _clamp_float(current_slot_percentile, 0.0, 1.0)
    stability = max(0.42, 0.84 - (max(0, years_out) * 0.18))
    projected_slot = _clamp_float(0.5 + ((current_slot - 0.5) * stability), 0.0, 1.0)
    # Base spread raised 0.18 -> 0.30 at years_out=0. Bucket centers are
    # 0.32-0.34 apart, so at the old 0.18 spread almost every projected slot
    # sat >= 1 spread-width from two of the three centers; combined with the
    # hard clamp below that meant those two buckets got LITERAL zero weight,
    # making a false ~100%/0%/0% confidence the normal output, not an edge
    # case (this was coridian_'s "how can this be 100% certain" bug).
    spread = min(0.40, 0.30 + (max(0, years_out) * 0.035))
    bucket_centers = {
        "late": 0.18,
        "mid": 0.50,
        "early": 0.82,
    }
    weights = {}
    for bucket, center in bucket_centers.items():
        distance = abs(projected_slot - center)
        # Gaussian-shaped falloff instead of a hard-clamped quadratic
        # (max(0, 1 - distance/spread) ** 2): exp() is never exactly zero,
        # so a pick projected near one bucket's center still keeps some real
        # probability mass on its neighbors instead of manufacturing false
        # certainty.
        weights[bucket] = exp(-((distance / max(spread, 0.01)) ** 2))
    probabilities = _normalize_bucket_probabilities(weights)
    ordered = sorted(probabilities.items(), key=lambda item: item[1], reverse=True)
    primary_bucket, primary_probability = ordered[0]
    secondary_bucket, secondary_probability = ordered[1]
    if primary_probability >= 0.58 or (primary_probability - secondary_probability) >= 0.18:
        projected_range = f"{primary_bucket.title()} {_ordinal_round(round_num)}"
    else:
        projected_range = f"{primary_bucket.title()}/{secondary_bucket.title()} {_ordinal_round(round_num)}"
    return {
        "projected_slot_percentile": float(projected_slot),
        "bucket_probabilities": probabilities,
        "primary_bucket": primary_bucket,
        "projected_range": projected_range,
        "projection_confidence": float(primary_probability),
    }


# Trade-advice pick audit (2026-11-18): the early-1st base (4,200, the realized slot-1..4 rookie
# value) sat ~13% under the market's early 1st (FantasyCalc 2027 Early 1st 4,588; DynastyProcess
# ECR-implied ~5,100), and early-1st trades were the worst-calibrated pick shape (AUC 0.516 on
# lineup points). Raising the base to 4,900 lifts that AUC to 0.538 in 2023-2025 and 0.604 -> 0.622 in
# the 2021-2022 holdout (all pick trades 0.625 -> 0.628 there). Applied here, the single place every
# surface's pick value is built from (pick_value_components), so Grade, Finder, Analyzer, Hub and the
# franchise draft-capital rank move together. Default ON; 0/false/no/off restores 4,200.
#
# TESTED AND REJECTED: calibrating rounds 2-3, the late 1st and the per-draft future discount to the
# market too (FantasyCalc / DynastyProcess). Overall pick-trade AUC was flat in 2023-2025 and DOWN in
# the 2021-2022 holdout (0.625 -> 0.619 lineup, 0.677 -> 0.669 over replacement): realized outcomes
# beat the market's price there (the P0 bases are realized rookie values).
# KNOWN GAP: out-year 1sts still run ~+20% over FantasyCalc's generic out-year price because FC prices
# an unknown-slot pick ~12% under its own mid-slot 1st; the backtest has only next-draft picks, so it
# cannot validate a generic-slot discount and none is applied.
EARLY_FIRST_TOP_END_ENV_KEY = "DYNASTYGM_EARLY_FIRST_TOP_END_V1"
EARLY_FIRST_TOP_END_BASE = 4900


def early_first_top_end_enabled() -> bool:
    from modules.app_config import config_value

    return config_value(EARLY_FIRST_TOP_END_ENV_KEY).strip().casefold() not in {"0", "false", "no", "off"}


def _pick_tier_base(round_num: int, bucket: str) -> float:
    if round_num == 1 and bucket == "early" and early_first_top_end_enabled():
        return float(EARLY_FIRST_TOP_END_BASE)
    return float(_round_tier_base_value(round_num, bucket))


def _weighted_pick_base_value(round_num: int, bucket_probabilities: Dict[str, float]) -> float:
    probabilities = _normalize_bucket_probabilities(bucket_probabilities)
    return float(
        sum(
            _pick_tier_base(round_num, bucket) * probability
            for bucket, probability in probabilities.items()
        )
    )


def _pick_format_multiplier(
    round_num: int,
    tier_bucket: str,
    league_settings: Dict[str, Any] | None = None,
) -> float:
    settings = _pick_league_settings(league_settings)
    multiplier = 1.0
    league_format = settings["league_format"]
    qb_format = settings["qb_format"]
    league_size = _safe_int(settings.get("league_size"), 12) or 12

    # Redraft/horizon discount is owned solely by app.draft_pick_score_multiplier.
    # Do not apply a second redraft haircut here (stacking bug across #252/#253).
    _ = league_format

    if qb_format == "Superflex":
        if round_num == 1:
            multiplier *= {"early": 1.14, "mid": 1.10, "late": 1.06}.get(tier_bucket, 1.08)
        elif round_num == 2:
            multiplier *= {"early": 1.09, "mid": 1.06, "late": 1.03}.get(tier_bucket, 1.05)
        elif round_num == 3:
            multiplier *= 1.02
    elif qb_format == "2QB":
        if round_num == 1:
            multiplier *= {"early": 1.18, "mid": 1.13, "late": 1.08}.get(tier_bucket, 1.10)
        elif round_num == 2:
            multiplier *= {"early": 1.12, "mid": 1.08, "late": 1.05}.get(tier_bucket, 1.07)
        elif round_num == 3:
            multiplier *= 1.03
    else:
        if round_num == 1:
            multiplier *= {"early": 0.97, "mid": 0.99, "late": 1.0}.get(tier_bucket, 1.0)
        elif round_num == 2:
            multiplier *= {"early": 0.98, "mid": 0.99, "late": 1.0}.get(tier_bucket, 1.0)

    if settings.get("te_premium"):
        if round_num <= 2:
            multiplier *= 1.03
        elif round_num == 3:
            multiplier *= 1.015

    size_delta = max(-4, min(8, league_size - 12))
    if round_num == 1:
        multiplier *= 1 + (size_delta * 0.012)
    elif round_num == 2:
        multiplier *= 1 + (size_delta * 0.009)
    elif round_num <= 4:
        multiplier *= 1 + (size_delta * 0.006)

    starter_count = settings.get("starter_count", 9)
    flex_count = settings.get("flex_count", 2)
    reserve_depth = settings.get("bench_count", 0) + settings.get("taxi_count", 0) + settings.get("ir_count", 0)
    lineup_delta = max(-4, min(8, (starter_count - 9) + (flex_count - 2)))
    reserve_delta = max(-6, min(10, reserve_depth - 8))
    if round_num <= 2:
        multiplier *= 1 + (lineup_delta * 0.014)
    elif round_num <= 4:
        multiplier *= 1 + (lineup_delta * 0.009)
    if round_num >= 2:
        multiplier *= 1 + (reserve_delta * 0.005)

    return float(multiplier)


def _weighted_pick_format_multiplier(
    round_num: int,
    bucket_probabilities: Dict[str, float],
    league_settings: Dict[str, Any] | None = None,
) -> float:
    probabilities = _normalize_bucket_probabilities(bucket_probabilities)
    return float(
        sum(
            _pick_format_multiplier(round_num, bucket, league_settings) * probability
            for bucket, probability in probabilities.items()
        )
    )


def _rookie_class_strength_multiplier(
    season: int,
    class_strength_by_year: Dict[int, float] | None = None,
) -> float:
    """Editorial class-strength (DEFAULT_CLASS_STRENGTH_BY_YEAR / an override),
    clamped to the [0.8, 1.25] band."""

    lookup = class_strength_by_year or DEFAULT_CLASS_STRENGTH_BY_YEAR
    value = lookup.get(int(season))
    try:
        editorial_multiplier = float(value)
    except Exception:
        editorial_multiplier = 1.0

    return max(0.8, min(1.25, editorial_multiplier))


def _prospect_rankings_multiplier(
    season: int,
    round_num: int,
    tier_bucket: str,
    prospect_rankings_by_year: Dict[int, Any] | None = None,
) -> float:
    if not prospect_rankings_by_year:
        return 1.0
    season_data = prospect_rankings_by_year.get(int(season))
    if not isinstance(season_data, dict):
        return 1.0
    raw_value = (
        season_data.get(f"{tier_bucket}_{round_num}")
        or season_data.get(str(round_num))
        or season_data.get(round_num)
        or season_data.get(tier_bucket)
        or season_data.get("default")
    )
    try:
        parsed = float(raw_value)
    except Exception:
        return 1.0
    return max(0.8, min(1.25, parsed))


def pick_value_components(
    season: int,
    round_num: int,
    original_roster_id: int,
    df_summary: pd.DataFrame,
    league_settings: Dict[str, Any] | None = None,
    class_strength_by_year: Dict[int, float] | None = None,
    prospect_rankings_by_year: Dict[int, Any] | None = None,
    team_context: Mapping[str, float | str] | None = None,
    next_draft_year: int | None = None,
) -> Dict[str, Any]:
    context = (
        team_context
        if team_context is not None
        else _pick_team_context(original_roster_id, df_summary)
    )
    # years_out counts drafts after the league's next rookie draft. The
    # old calendar formula (season - (this year + 1)) gave the following
    # season's picks years_out=0 too from January until the draft, so a
    # 2028 1st was valued like a 2027 1st all spring.
    if next_draft_year:
        years_out = max(0, season - int(next_draft_year))
    else:
        years_out = max(0, season - season_clock.upcoming_draft_year())
    projection = _pick_range_projection(
        float_or_default_any(context.get("slot_percentile"), 0.5),
        years_out,
        round_num,
    )
    tier_bucket = str(projection.get("primary_bucket") or context.get("tier_bucket") or "mid")
    bucket_probabilities = projection.get("bucket_probabilities") or {"mid": 1.0}
    base = _weighted_pick_base_value(round_num, bucket_probabilities)
    future_discount = 0.88 ** years_out
    projected_slot_percentile = float_or_default_any(projection.get("projected_slot_percentile"), 0.5)
    team_modifier = TEAM_MODIFIER_BASE + (projected_slot_percentile * TEAM_MODIFIER_RANGE)
    format_multiplier = _weighted_pick_format_multiplier(round_num, bucket_probabilities, league_settings)
    class_strength_multiplier = _rookie_class_strength_multiplier(
        season, class_strength_by_year
    )
    prospect_strength_multiplier = _prospect_rankings_multiplier(
        season,
        round_num,
        tier_bucket,
        prospect_rankings_by_year,
    )
    score = int(
        round(
            base
            * future_discount
            * team_modifier
            * format_multiplier
            * class_strength_multiplier
            * prospect_strength_multiplier
        )
    )
    return {
        "score": score,
        "tier_bucket": tier_bucket,
        "pick_tier": f"{tier_bucket.title()} {_ordinal_round(round_num)}",
        "projected_pick_range": str(projection.get("projected_range") or f"{tier_bucket.title()} {_ordinal_round(round_num)}"),
        "base_score": int(round(base)),
        "years_out": int(years_out),
        "future_discount": float(future_discount),
        "team_modifier": float(team_modifier),
        "format_multiplier": float(format_multiplier),
        "class_strength_multiplier": float(class_strength_multiplier),
        "prospect_strength_multiplier": float(prospect_strength_multiplier),
        "slot_percentile": float(float_or_default_any(context.get("slot_percentile"), 0.5)),
        "projected_slot_percentile": float(projected_slot_percentile),
        "early_probability": float(bucket_probabilities.get("early", 0.0)),
        "mid_probability": float(bucket_probabilities.get("mid", 0.0)),
        "late_probability": float(bucket_probabilities.get("late", 0.0)),
        "projection_confidence": float(projection.get("projection_confidence") or 0.0),
        "projection_source": "team_strength_model",
    }


# Private name kept for existing importers; pick_value_components is the public one.
_pick_value_components = pick_value_components


def _projected_pick_slot(round_num: int, projected_slot_percentile: float, team_count: int) -> tuple[int, str]:
    """The pick's projected draft slot ("1.04") from its ORIGINAL owner's projected finish.

    `projected_slot_percentile` is 1.0 for the weakest projected team (earliest
    pick) and 0.0 for the strongest (last pick), the same orientation the pick
    value model uses, so this is the value model's own slot, not a second guess."""

    teams = max(1, int(team_count or 0))
    pct = _clamp_float(float_or_default_any(projected_slot_percentile, 0.5), 0.0, 1.0)
    slot = 1 + int(round((1.0 - pct) * (teams - 1)))
    slot = max(1, min(teams, slot))
    return slot, f"{int(round_num)}.{slot:02d}"


def _build_roster_pick_assets(
    league_id: str,
    rosters: List[Dict[str, Any]],
    df_summary: pd.DataFrame,
    league_settings: Dict[str, Any] | None = None,
    draft_status: Dict[str, Any] | None = None,
    class_strength_by_year: Dict[int, float] | None = None,
    prospect_rankings_by_year: Dict[int, Any] | None = None,
    adapter=None,
    odds_slot_percentiles: Mapping[int, float] | None = None,
) -> Dict[int, List[Dict[str, Any]]]:
    platform_adapter = adapter or get_sleeper_adapter()
    league = platform_adapter.get_league(league_id)
    draft_rounds = _safe_int(league.get("settings", {}).get("draft_rounds"), 4) or 4
    draft_rounds = max(1, min(draft_rounds, MAX_PICK_ROUNDS))

    traded_picks = platform_adapter.get_traded_picks(league_id)
    league_year = _safe_int(league.get("season"), season_clock.current_season()) or season_clock.current_season()
    draft_context = draft_status if isinstance(draft_status, dict) else {}
    current_pick_year = _safe_int(draft_context.get("draft_year"), league_year) or league_year
    # Redraft defaults to post-draft (no invented current-year board) unless
    # draft_status explicitly says current-year picks are still active.
    default_current_year_active = future_picks_are_trade_capital(league_settings)
    # Most callers (Trade Hub, Trade Finder, Trade Analyzer, power-rank
    # draft capital) pass no draft_status. Sleeper's league `status` only
    # becomes "in_season"/"complete" once that season's draft is done, so
    # the current-year picks are already spent. Without this check those
    # callers valued and offered spent picks all season, left out the
    # second future season, and could not resolve the pick ids
    # GET .../draft-picks (which does pass a real draft_status) hands out.
    if str(league.get("status") or "").strip().lower() in _SEASON_DRAFT_DONE_STATUSES:
        default_current_year_active = False
    if "current_year_picks_active" in draft_context:
        current_year_picks_active = bool(draft_context.get("current_year_picks_active"))
    else:
        current_year_picks_active = bool(default_current_year_active)
    if draft_context.get("draft_completed"):
        current_year_picks_active = False
    # The next rookie draft is the reference point for each pick's
    # future discount (years_out), not the calendar year.
    next_draft_year = current_pick_year if current_year_picks_active else current_pick_year + 1
    traded_seasons = {
        _safe_int(p.get("season"))
        for p in traded_picks
        if pick_is_actionable_capital(
            _safe_int(p.get("season")),
            current_pick_year=current_pick_year,
            current_year_picks_active=current_year_picks_active,
            settings=league_settings,
            as_of_year=season_clock.current_season(),
        )
    }
    seasons: set[int] = set(traded_seasons)
    if current_year_picks_active:
        seasons.add(current_pick_year)
    if future_picks_are_trade_capital(league_settings):
        start = current_pick_year if current_year_picks_active else current_pick_year + 1
        seasons.update({start, start + 1})
    seasons = sorted(year for year in seasons if year > 0)

    roster_ids = [
        _safe_int(r.get("roster_id"))
        for r in rosters
        if r.get("roster_id") is not None and _safe_int(r.get("roster_id")) > 0
    ]
    # Real win-loss record per roster + how much of the regular season has
    # been played, both already present on the `league`/`rosters` payloads
    # fetched above -- fed into _pick_team_context so a team's actual
    # standing (not just roster talent) moves its own pick's projected slot
    # and team_modifier. See _pick_team_context's docstring for the bug this
    # fixes (coridian_'s "I'm 0-2 and it's not being taken into account").
    roster_settings_by_id = {
        _safe_int(r.get("roster_id")): r.get("settings")
        for r in rosters
        if r.get("roster_id") is not None and isinstance(r.get("settings"), dict)
    }
    season_progress = _season_progress_fraction(league)
    pick_team_contexts = {
        roster_id: MappingProxyType(
            _pick_team_context(
                roster_id,
                df_summary,
                roster_record=roster_settings_by_id.get(roster_id),
                season_progress=season_progress,
                odds_percentile=(odds_slot_percentiles or {}).get(roster_id),
            )
        )
        for roster_id in dict.fromkeys(roster_ids)
    }
    owner_by_pick = {}
    for season in seasons:
        for round_num in range(1, draft_rounds + 1):
            for original_roster_id in roster_ids:
                owner_by_pick[(season, round_num, original_roster_id)] = original_roster_id

    for pick in traded_picks:
        season = _safe_int(pick.get("season"))
        round_num = _safe_int(pick.get("round"))
        original_roster_id = _safe_int(pick.get("roster_id"))
        owner_id = _safe_int(pick.get("owner_id"))
        key = (season, round_num, original_roster_id)
        if key in owner_by_pick and owner_id:
            owner_by_pick[key] = owner_id

    team_name_by_roster = {}
    for _, row in df_summary.iterrows():
        roster_id = _safe_int(row.get("roster_id"))
        if roster_id:
            team_name_by_roster[roster_id] = row.get("team_name", f"Team {roster_id}")
    assets_by_owner: Dict[int, List[Dict[str, Any]]] = {rid: [] for rid in roster_ids}
    for (season, round_num, original_roster_id), owner_id in owner_by_pick.items():
        if owner_id not in assets_by_owner:
            continue
        if not pick_is_actionable_capital(
            season,
            current_pick_year=current_pick_year,
            current_year_picks_active=current_year_picks_active,
            settings=league_settings,
            as_of_year=season_clock.current_season(),
        ):
            continue
        original_team = team_name_by_roster.get(original_roster_id, f"Team {original_roster_id}")
        owner_team = team_name_by_roster.get(owner_id, f"Team {owner_id}")
        label = f"{season} Round {round_num}"
        if owner_id != original_roster_id:
            label = f"{label} ({original_team})"
        value_details = _pick_value_components(
            season,
            round_num,
            original_roster_id,
            df_summary,
            league_settings=league_settings,
            class_strength_by_year=class_strength_by_year,
            prospect_rankings_by_year=prospect_rankings_by_year,
            team_context=pick_team_contexts[original_roster_id],
            next_draft_year=next_draft_year,
        )
        value = int(value_details["score"])
        slot_number, slot_label = _projected_pick_slot(
            round_num, value_details["projected_slot_percentile"], len(roster_ids)
        )
        assets_by_owner[owner_id].append(
            {
                "asset_type": "pick",
                "label": label,
                "score": value,
                "season": season,
                "round": round_num,
                "original_roster_id": original_roster_id,
                "owner_roster_id": owner_id,
                "original_team_name": original_team,
                "owner_team_name": owner_team,
                "pick_tier": value_details["pick_tier"],
                "projected_pick_range": value_details["projected_pick_range"],
                "tier_bucket": value_details["tier_bucket"],
                "base_score": value_details["base_score"],
                "years_out": value_details["years_out"],
                "future_discount": value_details["future_discount"],
                "team_modifier": value_details["team_modifier"],
                "format_multiplier": value_details["format_multiplier"],
                "class_strength_multiplier": value_details["class_strength_multiplier"],
                "prospect_strength_multiplier": value_details["prospect_strength_multiplier"],
                "slot_percentile": value_details["slot_percentile"],
                "projected_slot_percentile": value_details["projected_slot_percentile"],
                "projected_slot_number": slot_number,
                "projected_slot_label": slot_label,
                "early_probability": value_details["early_probability"],
                "mid_probability": value_details["mid_probability"],
                "late_probability": value_details["late_probability"],
                "projection_confidence": value_details["projection_confidence"],
                "projection_source": value_details["projection_source"],
                "is_current_year_pick": season == current_pick_year,
            }
        )

    for owner_id in assets_by_owner:
        assets_by_owner[owner_id].sort(key=lambda p: (p["season"], p["round"], -p["score"]))
    return assets_by_owner


def list_draft_pick_assets(
    league_id: str,
    df_summary: pd.DataFrame,
    league_settings: Dict[str, Any] | None = None,
    draft_status: Dict[str, Any] | None = None,
    class_strength_by_year: Dict[int, float] | None = None,
    prospect_rankings_by_year: Dict[int, Any] | None = None,
    adapter=None,
):
    platform_adapter = adapter or get_sleeper_adapter()
    rosters = platform_adapter.get_rosters(league_id)
    assets_by_owner = _build_roster_pick_assets(
        league_id,
        rosters,
        df_summary,
        league_settings=league_settings,
        draft_status=draft_status,
        class_strength_by_year=class_strength_by_year,
        prospect_rankings_by_year=prospect_rankings_by_year,
        adapter=platform_adapter,
    )
    picks = []
    for owner_id, assets in assets_by_owner.items():
        for asset in assets:
            if asset["asset_type"] == "pick":
                picks.append(asset)
    return sorted(picks, key=lambda p: (p["season"], p["round"], -p["score"]))


def _row_score(row, score_field: str = "value_score") -> int:
    value = row.get(score_field)
    if value is None:
        value = row.get("value_score", row.get("dynasty_score", 0))
    try:
        return int(float(value) or 0)
    except Exception:
        return 0


def _player_asset(
    row,
    role: str = "Flex",
    score_field: str = "value_score",
    *,
    protected: bool | None = None,
) -> Dict[str, Any]:
    asset = {
        "asset_type": "player",
        "label": str(row["name"]),
        "score": _row_score(row, score_field),
        "score_field": str(score_field),
        "source_score": row.get(score_field),
        "position": str(row.get("position") or ""),
        "team": str(row.get("team") or ""),
        "status": str(row.get("status") or ""),
        "injury_status": str(row.get("injury_status") or ""),
        "injury_level": str(
            row.get("injury_level")
            or injury_level(row.get("status"), row.get("injury_status"))
            or "healthy"
        ),
        "news_updated": row.get("news_updated"),
        "age": row.get("age"),
        "player_id": str(row.get("player_id") or ""),
        "player_tier": str(row.get("player_tier") or ""),
        "opportunity_label": str(row.get("opportunity_label") or ""),
        "opportunity_explanation": str(row.get("opportunity_explanation") or ""),
        # rankings.py's recency-backed role-direction read ("Cooling" means a
        # confirmed, multi-week usage decline, not a one-game blip — see
        # compute_recency_features/recency_trend_display). trade_hub_engine's
        # sell_high classification keys on this alongside opportunity_label.
        "workload_trend": str(row.get("workload_trend") or ""),
        "role": role,
        # 0-99 "OVR" badge alongside the tier ring — see
        # trade_hub_engine.generate_trade_idea_records' comment for how this
        # column is computed. `row.get` already returns None for any caller
        # whose pool never had the column added (gm_plan/gm_targets/live
        # draft), which is exactly "no rating available", same as every
        # other overall_rating field in the app.
        "overall_rating": row.get("overall_rating"),
    }
    asset["is_protected"] = (
        _is_core_or_protected_starter(asset)
        if protected is None
        else bool(protected)
    )
    return asset


def _pick_asset(pick: Dict[str, Any], score_multiplier: float = 1.0) -> Dict[str, Any]:
    base_score = _safe_int(pick.get("score"), 0)
    adjusted_score = max(0, int(round(base_score * float(score_multiplier or 1.0))))
    return {
        "asset_type": "pick",
        "label": pick["label"],
        "score": adjusted_score,
        "position": "PICK",
        "age": "",
        "player_id": None,
        "round": pick.get("round"),
        "season": pick.get("season"),
        "owner_roster_id": pick.get("owner_roster_id"),
        "original_roster_id": pick.get("original_roster_id"),
        "owner_team_name": pick.get("owner_team_name"),
        "original_team_name": pick.get("original_team_name"),
        "pick_tier": pick.get("pick_tier"),
        "projected_pick_range": pick.get("projected_pick_range"),
        "tier_bucket": pick.get("tier_bucket"),
        "base_score": pick.get("base_score"),
        "future_discount": pick.get("future_discount"),
        "team_modifier": pick.get("team_modifier"),
        "format_multiplier": pick.get("format_multiplier"),
        "class_strength_multiplier": pick.get("class_strength_multiplier"),
        "prospect_strength_multiplier": pick.get("prospect_strength_multiplier"),
        "slot_percentile": pick.get("slot_percentile"),
        "projected_slot_percentile": pick.get("projected_slot_percentile"),
        "projected_slot_number": pick.get("projected_slot_number"),
        "projected_slot_label": pick.get("projected_slot_label"),
        "early_probability": pick.get("early_probability"),
        "mid_probability": pick.get("mid_probability"),
        "late_probability": pick.get("late_probability"),
        "projection_confidence": pick.get("projection_confidence"),
        "projection_source": pick.get("projection_source"),
        "years_out": pick.get("years_out"),
        "is_current_year_pick": pick.get("is_current_year_pick"),
    }


def _score_assets(assets: List[Dict[str, Any]]) -> int:
    return int(sum(int(asset.get("score") or 0) for asset in assets))


# Roster spots are scarce, so the extra pieces of a RETURN bundle are worth
# less than face value: the headliner counts in full, every other piece at this
# fraction. Without it, two mid assets "add up" to a star in the Finder's
# fairness band even though they cost the user a roster spot.
PACKAGE_DEPTH_PIECE_WEIGHT = 0.85


def _package_fairness_value(assets: List[Dict[str, Any]]) -> int:
    scores = sorted((int(asset.get("score") or 0) for asset in assets), reverse=True)
    if not scores:
        return 0
    return int(round(scores[0] + PACKAGE_DEPTH_PIECE_WEIGHT * sum(scores[1:])))


def _asset_labels(assets: List[Dict[str, Any]]) -> str:
    return " + ".join(str(asset["label"]) for asset in assets)


def _first_player_asset(assets: List[Dict[str, Any]]):
    for asset in assets:
        if asset.get("asset_type") == "player":
            return asset
    return None


# Trade Finder pick-search bounds (see _build_trade_ideas_impl pattern 5):
# at most 4 selected picks -> C(4,1)+C(4,2) = 10 send packages; partner
# return pick packages drawn from that partner's top 4 picks, max 2 per
# package, capped at 6. (Pattern 5 now sizes the return by value; see
# finder_value_band.)
TRADE_FINDER_MAX_SELECTED_PICKS = 4
TRADE_FINDER_SEND_PICK_PACKAGES = 14
TRADE_FINDER_RECEIVE_PICK_PACKAGES = 6


def trade_block_pick_key(pick: Mapping[str, Any]) -> str:
    """The stable "season:round:original_roster_id" pick id -- identical to
    GET .../draft-picks' pick_id and compact_package's pick_id."""

    season = _safe_int(pick.get("season"), 0)
    round_num = _safe_int(pick.get("round"), 0)
    original = _safe_int(pick.get("original_roster_id"), 0)
    if not (season and round_num and original):
        return ""
    return f"{season}:{round_num}:{original}"


# --- Trade Finder search trace -------------------------------------------
# A Finder search used to be a black box: every candidate that failed any
# gate vanished, so "No realistic trades found" could mean "nothing near this
# value exists", "every partner declined on roster fit", "the market check
# failed" or "the Analyzer grades it as a loss for you" -- and the user got the
# same dead end for all of them. The trace counts where candidates were
# eliminated and keeps the closest non-realistic packages (never a Trust
# hard-fail) so the API can say WHY and show honest, labelled near misses.

FINDER_NEAR_MISS_LIMIT = 6

# Lower rank = closer to being a realistic trade.
_STAGE_RANK = {"analyzer": 0, "market": 1, "reasoning": 2, "partner_fit": 3, "my_fit": 4, "value_band": 5}


def selected_asset_key(asset: Mapping[str, Any]) -> str:
    """Stable identity of an asset a user selected: player id or pick id."""

    if asset.get("asset_type") == "pick":
        key = trade_block_pick_key(asset)
        return f"pick:{key}" if key else ""
    player_id = str(asset.get("player_id") or "").strip()
    return f"player:{player_id}" if player_id else ""


def missing_selected_assets(
    required: Sequence[Mapping[str, Any]], send_assets: Sequence[Mapping[str, Any]]
) -> List[str]:
    """Labels of selected assets absent from `send_assets` (empty = complete)."""

    present = {selected_asset_key(asset) for asset in send_assets}
    return [
        str(asset.get("label") or asset.get("name") or "")
        for asset in required
        if selected_asset_key(asset) not in present
    ]


class FinderSearchTrace:
    def __init__(self) -> None:
        self.funnel: Dict[str, int] = defaultdict(int)
        self.near_misses: List[tuple] = []
        self.send_value = 0
        self.send_labels: List[str] = []
        self.explicit = False
        self.roster_at_limit = False
        self.partners = 0
        self.closest_asset_gap: int | None = None
        self.closest_asset_label = ""
        self.closest_asset_partner = ""
        # Set by trade_hub_engine after Trust enforcement.
        self.enforced_closest: List[Dict[str, Any]] = []
        self.enforced_partial: List[Dict[str, Any]] = []
        # Every explicit selection is a hard constraint: `required` holds the
        # assets (players and picks) every returned package must send.
        # `blocked` lists selected assets that could not even enter the search
        # ({"label", "code", "reason"}). `partial` holds packages that clear the
        # quality bar but leave some selected asset out; they are only ever
        # shown as clearly-labelled alternatives, never as results.
        self.required: List[Dict[str, Any]] = []
        self.blocked: List[Dict[str, Any]] = []
        self.partial: List[Dict[str, Any]] = []
        self.hard_flags: Dict[str, int] = defaultdict(int)

    def count(self, stage: str, amount: int = 1) -> None:
        self.funnel[stage] += amount

    def count_hard_flags(self, flags: Sequence[str] | None) -> None:
        for flag in flags or ():
            self.hard_flags[str(flag)] += 1

    def missing_selected(self, idea: Mapping[str, Any]) -> List[str]:
        return missing_selected_assets(self.required, idea.get("send_assets") or [])

    def note_pool(self, send_value: int, partner_name: str, assets: Sequence[Mapping[str, Any]]) -> None:
        """Remember the partner asset whose value is nearest the selection."""

        for asset in assets:
            gap = abs(int(asset.get("score") or 0) - int(send_value))
            if self.closest_asset_gap is None or gap < self.closest_asset_gap:
                self.closest_asset_gap = gap
                self.closest_asset_label = str(asset.get("name") or asset.get("label") or "")
                self.closest_asset_partner = str(partner_name or "")

    def offer(self, stage: str, deficit: float, builder) -> None:
        key = (_STAGE_RANK.get(stage, 9), float(deficit))
        if len(self.near_misses) >= FINDER_NEAR_MISS_LIMIT and key >= self.near_misses[-1][0]:
            return
        idea = builder()
        if not idea:
            return
        if self.missing_selected(idea):
            # A near miss that drops a selected asset is not a near miss of
            # THIS search; the labelled partial alternatives cover that case.
            return
        idea["finder_stretch_stage"] = stage
        signature = (
            idea.get("partner_team_name"),
            tuple(sorted(str(a.get("label") or a.get("name")) for a in idea.get("send_assets") or [])),
            tuple(sorted(str(a.get("label") or a.get("name")) for a in idea.get("receive_assets") or [])),
        )
        for index, (old_key, old_idea) in enumerate(self.near_misses):
            old_sig = (
                old_idea.get("partner_team_name"),
                tuple(sorted(str(a.get("label") or a.get("name")) for a in old_idea.get("send_assets") or [])),
                tuple(sorted(str(a.get("label") or a.get("name")) for a in old_idea.get("receive_assets") or [])),
            )
            if old_sig == signature:
                if key < old_key:
                    self.near_misses[index] = (key, idea)
                    self.near_misses.sort(key=lambda row: row[0])
                return
        self.near_misses.append((key, idea))
        self.near_misses.sort(key=lambda row: row[0])
        del self.near_misses[FINDER_NEAR_MISS_LIMIT:]

    def closest_ideas(self, limit: int = 3) -> List[Dict[str, Any]]:
        """Best near misses, at most one per partner so the list is not one
        team repeated three times."""

        picked: List[Dict[str, Any]] = []
        seen_partners: set = set()
        for _key, idea in self.near_misses:
            partner = idea.get("partner_team_name")
            if partner in seen_partners:
                continue
            seen_partners.add(partner)
            picked.append(idea)
            if len(picked) >= limit:
                break
        return picked


def _idea_asset_value(assets: Sequence[Mapping[str, Any]]) -> int:
    return int(sum(int(asset.get("score") or 0) for asset in assets or []))


# A found package whose balance is worse than this for the user is a stretch
# (an overpay), not a "found" trade. Small negatives are normal on a package the
# Analyzer grades FAIR; a few hundred points is a real overpay.
FINDER_OVERPAY_GAIN = -250

_HARD_FLAG_TEXT = {
    "user_core_protection": "it would mean selling one of your cornerstone players without enough coming back",
    "protected_outgoing": "it would sell one of your protected players you did not select",
    "cornerstone_protection": "the other team would not give up its best player for that offer",
    "best_asset_problem": "the other team would be giving up its best asset without a comparable centerpiece back",
    "scarcity_problem": "premium players rarely move for depth alone",
    "throw_in_problem": "the extra pieces read as throw-ins, not real value",
    "need_leak": "it asks the other team to give up a position it needs",
    "roster_limit_pressure": "it adds more players than your roster can hold",
    "asset_quality_downgrade": "it swaps your best asset for a clearly weaker one",
    "low_pick_quality_bridge": "a late pick cannot bridge that big a drop in quality",
    "one_qb_qb_cost": "quarterbacks cost more than this offer in 1QB leagues",
    "superflex_qb_scarcity": "elite quarterbacks cost more than this offer in Superflex",
}


def _asset_list_text(labels: Sequence[str]) -> str:
    labels = [str(label) for label in labels if str(label)]
    if not labels:
        return "your selection"
    if len(labels) == 1:
        return labels[0]
    if len(labels) == 2:
        return f"{labels[0]} and {labels[1]}"
    return ", ".join(labels[:-1]) + f", and {labels[-1]}"


def finder_closest_note(idea: Mapping[str, Any]) -> Dict[str, Any]:
    """Honest one-line reason this near miss is NOT a realistic trade, and
    what would change it. Only facts the engine computed."""

    stage = str(idea.get("finder_stretch_stage") or "")
    partner = str(idea.get("partner_team_name") or "The other team")
    gap = _idea_asset_value(idea.get("receive_assets")) - _idea_asset_value(idea.get("send_assets"))
    if stage == "excludes_selection":
        left_out = [str(label) for label in idea.get("finder_missing_selected") or [] if str(label)]
        what = _asset_list_text(left_out)
        return {
            "stage": stage,
            "label": f"Without {what}",
            "reason": (
                f"This does NOT include {what}, which you selected. "
                "No package that includes everything you selected cleared the bar, so this is the closest "
                "workable deal without it."
            ),
            "value_gap": int(gap),
            "missing": left_out,
        }
    if stage == "overpay":
        reason = f"You would overpay: the balance is {int(idea.get('trade_gain') or gap):,} for you."
        added = [str(label) for label in idea.get("finder_added_assets") or [] if str(label)]
        if added:
            reason += f" It also includes {_asset_list_text(added)}, which we added and you did not select."
        return {"stage": stage, "label": "Overpay", "reason": reason, "value_gap": int(gap)}
    if stage == "analyzer":
        verdict = str(idea.get("analyzer_verdict") or "a loss").strip()
        reason = (
            f"{partner} might take it, but the Trade Analyzer grades it {verdict} for you. "
            f"{str(idea.get('posture_note') or '').strip()}"
        ).strip()
    elif stage == "market":
        reason = str(idea.get("market_realism_summary") or "").strip() or (
            f"{partner} is unlikely to see this as a balanced offer."
        )
    elif stage == "reasoning":
        reason = "Neither roster gets a clear reason to make this trade."
    elif stage == "partner_fit":
        reason = f"{partner} has no roster reason to want what you would send."
    elif stage == "my_fit":
        reason = "It does not help your roster."
    elif stage == "value_band":
        reason = f"You would need to add about {max(0, gap):,} more value to reach this."
    else:
        reason = "Not a realistic trade as it stands."
    if stage != "value_band" and gap >= _vs(600):
        reason += f" You would also be asking for about {gap:,} more than you send."
    elif stage != "value_band" and gap <= _vs(-600):
        reason += f" You would be overpaying by about {-gap:,}."
    return {"stage": stage, "label": "Stretch", "reason": reason, "value_gap": int(gap)}


def finder_found_note(idea: Mapping[str, Any]) -> Dict[str, Any] | None:
    """Note for a package that IS a result but carries something the user
    did not select: only ever a pick the engine added to make it work."""

    added = [str(label) for label in idea.get("finder_added_assets") or [] if str(label)]
    if not added:
        return None
    what = _asset_list_text(added)
    return {
        "stage": "we_added",
        "label": "We added",
        "reason": (
            f"We added {what} from your picks to make this work; you did not select it. "
            "Everything you selected is in the offer."
        ),
        "added": added,
    }


def finder_is_overpay(idea: Mapping[str, Any]) -> bool:
    return int(idea.get("trade_gain") or 0) <= _vs(FINDER_OVERPAY_GAIN)


def split_finder_results(ideas: Sequence[Mapping[str, Any]]) -> tuple[List[Mapping[str, Any]], List[Mapping[str, Any]]]:
    """(found, overpay): a negative-balance package is a stretch, not a find."""

    found = [idea for idea in ideas if not finder_is_overpay(idea)]
    overpay = [idea for idea in ideas if finder_is_overpay(idea)]
    return found, overpay


def finder_search_payload(
    trace: "FinderSearchTrace | None",
    *,
    found: int,
    closest: Sequence[Mapping[str, Any]],
    found_ideas: Sequence[Mapping[str, Any]] = (),
    overpay: int = 0,
) -> Dict[str, Any]:
    """The `search` block of GET .../trade-finder: status found / closest /
    selected_assets_blocked / none, a plain-English headline that is never
    blank, and the counted reasons. Never claims a cause the funnel did not
    measure.

    A selection is a hard constraint, so when no package can include every
    selected asset the status is `selected_assets_blocked` with a typed
    `reason` ("selected_assets_blocked: <asset> because <reason>") and the
    closest options say, per option, what they leave out."""

    partial = [idea for idea in closest if idea.get("finder_stretch_stage") == "excludes_selection"]
    payload: Dict[str, Any] = {
        "status": "found" if found else ("closest" if closest else "none"),
        "found": int(found),
        "closest": len(closest),
    }
    if trace is None:
        return payload
    funnel = dict(trace.funnel)
    value = int(trace.send_value or 0)
    labels = [label for label in trace.send_labels if label]
    selection = _asset_list_text(labels)
    both = "both " if len(labels) == 2 else "all of " if len(labels) > 2 else ""
    reasons: List[Dict[str, Any]] = []

    def add(code: str, text: str) -> None:
        reasons.append({"code": code, "count": int(funnel.get(code, 0)), "text": text})

    candidates = int(funnel.get("candidates", 0))
    if funnel.get("value_band") and not candidates and trace.closest_asset_gap is not None:
        near = f"{trace.closest_asset_label} on {trace.closest_asset_partner}" if trace.closest_asset_label else "the nearest asset"
        add(
            "value_band",
            f"No team has a player or pick priced near {selection}"
            + (f" (~{value:,})" if value else "")
            + f". The nearest is {near}, about {int(trace.closest_asset_gap):,} away.",
        )
    if funnel.get("partner_fit"):
        add(
            "partner_fit",
            f"{funnel['partner_fit']} packages near that value were dropped because the other team has no roster reason to want them.",
        )
    if funnel.get("my_fit"):
        add("my_fit", f"{funnel['my_fit']} packages near that value would not help your roster.")
    if funnel.get("reasoning") or funnel.get("market"):
        count = int(funnel.get("reasoning", 0)) + int(funnel.get("market", 0))
        add("market", f"{count} packages did not look like a trade a manager would accept.")
    if funnel.get("market_hard"):
        top_flag = max(trace.hard_flags.items(), key=lambda row: row[1])[0] if trace.hard_flags else ""
        cause = _HARD_FLAG_TEXT.get(top_flag)
        add(
            "market_hard",
            f"{funnel['market_hard']} packages failed the market-realism checks"
            + (f", mostly because {cause}." if cause else "."),
        )
    if funnel.get("analyzer"):
        add(
            "analyzer",
            f"{funnel['analyzer']} packages a team might accept grade as a loss for you in the Trade Analyzer.",
        )
    if not reasons and not candidates:
        if trace.partners:
            add("no_candidates", "There was nothing to match: no partner roster had a usable asset in range.")
        else:
            add(
                "no_candidates",
                "Nothing in this selection could be matched against another team. A pick may no longer be yours, or the player is not on your roster.",
            )
    if candidates:
        reasons.sort(key=lambda row: -int(row["count"]))
    if trace.roster_at_limit:
        reasons.append(
            {
                "code": "roster_full",
                "count": 0,
                "text": "Your roster is full, so any deal that adds a player means dropping one.",
            }
        )

    blocked: List[Dict[str, Any]] = [dict(entry) for entry in trace.blocked]
    if not found and partial:
        left_out_counts: Dict[str, int] = defaultdict(int)
        for idea in partial:
            for label in idea.get("finder_missing_selected") or []:
                left_out_counts[str(label)] += 1
        because = reasons[0]["text"].rstrip(".") if reasons else "no package that includes it clears the quality bar"
        code = reasons[0]["code"] if reasons else "no_candidates"
        for label in sorted(left_out_counts, key=lambda key: -left_out_counts[key]):
            blocked.append({"asset": label, "label": label, "code": code, "reason": because})
    for entry in blocked:
        entry.setdefault("asset", entry.get("label", ""))

    status = payload["status"]
    reason_text = ""
    if found:
        extras = []
        sweetened = sum(1 for idea in found_ideas if idea.get("finder_added_assets"))
        if sweetened:
            extras.append(f"{sweetened} of them include a pick we added, marked \"We added\".")
        if overpay:
            extras.append(
                f"{overpay} more would make you overpay, so {'it is' if overpay == 1 else 'they are'} listed separately as "
                f"{'a stretch' if overpay == 1 else 'stretches'}."
            )
        for entry in blocked:
            extras.append(f"Not used: {entry['asset']} ({entry['reason']}).")
        headline = f"Every package below includes {both}{selection}." + (" " + " ".join(extras) if extras else "")
    elif blocked:
        status = "selected_assets_blocked"
        first = blocked[0]
        reason_text = f"selected_assets_blocked: {first['asset']} because {first['reason']}"
        if partial:
            headline = (
                f"We could not build a realistic trade that includes {both}{selection}. "
                f"{reasons[0]['text'] if reasons else ''} "
                "The options below leave something out and say so."
            ).replace("  ", " ").strip()
        elif closest:
            headline = (
                f"We could not build a realistic trade that includes {both}{selection}, "
                f"because {first['reason']}. The closest options below keep everything you selected "
                "but are stretches."
            )
        else:
            headline = f"We could not build a trade that includes {first['asset']}, because {first['reason']}."
    elif reasons:
        headline = reasons[0]["text"]
        if closest:
            headline += " The closest options are below; none is a realistic offer as it stands."
    else:
        headline = "No realistic trades found for this selection right now."
    payload.update(
        {
            "status": status,
            "headline": headline,
            "selection": {"labels": labels, "value": value},
            "reasons": reasons,
            "funnel": funnel,
            "partners_checked": int(trace.partners),
            "blocked": blocked,
            "reason": reason_text,
            "overpay": int(overpay),
        }
    )
    return payload


def finder_value_band(send_value: int) -> tuple[int, int]:
    """(low, high) for _value_fits(send, receive): how much LESS / MORE than
    the selection's value a return may carry. Scales with the selection so a
    ~600 late pick is matched against ~200-1000 assets instead of being held
    to a fixed 1500+ player floor sized for first-round picks."""

    send_value = max(0, int(send_value))
    low = -int(min(_vs(1500), max(_vs(400), round(send_value * 0.30))))
    high = int(min(_vs(1200), max(_vs(400), round(send_value * 0.40))))
    return low, high


def _pick_send_posture_terms(send_assets: List[Dict[str, Any]], my_shape: Mapping[str, Any]) -> tuple[int, int]:
    """(fit_priority term, my-side fit term) that merely reflect the user's
    posture disliking pick sales (rebuild: -7 / -12). A user who explicitly
    ticked a pick to shop has already overridden that default, so the Finder
    adds these terms back instead of letting posture veto the user's own
    selection."""

    picks = sum(1 for asset in send_assets if asset.get("asset_type") == "pick")
    if not picks:
        return 0, 0
    strategy = normalize_team_strategy(my_shape.get("strategy") or my_shape.get("mode"))
    return posture_model.pick_sale_terms(strategy, picks)


def _has_pick(assets: List[Dict[str, Any]]) -> bool:
    return any(asset.get("asset_type") == "pick" for asset in assets)


def _player_assets(assets: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    return [asset for asset in assets if asset.get("asset_type") == "player"]


def _pick_assets(assets: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    return [asset for asset in assets if asset.get("asset_type") == "pick"]


def _is_surplus_asset(shape: Dict[str, Any], asset: Dict[str, Any]) -> bool:
    """Whether this exact player is one the need model calls surplus on this team."""

    if asset.get("asset_type") == "pick":
        return False
    pos = str(asset.get("position") or "").upper()
    ids = (shape.get("surplus_player_ids") or {}).get(pos) or ()
    return str(asset.get("player_id") or "") in {str(i) for i in ids}


def _surplus_positions_moved(shape: Dict[str, Any], assets: List[Dict[str, Any]]) -> set[str]:
    """Positions this side is "moving from surplus": the package must contain a
    player the model calls surplus there. A room being surplus is not enough
    (a starter, a pick or a player at another position says nothing about it)."""

    return {
        str(asset.get("position") or "").upper()
        for asset in _player_assets(assets)
        if _is_surplus_asset(shape, asset)
    }


def _asset_positions(assets: List[Dict[str, Any]]) -> set[str]:
    return {
        str(asset.get("position") or "").upper()
        for asset in _player_assets(assets)
        if str(asset.get("position") or "").upper() in CORE_POSITIONS
    }


def _asset_avg_age(assets: List[Dict[str, Any]]) -> float | None:
    ages = []
    for asset in _player_assets(assets):
        try:
            age = float(asset.get("age") or 0)
        except Exception:
            age = 0
        # Skip the age-99 "unknown birth date" placeholder (see
        # team_eval.MAX_KNOWN_PLAYER_AGE).
        if 0 < age <= MAX_KNOWN_PLAYER_AGE:
            ages.append(age)
    if not ages:
        return None
    return float(sum(ages) / len(ages))


def _asset_age_pairs(assets: List[Dict[str, Any]]) -> List[tuple[str, Any]]:
    """(position, age) for each player asset with a usable age (the canonical
    age curve is position-aware, so positions travel with the ages)."""

    pairs: List[tuple[str, Any]] = []
    for asset in _player_assets(assets):
        try:
            age = float(asset.get("age") or 0)
        except Exception:
            age = 0
        if 0 < age <= MAX_KNOWN_PLAYER_AGE:
            pairs.append((str(asset.get("position") or "").upper(), age))
    return pairs


def _asset_age_band(assets: List[Dict[str, Any]]) -> str:
    """young / prime / old / unknown for a package, from the canonical age curve
    (legacy 24/25 and 28 cutoffs when DYNASTYGM_CANONICAL_AGE_CURVE is off)."""

    return age_profile.group_band(
        _asset_age_pairs(assets), legacy_avg=_asset_avg_age(assets),
        legacy_old=age_profile.LEGACY_GROUP_OLD_AVG_AGE, legacy_young=age_profile.LEGACY_GROUP_YOUNG_AVG_AGE
    )


def _asset_age(asset: Dict[str, Any]) -> float:
    try:
        return float(asset.get("age") or 0.0)
    except Exception:
        return 0.0


def _asset_tier_rank(asset: Dict[str, Any]) -> int:
    return int(TIER_MARKET_RANK.get(str(asset.get("player_tier") or "").strip().lower(), 0))


def _is_throw_in_asset(asset: Dict[str, Any]) -> bool:
    if asset.get("asset_type") != "player":
        return False
    score = int(asset.get("score") or 0)
    tier_rank = _asset_tier_rank(asset)
    age = _asset_age(asset)
    opportunity = str(asset.get("opportunity_label") or "").strip()
    if score <= _vs(1800):
        return True
    if score <= _vs(2600) and tier_rank <= 1:
        return True
    if score <= _vs(3200) and tier_rank <= 2 and opportunity in {"Buried Depth", "Handcuff"}:
        return True
    if age_profile.at_least(age, age_profile.THROW_IN_VETERAN_MIN_AGE) and score <= _vs(3200) and tier_rank <= 2:
        return True
    return False


def _is_premium_market_asset(
    asset: Dict[str, Any],
    league_settings: Dict[str, Any] | None = None,
) -> bool:
    if asset.get("asset_type") != "player":
        return False
    settings = _pick_league_settings(league_settings)
    pos = str(asset.get("position") or "").upper()
    score = int(asset.get("score") or 0)
    age = _asset_age(asset)
    tier_rank = _asset_tier_rank(asset)
    qb_format = settings.get("qb_format")

    if pos == "QB":
        if qb_format in {"Superflex", "2QB"}:
            return score >= _vs(5200) or tier_rank >= 3
        return score >= _vs(7600) or tier_rank >= 5
    if pos == "RB":
        return age_profile.at_most(age, age_profile.PREMIUM_RB_MAX_AGE) and (score >= _vs(4200) or tier_rank >= 3)
    if pos == "WR":
        return score >= _vs(5400) or tier_rank >= 4
    if pos == "TE":
        if settings.get("te_premium"):
            return score >= _vs(4200) or tier_rank >= 4
        return score >= _vs(5200) or tier_rank >= 5
    return False


def _is_cornerstone_asset(
    asset: Dict[str, Any],
    league_settings: Dict[str, Any] | None = None,
) -> bool:
    if asset.get("asset_type") != "player":
        return False
    settings = _pick_league_settings(league_settings)
    pos = str(asset.get("position") or "").upper()
    score = int(asset.get("score") or 0)
    age = _asset_age(asset)
    tier_rank = _asset_tier_rank(asset)
    opportunity = str(asset.get("opportunity_label") or "").strip()
    qb_format = settings.get("qb_format")

    if score >= _vs(9800):
        return True
    if tier_rank >= 5 and age_profile.at_most(age, age_profile.CORNERSTONE_YOUNG_MAX_AGE):
        return True
    if pos == "QB" and qb_format in {"Superflex", "2QB"} and tier_rank >= 4 and age_profile.at_most(age, age_profile.CORNERSTONE_SF_QB_MAX_AGE) and score >= _vs(7600):
        return True
    if pos == "RB" and tier_rank >= 4 and age_profile.at_most(age, age_profile.CORNERSTONE_ELITE_RB_MAX_AGE) and score >= _vs(7600) and opportunity == "Elite Opportunity":
        return True
    return False


def _qb_format_is_superflex(league_settings: Dict[str, Any] | None = None) -> bool:
    settings = _pick_league_settings(league_settings)
    return settings.get("qb_format") in {"Superflex", "2QB"} or _safe_int(settings.get("superflex_count"), 0) > 0


def _asset_tier_label(asset: Mapping[str, Any] | None) -> str:
    if not asset:
        return ""
    named = str(asset.get("player_tier") or "").strip()
    if named:
        return named
    rank = _asset_tier_rank(asset)
    if rank:
        for label, value in TIER_MARKET_RANK.items():
            if value == rank:
                return label
    score = int(asset.get("score") or 0)
    if score >= _vs(9800):
        return "elite"
    if score >= _vs(7600):
        return "star"
    if score >= _vs(5400):
        return "core starter"
    if score >= _vs(4200):
        return "starter"
    if score >= _vs(2600):
        return "contributor"
    if score >= _vs(1800):
        return "depth"
    return "developmental"


def _cornerstone_consolidation_premium(
    *,
    target_score: int,
    headliner_ratio: float,
    first_round_count: int,
) -> tuple[int, int]:
    # One formula for both sides: the Trade Analyzer credits/debits the
    # user's side with the same premium (modules.trade_grade).
    required, unmet = trade_grade.cornerstone_consolidation_premium(
        target_score=target_score,
        headliner_ratio=headliner_ratio,
        first_round_count=first_round_count,
    )
    league_scale = value_scale.scale()
    if league_scale != 1.0:
        # The premium is a rate on the target (scale-free); only the per-first credit is an absolute number.
        credit = max(0, int(first_round_count)) * trade_grade.CONSOLIDATION_FIRST_ROUND_CREDIT * league_scale
        unmet = max(0, int(round(required - credit)))
    return required, unmet


def _explicit_acquisition_quality_score(
    send_assets: List[Dict[str, Any]],
    receive_assets: List[Dict[str, Any]],
    *,
    market_context: Mapping[str, Any] | None = None,
    fit_context: Mapping[str, Any] | None = None,
    league_settings: Dict[str, Any] | None = None,
) -> int:
    market = market_context or {}
    fit = fit_context or {}
    settings = _pick_league_settings(league_settings)
    send_players = sorted(_player_assets(send_assets), key=_asset_score, reverse=True)
    receive_players = sorted(_player_assets(receive_assets), key=_asset_score, reverse=True)
    send_picks = _pick_assets(send_assets)
    firsts = sum(1 for asset in send_picks if _safe_int(asset.get("round"), 99) == 1)
    quality = int(market.get("score") or 0)
    headliner = send_players[0] if send_players else None
    target = receive_players[0] if receive_players else None
    headliner_pos = str((headliner or {}).get("position") or "").upper()
    target_pos = str((target or {}).get("position") or "").upper()
    ratio = float(market.get("headliner_ratio") or 0.0)
    if headliner and target and not ratio:
        out_score = max(1, _asset_score(target))
        ratio = _asset_score(headliner) / out_score

    if headliner_pos == "QB" and target_pos and target_pos != "QB":
        if _qb_format_is_superflex(settings) and (
            _is_premium_market_asset(headliner, settings) or _asset_score(headliner) >= _vs(7000)
        ):
            quality -= 38
        else:
            quality -= 8
    elif headliner and target_pos in {"RB", "WR", "TE"} and headliner_pos in {"RB", "WR", "TE"}:
        if _asset_score(headliner) >= _vs(5000) and firsts >= 1:
            quality += 18
        if firsts >= 2:
            quality += 10
    if firsts:
        quality += min(12, firsts * 5)
    quality -= max(0, len(send_assets) - 3) * 7
    if ratio < 0.5 and firsts < 2:
        quality -= 14
    quality += max(-8, min(12, int(fit.get("partner_score") or 0)))
    quality += int(market.get("positional_market_adjustment") or 0)
    return int(quality)


def _target_player_sort_key(idea: Dict[str, Any]) -> tuple:
    source = str(idea.get("hub_search_source") or "primary")
    source_rank = 2 if source == "primary" else 1 if source == "expanded" else 0
    return (
        source_rank,
        int(idea.get("acquisition_quality_score") or 0),
        -len(idea.get("send_assets") or []),
        *_trade_surface_sort_key(idea),
    )


def _fit_grade_label(fit_context: Dict[str, Any] | None) -> str:
    context = fit_context or {}
    total = int(context.get("score") or 0)
    partner = int(context.get("partner_score") or 0)
    if total >= 18 and partner >= 8:
        return "Strong"
    if total >= 10 and partner >= 4:
        return "Solid"
    if total >= 4 and partner > 0:
        return "Thin"
    return "Weak"


def _market_realism_tone(score: int) -> str:
    if score >= MARKET_REALISM_LIKELY_MIN:
        return "Likely"
    if score >= MARKET_REALISM_PLAUSIBLE_MIN:
        return "Plausible"
    if score >= MARKET_REALISM_THIN_MIN:
        return "Thin"
    return "Unlikely"


def _trade_confidence_label(score: int) -> str:
    if score >= TRADE_CONFIDENCE_HIGH_MIN:
        return "High"
    if score >= TRADE_CONFIDENCE_MEDIUM_MIN:
        return "Medium"
    return "Low"


def _trade_confidence_context(
    *,
    fit_context: Dict[str, Any] | None = None,
    market_context: Dict[str, Any] | None = None,
    reasoning_tags: List[str] | None = None,
    reasoning_summary: str = "",
) -> Dict[str, Any]:
    fit = fit_context or {}
    market = market_context or {}
    fit_score = int(fit.get("score") or 0)
    my_fit_score = int(fit.get("my_score") or 0)
    partner_fit_score = int(fit.get("partner_score") or 0)
    market_score = int(market.get("score") or 0)
    primary_reason_hits = sum(1 for tag in (reasoning_tags or []) if tag in PRIMARY_REASON_TAGS)
    has_reasoning = bool(str(reasoning_summary or "").strip())

    confidence_score = int(round(market_score * 0.62))
    confidence_score += max(-10, min(18, fit_score))
    confidence_score += max(0, min(12, partner_fit_score * 2))
    confidence_score += min(8, primary_reason_hits * 4)
    if has_reasoning:
        confidence_score += 4
    if market_score < MARKET_REALISM_PLAUSIBLE_MIN:
        confidence_score -= 12
    if bool(market.get("hard_fail")):
        confidence_score = 0
    try:
        value_delta = int(market.get("value_delta") or 0)
    except Exception:
        value_delta = 0
    if "Temporary Injury Need" in set(reasoning_tags or []) and value_delta < _vs(-700):
        confidence_score -= 24 if value_delta < _vs(-1200) else 18

    market_flags = set(market.get("flags") or [])
    if "protected_outgoing_override" in market_flags:
        confidence_score = min(confidence_score, TRADE_CONFIDENCE_HIGH_MIN - 1)
    if "superflex_qb_scarcity" in market_flags:
        confidence_score = min(confidence_score, TRADE_CONFIDENCE_MEDIUM_MIN - 1)
    if "consolidation_premium" in market_flags:
        confidence_score = min(confidence_score, TRADE_CONFIDENCE_HIGH_MIN - 1)
    # A lopsided offer is never "High": the partner is the one who has to say yes.
    edge_ratio = float(market.get("user_edge_ratio") or 0.0)
    if bool(market.get("partner_lopsided")):
        confidence_score = min(confidence_score, TRADE_CONFIDENCE_MEDIUM_MIN - 1)
    elif edge_ratio > PARTNER_EDGE_HIGH_CONFIDENCE_RATIO:
        confidence_score = min(confidence_score, TRADE_CONFIDENCE_HIGH_MIN - 1)

    confidence_score = max(0, min(100, confidence_score))
    confidence_label = _trade_confidence_label(confidence_score)

    surface_tier = "secondary"
    if confidence_label in {"High", "Medium"} and market_score >= MARKET_REALISM_PLAUSIBLE_MIN:
        surface_tier = "primary"

    fit_exception = (
        my_fit_score >= -8
        and not list(fit.get("my_negatives") or [])
        and value_delta >= _vs(1200)
        and "Value Arbitrage" in set(reasoning_tags or [])
    )
    headline_ready = (
        not bool(market.get("hard_fail"))
        and market_score >= TRADE_HEADLINE_REALISM_MIN
        and fit_score >= 10
        and (my_fit_score >= 0 or fit_exception)
        and partner_fit_score >= 4
        and confidence_label != "Low"
    )

    if confidence_label == "High":
        summary = "Strong fit, believable market path, and enough partner motivation to lead the board."
    elif confidence_label == "Medium":
        summary = "Useful path with a credible fit case, but acceptance still depends on timing and partner behavior."
    elif market_score < MARKET_REALISM_PLAUSIBLE_MIN:
        summary = "This path clears the engine, but the market realism is still thin enough that it should stay secondary."
    elif partner_fit_score < 4:
        summary = "Value may work, but the other manager's motivation is still light."
    else:
        summary = "The package is viable, but the recommendation confidence is not strong enough to headline."

    return {
        "score": confidence_score,
        "label": confidence_label,
        "summary": summary,
        "surface_tier": surface_tier,
        "headline_ready": headline_ready,
        "headline_fit_exception": fit_exception,
    }


def _trade_surface_sort_key(idea: Dict[str, Any]) -> tuple[int, int, int, int, int, int, int, int]:
    confidence_rank = {
        "Low": 0,
        "Medium": 1,
        "High": 2,
    }.get(str(idea.get("trade_confidence_label") or "Low"), 0)
    return (
        1 if bool(idea.get("trade_headline_ready")) else 0,
        1 if str(idea.get("trade_surface_tier") or "secondary") == "primary" else 0,
        confidence_rank,
        int(idea.get("market_realism_score") or 0),
        int(idea.get("fit_score") or 0),
        int(idea.get("partner_fit_score") or 0),
        int(idea.get("strategy_fit_score") or 0),
        int(idea.get("priority") or 0),
    )


def posture_surface_sort_key(idea: Dict[str, Any]) -> tuple:
    """Surface order with team posture in front: ideas that fit the team's
    status (a contender's lineup gains, a rebuild's future value) first, ideas
    that cost it last. Ungraded ideas rank neutral, i.e. the plain surface key."""

    return (*trade_posture.sort_rank(idea), *_trade_surface_sort_key(idea))


# Mutual acceptability: the partner's side of the same trade.
#
# A trade idea is only worth showing if the other manager could say yes. The
# partner's value loss (what they give up minus what they get, as a share of
# what they give up) is judged against a cap that moves with three real
# signals: does the partner NEED what they would receive (position need /
# surplus), what their posture is (contender / rebuilder, the same strategy the
# rest of the engine reads), and the age fit of the players they would receive.
PARTNER_EDGE_BASE_CAP = 0.06
PARTNER_EDGE_MAX_CAP = 0.09
# Hard ceiling on partner loss no matter the adjustments or the absolute floor.
PARTNER_EDGE_HARD_CEILING = 0.12
PARTNER_EDGE_SOFT_RATIO = 0.04
PARTNER_EDGE_MIN_ABS = 200
PARTNER_EDGE_HIGH_CONFIDENCE_RATIO = 0.05


def partner_acceptance_context(
    *,
    send_assets: List[Dict[str, Any]],
    receive_assets: List[Dict[str, Any]],
    partner_shape: Mapping[str, Any],
    send_score: int,
    receive_score: int,
) -> Dict[str, Any]:
    """The partner's view: how much they lose, how much they could tolerate, and why.

    `send_assets` is what the USER sends (the partner receives); `receive_assets`
    is what the user gets (the partner gives up)."""

    shape = dict(partner_shape or {})
    strategy = normalize_team_strategy(shape.get("strategy") or shape.get("mode"))
    rebuilding = strategy in {"rebuild", "tank"}
    contending = strategy in {"contender", "fringe_contender"}
    partner_needs = {str(p).upper() for p in (shape.get("needs") or [])}
    surplus_ids = shape.get("surplus_player_ids") or {}

    incoming_players = _player_assets(send_assets)
    incoming_positions = _asset_positions(send_assets)
    need_hits = incoming_positions & partner_needs
    surplus_positions = {
        pos for pos in incoming_positions
        if pos not in partner_needs and (surplus_ids.get(pos) or ())
    }
    incoming_age = _asset_avg_age(send_assets)
    gives_picks = bool(_pick_assets(receive_assets))
    gets_picks = bool(_pick_assets(send_assets))

    # Rarely-started signal (partner side only): what the partner gives up is
    # counted a little lower for a player he keeps benching. Capped, silent on
    # any problem, and it never changes a base value, grade or market value.
    start_note = ""
    try:
        rare_map = shape.get("manager_start_rates") or {}
        if rare_map and receive_score > 0:
            trim = 0.0
            best = None
            for asset in _player_assets(receive_assets):
                entry = rare_map.get(str(asset.get("player_id")))
                share = manager_start_rate.discount_for(entry)
                if share > 0:
                    trim += share * max(0, int(asset.get("score") or 0))
                    if best is None or share > best[0]:
                        best = (share, asset, entry)
            trim = min(trim, manager_start_rate.MAX_ADJUST * receive_score)
            if trim > 0 and best is not None:
                receive_score = int(round(receive_score - trim))
                start_note = manager_start_rate.note_for(
                    str(best[1].get("label") or best[1].get("name") or "He"),
                    best[2],
                    str(shape.get("manager_team_name") or ""),
                )
    except Exception:
        start_note = ""

    user_edge = int(receive_score) - int(send_score)
    ratio = (user_edge / receive_score) if receive_score > 0 else 0.0

    cap = PARTNER_EDGE_BASE_CAP
    age_fit = "unknown"
    if incoming_players:
        if need_hits:
            cap += 0.03
        else:
            cap -= 0.02
            if surplus_positions:
                cap -= 0.02
    if incoming_age:
        age_band = _asset_age_band(send_assets)
        if rebuilding:
            if age_band == "old":
                cap -= 0.03
                age_fit = "poor"
            elif age_band == "young":
                cap += 0.02
                age_fit = "good"
        elif contending:
            if age_band == "young" and not need_hits:
                cap -= 0.01
                age_fit = "poor"
            elif age_band == "prime" or (
                not age_profile.enabled() and age_profile.within(incoming_age, age_profile.LEGACY_PRIME_AGES)
            ):
                age_fit = "good"
    # A rebuilder parting with a pick for a player, no pick back, is the
    # hardest sell; a contender spending a pick on a need is the easiest.
    if gives_picks and not gets_picks and incoming_players:
        if rebuilding:
            cap -= 0.03
        elif contending and need_hits:
            cap += 0.01
    # Partner roster age / pick stash / trade habits (handshakes 3-5): a small,
    # bounded nudge; it can move the cap only when two factors agree, never past
    # the max cap, and never past the hard ceiling below.
    context_adjust = partner_context.adjustment(
        ctx=shape.get("partner_context"),
        send_assets=send_assets,
        receive_assets=receive_assets,
        incoming_age_band=_asset_age_band(send_assets) if incoming_age else "unknown",
        existing_age_fit=age_fit,
        team_count=int(shape.get("partner_team_count") or 12),
    )
    base_cap = max(0.0, min(PARTNER_EDGE_MAX_CAP, cap))
    cap += float(context_adjust["cap_shift"])
    cap = max(0.0, min(PARTNER_EDGE_MAX_CAP, cap))

    # The absolute floor keeps tiny trades from failing on a handful of points,
    # but it may never let the partner lose more than the hard ceiling.
    def _allowed(edge_cap: float) -> int:
        # Flag ON keeps the allowed edge unrounded: rounding a derived points figure to a whole number moves a trade
        # across the cap on a half-point, which breaks invariance to a uniform rescale of the league's values.
        whole = (lambda x: x) if value_scale.active() else (lambda x: int(round(x)))
        out = max(_vs(PARTNER_EDGE_MIN_ABS), whole(edge_cap * max(0, receive_score)))
        return min(out, whole(PARTNER_EDGE_HARD_CEILING * max(0, receive_score)))

    allowed_edge = _allowed(cap)
    # The lopsided verdict (a -10 realism penalty plus a hard fail) is a cliff, so
    # it is decided on the cap WITHOUT the partner-context shift. Otherwise a +1pp
    # cap move could flip it and swing realism by 10+ points, breaking the
    # documented +/-COMBINED_MAX_POINTS budget on partner context. The shift is
    # already expressed in ``context_adjust["points"]`` (cap_shift = points * k),
    # so the context still counts once, inside its bound.
    lopsided = user_edge > _allowed(base_cap)
    penalty = 0
    if ratio > PARTNER_EDGE_SOFT_RATIO:
        penalty = int(round((ratio - PARTNER_EDGE_SOFT_RATIO) * 100 * 1.5))
    if incoming_players and not need_hits and ratio > 0.02:
        penalty += 4

    result = {
        "user_edge": user_edge,
        "user_edge_ratio": round(float(ratio), 4),
        "edge_cap": round(float(cap), 4),
        "allowed_edge": allowed_edge,
        "allowed_edge_base": _allowed(base_cap),
        "lopsided": lopsided,
        "penalty": int(penalty),
        "need_hits": sorted(need_hits),
        "no_need_positions": sorted(incoming_positions - partner_needs),
        "surplus_positions": sorted(surplus_positions),
        "strategy": strategy,
        "age_fit": age_fit,
        "incoming_age": incoming_age,
        "context_adjust": context_adjust,
    }
    if start_note:
        result["rarely_started_note"] = start_note
    return result


def partner_reason_text(context: Mapping[str, Any]) -> str:
    """One short, neutral line on why the idea does or does not fit the partner."""

    parts: List[str] = []
    need_hits = list(context.get("need_hits") or [])
    if need_hits:
        parts.append(f"Fills their {_format_pos_list(need_hits)} hole")
    else:
        light = list(context.get("surplus_positions") or []) or list(context.get("no_need_positions") or [])
        if light:
            parts.append(f"Light fit: no {_format_pos_list(light)} need")
    strategy = str(context.get("strategy") or "")
    if strategy in {"contender", "fringe_contender"}:
        parts.append("they're contending")
    elif strategy in {"rebuild", "tank"}:
        age_note = {"poor": ", older piece", "good": ", younger piece"}.get(str(context.get("age_fit") or ""), "")
        parts.append(f"they're rebuilding{age_note}")
    parts = parts[:2]
    context_note = str((context.get("context_adjust") or {}).get("note") or "")
    if context_note:
        parts.append(context_note)
    start_note = str(context.get("rarely_started_note") or "")
    if start_note:
        parts.append(start_note)
    return " · ".join(parts)


def evaluate_trade_market_realism(
    *,
    send_assets: List[Dict[str, Any]],
    receive_assets: List[Dict[str, Any]],
    my_shape: Dict[str, Any],
    partner_shape: Dict[str, Any],
    partner_name: str,
    partner_profile: Dict[str, Any] | None = None,
    league_settings: Dict[str, Any] | None = None,
    send_score: int | None = None,
    receive_score: int | None = None,
    explicit_player_focus: bool = False,
    focused_player_ids: Sequence[str] | None = None,
    explicit_acquisition_target: bool = False,
    selection_driven: bool = False,
) -> Dict[str, Any]:
    partner_profile = partner_profile or {}
    focused_ids = {
        str(player_id).strip()
        for player_id in (focused_player_ids or [])
        if str(player_id).strip()
    }
    score = 58
    roster_note = ""
    positives: List[str] = []
    negatives: List[str] = []
    flags: List[str] = []
    hard_fail_flags: List[str] = []

    send_players = sorted(_player_assets(send_assets), key=lambda asset: int(asset.get("score") or 0), reverse=True)
    receive_players = sorted(_player_assets(receive_assets), key=lambda asset: int(asset.get("score") or 0), reverse=True)
    send_picks = _pick_assets(send_assets)
    receive_picks = _pick_assets(receive_assets)
    send_score = _score_assets(send_assets) if send_score is None else int(send_score)
    receive_score = _score_assets(receive_assets) if receive_score is None else int(receive_score)
    partner_net = send_score - receive_score
    partner_needs = set(partner_shape.get("needs") or [])
    send_positions = _asset_positions(send_assets)
    receive_positions = _asset_positions(receive_assets)
    partner_need_hits = send_positions & partner_needs
    partner_need_leaks = receive_positions & partner_needs
    partner_surplus_out = _surplus_positions_moved(partner_shape, receive_assets)
    has_first_round_pick = any(_safe_int(asset.get("round"), 99) == 1 for asset in send_picks)
    first_round_count = sum(1 for asset in send_picks if _safe_int(asset.get("round"), 99) == 1)
    partner_strategy = normalize_team_strategy(partner_shape.get("strategy") or partner_shape.get("mode"))
    net_incoming_players = len(receive_players) - len(send_players)

    if net_incoming_players > 0 and selection_driven and (
        bool(my_shape.get("roster_over_limit")) or bool(my_shape.get("roster_at_limit"))
    ):
        # The user chose what to shop, so adding a player is the point of the
        # trade, not a side effect. A full roster just means one cut when it
        # is accepted (Sleeper prompts for it); it is noted, lightly priced,
        # and never a veto. Before this a pick-for-player trade lost 20 points
        # on every full dynasty roster, which was enough to eliminate all of
        # them.
        score -= 4 + (2 * net_incoming_players)
        roster_note = "Your roster is full, so you would need to drop a player to fit this."
        flags.append("roster_spot_needed")
    elif net_incoming_players > 0 and bool(my_shape.get("roster_over_limit")):
        score -= 34 + (6 * net_incoming_players)
        negatives.append("This adds roster spots while your roster is already over the practical limit.")
        flags.append("roster_limit_pressure")
        hard_fail_flags.append("roster_limit_pressure")
    elif net_incoming_players > 0 and bool(my_shape.get("roster_at_limit")):
        score -= 16 + (4 * net_incoming_players)
        negatives.append("This adds roster pressure when the cleaner move is consolidation or a one-for-one.")
        flags.append("roster_limit_pressure")

    if partner_net >= _vs(700):
        score += 8
        positives.append(f"{partner_name} gets a clear raw-value premium.")
    elif partner_net >= _vs(250):
        score += 4
        positives.append(f"{partner_name} gets a slight raw-value premium.")
    elif partner_net <= _vs(-1200):
        score -= 12
        negatives.append(f"{partner_name} gives up materially more raw value than the return suggests.")
        flags.append("value_gap")
    elif partner_net <= _vs(-500):
        score -= 6
        negatives.append(f"{partner_name} still pays a real value premium.")
        flags.append("value_gap")

    if partner_need_hits:
        score += min(12, 6 * len(partner_need_hits))
        positives.append(f"The offer covers a real need at {_format_pos_list(partner_need_hits)}.")
    if partner_need_leaks and not (partner_need_leaks & partner_need_hits):
        score -= min(14, 7 * len(partner_need_leaks))
        negatives.append(f"It asks {partner_name} to move from a current need position.")
        flags.append("need_leak")
        if not explicit_player_focus and not explicit_acquisition_target:
            hard_fail_flags.append("need_leak")

    best_incoming_to_partner = send_players[0] if send_players else None
    best_outgoing_from_partner = receive_players[0] if receive_players else None
    incoming_best_score = int(best_incoming_to_partner.get("score") or 0) if best_incoming_to_partner else 0
    outgoing_best_score = int(best_outgoing_from_partner.get("score") or 0) if best_outgoing_from_partner else 0
    headliner_ratio = (incoming_best_score / outgoing_best_score) if incoming_best_score and outgoing_best_score else 1.0
    partner_gets_cornerstone = bool(best_incoming_to_partner and _is_cornerstone_asset(best_incoming_to_partner, league_settings))
    partner_gives_cornerstone = bool(best_outgoing_from_partner and _is_cornerstone_asset(best_outgoing_from_partner, league_settings))
    partner_gives_premium = bool(best_outgoing_from_partner and _is_premium_market_asset(best_outgoing_from_partner, league_settings))
    user_gives_cornerstone = partner_gets_cornerstone
    user_gets_cornerstone = partner_gives_cornerstone
    settings = _pick_league_settings(league_settings)
    # Explicit "acquire this player" search may overpay with premium capital.
    # Automatic boards still hard-fail the same structures.
    blockbuster_compensation = bool(
        explicit_acquisition_target
        and (
            partner_net >= 0
            or first_round_count >= 2
            or (has_first_round_pick and send_score >= int(round(receive_score * 0.88)))
        )
    )

    if best_outgoing_from_partner and best_incoming_to_partner:
        if headliner_ratio < 0.72:
            score -= 18
            negatives.append("The other side gives up the best asset without getting a comparable centerpiece back.")
            flags.append("best_asset_problem")
            if not blockbuster_compensation:
                hard_fail_flags.append("best_asset_problem")
        elif headliner_ratio < 0.85:
            score -= 8
            negatives.append("The incoming headline asset still trails the outgoing best asset by enough to matter in market perception.")
            flags.append("best_asset_problem")
        elif headliner_ratio >= 0.92:
            score += 6
            positives.append("The headline asset coming back is close enough to the outgoing best piece to pass a basic market check.")

    throw_in_count = sum(1 for asset in send_players[1:] if _is_throw_in_asset(asset))
    if len(send_players) >= 2 and len(receive_players) == 1 and throw_in_count > 0 and headliner_ratio < 0.9:
        score -= min(14, 7 * throw_in_count)
        negatives.append("Secondary pieces read more like throw-ins than real bridge value.")
        flags.append("throw_in_problem")
        if not has_first_round_pick:
            hard_fail_flags.append("throw_in_problem")
    elif len(send_players) >= 2 and len(receive_players) == 1 and headliner_ratio < 0.82 and not has_first_round_pick:
        score -= 10
        negatives.append("This is still a light two-for-one package from the other manager's point of view.")
        flags.append("throw_in_problem")
        hard_fail_flags.append("throw_in_problem")

    if partner_gives_premium:
        if headliner_ratio < 0.85 and not has_first_round_pick:
            score -= 12
            negatives.append("Premium market assets usually do not move for depth alone.")
            flags.append("scarcity_problem")
            if not blockbuster_compensation:
                hard_fail_flags.append("scarcity_problem")
        elif headliner_ratio >= 0.9 or has_first_round_pick:
            score += 4
            positives.append("The package pays a more believable premium for a scarce asset.")

    if partner_gives_cornerstone:
        if not partner_gets_cornerstone and not has_first_round_pick:
            score -= 14
            negatives.append("Cornerstone assets rarely move without a comparable cornerstone or first-round premium coming back.")
            flags.append("cornerstone_protection")
            if not blockbuster_compensation:
                hard_fail_flags.append("cornerstone_protection")
        elif not partner_gets_cornerstone and has_first_round_pick and headliner_ratio < 0.82:
            score -= 8
            negatives.append("A first helps, but the return still looks light for a cornerstone asset.")
            flags.append("cornerstone_protection")
            if not blockbuster_compensation:
                hard_fail_flags.append("cornerstone_protection")
        elif partner_gets_cornerstone:
            score += 6
            positives.append("The deal swaps one cornerstone-type asset for another, which is much closer to real market behavior.")
    if partner_gives_cornerstone and len(send_players) >= 2 and headliner_ratio < 0.88 and not has_first_round_pick:
        score -= 8
        negatives.append("This still looks light for a cornerstone-type acquisition.")
        flags.append("cornerstone_protection")
        if not blockbuster_compensation:
            hard_fail_flags.append("cornerstone_protection")

    consolidation_premium = 0
    consolidation_premium_required = 0
    if partner_gives_cornerstone:
        consolidation_premium_required, consolidation_premium = _cornerstone_consolidation_premium(
            target_score=receive_score,
            headliner_ratio=headliner_ratio,
            first_round_count=first_round_count,
        )
        if partner_net < consolidation_premium:
            shortfall = consolidation_premium - partner_net
            score -= min(20, 6 + shortfall // _vs(500))
            negatives.append("Breaking a cornerstone usually requires a clearer premium than even-value math.")
            flags.append("consolidation_premium")

    focused_send_is_cornerstone = bool(
        best_incoming_to_partner
        and user_gives_cornerstone
        and str(best_incoming_to_partner.get("player_id") or "").strip() in focused_ids
    )
    extra_unfocused_sends = [
        asset
        for asset in send_players
        if str(asset.get("player_id") or "").strip() not in focused_ids
    ]
    # The user chose to shop these players, so the protection that exists to
    # stop AUTOMATIC boards from selling a cornerstone must not veto the user's
    # own selection (the verdict still grades it honestly). It only applies
    # while every outgoing player is one the user selected.
    allow_focused_core_move = bool(explicit_player_focus and not extra_unfocused_sends)

    if user_gives_cornerstone:
        user_best_out = incoming_best_score
        user_best_in = outgoing_best_score
        user_value_delta = receive_score - send_score
        if not user_gets_cornerstone and user_value_delta < _vs(900):
            score -= 22
            negatives.append("Your cornerstone assets should not headline a deal without a comparable cornerstone or clear value premium coming back.")
            flags.append("user_core_protection")
            if not allow_focused_core_move:
                hard_fail_flags.append("user_core_protection")
        elif user_gets_cornerstone and len(send_assets) > 1 and user_value_delta < _vs(900) and user_best_in < user_best_out + _vs(1000):
            score -= 18
            negatives.append("Adding extra value on top of your cornerstone needs a much clearer tier-up to headline.")
            flags.append("user_core_protection")
            if not allow_focused_core_move:
                hard_fail_flags.append("user_core_protection")
        elif user_gets_cornerstone and user_best_in < user_best_out + _vs(350) and user_value_delta < _vs(500):
            score -= 18
            negatives.append("This asks you to move a cornerstone without a clear upgrade or enough package value back.")
            flags.append("user_core_protection")
            if not allow_focused_core_move:
                hard_fail_flags.append("user_core_protection")

    user_gives_protected = any(
        _is_core_or_protected_starter(asset)
        for asset in send_players
    )
    user_best_out = incoming_best_score
    user_best_in = outgoing_best_score
    receive_has_first = any(_safe_int(asset.get("round"), 99) == 1 for asset in receive_picks)
    receive_only_low_picks = bool(receive_picks) and all(
        _safe_int(asset.get("round"), 99) >= 3
        for asset in receive_picks
    )
    clear_headline_upgrade = bool(
        user_best_in >= user_best_out + _vs(750)
        or (
            user_gets_cornerstone
            and receive_score - send_score >= _vs(600)
            and user_best_in >= user_best_out
        )
    )

    extra_protected_sends = [
        asset
        for asset in send_players
        if _is_core_or_protected_starter(asset)
        and str(asset.get("player_id") or "").strip() not in focused_ids
    ]
    focused_protected_sends = [
        asset
        for asset in send_players
        if _is_core_or_protected_starter(asset)
        and str(asset.get("player_id") or "").strip() in focused_ids
    ]
    protected_blocks_automatic_board = bool(extra_protected_sends) or (
        bool(focused_protected_sends) and not explicit_player_focus
    )

    if protected_blocks_automatic_board and not clear_headline_upgrade:
        score -= 30
        negatives.append(
            "A protected or core outgoing asset needs a clearly superior headline asset, not a depth package bridged by picks."
        )
        flags.append("protected_outgoing")
        hard_fail_flags.append("protected_outgoing")
    elif user_gives_protected:
        score -= 6
        negatives.append("This is a major core-asset move and should remain below normal automatic recommendations.")
        flags.append("protected_outgoing_override")

    if (
        user_best_out >= _vs(4000)
        and user_best_in > 0
        and user_best_in < int(round(user_best_out * 0.78))
        and not receive_has_first
        and receive_score - send_score < _vs(1200)
    ):
        score -= 24
        negatives.append("The package replaces the best outgoing asset with a materially weaker headliner.")
        flags.append("asset_quality_downgrade")
        hard_fail_flags.append("asset_quality_downgrade")

    if (
        receive_only_low_picks
        and user_best_out >= _vs(4500)
        and user_best_in < int(round(user_best_out * 0.9))
    ):
        score -= 18
        negatives.append("A third-round-or-later pick cannot bridge a major downgrade in headline asset quality.")
        flags.append("low_pick_quality_bridge")
        hard_fail_flags.append("low_pick_quality_bridge")

    if (
        settings.get("qb_format") == "1QB"
        and best_outgoing_from_partner
        and str(best_outgoing_from_partner.get("position") or "").upper() == "QB"
        and best_incoming_to_partner
        and str(best_incoming_to_partner.get("position") or "").upper() in {"RB", "WR", "TE"}
        and (
            receive_score - send_score < _vs(700)
            or (
                len(send_assets) > 1
                and int(best_outgoing_from_partner.get("score") or 0) < int(best_incoming_to_partner.get("score") or 0) + _vs(1500)
            )
        )
    ):
        score -= 18
        negatives.append(
            "In 1QB dynasty, quarterback targets should stay low-cost unless the return is a clear value win."
            if lead_with_franchise_construction(league_settings)
            else "In a 1QB league, quarterback targets should stay low-cost unless the return is a clear value win."
        )
        flags.append("one_qb_qb_cost")
        hard_fail_flags.append("one_qb_qb_cost")

    positional_market_adjustment = 0
    incoming_pos = str((best_incoming_to_partner or {}).get("position") or "").upper()
    outgoing_pos = str((best_outgoing_from_partner or {}).get("position") or "").upper()
    if (
        incoming_pos == "QB"
        and outgoing_pos
        and outgoing_pos != "QB"
        and best_incoming_to_partner
        and (
            _is_premium_market_asset(best_incoming_to_partner, settings)
            or incoming_best_score >= _vs(7000)
        )
    ):
        if _qb_format_is_superflex(settings):
            positional_market_adjustment = -26
            negatives.append("In Superflex, an elite quarterback is scarce replacement cost, not a casual skill-position swap.")
            flags.append("superflex_qb_scarcity")
            if not explicit_acquisition_target:
                hard_fail_flags.append("superflex_qb_scarcity")
        else:
            positional_market_adjustment = -6
            flags.append("one_qb_qb_out")
        score += positional_market_adjustment

    if partner_surplus_out:
        score += min(6, 3 * len(partner_surplus_out))
        positives.append(f"{partner_name} is moving from {_format_pos_list(partner_surplus_out)} surplus.")

    if has_first_round_pick:
        score += 6
        positives.append("A first-round pick helps bridge market perception.")
    elif send_picks:
        score += 3
        positives.append("Owned picks make the bridge more believable.")

    send_age = _asset_avg_age(send_assets)
    receive_age = _asset_avg_age(receive_assets)
    if (
        partner_strategy in {"rebuild", "tank"}
        and send_age
        and receive_age
        and send_age + 1.0 < receive_age
        and lead_with_franchise_construction(league_settings)  # a younger return is a timeline fit only where there is a next season
    ):
        score += 5
        positives.append("The return gets younger, which fits the other timeline.")
    elif partner_strategy in {"contender", "fringe_contender"} and partner_need_hits and not any(is_injury_status(asset) for asset in send_players):
        score += 4
        positives.append("The return is usable right away for a contender build.")

    trading_style = str(partner_profile.get("trading_style") or "")
    asset_behavior = str(partner_profile.get("asset_behavior") or "")
    activity_level = str(partner_profile.get("activity_level") or "")

    if trading_style == "Passive Trader":
        score -= 6 if len(send_assets) + len(receive_assets) >= 3 else 2
        negatives.append(f"{partner_name} profiles as a passive trader.")
    elif trading_style in {"Aggressive Trader", "Deal Maker"}:
        score += 4
        positives.append(f"{partner_name} is more willing than average to engage on active trade offers.")
    elif trading_style == "Negotiator":
        score += 1

    if activity_level == "Quiet Manager":
        score -= 4
        negatives.append(f"{partner_name} is usually less active than the league average.")
    elif activity_level == "Highly Active":
        score += 3

    if asset_behavior == "Pick Hoarder":
        if send_picks:
            score += 6
            positives.append(f"{partner_name} tends to value future picks.")
        elif best_outgoing_from_partner and _is_premium_market_asset(best_outgoing_from_partner, league_settings):
            score -= 5
            negatives.append(f"{partner_name} usually wants picks back for premium pieces.")
    elif asset_behavior == "Consolidator":
        if len(send_players) >= 2 and len(receive_players) == 1:
            score -= 6
            negatives.append(f"{partner_name} usually prefers to consolidate depth into a better asset, not the reverse.")
        elif len(send_players) == 1 and len(receive_players) >= 2:
            score += 4
    elif asset_behavior == "Prospect Chaser" and lead_with_franchise_construction(league_settings):
        if any(age_profile.at_most(_asset_age(asset), age_profile.YOUNG_UPSIDE_MAX_AGE) for asset in send_players):
            score += 4
            positives.append(f"{partner_name} typically values younger upside profiles.")

    acceptance = partner_acceptance_context(
        send_assets=send_assets,
        receive_assets=receive_assets,
        partner_shape=partner_shape,
        send_score=send_score,
        receive_score=receive_score,
    )
    if acceptance["penalty"]:
        score -= acceptance["penalty"]
    partner_points = float(acceptance["context_adjust"]["points"])
    # Handshake 10b: rising / shrinking roles share the partner-context budget, so the
    # COMBINED shift stays inside +/-COMBINED_MAX_POINTS. Roles never touch the cap,
    # the lopsided verdict or any price (``usage_roles_targets``).
    roles_adjust = usage_roles_targets.adjustment(
        roles=my_shape.get("usage_roles"),
        my_strategy=str(my_shape.get("strategy") or my_shape.get("mode") or ""),
        my_needs=my_shape.get("needs") or (),
        send_assets=send_assets,
        receive_assets=receive_assets,
    )
    if roles_adjust["points"]:
        budget = partner_context.COMBINED_MAX_POINTS
        applied = max(-budget, min(budget, partner_points + roles_adjust["points"]))
        if applied - partner_points >= 0.25:
            positives[0:0] = roles_adjust["lines"]
        partner_points = applied
    score += partner_points
    if acceptance["lopsided"]:
        score -= 10
        negatives.append(
            f"{partner_name} would give up about {int(round(acceptance['user_edge_ratio'] * 100))}% more value than they get back."
        )
        flags.append("partner_value_loss")
        hard_fail_flags.append("partner_value_loss")

    deduped_hard_fail_flags = list(dict.fromkeys(hard_fail_flags))
    if deduped_hard_fail_flags:
        score = min(score, MARKET_REALISM_THIN_MIN - 1)

    score = max(0, min(100, int(round(score))))
    label = _market_realism_tone(score)
    summary_parts = negatives[:2] if score < MARKET_REALISM_PLAUSIBLE_MIN else positives[:1] + negatives[:1]
    summary = " ".join(summary_parts).strip()
    if not summary:
        summary = "The package clears the basic market and partner-fit checks."
    return {
        "score": score,
        "label": label,
        "summary": summary,
        "positives": positives,
        "negatives": negatives,
        "flags": flags,
        "hard_fail": bool(deduped_hard_fail_flags),
        "hard_fail_flags": deduped_hard_fail_flags,
        "roster_note": roster_note,
        "value_delta": receive_score - send_score,
        "headliner_ratio": round(float(headliner_ratio or 0.0), 4),
        "consolidation_premium": int(consolidation_premium),
        "consolidation_premium_required": int(consolidation_premium_required),
        "positional_market_adjustment": int(positional_market_adjustment),
        "partner_acceptance": acceptance,
        "partner_reason": partner_reason_text(acceptance),
        "user_edge_ratio": acceptance["user_edge_ratio"],
        "partner_lopsided": bool(acceptance["lopsided"]),
    }


def _attach_trade_assessment_fields(
    idea: Dict[str, Any],
    *,
    fit_context: Dict[str, Any] | None = None,
    market_context: Dict[str, Any] | None = None,
    waiver_guardrail: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    fit = fit_context or {}
    market = market_context or {}
    waiver_alt = waiver_guardrail or {}
    confidence = _trade_confidence_context(
        fit_context=fit,
        market_context=market,
        reasoning_tags=idea.get("reasoning_tags"),
        reasoning_summary=str(idea.get("reasoning_summary") or ""),
    )
    idea["fit_score"] = int(fit.get("score") or 0)
    idea["my_fit_score"] = int(fit.get("my_score") or 0)
    idea["partner_fit_score"] = int(fit.get("partner_score") or 0)
    idea["my_fit_positives"] = list(fit.get("my_positives") or [])
    idea["my_fit_negatives"] = list(fit.get("my_negatives") or [])
    idea["fit_grade"] = _fit_grade_label(fit)
    idea["fit_summary"] = str(fit.get("rationale") or "")
    idea["market_realism_score"] = int(market.get("score") or 0)
    idea["market_realism_label"] = str(market.get("label") or "Thin")
    idea["market_realism_summary"] = str(market.get("summary") or "")
    idea["partner_fit_reason"] = str(market.get("partner_reason") or "")
    idea["user_edge_ratio"] = float(market.get("user_edge_ratio") or 0.0)
    idea["market_realism_flags"] = list(market.get("flags") or [])
    idea["market_realism_hard_fail"] = bool(market.get("hard_fail"))
    idea["market_realism_hard_fail_flags"] = list(market.get("hard_fail_flags") or [])
    idea["trade_confidence_score"] = int(confidence.get("score") or 0)
    idea["trade_confidence_label"] = str(confidence.get("label") or "Low")
    idea["trade_confidence_summary"] = str(confidence.get("summary") or "")
    idea["trade_surface_tier"] = str(confidence.get("surface_tier") or "secondary")
    idea["trade_headline_ready"] = bool(confidence.get("headline_ready"))
    idea["trade_headline_fit_exception"] = bool(
        confidence.get("headline_fit_exception")
    )
    idea["waiver_alternative_available"] = bool(waiver_alt.get("applied"))
    idea["waiver_alternative"] = waiver_alt.get("waiver_alternative")
    idea["waiver_alternative_summary"] = str(waiver_alt.get("summary") or "")
    return idea


# Within NFL_NON_ACTIONABLE_STATUSES, the subset that reads as an
# indefinite/non-medical absence rather than a specific, recoverable injury
# with an expected return window. "Inactive" is the ambiguous catch-all
# status flagged in the PR #818/#831 audits (the real case: a season-ending
# rookie QB carried a literal `status` of "Inactive" with no defined return
# path), and "Retired"/"Historical"/"Historical Only"/"Deceased"/
# "Practice Squad" aren't injury statuses at all. Deliberately excludes
# "Injured Reserve"/"IR"/"PUP"/"NFI"/"Out" — those denote a real medical
# condition with a known-ish recovery timeline (the legitimate dynasty
# buy-low case), even when that timeline is long (e.g. a torn ACL).
_INDEFINITE_RECEIVE_STATUSES = frozenset(
    {"inactive", "retired", "historical", "historical only", "deceased", "practice squad"}
)
assert _INDEFINITE_RECEIVE_STATUSES <= NFL_NON_ACTIONABLE_STATUSES, (
    "trade_ideas._INDEFINITE_RECEIVE_STATUSES drifted from player_state_authority's "
    "canonical NFL_NON_ACTIONABLE_STATUSES"
)


def _asset_injury_profile(assets: List[Dict[str, Any]]) -> Dict[str, Any]:
    players = _player_assets(assets)
    healthy_positions = {
        str(asset.get("position") or "").upper()
        for asset in players
        if not is_injury_status(asset)
    }
    injured_positions = {
        str(asset.get("position") or "").upper()
        for asset in players
        if is_injury_status(asset)
    }
    levels = [injury_level(asset.get("status"), asset.get("injury_status")) for asset in players]
    major_players = [
        asset
        for asset in players
        if injury_level(asset.get("status"), asset.get("injury_status")) == "major"
    ]
    indefinite_players = [
        asset
        for asset in major_players
        if str(asset.get("status") or "").strip().casefold() in _INDEFINITE_RECEIVE_STATUSES
    ]
    return {
        "healthy_positions": {pos for pos in healthy_positions if pos in CORE_POSITIONS},
        "injured_positions": {pos for pos in injured_positions if pos in CORE_POSITIONS},
        "major": sum(1 for level in levels if level == "major"),
        "moderate": sum(1 for level in levels if level == "moderate"),
        "minor": sum(1 for level in levels if level == "minor"),
        # Recoverable/time-limited major-injury players only (excludes the
        # indefinite subset below) — the set eligible for a dynasty buy-low
        # read.
        "major_recoverable_players": [p for p in major_players if p not in indefinite_players],
        # Major-injury players whose literal status reads as indefinite/
        # non-medical rather than a knowable recovery timeline.
        "major_indefinite_players": indefinite_players,
    }


def _top_player_score(assets: List[Dict[str, Any]]) -> int:
    player_scores = [int(asset.get("score") or 0) for asset in _player_assets(assets)]
    return max(player_scores) if player_scores else 0


def _package_key(send_assets: List[Dict[str, Any]], receive_assets: List[Dict[str, Any]]) -> str:
    send = "|".join(sorted(str(asset["label"]) for asset in send_assets))
    receive = "|".join(sorted(str(asset["label"]) for asset in receive_assets))
    return f"{send}->{receive}"


def _make_idea(
    partner_name: str,
    send_assets: List[Dict[str, Any]],
    receive_assets: List[Dict[str, Any]],
    my_mode: str,
    partner_mode: str,
    tag: str,
    rationale: str,
    priority: int,
    reasoning_tags: List[str] | None = None,
    reasoning_summary: str = "",
    my_strategy: str = "",
    partner_strategy: str = "",
    send_score: int | None = None,
    receive_score: int | None = None,
) -> Dict[str, Any]:
    send_score = _score_assets(send_assets) if send_score is None else int(send_score)
    receive_score = _score_assets(receive_assets) if receive_score is None else int(receive_score)
    first_send = _first_player_asset(send_assets) or send_assets[0]
    first_receive = _first_player_asset(receive_assets) or receive_assets[0]

    return {
        "partner_team_name": partner_name,
        "my_player": _asset_labels(send_assets),
        "their_player": _asset_labels(receive_assets),
        "position": first_receive.get("position", ""),
        "my_score": send_score,
        "their_score": receive_score,
        "my_age": first_send.get("age", ""),
        "their_age": first_receive.get("age", ""),
        "trade_gain": int(receive_score - send_score),
        "my_mode": my_mode,
        "partner_mode": partner_mode,
        "my_strategy": team_strategy_label(my_strategy or my_mode),
        "partner_strategy": team_strategy_label(partner_strategy or partner_mode),
        "tag": tag,
        "rationale": rationale,
        "reasoning_tags": reasoning_tags or [tag],
        "reasoning_summary": reasoning_summary,
        "priority": priority,
        "my_player_id": first_send.get("player_id"),
        "their_player_id": first_receive.get("player_id"),
        "their_is_pick": first_receive.get("asset_type") == "pick",
        "send_assets": send_assets,
        "receive_assets": receive_assets,
        "send_has_pick": _has_pick(send_assets),
        "receive_has_pick": _has_pick(receive_assets),
    }


def _value_fits(send_score: int, receive_score: int, low: int | None = None, high: int | None = None) -> bool:
    low = _vs(-1200) if low is None else low
    high = _vs(1800) if high is None else high
    diff = receive_score - send_score
    return low <= diff <= high


def _normalize_pos_list(values) -> List[str]:
    return [str(value).upper() for value in values or [] if isinstance(value, str)]


def _position_value_map(
    df_team: pd.DataFrame,
    score_field: str = "value_score",
    minimums: Dict[str, int] | None = None,
) -> Dict[str, float]:
    """Per-position room value, measured on quality rather than headcount.

    The room's starters (its position minimum) count in full; at most
    ``_BENCH_DEPTH_CREDIT_SLOTS`` reserves add only their value above
    replacement level. A deep room of fillers therefore cannot outscore a
    short room with a real top end.
    """

    values: Dict[str, float] = {}
    if df_team is None or df_team.empty:
        return values
    resolved_score_field = score_field if score_field in df_team.columns else "value_score"
    resolved_minimums = minimums or POSITION_MINIMUMS
    for pos in CORE_POSITIONS:
        pos_df = df_team[df_team["position"] == pos]
        series = (
            pos_df[resolved_score_field]
            if resolved_score_field in pos_df.columns
            else pd.Series(dtype="float64")
        )
        ordered = sorted(
            pd.to_numeric(series, errors="coerce").fillna(0).tolist(), reverse=True
        )
        starters = max(1, int(resolved_minimums.get(pos, 1) or 1))
        bench = ordered[starters : starters + _BENCH_DEPTH_CREDIT_SLOTS]
        values[pos] = float(
            sum(ordered[:starters]) + sum(max(0.0, v - _vs(REPLACEMENT_LEVEL)) for v in bench)
        )
    return values


def _draft_profile(
    pick_assets: List[Dict[str, Any]],
    league_capitals: List[int] | None = None,
) -> Dict[str, Any]:
    total = int(sum(int(pick.get("score") or 0) for pick in pick_assets or []))
    firsts = sum(1 for pick in pick_assets or [] if _safe_int(pick.get("round"), 0) == 1)
    seconds = sum(1 for pick in pick_assets or [] if _safe_int(pick.get("round"), 0) == 2)
    pick_count = len(pick_assets or [])
    tier = "middle"
    if league_capitals:
        series = pd.Series(league_capitals, dtype="float64")
        q25 = float(series.quantile(0.25))
        q75 = float(series.quantile(0.75))
        if total <= q25:
            tier = "low"
        elif total >= q75:
            tier = "high"
    return {
        "draft_capital": total,
        "first_rounders": firsts,
        "second_rounders": seconds,
        "pick_count": pick_count,
        "draft_capital_tier": tier,
    }


_TEAM_SHAPE_STORE: dict[str, Dict[str, Any]] = {}
_TEAM_SHAPE_USED_AT: dict[str, float] = {}
_MAX_TEAM_SHAPES = 64
_TEAM_SHAPE_STATS: dict[str, float] = {
    "hits": 0,
    "misses": 0,
    "signature_ms": 0.0,
    "lineup_ms": 0.0,
    "injury_ms": 0.0,
    "needs_ms": 0.0,
}
_SEARCH_AUDIT: dict[str, Any] = {
    "dataframe_copies": 0,
    "universe_scans": 0,
    "roster_index_calls": 0,
    "draft_context_skipped": 0,
    "streamlit_cache_data": 0,
    "strategy_curve": "",
}


def clear_team_shape_memos() -> None:
    """Drop deterministic team-shape memos (league switch / logout)."""

    _TEAM_SHAPE_STORE.clear()
    _TEAM_SHAPE_USED_AT.clear()
    reset_player_search_audit()


def reset_player_search_audit() -> None:
    _TEAM_SHAPE_STATS.update(
        {
            "hits": 0,
            "misses": 0,
            "signature_ms": 0.0,
            "lineup_ms": 0.0,
            "injury_ms": 0.0,
            "needs_ms": 0.0,
        }
    )
    _SEARCH_AUDIT.update(
        {
            "dataframe_copies": 0,
            "universe_scans": 0,
            "roster_index_calls": 0,
            "draft_context_skipped": 0,
            "streamlit_cache_data": 0,
            "strategy_curve": "",
        }
    )


def player_search_audit_snapshot() -> dict[str, Any]:
    return {
        **{key: int(value) if key in {"hits", "misses"} else round(float(value), 3)
           for key, value in _TEAM_SHAPE_STATS.items()},
        **dict(_SEARCH_AUDIT),
        "team_shape_store": team_shape_store_size(),
        "streamlit_cache_data_absent": True,
    }


def _merge_player_search_audit(diagnostics: Dict[str, Any]) -> Dict[str, Any]:
    audit = player_search_audit_snapshot()
    diagnostics["team_shape_hits"] = audit["hits"]
    diagnostics["team_shape_misses"] = audit["misses"]
    diagnostics["team_shape_lineup_ms"] = audit["lineup_ms"]
    diagnostics["team_shape_injury_ms"] = audit["injury_ms"]
    diagnostics["team_shape_needs_ms"] = audit["needs_ms"]
    diagnostics["team_shape_signature_ms"] = audit["signature_ms"]
    diagnostics["dataframe_copies"] = audit["dataframe_copies"]
    diagnostics["universe_scans"] = audit["universe_scans"]
    diagnostics["roster_index_calls"] = audit["roster_index_calls"]
    diagnostics["draft_context_skipped"] = audit["draft_context_skipped"]
    diagnostics["strategy_curve"] = audit["strategy_curve"]
    diagnostics["streamlit_cache_data_absent"] = True
    return diagnostics


def team_shape_store_size() -> int:
    return len(_TEAM_SHAPE_STORE)


@contextmanager
def _find_block(session_state, name: str):
    """Exclusive Find-search child. No-ops when HOT_PATH session is absent."""

    if session_state is None:
        yield {"cache_status": ""}
        return
    from modules import warm_route_render as wrr

    with wrr.block(
        session_state,
        name,
        owner="explicit_player_search",
        work_kind="compute",
    ) as meta:
        yield meta


def _team_shape_signature(
    df_summary: pd.DataFrame,
    roster_id: int,
    df_team: pd.DataFrame,
    score_field: str,
    pick_assets: List[Dict[str, Any]] | None,
    league_draft_capitals: List[int] | None,
    league_settings: Dict[str, Any] | None,
    team_needs: Mapping[str, Any] | None = None,
) -> str:
    roster_key = _safe_int(roster_id)
    summary_fp: tuple[Any, ...] = ()
    if df_summary is not None and not df_summary.empty and "roster_id" in df_summary.columns:
        roster_ids = pd.to_numeric(df_summary["roster_id"], errors="coerce")
        matched = df_summary[roster_ids == roster_key]
        if not matched.empty:
            row = matched.iloc[0]
            summary_fp = (
                _safe_int(row.get("total_score")),
                str(row.get("strategy") or row.get("mode") or ""),
                str(row.get("avg_age") or ""),
            )
    team_fp: tuple[Any, ...] = ()
    if df_team is not None and not df_team.empty and "player_id" in df_team.columns:
        scores = (
            pd.to_numeric(df_team[score_field], errors="coerce").fillna(0)
            if score_field in df_team.columns
            else pd.Series(0, index=df_team.index)
        )
        team_fp = tuple(
            zip(
                df_team["player_id"].astype(str).tolist(),
                [int(value) for value in scores.tolist()],
            )
        )
    pick_fp = tuple(
        sorted(int(pick.get("score") or 0) for pick in (pick_assets or []))
    )
    settings_fp = tuple(
        sorted((str(key), str(value)) for key, value in dict(league_settings or {}).items())
    )
    payload = json.dumps(
        [
            roster_key,
            str(score_field or ""),
            summary_fp,
            team_fp,
            pick_fp,
            list(league_draft_capitals or []),
            settings_fp,
            [
                [p.get("position"), p.get("tier"), list(p.get("surplus_player_ids") or [])]
                for p in ((team_needs or {}).get("positions") or [])
            ],
        ],
        separators=(",", ":"),
        default=str,
    )
    return sha256(payload.encode("utf-8")).hexdigest()[:32]


def _index_roster_team_frames(
    df_players: pd.DataFrame,
    roster_players_map: Dict[int, List[str]],
) -> Dict[int, pd.DataFrame]:
    if df_players is None or df_players.empty or "player_id" not in df_players.columns:
        return {}
    owner: Dict[str, int] = {}
    for roster_id, player_ids in (roster_players_map or {}).items():
        rid = _safe_int(roster_id)
        if rid <= 0:
            continue
        for player_id in player_ids or []:
            key = str(player_id or "")
            if key:
                owner[key] = rid
    if not owner:
        return {}
    _SEARCH_AUDIT["roster_index_calls"] = int(_SEARCH_AUDIT.get("roster_index_calls") or 0) + 1
    mapped = df_players["player_id"].astype(str).map(owner)
    frames: Dict[int, pd.DataFrame] = {}
    for roster_id, group in df_players.groupby(mapped, sort=False):
        if pd.isna(roster_id):
            continue
        frames[int(roster_id)] = group
    return frames


_TEAM_SHAPE_WORK_COLUMNS = (
    "player_id",
    "position",
    "age",
    "years_exp",
    "status",
    "injury_status",
    "injury_risk_score",
    "news_updated",
    "name",
    "team",
    "value_score",
    "dynasty_score",
    "market_score",
    "role_score",
    "score",
    "value",
    "player_tier",
    "opportunity_label",
    "opportunity_source_flags",
    "workload_trend",
    "role",
    "role_label",
    "tier_label",
    "suggested_starter",
    "slot",
    "projected_starter",
    "depth_chart_slot",
    "depth_chart_order",
)


def _slim_team_shape_frame(df_team: pd.DataFrame, score_field: str) -> pd.DataFrame:
    """Column subset for lineup/injury/needs. Does not change row membership."""

    if df_team is None or getattr(df_team, "empty", True):
        return df_team
    wanted = [column for column in _TEAM_SHAPE_WORK_COLUMNS if column in df_team.columns]
    if score_field and score_field in df_team.columns and score_field not in wanted:
        wanted.append(str(score_field))
    if not wanted:
        return df_team
    return df_team.loc[:, wanted]


def _emit_team_shape_substages(session_state) -> None:
    if session_state is None:
        return
    from modules import warm_route_render as wrr

    audit = player_search_audit_snapshot()
    for name, key in (
        ("player_search_team_shape_signature", "signature_ms"),
        ("player_search_team_shape_lineup", "lineup_ms"),
        ("player_search_team_shape_injury", "injury_ms"),
        ("player_search_team_shape_needs", "needs_ms"),
    ):
        wrr._emit_block(
            session_state,
            name=name,
            owner="explicit_player_search",
            work_kind="compute",
            duration_ms=float(audit.get(key) or 0.0),
            cache_status="",
            exclusive=False,
        )


def _build_team_shape(
    df_summary: pd.DataFrame,
    roster_id: int,
    df_team: pd.DataFrame,
    score_field: str = "value_score",
    pick_assets: List[Dict[str, Any]] | None = None,
    league_draft_capitals: List[int] | None = None,
    league_settings: Dict[str, Any] | None = None,
    player_injury_index: dict[str, dict[str, Any]] | None = None,
    injury_index_loader=None,
    league_needs: "roster_value_model.LeagueNeeds | None" = None,
) -> Dict[str, Any]:
    team_needs = league_needs.for_roster(roster_id) if league_needs is not None else None
    signature_started = time.perf_counter()
    signature = _team_shape_signature(
        df_summary,
        roster_id,
        df_team,
        score_field,
        pick_assets,
        league_draft_capitals,
        league_settings,
        team_needs,
    )
    _TEAM_SHAPE_STATS["signature_ms"] = float(_TEAM_SHAPE_STATS["signature_ms"]) + (
        (time.perf_counter() - signature_started) * 1000.0
    )
    cached = _TEAM_SHAPE_STORE.get(signature)
    if cached is not None:
        _TEAM_SHAPE_USED_AT[signature] = time.time()
        _TEAM_SHAPE_STATS["hits"] = float(_TEAM_SHAPE_STATS["hits"]) + 1
        # Callers mutate top-level strategy/mode keys; keep the memo intact.
        return dict(cached)
    _TEAM_SHAPE_STATS["misses"] = float(_TEAM_SHAPE_STATS["misses"]) + 1
    if player_injury_index is None and injury_index_loader is not None:
        player_injury_index = injury_index_loader()
    work_team = _slim_team_shape_frame(df_team, score_field)
    metrics = get_team_vs_league(df_summary, roster_id) or {}
    strategy = normalize_team_strategy(metrics.get("strategy") or metrics.get("mode"))
    counts = (
        work_team["position"].astype(str).value_counts().to_dict()
        if work_team is not None and not work_team.empty and "position" in work_team.columns
        else {}
    )
    lineup_started = time.perf_counter()
    lineup_df = (
        suggest_optimal_lineup(work_team, league_settings, score_field=score_field)
        if work_team is not None and not work_team.empty
        else pd.DataFrame()
    )
    _TEAM_SHAPE_STATS["lineup_ms"] = float(_TEAM_SHAPE_STATS["lineup_ms"]) + (
        (time.perf_counter() - lineup_started) * 1000.0
    )
    injury_started = time.perf_counter()
    injury_context = summarize_team_injuries(
        work_team,
        lineup_df,
        player_injury_index=player_injury_index,
    )
    _TEAM_SHAPE_STATS["injury_ms"] = float(_TEAM_SHAPE_STATS["injury_ms"]) + (
        (time.perf_counter() - injury_started) * 1000.0
    )
    needs_started = time.perf_counter()
    # The one need / surplus model (modules.roster_value_model): league ranks
    # of every starter slot, depth, injuries, aging, and which bench players
    # are real surplus. A missing result is reported, never read as "covered".
    need_assessment = assessment_from_model(
        team_needs, status=league_needs.status if league_needs is not None else None
    )
    smart_needs = list(need_assessment.true_needs)
    room_coverage = room_records(team_needs)
    surplus_player_ids = {
        str(item["position"]): [str(pid) for pid in item.get("surplus_player_ids") or ()]
        for item in ((team_needs or {}).get("positions") or ())
        if item.get("surplus_player_ids")
    }
    # K/DEF run through their own shallow-room model (see roster_needs) --
    # they're never part of CORE_POSITIONS' depth-gradient need machinery --
    # but a real gap there (no startable K/DEF) belongs in the same "needs"
    # set everything else in this shape dict already reads from.
    shallow_needs, shallow_room_coverage = true_shallow_position_needs(
        work_team,
        league_settings,
    )
    _TEAM_SHAPE_STATS["needs_ms"] = float(_TEAM_SHAPE_STATS["needs_ms"]) + (
        (time.perf_counter() - needs_started) * 1000.0
    )
    injured_starter_positions = [
        str(pos).upper()
        for pos in (injury_context.get("injured_positions") or [])
        if str(pos).upper() in CORE_POSITIONS
    ]
    injury_burden = float(metrics.get("injury_burden") or injury_context.get("injury_burden") or 0.0)
    shape = {
        "mode": team_strategy_mode(strategy),
        "strategy": strategy,
        "strategy_label": team_strategy_label(strategy),
        "needs": _normalize_pos_list(
            list(dict.fromkeys(list(smart_needs) + list(shallow_needs)))
        ),
        "room_coverage": {**room_coverage, **shallow_room_coverage},
        "surplus": _normalize_pos_list(list(surplus_player_ids)),
        "surplus_player_ids": surplus_player_ids,
        "need_model_status": dict(need_assessment.model_status),
        "counts": counts,
        "minimums": _team_position_minimums(league_settings),
        "startable_counts": _startable_position_counts(work_team, score_field),
        "position_values": _position_value_map(
            work_team, score_field, _team_position_minimums(league_settings)
        ),
        "avg_age": metrics.get("avg_age"),
        "league_age_mean": metrics.get("league_age_mean"),
        "injury_burden": injury_burden,
        "injured_count": int(metrics.get("injured_count") or injury_context.get("injured_roster") or 0),
        "major_absences": int(metrics.get("major_absences") or injury_context.get("major_absences") or 0),
        "injured_starters": int(metrics.get("injured_starters") or injury_context.get("injured_starters") or 0),
        "injured_starter_positions": {
            pos for pos in injured_starter_positions if pos in CORE_POSITIONS
        },
        "health_flag": str(metrics.get("health_flag") or injury_context.get("health_flag") or "Stable"),
        "archetype": str(metrics.get("archetype") or metrics.get("archetype_label") or ""),
        "archetype_label": str(metrics.get("archetype_label") or metrics.get("archetype") or ""),
    }
    shape.update(_team_roster_size_context(df_team, league_settings))
    temporary_injury_need_positions = {
        pos
        for pos in shape["injured_starter_positions"]
        if pos not in set(shape["needs"] or [])
    }
    shape["temporary_injury_need_positions"] = temporary_injury_need_positions
    if one_season_for_settings(league_settings):  # a redraft league: no age, pick or youth terms in the fit scores and words
        shape["one_season"] = True
    shape.update(_draft_profile(pick_assets or [], league_draft_capitals or []))
    if len(_TEAM_SHAPE_STORE) >= _MAX_TEAM_SHAPES:
        oldest = min(_TEAM_SHAPE_STORE, key=lambda key: _TEAM_SHAPE_USED_AT.get(key, 0.0))
        _TEAM_SHAPE_STORE.pop(oldest, None)
        _TEAM_SHAPE_USED_AT.pop(oldest, None)
    _TEAM_SHAPE_STORE[signature] = deepcopy(shape)
    _TEAM_SHAPE_USED_AT[signature] = time.time()
    return shape


def _is_core_or_protected_starter(asset: Dict[str, Any]) -> bool:
    if asset.get("asset_type") != "player":
        return False
    if bool(asset.get("is_protected")):
        return True
    role = str(asset.get("role") or "").strip().lower()
    tier_rank = _asset_tier_rank(asset)
    score = int(asset.get("score") or 0)
    age = _asset_age(asset)
    if role in {"core", "core asset", "core starter", "untouchable", "protected"}:
        return True
    if tier_rank >= TIER_MARKET_RANK["core starter"]:
        return True
    if score >= _vs(6500):
        return True
    if age_profile.at_most(age, age_profile.CORE_YOUNG_MAX_AGE) and score >= _vs(5200):
        return True
    if tier_rank >= TIER_MARKET_RANK["starter"] and score >= _vs(5000):
        return True
    return False


def _automatic_outgoing_asset_allowed(
    asset: Dict[str, Any],
    *,
    explicit_player_focus: bool = False,
) -> bool:
    """Keep protected assets off automatic boards while allowing intentional focus flows."""
    return bool(explicit_player_focus or not _is_core_or_protected_starter(asset))


def _is_long_term_starter_asset(asset: Dict[str, Any]) -> bool:
    if asset.get("asset_type") != "player":
        return False
    tier_rank = _asset_tier_rank(asset)
    score = int(asset.get("score") or 0)
    age = _asset_age(asset)
    if tier_rank >= TIER_MARKET_RANK["core starter"]:
        return True
    if score >= _vs(6500):
        return True
    if age_profile.at_most(age, age_profile.CORE_YOUNG_MAX_AGE) and score >= _vs(5200):
        return True
    return False


def _temporary_injury_trade_guardrail(
    my_shape: Dict[str, Any],
    send_assets: List[Dict[str, Any]],
    receive_assets: List[Dict[str, Any]],
) -> Dict[str, Any]:
    temporary_positions = {
        str(pos).upper()
        for pos in (my_shape.get("temporary_injury_need_positions") or [])
        if str(pos).upper() in CORE_POSITIONS
    }
    if not temporary_positions:
        return {"applied": False, "score_delta": 0, "hard_fail": False, "tags": [], "summary": ""}

    receive_players = _player_assets(receive_assets)
    send_players = _player_assets(send_assets)
    receive_positions = _asset_positions(receive_assets)
    send_positions = _asset_positions(send_assets)
    injury_cover_positions = receive_positions & temporary_positions
    if not injury_cover_positions:
        return {"applied": False, "score_delta": 0, "hard_fail": False, "tags": [], "summary": ""}

    true_needs = set(my_shape.get("needs") or [])
    true_need_hits = receive_positions & true_needs
    incoming_best = max((int(asset.get("score") or 0) for asset in receive_players), default=0)
    outgoing_best = max((int(asset.get("score") or 0) for asset in send_players), default=0)
    incoming_long_term = any(_is_long_term_starter_asset(asset) for asset in receive_players)
    outgoing_core = any(_is_core_or_protected_starter(asset) for asset in send_players)
    same_position_cover = bool(send_positions & injury_cover_positions)
    low_cost_outgoing = (
        not send_players
        or outgoing_best <= _vs(3600)
        or all(not _is_core_or_protected_starter(asset) for asset in send_players)
    )
    strong_value_win = incoming_best >= outgoing_best + _vs(900)
    long_term_upgrade = incoming_long_term and incoming_best >= outgoing_best + _vs(350)

    tags = ["Temporary Injury Need"]
    reasons = [
        f"{_format_pos_list(injury_cover_positions)} is treated as temporary injury coverage, not a permanent roster hole."
    ]
    score_delta = -8
    hard_fail = False

    if not true_need_hits:
        tags.append("Short-Term Coverage Only")
        score_delta -= 14
        reasons.append("Prefer waiver/depth solutions unless the trade is low-cost or a clear long-term upgrade.")
    if outgoing_core and not (long_term_upgrade or strong_value_win):
        tags.append("Core Starter Protected")
        score_delta -= 45
        hard_fail = True
        reasons.append("Core starters and premium young assets are protected from short-term injury patches.")
    elif outgoing_core:
        tags.append("Core Starter Protected")
        score_delta -= 12
        reasons.append("Outgoing core value requires a clear long-term upgrade.")
    if same_position_cover and not long_term_upgrade:
        tags.append("Backup After Injury Return")
        score_delta -= 28
        hard_fail = True
        reasons.append("Same-position injury cover can become a backup once the injured starter returns.")
    elif not low_cost_outgoing and not (long_term_upgrade or strong_value_win):
        tags.append("Prefer Waiver/Depth Solution")
        score_delta -= 18
        reasons.append("The cost is too high for a temporary coverage problem.")
    if low_cost_outgoing and not outgoing_core:
        score_delta += 18
        tags.append("Low-Cost Coverage")

    return {
        "applied": True,
        "score_delta": score_delta,
        "hard_fail": hard_fail,
        "tags": tags,
        "summary": " ".join(reasons),
    }


# "Clearly outscores" margin for the waiver-alternative guardrail below --
# the same absolute-points convention _temporary_injury_trade_guardrail's
# own strong_value_win/long_term_upgrade checks already use (incoming_best
# >= outgoing_best + 900) rather than a percentage, so a flag only fires on
# a gap big enough that no reasonable valuation noise explains it away.
WAIVER_ALTERNATIVE_MARGIN = 900


def _waiver_alternative_for_need(
    position: str,
    waiver_context: Dict[str, Any] | None,
) -> Dict[str, Any] | None:
    """The best actionable, need-fit waiver option at `position` for this
    team, via the exact same ranked pool modules.waivers_logic already builds
    for the Waivers tab (select_top_waiver_opportunity ->
    rank_priority_add_candidates) -- never a second, bespoke scoring pass.
    Returns None when no waiver context was built for this run (e.g. the
    team has no true needs at all, or the league has no eligible free
    agents) or nothing at `position` clears that ranker's own bar.
    """
    if not waiver_context:
        return None
    # This same (position, roster) lookup recurs across every pattern/
    # package that targets a given need position -- memoize it on the
    # shared context dict (one per _build_trade_ideas_impl call, reused
    # across every partner) rather than re-running
    # select_top_waiver_opportunity's ranking pass each time.
    memo = waiver_context.setdefault("_memo", {})
    if position in memo:
        return memo[position]
    free_agents = waiver_context.get("free_agents")
    if free_agents is None or free_agents.empty:
        memo[position] = None
        return None
    score_field = str(waiver_context.get("score_field") or "value_score")
    selected = select_top_waiver_opportunity(
        free_agents,
        waiver_context.get("my_team_df"),
        waiver_context.get("league_settings"),
        score_field,
        needed_positions=[position],
        rosters=waiver_context.get("rosters"),
        roster_id=waiver_context.get("roster_id"),
        valued=waiver_context.get("valued"),
        posture=str(waiver_context.get("posture") or ""),
    )
    if selected is None or selected.empty:
        memo[position] = None
        return None
    name = str(selected.get("name") or "").strip()
    result = {
        "player_id": str(selected.get("player_id") or ""),
        "name": name or "a waiver free agent",
        "score": _safe_int(selected.get(score_field)),
    }
    memo[position] = result
    return result


def _waiver_alternative_guardrail(
    my_shape: Dict[str, Any],
    receive_assets: List[Dict[str, Any]],
    waiver_context: Dict[str, Any] | None,
) -> Dict[str, Any]:
    """Need-filling acquire gate: when a trade idea brings back a player at
    a position this roster has a TRUE need at (``my_shape["needs"]``), check
    whether a clearly better option already sits unclaimed on waivers before
    letting the trade suggestion stand unqualified.

    Deliberately additive, never a hard-fail -- this is the flagging sibling
    of ``_acquire_candidate_allowed`` (that gate blocks a redundant shallow-
    position acquisition outright; this one only attaches a reason the UI
    can show, the same way ``_temporary_injury_trade_guardrail``'s summary
    text gets folded into the idea's rationale). Only ever looks at true
    needs, so a pure value-for-value swap or a surplus-driven acquisition at
    a position this roster does not need is never touched -- when
    ``my_shape["needs"]`` is empty, or none of the receive side's positions
    are in it, this is a no-op.
    """
    empty_result: Dict[str, Any] = {
        "applied": False,
        "waiver_alternative": None,
        "summary": "",
        "tags": [],
    }
    if not waiver_context:
        return empty_result
    my_needs = {str(pos).upper() for pos in (my_shape.get("needs") or [])}
    if not my_needs:
        return empty_result

    best: Dict[str, Any] | None = None
    for asset in _player_assets(receive_assets):
        position = str(asset.get("position") or "").upper()
        if position not in my_needs:
            continue
        alternative = _waiver_alternative_for_need(position, waiver_context)
        if not alternative:
            continue
        target_score = _safe_int(asset.get("score"))
        if alternative["score"] < target_score + _vs(WAIVER_ALTERNATIVE_MARGIN):
            continue
        if best is None or alternative["score"] > best["alternative"]["score"]:
            best = {
                "position": position,
                "target_label": str(asset.get("label") or "this target"),
                "alternative": alternative,
            }

    if not best:
        return empty_result

    alt = best["alternative"]
    summary = (
        f"A stronger option is available on waivers: {alt['name']} ({best['position']}) "
        f"outscores {best['target_label']} without spending any trade capital."
    )
    return {
        "applied": True,
        "waiver_alternative": {
            "position": best["position"],
            "player_id": alt["player_id"],
            "name": alt["name"],
            "score": alt["score"],
        },
        "summary": summary,
        "tags": ["Waiver Alternative Available"],
    }


def _player_trade_fit(
    asset: Dict[str, Any],
    role: str,
    my_shape: Dict[str, Any],
    partner_shape: Dict[str, Any] | None = None,
) -> int:
    pos = str(asset.get("position") or "").upper()
    score = 0
    if role == "Bench":
        score += 28
    elif role == "Flex":
        score += 14
    elif role == "Core":
        score -= 40

    if pos in my_shape.get("surplus", []):
        score += 10
    if pos in my_shape.get("needs", []):
        score -= 32

    if partner_shape:
        if pos in partner_shape.get("needs", []):
            score += 18
        if pos in partner_shape.get("surplus", []):
            score -= 8

    try:
        age = float(asset.get("age") or 0)
    except Exception:
        age = 0
    if my_shape.get("one_season"):  # age is not a reason to sell or keep a player in a one-season league
        return score
    if age_profile.at_least(age, age_profile.SELL_HIGH_VETERAN_MIN_AGE):
        score += 6
    archetype = _compatible_trade_archetype(
        normalize_team_strategy(my_shape.get("strategy") or my_shape.get("mode")),
        str(my_shape.get("archetype_label") or my_shape.get("archetype") or ""),
    )
    if (
        archetype in {"Juggernaut", "Young Competitive Team", "Asset Consolidator"}
        and age_profile.at_most(age, age_profile.YOUNG_CORE_ARCHETYPE_MAX_AGE)
        and (
            _asset_tier_rank(asset) >= TIER_MARKET_RANK["core starter"]
            or int(asset.get("score") or 0) >= _vs(6000)
        )
    ):
        score -= 24
    return score


def _target_trade_fit(
    asset: Dict[str, Any],
    my_shape: Dict[str, Any],
    partner_shape: Dict[str, Any],
) -> int:
    pos = str(asset.get("position") or "").upper()
    score = 0
    if pos in my_shape.get("needs", []):
        score += 34
    if pos in my_shape.get("surplus", []):
        score -= 6
    if pos in partner_shape.get("surplus", []):
        score += 8
    if pos in partner_shape.get("needs", []):
        score -= 18
    try:
        age = float(asset.get("age") or 0)
    except Exception:
        age = 0
    my_strategy = normalize_team_strategy(my_shape.get("strategy") or my_shape.get("mode"))
    if my_shape.get("one_season"):  # no target-age taste in a one-season league
        return score
    if my_strategy in {"rebuild", "tank"} and age_profile.at_most(age, age_profile.REBUILD_TARGET_MAX_AGE):
        score += 12 if my_strategy == "tank" else 8
    if my_strategy == "retool" and age_profile.at_most(age, age_profile.RETOOL_TARGET_MAX_AGE):
        score += 5
    if team_strategy_mode(my_strategy) in {"contender", "competitive"} and age_profile.within(age, age_profile.CONTENDER_TARGET_AGES):
        score += 5
    archetype = _compatible_trade_archetype(
        my_strategy,
        str(my_shape.get("archetype_label") or my_shape.get("archetype") or ""),
    )
    if archetype in {"Juggernaut", "Young Competitive Team", "Asset Consolidator"}:
        if _asset_tier_rank(asset) >= TIER_MARKET_RANK["star"]:
            score += 10
        if age_profile.at_most(age, age_profile.YOUNG_CORE_ARCHETYPE_MAX_AGE):
            score += 4
    elif archetype == "Aging Contender" and age_profile.within(age, age_profile.AGING_CONTENDER_TARGET_AGES):
        score += 7
    return score


def _is_injured_stash_idea(idea: Mapping[str, Any]) -> bool:
    return any(
        isinstance(asset, Mapping) and asset.get("availability_framing") == "injured_stash"
        for asset in idea.get("receive_assets") or ()
    )


def _viable_target_assets(
    assets: List[Dict[str, Any]],
    team_df: pd.DataFrame,
    *,
    strategy: str,
    league_settings: Mapping[str, Any] | None,
    target_cap: int = 8,
) -> List[Dict[str, Any]]:
    """Availability + depth-role check on automatic acquisition targets (DYNASTYGM_TARGET_VIABILITY_V1, modules.target_viability).

    Players the team should not be steered toward are dropped; a cheap, young, injured or buried player a non-contender
    may hold for later stays but is tagged ``injured_stash`` (with the reason) and sorted behind every healthy fit, at
    most one per partner."""

    if not assets or team_df is None or team_df.empty or "player_id" not in team_df.columns:
        return assets
    window = trade_grade.season_window(league_settings)
    rows = {str(row.get("player_id")): row for _, row in team_df.iterrows()}
    kept: List[Dict[str, Any]] = []
    stash: List[Dict[str, Any]] = []
    for asset in assets:
        row = rows.get(str(asset.get("player_id")))
        if row is None:
            kept.append(asset)
            continue
        verdict = target_viability.assess(
            row, strategy=strategy, window=window, value=float(asset.get("score") or 0), cheap_value=float(_vs(3500)),
        )
        if verdict.verdict == "avoid":
            continue
        if verdict.note:
            asset["availability_note"] = verdict.note
        if verdict.is_stash:
            asset["availability_framing"] = "injured_stash"
            stash.append(asset)
        else:
            kept.append(asset)
    # The stash sits at the end of the window the generator actually reads (target_cap), behind every healthy fit that
    # fills it, so a rebuilder can see one without it ever leading.
    at = min(len(kept), max(target_cap - 1, 0))
    return kept[:at] + stash[:1] + kept[at:]


def _acquire_candidate_allowed(
    position: str,
    my_shape: Dict[str, Any],
    partner_shape: Dict[str, Any],
) -> bool:
    """Position-needs gate for the acquire-side candidate pool.

    Patterns that draw straight from a sorted-by-value asset list (the
    one-for-one swap and the player-plus-pick-return patterns) previously had
    no position filter at all, so a position the acquiring team already has
    adequately covered -- and isn't missing -- could still win a slot purely
    because its raw value score was decent. That's harmless for CORE
    POSITIONS, where pattern 1b's whole premise is a plain value-for-value
    swap regardless of need (a surplus RB for a surplus WR is a perfectly
    normal trade), so this intentionally stays a no-op for them.

    It isn't harmless for shallow, single-starter rooms (K/DEF): a league
    only starts one of each, so a second rostered one has no real
    roster-construction value no matter its raw score. This gate blocks a
    shallow position from the pool unless it's a true need for the acquiring
    team (no startable K/DEF) or the partner has flagged it as a surplus
    they're trying to move. Written generically off SHALLOW_POSITIONS rather
    than a hardcoded K/DEF check so any future shallow, binary-coverage
    position gets the same treatment automatically.
    """
    pos = str(position or "").upper()
    if pos not in SHALLOW_POSITIONS:
        return True
    if pos in set(my_shape.get("needs") or []):
        return True
    if pos in set(partner_shape.get("surplus") or []):
        return True
    return False


def _fit_priority(
    send_assets: List[Dict[str, Any]],
    receive_assets: List[Dict[str, Any]],
    my_shape: Dict[str, Any],
    partner_shape: Dict[str, Any],
) -> int:
    total = 0
    for asset in send_assets:
        pos = str(asset.get("position") or "").upper()
        if asset.get("asset_type") == "pick":
            my_strategy = normalize_team_strategy(my_shape.get("strategy") or my_shape.get("mode"))
            if my_strategy in {"contender", "fringe_contender"}:
                total += 6
            elif my_strategy == "retool":
                total += 1
            else:
                total -= 7
            continue
        if pos in my_shape.get("surplus", []):
            total += 5
        if pos in my_shape.get("needs", []):
            total -= 22
        if pos in partner_shape.get("needs", []):
            total += 10
    for asset in receive_assets:
        pos = str(asset.get("position") or "").upper()
        if asset.get("asset_type") == "pick":
            my_strategy = normalize_team_strategy(my_shape.get("strategy") or my_shape.get("mode"))
            if my_strategy == "tank":
                total += 16
            elif my_strategy == "rebuild":
                total += 12
            elif my_strategy == "retool":
                total += 5
            else:
                total += 2
            continue
        if pos in my_shape.get("needs", []):
            total += 24
        if pos in partner_shape.get("surplus", []):
            total += 6
        if pos in partner_shape.get("needs", []):
            total -= 14
    return total


def _startable_position_counts(
    df_team: pd.DataFrame | None, score_field: str = "value_score"
) -> Dict[str, int]:
    """Players per core position worth at least replacement level.

    Depth is about usable bodies, not roster spots: a sixth 600-value WR does
    not make a WR room deeper.
    """

    if df_team is None or df_team.empty or "position" not in df_team.columns:
        return {}
    field = score_field if score_field in df_team.columns else "value_score"
    if field not in df_team.columns:
        return {}
    values = pd.to_numeric(df_team[field], errors="coerce").fillna(0)
    positions = df_team["position"].astype(str).str.upper()
    return {
        pos: int(((positions == pos) & (values >= _vs(REPLACEMENT_LEVEL))).sum())
        for pos in CORE_POSITIONS
    }


def _asset_position_counts(
    assets: List[Dict[str, Any]], *, startable_only: bool = False
) -> Dict[str, int]:
    counts: Dict[str, int] = {}
    for asset in assets:
        if asset.get("asset_type") != "player":
            continue
        if startable_only and float(asset.get("score") or 0) < _vs(REPLACEMENT_LEVEL):
            continue
        pos = str(asset.get("position") or "").upper()
        if pos in CORE_POSITIONS:
            counts[pos] = counts.get(pos, 0) + 1
    return counts


def _join_clauses(parts: List[str]) -> str:
    items = [part for part in parts if part]
    if not items:
        return ""
    if len(items) == 1:
        return items[0]
    if len(items) == 2:
        return f"{items[0]} and {items[1]}"
    return f"{', '.join(items[:-1])}, and {items[-1]}"


def _team_fit_assessment(
    shape: Dict[str, Any],
    outgoing_assets: List[Dict[str, Any]],
    incoming_assets: List[Dict[str, Any]],
    *,
    team_label: str,
    is_you: bool,
) -> Dict[str, Any]:
    positives: List[str] = []
    negatives: List[str] = []
    score = 0

    # Depth is judged on startable players (>= replacement level) when the
    # shape carries them; older shapes fall back to raw headcount.
    startable = shape.get("startable_counts")
    outgoing_counts = _asset_position_counts(outgoing_assets, startable_only=bool(startable))
    incoming_counts = _asset_position_counts(incoming_assets, startable_only=bool(startable))
    current_counts = {
        str(pos).upper(): int(count or 0)
        for pos, count in (startable or shape.get("counts") or {}).items()
    }
    minimums = {
        str(pos).upper(): int(count or 0)
        for pos, count in (shape.get("minimums") or {}).items()
    }
    needs = set(shape.get("needs") or [])
    surplus = set(shape.get("surplus") or [])
    surplus_moved = _surplus_positions_moved(shape, outgoing_assets)

    get_verb = "get" if is_you else "gets"
    move_verb = "move" if is_you else "moves"
    use_verb = "use" if is_you else "uses"
    spend_verb = "spend" if is_you else "spends"
    give_up_verb = "give" if is_you else "gives"
    add_verb = "add" if is_you else "adds"

    for pos in CORE_POSITIONS:
        sent = outgoing_counts.get(pos, 0)
        received = incoming_counts.get(pos, 0)
        net = received - sent
        current = current_counts.get(pos, 0)
        projected = current + net
        minimum = minimums.get(pos, POSITION_MINIMUMS.get(pos, 0))

        if pos in needs and received > 0:
            score += 18
            positives.append(f"{get_verb} {pos} help")
        if pos in surplus_moved:
            score += 12
            positives.append(f"{move_verb} from {pos} surplus")

        if pos in needs and sent > received:
            score -= 26
            negatives.append(f"{give_up_verb} up players from a weak {pos} room")

        if projected < minimum and net < 0:
            score -= 18 + (6 * max(1, minimum - projected))
            negatives.append(f"create a {pos} depth problem")
        elif sent > received and projected == minimum and pos not in surplus:
            score -= 10
            negatives.append(f"thin {pos} depth")

    one_season = bool(shape.get("one_season"))  # no future capital or flexibility terms in a redraft league
    incoming_has_pick = any(asset.get("asset_type") == "pick" for asset in incoming_assets) and not one_season
    outgoing_has_pick = any(asset.get("asset_type") == "pick" for asset in outgoing_assets) and not one_season
    strategy = normalize_team_strategy(shape.get("strategy") or shape.get("mode"))
    mode = team_strategy_mode(strategy)
    if incoming_has_pick:
        if strategy == "tank":
            score += 14
            positives.append(f"{add_verb} draft capital")
        elif strategy == "rebuild":
            score += 11
            positives.append(f"{add_verb} draft capital")
        elif strategy == "retool":
            score += 6
            positives.append(f"{add_verb} future flexibility")
        elif mode == "competitive":
            score += 4
            positives.append(f"{add_verb} future flexibility")
    if outgoing_has_pick:
        if strategy == "tank":
            score -= 16
            negatives.append(f"{spend_verb} future capital")
        elif strategy == "rebuild":
            score -= 12
            negatives.append(f"{spend_verb} future capital")
        elif strategy == "retool":
            score -= 2
            negatives.append(f"{spend_verb} future flexibility")
        elif mode == "contender":
            score += 4
            positives.append(f"{use_verb} future capital to improve now")

    if not positives:
        score -= 8

    summary = ""
    if positives:
        summary = f"{team_label} {_join_clauses(positives[:2])}."

    return {
        "score": score,
        "positives": positives,
        "negatives": negatives,
        "summary": summary,
    }


def _trade_fit_context(
    my_shape: Dict[str, Any],
    partner_shape: Dict[str, Any],
    send_assets: List[Dict[str, Any]],
    receive_assets: List[Dict[str, Any]],
    partner_name: str,
) -> Dict[str, Any]:
    my_view = _team_fit_assessment(
        my_shape,
        outgoing_assets=send_assets,
        incoming_assets=receive_assets,
        team_label="You",
        is_you=True,
    )
    partner_view = _team_fit_assessment(
        partner_shape,
        outgoing_assets=receive_assets,
        incoming_assets=send_assets,
        team_label=partner_name,
        is_you=False,
    )

    combined_score = int(my_view["score"]) + int(partner_view["score"])
    rationale_parts = [part for part in [my_view["summary"], partner_view["summary"]] if part]
    return {
        "score": combined_score,
        "my_score": int(my_view["score"]),
        "partner_score": int(partner_view["score"]),
        "my_positives": list(my_view["positives"]),
        "my_negatives": list(my_view["negatives"]),
        "partner_positives": list(partner_view["positives"]),
        "partner_negatives": list(partner_view["negatives"]),
        "rationale": " ".join(rationale_parts).strip(),
    }


def _format_pos_list(values: set[str] | List[str]) -> str:
    ordered = [pos for pos in CORE_POSITIONS if pos in set(values or [])]
    return " / ".join(ordered)


def _room_need_reason(shape: Dict[str, Any], positions: set[str]) -> str:
    room_coverage = shape.get("room_coverage") or {}
    reasons = []
    for position in CORE_POSITIONS:
        if position not in positions:
            continue
        need_type = str(
            (room_coverage.get(position) or {}).get("need_type") or ""
        ).strip()
        if need_type:
            reasons.append(f"{position}: {need_type}")
    return "; ".join(reasons)


def _compatible_trade_archetype(strategy: str, archetype: str) -> str:
    strategy_key = normalize_team_strategy(strategy)
    archetype_label = str(archetype or "").strip()
    compatible = {
        "contender": {"Juggernaut", "Aging Contender", "Win-Now", "Balanced Contender"},
        "fringe_contender": {
            "Young Competitive Team",
            "One Move Away",
            "Asset Consolidator",
            "Balanced Contender",
        },
        "retool": {
            "Young Competitive Team",
            "One Move Away",
            "Asset Consolidator",
            "Retool Candidate",
        },
        "rebuild": {"Pick Hoarder", "Youth Movement", "Productive Struggle", "Full Rebuild"},
        "tank": {"Pick Hoarder", "Youth Movement", "Productive Struggle", "Full Rebuild"},
    }
    return archetype_label if archetype_label in compatible.get(strategy_key, set()) else ""


def trade_strategy_fit_context(
    my_shape: Dict[str, Any],
    send_assets: List[Dict[str, Any]],
    receive_assets: List[Dict[str, Any]],
) -> Dict[str, Any]:
    strategy = normalize_team_strategy(my_shape.get("strategy") or my_shape.get("mode"))
    one_season = bool(my_shape.get("one_season"))
    archetype = "" if one_season else _compatible_trade_archetype(  # the archetypes (youth, picks, aging) are franchise-building labels
        strategy,
        str(my_shape.get("archetype_label") or my_shape.get("archetype") or ""),
    )
    label = archetype or team_strategy_label(strategy)
    send_players = _player_assets(send_assets)
    receive_players = _player_assets(receive_assets)
    outgoing_picks = _pick_assets(send_assets)
    incoming_picks = _pick_assets(receive_assets)
    send_age = _asset_avg_age(send_assets)
    receive_age = _asset_avg_age(receive_assets)
    send_top = _top_player_score(send_assets)
    receive_top = _top_player_score(receive_assets)
    value_gap = _score_assets(receive_assets) - _score_assets(send_assets)
    consolidation = (
        len(send_players) > len(receive_players)
        and receive_top >= send_top + _vs(350)
    )
    immediate_upgrade = receive_top >= send_top + _vs(350)
    younger_return = bool(
        send_age and receive_age and receive_age + 1.0 <= send_age
    )
    older_return = bool(receive_age and receive_age >= age_profile.OLDER_RETURN_MIN_AGE)
    outgoing_young_core = any(
        _asset_age(asset) <= age_profile.YOUNG_CORE_ARCHETYPE_MAX_AGE
        and (
            _asset_tier_rank(asset) >= TIER_MARKET_RANK["core starter"]
            or str(asset.get("role") or "") == "Core"
            or int(asset.get("score") or 0) >= _vs(6000)
        )
        for asset in send_players
        if _asset_age(asset) > 0
    )

    score = 0
    reasons: List[str] = []
    risk_label = ""
    if one_season:
        if strategy in {"contender", "fringe_contender"}:
            if immediate_upgrade:
                score += 10
            reasons.append(
                f"Because this team profiles as {team_strategy_label(strategy).lower()}, this path prioritizes immediate lineup help."
            )
        else:
            if value_gap >= 0:
                score += 4
            if immediate_upgrade:
                score += 4
            reasons.append(
                f"Because this team profiles as {team_strategy_label(strategy).lower()}, this path weighs this week's lineup against the rest of the season."
            )
    elif strategy in {"rebuild", "tank"}:
        if incoming_picks:
            score += 14 if strategy == "tank" else 11
        if younger_return:
            score += 8
        if outgoing_picks:
            score -= 14 if strategy == "tank" else 10
        if older_return and not incoming_picks:
            score -= 8
            risk_label = "Timeline Risk"
        reasons.append(
            f"Because this team profiles as {team_strategy_label(strategy).lower()}, this path prioritizes picks and younger assets over short-term-only upgrades."
        )
    elif strategy in {"contender", "fringe_contender"}:
        if immediate_upgrade:
            score += 10
        if outgoing_picks and immediate_upgrade:
            score += 4
        if incoming_picks and not immediate_upgrade:
            score -= 5
        if older_return and immediate_upgrade:
            score += 3
        reasons.append(
            f"Because this team profiles as {team_strategy_label(strategy).lower()}, this path prioritizes immediate lineup help."
        )
    else:
        if value_gap >= 0:
            score += 4
        if younger_return:
            score += 5
        if outgoing_picks and not immediate_upgrade:
            score -= 6
            risk_label = "Future Value Risk"
        if incoming_picks and not receive_players:
            score -= 3
        reasons.append(
            "Because this team profiles as retooling, this path balances present help with age and future value."
        )

    if one_season:
        pass
    elif archetype in {"Juggernaut", "Young Competitive Team", "Asset Consolidator"}:
        if consolidation:
            score += 12
        if receive_top >= _vs(7000):
            score += 5
        if outgoing_young_core:
            score -= 18
            risk_label = "Young Core Risk"
        reasons = [
            f"Because this roster is a {archetype.lower()}, this path favors consolidation into premium assets without selling young core pieces cheaply."
        ]
    elif archetype == "Aging Contender":
        if immediate_upgrade:
            score += 7
        if outgoing_picks and not immediate_upgrade:
            score -= 10
            risk_label = "Age-Cliff / Future Value Risk"
        if value_gap < _vs(-700):
            score -= 6
            risk_label = risk_label or "Age-Cliff / Future Value Risk"
        reasons = [
            "Because this roster is an aging contender, this path values immediate production but requires enough win-now benefit to justify future-value risk."
        ]
    elif archetype in {"Full Rebuild", "Pick Hoarder", "Youth Movement", "Productive Struggle"}:
        if incoming_picks:
            score += 5
        if younger_return:
            score += 4
        if outgoing_young_core:
            score -= 16
            risk_label = "Young Core Risk"
        reasons = [
            f"Because this roster is a {archetype.lower()}, this path protects young core value and favors future flexibility."
        ]
    elif archetype in {"Balanced Contender", "Retool Candidate", "One Move Away"}:
        if value_gap >= 0:
            score += 3
        if abs(value_gap) > _vs(1400):
            score -= 6

    if value_gap <= _vs(-1800):
        score = min(score, -8)
    elif value_gap <= _vs(-1000):
        score = min(score, 0)

    score = max(-18, min(18, int(score)))
    return {
        "score": score,
        "strategy": strategy,
        "strategy_label": team_strategy_label(strategy),
        "archetype": archetype,
        "profile_label": label,
        "reason": reasons[0] if reasons and score != 0 else "",
        "risk_label": risk_label,
        "applied": bool(score),
    }


def _apply_strategy_context_to_idea(
    idea: Dict[str, Any],
    reasoning: Dict[str, Any],
    my_shape: Dict[str, Any],
) -> Dict[str, Any]:
    idea["strategy_fit_score"] = int(reasoning.get("strategy_fit_score") or 0)
    idea["strategy_fit_reason"] = str(reasoning.get("strategy_fit_reason") or "")
    idea["strategy_archetype"] = str(reasoning.get("strategy_archetype") or "")
    idea["strategy_risk_label"] = str(reasoning.get("strategy_risk_label") or "")
    idea["strategy_profile_label"] = str(
        reasoning.get("strategy_profile_label")
        or my_shape.get("strategy_label")
        or ""
    )
    idea["trade_guardrail_flags"] = list(reasoning.get("guardrail_flags") or [])
    idea["trade_guardrail_summary"] = str(reasoning.get("guardrail_summary") or "")
    idea["trade_guardrail_hard_fail"] = bool(reasoning.get("guardrail_hard_fail"))
    return idea


# --- Team Situation stance framing (Decision Memory v1) -------------------
#
# `team_stance` is the user's own EXPLICIT declaration (modules.team_stance) —
# "Rebuilding" / "Competing" / "Balanced" — never inferred from the roster.
# The functions below are a pure, additive presentation layer: they append
# one short clause to an already-built idea's rationale text, ONLY when that
# idea's own send/receive assets actually support the clause's content claim
# (compliance audit, 2026-10-19: the clause used to be attached to every idea
# whenever a stance was set, with no check against what the trade actually
# did — see _stance_framing_supported_by_trade). They never read/write
# value_score, never change send/receive assets, never change
# priority/ordering, and are safe to call on the output of build_trade_ideas /
# build_player_trade_hub_ideas after everything else has already run.
#
# This is one of TWO places the same declared stance now feeds trade ideas
# (GM Stance merge, 2026-09-26): the other is real valuation math, via
# modules.team_stance.team_strategy_for_stance feeding
# modules.trade_hub_engine.apply_strategy_age_curve upstream of
# build_trade_ideas — that part does change value_score/ordering. This
# module's own framing functions still don't; see modules.team_stance's
# module docstring for the full picture.
TEAM_STANCE_FRAMING_CLAUSES: dict[str, str] = {
    team_stance_module.STANCE_REBUILDING: (
        "This fits your declared rebuild: it leans into youth and future draft capital."
    ),
    team_stance_module.STANCE_COMPETING: (
        "This fits your declared win-now stance: it prioritizes immediate roster impact."
    ),
    team_stance_module.STANCE_BALANCED: (
        "This fits your balanced stance: it keeps both immediate value and future flexibility in play."
    ),
}


def team_stance_framing_clause(team_stance: str) -> str:
    """One short, additive framing sentence for a declared stance, or "" for none/unknown."""

    key = team_stance_module.normalize_stance(team_stance)
    return TEAM_STANCE_FRAMING_CLAUSES.get(key, "")


# Each clause above makes a content claim about the TRADE, not just about the
# user's declared stance ("leans into youth and future draft capital",
# "prioritizes immediate roster impact"). Thresholds below are the same
# values trade_strategy_fit_context already uses to reason about a trade's
# real shape (younger_return's 1-year tolerance, older_return's 28.5 age
# floor, immediate_upgrade's 350-point score gap) — reused here, not
# reinvented, so "does this trade's content support that claim" stays
# consistent with how the rest of this module already judges trade shape.
_STANCE_SHEDS_AGING_AGE_FLOOR = 28.0
_STANCE_OLDER_RETURN_AGE_FLOOR = 28.5
_STANCE_IMMEDIATE_UPGRADE_SCORE_GAP = 350
_STANCE_YOUNGER_RETURN_YEARS = 1.0


def _stance_framing_supported_by_trade(
    stance_key: str,
    send_assets: List[Dict[str, Any]],
    receive_assets: List[Dict[str, Any]],
) -> bool:
    """Does this trade's actual send/receive content back up the stance
    clause's claim, using the same asset-level helpers (_pick_assets,
    _asset_avg_age, _asset_age, _top_player_score, _player_assets)
    trade_strategy_fit_context already uses?

    - Rebuilding ("leans into youth and future draft capital"): true only
      when the deal actually brings back a pick, trends the roster younger,
      or sheds an aging player without getting an equally old one back.
    - Competing ("prioritizes immediate roster impact"): true only when the
      deal is a real immediate-production upgrade, or it spends draft picks
      to bring back a player rather than more picks.
    - Balanced has no positive claim beyond "keeps both in play", so it's
      suppressed only when the trade is an unambiguous, textbook example of
      ONE of the other two shapes (gains picks AND trends younger with
      nothing given up long-term either way, or spends picks for a real
      upgrade with nothing coming back long-term either way) — a genuinely
      lower bar than the other two stances.
    - Any other/unknown stance key has no claim to verify.
    """

    incoming_picks = bool(_pick_assets(receive_assets))
    outgoing_picks = bool(_pick_assets(send_assets))
    send_age = _asset_avg_age(send_assets)
    receive_age = _asset_avg_age(receive_assets)
    younger_return = bool(
        send_age and receive_age and receive_age + _STANCE_YOUNGER_RETURN_YEARS <= send_age
    )
    older_return = bool(
        receive_age
        and age_profile.group_band(
            _asset_age_pairs(receive_assets),
            legacy_avg=receive_age,
            legacy_old=_STANCE_OLDER_RETURN_AGE_FLOOR,
            legacy_young=0.0,
        )
        == "old"
    )
    sheds_aging_player = any(
        age_profile.is_aging(asset.get("position"), asset.get("age"), legacy_min=_STANCE_SHEDS_AGING_AGE_FLOOR)
        for asset in _player_assets(send_assets)
    )
    send_top = _top_player_score(send_assets)
    receive_top = _top_player_score(receive_assets)
    immediate_upgrade = receive_top >= send_top + _vs(_STANCE_IMMEDIATE_UPGRADE_SCORE_GAP)

    rebuild_supported = bool(
        incoming_picks or younger_return or (sheds_aging_player and not older_return)
    )
    competing_supported = bool(
        immediate_upgrade
        or (outgoing_picks and not incoming_picks and bool(_player_assets(receive_assets)))
    )

    if stance_key == team_stance_module.STANCE_REBUILDING:
        return rebuild_supported
    if stance_key == team_stance_module.STANCE_COMPETING:
        return competing_supported
    if stance_key == team_stance_module.STANCE_BALANCED:
        textbook_rebuild_shape = incoming_picks and younger_return and not outgoing_picks
        textbook_competing_shape = immediate_upgrade and outgoing_picks and not incoming_picks
        return not (textbook_rebuild_shape or textbook_competing_shape)
    return False


def apply_team_stance_framing(
    ideas: List[Dict[str, Any]],
    team_stance: str,
) -> List[Dict[str, Any]]:
    """Append one stance-aware clause to each idea's rationale text — but
    only when that idea's own send/receive assets actually support the
    stance clause's claim (see `_stance_framing_supported_by_trade`). An
    idea whose real content doesn't back the claim gets no stance clause at
    all: suppressed, never swapped for an unverified guess. Those ideas are
    also left without a `team_stance_applied` tag, since no stance claim was
    actually attached.

    Additive only: every other field on the idea (send_assets, receive_assets,
    scores, priority, tags, etc.) passes through unchanged. Returns the same
    list unchanged (same objects) when `team_stance` isn't one of the fixed
    set, so calling this with "" (no declared stance) is always a no-op.
    """

    clause = team_stance_framing_clause(team_stance)
    if not clause:
        return ideas
    stance_key = team_stance_module.normalize_stance(team_stance)
    updated: List[Dict[str, Any]] = []
    for idea in ideas:
        if not isinstance(idea, dict):
            updated.append(idea)
            continue
        new_idea = dict(idea)
        send_assets = list(new_idea.get("send_assets") or [])
        receive_assets = list(new_idea.get("receive_assets") or [])
        if _stance_framing_supported_by_trade(stance_key, send_assets, receive_assets):
            rationale = str(new_idea.get("rationale") or "").strip()
            new_idea["rationale"] = f"{rationale} {clause}".strip() if rationale else clause
            new_idea["team_stance_applied"] = stance_key
        updated.append(new_idea)
    return updated


def _trade_reasoning_context(
    my_shape: Dict[str, Any],
    partner_shape: Dict[str, Any],
    send_assets: List[Dict[str, Any]],
    receive_assets: List[Dict[str, Any]],
    partner_name: str,
) -> Dict[str, Any]:
    tags: List[str] = []
    explanations: List[str] = []
    score = 0

    send_positions = _asset_positions(send_assets)
    receive_positions = _asset_positions(receive_assets)
    my_needs = set(my_shape.get("needs") or [])
    partner_needs = set(partner_shape.get("needs") or [])
    my_strategy = normalize_team_strategy(my_shape.get("strategy") or my_shape.get("mode"))
    partner_strategy = normalize_team_strategy(partner_shape.get("strategy") or partner_shape.get("mode"))
    my_mode = team_strategy_mode(my_strategy)
    partner_mode = team_strategy_mode(partner_strategy)
    strategy_context = trade_strategy_fit_context(
        my_shape,
        send_assets,
        receive_assets,
    )
    score += int(strategy_context.get("score") or 0)
    if strategy_context.get("reason"):
        explanations.insert(0, str(strategy_context["reason"]))
    injury_guardrail = _temporary_injury_trade_guardrail(
        my_shape,
        send_assets,
        receive_assets,
    )
    if injury_guardrail.get("applied"):
        score += int(injury_guardrail.get("score_delta") or 0)
        explanations.append(str(injury_guardrail.get("summary") or ""))

    my_need_hits = receive_positions & my_needs
    partner_need_hits = send_positions & partner_needs
    my_surplus_moves = _surplus_positions_moved(my_shape, send_assets)
    partner_surplus_moves = _surplus_positions_moved(partner_shape, receive_assets)

    if my_need_hits or partner_need_hits:
        tags.append("Need-Based")
        score += 28
        parts = []
        if my_need_hits:
            my_need_reason = _room_need_reason(my_shape, my_need_hits)
            parts.append(
                my_need_reason
                or f"you need {_format_pos_list(my_need_hits)} help"
            )
        if partner_need_hits:
            partner_need_reason = _room_need_reason(
                partner_shape,
                partner_need_hits,
            )
            parts.append(
                f"{partner_name} - {partner_need_reason}"
                if partner_need_reason
                else f"{partner_name} needs {_format_pos_list(partner_need_hits)} help"
            )
        sentence = "; ".join(parts)
        explanations.append(sentence[:1].upper() + sentence[1:] + ".")

    if my_surplus_moves or partner_surplus_moves:
        tags.append("Surplus-Based")
        score += 8
        parts = []
        if my_surplus_moves:
            parts.append(f"you can move from {_format_pos_list(my_surplus_moves)} surplus")
        if partner_surplus_moves:
            parts.append(f"{partner_name} can move from {_format_pos_list(partner_surplus_moves)} surplus")
        sentence = "; ".join(parts)
        explanations.append(sentence[:1].upper() + sentence[1:] + ".")

    outgoing_picks = _pick_assets(send_assets)
    incoming_picks = _pick_assets(receive_assets)
    if incoming_picks or outgoing_picks:
        tags.append("Draft Capital Move")
        if incoming_picks:
            if my_strategy == "tank":
                score += 22
            elif my_strategy == "rebuild" or my_shape.get("draft_capital_tier") == "low":
                score += 16
            elif my_strategy == "retool":
                score += 8
            else:
                score += 4
            explanations.append("This adds future flexibility through owned draft capital.")
        if outgoing_picks:
            if my_strategy in {"contender", "fringe_contender"} or my_shape.get("draft_capital_tier") == "high":
                score += 8
                explanations.append("You can use draft capital to improve the active roster.")
            elif my_strategy == "retool":
                score -= 4
                explanations.append("This spends future flexibility, so the roster upgrade needs to be meaningful.")
            else:
                score -= 18 if my_strategy == "tank" else 14
                explanations.append("This spends future capital, so the player return needs to matter now.")
        if _pick_assets(send_assets) and (
            partner_strategy in {"rebuild", "tank"} or partner_shape.get("draft_capital_tier") == "low"
        ):
            score += 8

    send_avg_age = _asset_avg_age(send_assets)
    receive_avg_age = _asset_avg_age(receive_assets)
    send_injury = _asset_injury_profile(send_assets)
    receive_injury = _asset_injury_profile(receive_assets)
    healthy_need_hits = receive_injury["healthy_positions"] & my_needs
    my_injury_positions = set(my_shape.get("injured_starter_positions") or [])
    partner_injury_positions = set(partner_shape.get("injured_starter_positions") or [])
    my_injury_relief = receive_injury["healthy_positions"] & my_injury_positions
    partner_injury_relief = send_injury["healthy_positions"] & partner_injury_positions
    if send_avg_age and receive_avg_age and receive_avg_age + age_profile.YOUNGER_RETURN_YEARS <= send_avg_age:
        tags.append("Age Optimization")
        score += 16 if my_strategy in {"rebuild", "tank", "retool"} else 10
        explanations.append("The return gets younger without relying only on raw value.")
    elif my_strategy in {"contender", "fringe_contender"} and receive_avg_age and (
        _asset_age_band(receive_assets) == "prime"
        if age_profile.enabled() and _asset_age_pairs(receive_assets)
        else age_profile.within(receive_avg_age, age_profile.CONTENDER_WINDOW_AGES)
    ):
        tags.append("Age Optimization")
        score += 5
        explanations.append("The age profile fits a win-now window.")

    send_player_count = len(_player_assets(send_assets))
    receive_player_count = len(_player_assets(receive_assets))
    if send_player_count > receive_player_count and _top_player_score(receive_assets) > _top_player_score(send_assets):
        tags.append("Roster Consolidation")
        score += 18
        explanations.append("This improves starting-lineup strength without adding extra lineup decisions.")

    if healthy_need_hits:
        tags.append("Health Relief")
        score += 8 if my_strategy in {"contender", "fringe_contender", "retool"} else 4
        explanations.append(f"The return brings healthy help at {_format_pos_list(healthy_need_hits)}.")
    if my_injury_relief:
        tags.append("Health Relief")
        if injury_guardrail.get("applied"):
            score += 3 if my_strategy in {"contender", "fringe_contender"} else 1
            explanations.append(
                f"The return brings short-term healthy cover at {_format_pos_list(my_injury_relief)}, but that need is injury-driven."
            )
        else:
            score += 12 if my_strategy in {"contender", "fringe_contender"} else 8
            explanations.append(f"Your current starters are banged up at {_format_pos_list(my_injury_relief)}, and the return brings healthy cover there.")
    try:
        partner_injury_burden = float(partner_shape.get("injury_burden") or 0.0)
    except Exception:
        partner_injury_burden = 0.0
    if partner_injury_relief and (
        partner_injury_burden >= 3.0
        or _safe_int(partner_shape.get("injured_starters"), 0) >= 1
    ):
        score += 10
        explanations.append(f"{partner_name} is dealing with injuries at {_format_pos_list(partner_injury_relief)}, so the outgoing package lines up with a real short-term need.")

    if my_strategy in {"contender", "fringe_contender"}:
        if receive_injury["major"] > 0:
            tags.append("Injury Risk")
            score -= 22
            explanations.append("A contender build should be careful about taking on major injury risk.")
        elif receive_injury["moderate"] > 0:
            tags.append("Injury Risk")
            score -= 12
            explanations.append("The return includes injured production, which adds short-term lineup risk.")
        if send_injury["major"] > 0 and receive_injury["major"] == 0:
            tags.append("Health Relief")
            score += 6
            explanations.append("It can swap out some of your current injury risk for healthier points.")
    elif my_strategy == "retool":
        if receive_injury["major"] > 0:
            tags.append("Injury Risk")
            score -= 8
            explanations.append("Retool builds should avoid paying for long injury timelines unless the upside is clear.")
    elif my_strategy in {"rebuild", "tank"} and receive_injury["major"] > 0 and incoming_picks:
        tags.append("Injury Risk")
        recoverable_players = receive_injury.get("major_recoverable_players") or []
        indefinite_players = receive_injury.get("major_indefinite_players") or []
        if recoverable_players:
            # Legitimate dynasty buy-low: a rebuild has the roster timeline to
            # wait out a real but recoverable injury. Never silent about it —
            # name the player(s) and the specific injury tag driving the
            # discount, via the app's one injury vocabulary
            # (injury_display_label), same pattern _format_pos_list already
            # uses elsewhere in this function to name specifics rather than
            # speak abstractly.
            score += 3
            injury_names = ", ".join(
                f"{asset.get('label')} ({injury_display_label(asset.get('status'), asset.get('injury_status')) or 'injured'})"
                for asset in recoverable_players
            )
            # Inserted at the front (not appended) so this explicit
            # injury-named reasoning survives the top-3 explanation cap
            # applied below ("summary": " ".join(explanations[:3])) instead
            # of risking truncation behind earlier, less-important notes.
            explanations.insert(
                0,
                f"{injury_names} is a buy-low injury discount: a rebuild has time to wait out that "
                "timeline, and it's worth more here if draft value also comes back.",
            )
        if indefinite_players:
            # Explicitly withhold the bonus and say why: these statuses read
            # as indefinite/non-medical rather than a knowable recovery
            # window, so even a rebuild shouldn't price them as a confident
            # buy-low.
            flagged_names = ", ".join(
                f"{asset.get('label')} ({injury_display_label(asset.get('status'), asset.get('injury_status')) or 'status unknown'})"
                for asset in indefinite_players
            )
            explanations.insert(
                0,
                f"{flagged_names} carries an indefinite status with no confirmed return timeline, so this "
                "isn't treated as a buy-low discount even for a rebuild.",
            )

    score_diff = _score_assets(receive_assets) - _score_assets(send_assets)
    if score_diff >= _vs(500):
        tags.append("Value Arbitrage")
        score += 8
        explanations.append("The package carries a positive value gap in your favor.")

    if my_strategy in {"contender", "fringe_contender"} and (
        _top_player_score(receive_assets) >= _top_player_score(send_assets) + _vs(500)
        or outgoing_picks
    ):
        tags.append("Contender Move")
        score += 12
        explanations.append("This fits a contender by turning depth or picks into usable lineup strength.")
    if my_strategy in {"rebuild", "tank"} and (incoming_picks or (receive_avg_age and send_avg_age and receive_avg_age < send_avg_age)):
        tags.append("Rebuild Move")
        score += 18 if my_strategy == "tank" else 14
        explanations.append("This fits a rebuild by extending the roster's future outlook.")
    if my_strategy == "retool" and (
        my_need_hits or (receive_avg_age and send_avg_age and receive_avg_age <= send_avg_age)
    ):
        score += 6
        explanations.append("This fits a retool by balancing present help with future value.")

    if partner_strategy in {"rebuild", "tank"} and _pick_assets(send_assets):
        tags.append("Rebuild Move")
        score += 6
    if partner_strategy in {"contender", "fringe_contender"} and _top_player_score(send_assets) >= _top_player_score(receive_assets):
        tags.append("Contender Move")
        score += 4
    if partner_strategy in {"contender", "fringe_contender"} and partner_injury_relief:
        score += 6
        explanations.append(f"{partner_name} has a contender window and the offer supplies healthy depth where injuries are already biting.")
    if partner_strategy in {"contender", "fringe_contender"} and send_injury["major"] > 0:
        score -= 8
        explanations.append(f"{partner_name} is less likely to pay contender prices for injured production.")

    if my_needs and send_positions & my_needs and not receive_positions & my_needs:
        score -= 30
        explanations.append("It risks weakening one of your existing problem areas.")
    if partner_needs and receive_positions & partner_needs and not send_positions & partner_needs:
        score -= 18
        explanations.append(f"It asks {partner_name} to move from a position they already need.")
    if outgoing_picks and my_shape.get("draft_capital_tier") == "low" and my_strategy not in {"contender", "fringe_contender"}:
        score -= 12
    if incoming_picks and partner_shape.get("draft_capital_tier") == "low" and partner_strategy not in {"rebuild", "tank"}:
        score -= 10

    deduped_tags = []
    for tag in list(injury_guardrail.get("tags") or []) + tags:
        if tag not in deduped_tags:
            deduped_tags.append(tag)

    has_primary_reason = any(tag in PRIMARY_REASON_TAGS for tag in deduped_tags)
    if deduped_tags == ["Surplus-Based"] or not has_primary_reason:
        score -= 35
    if injury_guardrail.get("hard_fail"):
        score = min(score, -24)

    if not explanations:
        explanations.append("The recommendation needs more than a raw-value match to stay on the board.")

    return {
        "score": score,
        "tags": deduped_tags or ["Value Arbitrage"],
        "summary": " ".join(explanations[:3]),
        "strategy_fit_score": int(strategy_context.get("score") or 0),
        "strategy_fit_reason": str(strategy_context.get("reason") or ""),
        "strategy_archetype": str(strategy_context.get("archetype") or ""),
        "strategy_risk_label": str(strategy_context.get("risk_label") or ""),
        "strategy_profile_label": str(strategy_context.get("profile_label") or ""),
        "guardrail_flags": list(injury_guardrail.get("tags") or []),
        "guardrail_summary": str(injury_guardrail.get("summary") or ""),
        "guardrail_hard_fail": bool(injury_guardrail.get("hard_fail")),
    }


TRADE_PIPELINE_STAGES = (
    "partner_selection",
    "candidate_target_generation",
    "outgoing_asset_filtering",
    "package_construction",
    "package_scoring",
    "confidence_scoring",
    "protected_player_checks",
    "duplicate_package_elimination",
    "final_sorting",
)
TRADE_PIPELINE_EVENT_LABELS = {
    "partner_selection": "trade_pipe_partner",
    "candidate_target_generation": "trade_pipe_targets",
    "outgoing_asset_filtering": "trade_pipe_outgoing",
    "package_construction": "trade_pipe_construct",
    "package_scoring": "trade_pipe_score",
    "confidence_scoring": "trade_pipe_confidence",
    "protected_player_checks": "trade_pipe_protected",
    "duplicate_package_elimination": "trade_pipe_dedupe",
    "final_sorting": "trade_pipe_sort",
}


class _TradePipelineProfile:
    """Per-build timings and immutable memoization; never changes candidate semantics."""

    def __init__(self, *, cache_enabled: bool = True):
        self.cache_enabled = bool(cache_enabled)
        hot = str(__import__("os").environ.get("DYNASTYGM_HOT_PATH", "")).strip().casefold()
        self.timing_enabled = debug_enabled() or hot in {"1", "true", "yes", "on"}
        self.elapsed_ms: Dict[str, float] = defaultdict(float)
        self.calls: Dict[str, int] = defaultdict(int)
        self.cache_hits: Dict[str, int] = defaultdict(int)
        self.duplicate_evaluations = 0
        self._score_cache: Dict[tuple, int] = {}
        self._reasoning_cache: Dict[str, Dict[str, Any]] = {}
        self._market_cache: Dict[str, Dict[str, Any]] = {}
        self._fit_cache: Dict[str, Dict[str, Any]] = {}
        self._priority_cache: Dict[str, int] = {}
        self._waiver_alternative_cache: Dict[str, Dict[str, Any]] = {}

    @contextmanager
    def stage(self, name: str):
        self.calls[name] += 1
        if not self.timing_enabled:
            yield
            return
        started = time.perf_counter()
        try:
            yield
        finally:
            self.elapsed_ms[name] += (time.perf_counter() - started) * 1000.0

    @staticmethod
    def package_key(send_assets, receive_assets) -> str:
        return _package_key(send_assets, receive_assets)

    @staticmethod
    def _asset_score_key(assets) -> tuple:
        return tuple(
            sorted(
                (
                    str(asset.get("asset_type") or ""),
                    str(asset.get("player_id") or asset.get("label") or ""),
                    int(asset.get("score") or 0),
                )
                for asset in assets
            )
        )

    def score(self, assets) -> int:
        key = self._asset_score_key(assets)
        with self.stage("package_scoring"):
            if self.cache_enabled and key in self._score_cache:
                self.cache_hits["package_scoring"] += 1
                return self._score_cache[key]
            value = _score_assets(assets)
            if self.cache_enabled:
                self._score_cache[key] = value
            return value

    def cached(self, category: str, key: str, builder):
        stores = {
            "reasoning": self._reasoning_cache,
            "market": self._market_cache,
            "fit": self._fit_cache,
            "priority": self._priority_cache,
            "waiver_alternative": self._waiver_alternative_cache,
        }
        store = stores[category]
        if self.cache_enabled and key in store:
            self.cache_hits[category] += 1
            return store[key]
        value = builder()
        if self.cache_enabled:
            store[key] = value
        return value

    def emit(self) -> None:
        for stage in TRADE_PIPELINE_STAGES:
            record_timing(
                TRADE_PIPELINE_EVENT_LABELS[stage],
                self.elapsed_ms.get(stage, 0.0),
                category="analysis",
                result_size=self.calls.get(stage, 0),
            )
        record_timing(
            "trade_pipe_duplicates",
            0.0,
            category="analysis",
            result_size=self.duplicate_evaluations,
        )
        for category, hits in sorted(self.cache_hits.items()):
            record_timing(
                f"trade_cache_hit_{category}",
                0.0,
                category="analysis",
                result_size=hits,
            )


@runtime_trace.traced("trade_board_generation", phase="trade_generation")
def _managers_of(row) -> frozenset:
    getter = getattr(row, "get", None)
    if getter is None:
        return frozenset()
    return roster_ownership.managers_of_row(getter("owner_id"), getter("co_owner_ids"))


def _my_managers(df_summary, my_roster_key: int) -> frozenset:
    """Everyone who manages my roster (owner and co-owners)."""

    for _, row in df_summary.iterrows():
        if _safe_int(row.get("roster_id")) == my_roster_key:
            return _managers_of(row)
    return frozenset()


def _partner_is_me(partner_row, my_managers: frozenset) -> bool:
    """A roster that shares a manager with mine (someone who owns one team and co-owns another)
    is not a trade partner: that would be a trade with yourself."""

    return bool(my_managers & _managers_of(partner_row))


def _partner_is_managed(partner_row) -> bool:
    """False for an orphan team: Sleeper reports ``owner_id`` null when nobody
    manages the roster, so no one could ever see or accept an offer to it.
    Rows without an ``owner_id`` field at all (callers that never carried it)
    are treated as managed -- absence of the field is not evidence of an orphan."""

    getter = getattr(partner_row, "get", None)
    if getter is None:
        return True
    try:
        keys = partner_row.keys()
    except Exception:
        keys = ()
    if "owner_id" not in keys:
        return True
    owner = getter("owner_id")
    try:
        if owner is None or owner != owner:  # None or NaN
            return False
    except Exception:
        pass
    return bool(str(owner).strip()) and str(owner).strip().lower() not in {"none", "nan", "null"}


def _league_needs_for(
    df_players: pd.DataFrame,
    rosters: Sequence[Mapping[str, Any]],
    league_settings: Dict[str, Any] | None,
    score_field: str,
) -> "roster_value_model.LeagueNeeds":
    """The one need / surplus model for every roster in the league, once per search.

    It reads only the rosters (the adapter's, with IR / taxi when the platform
    has them) and the league settings; the league size is the roster count."""

    return roster_value_model.league_needs(
        valued=df_players,
        rosters=rosters,
        league={"total_rosters": len(rosters)},
        settings=dict(league_settings or {}),
        score_field=score_field,
    )


def _model_room_sets(
    league_needs: "roster_value_model.LeagueNeeds | None", roster_id: Any
) -> tuple[List[str], List[str]]:
    """(needs, surplus) positions for one roster from the one need model."""

    result = league_needs.for_roster(roster_id) if league_needs is not None else None
    needs = list(assessment_from_model(result).true_needs)
    surplus = [
        str(item["position"])
        for item in ((result or {}).get("positions") or ())
        if item.get("surplus_player_ids")
    ]
    return needs, surplus


def _partner_complement_score(
    partner_roster_id: Any,
    my_needs: List[str],
    my_surplus: List[str],
    league_needs: "roster_value_model.LeagueNeeds | None",
    start_rates: Mapping[str, Mapping[str, Mapping[str, Any]]] | None = None,
) -> int:
    """Cheap partner order for reduced Dashboard search — not a second scorer."""

    partner_needs, partner_surplus = _model_room_sets(league_needs, partner_roster_id)
    score = len(set(my_needs) & set(partner_surplus)) * 2 + len(set(my_surplus) & set(partner_needs))
    # A partner who keeps benching a player at a position I need is a slightly
    # more realistic partner: one point, once, never more.
    try:
        rare = (start_rates or {}).get(str(partner_roster_id)) or {}
        if any(str(e.get("position")) in set(my_needs) for e in rare.values()):
            score += 1
    except Exception:
        pass
    return score


def _start_rates_for(league_id: Any, df_players: pd.DataFrame) -> Mapping[str, Mapping[str, Mapping[str, Any]]]:
    """Rarely-started map for the league; empty on any failure (silent by design)."""

    try:
        return manager_start_rate.league_rates(str(league_id or ""), df_players)
    except Exception:
        return {}


def _attach_start_rates(
    shape: Dict[str, Any],
    start_rates: Mapping[str, Mapping[str, Mapping[str, Any]]] | None,
    roster_id: Any,
    team_name: Any = "",
) -> None:
    try:
        rare = (start_rates or {}).get(str(_safe_int(roster_id)))
        if rare:
            shape["manager_start_rates"] = {str(k): dict(v) for k, v in rare.items()}
            shape["manager_team_name"] = str(team_name or "")
    except Exception:
        pass


def build_trade_ideas(
    df_players: pd.DataFrame,
    league_id: str,
    df_summary: pd.DataFrame,
    my_roster_id: int,
    trade_block_names: List[str],
    untouchable_names: List[str],
    role_map: Dict[str, str],
    max_ideas: int = 8,
    score_field: str = "value_score",
    pick_score_multiplier: float = 1.0,
    team_strategy: str | None = None,
    team_archetype: str | None = None,
    league_settings: Dict[str, Any] | None = None,
    draft_status: Dict[str, Any] | None = None,
    adapter=None,
    allow_protected_focus: bool = False,
    _pipeline_cache_enabled: bool = True,
    search_budget: str = "",
    prefetched_rosters: List[Dict[str, Any]] | None = None,
    trade_block_pick_ids: List[str] | None = None,
    require_receive_picks: bool = False,
    require_receive_players: bool = False,
    finder_trace: "FinderSearchTrace | None" = None,
    trade_block_player_ids: Sequence[str] | None = None,
    team_profiles: Mapping[str, Any] | None = None,
    usage_roles: Mapping[str, Mapping[str, str]] | None = None,
) -> List[Dict[str, Any]]:
    profile = _TradePipelineProfile(cache_enabled=_pipeline_cache_enabled)
    try:
        return _build_trade_ideas_impl(
            df_players,
            league_id,
            df_summary,
            my_roster_id,
            trade_block_names,
            untouchable_names,
            role_map,
            max_ideas=max_ideas,
            score_field=score_field,
            pick_score_multiplier=pick_score_multiplier,
            team_strategy=team_strategy,
            team_archetype=team_archetype,
            league_settings=league_settings,
            draft_status=draft_status,
            adapter=adapter,
            allow_protected_focus=allow_protected_focus,
            _pipeline_profile=profile,
            search_budget=search_budget,
            prefetched_rosters=prefetched_rosters,
            trade_block_pick_ids=trade_block_pick_ids,
            require_receive_picks=require_receive_picks,
            require_receive_players=require_receive_players,
            finder_trace=finder_trace,
            trade_block_player_ids=trade_block_player_ids,
            team_profiles=team_profiles,
            usage_roles=usage_roles,
        )
    finally:
        profile.emit()


def _hub_waiver_pool(df_players: pd.DataFrame, roster_players_map: Mapping[Any, Any]) -> pd.DataFrame | None:
    """The league's real free agents (unrostered, waiver-actionable), or None
    when rosters are unknown so the lineup model falls back to the market
    replacement level instead of pretending the pool is empty."""

    if df_players is None or df_players.empty or not roster_players_map or "player_id" not in df_players.columns:
        return None
    try:
        from modules.player_state_authority import waiver_actionable_player_pool

        rostered = {str(pid) for players in roster_players_map.values() for pid in players}
        pool = df_players[~df_players["player_id"].astype(str).isin(rostered)]
        return waiver_actionable_player_pool(pool, roster_players_map, surface="trade_hub_gate")
    except Exception:
        return None


def _hub_overflow_inputs(
    *,
    league_settings: Mapping[str, Any] | None,
    rosters: Sequence[Mapping[str, Any]] | None,
    roster_players_map: Mapping[Any, Any],
    my_roster_id: Any,
    untouchable_names: Sequence[str],
    df_players: pd.DataFrame,
    league_id: Any = "",
    platform: str = "",
) -> Dict[str, Any] | None:
    """Roster-limit inputs for the Hub/Finder roster-full check, or None when the
    limit or the user's IR/taxi lists are unknown (then nothing is claimed).

    The limit is the league's starters + bench (``league_settings``); IR and
    taxi players do not count against it and come from the raw Sleeper roster.
    """

    settings = dict(league_settings or {})
    limit = int(settings.get("starter_count") or 0) + int(settings.get("bench_count") or 0)
    mine = next((r for r in (rosters or ()) if str(r.get("roster_id")) == str(my_roster_id)), None)
    if not mine or not ("reserve" in mine or "taxi" in mine):
        # The Hub's roster maps carry player ids only. IR and taxi players do not
        # count against the limit, so without them the count would be wrong:
        # read the real Sleeper roster (cached) or claim nothing.
        if str(platform or "").lower() != "sleeper" or not league_id:
            return None
        from modules import sleeper

        raw = sleeper.get_rosters(str(league_id)) or []
        mine = next((r for r in raw if str(r.get("roster_id")) == str(my_roster_id)), None)
    if limit <= 0 or not mine or not ("reserve" in mine or "taxi" in mine):
        return None
    league = {
        "roster_positions": ["SLOT"] * limit,
        "settings": {
            "reserve_slots": int(settings.get("ir_count") or 0),
            "taxi_slots": int(settings.get("taxi_count") or 0),
        },
    }
    names = {str(n or "").strip().casefold() for n in untouchable_names or () if str(n or "").strip()}
    untouchable_ids = set()
    if names and "name" in df_players.columns:
        mine_ids = {str(p) for p in (mine.get("players") or [])}
        for _, row in df_players[df_players["player_id"].astype(str).isin(mine_ids)].iterrows():
            if str(row.get("name") or "").strip().casefold() in names:
                untouchable_ids.add(str(row["player_id"]))
    rostered = {str(pid) for players in roster_players_map.values() for pid in players}

    def rostered_values(frame: pd.DataFrame, score_field: str) -> list[float]:
        sub = frame[frame["player_id"].astype(str).isin(rostered)]
        return pd.to_numeric(sub[score_field], errors="coerce").dropna().tolist()

    def usage_provider(rvc) -> Dict[str, Dict[str, Any]]:
        from modules import sleeper, usage_trends

        try:
            stats = sleeper.get_season_player_stats(season=sleeper.default_player_stats_season(), retain_weekly=True)
        except model_status.LOOKUP_ERRORS:
            logger.warning("usage trends unavailable for the Hub roster-full check", exc_info=True)
            return {}
        guard: Dict[str, Dict[str, Any]] = {}
        for pid in rvc.limits.active_ids:
            profile = rvc.profiles.get(pid)
            if profile is not None and profile.position in usage_trends.COVERED_POSITIONS:
                guard[pid] = drop_candidates.usage_guard(
                    usage_trends.profile_from_season_stats(pid, profile.position, stats)
                )
        return guard

    return {
        "league": league,
        "my_roster": dict(mine),
        "untouchable_ids": untouchable_ids,
        "rostered_values": rostered_values,
        "usage_provider": usage_provider,
    }


def hub_pick_context(
    roster_pick_assets: Mapping[Any, Sequence[Mapping[str, Any]]] | None,
    my_roster_id: Any,
    overflow: Mapping[str, Any] | None = None,
) -> Dict[str, Any] | None:
    """The Analyzer's pick context (``trade_cautions.build_pick_context``) for a
    Hub / Finder gate: the same league pick table, and the open-roster-spot rule
    read from the same roster limits the Hub's roster-full check uses
    (``_hub_overflow_inputs``; None = room unknown, which never blocks the
    caution). With it the Hub grades a package with the same pick-glut caution
    as the Analyzer (it softens SMASH ACCEPT to ACCEPT). None when there are no
    picks or they cannot be read."""

    try:
        picks = [
            asset
            for assets in (roster_pick_assets or {}).values()
            for asset in assets
            if asset.get("asset_type") == "pick"
        ]
        if not picks:
            return None
        open_spots = (
            trade_cautions.open_roster_spots(overflow["league"], overflow["my_roster"]) if overflow is not None else None
        )
        return trade_cautions.build_pick_context(picks, my_roster_id, open_roster_spots=open_spots)
    except Exception:
        logger.warning("pick-glut context unavailable for the Hub gate", exc_info=True)
        return None


class _UserSideAnalyzerGate:
    """Trade Analyzer verdict for a Hub idea, from the user's side, cached per idea.

    Uses modules.trade_grade.grade_trade_for_user -- the Analyzer's own
    evaluate_trade_analyzer_fit + decide_offer_verdict -- on the same
    strategy-adjusted pool and asset scores Hub built the idea from, so a
    Hub idea and an Analyzer run of that package cannot disagree. An idea
    the Analyzer cannot grade at all (no roster/fit) is kept rather than
    silently dropped, matching the Analyzer returning no verdict.
    """

    def __init__(
        self, *, my_team_df, all_players_df, strategy, league_settings, score_field, waiver_df=None, overflow=None,
        team_needs=None, pick_context=None,
    ):
        # ``overflow``: roster-limit inputs for the roster-full check (see
        # ``_hub_overflow_inputs``); None when the roster limit is unknown.
        self._overflow = overflow
        self._team_needs = team_needs
        # ``pick_context``: see ``hub_pick_context`` (the Analyzer's own).
        self._pick_context = pick_context
        self._waiver_df = waiver_df
        self._my_team_df = my_team_df
        self._all_players_df = all_players_df
        self._strategy = strategy
        self._league_settings = dict(league_settings or {})
        self._score_field = score_field
        self._results: Dict[int, bool] = {}
        self._current_context: Dict[str, Any] | None = None

    def _overflow_plan(self, send_assets, receive_assets):
        spec = self._overflow
        return drop_candidates.plan_trade_overflow(
            my_team_df=self._my_team_df,
            all_players_df=self._all_players_df,
            waiver_df=self._waiver_df,
            my_roster=spec["my_roster"],
            league=spec["league"],
            settings=self._league_settings,
            score_field=self._score_field,
            strategy=self._strategy,
            window=trade_grade.season_window(self._league_settings),
            league_rostered_values=spec["rostered_values"](self._all_players_df, self._score_field),
            send_player_ids=[a.get("player_id") for a in send_assets if a.get("asset_type") == "player"],
            receive_player_ids=[a.get("player_id") for a in receive_assets if a.get("asset_type") == "player"],
            untouchable_provider=lambda: spec["untouchable_ids"],
            usage_provider=spec["usage_provider"],
        )

    def passes(self, idea: Dict[str, Any]) -> bool:
        key = id(idea)
        if key in self._results:
            return self._results[key]
        if self._my_team_df is None or self._my_team_df.empty:
            self._results[key] = True
            return True
        if self._current_context is None:
            from modules.trade_analyzer_fit import prepare_current_roster_context

            self._current_context = prepare_current_roster_context(
                self._my_team_df, None, self._strategy, self._league_settings, self._score_field,
                self._team_needs,
            ) or {}
        send_assets = list(idea.get("send_assets") or [])
        receive_assets = list(idea.get("receive_assets") or [])
        plan = None
        if self._overflow is not None:
            try:
                plan = self._overflow_plan(send_assets, receive_assets)
            except model_status.DATA_ERRORS:
                # An idea whose roster-full check failed cannot be shown as
                # executable: refuse it (the failure is logged) instead of
                # presenting it as if the roster had room.
                logger.warning("roster-full check failed for a Hub idea; refusing it", exc_info=True)
                self._results[key] = False
                return False
            if plan is not None:
                idea["roster_overflow"] = drop_candidates.public_overflow(plan)
                if plan.get("unavailable") or not plan.get("satisfied"):
                    # Either no one can be cut without breaking the roster or the
                    # cuts cannot be named safely: not an executable idea.
                    self._results[key] = False
                    return False
        fit, verdict = trade_grade.grade_trade_for_user(
            my_team_df=self._my_team_df,
            all_players_df=self._all_players_df,
            send_assets=send_assets,
            receive_assets=receive_assets,
            strategy=self._strategy,
            lineup_settings=self._league_settings,
            score_field=self._score_field,
            current_context=self._current_context or None,
            waiver_df=self._waiver_df,
            forced_drop_assets=(plan or {}).get("forced_assets") or None,
            team_needs=self._team_needs,
            pick_context=self._pick_context,
        )
        if verdict is None:
            self._results[key] = True
            return True
        idea["analyzer_verdict"] = verdict.ui_verdict
        idea["analyzer_value_delta"] = int(verdict.value_delta)
        # Same single number the Analyzer's verdict is decided on (value
        # balance + posture + expected lineup points); see modules.trade_lineup_model.
        idea["analyzer_trade_score"] = int(verdict.trade_score)
        # Team posture (modules.trade_posture): carry what the Analyzer's own
        # verdict says about the user's status onto the idea, for ranking and
        # the card. No extra modelling; these are the verdict's numbers.
        wk = ((fit or {}).get("lineup_model") or {}).get("weeks") or {}
        idea.update(
            trade_posture.idea_fields_from_verdict(
                verdict, weeks_text=f"over Weeks {wk['first']}-{wk['last']}" if wk.get("count") else ""
            )
        )
        idea["analyzer_label"] = verdict.band
        # The card's gain is the Analyzer's own value delta (raw value plus the
        # consolidation / injury adjustments it applies), not the engine's bare
        # sum of asset scores, so a Hub card, the Finder and an Analyzer run of
        # the same package show one number. The engine's raw figure is kept.
        idea.setdefault("engine_trade_gain", int(idea.get("trade_gain") or 0))
        idea["trade_gain"] = int(verdict.value_delta)
        # The suggestion bar reads the same trade score the verdict is decided
        # on, window and direction cost included, so a trade that costs the
        # team's window simply does not clear it (it is offered as a Finder
        # stretch instead); there is no separate label to filter on.
        passed = (
            trade_grade.clears_suggestion_bar(verdict)
            # In season the Analyzer's own engine failed for this package, so
            # the verdict above came from the value-only fallback ladder:
            # do not recommend an idea on a verdict the Analyzer would flag
            # as degraded (the failure was logged where it happened).
            and "lineup_model_failed" not in model_status.codes((fit or {}).get("model_status"))
        )
        self._results[key] = passed
        return passed


def _attach_partner_context(
    shape: Dict[str, Any], contexts: Mapping[int, Mapping[str, Any]], roster_id: Any
) -> None:
    ctx = contexts.get(_safe_int(roster_id)) if contexts else None
    if ctx:
        shape["partner_context"] = dict(ctx)
        shape["partner_team_count"] = int(ctx.get("team_count") or 12)


def _partner_contexts(
    team_frames: Mapping[Any, pd.DataFrame],
    roster_pick_assets: Mapping[Any, List[Dict[str, Any]]],
    league_draft_capitals: List[int],
    score_field: str,
    team_profiles: Mapping[str, Any] | None = None,
) -> Dict[int, Dict[str, Any]]:
    """Per-partner age / pick-stash / trade-habit context (handshakes 3-5).

    Age and picks come from the same shared builders the team profile uses
    (``team_profile.build_age_block`` / ``build_picks_block``) over the frames and
    pick assets this search already holds, so the values match the profile and the
    search's own draft status. The tendency block comes from the cached league
    team profile when the caller passed it; without it tendencies read neutral.
    Empty when the kill switch is off."""

    if not partner_context.enabled():
        return {}
    from modules import team_profile

    age_blocks: Dict[int, Dict[str, Any]] = {}
    for rid, frame in team_frames.items():
        try:
            age_blocks[_safe_int(rid)] = team_profile.build_age_block(frame, score_field)
        except Exception:
            age_blocks[_safe_int(rid)] = {}
    league_core = partner_context.league_core_age(age_blocks.values())
    profile_teams = (team_profiles or {}).get("teams") or {}
    team_count = max(len(roster_pick_assets), len(age_blocks), 1)
    contexts: Dict[int, Dict[str, Any]] = {}
    for rid in set(age_blocks) | {_safe_int(k) for k in roster_pick_assets}:
        picks_block = team_profile.build_picks_block(
            roster_pick_assets.get(rid, []), None, list(league_draft_capitals or [])
        )
        tendency = (profile_teams.get(str(rid)) or {}).get("tendency")
        ctx = partner_context.build_context(
            age_block=age_blocks.get(rid),
            picks_block=picks_block,
            tendency=tendency,
            league_core_age=league_core,
            team_count=team_count,
        )
        ctx["team_count"] = team_count
        contexts[rid] = ctx
    return contexts


@_with_league_value_scale
def _build_trade_ideas_impl(
    df_players: pd.DataFrame,
    league_id: str,
    df_summary: pd.DataFrame,
    my_roster_id: int,
    trade_block_names: List[str],
    untouchable_names: List[str],
    role_map: Dict[str, str],
    max_ideas: int = 8,
    score_field: str = "value_score",
    pick_score_multiplier: float = 1.0,
    team_strategy: str | None = None,
    team_archetype: str | None = None,
    league_settings: Dict[str, Any] | None = None,
    draft_status: Dict[str, Any] | None = None,
    adapter=None,
    allow_protected_focus: bool = False,
    _pipeline_profile: _TradePipelineProfile | None = None,
    search_budget: str = "",
    prefetched_rosters: List[Dict[str, Any]] | None = None,
    trade_block_pick_ids: List[str] | None = None,
    require_receive_picks: bool = False,
    require_receive_players: bool = False,
    finder_trace: "FinderSearchTrace | None" = None,
    trade_block_player_ids: Sequence[str] | None = None,
    team_profiles: Mapping[str, Any] | None = None,
    usage_roles: Mapping[str, Mapping[str, str]] | None = None,
) -> List[Dict[str, Any]]:
    profile = _pipeline_profile or _TradePipelineProfile(cache_enabled=False)
    ideas: List[Dict[str, Any]] = []
    seen_ideas = set()
    df_players = df_players.copy()
    if "player_id" in df_players.columns:
        df_players["player_id"] = df_players["player_id"].astype(str)

    platform_adapter = adapter or get_sleeper_adapter()
    dashboard_budget = str(search_budget or "").strip().casefold() == "dashboard"
    target_cap = 4 if dashboard_budget else 8
    outgoing_cap = 5 if dashboard_budget else 10
    partner_cap = 6 if dashboard_budget else 0
    dashboard_pool_limit = 4 if dashboard_budget else 0
    with profile.stage("partner_selection"):
        if prefetched_rosters:
            raw_rosters = list(prefetched_rosters)
            if raw_rosters and not raw_rosters[0].get("platform"):
                rosters = [platform_adapter.normalize_roster(row) for row in raw_rosters]
            else:
                rosters = raw_rosters
        else:
            rosters = platform_adapter.get_rosters(league_id)
        roster_players_map = _roster_players_map(rosters)
        player_owner_by_id = {
            str(player_id): int(roster_id)
            for roster_id, player_ids in roster_players_map.items()
            for player_id in player_ids
        }
    roster_pick_assets = _build_roster_pick_assets(
        league_id,
        rosters,
        df_summary,
        league_settings=league_settings,
        draft_status=draft_status,
        adapter=platform_adapter,
    )
    league_draft_capitals = [
        int(sum(int(pick.get("score") or 0) for pick in assets))
        for assets in roster_pick_assets.values()
    ]

    league_needs = _league_needs_for(df_players, rosters, league_settings, score_field)

    my_roster_key = _safe_int(my_roster_id)
    my_player_ids = roster_players_map.get(my_roster_key, [])
    owner_ids = df_players["player_id"].map(player_owner_by_id)
    roster_team_frames = {
        int(roster_id): frame.copy()
        for roster_id, frame in df_players.assign(_trade_owner_id=owner_ids)
        .dropna(subset=["_trade_owner_id"])
        .groupby("_trade_owner_id", sort=False)
    }
    for frame in roster_team_frames.values():
        frame.drop(columns=["_trade_owner_id"], inplace=True)
    my_team_df = roster_team_frames.get(my_roster_key, df_players.iloc[0:0].copy())
    partner_contexts = _partner_contexts(
        roster_team_frames, roster_pick_assets, league_draft_capitals, score_field, team_profiles
    )

    # Keep every explicit untouchable and every asset that the shared protection
    # predicate recognizes as core. Only an intentional player-focused search may
    # evaluate a protected outgoing asset.
    keeper_names = {str(name).strip().casefold() for name in untouchable_names if str(name).strip()}
    with profile.stage("protected_player_checks"):
        for _, row in my_team_df.iterrows():
            pid = str(row["player_id"])
            role = role_map.get(pid, "Flex")
            asset = _player_asset(row, role, score_field=score_field)
            if _is_core_or_protected_starter(asset):
                keeper_names.add(str(row["name"]).strip().casefold())

    # Trade Finder's pick selection: the caller's own explicitly chosen
    # outgoing picks, keyed by trade_block_pick_key (the same
    # "season:round:original_roster_id" pick_id GET .../draft-picks and the
    # Trade Analyzer already use). Resolved ONLY against the picks this
    # roster actually owns in roster_pick_assets (Sleeper traded-picks data)
    # -- an id for a pick this team doesn't hold is silently dropped, never
    # fabricated into an asset. Capped at TRADE_FINDER_MAX_SELECTED_PICKS so
    # the pick-package fan-out below stays bounded.
    selected_pick_ids = list(
        dict.fromkeys(str(pick_id).strip() for pick_id in (trade_block_pick_ids or ()) if str(pick_id).strip())
    )[:TRADE_FINDER_MAX_SELECTED_PICKS]
    explicit_pick_focus = bool(selected_pick_ids)
    trace = finder_trace
    requested_ids = {str(pid).strip() for pid in (trade_block_player_ids or ()) if str(pid).strip()}
    player_selection = bool(trade_block_names) or bool(requested_ids)
    selection_driven = player_selection or explicit_pick_focus
    if trace is not None:
        trace.explicit = selection_driven
        if len({str(pid).strip() for pid in (trade_block_pick_ids or ()) if str(pid).strip()}) > len(selected_pick_ids):
            trace.blocked.append(
                {
                    "label": "extra picks",
                    "code": "pick_limit",
                    "reason": f"a search can offer at most {TRADE_FINDER_MAX_SELECTED_PICKS} picks, so the rest were not used",
                }
            )

    name_keys = my_team_df["name"].fillna("").astype(str).str.strip().str.casefold()
    requested_names = {str(name).strip().casefold() for name in trade_block_names if str(name).strip()}
    if player_selection:
        if requested_ids:
            requested_mask = my_team_df["player_id"].astype(str).isin(requested_ids)
        else:
            requested_mask = name_keys.isin(requested_names)
        protected_mask = name_keys.isin(keeper_names)
        my_trade_block_df = my_team_df[
            requested_mask & (~protected_mask | bool(allow_protected_focus))
        ].copy()
        if trace is not None:
            found_ids = set(my_trade_block_df["player_id"].astype(str))
            if requested_ids:
                for missing_id in sorted(requested_ids - found_ids):
                    trace.blocked.append(
                        {
                            "label": missing_id,
                            "code": "not_on_roster",
                            "reason": "that player is not on your roster in this league",
                        }
                    )
            vetoed = my_team_df[requested_mask & protected_mask] if not allow_protected_focus else my_team_df.iloc[0:0]
            for _, protected_row in vetoed.iterrows():
                trace.blocked.append(
                    {
                        "label": str(protected_row["name"]),
                        "code": "untouchable",
                        "reason": "he is marked untouchable in your GM Targets",
                    }
                )
    elif explicit_pick_focus:
        # A picks-only selection offers no players at all.
        my_trade_block_df = my_team_df.iloc[0:0].copy()
    else:
        my_trade_block_df = my_team_df[~name_keys.isin(keeper_names)].copy()

    if my_trade_block_df.empty and not explicit_pick_focus:
        return []

    metrics = get_team_vs_league(df_summary, my_roster_key)
    if not metrics:
        return []

    auto_strategy = normalize_team_strategy(metrics.get("strategy") or metrics.get("mode"))
    active_strategy = normalize_team_strategy(team_strategy or auto_strategy, default=auto_strategy)
    my_mode = team_strategy_mode(active_strategy)
    my_shape = _build_team_shape(
        df_summary,
        my_roster_key,
        my_team_df,
        score_field,
        roster_pick_assets.get(my_roster_key, []),
        league_draft_capitals,
        league_settings=league_settings,
        league_needs=league_needs,
    )
    my_shape["strategy"] = active_strategy
    my_shape["strategy_label"] = team_strategy_label(active_strategy)
    my_shape["mode"] = my_mode
    if usage_roles and usage_roles_targets.enabled():
        my_shape["usage_roles"] = dict(usage_roles)
    if team_archetype:
        my_shape["archetype"] = str(team_archetype)
        my_shape["archetype_label"] = str(team_archetype)
    my_needs = _normalize_pos_list(my_shape.get("needs", []))
    my_surplus = _normalize_pos_list(my_shape.get("surplus", []))
    if trace is not None:
        trace.roster_at_limit = bool(my_shape.get("roster_at_limit") or my_shape.get("roster_over_limit"))

    # Need-filling acquire suggestions should know about the waiver wire,
    # not just rostered trade partners -- see _waiver_alternative_guardrail.
    # `owner_ids` (built above from the same `df_players`/`roster_players_map`
    # the rest of this function already uses) is NaN for exactly the players
    # modules.trade_ideas used to silently drop from the whole trade-candidate
    # universe: unowned free agents. Only built at all when this team has a
    # true need to check against, and reused across every partner/pattern
    # below instead of recomputed per idea.
    waiver_alternative_context: Dict[str, Any] | None = None
    if my_needs:
        free_agent_df = df_players.loc[owner_ids.isna()]
        if not free_agent_df.empty:
            free_agent_pool = waiver_actionable_player_pool(
                free_agent_df,
                roster_players_map,
                surface="trade_ideas_waiver_alternative",
            )
            if not free_agent_pool.empty:
                waiver_alternative_context = {
                    "free_agents": free_agent_pool,
                    "my_team_df": my_team_df,
                    "league_settings": league_settings,
                    "score_field": score_field,
                    # Same inputs the Waivers page ranks with, so the card's
                    # "better option on waivers" names who Waivers would list.
                    "valued": df_players,
                    "rosters": rosters,
                    "roster_id": my_roster_key,
                    "posture": active_strategy,
                }

    pos_focus = my_needs if my_needs else ["WR", "RB", "QB", "TE"]
    movable_positions = list(dict.fromkeys(my_surplus + ["WR", "RB", "QB", "TE"]))

    my_candidates = my_trade_block_df[
        my_trade_block_df["position"].isin(movable_positions)
    ].copy()
    if my_candidates.empty or player_selection:
        # A selection is a hard constraint: never narrow it to "movable"
        # positions, every chosen player stays in the pool.
        my_candidates = my_trade_block_df.copy()

    role_by_pid = {str(pid): role for pid, role in role_map.items()}
    my_pick_assets = [
        _pick_asset(pick, score_multiplier=pick_score_multiplier)
        for pick in roster_pick_assets.get(my_roster_key, [])
    ]
    # Picks the engine itself may add to a PLAYER-only Trade Finder selection
    # to make a deal work. They are never used silently: any package carrying
    # one is flagged `we_added` and only shown when no package without it works.
    sweetener_pick_assets: List[Dict[str, Any]] = []
    if explicit_pick_focus:
        selected_pick_set = set(selected_pick_ids)
        owned_pick_keys = {trade_block_pick_key(pick) for pick in my_pick_assets}
        if trace is not None:
            for pick_id in selected_pick_ids:
                if pick_id not in owned_pick_keys:
                    pick_parts = pick_id.split(":")
                    pick_label = (
                        f"{pick_parts[0]} Round {pick_parts[1]}" if len(pick_parts) == 3 else pick_id
                    )
                    trace.blocked.append(
                        {
                            "label": pick_label,
                            "code": "pick_not_owned",
                            "reason": "you do not own that pick in this league",
                        }
                    )
        my_pick_assets = [
            pick for pick in my_pick_assets if trade_block_pick_key(pick) in selected_pick_set
        ]
        if my_trade_block_df.empty and not my_pick_assets:
            return []
    else:
        my_pick_assets = [pick for pick in my_pick_assets if int(pick.get("round") or 99) <= 3]
        if player_selection:
            sweetener_pick_assets = my_pick_assets
            my_pick_assets = []

    # Trade Finder's explicit "search around exactly this selection" intent
    # — the same flag that already lets `_automatic_outgoing_asset_allowed`
    # below evaluate a protected/core outgoing asset instead of silently
    # dropping it from the pool. `evaluate_trade_market_realism` has its own,
    # separate protected/cornerstone hard-fail gate (`protected_blocks_
    # automatic_board`, `allow_focused_core_move`) keyed on this same
    # `explicit_player_focus` + `focused_player_ids` pair — without passing
    # them through from here too, a selection built entirely around a
    # core/protected asset (an Elite-tier player on a Rebuild team, say)
    # clears the pool filter above only to have every resulting package
    # hard-failed right back out at the market-realism stage, so Trade
    # Finder still reports zero plausible trades for exactly the kind of
    # asset someone most wants to shop.
    explicit_player_focus = bool(allow_protected_focus and player_selection)
    focused_player_ids = (
        [str(pid) for pid in my_trade_block_df["player_id"].astype(str)] if player_selection else []
    )

    with profile.stage("outgoing_asset_filtering"):
        base_my_player_assets = [
            _player_asset(
                row,
                role_by_pid.get(str(row["player_id"]), "Flex"),
                score_field=score_field,
            )
            for _, row in my_candidates.iterrows()
            if _row_score(row, score_field) > 0
        ]
        with profile.stage("protected_player_checks"):
            base_my_player_assets = [
                asset
                for asset in base_my_player_assets
                if _automatic_outgoing_asset_allowed(
                    asset,
                    explicit_player_focus=explicit_player_focus,
                )
            ]

    # The selection contract: every asset the user explicitly chose to send.
    # Every returned package must carry all of them (enforced below).
    required_send: List[Dict[str, Any]] = []
    if selection_driven:
        if player_selection:
            required_send.extend(base_my_player_assets)
            if trace is not None:
                resolved = {str(asset.get("player_id")) for asset in base_my_player_assets}
                for _, lost in my_trade_block_df.iterrows():
                    if str(lost["player_id"]) not in resolved:
                        trace.blocked.append(
                            {
                                "label": str(lost["name"]),
                                "code": "no_trade_value",
                                "reason": "he has no trade value in this league's scoring",
                            }
                        )
        required_send.extend(my_pick_assets)
        if trace is not None:
            trace.required = list(required_send)
            trace.send_labels = [str(asset.get("label") or "") for asset in required_send]
            trace.send_value = int(_score_assets(required_send))

    if selection_driven and not required_send:
        # Everything selected was blocked (not on the roster, no value, ...);
        # the trace carries the reasons. Never fall back to a different search.
        return []

    def add_idea(idea: Dict[str, Any]) -> None:
        with profile.stage("duplicate_package_elimination"):
            key = profile.package_key(idea["send_assets"], idea["receive_assets"])
            if key in seen_ideas:
                profile.duplicate_evaluations += 1
                return
            seen_ideas.add(key)
            ideas.append(idea)

    alternative_ideas: List[Dict[str, Any]] = []
    alternative_keys: set = set()
    partner_rows = []
    my_managers = _my_managers(df_summary, my_roster_key)
    for _, partner_row in df_summary.iterrows():
        if _safe_int(partner_row["roster_id"]) == my_roster_key:
            continue
        if not _partner_is_managed(partner_row) or _partner_is_me(partner_row, my_managers):
            continue
        partner_rows.append(partner_row)
    start_rates = _start_rates_for(league_id, df_players)
    if dashboard_budget:
        partner_rows.sort(
            key=lambda row: _partner_complement_score(
                _safe_int(row["roster_id"]), my_needs, my_surplus, league_needs, start_rates
            ),
            reverse=True,
        )
        partner_rows = partner_rows[:partner_cap]

    for partner_row in partner_rows:
        if dashboard_pool_limit and len(ideas) >= dashboard_pool_limit:
            break
        with profile.stage("partner_selection"):
            partner_roster_id = _safe_int(partner_row["roster_id"])

        partner_name = partner_row["team_name"]
        partner_mode = partner_row["mode"]
        if trace is not None:
            trace.partners += 1

        partner_team_df = roster_team_frames.get(
            partner_roster_id,
            df_players.iloc[0:0].copy(),
        )
        if partner_team_df.empty:
            continue
        partner_shape = _build_team_shape(
            df_summary,
            partner_roster_id,
            partner_team_df,
            score_field,
            roster_pick_assets.get(partner_roster_id, []),
            league_draft_capitals,
            league_settings=league_settings,
            league_needs=league_needs,
        )
        _attach_partner_context(partner_shape, partner_contexts, partner_roster_id)
        _attach_start_rates(partner_shape, start_rates, partner_roster_id, partner_name)
        partner_mode = str(partner_shape.get("mode") or partner_mode)
        partner_profile = partner_row.to_dict() if hasattr(partner_row, "to_dict") else {}

        def make_reasoned_idea(
            send_assets: List[Dict[str, Any]],
            receive_assets: List[Dict[str, Any]],
            title: str,
            rationale: str,
            priority: int,
            min_reason_score: int = 8,
            min_acceptance_score: int = 56,
            fit_context: Dict[str, Any] | None = None,
            _stretch: bool = False,
        ) -> Dict[str, Any] | None:
            package_key = profile.package_key(send_assets, receive_assets)
            if package_key in seen_ideas and not _stretch:
                profile.duplicate_evaluations += 1
                return None
            cache_key = f"{partner_roster_id}:{package_key}"
            reasoning = profile.cached(
                "reasoning",
                cache_key,
                lambda: _trade_reasoning_context(
                    my_shape,
                    partner_shape,
                    send_assets,
                    receive_assets,
                    partner_name,
                ),
            )
            if reasoning["score"] < min_reason_score and not _stretch:
                # (A stretch rebuild exists to turn an eliminated package into
                # a labelled near miss; gating it again on the same score made
                # the builder re-offer itself without end when the score was
                # below even its permissive floor.)
                if trace is not None:
                    trace.count("reasoning")
                    trace.offer(
                        "reasoning",
                        min_reason_score - int(reasoning["score"]),
                        lambda: make_reasoned_idea(
                            send_assets,
                            receive_assets,
                            title,
                            rationale,
                            priority,
                            min_reason_score=-99,
                            min_acceptance_score=-1,
                            fit_context=fit_context,
                            _stretch=True,
                        ),
                    )
                return None
            market_context = profile.cached(
                "market",
                cache_key,
                lambda: evaluate_trade_market_realism(
                    send_assets=send_assets,
                    receive_assets=receive_assets,
                    my_shape=my_shape,
                    partner_shape=partner_shape,
                    partner_name=partner_name,
                    partner_profile=partner_profile,
                    league_settings=league_settings,
                    send_score=profile.score(send_assets),
                    receive_score=profile.score(receive_assets),
                    explicit_player_focus=explicit_player_focus,
                    focused_player_ids=focused_player_ids,
                    selection_driven=selection_driven,
                ),
            )
            if market_context.get("hard_fail"):
                if trace is not None and not _stretch:
                    trace.count("market_hard")
                    trace.count_hard_flags(market_context.get("hard_fail_flags"))
                return None
            if int(market_context.get("score") or 0) < min_acceptance_score:
                if trace is not None:
                    trace.count("market")
                    trace.offer(
                        "market",
                        min_acceptance_score - int(market_context.get("score") or 0),
                        lambda: make_reasoned_idea(
                            send_assets,
                            receive_assets,
                            title,
                            rationale,
                            priority,
                            min_reason_score=-99,
                            min_acceptance_score=-1,
                            fit_context=fit_context,
                            _stretch=True,
                        ),
                    )
                return None
            waiver_guardrail = profile.cached(
                "waiver_alternative",
                cache_key,
                lambda: _waiver_alternative_guardrail(
                    my_shape,
                    receive_assets,
                    waiver_alternative_context,
                ),
            )
            final_rationale = " ".join(
                part
                for part in [
                    reasoning.get("summary", ""),
                    rationale,
                    market_context.get("summary", ""),
                    waiver_guardrail.get("summary", ""),
                    str(market_context.get("roster_note") or ""),
                    *[str(a.get("availability_note") or "") for a in receive_assets if a.get("availability_note")],
                ]
                if part
            ).strip()
            with profile.stage("confidence_scoring"):
                idea = _make_idea(
                    partner_name,
                    send_assets,
                    receive_assets,
                    my_mode,
                    partner_mode,
                    title,
                    final_rationale,
                    priority + int(reasoning["score"]) + int(round((int(market_context.get("score") or 0) - 50) / 4.0)),
                    reasoning_tags=reasoning["tags"],
                    reasoning_summary=reasoning["summary"],
                    my_strategy=str(my_shape.get("strategy") or my_mode),
                    partner_strategy=str(partner_shape.get("strategy") or partner_mode),
                    send_score=profile.score(send_assets),
                    receive_score=profile.score(receive_assets),
                )
                idea = _apply_strategy_context_to_idea(idea, reasoning, my_shape)
                return _attach_trade_assessment_fields(
                    idea,
                    fit_context=fit_context,
                    market_context=market_context,
                    waiver_guardrail=waiver_guardrail,
                )

        def make_package(*assets: Dict[str, Any]) -> List[Dict[str, Any]]:
            with profile.stage("package_construction"):
                return list(assets)

        def package_fit_priority(send_assets, receive_assets) -> int:
            key = f"{partner_roster_id}:{profile.package_key(send_assets, receive_assets)}"
            with profile.stage("package_scoring"):
                return profile.cached(
                    "priority",
                    key,
                    lambda: _fit_priority(send_assets, receive_assets, my_shape, partner_shape),
                )

        def package_fit_context(send_assets, receive_assets) -> Dict[str, Any]:
            key = f"{partner_roster_id}:{profile.package_key(send_assets, receive_assets)}"
            with profile.stage("package_scoring"):
                return profile.cached(
                    "fit",
                    key,
                    lambda: _trade_fit_context(
                        my_shape,
                        partner_shape,
                        send_assets,
                        receive_assets,
                        partner_name,
                    ),
                )

        my_player_assets = list(base_my_player_assets)
        with profile.stage("candidate_target_generation"):
            my_player_assets.sort(
                key=lambda asset: (
                    _player_trade_fit(
                        asset,
                        str(asset.get("role") or "Flex"),
                        my_shape,
                        partner_shape,
                    ),
                    asset["score"],
                ),
                reverse=True,
            )

            partner_player_assets = [
                _player_asset(row, score_field=score_field)
                for _, row in partner_team_df.iterrows()
                if _row_score(row, score_field) > 0
            ]
            partner_player_assets.sort(
                key=lambda asset: (
                    _target_trade_fit(asset, my_shape, partner_shape),
                    asset["score"],
                ),
                reverse=True,
            )
            if target_viability.enabled():
                partner_player_assets = _viable_target_assets(
                    partner_player_assets,
                    partner_team_df,
                    strategy=str(my_shape.get("strategy") or my_mode),
                    league_settings=league_settings,
                    target_cap=target_cap,
                )
            partner_target_players = [
                asset
                for asset in partner_player_assets
                if asset["position"] in pos_focus
                and (
                    asset["position"] in partner_shape.get("surplus", [])
                    or asset["position"] in my_shape.get("needs", [])
                    or asset["score"] >= _vs(6500)
                )
            ] or [
                asset
                for asset in partner_player_assets[:target_cap]
                if _acquire_candidate_allowed(asset["position"], my_shape, partner_shape)
            ]
            partner_pick_assets = [
                _pick_asset(pick, score_multiplier=pick_score_multiplier)
                for pick in roster_pick_assets.get(partner_roster_id, [])
            ]
            partner_pick_assets = [pick for pick in partner_pick_assets if int(pick.get("round") or 99) <= 3]
            # Patterns 1b and 3 draw straight from a value-sorted partner
            # pool with no position-needs filter at all (unlike
            # partner_target_players above, which patterns 1/2 use). Gate out
            # positions the acquiring team already has covered and isn't
            # missing -- see _acquire_candidate_allowed.
            gated_partner_players = [
                asset
                for asset in partner_player_assets[:14]
                if _acquire_candidate_allowed(asset["position"], my_shape, partner_shape)
            ]

        # 1. Consolidate two movable pieces into a real need-position starter.
        for target in partner_target_players[:target_cap]:
            if target["score"] < _vs(2500):
                continue
            for i, first in enumerate(my_player_assets[:outgoing_cap]):
                for second in my_player_assets[i + 1 : outgoing_cap + 2]:
                    if str(first.get("position") or "").upper() in my_needs and str(first.get("position") or "").upper() not in my_surplus:
                        continue
                    if str(second.get("position") or "").upper() in my_needs and str(second.get("position") or "").upper() not in my_surplus:
                        continue
                    send_assets = make_package(first, second)
                    receive_assets = make_package(target)
                    send_score = profile.score(send_assets)
                    if target["score"] <= max(first["score"], second["score"]) + _vs(500):
                        continue
                    if not _value_fits(send_score, target["score"], low=_vs(-1800), high=_vs(900)):
                        continue
                    fit_bonus = package_fit_priority(send_assets, receive_assets)
                    if fit_bonus < 6:
                        continue
                    fit_context = package_fit_context(send_assets, receive_assets)
                    if fit_context["score"] < 0 or fit_context["partner_score"] <= 0:
                        continue
                    idea = make_reasoned_idea(
                        send_assets,
                        receive_assets,
                        "Consolidate for starter",
                        (
                            f"Uses depth or surplus pieces to buy a stronger {target['position']} while keeping your weak rooms intact. "
                            f"{fit_context['rationale']}"
                        ).strip(),
                        88 + fit_bonus + fit_context["score"],
                        min_reason_score=12,
                        min_acceptance_score=58,
                        fit_context=fit_context,
                    )
                    if idea:
                        add_idea(idea)
                        break

        # 1a. Consolidate depth INSIDE a stacked position into a better player
        # at that same position. Judged player by player, never by the room's
        # total: the target must beat the best player you already have there,
        # and a pile of mid-value bench players is only the price, never the
        # reason the room "looks deep". Pattern 1 above cannot reach this --
        # its targets are limited to a need position, a partner surplus or an
        # elite (6,500+) player, and a team stacked at WR has no WR need.
        my_best_by_pos: Dict[str, int] = {}
        for _, my_row in my_team_df.iterrows():
            row_pos = str(my_row.get("position") or "").upper()
            my_best_by_pos[row_pos] = max(my_best_by_pos.get(row_pos, 0), _row_score(my_row, score_field))
        stacked_targets = [
            asset
            for asset in partner_player_assets
            if str(asset.get("position") or "").upper() in my_surplus
            and int(asset["score"]) >= my_best_by_pos.get(str(asset.get("position") or "").upper(), 0) + _vs(500)
            and asset["score"] >= _vs(2500)
        ]
        for target in stacked_targets[:target_cap]:
            target_pos = str(target.get("position") or "").upper()
            same_pos_pieces = [
                asset
                for asset in my_player_assets[: outgoing_cap + 4]
                if str(asset.get("position") or "").upper() == target_pos
                and _is_surplus_asset(my_shape, asset)
                and int(asset["score"]) < int(target["score"])
            ]
            for i, first in enumerate(same_pos_pieces):
                for second in same_pos_pieces[i + 1 :]:
                    send_assets = make_package(first, second)
                    receive_assets = make_package(target)
                    send_score = profile.score(send_assets)
                    if not _value_fits(send_score, target["score"], low=_vs(-1800), high=_vs(900)):
                        continue
                    fit_context = package_fit_context(send_assets, receive_assets)
                    if fit_context["score"] < 0 or fit_context["partner_score"] <= 0:
                        continue
                    idea = make_reasoned_idea(
                        send_assets,
                        receive_assets,
                        "Consolidate depth for a better starter",
                        (
                            f"You are stacked at {target_pos}; this turns two spare {target_pos}s into the best "
                            f"{target_pos} on your roster. {fit_context['rationale']}"
                        ).strip(),
                        86 + fit_context["score"],
                        min_reason_score=12,
                        min_acceptance_score=58,
                        fit_context=fit_context,
                    )
                    if idea:
                        add_idea(idea)
                        break
                else:
                    continue
                break

        # 1b. Trade one movable piece directly for a comparable partner piece
        # — the plain value-for-value swap real leagues make constantly.
        # Patterns 1, 2, 3, and 4 all require either a second outgoing player
        # or at least one draft pick on one side of the table; when a search
        # is restricted to a single player (Trade Finder's own single-select
        # case, coridian_'s "zero plausible trades" report) and neither
        # roster has spare pick capital in play, none of those patterns can
        # ever fire and an otherwise ordinary, fair one-for-one swap is
        # missed entirely — this closes that gap.
        for player in my_player_assets[:outgoing_cap]:
            player_pos = str(player.get("position") or "").upper()
            if player_pos in my_needs and player_pos not in my_surplus:
                continue
            for target in gated_partner_players:
                if target["score"] < _vs(1500):
                    continue
                send_assets = make_package(player)
                receive_assets = make_package(target)
                if not _value_fits(player["score"], target["score"], low=_vs(-1200), high=_vs(1200)):
                    continue
                if trace is not None:
                    trace.count("candidates")
                fit_bonus = package_fit_priority(send_assets, receive_assets)
                if fit_bonus < 0:
                    if trace is not None:
                        trace.count("my_fit")
                    continue
                fit_context = package_fit_context(send_assets, receive_assets)
                if fit_context["score"] < 0 or fit_context["partner_score"] <= 0:
                    if trace is not None:
                        trace.count("partner_fit" if fit_context["partner_score"] <= 0 else "my_fit")
                    continue
                idea = make_reasoned_idea(
                    send_assets,
                    receive_assets,
                    "Direct one-for-one swap",
                    (
                        "A straight value-for-value swap with no draft picks required on either side. "
                        f"{fit_context['rationale']}"
                    ).strip(),
                    70 + fit_bonus + fit_context["score"],
                    fit_context=fit_context,
                )
                if idea:
                    add_idea(idea)
                    break

        # 2. Buy a need-position upgrade with one player plus one owned pick.
        # An explicit Trade Finder pick selection opts in regardless of
        # strategy -- the caller said they'd move these picks.
        if not selection_driven and active_strategy in {"contender", "fringe_contender", "retool"} and my_pick_assets:
            for target in partner_target_players[:target_cap]:
                if target["score"] < _vs(3500):
                    continue
                for player in my_player_assets[:outgoing_cap]:
                    player_pos = str(player.get("position") or "").upper()
                    if player_pos in my_needs and player_pos not in my_surplus:
                        continue
                    if player["position"] == target["position"] and player["score"] >= target["score"] - _vs(500):
                        continue
                    for pick in my_pick_assets[:4]:
                        send_assets = make_package(player, pick)
                        receive_assets = make_package(target)
                        if not _value_fits(profile.score(send_assets), target["score"], low=_vs(-1800), high=_vs(700)):
                            continue
                        fit_bonus = package_fit_priority(send_assets, receive_assets)
                        if fit_bonus < 4:
                            continue
                        fit_context = package_fit_context(send_assets, receive_assets)
                        if fit_context["score"] < 0 or fit_context["partner_score"] <= 0:
                            continue
                        idea = make_reasoned_idea(
                            send_assets,
                            receive_assets,
                            "Buy need-position upgrade",
                            (
                                f"Uses an owned pick plus a movable piece to address your {target['position']} need. "
                                f"{fit_context['rationale']}"
                            ).strip(),
                            78 + fit_bonus + fit_context["score"],
                            min_reason_score=10,
                            min_acceptance_score=56,
                            fit_context=fit_context,
                        )
                        if idea:
                            add_idea(idea)
                            break

        # 3. Sell an older/high-value player for a younger player plus a pick.
        if partner_pick_assets:
            for player in my_player_assets[:outgoing_cap]:
                player_pos = str(player.get("position") or "").upper()
                if player_pos in my_needs and player_pos not in my_surplus:
                    continue
                try:
                    player_age = float(player.get("age"))
                except Exception:
                    player_age = 0
                if active_strategy in {"rebuild", "tank"} and player_age < age_profile.REBUILD_SELL_MIN_AGE and player["score"] > _vs(3500):
                    continue
                for young_target in gated_partner_players:
                    try:
                        target_age = float(young_target.get("age"))
                    except Exception:
                        target_age = 99
                    if target_age > age_profile.REBUILD_TARGET_MAX_AGE and active_strategy in {"rebuild", "tank"}:
                        continue
                    if young_target["score"] >= player["score"]:
                        continue
                    if young_target["score"] < _vs(1500):
                        continue
                    for pick in partner_pick_assets[:5]:
                        pick_round = int(pick.get("round") or 99)
                        if player["score"] >= _vs(5000) and young_target["score"] < player["score"] * 0.45:
                            continue
                        if (
                            player["score"] >= _vs(7500)
                            and pick_round != 1
                            and young_target["score"] < player["score"] * 0.65
                        ):
                            continue
                        send_assets = make_package(player)
                        receive_assets = make_package(young_target, pick)
                        if not _value_fits(player["score"], profile.score(receive_assets), low=_vs(-900), high=_vs(1600)):
                            continue
                        fit_bonus = package_fit_priority(send_assets, receive_assets)
                        if fit_bonus < 0:
                            continue
                        fit_context = package_fit_context(send_assets, receive_assets)
                        if fit_context["score"] < 0 or fit_context["partner_score"] <= 0:
                            continue
                        is_younger = target_age < player_age if player_age else False
                        idea = make_reasoned_idea(
                            send_assets,
                            receive_assets,
                            "Get younger plus pick" if is_younger else "Player plus pick return",
                            (
                                "Moves value out of a movable roster spot and brings back future capital with a playable return. "
                                f"{fit_context['rationale']}"
                            ).strip(),
                            72 + fit_bonus + fit_context["score"] + (10 if active_strategy == "tank" else 8 if active_strategy == "rebuild" else 0) + (5 if is_younger else 0),
                            min_reason_score=8,
                            min_acceptance_score=54,
                            fit_context=fit_context,
                        )
                        if idea:
                            add_idea(idea)
                            break

        # 4. Convert a movable player directly into owned picks. A Trade
        # Finder "picks back" request opts in regardless of strategy and
        # drops the young-player guard (the caller explicitly asked what
        # this player fetches in picks).
        if (active_strategy in {"rebuild", "tank"} or require_receive_picks) and partner_pick_assets:
            useful_picks = partner_pick_assets[:6]
            for player in my_player_assets[:outgoing_cap]:
                player_pos = str(player.get("position") or "").upper()
                if player_pos in my_needs and player_pos not in my_surplus:
                    continue
                try:
                    player_age = float(player.get("age"))
                except Exception:
                    player_age = 0
                if not require_receive_picks and player_age < age_profile.REBUILD_SELL_MIN_AGE and player["score"] > _vs(3000):
                    continue
                pick_packages = [make_package(pick) for pick in useful_picks]
                for i, first in enumerate(useful_picks):
                    for second in useful_picks[i + 1 :]:
                        if first.get("label") != second.get("label"):
                            pick_packages.append(make_package(first, second))
                for receive_assets in pick_packages:
                    send_assets = make_package(player)
                    if not _value_fits(player["score"], profile.score(receive_assets), low=_vs(-1300), high=_vs(2200)):
                        continue
                    fit_bonus = package_fit_priority(send_assets, receive_assets)
                    if fit_bonus < 4:
                        continue
                    fit_context = package_fit_context(send_assets, receive_assets)
                    if fit_context["score"] < 0 or fit_context["partner_score"] <= 0:
                        continue
                    idea = make_reasoned_idea(
                        send_assets,
                        receive_assets,
                        "Convert veteran to picks",
                        (
                            "Moves a non-core player into draft capital that this team actually owns. "
                            f"{fit_context['rationale']}"
                        ).strip(),
                        76 + fit_bonus + fit_context["score"],
                        min_reason_score=8,
                        min_acceptance_score=52,
                        fit_context=fit_context,
                    )
                    if idea:
                        add_idea(idea)
                        break

        # 4b. Ask for their pick (handshakes extension, DYNASTYGM_ASK_PICK_IDEA_V1):
        # when the partner holds surplus pick capital and several real signals
        # (posture, need, age, habits) make a pick plausible, offer a movable
        # player for ONE of their picks. Picks keep the shared pick price already
        # on the asset (pick_value_components); acceptance, the 9% cap and the
        # 12% hard ceiling are the same gates every other package passes.
        if (
            partner_pick_assets
            and not selection_driven
            and not require_receive_players
            and not require_receive_picks
            and partner_context.ask_pick_enabled()
        ):
            ask_picks = sorted(
                (p for p in partner_pick_assets if int(p.get("round") or 99) <= 2),
                key=lambda p: -int(p.get("score") or 0),
            )[:4]
            ask_found = 0
            for player in my_player_assets[:outgoing_cap]:
                if not ask_picks or ask_found >= partner_context.ASK_PICK_MAX_PER_PARTNER:
                    break
                player_pos = str(player.get("position") or "").upper()
                if player_pos in my_needs and player_pos not in my_surplus:
                    continue
                plan = partner_context.ask_pick_plan(
                    partner_shape.get("partner_context"),
                    partner_strategy=str(partner_shape.get("strategy") or partner_shape.get("mode") or ""),
                    partner_needs=partner_shape.get("needs") or [],
                    send_assets=[player],
                )
                if not plan:
                    continue
                for pick in ask_picks:
                    send_assets = make_package(player)
                    receive_assets = make_package(pick)
                    if not _value_fits(player["score"], profile.score(receive_assets), low=_vs(-1100), high=_vs(900)):
                        continue
                    fit_bonus = package_fit_priority(send_assets, receive_assets)
                    if fit_bonus < 0:
                        continue
                    fit_context = package_fit_context(send_assets, receive_assets)
                    if fit_context["score"] < 0 or fit_context["partner_score"] <= 0:
                        continue
                    idea = make_reasoned_idea(
                        send_assets,
                        receive_assets,
                        partner_context.ASK_PICK_TITLE,
                        f"{plan['rationale']} {fit_context['rationale']}".strip(),
                        74 + fit_bonus + fit_context["score"],
                        min_reason_score=8,
                        min_acceptance_score=56,
                        fit_context=fit_context,
                    )
                    if idea:
                        idea["ask_pick_reasons"] = list(plan["reasons"])
                        add_idea(idea)
                        ask_found += 1
                        break

        # 5. Trade Finder: shop the WHOLE selection. Every asset the caller
        # ticked (players and picks) goes out together in ONE package -- a
        # selection is a hard constraint, never a menu the engine may drop
        # items from. Candidates are sized by VALUE, not by a fixed floor:
        #   - the return is a partner player whose value sits in
        #     finder_value_band(send value), ranked by roster fit;
        #   - or two assets (player + player / player + pick) that together
        #     reach that band;
        #   - or partner picks only (move up / down / consolidate), the only
        #     shape "Picks back" keeps besides player + pick.
        # The user's own posture never vetoes their explicit selection (a
        # rebuilder who ticked a pick wants offers for it), so the posture
        # terms that merely dislike pick sales are added back. Everything the
        # partner or the market can still object to is applied unchanged, and
        # every elimination is counted in the FinderSearchTrace.
        if selection_driven and required_send:
            pool_players = [
                asset
                for asset in partner_player_assets
                if int(asset.get("score") or 0) >= _vs(300)
                and _acquire_candidate_allowed(asset["position"], my_shape, partner_shape)
            ]
            partner_all_picks = [
                _pick_asset(pick, score_multiplier=pick_score_multiplier)
                for pick in roster_pick_assets.get(partner_roster_id, [])
            ]
            partner_all_picks = [pick for pick in partner_all_picks if 1 <= int(pick.get("round") or 99) <= 4]

            def shop_candidate(send_assets, receive_assets, title, rationale, priority_base, min_acceptance, partner_floor):
                if trace is not None:
                    trace.count("candidates")
                priority_term, fit_term = _pick_send_posture_terms(send_assets, my_shape)
                fit_bonus = package_fit_priority(send_assets, receive_assets) - priority_term
                fit_context = dict(package_fit_context(send_assets, receive_assets))
                fit_context["score"] = int(fit_context["score"]) - fit_term
                fit_context["my_score"] = int(fit_context["my_score"]) - fit_term

                def stretch(stage_title=title):
                    return make_reasoned_idea(
                        send_assets,
                        receive_assets,
                        stage_title,
                        rationale,
                        priority_base,
                        min_reason_score=-99,
                        min_acceptance_score=-1,
                        fit_context=fit_context,
                        _stretch=True,
                    )

                if fit_bonus < 0 or fit_context["score"] < 0:
                    if trace is not None:
                        trace.count("my_fit")
                        trace.offer("my_fit", abs(min(fit_bonus, fit_context["score"])), stretch)
                    return None
                if fit_context["partner_score"] <= partner_floor:
                    if trace is not None:
                        trace.count("partner_fit")
                        trace.offer("partner_fit", abs(fit_context["partner_score"] - partner_floor), stretch)
                    return None
                return make_reasoned_idea(
                    send_assets,
                    receive_assets,
                    title,
                    f"{rationale} {fit_context['rationale']}".strip(),
                    priority_base + fit_bonus + fit_context["score"],
                    min_reason_score=8,
                    min_acceptance_score=min_acceptance,
                    fit_context=fit_context,
                )

            def shop_whole_selection(
                send_assets: List[Dict[str, Any]], added: List[str], *, alternative: bool = False
            ) -> bool:
                """Search this partner for a return to `send_assets`.
                True when at least one package was accepted. `alternative`
                searches a package that leaves a selected asset out; its
                results are kept apart and only ever shown labelled."""

                accepted = False

                def accept(idea: Dict[str, Any] | None) -> bool:
                    if not idea:
                        return False
                    if added:
                        idea["finder_added_assets"] = list(added)
                    if alternative:
                        idea["finder_missing_selected"] = missing_selected_assets(required_send, send_assets)
                        key = profile.package_key(idea["send_assets"], idea["receive_assets"])
                        if key not in alternative_keys:
                            alternative_keys.add(key)
                            alternative_ideas.append(idea)
                        return True
                    add_idea(idea)
                    return True

                send_value = profile.score(send_assets)
                low, high = finder_value_band(send_value)
                if trace is not None:
                    trace.note_pool(send_value, partner_name, pool_players)
                fit_sorted = sorted(
                    pool_players,
                    key=lambda asset: (
                        -_target_trade_fit(asset, my_shape, partner_shape),
                        abs(int(asset["score"]) - send_value),
                    ),
                )
                in_band = [
                    asset for asset in fit_sorted if _value_fits(send_value, int(asset["score"]), low=low, high=high)
                ]
                if not in_band:
                    reach = [asset for asset in pool_players if int(asset["score"]) > send_value]
                    if trace is not None and pool_players:
                        trace.count("value_band")
                    if trace is not None and reach and (
                        min(int(a["score"]) for a in reach) - send_value <= max(_vs(1500), 2 * send_value)
                    ):
                        # The cheapest player above the selection is actionable
                        # ("add ~X more to reach him"); a player far BELOW it
                        # would just be an overpay, so it is never offered.
                        nearest = min(reach, key=lambda asset: int(asset["score"]) - send_value)
                        outside = int(nearest["score"]) - send_value - high
                        trace.offer(
                            "value_band",
                            max(0, outside),
                            lambda nearest=nearest: make_reasoned_idea(
                                send_assets,
                                make_package(nearest),
                                "Selection for a player",
                                "Closest player value to the assets you chose to shop.",
                                60,
                                min_reason_score=-99,
                                min_acceptance_score=-1,
                                _stretch=True,
                            ),
                        )
                if not require_receive_picks:
                    for target in in_band[:6]:
                        if accept(
                            shop_candidate(
                                send_assets,
                                make_package(target),
                                "Your selection for a player",
                                "Turns the assets you chose to shop into a playable roster piece.",
                                70,
                                54,
                                0,
                            )
                        ):
                            accepted = True
                            break

                # Two-asset returns (player + player, player + pick) that reach
                # the band together; pairs are drawn from the best-fitting
                # pieces so the search stays bounded.
                pair_pool = fit_sorted[:10] + partner_all_picks[:5]
                pair_packages = []
                for first, second in combinations(pair_pool, 2):
                    if first.get("asset_type") == "player" and second.get("asset_type") == "player":
                        if require_receive_picks:
                            continue
                    elif first.get("asset_type") == "pick" and second.get("asset_type") == "pick":
                        continue
                    face_value = int(first.get("score") or 0) + int(second.get("score") or 0)
                    # The bundle must still reach the band after its extra
                    # piece is discounted (it costs a roster spot), and it
                    # must not exceed the band's ceiling at face value.
                    pair_value = _package_fairness_value([first, second])
                    if not _value_fits(send_value, pair_value, low=low, high=high):
                        continue
                    if face_value - send_value > high:
                        continue
                    pair_packages.append((first, second, abs(face_value - send_value)))
                pair_packages.sort(key=lambda row: row[2])
                for first, second, _gap in pair_packages[:6]:
                    if accept(
                        shop_candidate(
                            send_assets,
                            make_package(first, second),
                            "Your selection for two assets",
                            "Spreads the assets you chose to shop across two pieces coming back.",
                            66,
                            54,
                            0,
                        )
                    ):
                        accepted = True
                        break

                # Picks for picks (move up, move down, consolidate, spread).
                swap_band = int(min(_vs(900), max(_vs(250), round(send_value * 0.20))))
                send_signature = sorted((_safe_int(a.get("season")), _safe_int(a.get("round"))) for a in send_assets)
                receive_pick_packages = [
                    pkg
                    for pkg in _bounded_pick_packages(partner_all_picks, max_size=2, limit=120)
                    if abs(profile.score(pkg) - send_value) <= swap_band
                    and sorted((_safe_int(a.get("season")), _safe_int(a.get("round"))) for a in pkg) != send_signature
                ]
                receive_pick_packages.sort(key=lambda pkg: abs(profile.score(pkg) - send_value))
                for receive_picks in receive_pick_packages[:3]:
                    # Pick-for-pick carries no positional signal; the partner's
                    # only roster-based objection is posture (a rebuilder
                    # paying future capital), so require "not strongly against".
                    if accept(
                        shop_candidate(
                            send_assets,
                            make_package(*receive_picks),
                            "Picks for picks" if all(a.get("asset_type") == "pick" for a in send_assets) else "Your selection for picks",
                            "Reshapes your assets into draft capital.",
                            64,
                            54,
                            -4,
                        )
                    ):
                        accepted = True
                        break
                return accepted

            full_send = make_package(*required_send)
            full_ok = shop_whole_selection(full_send, [])
            if len(required_send) >= 2:
                # Search each "leave one out" package so the user can be shown a real alternative
                # that is explicitly labelled as NOT including the asset. This runs even when the
                # whole selection produced a candidate here: that candidate can still be rejected
                # by the user-side Analyzer gate later, and an alternative must exist then (a
                # partner whose full package was gate-rejected used to contribute none). Probes
                # are only ever SHOWN when nothing includes the whole selection. They are not
                # counted in the funnel (the funnel describes the user's actual selection) and
                # never become results.
                live_trace, trace = trace, None
                try:
                    for left_out in range(len(required_send)):
                        subset = [a for i, a in enumerate(required_send) if i != left_out]
                        shop_whole_selection(make_package(*subset), [], alternative=True)
                finally:
                    trace = live_trace
            if not full_ok and sweetener_pick_assets:
                # Nothing works for this partner with exactly what the user
                # chose. A pick may be added to make it work, but it is the
                # engine's addition: flagged `we_added` and labelled as such.
                for sweetener in sorted(sweetener_pick_assets, key=lambda pick: int(pick.get("score") or 0))[:3]:
                    added_pick = dict(sweetener, we_added=True)
                    if shop_whole_selection(make_package(*required_send, added_pick), [str(added_pick.get("label") or "")]):
                        break

    if require_receive_picks:
        # "Picks back" is a hard filter on the return, not a ranking nudge.
        ideas = [idea for idea in ideas if _has_pick(idea.get("receive_assets") or [])]
    if require_receive_players:
        # "Players back" likewise: the return is players only, no picks.
        ideas = [
            idea for idea in ideas
            if _player_assets(idea.get("receive_assets") or []) and not _has_pick(idea.get("receive_assets") or [])
        ]

    if required_send:
        # The selection is a hard constraint: a package that leaves a selected
        # asset out is never a result, whichever pattern produced it. Packages
        # carrying an asset WE added (not selected) only stand when no package
        # without one works.
        ideas = [idea for idea in ideas if not missing_selected_assets(required_send, idea.get("send_assets") or [])]
        plain_ideas = [idea for idea in ideas if not idea.get("finder_added_assets")]
        if plain_ideas:
            ideas = plain_ideas

    with profile.stage("final_sorting"):
        ideas.sort(key=_trade_surface_sort_key, reverse=True)
        if target_viability.enabled():
            # An injured stash is a buy-low note, never a headline: every healthy fit ranks ahead of it.
            ideas.sort(key=lambda idea: 1 if _is_injured_stash_idea(idea) else 0)

    # Every surfaced idea must grade at least FAIR in the Trade Analyzer for
    # the user's side. Graded lazily in surface order, so only the ideas the
    # selection actually reaches pay for an Analyzer run.
    # The Analyzer grades on a frame carrying the walk-forward weekly projection
    # baselines (proj_ppg / proj_sd) for the user's roster, the package and the top
    # free agents. The gate must grade on the same inputs or it passes packages
    # the Analyzer then scores as losses, so attach them the same way.
    gate_pool = _hub_waiver_pool(df_players, roster_players_map)
    gate_player_ids = {str(pid) for pid in my_player_ids} | {
        str(asset.get("player_id"))
        for idea in ideas
        for side in ("send_assets", "receive_assets")
        for asset in idea.get(side) or ()
        if isinstance(asset, dict) and asset.get("player_id")
    }
    gate_players, gate_pool = trade_grade.attach_projection_baselines(
        df_players, gate_pool, gate_player_ids, score_field, lineup_settings=league_settings
    )
    gate_team_df = (
        gate_players[gate_players["player_id"].astype(str).isin({str(pid) for pid in my_player_ids})].copy()
        if "player_id" in gate_players.columns and not my_team_df.empty
        else my_team_df
    )
    gate_overflow = _hub_overflow_inputs(
        league_settings=league_settings,
        rosters=rosters,
        roster_players_map=roster_players_map,
        my_roster_id=my_roster_id,
        untouchable_names=untouchable_names,
        df_players=df_players,
        league_id=league_id,
        platform=str(getattr(platform_adapter, "platform", "") or ""),
    )
    analyzer_gate = _UserSideAnalyzerGate(
        my_team_df=gate_team_df,
        all_players_df=gate_players,
        strategy=active_strategy,
        league_settings=league_settings,
        score_field=score_field,
        waiver_df=gate_pool,
        team_needs=league_needs.for_roster(my_roster_key),
        overflow=gate_overflow,
        pick_context=hub_pick_context(roster_pick_assets, my_roster_id, gate_overflow),
    )
    selected: List[Dict[str, Any]] = []
    analyzer_rejected: List[Dict[str, Any]] = []
    tag_counts: Dict[str, int] = {}
    partner_counts: Dict[str, int] = {}
    receive_counts: Dict[str, int] = {}
    for idea in ideas:
        tag = str(idea.get("tag") or "")
        partner = str(idea.get("partner_team_name") or "")
        receive = str(idea.get("their_player") or "")
        if tag_counts.get(tag, 0) >= 3:
            continue
        if partner_counts.get(partner, 0) >= 3:
            continue
        if receive_counts.get(receive, 0) >= 2:
            continue
        if not analyzer_gate.passes(idea):
            analyzer_rejected.append(idea)
            continue
        selected.append(idea)
        tag_counts[tag] = tag_counts.get(tag, 0) + 1
        partner_counts[partner] = partner_counts.get(partner, 0) + 1
        receive_counts[receive] = receive_counts.get(receive, 0) + 1
        if len(selected) >= max_ideas:
            return _finish_finder_trace(trace, selected, analyzer_rejected)

    for idea in ideas:
        if idea not in selected and analyzer_gate.passes(idea):
            selected.append(idea)
        if len(selected) >= max_ideas:
            break

    if trace is not None and not selected and alternative_ideas:
        # Nothing honest includes the whole selection. Surface the best
        # packages that do clear the bar WITHOUT some selected asset, each
        # labelled with what it leaves out.
        alternative_ideas.sort(key=_trade_surface_sort_key, reverse=True)
        for idea in alternative_ideas:
            if len(trace.partial) >= 3:
                break
            if analyzer_gate.passes(idea):
                idea["finder_stretch_stage"] = "excludes_selection"
                trace.partial.append(idea)

    # Diversity may skip a higher-ranked idea then append it during fill,
    # which would place it after lower-ranked survivors. Restore surface
    # rank among the selected set without changing membership or scores.
    selected.sort(key=posture_surface_sort_key, reverse=True)
    return _finish_finder_trace(trace, selected, analyzer_rejected)


def _finish_finder_trace(
    trace: "FinderSearchTrace | None",
    selected: List[Dict[str, Any]],
    analyzer_rejected: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    if trace is None:
        return selected
    trace.count("accepted", len(selected))
    if analyzer_rejected:
        trace.count("analyzer", len(analyzer_rejected))
    if not selected:
        for idea in analyzer_rejected:
            score = int(idea.get("analyzer_trade_score") or 0)
            trace.offer("analyzer", max(0.0, -score) / 100.0, lambda idea=idea: dict(idea))
    return selected


def _find_roster_id_for_player(
    roster_players_map: Dict[int, List[str]],
    player_id: str,
) -> int:
    target = str(player_id or "")
    if not target:
        return 0
    for roster_id, player_ids in roster_players_map.items():
        if target in set(player_ids or []):
            return int(roster_id)
    return 0


def _player_hub_path_label(
    selected_asset: Dict[str, Any],
    send_assets: List[Dict[str, Any]],
    receive_assets: List[Dict[str, Any]],
    strategy: str,
    mode: str,
) -> str:
    send_players = _player_assets(send_assets)
    receive_players = _player_assets(receive_assets)
    selected_score = int(selected_asset.get("score") or 0)
    receive_score = _score_assets(receive_assets)
    has_send_pick = _has_pick(send_assets)
    has_receive_pick = _has_pick(receive_assets)
    selected_pos = str(selected_asset.get("position") or "").upper()
    strategy_key = normalize_team_strategy(strategy)

    if mode == "target_player":
        send_picks = _pick_assets(send_assets)
        firsts = sum(1 for asset in send_picks if _safe_int(asset.get("round"), 99) == 1)
        if has_send_pick and not send_players:
            return "Premium pick package" if firsts else "Future value package"
        if len(send_players) == 1 and not has_send_pick:
            send_pos = str(send_players[0].get("position") or "").upper()
            if send_pos and send_pos == selected_pos:
                return "Positional swap"
            return "Cheapest acquisition path"
        if len(send_players) >= 2 and not has_send_pick:
            return "Elite consolidation"
        if has_send_pick and len(send_players) == 1:
            if firsts and int(send_players[0].get("score") or 0) >= _vs(5000):
                return "Star + capital"
            return "Player + pick path"
        if has_send_pick:
            return "Elite consolidation"
        return "Best trade partner"

    if has_receive_pick and not receive_players:
        return "Trade for future picks"
    if has_receive_pick and receive_players:
        try:
            selected_age = float(selected_asset.get("age") or 0)
        except Exception:
            selected_age = 0.0
        receive_ages = [float(asset.get("age") or 0) for asset in receive_players if float_or_default_any(asset.get("age"), 0) > 0]
        if receive_ages and selected_age and min(receive_ages) + 1.5 < selected_age:
            return "Age-down opportunity"
        return "Sell-high opportunity"
    if len(send_players) > 1 and receive_players:
        return "Package-upgrade opportunity"
    if (
        len(receive_players) == 1
        and str(receive_players[0].get("position") or "").upper() == selected_pos
        and receive_score >= selected_score + _vs(450)
    ):
        return f"Upgrade {selected_pos} tier"
    if (
        len(receive_players) == 1
        and str(receive_players[0].get("position") or "").upper() == selected_pos
        and abs(receive_score - selected_score) <= _vs(900)
    ):
        return "Lateral value pivot"
    if strategy_key in {"contender", "fringe_contender"}:
        return "Contender move"
    if strategy_key in {"rebuild", "tank"}:
        return "Rebuild move"
    return "Roster-fit path"


def _my_player_candidate_reason(
    selected_asset: Dict[str, Any],
    my_shape: Dict[str, Any],
) -> str:
    pos = str(selected_asset.get("position") or "").upper()
    tier = str(selected_asset.get("player_tier") or "").strip()
    age = float_or_default_any(selected_asset.get("age"), 0.0)
    strategy = normalize_team_strategy(my_shape.get("strategy") or my_shape.get("mode"))
    injury_positions = set(my_shape.get("injured_starter_positions") or [])

    if _is_surplus_asset(my_shape, selected_asset):
        return f"{selected_asset.get('label')} is a realistic chip because he is surplus to your {pos} room."
    if strategy in {"rebuild", "tank"} and age_profile.at_least(age, age_profile.REBUILD_SELL_MIN_AGE):
        return f"{selected_asset.get('label')} is a candidate because an older {tier or pos} can be converted into younger value or picks."
    if strategy in {"contender", "fringe_contender"} and pos not in injury_positions:
        return f"{selected_asset.get('label')} is movable because you can use this asset to push current lineup strength without opening an injury hole at {pos}."
    if tier in {"Star", "Core Starter"}:
        return f"{selected_asset.get('label')} is one of your clearest leverage pieces if you want to change the roster shape meaningfully."
    return f"{selected_asset.get('label')} is movable because this roster can use the asset to solve a more important need."


def _my_player_solution_reason(
    selected_asset: Dict[str, Any],
    receive_assets: List[Dict[str, Any]],
    my_shape: Dict[str, Any],
) -> str:
    receive_positions = _asset_positions(receive_assets)
    needs = set(my_shape.get("needs") or [])
    strategy = normalize_team_strategy(my_shape.get("strategy") or my_shape.get("mode"))
    hits = [pos for pos in CORE_POSITIONS if pos in receive_positions and pos in needs]
    if hits:
        return f"Moving this player helps address your {', '.join(hits[:2])} weakness."
    if _has_pick(receive_assets):
        if strategy in {"rebuild", "tank"}:
            return "Moving this player extends the roster timeline by adding draft capital."
        return "Moving this player creates more flexibility for the next upgrade."
    try:
        selected_age = float(selected_asset.get("age") or 0)
    except Exception:
        selected_age = 0.0
    receive_age = _asset_avg_age(receive_assets)
    if receive_age is not None and selected_age and receive_age + 1.0 < selected_age:
        return "Moving this player refreshes the age curve without walking away from value."
    return "Moving this player improves roster fit more than it helps your current construction."


def _target_partner_reason(
    target_asset: Dict[str, Any],
    partner_shape: Dict[str, Any],
    send_assets: List[Dict[str, Any]],
    partner_name: str,
) -> str:
    pos = str(target_asset.get("position") or "").upper()
    strategy = normalize_team_strategy(partner_shape.get("strategy") or partner_shape.get("mode"))
    if _is_surplus_asset(partner_shape, target_asset):
        return f"{partner_name} may move this player because he is surplus to their {pos} room."
    send_positions = _asset_positions(send_assets)
    partner_needs = set(partner_shape.get("needs") or [])
    need_hits = send_positions & partner_needs
    if need_hits:
        return f"{partner_name} may consider it because the return covers {_format_pos_list(need_hits)}."
    if strategy in {"rebuild", "tank"} and _has_pick(send_assets):
        return f"{partner_name} may move this player because the return adds future capital that fits their timeline."
    if partner_shape.get("injured_starter_positions") and _asset_positions(send_assets) & set(partner_shape.get("injured_starter_positions") or []):
        return f"{partner_name} may move this player because your package gives healthy cover where injuries are already biting."
    if strategy in {"contender", "fringe_contender"} and send_positions:
        return f"{partner_name} would need a win-now reason; this is harder unless the incoming talent clearly starts."
    return f"{partner_name} may move this player if the package helps a weaker room or improves future flexibility."


def _target_fit_reason(
    target_asset: Dict[str, Any],
    my_shape: Dict[str, Any],
) -> str:
    pos = str(target_asset.get("position") or "").upper()
    strategy = normalize_team_strategy(my_shape.get("strategy") or my_shape.get("mode"))
    age = float_or_default_any(target_asset.get("age"), 0.0)
    if pos in set(my_shape.get("needs") or []):
        return f"This player fits because {pos} is one of your current pressure positions."
    if strategy in {"rebuild", "tank"} and age_profile.at_most(age, age_profile.REBUILD_TARGET_MAX_AGE):
        return "This player fits because the age curve lines up with a longer timeline."
    if strategy in {"contender", "fringe_contender"} and age_profile.within(age, age_profile.CONTENDER_WINDOW_AGES):
        return "This player fits because the profile helps a win-now roster immediately."
    if int(target_asset.get("score") or 0) >= _vs(9000):
        return "This is an elite consolidation target: the package should pay a premium for a single cornerstone."
    return "This player fits as a high-end talent upgrade, not as a depth or injury patch."


def _explicit_acquisition_injury_motivates(
    my_shape: Mapping[str, Any] | None,
    receive_assets: List[Dict[str, Any]] | None,
) -> bool:
    """True only when incoming positions cover a real injury/status hole."""
    shape = my_shape or {}
    injured = {
        str(pos or "").upper()
        for pos in list(shape.get("injured_starter_positions") or [])
        + list(shape.get("temporary_injury_need_positions") or [])
        if str(pos or "").strip()
    }
    receive_positions = _asset_positions(receive_assets or [])
    return bool(injured & receive_positions)


def _select_hub_ideas(ideas: List[Dict[str, Any]], max_ideas: int) -> List[Dict[str, Any]]:
    selected: List[Dict[str, Any]] = []
    path_counts: Dict[str, int] = {}
    partner_counts: Dict[str, int] = {}
    for idea in ideas:
        path = str(idea.get("hub_path") or idea.get("tag") or "")
        partner = str(idea.get("partner_team_name") or "")
        if path_counts.get(path, 0) >= 2:
            continue
        if partner_counts.get(partner, 0) >= 3:
            continue
        selected.append(idea)
        path_counts[path] = path_counts.get(path, 0) + 1
        partner_counts[partner] = partner_counts.get(partner, 0) + 1
        if len(selected) >= max_ideas:
            return selected
    return selected[:max_ideas]


PLAYER_SEARCH_PACKAGE_BUDGET = 480
PLAYER_SEARCH_STRUCTURE_BUDGETS = {
    "one_for_one": 72,
    "player_plus_pick": 180,
    "player_plus_player": 72,
    "multi_asset": 96,
}
PLAYER_SEARCH_EMPTY_LEAD = (
    "We couldn't build a value-coherent package around this player "
    "from the assets currently available in your league."
)
_PLAYER_SEARCH_EMPTY_REASONS = (
    (
        "rejected_market_hard_fail",
        "Closest matches fail hard roster or asset-validity checks.",
    ),
    (
        "rejected_value_window",
        "Closest matches sit too far apart in value to be coherent.",
    ),
    (
        "rejected_partner_fit",
        "Closest matches require assets the likely trade partners don't own.",
    ),
    (
        "rejected_user_roster_fit",
        "Closest matches would strain your current roster construction.",
    ),
    (
        "rejected_acceptance",
        "Closest matches are harder to execute than a realistic partner path.",
    ),
    (
        "rejected_strategy",
        "Closest matches fight the current team strategy.",
    ),
    (
        "no_direct_match",
        "Direct player-for-player matches were not available in this league.",
    ),
)


def _empty_player_search_funnel() -> Dict[str, Any]:
    return {
        "partner_teams_considered": 0,
        "raw_packages_constructed": 0,
        "packages_containing_focal": 0,
        "one_for_one_candidates": 0,
        "player_plus_pick_candidates": 0,
        "player_plus_player_candidates": 0,
        "multi_asset_candidates": 0,
        "rejected_value_window": 0,
        "rejected_user_roster_fit": 0,
        "rejected_partner_fit": 0,
        "rejected_acceptance": 0,
        "rejected_market_hard_fail": 0,
        "market_hard_fail_total": 0,
        "market_hard_fail_unknown": 0,
        "rejected_strategy": 0,
        "deduped": 0,
        "final_strict_results": 0,
        "final_expanded_results": 0,
        "final_exploratory_results": 0,
        "candidates_scored": 0,
        "search_elapsed_ms": 0,
        "pick_universe_max_round": 4,
        "pick_universe_years": 0,
        "construction_budget_hits": 0,
        "partners_skipped_empty_join": 0,
        "closest_one_for_one_delta": None,
        "closest_player_plus_pick_delta": None,
        "closest_player_plus_player_delta": None,
        "closest_multi_asset_delta": None,
        "closest_one_for_one_stage": "",
        "closest_player_plus_pick_stage": "",
        "closest_player_plus_player_stage": "",
        "closest_multi_asset_stage": "",
        "closest_rejected_packages": [],
        "stage_ms_primary_board": 0,
        "stage_ms_construction": 0,
        "stage_ms_value_window": 0,
        "stage_ms_market": 0,
        "stage_ms_user_fit": 0,
        "stage_ms_partner_fit": 0,
        "stage_ms_acceptance": 0,
        "stage_ms_strategy": 0,
        "stage_ms_dedupe": 0,
        "stage_ms_frame_normalize": 0,
        "stage_ms_universe": 0,
        "stage_ms_roster_index": 0,
        "stage_ms_team_shape": 0,
        "stage_ms_partner_prep": 0,
        "team_shape_hits": 0,
        "team_shape_misses": 0,
        "skipped_automatic_board": 0,
        "target_value": 0,
        "normal_package_max_value": 0,
        "blockbuster_mode_triggered": False,
        "premium_player_pool_size": 0,
        "premium_pick_pool_size": 0,
        "max_players_allowed": 0,
        "max_firsts_allowed": 0,
        "max_seconds_allowed": 0,
        "max_assets_allowed": 0,
        "combinations_considered": 0,
        "combinations_pruned_by_value": 0,
        "combinations_pruned_by_quality": 0,
        "combinations_market_rejected": 0,
        "combinations_trust_rejected": 0,
        "best_pretrust_value_gap": None,
        "empty_reason": "",
        "raw_blockbuster_candidates": 0,
        "candidates_after_value_window": 0,
        "candidates_after_market_realism": 0,
        "candidates_before_trust": 0,
        "candidates_after_trust": 0,
        "candidates_after_final_validity": 0,
        "strict_count_pre_visibility": 0,
        "expanded_count_pre_visibility": 0,
        "exploratory_count_pre_visibility": 0,
        "strict_count_visible": 0,
        "expanded_count_visible": 0,
        "exploratory_count_visible": 0,
        "post_construction_rejections": {},
        "best_candidate_send_value": None,
        "best_candidate_receive_value": None,
        "best_candidate_value_gap": None,
        "best_candidate_asset_count": None,
        "best_candidate_first_count": None,
        "best_candidate_second_count": None,
        "best_candidate_rejection_stage": "",
        "best_candidate_rejection_reason": "",
        "league_format": "",
        "ranking_explain": [],
        "ranking_explain_rejected": [],
        "stage_ms_ranking": 0,
        "stage_ms_trust": 0,
    }


def _package_structure_kind(
    send_assets: List[Dict[str, Any]],
    receive_assets: List[Dict[str, Any]],
) -> str:
    send_players = _player_assets(send_assets)
    receive_players = _player_assets(receive_assets)
    send_picks = _pick_assets(send_assets)
    receive_picks = _pick_assets(receive_assets)
    player_count = len(send_players) + len(receive_players)
    pick_count = len(send_picks) + len(receive_picks)
    if player_count == 2 and pick_count == 0 and len(send_players) == 1:
        return "one_for_one"
    if player_count >= 1 and pick_count >= 1 and player_count <= 2:
        return "player_plus_pick"
    if player_count >= 2 and pick_count == 0:
        return "player_plus_player"
    return "multi_asset"


def _count_package_structure(diagnostics: Dict[str, Any], kind: str) -> None:
    key = {
        "one_for_one": "one_for_one_candidates",
        "player_plus_pick": "player_plus_pick_candidates",
        "player_plus_player": "player_plus_player_candidates",
        "multi_asset": "multi_asset_candidates",
    }.get(kind, "multi_asset_candidates")
    diagnostics[key] = _safe_int(diagnostics.get(key), 0) + 1


def _owned_search_picks(
    pick_assets: List[Dict[str, Any]],
    *,
    max_round: int = 4,
    limit: int = 8,
) -> List[Dict[str, Any]]:
    owned = [
        pick
        for pick in (pick_assets or [])
        if 1 <= _safe_int(pick.get("round"), 99) <= max_round
    ]
    owned.sort(key=lambda asset: int(asset.get("score") or 0), reverse=True)
    return owned[:limit]


def _bounded_pick_packages(
    pick_assets: List[Dict[str, Any]],
    *,
    max_size: int = 3,
    limit: int = 12,
) -> List[List[Dict[str, Any]]]:
    packages: List[List[Dict[str, Any]]] = []
    for size in range(1, max_size + 1):
        for combo in combinations(pick_assets, size):
            labels = [str(asset.get("label") or "") for asset in combo]
            if len(set(labels)) != len(labels):
                continue
            packages.append(list(combo))
            if len(packages) >= limit:
                return packages
    return packages


BLOCKBUSTER_MAX_PLAYERS = 2
BLOCKBUSTER_MAX_FIRSTS = 3
BLOCKBUSTER_MAX_SECONDS = 2
BLOCKBUSTER_MAX_ASSETS = 5
BLOCKBUSTER_COMBO_BUDGET = 96
BLOCKBUSTER_VALUE_LOW = -4200
BLOCKBUSTER_VALUE_HIGH = 1800
BLOCKBUSTER_TARGET_FLOOR = 7200
_BLOCKBUSTER_TRUST_FLAGS = {
    "cornerstone_protection",
    "user_core_protection",
    "protected_outgoing",
    "asset_quality_downgrade",
}


def _asset_score(asset: Mapping[str, Any]) -> int:
    return int(asset.get("score") or 0)


def _normal_acquisition_max_send_value(
    players: Sequence[Mapping[str, Any]],
    picks: Sequence[Mapping[str, Any]],
) -> int:
    """Largest send value reachable under the existing strict/expanded loops."""
    ranked_players = sorted((_asset_score(asset) for asset in players), reverse=True)
    ranked_picks = sorted((_asset_score(asset) for asset in picks), reverse=True)
    early_picks = sorted(
        (
            _asset_score(asset)
            for asset in picks
            if _safe_int(asset.get("round"), 99) <= 2
        ),
        reverse=True,
    )
    caps = [0]
    if ranked_players:
        caps.append(ranked_players[0])
    if ranked_players and ranked_picks:
        caps.append(ranked_players[0] + ranked_picks[0])
    if len(ranked_players) >= 2:
        caps.append(ranked_players[0] + ranked_players[1])
    if len(ranked_players) >= 3:
        caps.append(sum(ranked_players[:3]))
    if ranked_players and len(ranked_picks) >= 2:
        caps.append(ranked_players[0] + ranked_picks[0] + ranked_picks[1])
    if len(ranked_players) >= 2 and ranked_picks:
        caps.append(ranked_players[0] + ranked_players[1] + ranked_picks[0])
    if len(early_picks) >= 3:
        caps.append(sum(early_picks[:3]))
    if len(early_picks) >= 4:
        caps.append(sum(early_picks[:4]))
    return max(caps)


def _blockbuster_should_trigger(
    *,
    target_value: int,
    normal_max: int,
    accepted_ideas: int,
) -> bool:
    if target_value < _vs(BLOCKBUSTER_TARGET_FLOOR):
        return False
    cannot_clear_expanded = target_value - _vs(1200) > normal_max
    return cannot_clear_expanded or accepted_ideas <= 0


def _iter_blockbuster_send_packages(
    players: Sequence[Dict[str, Any]],
    picks: Sequence[Dict[str, Any]],
    target_value: int,
    diagnostics: Dict[str, Any],
) -> List[List[Dict[str, Any]]]:
    """Bounded premium-player × premium-pick search. Not a roster Cartesian product."""
    floor = max(_vs(1800), int(target_value * 0.18))
    ranked_players = sorted(players, key=_asset_score, reverse=True)
    premium_players = [asset for asset in ranked_players if _asset_score(asset) >= floor][:6]
    if not premium_players:
        premium_players = ranked_players[:2]
    firsts = sorted(
        [asset for asset in picks if _safe_int(asset.get("round"), 99) == 1],
        key=_asset_score,
        reverse=True,
    )[:4]
    seconds = sorted(
        [asset for asset in picks if _safe_int(asset.get("round"), 99) == 2],
        key=_asset_score,
        reverse=True,
    )[:4]
    diagnostics["premium_player_pool_size"] = len(premium_players)
    diagnostics["premium_pick_pool_size"] = len(firsts) + len(seconds)
    diagnostics["max_players_allowed"] = BLOCKBUSTER_MAX_PLAYERS
    diagnostics["max_firsts_allowed"] = BLOCKBUSTER_MAX_FIRSTS
    diagnostics["max_seconds_allowed"] = BLOCKBUSTER_MAX_SECONDS
    diagnostics["max_assets_allowed"] = BLOCKBUSTER_MAX_ASSETS

    min_send = target_value - _vs(BLOCKBUSTER_VALUE_HIGH)
    max_send = target_value - _vs(BLOCKBUSTER_VALUE_LOW)
    ranked: List[tuple] = []
    considered = 0
    seen_keys: set[str] = set()

    def consider(package: List[Dict[str, Any]]) -> None:
        nonlocal considered
        if considered >= BLOCKBUSTER_COMBO_BUDGET:
            return
        considered += 1
        diagnostics["combinations_considered"] = considered
        if len(package) > BLOCKBUSTER_MAX_ASSETS:
            diagnostics["combinations_pruned_by_quality"] = (
                _safe_int(diagnostics.get("combinations_pruned_by_quality"), 0) + 1
            )
            return
        players_in = _player_assets(package)
        picks_in = _pick_assets(package)
        first_count = sum(1 for asset in picks_in if _safe_int(asset.get("round"), 99) == 1)
        second_count = sum(1 for asset in picks_in if _safe_int(asset.get("round"), 99) == 2)
        if len(players_in) > BLOCKBUSTER_MAX_PLAYERS or first_count > BLOCKBUSTER_MAX_FIRSTS:
            diagnostics["combinations_pruned_by_quality"] = (
                _safe_int(diagnostics.get("combinations_pruned_by_quality"), 0) + 1
            )
            return
        if second_count > BLOCKBUSTER_MAX_SECONDS:
            diagnostics["combinations_pruned_by_quality"] = (
                _safe_int(diagnostics.get("combinations_pruned_by_quality"), 0) + 1
            )
            return
        throw_ins = sum(1 for asset in players_in if _asset_score(asset) < _vs(1800))
        if throw_ins and (len(players_in) + len(picks_in) >= 4 or throw_ins >= 2):
            diagnostics["combinations_pruned_by_quality"] = (
                _safe_int(diagnostics.get("combinations_pruned_by_quality"), 0) + 1
            )
            return
        send_value = _score_assets(package)
        if send_value < min_send or send_value > max_send:
            diagnostics["combinations_pruned_by_value"] = (
                _safe_int(diagnostics.get("combinations_pruned_by_value"), 0) + 1
            )
            return
        key = "|".join(
            sorted(
                str(asset.get("player_id") or asset.get("label") or "")
                for asset in package
            )
        )
        if key in seen_keys:
            return
        seen_keys.add(key)
        quality = min((_asset_score(asset) for asset in package), default=0)
        ranked.append(
            (
                len(package),
                -first_count,
                -quality,
                abs(send_value - target_value),
                key,
                package,
            )
        )

    for player in premium_players:
        for n_first in range(1, min(BLOCKBUSTER_MAX_FIRSTS, len(firsts)) + 1):
            for first_combo in combinations(firsts, n_first):
                consider([player, *first_combo])
                remaining_slots = BLOCKBUSTER_MAX_ASSETS - (1 + n_first)
                for n_second in range(1, min(BLOCKBUSTER_MAX_SECONDS, len(seconds), remaining_slots) + 1):
                    for second_combo in combinations(seconds, n_second):
                        consider([player, *first_combo, *second_combo])
        if considered >= BLOCKBUSTER_COMBO_BUDGET:
            break

    if considered < BLOCKBUSTER_COMBO_BUDGET:
        for pair in combinations(premium_players[:5], 2):
            consider(list(pair))
            for n_first in range(1, min(2, len(firsts)) + 1):
                for first_combo in combinations(firsts, n_first):
                    consider([*pair, *first_combo])
                    if 2 + n_first < BLOCKBUSTER_MAX_ASSETS and seconds:
                        consider([*pair, *first_combo, seconds[0]])
            if considered >= BLOCKBUSTER_COMBO_BUDGET:
                break

    if considered < BLOCKBUSTER_COMBO_BUDGET and firsts:
        for n_first in range(2, min(BLOCKBUSTER_MAX_FIRSTS, len(firsts)) + 1):
            for first_combo in combinations(firsts, n_first):
                consider(list(first_combo))
                remaining_slots = BLOCKBUSTER_MAX_ASSETS - n_first
                for n_second in range(1, min(BLOCKBUSTER_MAX_SECONDS, len(seconds), remaining_slots) + 1):
                    for second_combo in combinations(seconds, n_second):
                        consider([*first_combo, *second_combo])

    # Total order on the scalar fields plus the package's unique dedupe key;
    # never compare the package dicts themselves (ties raised TypeError).
    ranked.sort(key=lambda item: item[:5])
    return [item[-1] for item in ranked[:16]]


PRICED_MAX_ASSETS = 4
PRICED_PLAYER_POOL = 10
PRICED_PICK_POOL = 6
PRICED_MIN_ASSET_VALUE = 900
PRICED_CANDIDATE_LIMIT = 24
PRICED_PER_LEAD_LIMIT = 4
# How far above the Analyzer's price a package may sit and still be offered
# (the partner can add one asset back to even it out).
PRICED_MAX_OVERPAY = 1500


def estimated_user_delta(
    send_assets: Sequence[Mapping[str, Any]],
    receive_assets: Sequence[Mapping[str, Any]],
) -> int:
    """The user's value delta as the Analyzer will price it, without a lineup run.

    Raw value in minus raw value out, plus the Analyzer's own signed
    consolidation premium (``trade_grade.user_consolidation_adjustment``): in
    dynasty, several pieces for one star are worth less than their sum, so the
    price of a star in pieces is the star's value plus that premium. The lineup
    model and injury terms are left to the real grade.
    """

    send_total = sum(_asset_score(a) for a in send_assets)
    receive_total = sum(_asset_score(a) for a in receive_assets)
    adjustment, _note = trade_grade.user_consolidation_adjustment(send_assets, receive_assets)
    return int(receive_total - send_total + adjustment)


def _iter_priced_send_packages(
    players: Sequence[Dict[str, Any]],
    picks: Sequence[Dict[str, Any]],
    target_asset: Dict[str, Any],
    diagnostics: Dict[str, Any],
) -> List[List[Dict[str, Any]]]:
    """Packages of up to four of the user's own assets priced to the target.

    Unlike the value-window generators (which compare raw sums and rank the
    shortest package first), this prices every combination the way the
    Analyzer will (``estimated_user_delta``) and keeps the ones that bring the
    partner's value in closest to the target's price from above: the user
    trading up is expected to pay a little over, never to be rejected for it.
    Pure arithmetic over a bounded pool, so it is cheap; the realism / fit /
    lineup checks run afterwards on the survivors.
    """

    from modules import trade_value_bands

    meaningful = [
        a for a in sorted(players, key=_asset_score, reverse=True)
        if _asset_score(a) >= _vs(PRICED_MIN_ASSET_VALUE)
    ][:PRICED_PLAYER_POOL]
    pool_picks = [
        a for a in sorted(picks, key=_asset_score, reverse=True)
        if _asset_score(a) >= _vs(PRICED_MIN_ASSET_VALUE) and _safe_int(a.get("round"), 99) <= 4
    ][:PRICED_PICK_POOL]
    pool = meaningful + pool_picks
    scored: List[tuple] = []
    for size in range(1, PRICED_MAX_ASSETS + 1):
        for package in combinations(pool, size):
            delta = estimated_user_delta(package, [target_asset])
            deal = trade_value_bands.deal_size_for(sum(_asset_score(a) for a in package), _asset_score(target_asset))
            if delta > trade_value_bands.cuts_for(deal).accept or delta < -_vs(PRICED_MAX_OVERPAY):
                continue
            # Closest to the price first; from above (user pays) beats from below.
            scored.append((abs(delta) + (0 if delta <= 0 else _vs(250)), size, list(package), delta))
    scored.sort(key=lambda item: (item[0], item[1]))
    diagnostics["priced_pool_size"] = len(pool)
    diagnostics["priced_in_band"] = len(scored)
    chosen: List[List[Dict[str, Any]]] = []
    lead_counts: Dict[str, int] = {}
    for _rank, _size, package, _delta in scored:
        lead = max(package, key=_asset_score)
        lead_key = str(lead.get("player_id") or lead.get("label") or "")
        if lead_counts.get(lead_key, 0) >= PRICED_PER_LEAD_LIMIT:
            continue
        lead_counts[lead_key] = lead_counts.get(lead_key, 0) + 1
        chosen.append(package)
        if len(chosen) >= PRICED_CANDIDATE_LIMIT:
            break
    return chosen


def _median_int(values: List[int]) -> int:
    nums = sorted(int(value) for value in values)
    if not nums:
        return 0
    mid = len(nums) // 2
    if len(nums) % 2:
        return nums[mid]
    return int(round((nums[mid - 1] + nums[mid]) / 2.0))


def freeze_player_search_roster_map(mapping: Mapping[Any, Any] | None) -> tuple:
    rows = []
    for key, player_ids in (mapping or {}).items():
        roster_id = _safe_int(key)
        if roster_id <= 0:
            continue
        rows.append(
            (
                roster_id,
                tuple(str(pid) for pid in (player_ids or []) if str(pid or "").strip()),
            )
        )
    return tuple(sorted(rows, key=lambda item: item[0]))


def thaw_player_search_roster_map(items) -> Dict[int, List[str]]:
    thawed: Dict[int, List[str]] = {}
    for roster_id, player_ids in items or ():
        rid = _safe_int(roster_id)
        if rid <= 0:
            continue
        thawed[rid] = [str(pid) for pid in (player_ids or []) if str(pid or "").strip()]
    return thawed


def freeze_player_search_pick_assets(assets) -> tuple:
    rows = []
    iterable: List[Dict[str, Any]] = []
    if isinstance(assets, Mapping):
        for owner_id, picks in assets.items():
            for pick in picks or []:
                payload = dict(pick or {})
                payload.setdefault("owner_roster_id", owner_id)
                iterable.append(payload)
    else:
        iterable = list(assets or [])
    for pick in iterable:
        owner_id = _safe_int(pick.get("owner_roster_id"))
        if owner_id <= 0 or str(pick.get("asset_type") or "pick") != "pick":
            continue
        rows.append(
            (
                owner_id,
                str(pick.get("label") or ""),
                _safe_int(pick.get("score")),
                _safe_int(pick.get("season")),
                _safe_int(pick.get("round")),
                _safe_int(pick.get("original_roster_id")),
            )
        )
    return tuple(rows)


def thaw_player_search_pick_assets(items) -> Dict[int, List[Dict[str, Any]]]:
    by_owner: Dict[int, List[Dict[str, Any]]] = {}
    for owner_id, label, score, season, round_num, original_id in items or ():
        rid = _safe_int(owner_id)
        if rid <= 0:
            continue
        by_owner.setdefault(rid, []).append(
            {
                "asset_type": "pick",
                "label": str(label or f"{season} Round {round_num}"),
                "score": _safe_int(score),
                "season": _safe_int(season),
                "round": _safe_int(round_num),
                "original_roster_id": _safe_int(original_id) or rid,
                "owner_roster_id": rid,
            }
        )
    return by_owner


def _normalize_roster_players_map(mapping: Mapping[Any, Any] | None) -> Dict[int, List[str]]:
    normalized: Dict[int, List[str]] = {}
    for key, player_ids in (mapping or {}).items():
        roster_id = _safe_int(key)
        if roster_id <= 0:
            continue
        normalized[roster_id] = [
            str(pid) for pid in (player_ids or []) if str(pid or "").strip()
        ]
    return normalized


def _record_closest_structure(
    diagnostics: Dict[str, Any],
    kind: str,
    delta: int,
    stage: str,
) -> None:
    delta_key = {
        "one_for_one": "closest_one_for_one_delta",
        "player_plus_pick": "closest_player_plus_pick_delta",
        "player_plus_player": "closest_player_plus_player_delta",
        "multi_asset": "closest_multi_asset_delta",
    }.get(kind, "closest_multi_asset_delta")
    stage_key = delta_key.replace("_delta", "_stage")
    previous = diagnostics.get(delta_key)
    if previous is None or abs(int(delta)) < abs(_safe_int(previous)):
        diagnostics[delta_key] = int(delta)
        diagnostics[stage_key] = str(stage or "")


def _add_stage_ms(diagnostics: Dict[str, Any], key: str, started: float) -> None:
    elapsed = round((time.perf_counter() - started) * 1000, 3)
    diagnostics[key] = round(float_or_default_any(diagnostics.get(key), 0.0) + elapsed, 3)


def _safe_package_shape(
    send_assets: List[Dict[str, Any]],
    receive_assets: List[Dict[str, Any]],
    *,
    delta: int,
    market_context: Dict[str, Any] | None = None,
    fit_context: Dict[str, Any] | None = None,
    stage: str,
) -> Dict[str, Any]:
    send_players = _player_assets(send_assets)
    receive_players = _player_assets(receive_assets)
    send_picks = _pick_assets(send_assets)
    receive_picks = _pick_assets(receive_assets)
    market = market_context or {}
    fit = fit_context or {}
    return {
        "send_total": _score_assets(send_assets),
        "receive_total": _score_assets(receive_assets),
        "delta": int(delta),
        "send_player_count": len(send_players),
        "send_pick_count": len(send_picks),
        "receive_player_count": len(receive_players),
        "receive_pick_count": len(receive_picks),
        "structure": _package_structure_kind(send_assets, receive_assets),
        "stage": str(stage or ""),
        "hard_fail_flags": list(market.get("hard_fail_flags") or []),
        "market_score": _safe_int(market.get("score"), 0),
        "fit_score": _safe_int(fit.get("score"), 0),
        "partner_fit_score": _safe_int(fit.get("partner_score"), 0),
    }


def _record_closest_rejected_packages(
    diagnostics: Dict[str, Any],
    row: Dict[str, Any],
    *,
    limit: int = 3,
) -> None:
    closest = list(diagnostics.get("closest_rejected_packages") or [])
    closest.append(row)
    closest.sort(key=lambda item: (abs(_safe_int(item.get("delta"))), str(item.get("structure") or "")))
    diagnostics["closest_rejected_packages"] = closest[: max(1, int(limit))]


def _count_market_hard_fail(diagnostics: Dict[str, Any], flags: List[str] | None) -> None:
    diagnostics["rejected_market_hard_fail"] = (
        _safe_int(diagnostics.get("rejected_market_hard_fail"), 0) + 1
    )
    diagnostics["market_hard_fail_total"] = (
        _safe_int(diagnostics.get("market_hard_fail_total"), 0) + 1
    )
    names = [str(flag).strip() for flag in (flags or []) if str(flag).strip()]
    if not names:
        diagnostics["market_hard_fail_unknown"] = (
            _safe_int(diagnostics.get("market_hard_fail_unknown"), 0) + 1
        )
        return
    for flag in dict.fromkeys(names):
        key = f"market_hard_fail_{flag}"
        diagnostics[key] = _safe_int(diagnostics.get(key), 0) + 1


PLAYER_SEARCH_FOUNDER_KEYS = (
    "focal_found",
    "focal_value",
    "score_field_used",
    "league_teams",
    "eligible_partner_teams",
    "partner_teams_considered",
    "roster_assets_visible",
    "fantasy_relevant_player_assets",
    "future_picks_visible",
    "pick_universe_years",
    "pick_universe_max_round",
    "traded_pick_ownership_moves",
    "pick_source",
    "roster_source",
    "assets_discarded_missing_value",
    "partners_skipped_empty_join",
    "median_partner_player_value",
    "max_partner_player_value",
    "median_pick_value",
    "max_pick_value",
    "raw_packages_constructed",
    "packages_containing_focal",
    "one_for_one_candidates",
    "player_plus_pick_candidates",
    "player_plus_player_candidates",
    "multi_asset_candidates",
    "candidates_scored",
    "rejected_value_window",
    "rejected_user_roster_fit",
    "rejected_partner_fit",
    "rejected_acceptance",
    "rejected_market_hard_fail",
    "market_hard_fail_total",
    "market_hard_fail_unknown",
    "rejected_strategy",
    "deduped",
    "final_strict_results",
    "final_expanded_results",
    "final_exploratory_results",
    "search_elapsed_ms",
    "construction_budget_hits",
    "closest_one_for_one_delta",
    "closest_player_plus_pick_delta",
    "closest_player_plus_player_delta",
    "closest_multi_asset_delta",
    "closest_one_for_one_stage",
    "closest_player_plus_pick_stage",
    "closest_player_plus_player_stage",
    "closest_multi_asset_stage",
    "closest_rejected_packages",
    "stage_ms_primary_board",
    "stage_ms_construction",
    "stage_ms_value_window",
    "stage_ms_market",
    "stage_ms_user_fit",
    "stage_ms_partner_fit",
    "stage_ms_acceptance",
    "stage_ms_strategy",
    "stage_ms_dedupe",
    "stage_ms_frame_normalize",
    "stage_ms_universe",
    "stage_ms_roster_index",
    "stage_ms_team_shape",
    "stage_ms_partner_prep",
    "team_shape_hits",
    "team_shape_misses",
    "team_shape_lineup_ms",
    "team_shape_injury_ms",
    "team_shape_needs_ms",
    "team_shape_signature_ms",
    "dataframe_copies",
    "universe_scans",
    "roster_index_calls",
    "draft_context_skipped",
    "strategy_curve",
    "streamlit_cache_data_absent",
    "session_cache_status",
    "skipped_automatic_board",
    "target_value",
    "normal_package_max_value",
    "blockbuster_mode_triggered",
    "premium_player_pool_size",
    "premium_pick_pool_size",
    "max_players_allowed",
    "max_firsts_allowed",
    "max_seconds_allowed",
    "max_assets_allowed",
    "combinations_considered",
    "combinations_pruned_by_value",
    "combinations_pruned_by_quality",
    "combinations_market_rejected",
    "combinations_trust_rejected",
    "best_pretrust_value_gap",
    "strict_count",
    "expanded_count",
    "exploratory_count",
    "empty_reason",
    "raw_blockbuster_candidates",
    "candidates_after_value_window",
    "candidates_after_market_realism",
    "candidates_before_trust",
    "candidates_after_trust",
    "candidates_after_final_validity",
    "strict_count_pre_visibility",
    "expanded_count_pre_visibility",
    "exploratory_count_pre_visibility",
    "strict_count_visible",
    "expanded_count_visible",
    "exploratory_count_visible",
    "post_construction_rejections",
    "best_candidate_send_value",
    "best_candidate_receive_value",
    "best_candidate_value_gap",
    "best_candidate_asset_count",
    "best_candidate_first_count",
    "best_candidate_second_count",
    "best_candidate_rejection_stage",
    "best_candidate_rejection_reason",
    "league_format",
    "ranking_explain",
    "ranking_explain_rejected",
    "stage_ms_ranking",
    "stage_ms_trust",
)


def player_search_founder_report(search_result: Mapping[str, Any] | None) -> Dict[str, Any]:
    payload = search_result if isinstance(search_result, Mapping) else {}
    diagnostics = payload.get("diagnostics")
    diagnostics = diagnostics if isinstance(diagnostics, Mapping) else {}
    report = {}
    for key in PLAYER_SEARCH_FOUNDER_KEYS:
        if key in diagnostics:
            report[key] = diagnostics[key]
    for key, value in diagnostics.items():
        if str(key).startswith("market_hard_fail_") and key not in report:
            report[key] = value
        if str(key).startswith("presentation_") and key not in report:
            report[key] = value
    report["visible_ideas"] = len(payload.get("ideas") or [])
    report["primary_count"] = _safe_int(payload.get("primary_count"), 0)
    report["expanded_count"] = _safe_int(payload.get("expanded_count"), 0)
    report["exploratory_count"] = _safe_int(payload.get("exploratory_count"), 0)
    return report


def _idea_source_counts(ideas: Sequence[Mapping[str, Any]] | None) -> Dict[str, int]:
    counts = {"strict": 0, "expanded": 0, "exploratory": 0}
    for idea in ideas or []:
        source = str(idea.get("hub_search_source") or "primary")
        if source == "exploratory":
            counts["exploratory"] += 1
        elif source == "expanded":
            counts["expanded"] += 1
        else:
            counts["strict"] += 1
    return counts


def _best_candidate_snapshot(ideas: Sequence[Mapping[str, Any]] | None) -> Dict[str, Any]:
    ranked = list(ideas or [])
    if not ranked:
        return {}
    idea = ranked[0]
    send = list(idea.get("send_assets") or [])
    receive = list(idea.get("receive_assets") or [])
    send_value = _score_assets(send)
    receive_value = _score_assets(receive)
    firsts = sum(1 for asset in send if _safe_int(asset.get("round"), 99) == 1)
    seconds = sum(1 for asset in send if _safe_int(asset.get("round"), 99) == 2)
    return {
        "best_candidate_send_value": send_value,
        "best_candidate_receive_value": receive_value,
        "best_candidate_value_gap": send_value - receive_value,
        "best_candidate_asset_count": len(send),
        "best_candidate_first_count": firsts,
        "best_candidate_second_count": seconds,
        "best_candidate_rejection_stage": "",
        "best_candidate_rejection_reason": "",
    }


def record_player_search_trust_funnel(
    diagnostics: Dict[str, Any],
    *,
    raw_ideas: Sequence[Mapping[str, Any]] | None,
    enforced_ideas: Sequence[Mapping[str, Any]] | None,
    blocked_reason_counts: Mapping[str, int] | None = None,
    trust_elapsed_ms: float = 0.0,
) -> Dict[str, Any]:
    raw = list(raw_ideas or [])
    visible = list(enforced_ideas or [])
    pre = _idea_source_counts(raw)
    post = _idea_source_counts(visible)
    diagnostics["candidates_after_value_window"] = _safe_int(
        diagnostics.get("value_window_pass"),
        _safe_int(diagnostics.get("candidates_after_value_window"), 0),
    )
    diagnostics["candidates_after_market_realism"] = _safe_int(
        diagnostics.get("market_realism_pass"),
        _safe_int(diagnostics.get("candidates_after_market_realism"), 0),
    )
    diagnostics["candidates_before_trust"] = len(raw)
    diagnostics["candidates_after_trust"] = len(visible)
    diagnostics["candidates_after_final_validity"] = len(visible)
    diagnostics["strict_count_pre_visibility"] = pre["strict"]
    diagnostics["expanded_count_pre_visibility"] = pre["expanded"]
    diagnostics["exploratory_count_pre_visibility"] = pre["exploratory"]
    diagnostics["strict_count_visible"] = post["strict"]
    diagnostics["expanded_count_visible"] = post["expanded"]
    diagnostics["exploratory_count_visible"] = post["exploratory"]
    diagnostics["visible_ideas"] = len(visible)
    rejections = {
        str(reason): _safe_int(count, 0)
        for reason, count in dict(blocked_reason_counts or {}).items()
        if _safe_int(count, 0) > 0
    }
    diagnostics["post_construction_rejections"] = rejections
    diagnostics["stage_ms_trust"] = round(float(trust_elapsed_ms or 0.0), 3)
    if visible:
        diagnostics.update(_best_candidate_snapshot(visible))
        diagnostics["best_candidate_rejection_stage"] = ""
        diagnostics["best_candidate_rejection_reason"] = ""
    elif raw:
        diagnostics.update(_best_candidate_snapshot(raw))
        if rejections:
            reason, _count = max(rejections.items(), key=lambda item: item[1])
            diagnostics["best_candidate_rejection_stage"] = "trust"
            diagnostics["best_candidate_rejection_reason"] = reason
        else:
            diagnostics["best_candidate_rejection_stage"] = "final_validity"
            diagnostics["best_candidate_rejection_reason"] = "dropped_after_validity"
    return diagnostics


def _mark_exploratory_idea(idea: Dict[str, Any]) -> Dict[str, Any]:
    updated = dict(idea)
    updated["hub_search_source"] = "exploratory"
    updated["trade_confidence_label"] = "Low"
    updated["trade_surface_tier"] = "secondary"
    updated["trade_headline_ready"] = False
    updated["hub_exploratory"] = True
    path = str(updated.get("hub_path") or "").strip()
    if path and "exploratory" not in path.casefold() and "harder" not in path.casefold():
        updated["hub_path"] = f"Harder to execute · {path}"
    elif not path:
        updated["hub_path"] = "Harder to execute"
    return updated


def _select_target_player_search_ideas(
    ideas: List[Dict[str, Any]],
    max_ideas: int,
) -> List[Dict[str, Any]]:
    ranked = sorted(ideas, key=_target_player_sort_key, reverse=True)
    return _select_hub_ideas(ranked, max_ideas)


def _select_player_search_ideas(
    ideas: List[Dict[str, Any]],
    max_ideas: int,
) -> List[Dict[str, Any]]:
    primary = [idea for idea in ideas if str(idea.get("hub_search_source") or "primary") == "primary"]
    expanded = [idea for idea in ideas if str(idea.get("hub_search_source") or "") == "expanded"]
    exploratory = [idea for idea in ideas if str(idea.get("hub_search_source") or "") == "exploratory"]
    selected = _select_hub_ideas(primary, max_ideas)
    remaining = max(0, max_ideas - len(selected))
    if remaining:
        selected.extend(_select_hub_ideas(expanded, remaining))
    remaining = max(0, max_ideas - len(selected))
    if remaining and (not selected or len(selected) < min(2, max_ideas)):
        selected.extend(_select_hub_ideas(exploratory, min(3, remaining)))
    elif remaining:
        selected.extend(_select_hub_ideas(exploratory, min(2, remaining)))
    return selected[:max_ideas]


def _explicit_acquisition_ranking_row(idea: Mapping[str, Any]) -> Dict[str, Any]:
    send = list(idea.get("send_assets") or [])
    return {
        "path": str(idea.get("hub_path") or ""),
        "group": str(idea.get("hub_search_source") or "primary"),
        "send_labels": [str(asset.get("label") or "") for asset in send],
        "send_value": _safe_int(idea.get("my_score"), 0),
        "receive_value": _safe_int(idea.get("their_score"), 0),
        "value_gap": _safe_int(idea.get("my_score"), 0) - _safe_int(idea.get("their_score"), 0),
        "headliner_ratio": idea.get("headliner_ratio"),
        "asset_count": len(send),
        "first_count": sum(1 for asset in send if _safe_int(asset.get("round"), 99) == 1),
        "second_count": sum(1 for asset in send if _safe_int(asset.get("round"), 99) == 2),
        "market_realism_score": _safe_int(idea.get("market_realism_score"), 0),
        "acquisition_quality_score": _safe_int(idea.get("acquisition_quality_score"), 0),
        "positional_market_adjustment": _safe_int(idea.get("positional_market_adjustment"), 0),
        "consolidation_premium": _safe_int(idea.get("consolidation_premium"), 0),
        "consolidation_premium_required": _safe_int(idea.get("consolidation_premium_required"), 0),
        "partner_fit_score": _safe_int(idea.get("partner_fit_score"), 0),
        "confidence": str(idea.get("trade_confidence_label") or ""),
        "league_format": str(idea.get("league_format") or ""),
        "outgoing_headliner_tier": str(idea.get("outgoing_headliner_tier") or ""),
        "target_tier": str(idea.get("target_tier") or ""),
        "rank_reason": str(idea.get("hub_path") or ""),
    }


def _hub_diagnostic_summary(diagnostics: Dict[str, int] | None) -> str:
    counts = diagnostics or {}
    labels = {
        "no_direct_match": "no direct package match",
        "no_value_match": "no value match",
        "rejected_value_window": "no value match",
        "no_roster_fit": "no roster fit",
        "rejected_user_roster_fit": "no roster fit",
        "no_partner_fit": "no partner fit",
        "rejected_partner_fit": "no partner fit",
        "no_reasoning_fit": "no valid package fit",
        "rejected_acceptance": "no valid package fit",
        "no_market_realism": "no plausible acceptance path",
        "rejected_market_hard_fail": "no plausible acceptance path",
        "rejected_strategy": "no strategy fit",
    }
    ranked = sorted(
        ((key, _safe_int(value, 0)) for key, value in counts.items() if _safe_int(value, 0) > 0 and key in labels),
        key=lambda item: item[1],
        reverse=True,
    )
    if not ranked:
        return ""
    seen = []
    for key, _ in ranked:
        label = labels[key]
        if label not in seen:
            seen.append(label)
        if len(seen) >= 3:
            break
    return ", ".join(seen)


def player_search_engine_result_count(search_result: Mapping[str, Any] | None) -> int:
    payload = search_result if isinstance(search_result, Mapping) else {}
    diagnostics = payload.get("diagnostics")
    diagnostics = diagnostics if isinstance(diagnostics, Mapping) else {}
    return (
        _safe_int(diagnostics.get("final_strict_results"), 0)
        + _safe_int(diagnostics.get("final_expanded_results"), 0)
        + _safe_int(diagnostics.get("final_exploratory_results"), 0)
    )


def player_search_empty_state_copy(search_result: Mapping[str, Any] | None) -> tuple[str, str]:
    payload = search_result if isinstance(search_result, Mapping) else {}
    if payload.get("ideas"):
        return "", ""
    if player_search_engine_result_count(payload) > 0:
        return (
            "Valid packages were found but could not be displayed after validity checks.",
            "",
        )
    diagnostics = payload.get("diagnostics")
    diagnostics = diagnostics if isinstance(diagnostics, Mapping) else {}
    ranked = sorted(
        (
            (key, _safe_int(diagnostics.get(key), 0), reason)
            for key, reason in _PLAYER_SEARCH_EMPTY_REASONS
            if _safe_int(diagnostics.get(key), 0) > 0
        ),
        key=lambda item: item[1],
        reverse=True,
    )
    if not ranked:
        return PLAYER_SEARCH_EMPTY_LEAD, ""
    return PLAYER_SEARCH_EMPTY_LEAD, ranked[0][2]


def player_hub_rejection_diagnostic(
    search_result: Mapping[str, Any] | None,
    *,
    limit: int = 10,
) -> Dict[str, Any]:
    """Sanitized DEV/TEST provenance for a real player-search zero state."""

    payload = search_result if isinstance(search_result, Mapping) else {}
    diagnostics = payload.get("diagnostics")
    diagnostics = diagnostics if isinstance(diagnostics, Mapping) else {}
    hard_stages = {"ownership", "market_realism", "trust"}
    closest = []
    for raw in list(diagnostics.get("closest_rejections") or [])[: max(0, int(limit))]:
        if not isinstance(raw, Mapping):
            continue
        stage = str(raw.get("stage") or "unknown")
        closest.append(
            {
                "assets": [str(value) for value in list(raw.get("assets") or [])],
                "send_value": _safe_int(raw.get("send_value"), 0),
                "receive_value": _safe_int(raw.get("receive_value"), 0),
                "difference": _safe_int(raw.get("difference"), 0),
                "ratio": raw.get("ratio"),
                "stage": stage,
                "reason": str(raw.get("reason") or ""),
                "constraint": "hard" if stage in hard_stages else "soft",
            }
        )
    counts = {
        key: int(value)
        for key, value in diagnostics.items()
        if isinstance(value, (int, float)) and not isinstance(value, bool)
    }
    return {
        "counts": counts,
        "closest_rejections": closest,
        "fallback_used": bool(payload.get("fallback_used")),
        "visible_ideas": len(payload.get("ideas") or []),
    }


def _hub_search_result(
    ideas: List[Dict[str, Any]] | None = None,
    *,
    fallback_used: bool = False,
    diagnostics: Dict[str, int] | None = None,
    primary_count: int = 0,
    expanded_count: int = 0,
    exploratory_count: int = 0,
) -> Dict[str, Any]:
    return {
        "ideas": list(ideas or []),
        "fallback_used": bool(fallback_used) or int(expanded_count or 0) > 0 or int(exploratory_count or 0) > 0,
        "diagnostics": dict(diagnostics or {}),
        "diagnostic_summary": _hub_diagnostic_summary(diagnostics),
        "primary_count": int(primary_count or 0),
        "expanded_count": int(expanded_count or 0),
        "exploratory_count": int(exploratory_count or 0),
    }


@_with_league_value_scale
def _build_my_player_fallback_ideas(
    *,
    df_summary: pd.DataFrame,
    df_players: pd.DataFrame,
    roster_players_map: Dict[int, List[str]],
    roster_pick_assets: Dict[int, List[Dict[str, Any]]],
    league_draft_capitals: List[int],
    my_roster_key: int,
    my_shape: Dict[str, Any],
    selected_asset: Dict[str, Any],
    score_field: str,
    pick_score_multiplier: float,
    active_strategy: str,
    league_settings: Dict[str, Any] | None = None,
    team_frames: Dict[int, pd.DataFrame] | None = None,
    league_needs: "roster_value_model.LeagueNeeds | None" = None,
    partner_contexts: Mapping[int, Mapping[str, Any]] | None = None,
    start_rates: Mapping[str, Mapping[str, Mapping[str, Any]]] | None = None,
) -> tuple[List[Dict[str, Any]], Dict[str, int]]:
    partner_contexts = partner_contexts or {}
    diagnostics = _empty_player_search_funnel()
    diagnostics.update(
        {
            "no_value_match": 0,
            "no_roster_fit": 0,
            "no_partner_fit": 0,
            "no_reasoning_fit": 0,
            "no_market_realism": 0,
        }
    )
    pick_years = {
        _safe_int(pick.get("season"), 0)
        for assets in (roster_pick_assets or {}).values()
        for pick in (assets or [])
        if _safe_int(pick.get("season"), 0) > 0
    }
    diagnostics["pick_universe_years"] = len(pick_years)
    my_mode = team_strategy_mode(active_strategy)
    selected_score = int(selected_asset.get("score") or 0)
    selected_age = float_or_default_any(selected_asset.get("age"), 0.0)
    ideas: List[Dict[str, Any]] = []
    seen: set[str] = set()
    exploratory_pool: List[Dict[str, Any]] = []

    def commit_idea(
        *,
        partner_name: str,
        partner_mode: str,
        outgoing: List[Dict[str, Any]],
        receive_assets: List[Dict[str, Any]],
        title: str,
        rationale: str,
        priority: int,
        reasoning: Dict[str, Any],
        fit_bonus: int,
        fit_context: Dict[str, Any],
        market_context: Dict[str, Any],
        source: str,
    ) -> Dict[str, Any]:
        idea = _make_idea(
            partner_name,
            outgoing,
            receive_assets,
            my_mode,
            partner_mode,
            title,
            " ".join(
                part
                for part in [
                    reasoning.get("summary", ""),
                    rationale,
                    fit_context.get("rationale", ""),
                    market_context.get("summary", ""),
                ]
                if part
            ).strip(),
            int(priority)
            + int(reasoning["score"])
            + int(fit_bonus)
            + int(fit_context["score"])
            + int(round((int(market_context.get("score") or 0) - 50) / 4.0)),
            reasoning_tags=reasoning["tags"],
            reasoning_summary=reasoning["summary"],
            my_strategy=str(my_shape.get("strategy") or my_mode),
            partner_strategy=str(partner_shape.get("strategy") or partner_mode),
        )
        idea = _apply_strategy_context_to_idea(idea, reasoning, my_shape)
        idea = _attach_trade_assessment_fields(
            idea,
            fit_context=fit_context,
            market_context=market_context,
        )
        idea["hub_mode"] = "my_player"
        idea["hub_search_source"] = source
        idea["hub_path"] = _player_hub_path_label(
            selected_asset, outgoing, receive_assets, active_strategy, "my_player"
        )
        idea["hub_candidate_reason"] = _my_player_candidate_reason(selected_asset, my_shape)
        idea["hub_solution_reason"] = _my_player_solution_reason(selected_asset, receive_assets, my_shape)
        if source == "exploratory":
            idea = _mark_exploratory_idea(idea)
        return idea

    def add_fallback_idea(
        partner_name: str,
        partner_mode: str,
        partner_shape: Dict[str, Any],
        receive_assets: List[Dict[str, Any]],
        title: str,
        rationale: str,
        priority: int,
        *,
        low: int,
        high: int,
        min_reason_score: int = 6,
        min_acceptance_score: int = 54,
        partner_profile: Dict[str, Any] | None = None,
        send_assets: List[Dict[str, Any]] | None = None,
        source: str = "expanded",
    ) -> None:
        outgoing = list(send_assets or [selected_asset])
        selected_id = str(selected_asset.get("player_id") or "")
        if not any(str(asset.get("player_id") or "") == selected_id for asset in outgoing):
            outgoing = [selected_asset] + outgoing
        construction_started = time.perf_counter()
        kind = _package_structure_kind(outgoing, receive_assets)
        structure_budget = PLAYER_SEARCH_STRUCTURE_BUDGETS.get(kind, PLAYER_SEARCH_STRUCTURE_BUDGETS["multi_asset"])
        kind_count_key = {
            "one_for_one": "one_for_one_candidates",
            "player_plus_pick": "player_plus_pick_candidates",
            "player_plus_player": "player_plus_player_candidates",
            "multi_asset": "multi_asset_candidates",
        }.get(kind, "multi_asset_candidates")
        if diagnostics["raw_packages_constructed"] >= PLAYER_SEARCH_PACKAGE_BUDGET:
            diagnostics["construction_budget_hits"] = (
                _safe_int(diagnostics.get("construction_budget_hits"), 0) + 1
            )
            return
        if _safe_int(diagnostics.get(kind_count_key), 0) >= structure_budget:
            diagnostics["construction_budget_hits"] = (
                _safe_int(diagnostics.get("construction_budget_hits"), 0) + 1
            )
            return
        diagnostics["raw_packages_constructed"] = (
            _safe_int(diagnostics.get("raw_packages_constructed"), 0) + 1
        )
        if any(str(asset.get("player_id") or "") == selected_id for asset in outgoing):
            diagnostics["packages_containing_focal"] = (
                _safe_int(diagnostics.get("packages_containing_focal"), 0) + 1
            )
        _count_package_structure(diagnostics, kind)
        _add_stage_ms(diagnostics, "stage_ms_construction", construction_started)
        key = _package_key(outgoing, receive_assets)
        send_score = _score_assets(outgoing)
        receive_score = _score_assets(receive_assets)
        delta = receive_score - send_score
        if key in seen:
            diagnostics["deduped"] = _safe_int(diagnostics.get("deduped"), 0) + 1
            _record_closest_structure(diagnostics, kind, delta, "dedupe")
            return
        value_started = time.perf_counter()
        if not _value_fits(send_score, receive_score, low=low, high=high):
            diagnostics["no_value_match"] += 1
            diagnostics["rejected_value_window"] = (
                _safe_int(diagnostics.get("rejected_value_window"), 0) + 1
            )
            _record_closest_structure(diagnostics, kind, delta, "value_window")
            _add_stage_ms(diagnostics, "stage_ms_value_window", value_started)
            return
        _add_stage_ms(diagnostics, "stage_ms_value_window", value_started)
        diagnostics["candidates_scored"] = _safe_int(diagnostics.get("candidates_scored"), 0) + 1
        market_started = time.perf_counter()
        market_context = evaluate_trade_market_realism(
            send_assets=outgoing,
            receive_assets=receive_assets,
            my_shape=my_shape,
            partner_shape=partner_shape,
            partner_name=partner_name,
            partner_profile=partner_profile,
            league_settings=league_settings,
            explicit_player_focus=True,
            focused_player_ids=[selected_id],
        )
        _add_stage_ms(diagnostics, "stage_ms_market", market_started)
        if market_context.get("hard_fail"):
            diagnostics["no_market_realism"] += 1
            _count_market_hard_fail(
                diagnostics,
                list(market_context.get("hard_fail_flags") or []),
            )
            _record_closest_structure(diagnostics, kind, delta, "market_hard_fail")
            _record_closest_rejected_packages(
                diagnostics,
                _safe_package_shape(
                    outgoing,
                    receive_assets,
                    delta=delta,
                    market_context=market_context,
                    stage="market_hard_fail",
                ),
            )
            return
        fit_started = time.perf_counter()
        fit_bonus = _fit_priority(outgoing, receive_assets, my_shape, partner_shape)
        _add_stage_ms(diagnostics, "stage_ms_user_fit", fit_started)
        partner_fit_started = time.perf_counter()
        fit_context = _trade_fit_context(
            my_shape,
            partner_shape,
            outgoing,
            receive_assets,
            partner_name,
        )
        _add_stage_ms(diagnostics, "stage_ms_partner_fit", partner_fit_started)
        reasoning_started = time.perf_counter()
        reasoning = _trade_reasoning_context(
            my_shape,
            partner_shape,
            outgoing,
            receive_assets,
            partner_name,
        )
        _add_stage_ms(diagnostics, "stage_ms_acceptance", reasoning_started)
        _add_stage_ms(diagnostics, "stage_ms_strategy", reasoning_started)
        soft_fail = None
        if fit_bonus < -8:
            soft_fail = "user_fit"
            diagnostics["no_roster_fit"] += 1
            diagnostics["rejected_user_roster_fit"] = (
                _safe_int(diagnostics.get("rejected_user_roster_fit"), 0) + 1
            )
            _record_closest_structure(diagnostics, kind, delta, "user_fit")
        elif int(fit_context["partner_score"]) < -30:
            soft_fail = "partner_fit"
            diagnostics["no_partner_fit"] += 1
            diagnostics["rejected_partner_fit"] = (
                _safe_int(diagnostics.get("rejected_partner_fit"), 0) + 1
            )
            _record_closest_structure(diagnostics, kind, delta, "partner_fit")
        elif reasoning["score"] < min_reason_score:
            soft_fail = "acceptance"
            diagnostics["no_reasoning_fit"] += 1
            diagnostics["rejected_acceptance"] = (
                _safe_int(diagnostics.get("rejected_acceptance"), 0) + 1
            )
            diagnostics["rejected_strategy"] = (
                _safe_int(diagnostics.get("rejected_strategy"), 0) + 1
            )
            _record_closest_structure(diagnostics, kind, delta, "acceptance")
        elif int(market_context.get("score") or 0) < min_acceptance_score:
            soft_fail = "acceptance"
            diagnostics["no_market_realism"] += 1
            diagnostics["rejected_acceptance"] = (
                _safe_int(diagnostics.get("rejected_acceptance"), 0) + 1
            )
            _record_closest_structure(diagnostics, kind, delta, "acceptance")
        else:
            _record_closest_structure(diagnostics, kind, delta, "accepted")
        stash_notes = [str(a.get("availability_note") or "") for a in receive_assets if a.get("availability_framing")]
        if stash_notes:
            # Same posture-aware framing the Trade Board gives (modules.target_viability labels).
            rationale = " ".join(part for part in (rationale, *stash_notes) if part)
        idea = commit_idea(
            partner_name=partner_name,
            partner_mode=partner_mode,
            outgoing=outgoing,
            receive_assets=receive_assets,
            title=title,
            rationale=rationale,
            priority=priority,
            reasoning=reasoning,
            fit_bonus=fit_bonus,
            fit_context=fit_context,
            market_context=market_context,
            source="exploratory" if soft_fail else source,
        )
        if soft_fail:
            exploratory_pool.append(idea)
            return
        seen.add(key)
        ideas.append(idea)

    my_team_ids = roster_players_map.get(my_roster_key, [])
    indexed_frames = team_frames if team_frames is not None else _index_roster_team_frames(
        df_players, roster_players_map
    )
    my_team_df = indexed_frames.get(my_roster_key)
    if my_team_df is None or getattr(my_team_df, "empty", True):
        my_team_df = df_players[df_players["player_id"].isin(my_team_ids)]
    selected_id = str(selected_asset.get("player_id") or "")
    complementary_sends = []
    for _, row in my_team_df.iterrows():
        if _row_score(row, score_field) <= 0:
            continue
        if str(row.get("player_id") or "") == selected_id:
            continue
        asset = _player_asset(row, score_field=score_field)
        if not _is_core_or_protected_starter(asset):
            complementary_sends.append(asset)
    complementary_sends.sort(key=lambda asset: int(asset.get("score") or 0), reverse=True)
    complementary_sends = complementary_sends[:4]
    my_balancer_picks = _owned_search_picks(
        [
            _pick_asset(pick, score_multiplier=pick_score_multiplier)
            for pick in roster_pick_assets.get(my_roster_key, [])
        ],
        max_round=4,
        limit=8,
    )

    my_managers = _my_managers(df_summary, my_roster_key)
    for _, partner_row in df_summary.iterrows():
        partner_roster_id = _safe_int(partner_row.get("roster_id"))
        if partner_roster_id <= 0 or partner_roster_id == my_roster_key or _partner_is_me(partner_row, my_managers):
            continue
        if not _partner_is_managed(partner_row):
            diagnostics["partners_skipped_orphan"] = _safe_int(diagnostics.get("partners_skipped_orphan"), 0) + 1
            continue
        partner_name = str(partner_row.get("team_name") or "Partner")
        partner_player_ids = roster_players_map.get(partner_roster_id, [])
        partner_team_df = indexed_frames.get(partner_roster_id)
        if partner_team_df is None or getattr(partner_team_df, "empty", True):
            partner_team_df = df_players[df_players["player_id"].isin(partner_player_ids)]
        if partner_team_df.empty:
            diagnostics["partners_skipped_empty_join"] = (
                _safe_int(diagnostics.get("partners_skipped_empty_join"), 0) + 1
            )
            continue
        diagnostics["partner_teams_considered"] = (
            _safe_int(diagnostics.get("partner_teams_considered"), 0) + 1
        )
        shape_started = time.perf_counter()
        partner_shape = _build_team_shape(
            df_summary,
            partner_roster_id,
            partner_team_df,
            score_field,
            roster_pick_assets.get(partner_roster_id, []),
            league_draft_capitals,
            league_settings=league_settings,
            league_needs=league_needs,
        )
        _attach_partner_context(partner_shape, partner_contexts, partner_roster_id)
        _attach_start_rates(partner_shape, start_rates, partner_roster_id, partner_name)
        _add_stage_ms(diagnostics, "stage_ms_team_shape", shape_started)
        partner_mode = str(partner_shape.get("mode") or partner_row.get("mode") or "")
        partner_profile = partner_row.to_dict() if hasattr(partner_row, "to_dict") else {}
        prep_started = time.perf_counter()
        partner_player_assets = [
            _player_asset(row, score_field=score_field)
            for _, row in partner_team_df.iterrows()
            if _row_score(row, score_field) > 0
        ]
        if target_viability.enabled():
            # Same availability + depth-role check the Trade Board applies (shared, modules.target_viability).
            partner_player_assets = _viable_target_assets(
                partner_player_assets, partner_team_df, strategy=active_strategy, league_settings=league_settings,
            )
        partner_player_assets.sort(
            key=lambda asset: abs(int(asset.get("score") or 0) - selected_score),
        )
        value_near_targets = partner_player_assets[:8]
        fit_ranked_targets = sorted(
            partner_player_assets,
            key=lambda asset: (
                _target_trade_fit(asset, my_shape, partner_shape),
                asset["score"],
            ),
            reverse=True,
        )[:8]
        partner_pick_assets = _owned_search_picks(
            [
                _pick_asset(pick, score_multiplier=pick_score_multiplier)
                for pick in roster_pick_assets.get(partner_roster_id, [])
            ],
            max_round=4,
            limit=8,
        )
        _add_stage_ms(diagnostics, "stage_ms_partner_prep", prep_started)

        for target in value_near_targets:
            add_fallback_idea(
                partner_name,
                partner_mode,
                partner_shape,
                [target],
                "Expanded one-for-one path",
                "Expanded search widens the direct value band when simple matches are scarce.",
                54,
                low=_vs(-2200),
                high=_vs(1400),
                min_reason_score=6,
                min_acceptance_score=54,
                partner_profile=partner_profile,
                send_assets=[selected_asset],
            )

        for target in value_near_targets:
            for pick in partner_pick_assets[:5]:
                add_fallback_idea(
                    partner_name,
                    partner_mode,
                    partner_shape,
                    [target, pick],
                    "Expanded player + pick path",
                    "Owned future picks balance a mid-star player when a one-for-one misses the value window.",
                    52,
                    low=_vs(-2400),
                    high=_vs(1800),
                    min_reason_score=6,
                    min_acceptance_score=54,
                    partner_profile=partner_profile,
                    send_assets=[selected_asset],
                )
            for combo in _bounded_pick_packages(partner_pick_assets[:5], max_size=2, limit=3):
                add_fallback_idea(
                    partner_name,
                    partner_mode,
                    partner_shape,
                    [target, *combo],
                    "Expanded player + picks path",
                    "Multiple owned picks can balance a player when a one-for-one misses the value window.",
                    51,
                    low=_vs(-2400),
                    high=2000,
                    min_reason_score=6,
                    min_acceptance_score=54,
                    partner_profile=partner_profile,
                    send_assets=[selected_asset],
                )

        for target in fit_ranked_targets:
            for pick in my_balancer_picks[:4]:
                add_fallback_idea(
                    partner_name,
                    partner_mode,
                    partner_shape,
                    [target],
                    "Expanded send-side pick balancer",
                    "A complementary owned pick can close a value gap without dropping the focal player.",
                    53,
                    low=_vs(-2400),
                    high=_vs(1800),
                    min_reason_score=6,
                    min_acceptance_score=54,
                    partner_profile=partner_profile,
                    send_assets=[selected_asset, pick],
                )
            for extra in complementary_sends[:2]:
                add_fallback_idea(
                    partner_name,
                    partner_mode,
                    partner_shape,
                    [target],
                    "Expanded two-for-one send",
                    "A complementary roster piece plus the focal player can reach a stronger return.",
                    52,
                    low=_vs(-2600),
                    high=_vs(1800),
                    min_reason_score=6,
                    min_acceptance_score=54,
                    partner_profile=partner_profile,
                    send_assets=[selected_asset, extra],
                )

        for i, first in enumerate(fit_ranked_targets[:5]):
            for second in fit_ranked_targets[i + 1 : 6]:
                receive_assets = [first, second]
                add_fallback_idea(
                    partner_name,
                    partner_mode,
                    partner_shape,
                    receive_assets,
                    "Expanded depth-for-upside return",
                    "Expanded search checks two-player return packages when a single asset does not clear the fit gates.",
                    50,
                    low=_vs(-2600),
                    high=_vs(2200),
                    min_reason_score=7,
                    min_acceptance_score=58,
                    partner_profile=partner_profile,
                )

        for i, first in enumerate(fit_ranked_targets[:4]):
            for j, second in enumerate(fit_ranked_targets[i + 1 : 5], start=i + 1):
                for third in fit_ranked_targets[j + 1 : 5]:
                    add_fallback_idea(
                        partner_name,
                        partner_mode,
                        partner_shape,
                        [first, second, third],
                        "Expanded three-asset return",
                        "A wider package can match an elite asset without weakening the existing safety gates.",
                        48,
                        low=_vs(-2800),
                        high=_vs(2400),
                        min_reason_score=7,
                        min_acceptance_score=58,
                        partner_profile=partner_profile,
                    )

        if partner_pick_assets:
            pick_packages = _bounded_pick_packages(
                partner_pick_assets[:6],
                max_size=3,
                limit=10,
            )
            for receive_assets in pick_packages:
                min_reason = 6 if age_profile.at_least(selected_age, age_profile.REBUILD_SELL_MIN_AGE) or normalize_team_strategy(active_strategy) in {"rebuild", "tank"} else 8
                add_fallback_idea(
                    partner_name,
                    partner_mode,
                    partner_shape,
                    receive_assets,
                    "Expanded pick-heavy return",
                    "Expanded search checks owned-pick packages when a direct player match stays thin.",
                    46,
                    low=_vs(-1800),
                    high=_vs(2600),
                    min_reason_score=min_reason,
                    min_acceptance_score=54,
                    partner_profile=partner_profile,
                )

    if not ideas and exploratory_pool:
        promoted = 0
        for idea in exploratory_pool:
            key = _package_key(idea.get("send_assets") or [], idea.get("receive_assets") or [])
            if key in seen:
                continue
            seen.add(key)
            ideas.append(_mark_exploratory_idea(idea))
            promoted += 1
            if promoted >= 3:
                break
        diagnostics["exploratory_promoted"] = promoted

    ideas.sort(
        key=lambda idea: (
            0 if str(idea.get("hub_search_source") or "") == "exploratory" else 1,
            *_trade_surface_sort_key(idea),
        ),
        reverse=True,
    )
    return ideas, diagnostics


def _player_search_universe_snapshot(
    *,
    df_players: pd.DataFrame,
    df_summary: pd.DataFrame,
    roster_players_map: Dict[int, List[str]],
    roster_pick_assets: Dict[int, List[Dict[str, Any]]],
    my_roster_key: int,
    selected_asset: Dict[str, Any],
    score_field: str,
    roster_source: str,
    pick_source: str,
    direction: str,
) -> Dict[str, Any]:
    snapshot = _empty_player_search_funnel()
    partner_player_values: List[int] = []
    pick_values: List[int] = []
    pick_years: set[int] = set()
    pick_rounds: set[int] = set()
    missing_value = 0
    roster_assets = 0
    fantasy_players = 0
    traded_moves = 0
    _SEARCH_AUDIT["universe_scans"] = int(_SEARCH_AUDIT.get("universe_scans") or 0) + 1
    owned_partner: set[str] = set()
    expected_partner_ids = 0
    id_series = (
        df_players["player_id"].astype(str)
        if df_players is not None and not df_players.empty and "player_id" in df_players.columns
        else pd.Series(dtype="object")
    )
    score_series = (
        pd.to_numeric(df_players[score_field], errors="coerce").fillna(0)
        if df_players is not None
        and not df_players.empty
        and score_field in df_players.columns
        else pd.Series(dtype="float64")
    )
    for roster_id, player_ids in roster_players_map.items():
        ids = [str(pid) for pid in (player_ids or []) if pid is not None and str(pid)]
        roster_assets += len(player_ids or [])
        if int(roster_id) == int(my_roster_key):
            continue
        expected_partner_ids += len(ids)
        owned_partner.update(ids)
    if not id_series.empty and owned_partner:
        mask = id_series.isin(owned_partner)
        scores = score_series[mask] if not score_series.empty else pd.Series(dtype="float64")
        positive = scores[scores > 0]
        fantasy_players = int(len(positive))
        partner_player_values = [int(value) for value in positive.tolist()]
        missing_value = int((scores <= 0).sum())
        missing_value += max(0, expected_partner_ids - int(mask.sum()))
    elif expected_partner_ids:
        missing_value += expected_partner_ids
    for owner_id, picks in (roster_pick_assets or {}).items():
        for pick in picks or []:
            score = _safe_int(pick.get("score"))
            pick_values.append(score)
            year = _safe_int(pick.get("season"))
            rnd = _safe_int(pick.get("round"))
            if year:
                pick_years.add(year)
            if rnd:
                pick_rounds.add(rnd)
            original = _safe_int(pick.get("original_roster_id"))
            owner = _safe_int(pick.get("owner_roster_id"), owner_id)
            if original and owner and original != owner:
                traded_moves += 1
    league_teams = max(len(roster_players_map), len(df_summary) if df_summary is not None else 0)
    eligible_partners = sum(
        1
        for roster_id in roster_players_map
        if int(roster_id) != int(my_roster_key) and roster_players_map.get(roster_id)
    )
    snapshot.update(
        {
            "focal_found": 1 if selected_asset.get("player_id") else 0,
            "focal_value": _safe_int(selected_asset.get("score")),
            "score_field_used": str(score_field or ""),
            "league_teams": int(league_teams),
            "eligible_partner_teams": int(eligible_partners),
            "roster_assets_visible": int(roster_assets),
            "fantasy_relevant_player_assets": int(fantasy_players),
            "future_picks_visible": len(pick_values),
            "pick_universe_years": len(pick_years),
            "pick_universe_max_round": max(pick_rounds) if pick_rounds else 0,
            "traded_pick_ownership_moves": int(traded_moves),
            "pick_source": str(pick_source or ""),
            "roster_source": str(roster_source or ""),
            "assets_discarded_missing_value": int(missing_value),
            "median_partner_player_value": _median_int(partner_player_values),
            "max_partner_player_value": max(partner_player_values) if partner_player_values else 0,
            "median_pick_value": _median_int(pick_values),
            "max_pick_value": max(pick_values) if pick_values else 0,
            "search_direction": str(direction or ""),
        }
    )
    return snapshot


@runtime_trace.traced("trade_board_generation", phase="trade_generation")
@_with_league_value_scale
def build_player_trade_hub_ideas(
    df_players: pd.DataFrame,
    league_id: str,
    df_summary: pd.DataFrame,
    my_roster_id: int,
    role_map: Dict[str, str],
    untouchable_names: List[str],
    *,
    mode: str,
    selected_player_id: str,
    max_ideas: int = 8,
    score_field: str = "value_score",
    pick_score_multiplier: float = 1.0,
    team_strategy: str | None = None,
    team_archetype: str | None = None,
    league_settings: Dict[str, Any] | None = None,
    draft_status: Dict[str, Any] | None = None,
    adapter=None,
    prefetched_roster_map=None,
    prefetched_pick_assets=None,
    hot_path_state=None,
    priced_search: bool = False,
    team_profiles: Mapping[str, Any] | None = None,
) -> Dict[str, Any]:
    mode_key = str(mode or "").strip().lower()
    player_id = str(selected_player_id or "").strip()
    if mode_key not in {"my_player", "target_player"} or not player_id:
        return _hub_search_result()

    reset_player_search_audit()
    _SEARCH_AUDIT["strategy_curve"] = str(getattr(df_players, "attrs", {}).get("strategy_curve") or "")
    _SEARCH_AUDIT["draft_context_skipped"] = 1 if prefetched_pick_assets else 0

    with _find_block(hot_path_state, "player_search_frame_prepare"):
        normalize_started = time.perf_counter()
        if "player_id" in df_players.columns:
            player_ids_col = df_players["player_id"]
            if not (
                pd.api.types.is_string_dtype(player_ids_col)
                or str(player_ids_col.dtype) == "string"
            ):
                df_players = df_players.copy()
                _SEARCH_AUDIT["dataframe_copies"] = int(_SEARCH_AUDIT["dataframe_copies"]) + 1
                df_players["player_id"] = player_ids_col.astype(str)
        selected_rows = df_players[df_players["player_id"].astype(str) == player_id]
    if selected_rows.empty:
        empty = _hub_search_result()
        empty["diagnostics"] = {
            **_empty_player_search_funnel(),
            "focal_found": 0,
            "score_field_used": str(score_field or ""),
            "stage_ms_frame_normalize": round(
                (time.perf_counter() - normalize_started) * 1000, 3
            ),
        }
        return empty
    selected_row = selected_rows.iloc[0]
    frame_normalize_ms = round((time.perf_counter() - normalize_started) * 1000, 3)

    platform_adapter = adapter or get_sleeper_adapter()
    with _find_block(hot_path_state, "player_search_pick_prepare"):
        roster_source = "adapter"
        if prefetched_roster_map:
            roster_players_map = _normalize_roster_players_map(prefetched_roster_map)
            rosters = [
                {"roster_id": roster_id, "players": player_ids}
                for roster_id, player_ids in roster_players_map.items()
            ]
            roster_source = "hydrated_context"
        else:
            rosters = platform_adapter.get_rosters(league_id)
            roster_players_map = _roster_players_map(rosters)

        league_needs = _league_needs_for(df_players, rosters, league_settings, score_field)

        pick_source = "adapter_rebuild"
        if prefetched_pick_assets:
            if isinstance(prefetched_pick_assets, Mapping):
                sample = next(iter(prefetched_pick_assets.values()), None)
                if isinstance(sample, list):
                    roster_pick_assets = {
                        _safe_int(owner): list(picks or [])
                        for owner, picks in prefetched_pick_assets.items()
                        if _safe_int(owner) > 0
                    }
                else:
                    roster_pick_assets = thaw_player_search_pick_assets(
                        freeze_player_search_pick_assets(prefetched_pick_assets)
                    )
            else:
                roster_pick_assets = thaw_player_search_pick_assets(
                    freeze_player_search_pick_assets(prefetched_pick_assets)
                )
            pick_source = "hydrated_context"
        else:
            roster_pick_assets = _build_roster_pick_assets(
                league_id,
                rosters,
                df_summary,
                league_settings=league_settings,
                draft_status=draft_status,
                adapter=platform_adapter,
            )
        league_draft_capitals = [
            int(sum(int(pick.get("score") or 0) for pick in assets))
            for assets in roster_pick_assets.values()
        ]

    my_roster_key = _safe_int(my_roster_id)
    my_player_ids = roster_players_map.get(my_roster_key, [])
    with _find_block(hot_path_state, "player_search_roster_index"):
        index_started = time.perf_counter()
        team_frames = _index_roster_team_frames(df_players, roster_players_map)
        roster_index_ms = round((time.perf_counter() - index_started) * 1000, 3)
    partner_contexts = _partner_contexts(
        team_frames, roster_pick_assets, league_draft_capitals, score_field, team_profiles
    )
    my_team_df = team_frames.get(my_roster_key)
    if my_team_df is None or getattr(my_team_df, "empty", True):
        my_team_df = df_players[df_players["player_id"].astype(str).isin(my_player_ids)]
    if my_team_df.empty:
        return _hub_search_result()

    metrics = get_team_vs_league(df_summary, my_roster_key)
    if not metrics:
        return _hub_search_result()
    auto_strategy = normalize_team_strategy(metrics.get("strategy") or metrics.get("mode"))
    active_strategy = normalize_team_strategy(team_strategy or auto_strategy, default=auto_strategy)
    my_mode = team_strategy_mode(active_strategy)
    with _find_block(hot_path_state, "player_search_team_shapes"):
        shape_started = time.perf_counter()
        injury_index_state: Dict[str, Any] = {"index": None, "built": False}

        def _load_find_injury_index():
            if not injury_index_state["built"]:
                index_started = time.perf_counter()
                slim_parts = [
                    _slim_team_shape_frame(team_df, score_field)
                    for team_df in team_frames.values()
                    if team_df is not None and not getattr(team_df, "empty", True)
                ]
                injury_index_state["index"] = (
                    build_player_injury_index(pd.concat(slim_parts, ignore_index=True))
                    if slim_parts
                    else {}
                )
                injury_index_state["built"] = True
                _TEAM_SHAPE_STATS["injury_ms"] = float(_TEAM_SHAPE_STATS["injury_ms"]) + (
                    (time.perf_counter() - index_started) * 1000.0
                )
            return injury_index_state["index"]

        for roster_id, team_df in team_frames.items():
            if team_df is None or getattr(team_df, "empty", True):
                continue
            _build_team_shape(
                df_summary,
                roster_id,
                team_df,
                score_field,
                roster_pick_assets.get(roster_id, []),
                league_draft_capitals,
                league_settings=league_settings,
                injury_index_loader=_load_find_injury_index,
                league_needs=league_needs,
            )
        my_shape = _build_team_shape(
            df_summary,
            my_roster_key,
            my_team_df,
            score_field,
            roster_pick_assets.get(my_roster_key, []),
            league_draft_capitals,
            league_settings=league_settings,
            injury_index_loader=_load_find_injury_index,
            league_needs=league_needs,
        )
        team_shape_ms = round((time.perf_counter() - shape_started) * 1000, 3)
    _emit_team_shape_substages(hot_path_state)
    my_shape["strategy"] = active_strategy
    my_shape["strategy_label"] = team_strategy_label(active_strategy)
    my_shape["mode"] = my_mode
    if team_archetype:
        my_shape["archetype"] = str(team_archetype)
        my_shape["archetype_label"] = str(team_archetype)

    selected_asset = _player_asset(
        selected_row,
        role_map.get(player_id, "Flex"),
        score_field=score_field,
    )
    with _find_block(hot_path_state, "player_search_universe_prepare"):
        universe_started = time.perf_counter()
        universe = _player_search_universe_snapshot(
            df_players=df_players,
            df_summary=df_summary,
            roster_players_map=roster_players_map,
            roster_pick_assets=roster_pick_assets,
            my_roster_key=my_roster_key,
            selected_asset=selected_asset,
            score_field=score_field,
            roster_source=roster_source,
            pick_source=pick_source,
            direction="send" if mode_key == "my_player" else "acquire",
        )
        universe_ms = round((time.perf_counter() - universe_started) * 1000, 3)

    if mode_key == "my_player":
        diagnostics = _empty_player_search_funnel()
        diagnostics.update(universe)
        diagnostics["stage_ms_frame_normalize"] = frame_normalize_ms
        diagnostics["stage_ms_roster_index"] = roster_index_ms
        diagnostics["stage_ms_team_shape"] = team_shape_ms
        diagnostics["stage_ms_universe"] = universe_ms
        diagnostics["no_direct_match"] = 0
        selected_idea_key = str(selected_row.get("player_id") or "")
        board_started = time.perf_counter()
        # Explicit player search already has a dedicated constructor. The
        # automatic board rebuilds league context (provider calls) and then
        # hard-fails protected outgoing assets, which includes every focal
        # player at/above the core-asset score floor.
        diagnostics["skipped_automatic_board"] = 1
        diagnostics["no_direct_match"] += 1
        _add_stage_ms(diagnostics, "stage_ms_primary_board", board_started)
        primary_selected: List[Dict[str, Any]] = []
        with _find_block(hot_path_state, "player_search_build"):
            fallback_ideas, fallback_diag = _build_my_player_fallback_ideas(
                df_summary=df_summary,
                df_players=df_players,
                roster_players_map=roster_players_map,
                roster_pick_assets=roster_pick_assets,
                league_draft_capitals=league_draft_capitals,
                my_roster_key=my_roster_key,
                my_shape=my_shape,
                selected_asset=selected_asset,
                score_field=score_field,
                pick_score_multiplier=pick_score_multiplier,
                active_strategy=active_strategy,
                league_settings=league_settings,
                team_frames=team_frames,
                league_needs=league_needs,
                partner_contexts=partner_contexts,
                start_rates=_start_rates_for(league_id, df_players),
            )
            combined_diag = dict(diagnostics)
            _universe_keys = {
                "focal_found",
                "focal_value",
                "score_field_used",
                "league_teams",
                "eligible_partner_teams",
                "roster_assets_visible",
                "fantasy_relevant_player_assets",
                "future_picks_visible",
                "pick_universe_years",
                "pick_universe_max_round",
                "traded_pick_ownership_moves",
                "pick_source",
                "roster_source",
                "median_partner_player_value",
                "max_partner_player_value",
                "median_pick_value",
                "max_pick_value",
                "search_direction",
                "assets_discarded_missing_value",
            }
            _closest_keys = {
                "closest_one_for_one_delta",
                "closest_player_plus_pick_delta",
                "closest_player_plus_player_delta",
                "closest_multi_asset_delta",
                "closest_one_for_one_stage",
                "closest_player_plus_pick_stage",
                "closest_player_plus_player_stage",
                "closest_multi_asset_stage",
                "closest_rejected_packages",
            }
            for key, value in fallback_diag.items():
                if key in _universe_keys:
                    continue
                if key in _closest_keys:
                    combined_diag[key] = value
                    continue
                if str(key).startswith("stage_ms_"):
                    combined_diag[key] = round(
                        float_or_default_any(combined_diag.get(key), 0.0) + float_or_default_any(value, 0.0),
                        3,
                    )
                    continue
                if isinstance(value, (int, float)) and not isinstance(value, bool):
                    combined_diag[key] = _safe_int(combined_diag.get(key), 0) + _safe_int(value, 0)
                elif key not in combined_diag:
                    combined_diag[key] = value
            seen_keys = {_package_key(idea.get("send_assets") or [], idea.get("receive_assets") or []) for idea in primary_selected}
            expanded = []
            exploratory = []
            for idea in fallback_ideas:
                key = _package_key(idea.get("send_assets") or [], idea.get("receive_assets") or [])
                if key in seen_keys:
                    combined_diag["deduped"] = _safe_int(combined_diag.get("deduped"), 0) + 1
                    continue
                seen_keys.add(key)
                if str(idea.get("hub_search_source") or "") == "exploratory":
                    exploratory.append(idea)
                else:
                    expanded.append(idea)
            combined = primary_selected + expanded + exploratory
            combined.sort(
                key=lambda idea: (
                    2 if str(idea.get("hub_search_source") or "primary") == "primary" else
                    1 if str(idea.get("hub_search_source") or "") == "expanded" else 0,
                    *_trade_surface_sort_key(idea),
                ),
                reverse=True,
            )
            if target_viability.enabled():
                # An injured stash is a buy-low note, never ahead of a healthy return (same rule as the Trade Board).
                combined.sort(key=lambda idea: 1 if _is_injured_stash_idea(idea) else 0)
            selected = [
                idea
                for idea in _select_player_search_ideas(combined, max_ideas)
                if any(
                    str(asset.get("player_id") or "") == selected_idea_key
                    for asset in (idea.get("send_assets") or [])
                )
            ]
            combined_diag["final_strict_results"] = sum(
                1 for idea in selected if str(idea.get("hub_search_source") or "primary") == "primary"
            )
            combined_diag["final_expanded_results"] = sum(
                1 for idea in selected if str(idea.get("hub_search_source") or "") == "expanded"
            )
            combined_diag["final_exploratory_results"] = sum(
                1 for idea in selected if str(idea.get("hub_search_source") or "") == "exploratory"
            )
            combined_diag["search_elapsed_ms"] = round(
                (time.perf_counter() - normalize_started) * 1000, 3
            )
            _merge_player_search_audit(combined_diag)
            return _hub_search_result(
                selected,
                fallback_used=bool(expanded or exploratory),
                diagnostics=combined_diag,
                primary_count=len(primary_selected),
                expanded_count=sum(1 for idea in selected if str(idea.get("hub_search_source") or "") == "expanded"),
                exploratory_count=sum(1 for idea in selected if str(idea.get("hub_search_source") or "") == "exploratory"),
            )

    target_roster_id = _find_roster_id_for_player(roster_players_map, player_id)
    if target_roster_id <= 0 or target_roster_id == my_roster_key:
        return _hub_search_result()

    partner_row_df = df_summary[pd.to_numeric(df_summary["roster_id"], errors="coerce").fillna(0).astype(int) == target_roster_id]
    if partner_row_df.empty:
        return _hub_search_result()
    partner_name = str(partner_row_df.iloc[0].get("team_name") or "Partner")
    partner_team_df = team_frames.get(target_roster_id)
    if partner_team_df is None or getattr(partner_team_df, "empty", True):
        partner_ids = roster_players_map.get(target_roster_id, [])
        partner_team_df = df_players[df_players["player_id"].astype(str).isin(partner_ids)]
        _SEARCH_AUDIT["universe_scans"] = int(_SEARCH_AUDIT["universe_scans"]) + 1
    if partner_team_df.empty:
        return _hub_search_result()
    partner_shape = _build_team_shape(
        df_summary,
        target_roster_id,
        partner_team_df,
        score_field,
        roster_pick_assets.get(target_roster_id, []),
        league_draft_capitals,
        league_settings=league_settings,
        league_needs=league_needs,
    )
    # The main target-player search also reads the partner's shared team
    # profile (age, picks, habits) behind its own flag; off = shape unchanged.
    _attach_start_rates(
        partner_shape, _start_rates_for(league_id, df_players), target_roster_id, partner_name
    )
    if partner_context.surface_enabled(partner_context.SEARCH_ENV_KEY):
        _attach_partner_context(partner_shape, partner_contexts, target_roster_id)
    partner_mode = str(partner_shape.get("mode") or "")
    partner_profile = partner_row_df.iloc[0].to_dict() if not partner_row_df.empty else {}

    keeper_names = set(untouchable_names)
    for _, row in my_team_df.iterrows():
        pid = str(row["player_id"])
        if role_map.get(pid, "Flex") == "Core":
            keeper_names.add(str(row["name"]))

    my_candidates_df = my_team_df[~my_team_df["name"].isin(keeper_names)].copy()

    my_player_assets = [
        _player_asset(row, role_map.get(str(row["player_id"]), "Flex"), score_field=score_field)
        for _, row in my_candidates_df.iterrows()
        if _row_score(row, score_field) > 0
    ]
    my_player_assets = [asset for asset in my_player_assets if str(asset.get("player_id")) != player_id]
    my_player_assets.sort(
        key=lambda asset: (
            _player_trade_fit(asset, str(asset.get("role") or "Flex"), my_shape, partner_shape),
            asset["score"],
        ),
        reverse=True,
    )
    my_pick_assets = _owned_search_picks(
        [
            _pick_asset(pick, score_multiplier=pick_score_multiplier)
            for pick in roster_pick_assets.get(my_roster_key, [])
        ],
        max_round=4,
        limit=8,
    )
    # Core-role protection is a strict-pass preference. Progressive widening
    # may consider those assets for an elite consolidation package, but never
    # assets the user explicitly marked untouchable.
    expanded_candidates_df = my_team_df[
        ~my_team_df["name"].isin(set(untouchable_names))
    ].copy()
    expanded_player_assets = [
        _player_asset(
            row,
            role_map.get(str(row["player_id"]), "Flex"),
            score_field=score_field,
        )
        for _, row in expanded_candidates_df.iterrows()
        if _row_score(row, score_field) > 0
        and str(row.get("player_id") or "") != player_id
    ]
    expanded_player_assets.sort(
        key=lambda asset: (
            _player_trade_fit(
                asset,
                str(asset.get("role") or "Flex"),
                my_shape,
                partner_shape,
            ),
            asset["score"],
        ),
        reverse=True,
    )
    if not my_player_assets and not my_pick_assets and not expanded_player_assets:
        return _hub_search_result()

    ideas: List[Dict[str, Any]] = []
    seen = set()
    exploratory_pool: List[Dict[str, Any]] = []
    diagnostics = _empty_player_search_funnel()
    diagnostics.update(universe)
    diagnostics.update({
        "candidate_generated": 0,
        "package_constructed": 0,
        "ownership_legal": 0,
        "candidate_duplicate": 0,
        "no_value_match": 0,
        "value_window_pass": 0,
        "no_roster_fit": 0,
        "user_fit_pass": 0,
        "no_partner_fit": 0,
        "partner_fit_pass": 0,
        "no_reasoning_fit": 0,
        "acceptance_pass": 0,
        "no_market_realism": 0,
        "market_realism_pass": 0,
        "candidate_accepted": 0,
        "closest_rejections": [],
        "partner_teams_considered": 1,
    })
    target_value = int(selected_asset.get("score") or 0)
    normal_package_max_value = _normal_acquisition_max_send_value(
        expanded_player_assets or my_player_assets,
        my_pick_assets,
    )
    diagnostics["target_value"] = target_value
    diagnostics["league_format"] = str(_pick_league_settings(league_settings).get("qb_format") or "")
    diagnostics["normal_package_max_value"] = normal_package_max_value
    diagnostics["blockbuster_mode_triggered"] = False
    search_started = time.perf_counter()

    def record_rejection(
        send_assets: List[Dict[str, Any]],
        stage: str,
        reason: str,
    ) -> None:
        send_value = _score_assets(send_assets)
        receive_value = int(selected_asset.get("score") or 0)
        row = {
            "assets": [str(asset.get("name") or asset.get("label") or "Asset") for asset in send_assets],
            "send_value": send_value,
            "receive_value": receive_value,
            "difference": send_value - receive_value,
            "ratio": round(send_value / receive_value, 4) if receive_value else None,
            "stage": stage,
            "reason": reason,
        }
        closest = list(diagnostics.get("closest_rejections") or [])
        closest.append(row)
        closest.sort(key=lambda item: (abs(int(item["difference"])), item["stage"], item["assets"]))
        diagnostics["closest_rejections"] = closest[:10]

    def value_candidate(
        send_assets: List[Dict[str, Any]],
        *,
        low: int,
        high: int,
    ) -> bool:
        diagnostics["candidate_generated"] += 1
        diagnostics["package_constructed"] += 1
        diagnostics["raw_packages_constructed"] = _safe_int(diagnostics.get("raw_packages_constructed"), 0) + 1
        diagnostics["packages_containing_focal"] = (
            _safe_int(diagnostics.get("packages_containing_focal"), 0) + 1
        )
        _count_package_structure(
            diagnostics, _package_structure_kind(send_assets, [selected_asset])
        )
        # Candidates are assembled exclusively from the active user's roster
        # and owned-pick pools; explicit untouchables were removed upstream.
        diagnostics["ownership_legal"] += 1
        if not _value_fits(
            _score_assets(send_assets),
            selected_asset["score"],
            low=low,
            high=high,
        ):
            diagnostics["no_value_match"] += 1
            diagnostics["rejected_value_window"] = _safe_int(diagnostics.get("rejected_value_window"), 0) + 1
            record_rejection(send_assets, "value_window", f"outside canonical window {int(round(low)):+d} to {int(round(high)):+d}")
            return False
        diagnostics["value_window_pass"] += 1
        diagnostics["candidates_scored"] = _safe_int(diagnostics.get("candidates_scored"), 0) + 1
        gap = _score_assets(send_assets) - int(selected_asset.get("score") or 0)
        prior = diagnostics.get("best_pretrust_value_gap")
        if prior is None or abs(gap) < abs(_safe_int(prior, gap)):
            diagnostics["best_pretrust_value_gap"] = gap
        return True

    def add_hub_idea(
        send_assets: List[Dict[str, Any]],
        title: str,
        rationale: str,
        priority: int,
        min_reason_score: int = 8,
        min_acceptance_score: int = 56,
        low: int = -1800,
        high: int = 900,
        source: str = "primary",
        allow_soft_partner_fit: bool = False,
    ):
        key = _package_key(send_assets, [selected_asset])
        if key in seen:
            diagnostics["candidate_duplicate"] += 1
            diagnostics["deduped"] = _safe_int(diagnostics.get("deduped"), 0) + 1
            record_rejection(send_assets, "dedupe", "package identity already evaluated")
            return
        fit_bonus = _fit_priority(send_assets, [selected_asset], my_shape, partner_shape)
        fit_context = _trade_fit_context(my_shape, partner_shape, send_assets, [selected_asset], partner_name)
        partner_score = int(fit_context["partner_score"])
        reasoning = _trade_reasoning_context(my_shape, partner_shape, send_assets, [selected_asset], partner_name)
        market_context = evaluate_trade_market_realism(
            send_assets=send_assets,
            receive_assets=[selected_asset],
            my_shape=my_shape,
            partner_shape=partner_shape,
            partner_name=partner_name,
            partner_profile=partner_profile,
            league_settings=league_settings,
            explicit_player_focus=True,
            focused_player_ids=[player_id],
            explicit_acquisition_target=True,
        )
        # A "priced" package is already sized to the Analyzer's price for the
        # target (see _iter_priced_send_packages). Its realism, fit and
        # acceptance misses are not rejections: they mark it a stretch, which
        # the caller labels, so the search never ends empty for a target the
        # user can afford.
        stretch_reasons: List[str] = []
        if market_context.get("hard_fail"):
            flags_list = list(market_context.get("hard_fail_flags") or [])
            flags = ", ".join(str(flag) for flag in flags_list)
            if source == "priced":
                stretch_reasons.append(f"market_realism: {flags or 'hard fail'}")
            else:
                diagnostics["no_market_realism"] += 1
                _count_market_hard_fail(diagnostics, flags_list)
                diagnostics["combinations_market_rejected"] = (
                    _safe_int(diagnostics.get("combinations_market_rejected"), 0) + 1
                )
                if any(str(flag) in _BLOCKBUSTER_TRUST_FLAGS for flag in flags_list):
                    diagnostics["combinations_trust_rejected"] = (
                        _safe_int(diagnostics.get("combinations_trust_rejected"), 0) + 1
                    )
                record_rejection(send_assets, "market_realism", flags or "canonical market hard fail")
                return

        def stash_exploratory(stage: str, reason: str) -> None:
            exploratory_pool.append(
                {
                    "send_assets": list(send_assets),
                    "title": title,
                    "rationale": rationale,
                    "priority": priority,
                }
            )
            record_rejection(send_assets, stage, reason)

        def miss(stage: str, reason: str, counter: str | None = None) -> bool:
            """True when the candidate is rejected; priced candidates only note the miss."""
            if source == "priced":
                stretch_reasons.append(f"{stage}: {reason}")
                return False
            if counter:
                diagnostics[counter] = _safe_int(diagnostics.get(counter), 0) + 1
            return True

        if source != "exploratory":
            user_floor = 0 if source == "primary" else -8
            if fit_bonus < user_floor:
                diagnostics["no_roster_fit"] += 1
                if miss("user_fit", f"roster-fit score {fit_bonus} is below {user_floor}", "rejected_user_roster_fit"):
                    stash_exploratory("user_fit", f"roster-fit score {fit_bonus} is below {user_floor}")
                    return
            else:
                diagnostics["user_fit_pass"] += 1
            allow_negative_partner = (
                allow_soft_partner_fit
                and partner_score >= -30
                and len(_pick_assets(send_assets)) >= 3
                and any(_safe_int(asset.get("round"), 99) == 1 for asset in _pick_assets(send_assets))
                and normalize_team_strategy(partner_shape.get("strategy") or partner_shape.get("mode"))
                in {"retool", "rebuild", "tank"}
            )
            partner_floor = 1 if source == "primary" else -30
            if partner_score < partner_floor and not allow_negative_partner:
                diagnostics["no_partner_fit"] += 1
                if miss("partner_fit", f"partner-fit score {partner_score} is below {partner_floor}", "rejected_partner_fit"):
                    stash_exploratory("partner_fit", f"partner-fit score {partner_score} is below {partner_floor}")
                    return
            else:
                if partner_score <= 0:
                    diagnostics["soft_partner_fit_widened"] = int(
                        diagnostics.get("soft_partner_fit_widened") or 0
                    ) + 1
                diagnostics["partner_fit_pass"] += 1
            if reasoning["score"] < min_reason_score:
                diagnostics["no_reasoning_fit"] += 1
                if miss("acceptance", f"reasoning score {reasoning['score']} is below {min_reason_score}", "rejected_acceptance"):
                    diagnostics["rejected_strategy"] = (
                        _safe_int(diagnostics.get("rejected_strategy"), 0) + 1
                    )
                    stash_exploratory("acceptance", f"reasoning score {reasoning['score']} is below {min_reason_score}")
                    return
            else:
                diagnostics["acceptance_pass"] += 1
            if int(market_context.get("score") or 0) < min_acceptance_score:
                diagnostics["no_market_realism"] += 1
                reason = f"market score {market_context.get('score', 0)} is below {min_acceptance_score}"
                if miss("market_realism", reason, "rejected_acceptance"):
                    stash_exploratory("market_realism", reason)
                    return
            else:
                diagnostics["market_realism_pass"] += 1
        final_rationale = " ".join(
            part
            for part in [reasoning.get("summary", ""), rationale, fit_context.get("rationale", ""), market_context.get("summary", "")]
            if part
        ).strip()
        reasoning_tags = [str(tag) for tag in (reasoning.get("tags") or []) if str(tag)]
        reasoning_summary = str(reasoning.get("summary") or "")
        injury_driven = _explicit_acquisition_injury_motivates(my_shape, [selected_asset])
        if "Health Relief" in reasoning_tags and not injury_driven:
            reasoning_tags = [tag for tag in reasoning_tags if tag != "Health Relief"]
            if "Need-Based" not in reasoning_tags:
                reasoning_tags.append("Need-Based")
            reasoning_summary = " ".join(
                sentence.strip()
                for sentence in reasoning_summary.replace("healthy help", "positional help").split(".")
                if sentence.strip() and "health relief" not in sentence.casefold()
            )
            if reasoning_summary and not reasoning_summary.endswith("."):
                reasoning_summary += "."
            final_rationale = final_rationale.replace("healthy help", "positional help")
        idea = _make_idea(
            partner_name,
            send_assets,
            [selected_asset],
            my_mode,
            partner_mode,
            title,
            final_rationale,
            int(priority) + int(reasoning["score"]) + int(fit_bonus) + int(fit_context["score"]) + int(round((int(market_context.get("score") or 0) - 50) / 4.0)),
            reasoning_tags=reasoning_tags,
            reasoning_summary=reasoning_summary,
            my_strategy=str(my_shape.get("strategy") or my_mode),
            partner_strategy=str(partner_shape.get("strategy") or partner_mode),
        )
        idea = _apply_strategy_context_to_idea(idea, reasoning, my_shape)
        idea = _attach_trade_assessment_fields(
            idea,
            fit_context=fit_context,
            market_context=market_context,
        )
        idea["hub_mode"] = "target_player"
        idea["hub_search_source"] = source
        if source == "priced":
            idea["hub_priced"] = True
            idea["hub_stretch"] = bool(stretch_reasons)
            idea["hub_stretch_reasons"] = list(stretch_reasons)
            source = "stretch" if stretch_reasons else "expanded"
            idea["hub_search_source"] = source
        idea["partner_roster_id"] = int(target_roster_id)
        idea["hub_path"] = _player_hub_path_label(selected_asset, send_assets, [selected_asset], active_strategy, "target_player")
        idea["hub_partner_reason"] = _target_partner_reason(selected_asset, partner_shape, send_assets, partner_name)
        idea["hub_target_fit_reason"] = _target_fit_reason(selected_asset, my_shape)
        idea["injury_motivated"] = bool(injury_driven)
        idea["acquisition_quality_score"] = _explicit_acquisition_quality_score(
            send_assets,
            [selected_asset],
            market_context=market_context,
            fit_context=fit_context,
            league_settings=league_settings,
        )
        idea["headliner_ratio"] = market_context.get("headliner_ratio")
        idea["consolidation_premium"] = market_context.get("consolidation_premium")
        idea["consolidation_premium_required"] = market_context.get("consolidation_premium_required")
        idea["positional_market_adjustment"] = market_context.get("positional_market_adjustment")
        idea["league_format"] = str(_pick_league_settings(league_settings).get("qb_format") or "")
        send_headliner = next(iter(sorted(_player_assets(send_assets), key=_asset_score, reverse=True)), None)
        idea["outgoing_headliner_tier"] = _asset_tier_label(send_headliner)
        idea["target_tier"] = _asset_tier_label(selected_asset)
        if "superflex_qb_scarcity" in set(market_context.get("flags") or []) and source != "exploratory":
            source = "exploratory"
            idea["hub_search_source"] = source
        if source == "exploratory":
            idea = _mark_exploratory_idea(idea)
        ideas.append(idea)
        seen.add(key)
        diagnostics["candidate_accepted"] += 1

    target_pos = str(selected_asset.get("position") or "").upper()

    for player in my_player_assets[:12]:
        if player["score"] <= 0:
            continue
        if not value_candidate([player], low=_vs(-1600), high=_vs(800)):
            continue
        rationale = f"One-for-one path if {partner_name} prefers a cleaner positional swap or different roster fit."
        add_hub_idea([player], "Cheapest acquisition path", rationale, 82, min_reason_score=8, min_acceptance_score=56)

    for player in my_player_assets[:10]:
        for pick in my_pick_assets[:5]:
            send_assets = [player, pick]
            if not value_candidate(send_assets, low=_vs(-1700), high=_vs(700)):
                continue
            rationale = f"Uses one movable player plus owned draft capital to buy into {target_pos} talent without forcing a full two-for-one."
            add_hub_idea(send_assets, "Player + pick acquisition", rationale, 78, min_reason_score=9, min_acceptance_score=56)

    for i, first in enumerate(my_player_assets[:10]):
                for second in my_player_assets[i + 1 : 12]:
                    send_assets = [first, second]
                    if not value_candidate(send_assets, low=_vs(-1800), high=_vs(900)):
                        continue
                    rationale = f"Turns depth or surplus pieces into one stronger {target_pos} asset when a direct one-for-one is unlikely."
                    add_hub_idea(send_assets, "Surplus-for-need package", rationale, 86, min_reason_score=10, min_acceptance_score=60)

    if my_pick_assets:
        early_picks = [pick for pick in my_pick_assets if int(pick.get("round") or 99) <= 2][:4]
        for i, first in enumerate(early_picks):
            send_assets = [first]
            if value_candidate(send_assets, low=_vs(-2200), high=_vs(400)):
                rationale = f"Pure-pick path if {partner_name} is more interested in future capital than lineup help."
                add_hub_idea(send_assets, "Pick-only swing", rationale, 68, min_reason_score=8, min_acceptance_score=54)
            for second in early_picks[i + 1 : 4]:
                send_assets = [first, second]
                if not value_candidate(send_assets, low=_vs(-2200), high=_vs(900)):
                    continue
                rationale = f"Pick-heavy path if {partner_name} is open to future assets and your roster should keep the current starters intact."
                add_hub_idea(send_assets, "Pick-heavy package", rationale, 72, min_reason_score=9, min_acceptance_score=54)

    ideas.sort(key=_target_player_sort_key, reverse=True)
    primary_selected = _select_hub_ideas(ideas, max_ideas)
    primary_count = len(primary_selected)
    diagnostics["strict_candidate_count"] = int(diagnostics["candidate_generated"])
    if primary_count < min(max_ideas, 2):
        # Progressive widening runs only after the existing acquisition search
        # is exhausted. Core-role exclusion is a soft discovery preference, not
        # an ownership/value/Trust guardrail. Elite consolidation must be able
        # to consider those assets unless the user explicitly marked them
        # untouchable.
        diagnostics["expanded_soft_pool_added"] = max(
            0,
            len(expanded_player_assets) - len(my_player_assets),
        )
        for i, first in enumerate(expanded_player_assets[:10]):
            for j, second in enumerate(expanded_player_assets[i + 1 : 11], start=i + 1):
                for third in expanded_player_assets[j + 1 : 11]:
                    send_assets = [first, second, third]
                    if not value_candidate(send_assets, low=_vs(-2400), high=_vs(1200)):
                        continue
                    add_hub_idea(
                        send_assets,
                        "Expanded multi-asset acquisition",
                        f"A wider depth package can reach {target_pos} value when smaller offers do not clear.",
                        74,
                        min_reason_score=9,
                        min_acceptance_score=58,
                        low=_vs(-2400),
                        high=_vs(1200),
                        source="expanded",
                    )
        for player in expanded_player_assets[:10]:
            for i, first_pick in enumerate(my_pick_assets[:4]):
                for second_pick in my_pick_assets[i + 1 : 4]:
                    send_assets = [player, first_pick, second_pick]
                    if not value_candidate(send_assets, low=_vs(-2400), high=_vs(1200)):
                        continue
                    add_hub_idea(
                        send_assets,
                        "Expanded player-and-picks acquisition",
                        "A broader player-and-picks offer is considered only after smaller packages fail.",
                        72,
                        min_reason_score=9,
                        min_acceptance_score=58,
                        low=_vs(-2400),
                        high=_vs(1200),
                        source="expanded",
                    )
        for i, first in enumerate(expanded_player_assets[:8]):
            for second in expanded_player_assets[i + 1 : 9]:
                for pick in my_pick_assets[:4]:
                    send_assets = [first, second, pick]
                    if not value_candidate(send_assets, low=_vs(-2400), high=_vs(1200)):
                        continue
                    add_hub_idea(
                        send_assets,
                        "Expanded consolidation acquisition",
                        "A two-player-and-pick package is considered only after the strict market is exhausted.",
                        73,
                        min_reason_score=9,
                        min_acceptance_score=58,
                        low=_vs(-2400),
                        high=_vs(1200),
                        source="expanded",
                    )
        # A premium target can be economically reachable with draft capital
        # even when no single outgoing player is a believable centerpiece.
        # Keep the search bounded to the five strongest owned picks and only
        # evaluate three- or four-pick packages after every smaller pass fails.
        bounded_picks = sorted(
            my_pick_assets,
            key=lambda asset: int(asset.get("score") or 0),
            reverse=True,
        )[:5]
        for package_size in (3, 4):
            for pick_package in combinations(bounded_picks, package_size):
                send_assets = list(pick_package)
                if not value_candidate(send_assets, low=_vs(-2400), high=_vs(1200)):
                    continue
                add_hub_idea(
                    send_assets,
                    "Expanded draft-capital acquisition",
                    "A bounded multi-pick offer is considered only when smaller player and pick packages fail.",
                    70,
                    min_reason_score=9,
                    min_acceptance_score=58,
                    low=_vs(-2400),
                    high=_vs(1200),
                    source="expanded",
                    allow_soft_partner_fit=True,
                )
        ideas.sort(key=_target_player_sort_key, reverse=True)
        primary_selected = _select_target_player_search_ideas(ideas, max_ideas)
    if _blockbuster_should_trigger(
        target_value=target_value,
        normal_max=normal_package_max_value,
        accepted_ideas=len(ideas),
    ):
        diagnostics["blockbuster_mode_triggered"] = True
        blockbuster_started = time.perf_counter()
        for send_assets in _iter_blockbuster_send_packages(
            expanded_player_assets or my_player_assets,
            my_pick_assets,
            target_value,
            diagnostics,
        ):
            diagnostics["raw_blockbuster_candidates"] = (
                _safe_int(diagnostics.get("raw_blockbuster_candidates"), 0) + 1
            )
            if not value_candidate(
                send_assets,
                low=_vs(BLOCKBUSTER_VALUE_LOW),
                high=_vs(BLOCKBUSTER_VALUE_HIGH),
            ):
                continue
            add_hub_idea(
                send_assets,
                "Blockbuster acquisition package",
                "An explicit acquire-this-player search can consider a larger premium package when smaller offers cannot reach the target.",
                76 - (4 * len(send_assets)) + min(6, 2 * sum(1 for asset in send_assets if _safe_int(asset.get("round"), 99) == 1)),
                min_reason_score=6,
                min_acceptance_score=40,
                low=_vs(BLOCKBUSTER_VALUE_LOW),
                high=_vs(BLOCKBUSTER_VALUE_HIGH),
                source="expanded",
                allow_soft_partner_fit=True,
            )
        _add_stage_ms(diagnostics, "stage_ms_construction", blockbuster_started)
        ideas.sort(key=_target_player_sort_key, reverse=True)
        primary_selected = _select_target_player_search_ideas(ideas, max_ideas)
    # Priced search: up to four of the user's assets, sized to the Analyzer's
    # price for this target (consolidation premium included), closest from
    # above. Opt-in (``priced_search``): only "Build an offer" needs it; the
    # other surfaces keep their existing candidate set.
    if priced_search:
        priced_started = time.perf_counter()
        for send_assets in _iter_priced_send_packages(
            expanded_player_assets or my_player_assets,
            my_pick_assets,
            selected_asset,
            diagnostics,
        ):
            if not value_candidate(send_assets, low=-_vs(PRICED_MAX_OVERPAY) - _vs(3500), high=_vs(PRICED_MAX_OVERPAY) + _vs(4500)):
                continue
            add_hub_idea(
                send_assets,
                "Priced package",
                f"Sized to what {partner_name} should expect for a {target_pos} asset of this value.",
                75 - (3 * len(send_assets)),
                min_reason_score=6,
                min_acceptance_score=50,
                source="priced",
                allow_soft_partner_fit=True,
            )
        diagnostics["priced_candidates"] = sum(1 for idea in ideas if idea.get("hub_priced"))
        _add_stage_ms(diagnostics, "stage_ms_construction", priced_started)
        ideas.sort(key=_target_player_sort_key, reverse=True)
        primary_selected = _select_target_player_search_ideas(ideas, max_ideas)
        # Priced packages are already bounded and ranked by closeness to the
        # price; keep all of them visible to the caller (they would otherwise
        # compete for the generic per-path slots).
        visible = {id(idea) for idea in primary_selected}
        primary_selected = primary_selected + [
            idea for idea in ideas if idea.get("hub_priced") and id(idea) not in visible
        ]
    if not ideas and exploratory_pool:
        for item in exploratory_pool[:12]:
            add_hub_idea(
                item["send_assets"],
                item["title"],
                item["rationale"],
                item["priority"],
                min_reason_score=0,
                min_acceptance_score=0,
                source="exploratory",
            )
        ideas.sort(key=_target_player_sort_key, reverse=True)
        primary_selected = _select_target_player_search_ideas(ideas, max_ideas)
    diagnostics["ranking_count"] = len(ideas)
    diagnostics["final_visibility"] = len(primary_selected)
    diagnostics["expanded_candidate_count"] = max(
        0,
        int(diagnostics["candidate_generated"]) - int(diagnostics.get("strict_candidate_count") or 0),
    )
    diagnostics["search_elapsed_ms"] = round((time.perf_counter() - search_started) * 1000, 3)
    diagnostics["final_strict_results"] = sum(
        1 for idea in primary_selected if str(idea.get("hub_search_source") or "primary") == "primary"
    )
    diagnostics["final_expanded_results"] = sum(
        1 for idea in primary_selected if str(idea.get("hub_search_source") or "") == "expanded"
    )
    diagnostics["final_exploratory_results"] = sum(
        1 for idea in primary_selected if str(idea.get("hub_search_source") or "") == "exploratory"
    )
    diagnostics["strict_count"] = diagnostics["final_strict_results"]
    diagnostics["expanded_count"] = diagnostics["final_expanded_results"]
    diagnostics["exploratory_count"] = diagnostics["final_exploratory_results"]
    if primary_selected:
        diagnostics["empty_reason"] = ""
    else:
        reachable = max(
            normal_package_max_value,
            _safe_int(diagnostics.get("normal_package_max_value"), 0),
        )
        if reachable < target_value - _vs(BLOCKBUSTER_VALUE_HIGH):
            diagnostics["empty_reason"] = "insufficient_owned_value"
        elif diagnostics.get("blockbuster_mode_triggered") and not ideas:
            diagnostics["empty_reason"] = "rejected_after_blockbuster_envelope"
        elif _safe_int(diagnostics.get("rejected_value_window"), 0) > 0:
            diagnostics["empty_reason"] = "rejected_value_window"
        else:
            diagnostics["empty_reason"] = "no_plausible_package"
    ranking_started = time.perf_counter()
    diagnostics["ranking_explain"] = [
        _explicit_acquisition_ranking_row(idea) for idea in primary_selected[:5]
    ]
    selected_ids = {id(idea) for idea in primary_selected}
    diagnostics["ranking_explain_rejected"] = [
        _explicit_acquisition_ranking_row(idea)
        for idea in ideas
        if id(idea) not in selected_ids
    ][:5]
    for row in diagnostics["ranking_explain"]:
        if not row.get("league_format"):
            row["league_format"] = str(diagnostics.get("league_format") or "")
    diagnostics["stage_ms_ranking"] = round((time.perf_counter() - ranking_started) * 1000, 3)
    expanded_count = diagnostics["final_expanded_results"]
    exploratory_count = diagnostics["final_exploratory_results"]
    _merge_player_search_audit(diagnostics)
    return _hub_search_result(
        primary_selected,
        fallback_used=expanded_count > 0 or exploratory_count > 0,
        diagnostics=diagnostics,
        primary_count=primary_count,
        expanded_count=expanded_count,
        exploratory_count=exploratory_count,
    )
