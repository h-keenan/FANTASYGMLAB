"""League-wide team ranking assembly (Roster Power, Franchise Rank, Draft
Capital Rank) — ported from app.py so it can be called from services/ without
importing app.py (modules/ never imports app.py, per dashboard_engine.py's
docstring).

Ported verbatim from app.py's safe_pick_value/build_draft_capital_summary/
build_league_display_frame/add_league_detail_ranks (the "Rankings" page's
real computation chain, confirmed pure pandas with no Streamlit dependency
anywhere in it). build_league_rankings_frame is new — it's the composition
glue app.py's cached_league_shell_context does inline, extracted into one
function so a caller only needs a league_id and a valued players frame.
"""

from __future__ import annotations

import logging
import time
from datetime import datetime
from typing import Any

import pandas as pd
from modules import prefetch

from modules import experimental_graduation, league_value_settings, rankings, redis_cache, season_clock, sleeper, swr_cache, trade_ideas
from modules.coerce import float_or_default_any
from modules.league_value_settings import _safe_positive_int
from modules.rank_tie_metadata import add_rank_tie_metadata
from modules.team_eval import (
    build_league_summary,
    refine_team_directions,
    normalize_team_strategy,
    suggest_optimal_lineup,
    team_strategy_label,
)

logger = logging.getLogger(__name__)

__all__ = ["add_rank_tie_metadata"]  # re-exported: see modules/rank_tie_metadata.py's
# docstring for why this lives in its own module (team_eval.py needs it too,
# and team_eval.py is imported *by* this module, so it couldn't import it
# back from here without a cycle) — kept importable from here as well since
# every existing caller (app.py, this module's own rank-producing functions)
# already does `from modules.league_rankings import add_rank_tie_metadata`.


def safe_pick_value(pick: dict) -> int:
    value = _safe_positive_int(pick.get("score"), 0)
    if value > 0:
        return value
    base_score = _safe_positive_int(pick.get("base_score"), 0)
    if base_score > 0:
        future_discount = max(0.1, float_or_default_any(pick.get("future_discount"), 1.0))
        team_modifier = max(0.5, float_or_default_any(pick.get("team_modifier"), 1.0))
        format_multiplier = max(0.3, float_or_default_any(pick.get("format_multiplier"), 1.0))
        class_strength_multiplier = max(0.5, float_or_default_any(pick.get("class_strength_multiplier"), 1.0))
        prospect_strength_multiplier = max(0.5, float_or_default_any(pick.get("prospect_strength_multiplier"), 1.0))
        return int(
            round(
                base_score
                * future_discount
                * team_modifier
                * format_multiplier
                * class_strength_multiplier
                * prospect_strength_multiplier
            )
        )
    round_num = _safe_positive_int(pick.get("round"), 4)
    default_values = {1: 2900, 2: 1850, 3: 1450, 4: 650}  # = trade_ideas.BASE_PICK_VALUES (mid tier)
    return default_values.get(round_num, max(150, 650 - ((round_num - 4) * 150)))


def build_draft_capital_summary(
    df_summary: pd.DataFrame,
    draft_picks: list[dict],
) -> pd.DataFrame:
    if df_summary.empty:
        return pd.DataFrame()

    capital_rows = df_summary[
        [column for column in ["roster_id", "team_name", "owner_name", "avatar_url", "mode"] if column in df_summary.columns]
    ].copy()
    capital_rows["roster_id_key"] = pd.to_numeric(capital_rows["roster_id"], errors="coerce").astype("Int64")

    totals: dict[int, int] = {}
    pick_counts: dict[int, int] = {}
    first_rounders: dict[int, int] = {}
    second_rounders: dict[int, int] = {}
    third_rounders: dict[int, int] = {}
    yearly_values: dict[tuple[int, int], int] = {}
    seasons: set[int] = set()
    for pick in draft_picks or []:
        owner_id = pd.to_numeric(pd.Series([pick.get("owner_roster_id")]), errors="coerce").iloc[0]
        if pd.isna(owner_id):
            continue
        owner_key = int(owner_id)
        pick_value = safe_pick_value(pick)
        totals[owner_key] = totals.get(owner_key, 0) + pick_value
        pick_counts[owner_key] = pick_counts.get(owner_key, 0) + 1
        round_num = int(pick.get("round") or 0)
        if round_num == 1:
            first_rounders[owner_key] = first_rounders.get(owner_key, 0) + 1
        elif round_num == 2:
            second_rounders[owner_key] = second_rounders.get(owner_key, 0) + 1
        elif round_num == 3:
            third_rounders[owner_key] = third_rounders.get(owner_key, 0) + 1
        season = _safe_positive_int(pick.get("season"), 0)
        if season:
            seasons.add(season)
            yearly_values[(owner_key, season)] = yearly_values.get((owner_key, season), 0) + pick_value

    capital_rows["draft_capital"] = capital_rows["roster_id_key"].map(totals).fillna(0).astype(int)
    capital_rows["pick_count"] = capital_rows["roster_id_key"].map(pick_counts).fillna(0).astype(int)
    capital_rows["first_rounders"] = capital_rows["roster_id_key"].map(first_rounders).fillna(0).astype(int)
    capital_rows["second_rounders"] = capital_rows["roster_id_key"].map(second_rounders).fillna(0).astype(int)
    capital_rows["third_rounders"] = capital_rows["roster_id_key"].map(third_rounders).fillna(0).astype(int)
    for season in sorted(seasons):
        column = f"pick_value_{season}"
        capital_rows[column] = (
            capital_rows["roster_id_key"]
            .map(lambda roster_id: yearly_values.get((int(roster_id), season), 0) if pd.notna(roster_id) else 0)
            .fillna(0)
            .astype(int)
        )
    capital_rows["draft_capital_rank"] = (
        capital_rows["draft_capital"].rank(method="dense", ascending=False).astype(int)
    )
    capital_rows = add_rank_tie_metadata(capital_rows, ["draft_capital_rank"])
    return capital_rows.sort_values(["draft_capital_rank", "draft_capital", "team_name"], ascending=[True, False, True]).reset_index(drop=True)


def build_league_display_frame(
    df_summary: pd.DataFrame,
    draft_capital_summary: pd.DataFrame,
    include_picks: bool,
) -> pd.DataFrame:
    df_display = df_summary.copy()
    if draft_capital_summary is not None and not draft_capital_summary.empty:
        draft_cols_to_merge = [
            "roster_id",
            "draft_capital",
            "pick_count",
            "first_rounders",
            "second_rounders",
            "third_rounders",
            "draft_capital_rank",
            "draft_capital_rank_tied",
            "draft_capital_rank_tie_count",
        ]
        draft_cols_to_merge.extend(
            [column for column in draft_capital_summary.columns if column.startswith("pick_value_")]
        )
        # Defensive against a caller-supplied draft_capital_summary that
        # predates add_rank_tie_metadata (e.g. a hand-built test fixture) —
        # only merge columns that actually exist rather than KeyError.
        draft_cols_to_merge = [
            column for column in draft_cols_to_merge if column in draft_capital_summary.columns
        ]
        draft_cols = draft_capital_summary[draft_cols_to_merge].copy()
        df_display = df_display.merge(draft_cols, on="roster_id", how="left")
    for column in ["draft_capital", "pick_count", "first_rounders", "second_rounders", "third_rounders", "draft_capital_rank"]:
        if column not in df_display.columns:
            df_display[column] = 0
    if "draft_capital_rank_tied" not in df_display.columns:
        df_display["draft_capital_rank_tied"] = False
    else:
        df_display["draft_capital_rank_tied"] = df_display["draft_capital_rank_tied"].fillna(False).astype(bool)
    if "draft_capital_rank_tie_count" not in df_display.columns:
        df_display["draft_capital_rank_tie_count"] = 1
    else:
        df_display["draft_capital_rank_tie_count"] = pd.to_numeric(
            df_display["draft_capital_rank_tie_count"], errors="coerce"
        ).fillna(1).astype(int)
    for column in [column for column in df_display.columns if column.startswith("pick_value_")]:
        df_display[column] = pd.to_numeric(df_display[column], errors="coerce").fillna(0).astype(int)
    df_display["draft_capital"] = pd.to_numeric(df_display["draft_capital"], errors="coerce").fillna(0).astype(int)
    df_display["power_score"] = pd.to_numeric(df_display["total_score"], errors="coerce").fillna(0)
    df_display["power_rank"] = df_display["power_score"].rank(method="dense", ascending=False).astype(int)
    raw_roster_score = pd.to_numeric(df_display.get("raw_roster_score"), errors="coerce").fillna(df_display["power_score"])
    df_display["franchise_score"] = raw_roster_score + df_display["draft_capital"]
    df_display["franchise_rank"] = df_display["franchise_score"].rank(method="dense", ascending=False).astype(int)
    df_display = add_rank_tie_metadata(df_display, ["power_rank", "franchise_rank"])
    if include_picks:
        df_display["overall_score"] = df_display["franchise_score"]
        df_display["overall_rank"] = df_display["franchise_rank"]
        df_display["overall_rank_tied"] = df_display["franchise_rank_tied"]
        df_display["overall_rank_tie_count"] = df_display["franchise_rank_tie_count"]
    else:
        df_display["overall_score"] = df_display["power_score"]
        df_display["overall_rank"] = df_display["power_rank"]
        df_display["overall_rank_tied"] = df_display["power_rank_tied"]
        df_display["overall_rank_tie_count"] = df_display["power_rank_tie_count"]
    df_display["rank_points"] = len(df_display) - df_display["power_rank"] + 1
    if "strategy_label" in df_display.columns:
        df_display["strategy_display"] = df_display["strategy_label"].fillna("").astype(str)
    else:
        df_display["strategy_display"] = df_display["mode"].apply(lambda value: team_strategy_label(value))
    return df_display.sort_values(["power_rank", "power_score", "team_name"], ascending=[True, False, True]).reset_index(drop=True)


def add_league_detail_ranks(df_display: pd.DataFrame) -> pd.DataFrame:
    if df_display.empty:
        return df_display
    ranked = df_display.copy()
    ranked["roster_value_rank"] = (
        pd.to_numeric(ranked["raw_roster_score"], errors="coerce")
        .fillna(0)
        .rank(method="dense", ascending=False)
        .astype(int)
    )
    ranked["current_roster_rank"] = (
        pd.to_numeric(ranked.get("current_roster_score"), errors="coerce")
        .fillna(pd.to_numeric(ranked["starter_score"], errors="coerce").fillna(0) + pd.to_numeric(ranked["bench_score"], errors="coerce").fillna(0))
        .rank(method="dense", ascending=False)
        .astype(int)
    )
    ranked["starter_rank"] = (
        pd.to_numeric(ranked["starter_score"], errors="coerce")
        .fillna(0)
        .rank(method="dense", ascending=False)
        .astype(int)
    )
    ranked["bench_rank"] = (
        pd.to_numeric(ranked["bench_score"], errors="coerce")
        .fillna(0)
        .rank(method="dense", ascending=False)
        .astype(int)
    )
    ranked["age_rank"] = (
        pd.to_numeric(ranked["avg_age"], errors="coerce")
        .fillna(999)
        .rank(method="dense", ascending=True)
        .astype(int)
    )
    ranked = add_rank_tie_metadata(
        ranked,
        ["roster_value_rank", "current_roster_rank", "starter_rank", "bench_rank", "age_rank"],
    )
    return ranked


def build_league_summary_and_draft_capital(
    df_players: pd.DataFrame,
    league_id: str,
    *,
    score_field: str = "dynasty_score",
    current_score_field: str = "value_score",
    league_settings: dict[str, Any] | None = None,
    adapter=None,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """(df_summary, draft_capital_summary) — the shared first half of
    build_league_rankings_frame, split out so a caller that needs the raw
    draft_capital_summary too (e.g. build_draft_workspace_frame) doesn't
    have to recompute df_summary/draft_picks a second time.

    draft_status is intentionally omitted from the list_draft_pick_assets
    call — see build_league_rankings_frame's docstring.
    """

    df_summary = build_league_summary(
        df_players,
        league_id,
        score_field=score_field,
        current_score_field=current_score_field,
        lineup_settings=league_settings,
        adapter=adapter,
    )
    if df_summary.empty:
        return df_summary, pd.DataFrame()

    draft_picks = trade_ideas.list_draft_pick_assets(
        league_id, df_summary, league_settings=league_settings, adapter=adapter
    )
    draft_capital_summary = build_draft_capital_summary(df_summary, draft_picks)
    return df_summary, draft_capital_summary


def build_league_rankings_frame(
    df_players: pd.DataFrame,
    league_id: str,
    *,
    score_field: str = "dynasty_score",
    current_score_field: str = "value_score",
    league_settings: dict[str, Any] | None = None,
    adapter=None,
    summary_and_draft_capital: tuple[pd.DataFrame, pd.DataFrame] | None = None,
) -> pd.DataFrame:
    """One row per roster with power_rank, franchise_rank, draft_capital_rank,
    starter_rank, bench_rank, age_rank, avg_age — the full "Rankings" page
    computation, minus the archetype/strategy-refine layer (not needed for
    these columns; see the investigation this was built from).

    `summary_and_draft_capital` lets a caller that already holds this exact
    league's `build_league_summary_and_draft_capital` result (computed from
    the same df_players/score_field/league_settings) pass it in instead of
    paying for the per-roster summary pass a second time.
    """

    if summary_and_draft_capital is not None:
        df_summary, draft_capital_summary = summary_and_draft_capital
    else:
        df_summary, draft_capital_summary = build_league_summary_and_draft_capital(
            df_players,
            league_id,
            score_field=score_field,
            current_score_field=current_score_field,
            league_settings=league_settings,
            adapter=adapter,
        )
    if df_summary.empty:
        return df_summary

    df_display = build_league_display_frame(df_summary, draft_capital_summary, include_picks=True)
    return add_league_detail_ranks(df_display)


# This is a full league-wide Power/Franchise/Draft Capital Rank pass — real
# work, and (like trade_hub_engine's generate_trade_idea_records_cached)
# redone from scratch on every call even though a given (league, lens)
# combo can't change faster than the underlying Sleeper roster data does.
# get_league_dashboard and get_league_team_rankings both ask this exact
# question for the same league within seconds of each other on a typical
# session (open Dashboard, tap into Team Rankings) with zero sharing before
# this cache existed. Same live-time-bucket idiom modules.sleeper and
# trade_hub_engine already use for their own caches.
# coridian_, 2026-10-19, performance audit: widened from the original 30s
# to 2 minutes, alongside the same change in modules.league_value_settings/
# modules.trade_hub_engine/modules.waivers_logic — a real league's roster
# doesn't change faster than every couple minutes in practice (trades/
# waivers/drops happen a handful of times a week), so 30s was paying for
# far more recomputation than the data's real freshness ever needed.
LEAGUE_RANKINGS_FRAME_TTL_SECONDS = 120
# Round 4: an aged entry for an UNCHANGED league-state fingerprint is served while one worker recomputes it (see modules.swr_cache).
LEAGUE_RANKINGS_FRAME_STALE_TTL_SECONDS = 1800



# --- One contender/rebuilder classifier ------------------------------------
#
# Trade and waiver math used to read ``strategy`` from the RAW rankings frame
# (team_eval._classify_team_strategy only), while the League screens and the
# dashboard showed the REFINED label (team_eval.refine_team_directions), so a
# team could be "Contender" in the math and "Retooling" on screen. The refined
# classifier (with the real per-roster health inputs the League screens use) is
# now computed once, inside the cached rankings frame, and every reader sees it.
#
# Kill switch: DYNASTYGM_CANONICAL_POSTURE (default ON). Off restores the
# previous per-surface behaviour exactly (raw frame for math, each display site
# refining on its own).
CANONICAL_POSTURE_ENV_KEY = "DYNASTYGM_CANONICAL_POSTURE"
_POSTURE_COLUMNS = (
    "strategy",
    "strategy_reason",
    "strategy_label",
    "mode",
    "archetype",
    "archetype_label",
    "archetype_explanation",
    "archetype_strengths",
    "archetype_risks",
    "archetype_recommendations",
)
_HEALTH_COLUMNS = (
    "roster_id",
    "injury_burden",
    "injured_starters",
    "health_flag",
    "top_heavy_ratio",
    "impact_tier_starters",
    "elite_tier_count",
)


def canonical_posture_enabled() -> bool:
    return experimental_graduation.graduated_kill_switch_enabled(CANONICAL_POSTURE_ENV_KEY, default=True)


def merge_health_metrics(frame: pd.DataFrame, health_metrics: pd.DataFrame) -> pd.DataFrame:
    """Left-merge the per-roster health inputs the refine step needs onto ``frame``."""

    if frame.empty or health_metrics is None or health_metrics.empty:
        return frame
    health = health_metrics[[c for c in _HEALTH_COLUMNS if c in health_metrics.columns]].copy()
    health["roster_id"] = pd.to_numeric(health["roster_id"], errors="coerce")
    out = frame.drop(columns=[c for c in _HEALTH_COLUMNS if c != "roster_id" and c in frame.columns])
    out["__roster_id_key__"] = pd.to_numeric(out["roster_id"], errors="coerce")
    return out.merge(health.rename(columns={"roster_id": "__roster_id_key__"}), on="__roster_id_key__", how="left").drop(
        columns=["__roster_id_key__"]
    )


def _canonical_posture_frame(frame: pd.DataFrame, league_id: str, lens: str, players_db_path: str) -> pd.DataFrame:
    """``frame`` refined with the real health inputs. Fails open to the raw frame:
    a health-pass failure refines on the neutral defaults (what the dashboard
    always did) and a refine failure keeps the unrefined classification."""

    if frame.empty:
        return frame
    try:
        health = build_roster_health_metrics_frame_cached(
            league_id=league_id, lens=lens, players_db_path=players_db_path
        )
        merged = merge_health_metrics(frame, health)
    except Exception:
        logger.warning("canonical posture: health metrics unavailable (league=%s)", league_id, exc_info=True)
        merged = frame
    try:
        return refine_team_directions(merged)
    except Exception:
        logger.warning("canonical posture: refine failed (league=%s)", league_id, exc_info=True)
        return frame


def apply_canonical_posture(
    frame: pd.DataFrame, *, league_id: str, lens: str, players_db_path: str
) -> pd.DataFrame:
    """The ONE entry point display sites use instead of calling
    ``refine_team_directions`` themselves. Canonical (default): copy the
    classification from the cached canonical rankings frame, matched by
    roster_id (a roster missing from it is refined locally). Switch off: the
    legacy local refine on ``frame``."""

    if frame.empty:
        return frame
    if not canonical_posture_enabled():
        return refine_team_directions(frame)
    canonical = build_league_rankings_frame_cached(league_id=league_id, lens=lens, players_db_path=players_db_path)
    if canonical.empty or "strategy" not in canonical.columns:
        return refine_team_directions(frame)
    return overlay_posture(frame, canonical)


def overlay_posture(frame: pd.DataFrame, canonical: pd.DataFrame) -> pd.DataFrame:
    """Copy the posture columns from ``canonical`` onto ``frame`` by roster_id."""

    cols = [c for c in _POSTURE_COLUMNS if c in canonical.columns]
    out = frame.copy()
    keyed = canonical.assign(__k__=canonical["roster_id"].astype(str)).set_index("__k__")
    keys = out["roster_id"].astype(str)
    known = keys.isin(keyed.index)
    if not bool(known.all()):
        # Rosters the canonical frame doesn't know keep a local refine.
        local = refine_team_directions(out)
        for column in cols:
            out[column] = local[column] if column in local.columns else out.get(column)
    for column in cols:
        mapped = keys[known].map(keyed[column])
        if column not in out.columns:
            out[column] = None
        out.loc[known, column] = mapped.values if hasattr(mapped, "values") else mapped
    return out


def _league_rankings_frame_cache_bucket() -> int:
    return int(time.time() // LEAGUE_RANKINGS_FRAME_TTL_SECONDS)


# Redis-backed single-flight + cache (modules.redis_cache.redis_single_flight_cache),
# shared by both caches below (they key on the exact same
# (league_id, lens, players_db_path, bucket) shape) — same pattern, and
# same reason, as modules.playoff_simulator's and
# modules.trade_hub_engine's own caches: without a single-flight guard, N
# concurrent requests that all miss the same key before the first one
# finishes would each independently redo the full league-wide
# ranking/draft-capital pass instead of sharing one — directly
# contradicting these caches' own documented purpose (Dashboard and Team
# Rankings, or Draft Center and Draft Picks, sharing one entry instead of
# each recomputing it).
#
# This used to be a per-process threading.Lock + functools.lru_cache pair,
# which only protected ONE uvicorn worker: under docker-compose.yml's
# multiple mobile-api workers, each worker has its own process memory, so
# that old pair would let the same expensive pass run redundantly once per
# worker AND a cache hit in worker A would never help a request that
# happened to land on worker B. Redis fixes both: the distributed lock
# makes only one worker, cluster-wide, actually run a given pass, and the
# cached result lives in Redis, not in any one worker's memory.
_LEAGUE_RANKINGS_LOCK_TIMEOUT_SECONDS = 15.0


def _build_league_summary_and_draft_capital_cached(
    league_id: str,
    lens: str,
    players_db_path: str,
    _bucket: int,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    league = sleeper.get_league(league_id)
    if not league:
        return pd.DataFrame(), pd.DataFrame()
    settings = league_value_settings.detect_league_value_settings_from_payload(league)
    # The summary pass reads the league's rosters, users and traded picks one after another; they are independent, so fetch
    # them together (each warms its own cache) and let the pass below find them cached.
    prefetch.warm_parallel(
        lambda: sleeper.get_rosters(league_id), lambda: sleeper.get_users(league_id), lambda: sleeper.get_traded_picks(league_id)
    )

    # coridian_, 2026-10-19, performance audit (Portfolio "18+ seconds,
    # repeatable" on a real 12-team/32-roster dynasty league): this used to
    # run its own private load -> filter -> apply_valuation_lens pass here —
    # an exact duplicate of league_value_settings.build_valued_players_frame_cached's
    # job over the SAME (league_id, lens, players_db_path) inputs. That's
    # the identical "redone from scratch" cost modules.trade_hub_engine's
    # own _generate_trade_idea_records_cached already got fixed for (see
    # that function's own comment above) by switching to this same shared
    # cached front door — this call site was simply never updated to match,
    # so every Dashboard/Portfolio request paid the full-pool valuation
    # pass a second time for an identical dataframe it had already computed
    # (and, via _build_league_rankings_frame_cached below, a THIRD time).
    # Profiled against a realistic 12-team/~32-player-roster fixture (ad-hoc
    # local profiler, not committed): apply_valuation_lens alone costs
    # ~90-370ms per invocation over this app's real player pool — a real
    # cost paid three times instead of once, every single cache window,
    # for one identical result.
    valued = league_value_settings.build_valued_players_frame_cached(
        league_id=league_id, lens=lens, players_db_path=players_db_path
    )
    if valued.empty:
        return pd.DataFrame(), pd.DataFrame()

    score_field = league_value_settings.valuation_score_field(lens)
    return build_league_summary_and_draft_capital(
        valued, league_id, score_field=score_field, league_settings=settings
    )


def build_league_summary_and_draft_capital_cached(
    *,
    league_id: str,
    lens: str,
    players_db_path: str,
    canonical_posture: bool = True,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Cached front door for `build_league_summary_and_draft_capital` — same
    30s live-time-bucket idiom as `build_league_rankings_frame_cached`
    below, for the same reason: this is the same real per-roster
    Power/Franchise/Draft-Capital pass `build_league_rankings_frame` is
    built on top of. Draft Center and Draft Picks each called the uncached
    function directly, redoing this full-league pass from scratch on every
    request even though the two screens are commonly opened seconds apart
    in one session — the same class of problem
    `build_league_rankings_frame_cached` already exists to solve for
    Dashboard/Team Rankings. A separate cache entry from
    `_build_league_rankings_frame_cached` below (not a shared one) — kept
    that way deliberately so this addition can't change what Dashboard/Team
    Rankings compute or how their existing cache-sharing test observes
    `build_league_rankings_frame` being called. Returns copies so a caller
    mutating either frame never corrupts the cached entry.

    Single-flight + cache, now shared across every mobile-api worker via
    Redis: see modules.redis_cache.redis_single_flight_cache and this
    module's own comment above `_build_league_summary_and_draft_capital_cached`."""

    key = (league_id, lens, players_db_path, league_value_settings.league_state_fingerprint(league_id, players_db_path))
    cache_key = redis_cache.build_cache_key("league_summary_and_draft_capital", *key)
    df_summary, draft_capital_summary = swr_cache.redis_swr_cache(
        cache_key=cache_key,
        fresh_ttl_seconds=LEAGUE_RANKINGS_FRAME_TTL_SECONDS,
        stale_ttl_seconds=LEAGUE_RANKINGS_FRAME_STALE_TTL_SECONDS,
        compute=lambda: _build_league_summary_and_draft_capital_cached(*key),
        lock_timeout_seconds=_LEAGUE_RANKINGS_LOCK_TIMEOUT_SECONDS,
    )
    df_summary = df_summary.copy()
    if canonical_posture and canonical_posture_enabled() and not df_summary.empty:
        # Trade ideas read each PARTNER's strategy off this summary: give them the
        # same canonical classification the League screens show. (The rankings
        # frame's own compute passes canonical_posture=False: it IS the source.)
        try:
            canonical = build_league_rankings_frame_cached(
                league_id=league_id, lens=lens, players_db_path=players_db_path
            )
            if not canonical.empty and "strategy" in canonical.columns:
                df_summary = overlay_posture(df_summary, canonical)
        except Exception:
            logger.warning("canonical posture overlay failed (league=%s)", league_id, exc_info=True)
    return df_summary, draft_capital_summary.copy()


def _build_league_rankings_frame_cached(
    league_id: str,
    lens: str,
    players_db_path: str,
    _bucket: int,
) -> pd.DataFrame:
    league = sleeper.get_league(league_id)
    if not league:
        return pd.DataFrame()
    settings = league_value_settings.detect_league_value_settings_from_payload(league)

    # Same fix, same reason, as _build_league_summary_and_draft_capital_cached
    # above: this used to run its own independent load -> filter ->
    # apply_valuation_lens pass instead of reusing the shared cached frame
    # every other caller of the same (league_id, lens, players_db_path)
    # already shares — see that function's comment for the full "why" and
    # the real measured cost.
    valued = league_value_settings.build_valued_players_frame_cached(
        league_id=league_id, lens=lens, players_db_path=players_db_path
    )
    if valued.empty:
        return pd.DataFrame()

    score_field = league_value_settings.valuation_score_field(lens)
    # Portfolio perf audit, 2026-10-21: the per-roster summary +
    # draft-capital pass this frame is built on is the exact computation
    # build_league_summary_and_draft_capital_cached already caches for the
    # same (league_id, lens, players_db_path, bucket) key -- and every
    # Dashboard/Portfolio build asks for that one too, via
    # trade_hub_engine's trade-idea generation. Computing it again here
    # profiled at ~0.45s per league on a real 12-team dynasty league, paid
    # on every cold cache window for an identical result. Reuse the shared
    # entry instead (same inputs: same get_league settings, same cached
    # `valued` frame, same score_field).
    summary_and_draft_capital = build_league_summary_and_draft_capital_cached(
        league_id=league_id, lens=lens, players_db_path=players_db_path, canonical_posture=False
    )
    frame = build_league_rankings_frame(
        valued,
        league_id,
        score_field=score_field,
        league_settings=settings,
        summary_and_draft_capital=summary_and_draft_capital,
    )
    if canonical_posture_enabled():
        frame = _canonical_posture_frame(frame, league_id, lens, players_db_path)
    return frame


def build_league_rankings_frame_cached(
    *,
    league_id: str,
    lens: str,
    players_db_path: str,
) -> pd.DataFrame:
    """Cached front door for `build_league_rankings_frame` — resolves its
    own players_df/settings from just (league_id, lens) rather than
    accepting them as arguments, so two different callers (the dashboard's
    power/franchise rank lookup, the team-rankings screen) asking about the
    same league/lens combo within the same 30s window hit one cache entry
    instead of each re-running the full league-wide ranking pass
    independently. Returns a copy so a caller mutating the frame (e.g.
    adding display-only columns) never corrupts the cached entry.

    Single-flight + cache, now shared across every mobile-api worker via
    Redis: see modules.redis_cache.redis_single_flight_cache and this
    module's own comment above `_build_league_summary_and_draft_capital_cached`."""

    fingerprint = league_value_settings.league_state_fingerprint(league_id, players_db_path)
    # The switch is part of the key: flipping it never serves the other mode's frame.
    key = (league_id, lens, players_db_path, f"{fingerprint}|posture={int(canonical_posture_enabled())}")
    cache_key = redis_cache.build_cache_key("league_rankings_frame", *key)
    frame = swr_cache.redis_swr_cache(
        cache_key=cache_key,
        fresh_ttl_seconds=LEAGUE_RANKINGS_FRAME_TTL_SECONDS,
        stale_ttl_seconds=LEAGUE_RANKINGS_FRAME_STALE_TTL_SECONDS,
        compute=lambda: _build_league_rankings_frame_cached(*key),
        lock_timeout_seconds=_LEAGUE_RANKINGS_LOCK_TIMEOUT_SECONDS,
    )
    return frame.copy()


_EMPTY_ROSTER_HEALTH_ROW: dict[str, Any] = {
    "current_score_total": 0.0,
    "market_total": 0.0,
    "starter_current_score": 0.0,
    "bench_current_score": 0.0,
    "starter_share": 0.0,
    "top_heavy_ratio": 0.0,
    "impact_tier_starters": 0,
    "elite_tier_count": 0,
    "injured_count": 0,
    "major_absences": 0,
    "injured_starters": 0,
    "injured_bench_players": 0,
    "major_injury_count": 0,
    "major_injured_starters": 0,
    "injury_risk_total": 0.0,
    "injury_burden": 0.0,
    "injury_impact_score": 0.0,
    "injury_value_impact": 0.0,
    "injury_impact_flag": "Injury Data Unavailable",
    "injury_data_quality": "missing",
    "health_flag": "Stable",
    "lineup_injury_loss_pct": 0.0,
    "lineup_players_out": 0,
    "injury_league_rank": 0,
    "key_injuries_summary": "",
    "top_injury_impact_summary": "",
    "top_injury_impact_players": [],
    "actionable_injury_summary": "",
    "actionable_injury_players": [],
    "injury_role_context": {},
}


def build_roster_health_metrics_frame(
    df_players: pd.DataFrame,
    league_id: str,
    *,
    score_field: str = "dynasty_score",
    lineup_settings: dict[str, Any] | None = None,
    rosters: list[dict] | None = None,
    adapter=None,
) -> pd.DataFrame:
    """One row per roster_id with the real per-roster injury/balance inputs
    archetype classification needs — injury_burden, top_heavy_ratio,
    impact_tier_starters, elite_tier_count — plus the fuller injury-context
    fields (injured_starters, health_flag, key_injuries_summary, ...) web's
    team cards already surface.

    Extracted from the per-roster loop app.py's cached_league_intelligence_
    frame used to run inline. That loop was already Streamlit-free (plain
    pandas plus modules.rankings/modules.team_eval helpers) — only the
    @st.cache_data wrapper and the trailing merge with web-only trade/
    manager-behavior summaries were web-specific, and neither is part of
    this function. Pulled out here so services/mobile_api_service.py's
    get_league_team_rankings can match web's archetype accuracy instead of
    calling modules.team_eval.refine_team_directions on the neutral health/
    balance defaults build_league_summary leaves in place (see that
    function's docstring and refine_team_directions's "__health_rank__"/
    "__balance_rank__" inputs).

    `df_players` must already carry the valuation lens matching
    `score_field` (i.e. the same `valued` frame build_league_rankings_frame
    is built from). Caller may pass already-fetched `rosters` to avoid a
    second Sleeper call when it fetched them anyway.
    """
    if df_players is None or df_players.empty or not league_id:
        return pd.DataFrame()

    platform_adapter = adapter or sleeper
    if rosters is None:
        rosters = platform_adapter.get_rosters(league_id)
    if not rosters:
        return pd.DataFrame()

    players = df_players.copy()
    if "player_id" in players.columns:
        players["player_id"] = players["player_id"].astype(str)
    player_lookup = players.set_index("player_id", drop=False)

    roster_rows: list[dict[str, Any]] = []
    for roster in rosters:
        try:
            roster_id = int(roster.get("roster_id"))
        except Exception:
            continue

        player_ids = [str(pid) for pid in roster.get("players", []) or [] if pid is not None]
        if not player_ids:
            roster_rows.append(
                {
                    "roster_id": roster_id,
                    **_EMPTY_ROSTER_HEALTH_ROW,
                    "injury_data_note": "No roster players are available for injury assessment.",
                }
            )
            continue

        team_df = player_lookup.loc[player_lookup.index.isin(player_ids)].copy()
        if team_df.empty:
            roster_rows.append(
                {
                    "roster_id": roster_id,
                    **_EMPTY_ROSTER_HEALTH_ROW,
                    "injury_data_note": "Roster players could not be matched to injury metadata.",
                }
            )
            continue

        if "value_score" in team_df.columns:
            team_df["value_score"] = pd.to_numeric(team_df["value_score"], errors="coerce").fillna(0)
        else:
            team_df["value_score"] = pd.to_numeric(
                team_df[score_field] if score_field in team_df.columns else team_df.get("dynasty_score", 0),
                errors="coerce",
            ).fillna(0)
        lineup_df = suggest_optimal_lineup(team_df, lineup_settings, score_field=score_field)
        starter_mask = (
            lineup_df["suggested_starter"].fillna(False)
            if "suggested_starter" in lineup_df.columns
            else pd.Series(False, index=lineup_df.index)
        )

        current_score_total = float(pd.to_numeric(lineup_df["value_score"], errors="coerce").fillna(0).sum())
        starter_current_score = float(
            pd.to_numeric(lineup_df.loc[starter_mask, "value_score"], errors="coerce").fillna(0).sum()
        )
        bench_current_score = float(
            pd.to_numeric(lineup_df.loc[~starter_mask, "value_score"], errors="coerce").fillna(0).sum()
        )
        injury_context = rankings.summarize_team_injuries(
            team_df,
            lineup_df,
            taxi_player_ids=roster.get("taxi"),
            reserve_player_ids=roster.get("reserve"),
        )
        injured_count = int(injury_context.get("injured_roster") or 0)
        major_absences = int(injury_context.get("major_absences") or 0)
        injured_starters = int(injury_context.get("injured_starters") or 0)
        starter_share = starter_current_score / current_score_total if current_score_total else 0.0
        top_heavy_ratio = starter_current_score / max(bench_current_score, 1.0)
        starter_tiers = (
            lineup_df.loc[starter_mask, "player_tier"].fillna("").astype(str)
            if "player_tier" in lineup_df.columns
            else pd.Series("", index=lineup_df.index)
        )
        roster_tiers = (
            team_df.get("player_tier", pd.Series("", index=team_df.index)).fillna("").astype(str)
            if not team_df.empty
            else pd.Series(dtype="object")
        )
        impact_tier_starters = int(starter_tiers.isin({"Elite", "Star", "Core Starter"}).sum())
        elite_tier_count = int(roster_tiers.isin({"Elite", "Star"}).sum())
        injury_risk_total = float(injury_context.get("injury_risk_total") or 0.0)
        injury_burden = float(injury_context.get("injury_burden") or 0.0)
        injured_bench_players = int(injury_context.get("injured_bench_players") or 0)
        major_injury_count = int(injury_context.get("major_injury_count") or 0)
        major_injured_starters = int(injury_context.get("major_injured_starters") or 0)
        injury_impact_score = float(injury_context.get("injury_impact_score") or 0.0)
        injury_value_impact = float(injury_context.get("injury_value_impact") or injury_impact_score)
        injury_impact_flag = _safe_text(injury_context.get("injury_impact_flag"), "Stable")
        injury_data_quality = _safe_text(injury_context.get("injury_data_quality"), "uncertain")
        injury_data_note = _safe_text(injury_context.get("injury_data_note"))
        health_flag = _safe_text(injury_context.get("health_flag"), "Stable")
        actionable_players = list(injury_context.get("actionable_injury_players") or [])
        key_injuries_summary = ", ".join(
            _safe_text(item.get("name"))
            for item in actionable_players
            if _safe_text(item.get("name"))
        )
        top_injury_impact_summary = _safe_text(injury_context.get("top_injury_impact_summary"))
        top_injury_impact_players = list(injury_context.get("top_injury_impact_players") or [])
        actionable_injury_summary = _safe_text(injury_context.get("actionable_injury_summary"))
        actionable_injury_players = actionable_players

        market_score_series = (
            team_df["market_score"] if "market_score" in team_df.columns else pd.Series(0, index=team_df.index)
        )
        roster_rows.append(
            {
                "roster_id": roster_id,
                "current_score_total": current_score_total,
                "market_total": float(pd.to_numeric(market_score_series, errors="coerce").fillna(0).sum()),
                "starter_current_score": starter_current_score,
                "bench_current_score": bench_current_score,
                "starter_share": starter_share,
                "top_heavy_ratio": top_heavy_ratio,
                "impact_tier_starters": impact_tier_starters,
                "elite_tier_count": elite_tier_count,
                "injured_count": injured_count,
                "major_absences": major_absences,
                "injured_starters": injured_starters,
                "injured_bench_players": injured_bench_players,
                "major_injury_count": major_injury_count,
                "major_injured_starters": major_injured_starters,
                "injury_risk_total": injury_risk_total,
                "injury_burden": injury_burden,
                "injury_impact_score": injury_impact_score,
                "injury_value_impact": injury_value_impact,
                "injury_impact_flag": injury_impact_flag,
                "injury_data_quality": injury_data_quality,
                "injury_data_note": injury_data_note,
                "health_flag": health_flag,
                "lineup_injury_loss_pct": float(injury_context.get("lineup_injury_loss_pct") or 0.0),
                "lineup_players_out": int(injury_context.get("lineup_players_out") or 0),
                "key_injuries_summary": key_injuries_summary,
                "top_injury_impact_summary": top_injury_impact_summary,
                "top_injury_impact_players": top_injury_impact_players,
                "actionable_injury_summary": actionable_injury_summary,
                "actionable_injury_players": actionable_injury_players,
                "injury_role_context": injury_context,
            }
        )

    return apply_league_relative_injury_tiers(pd.DataFrame(roster_rows))


# "Injury Crisis" is a relative call as well as an absolute one: when a whole
# league is hurting (a bad injury week), the teams that are merely on par with
# their league are "Injury Hit", not in crisis. Only the worst-hit fifth of
# the league (at least one team) can hold the label.
INJURY_CRISIS_LEAGUE_SHARE = 0.20


def apply_league_relative_injury_tiers(frame: pd.DataFrame) -> pd.DataFrame:
    """Adds ``injury_league_rank`` (1 = most lineup value lost to injury) and
    demotes any absolute "Injury Crisis" that is not in the league's worst
    ``INJURY_CRISIS_LEAGUE_SHARE`` to the next tier ("Injury Hit" /
    "Significant Injury Impact"). Never promotes: absolute severity stays a
    precondition for Crisis."""

    if frame is None or frame.empty or "lineup_injury_loss_pct" not in frame.columns:
        return frame
    frame = frame.copy()
    pct = pd.to_numeric(frame["lineup_injury_loss_pct"], errors="coerce").fillna(0.0)
    frame["injury_league_rank"] = pct.rank(method="min", ascending=False).astype(int)
    crisis_slots = max(1, int(round(len(frame) * INJURY_CRISIS_LEAGUE_SHARE)))
    outside = frame["injury_league_rank"] > crisis_slots
    for column, demoted in (
        ("health_flag", "Injury Hit"),
        ("injury_impact_flag", "Significant Injury Impact"),
    ):
        if column in frame.columns:
            frame.loc[outside & (frame[column] == "Injury Crisis"), column] = demoted
    if "injury_role_context" in frame.columns:
        contexts = []
        for context, is_outside in zip(frame["injury_role_context"], outside):
            if is_outside and isinstance(context, dict):
                context = dict(context)
                if context.get("health_flag") == "Injury Crisis":
                    context["health_flag"] = "Injury Hit"
                if context.get("injury_impact_flag") == "Injury Crisis":
                    context["injury_impact_flag"] = "Significant Injury Impact"
            contexts.append(context)
        frame["injury_role_context"] = contexts
    return frame


# Same real per-roster injury/lineup pass as build_roster_health_metrics_frame
# itself is just slower than build_league_rankings_frame's (it runs
# suggest_optimal_lineup + summarize_team_injuries per roster, not just a
# starter-weighted score), so it gets the same 30s live-time-bucket Redis
# single-flight cache as build_league_rankings_frame_cached above, keyed
# separately (a cache miss here must never block on/corrupt the plain
# rankings-frame cache entry, and vice versa).
def _build_roster_health_metrics_frame_cached(
    league_id: str,
    lens: str,
    players_db_path: str,
    _bucket: int,
) -> pd.DataFrame:
    league = sleeper.get_league(league_id)
    if not league:
        return pd.DataFrame()
    settings = league_value_settings.detect_league_value_settings_from_payload(league)

    # Same fix, same reason, as _build_league_summary_and_draft_capital_cached
    # above: reuse the one shared cached full-pool valuation pass instead of
    # independently redoing load -> filter -> apply_valuation_lens here too.
    valued = league_value_settings.build_valued_players_frame_cached(
        league_id=league_id, lens=lens, players_db_path=players_db_path
    )
    if valued.empty:
        return pd.DataFrame()

    score_field = league_value_settings.valuation_score_field(lens)
    return build_roster_health_metrics_frame(
        valued, league_id, score_field=score_field, lineup_settings=settings
    )


def build_roster_health_metrics_frame_cached(
    *,
    league_id: str,
    lens: str,
    players_db_path: str,
) -> pd.DataFrame:
    """Cached front door for `build_roster_health_metrics_frame` — same
    (league_id, lens, players_db_path) resolution and the same 30s
    live-time-bucket Redis single-flight cache as
    `build_league_rankings_frame_cached`, so repeated requests for the same
    league/lens within the window share one real injury/balance pass
    instead of each re-running it. Returns a copy so a caller mutating the
    frame never corrupts the cached entry."""

    key = (league_id, lens, players_db_path, league_value_settings.league_state_fingerprint(league_id, players_db_path))
    cache_key = redis_cache.build_cache_key("roster_health_metrics_frame", *key)
    frame = swr_cache.redis_swr_cache(
        cache_key=cache_key,
        fresh_ttl_seconds=LEAGUE_RANKINGS_FRAME_TTL_SECONDS,
        stale_ttl_seconds=LEAGUE_RANKINGS_FRAME_STALE_TTL_SECONDS,
        compute=lambda: _build_roster_health_metrics_frame_cached(*key),
        lock_timeout_seconds=_LEAGUE_RANKINGS_LOCK_TIMEOUT_SECONDS,
    )
    return frame.copy()


def draft_year_columns(df: pd.DataFrame) -> list[str]:
    """Ported verbatim from app.py — the sorted list of `pick_value_<year>`
    columns a draft-capital summary frame carries."""

    return sorted(
        [column for column in df.columns if str(column).startswith("pick_value_")],
        key=lambda column: int(str(column).replace("pick_value_", "") or 0),
    )


def _safe_text(value: Any, default: str = "") -> str:
    if value is None:
        return default
    try:
        if pd.isna(value):
            return default
    except (TypeError, ValueError):
        pass
    return str(value)


def build_draft_workspace_frame(
    draft_capital_summary: pd.DataFrame,
    df_intel: pd.DataFrame | None,
    *,
    draft_year: int | None = None,
) -> pd.DataFrame:
    """Ported verbatim from app.py (confirmed pure pandas, no Streamlit
    dependency anywhere in it) — feeds modules.draft_center_cards's
    build_draft_decision_cards/build_draft_partner_cards. `df_intel` is
    optional: every column it would otherwise supply (power_rank,
    franchise_rank, age_rank, avg_age, strategy_display, trading_style,
    roster_philosophy, asset_behavior, activity_level,
    manager_tendencies_summary, manager_trade_implication) already has a
    graceful fallback default below when absent."""

    if draft_capital_summary is None or draft_capital_summary.empty:
        return pd.DataFrame()

    # The league's own season is the reference: its upcoming rookie class stays "future" capital until the league rolls over,
    # not until January 1.
    current_draft_year = _safe_positive_int(draft_year, 0) or season_clock.current_season()
    summary = draft_capital_summary.copy()
    for column in ["draft_capital", "pick_count", "first_rounders", "second_rounders", "third_rounders", "draft_capital_rank"]:
        if column not in summary.columns:
            summary[column] = 0
        summary[column] = pd.to_numeric(summary.get(column), errors="coerce").fillna(0)

    year_cols = draft_year_columns(summary)
    future_year_cols = [
        column
        for column in year_cols
        if _safe_positive_int(str(column).replace("pick_value_", ""), 0) > current_draft_year
    ]
    summary["future_draft_capital"] = (
        summary[future_year_cols].sum(axis=1)
        if future_year_cols
        else 0
    )
    summary["future_draft_capital_rank"] = (
        pd.to_numeric(summary["future_draft_capital"], errors="coerce")
        .fillna(0)
        .rank(method="dense", ascending=False)
        .astype(int)
    )
    summary = add_rank_tie_metadata(summary, ["future_draft_capital_rank"])

    if df_intel is not None and not df_intel.empty:
        intel_cols = [
            "roster_id",
            "team_name",
            "owner_name",
            "owner_username",
            "power_rank",
            "power_rank_tied",
            "power_rank_tie_count",
            "franchise_rank",
            "franchise_rank_tied",
            "franchise_rank_tie_count",
            "age_rank",
            "age_rank_tied",
            "age_rank_tie_count",
            "avg_age",
            "strategy_display",
            "trading_style",
            "roster_philosophy",
            "asset_behavior",
            "activity_level",
            "manager_tendencies_summary",
            "manager_trade_implication",
        ]
        available_cols = [column for column in intel_cols if column in df_intel.columns]
        intel_frame = df_intel[available_cols].copy()
        rename_map = {}
        for column in [column for column in available_cols if column != "roster_id" and column in summary.columns]:
            rename_map[column] = f"intel_{column}"
        if rename_map:
            intel_frame = intel_frame.rename(columns=rename_map)
        summary = summary.merge(intel_frame, on="roster_id", how="left")
        for base_column in ["team_name", "owner_name"]:
            intel_column = f"intel_{base_column}"
            if intel_column in summary.columns:
                summary[base_column] = summary[intel_column].where(
                    summary[intel_column].fillna("").astype(str).str.strip() != "",
                    summary.get(base_column),
                )

    numeric_defaults = {
        "draft_capital_rank": len(summary),
        "future_draft_capital_rank": len(summary),
        "power_rank": len(summary),
        "franchise_rank": len(summary),
        "age_rank": len(summary),
        "avg_age": 0.0,
        "future_draft_capital": 0.0,
    }
    for column, default in numeric_defaults.items():
        if column not in summary.columns:
            summary[column] = default
        summary[column] = pd.to_numeric(summary.get(column), errors="coerce").fillna(default)

    for rank_col in ["draft_capital_rank", "future_draft_capital_rank", "power_rank", "franchise_rank", "age_rank"]:
        tied_col = f"{rank_col}_tied"
        tie_count_col = f"{rank_col}_tie_count"
        if tied_col not in summary.columns:
            summary[tied_col] = False
        else:
            summary[tied_col] = summary[tied_col].fillna(False).astype(bool)
        if tie_count_col not in summary.columns:
            summary[tie_count_col] = 1
        else:
            summary[tie_count_col] = pd.to_numeric(summary[tie_count_col], errors="coerce").fillna(1).astype(int)

    if "strategy_display" not in summary.columns:
        summary["strategy_display"] = ""
    if "mode" not in summary.columns:
        summary["mode"] = ""
    summary["strategy_display"] = summary.apply(
        lambda row: _safe_text(row.get("strategy_display")) or team_strategy_label(row.get("mode")),
        axis=1,
    )

    for column, default in [
        ("trading_style", "Unknown"),
        ("roster_philosophy", "Balanced"),
        ("asset_behavior", "Balanced Asset Manager"),
        ("activity_level", "Average Activity"),
        ("manager_tendencies_summary", ""),
        ("manager_trade_implication", ""),
    ]:
        if column not in summary.columns:
            summary[column] = default
        summary[column] = summary[column].fillna(default).astype(str)

    summary["strategy_key"] = summary.apply(
        lambda row: normalize_team_strategy(row.get("strategy") or row.get("mode")),
        axis=1,
    )
    return summary.sort_values(["draft_capital_rank", "draft_capital", "team_name"], ascending=[True, False, True]).reset_index(drop=True)
