"""Trade Analyzer fit engine: roster-specific accept/decline/counter inputs.

Extracted from `app.py` so the mobile API can share the exact same fit
computation as the web app instead of re-deriving it — see the repository's
existing "share one engine" precedent in `services/mobile_api_service.py`
and `modules/league_value_settings.py`. This is a pure code move: no
scoring thresholds, component weights, or guardrails changed. `app.py`
re-exports every name here unchanged.

`evaluate_trade_analyzer_fit` is the entry point: given a roster, the full
player pool, a proposed send/receive package, and league/lineup settings,
it returns the `fit` mapping that `modules.trade_offer_analyzer.
decide_offer_verdict` consumes to produce the accept/decline/counter
verdict. Does not invent a new fit formula or retune anything — same rule
as `modules/canonical_player_ranking.py` and `modules/league_value_settings.py`.

Since the Trade Hub / Trade Analyzer unification, `value_delta` is the
user-side value shared with Trade Hub's idea gate: the raw asset delta
(`raw_value_delta`) plus the consolidation premium, the posture-weighted
starter-strength change, and the duration-aware injury availability cost.
All three live in `modules.trade_grade`, which documents the weights.
"""

from __future__ import annotations

import logging
import threading
import weakref
from typing import Any, Mapping

import pandas as pd

from modules import age_profile, runtime_trace
from modules.frame_records import frame_records
from modules import trade_grade
from modules.team_eval import REPLACEMENT_LEVEL
from modules import model_status, trade_lineup_impact, trade_lineup_model, trade_posture
from modules import trade_value_bands, trade_visual_language
from modules.coerce import float_or_default_any
from modules.league_value_settings import DEFAULT_LEAGUE_VALUE_SETTINGS
from modules.league_display import _format_score
from modules.rankings import injury_level, is_injury_status, summarize_team_injuries
from modules.roster_needs import TeamNeedsAssessment, assessment_from_model
from modules.team_eval import (
    known_player_ages,
    normalize_team_strategy,
    suggest_optimal_lineup,
    team_strategy_label,
)

logger = logging.getLogger(__name__)


def _sentence(text: str) -> str:
    text = (text or "").strip()
    if not text:
        return ""
    text = text[:1].upper() + text[1:]
    return text if text.endswith(".") else text + "."


def _safe_text(value: Any, default: str = "") -> str:
    if value is None:
        return default
    try:
        if pd.isna(value):
            return default
    except Exception:
        pass
    return str(value)


def build_score_breakdown(*, trade_score: int, market: int, injury: int) -> dict[str, int]:
    """The trade score as a sum the UI can show: Market + Injury + Roster fit = Total.

    ``market`` is the listed asset-value delta (receive minus send), ``injury``
    the availability cost the engine priced for injured assets (the same
    "-350 injury" shown under each hurt player: a hurt player you receive
    subtracts, one you send adds). ``fit`` is everything else the engine layered on
    (redundancy, consolidation, lineup-points model, posture) as the exact
    remainder, so the three parts always add up to ``total``.
    """

    total = int(trade_score)
    market = int(market)
    injury = int(injury)
    return {"market": market, "injury": injury, "fit": total - market - injury, "total": total}


def _model_risk_summary(lineup_model: dict, injury_lines, window) -> str:
    """Risk text from the lineup model's own numbers: who is estimated out and
    for how long, what stays open, and how wide the outcome range is."""

    parts: list[str] = []
    for line in injury_lines[:3]:
        if line.absence.unconfirmed and line.absence.weeks_low is not None and line.absence.weeks_high is not None:
            # Unconfirmed severity: the honest answer is the range, not its midpoint.
            timing = (
                f"between {trade_grade._weeks_text(line.absence.weeks_low)} and "
                f"{trade_grade._weeks_text(line.absence.weeks_high)} (unconfirmed)"
            )
        else:
            timing = f"{trade_grade._weeks_text(line.absence.weeks)} estimated"
        parts.append(
            f"{line.name} ({line.absence.status_label}): {timing} "
            f"({line.absence.basis}; no return date in the data)."
        )
    opened = lineup_model.get("new_open_slot_weeks") or {}
    if opened:
        slot, weeks = max(opened.items(), key=lambda kv: kv[1])
        parts.append(f"Leaves a {slot} slot open ~{weeks:.0f} week{'s' if round(weeks) != 1 else ''} unless filled from waivers.")
    unc = lineup_model["uncertainty"]
    if window is not None and getattr(window, "playoff_start_week", None) is not None:
        # The league's own calendar: the weeks the points are summed over.
        parts.append(f"Counted over {window.describe()}.")
    parts.append(
        f"Outcome range: about +/-{unc['sigma_points']:.0f} lineup points over the rest of the season "
        f"(injury timing and projection spread); {lineup_model['confidence_pct']:.0f}% sure of the direction."
    )
    return " ".join(parts)


@runtime_trace.traced("roster_normalization", phase="roster_normalization")
def normalize_player_ids(df: pd.DataFrame) -> pd.DataFrame:
    if df.empty or "player_id" not in df.columns:
        return df
    df = df.copy()
    df["player_id"] = df["player_id"].astype(str)
    return df


def score_asset_value(asset) -> int:
    try:
        return int(asset.get("score", asset.get("value_score", 0)) or 0)
    except Exception:
        return 0


def strategy_trade_result_note(strategy: str, one_season: bool = False) -> str:
    strategy_key = normalize_team_strategy(strategy)
    if one_season:  # no next season: say what the lens weighs this season
        if strategy_key == "contender":
            return "Contender lens: prioritizes current points, elite starters, and useful consolidation."
        if strategy_key == "fringe_contender":
            return "Fringe contender lens: favors lineup upgrades that help in the race this season."
        if strategy_key in {"rebuild", "tank"}:
            return "Rebuild lens: this season's race looks out of reach, so lineup cost matters less and value gaps matter more."
        return "Retool lens: balances this week's lineup against the rest of the season."
    if strategy_key == "contender":
        return "Contender lens: prioritizes current points, elite starters, and useful consolidation while discounting future picks slightly."
    if strategy_key == "fringe_contender":
        return "Fringe contender lens: favors lineup upgrades, but keeps enough future flexibility to avoid getting trapped in the middle."
    if strategy_key == "rebuild":
        return "Rebuild lens: prioritizes youth and draft capital, and discounts aging veterans unless the value gap is strong."
    if strategy_key == "tank":
        return "Tank/Rebuild lens: heavily prioritizes picks, young players, and future value over short-term production."
    return "Retool lens: balances current production with future value, so picks and young starters keep meaningful weight."


def trade_value_verdict(score: int, deal_size: object = None) -> str:
    return trade_visual_language.trade_value_band(score, deal_size)


def _lineup_depth_thresholds(league_settings: dict | None = None) -> dict[str, int]:
    settings = dict(DEFAULT_LEAGUE_VALUE_SETTINGS)
    settings.update(league_settings or {})
    qb_count = max(1, int(settings.get("qb_count") or 1))
    superflex_count = max(0, int(settings.get("superflex_count") or 0))
    flex_count = max(0, int(settings.get("flex_count") or 0))
    return {
        "QB": qb_count + (1 if superflex_count > 0 else 0),
        "RB": max(2, int(settings.get("rb_count") or 2) + (1 if flex_count > 0 else 0)),
        "WR": max(3, int(settings.get("wr_count") or 3) + (1 if flex_count > 0 else 0)),
        "TE": max(1, int(settings.get("te_count") or 1)),
    }


def _team_position_counts(
    df_team: pd.DataFrame, score_column: str | None = None
) -> dict[str, int]:
    """Players per core position.

    With `score_column`, only startable players (value at or above replacement
    level) count: depth is usable bodies, not roster spots, so a trade that
    swaps a real starter for filler reads as the depth loss it is.
    """

    if df_team is None or df_team.empty or "position" not in df_team.columns:
        return {pos: 0 for pos in ["QB", "RB", "WR", "TE"]}
    if score_column and score_column in df_team.columns:
        values = pd.to_numeric(df_team[score_column], errors="coerce").fillna(0)
        df_team = df_team[values >= REPLACEMENT_LEVEL]
    counts = (
        df_team["position"]
        .fillna("")
        .astype(str)
        .str.upper()
        .value_counts()
        .to_dict()
    )
    return {pos: int(counts.get(pos, 0)) for pos in ["QB", "RB", "WR", "TE"]}


def _starter_lineup_snapshot(
    team_df: pd.DataFrame,
    score_field: str,
    lineup_settings: dict | None = None,
) -> dict | None:
    if team_df is None or team_df.empty:
        return {
            "lineup_df": pd.DataFrame(),
            "starter_score": 0.0,
            "starter_count": 0,
            "position_scores": {pos: 0.0 for pos in ["QB", "RB", "WR", "TE", "K"]},
        }

    if score_field in team_df.columns:
        resolved_score_field = score_field
    elif "value_score" in team_df.columns:
        resolved_score_field = "value_score"
    elif "dynasty_score" in team_df.columns:
        resolved_score_field = "dynasty_score"
    else:
        return None

    lineup_df = suggest_optimal_lineup(
        team_df.copy(), lineup_settings, score_field=resolved_score_field
    )
    if lineup_df.empty or "suggested_starter" not in lineup_df.columns:
        return None

    starters = lineup_df[lineup_df["suggested_starter"].fillna(False)].copy()
    starter_scores = pd.to_numeric(starters[resolved_score_field], errors="coerce").fillna(0)
    position_scores: dict[str, float] = {}
    for pos in ["QB", "RB", "WR", "TE", "K"]:
        pos_scores = starter_scores[starters["position"].astype(str).str.upper() == pos]
        position_scores[pos] = float(pos_scores.sum()) if not pos_scores.empty else 0.0

    return {
        "lineup_df": lineup_df,
        "starter_score": float(starter_scores.sum()),
        "starter_count": int(len(starters)),
        "position_scores": position_scores,
        "score_field": resolved_score_field,
    }


# Every candidate package evaluated for a roster looks the same few players up
# in the same league-wide frame; converting the whole player_id column to str
# and scanning it per package dominated that lookup. The frames are treated as
# immutable by their callers (see current_context's identity check below), so
# the id -> row-position map is kept per frame object, guarded by a weak
# reference, the length and a three-point sample of the ids.
_PID_INDEX_LOCK = threading.Lock()
_PID_INDEX_CACHE: dict[int, tuple[Any, int, tuple[str, ...], dict[str, list[int]]]] = {}
_PID_INDEX_MAX = 8


def _player_id_sample(column: pd.Series) -> tuple[str, ...]:
    size = len(column)
    if size == 0:
        return ()
    return (str(column.iloc[0]), str(column.iloc[size // 2]), str(column.iloc[size - 1]))


def _player_id_positions(frame: pd.DataFrame) -> dict[str, list[int]]:
    column = frame["player_id"]
    size = len(column)
    sample = _player_id_sample(column)
    key = id(frame)
    with _PID_INDEX_LOCK:
        entry = _PID_INDEX_CACHE.get(key)
        if entry is not None and entry[0]() is frame and entry[1] == size and entry[2] == sample:
            return entry[3]
    positions: dict[str, list[int]] = {}
    for position, player_id in enumerate(column.astype(str).tolist()):
        positions.setdefault(player_id, []).append(position)
    try:
        ref = weakref.ref(frame)
    except TypeError:
        return positions
    with _PID_INDEX_LOCK:
        for stale in [k for k, v in _PID_INDEX_CACHE.items() if v[0]() is None]:
            _PID_INDEX_CACHE.pop(stale, None)
        while len(_PID_INDEX_CACHE) >= _PID_INDEX_MAX:
            _PID_INDEX_CACHE.pop(next(iter(_PID_INDEX_CACHE)), None)
        _PID_INDEX_CACHE[key] = (ref, size, sample, positions)
    return positions


def _rows_for_player_ids(frame: pd.DataFrame, wanted) -> pd.DataFrame:
    """Same rows, in frame order, as ``frame[frame["player_id"].astype(str).isin(wanted)]``."""

    mapping = _player_id_positions(frame)
    selected: list[int] = []
    for player_id in wanted:
        selected.extend(mapping.get(player_id, ()))
    selected.sort()
    return frame.iloc[selected]


def _simulate_post_trade_roster(
    my_team_df: pd.DataFrame,
    all_players_df: pd.DataFrame,
    send_assets: list[dict],
    receive_assets: list[dict],
) -> pd.DataFrame:
    if my_team_df is None:
        return pd.DataFrame()

    current = normalize_player_ids(my_team_df.copy())
    if "player_id" not in current.columns:
        return current
    current["player_id"] = current["player_id"].astype(str)

    send_ids = {
        str(asset.get("player_id") or "")
        for asset in send_assets or []
        if asset.get("asset_type") == "player" and asset.get("player_id")
    }
    receive_ids = {
        str(asset.get("player_id") or "")
        for asset in receive_assets or []
        if asset.get("asset_type") == "player" and asset.get("player_id")
    }

    post_df = current[~current["player_id"].isin(send_ids)].copy()
    if not receive_ids:
        return post_df.reset_index(drop=True)

    # Select the received rows before copying: copying the whole player pool
    # for every evaluated package was the dominant cost of a fit call.
    if all_players_df is not None and not all_players_df.empty and "player_id" in all_players_df.columns:
        receive_df = _rows_for_player_ids(all_players_df, receive_ids).copy()
        receive_df["player_id"] = receive_df["player_id"].astype(str)
    else:
        receive_df = pd.DataFrame()

    if receive_df.empty:
        fallback_rows = []
        template_columns = list(post_df.columns)
        for asset in receive_assets or []:
            if asset.get("asset_type") != "player":
                continue
            row = {column: None for column in template_columns}
            row.update(
                {
                    "player_id": str(asset.get("player_id") or ""),
                    "name": _safe_text(asset.get("name") or asset.get("label"), "Player"),
                    "position": _safe_text(asset.get("position")).upper(),
                    "team": _safe_text(asset.get("team")),
                    "status": _safe_text(asset.get("status")),
                    "injury_status": _safe_text(asset.get("injury_status")),
                    "age": asset.get("age"),
                    "value_score": float_or_default_any(asset.get("value_score"), 0),
                    "dynasty_score": float_or_default_any(asset.get("score"), 0),
                    "rebuild_score": float_or_default_any(asset.get("score"), 0),
                    "score": float_or_default_any(asset.get("score"), 0),
                }
            )
            fallback_rows.append(row)
        receive_df = pd.DataFrame(fallback_rows)

    if receive_df.empty:
        return post_df.reset_index(drop=True)

    post_df = pd.concat([post_df, receive_df], ignore_index=True, sort=False)
    post_df["player_id"] = post_df["player_id"].astype(str)
    post_df = post_df.drop_duplicates(subset=["player_id"], keep="last")
    return post_df.reset_index(drop=True)


def roster_injury_context(
    roster_df: pd.DataFrame,
    lineup_df: pd.DataFrame | None = None,
    taxi_player_ids=None,
    reserve_player_ids=None,
) -> dict:
    return summarize_team_injuries(
        roster_df,
        lineup_df,
        taxi_player_ids=taxi_player_ids,
        reserve_player_ids=reserve_player_ids,
    )


def build_team_needs_assessment(
    team_needs: Mapping[str, Any] | None,
    *,
    status: Mapping[str, Any] | None = None,
) -> TeamNeedsAssessment:
    """One immutable assessment from the roster-value need model.

    ``team_needs`` is ``roster_value_model.assess_needs`` for this roster
    (``roster_value_model.league_needs(...).for_roster(roster_id)``, or the
    Waivers context's own call). ``None`` means no model result exists for this
    roster and is reported as ``need_model_unavailable`` on the assessment, not
    answered as "covered"."""

    return assessment_from_model(team_needs, status=status)


def get_needed_positions(
    assessment: TeamNeedsAssessment,
    *,
    include_fallback: bool = True,
) -> list[str]:
    """The position list (true needs first) derived from a canonical assessment."""

    ordered_positions = list(assessment.true_needs)
    if include_fallback:
        ordered_positions.extend(assessment.upgrade_opportunities)
        ordered_positions.extend(assessment.future_risks)
    return list(dict.fromkeys(ordered_positions))[:4]


def _starter_ids(snapshot: dict | None) -> set[str]:
    lineup_df = (snapshot or {}).get("lineup_df")
    if lineup_df is None or lineup_df.empty or "suggested_starter" not in lineup_df.columns:
        return set()
    starters = lineup_df[lineup_df["suggested_starter"].fillna(False)]
    if "player_id" not in starters.columns:
        return set()
    return {str(pid) for pid in starters["player_id"].tolist()}


def _asset_rows_by_id(
    my_team_df: pd.DataFrame,
    all_players_df: pd.DataFrame | None,
    send_assets: list[dict],
    receive_assets: list[dict],
) -> dict[str, dict]:
    wanted = {
        str(asset.get("player_id") or "")
        for asset in list(send_assets or ()) + list(receive_assets or ())
        if isinstance(asset, dict) and asset.get("asset_type") == "player" and asset.get("player_id")
    }
    rows: dict[str, dict] = {}
    for frame in (my_team_df, all_players_df):
        if frame is None or frame.empty or "player_id" not in frame.columns or not wanted:
            continue
        matches = _rows_for_player_ids(frame, wanted - set(rows))
        for record in frame_records(matches):
            rows.setdefault(str(record.get("player_id")), record)
    return rows


def _current_context_key(metrics, strategy, lineup_settings, score_field, team_needs=None) -> tuple:
    def freeze(value):
        if isinstance(value, dict):
            return tuple(sorted((str(k), freeze(v)) for k, v in value.items()))
        if isinstance(value, (list, tuple, set)):
            return tuple(freeze(v) for v in value)
        return repr(value)

    return (
        freeze(metrics or {}),
        str(strategy or ""),
        freeze(lineup_settings or {}),
        str(score_field or ""),
        _needs_key(team_needs),
    )


def _needs_key(team_needs: Mapping[str, Any] | None) -> tuple:
    return tuple(
        (str(p.get("position")), str(p.get("tier")), tuple(p.get("surplus_player_ids") or ()))
        for p in ((team_needs or {}).get("positions") or ())
    )


def surplus_player_ids(team_needs: Mapping[str, Any] | None) -> dict[str, frozenset[str]]:
    """position -> ids of the players the need model calls surplus there."""

    return {
        str(p.get("position")): frozenset(str(i) for i in (p.get("surplus_player_ids") or ()))
        for p in ((team_needs or {}).get("positions") or ())
        if p.get("surplus_player_ids")
    }


def prepare_current_roster_context(
    my_team_df: pd.DataFrame,
    metrics: dict | None,
    strategy: str,
    lineup_settings: dict | None,
    score_field: str,
    team_needs: Mapping[str, Any] | None = None,
) -> dict | None:
    """The before-trade half of evaluate_trade_analyzer_fit, for reuse.

    ``team_needs``: ``roster_value_model.assess_needs`` for this roster (the one
    need / surplus model). Without it the fit has no need or surplus signal and
    says so (``need_model_unavailable`` in the result's ``model_status``)."""

    if my_team_df is None or my_team_df.empty:
        return None
    score_column = (
        "value_score"
        if "value_score" in my_team_df.columns
        else score_field
        if score_field in my_team_df.columns
        else "dynasty_score"
    )
    if score_column not in my_team_df.columns:
        return None
    # Starter strength is measured on healthy-equivalent rosters: an injured
    # player keeps his lineup spot and healthy value here, and the weeks he
    # is expected to miss are charged once, by the injury model (see
    # modules.trade_grade).
    window = trade_grade.season_window(lineup_settings)
    snapshot = _starter_lineup_snapshot(
        trade_grade.healthy_equivalent_roster(my_team_df, score_column=score_column, window=window),
        score_column,
        lineup_settings,
    )
    if not snapshot:
        return None
    return {
        "my_team_df": my_team_df,
        "key": _current_context_key(metrics, strategy, lineup_settings, score_field, team_needs),
        "score_column": score_column,
        "window": window,
        "snapshot": snapshot,
        "needs": get_needed_positions(build_team_needs_assessment(team_needs), include_fallback=False),
        "surplus_ids": surplus_player_ids(team_needs),
        "needs_available": team_needs is not None,
        "health": roster_injury_context(my_team_df, snapshot.get("lineup_df", pd.DataFrame())),
    }


def evaluate_trade_analyzer_fit(
    my_team_df: pd.DataFrame,
    all_players_df: pd.DataFrame,
    send_assets: list[dict],
    receive_assets: list[dict],
    metrics: dict | None,
    strategy: str,
    lineup_settings: dict | None,
    score_field: str,
    *,
    current_context: dict | None = None,
    waiver_df: pd.DataFrame | None = None,
    posture: dict | None = None,
    forced_drop_assets: list[dict] | None = None,
    team_needs: Mapping[str, Any] | None = None,
) -> dict | None:
    """``forced_drop_assets``: players the user would have to cut to fit the
    roster limit after this trade (modules.drop_candidates.plan_trade_overflow).
    They are priced as part of the trade (lineup points and value), so the
    verdict is the trade AS IT HAPPENS, not the trade on an unlimited roster.
    ``posture``: the team's resolved posture (``trade_posture.resolve_posture``);
    defaults to the one implied by ``strategy`` alone. ``waiver_df``: the league's real free-agent pool (unrostered, valued
    like ``all_players_df``). Optional; without it the lineup model fills
    holes at the market replacement level and says so."""

    if my_team_df is None or my_team_df.empty:
        return None
    if not send_assets and not receive_assets:
        return None
    if forced_drop_assets:
        send_assets = [*send_assets, *forced_drop_assets]

    # `current_context` lets a caller grading many packages for one roster
    # (Trade Hub's Analyzer gate) compute the before-trade half once. It is
    # only reused when it was built from this exact roster frame and inputs.
    if not (
        current_context
        and current_context.get("my_team_df") is my_team_df
        and current_context.get("key")
        == _current_context_key(metrics, strategy, lineup_settings, score_field, team_needs)
    ):
        current_context = prepare_current_roster_context(
            my_team_df, metrics, strategy, lineup_settings, score_field, team_needs
        )
    if current_context is None:
        return None
    score_column = current_context["score_column"]
    window = current_context["window"]
    current_snapshot = current_context["snapshot"]
    post_team_df = _simulate_post_trade_roster(my_team_df, all_players_df, send_assets, receive_assets)
    post_snapshot = _starter_lineup_snapshot(
        trade_grade.healthy_equivalent_roster(post_team_df, score_column=score_column, window=window),
        score_column,
        lineup_settings,
    )
    if not current_snapshot or not post_snapshot:
        return None

    raw_value_delta = int(sum(score_asset_value(asset) for asset in receive_assets) - sum(score_asset_value(asset) for asset in send_assets))
    lineup_delta = int(round(float(post_snapshot["starter_score"]) - float(current_snapshot["starter_score"])))

    strategy_key = normalize_team_strategy((posture or {}).get("key") or strategy)

    # This-week lineup check on the REAL roster (byes + Out/IR honored): the
    # healthy-equivalent snapshot above deliberately ignores both, so it can
    # read "neutral" for a trade that leaves a starting slot empty.
    try:
        weekly_impact = trade_lineup_impact.weekly_lineup_impact(
            my_team_df,
            post_team_df,
            lineup_settings,
            current_week=window.current_week,
            in_season=window.in_season,
            score_field=score_column,
        )
    except Exception:
        weekly_impact = {"available": False, "warnings": [], "new_open_slots": [], "week": 0}
    lineup_warnings = list(weekly_impact.get("warnings") or [])
    critical_warnings = [w for w in lineup_warnings if w.get("severity") == trade_lineup_impact.SEVERITY_CRITICAL]
    weekly_lineup_component = 0
    if lineup_warnings:
        critical_penalty = -2 if strategy_key in {"rebuild", "tank"} else -3
        weekly_lineup_component = max(
            -4,
            critical_penalty * len(critical_warnings) - (len(lineup_warnings) - len(critical_warnings)),
        )

    rows_by_id = _asset_rows_by_id(my_team_df, all_players_df, send_assets, receive_assets)
    receive_values, receive_injury_lines = trade_grade.price_injured_assets(
        receive_assets,
        side="receive",
        rows_by_id=rows_by_id,
        starter_ids=_starter_ids(post_snapshot),
        score_field=score_field,
        strategy=strategy_key,
        window=window,
    )
    send_values, send_injury_lines = trade_grade.price_injured_assets(
        send_assets,
        side="send",
        rows_by_id=rows_by_id,
        starter_ids=_starter_ids(current_snapshot),
        score_field=score_field,
        strategy=strategy_key,
        window=window,
    )
    injury_lines = receive_injury_lines + send_injury_lines
    legacy_injury_value_adjustment = int(
        round(
            sum(line.adjusted_value - line.listed_value for line in receive_injury_lines)
            - sum(line.adjusted_value - line.listed_value for line in send_injury_lines)
        )
    )
    consolidation_adjustment, consolidation_note = trade_grade.user_consolidation_adjustment(
        send_assets,
        receive_assets,
        values={**receive_values, **send_values},
    )
    legacy_starter_adjustment = trade_grade.starter_strength_adjustment(lineup_delta, strategy_key)
    redundancy_adjustment, redundancy_note = 0, ""
    if trade_grade.roster_redundancy_enabled():
        redundancy_adjustment, redundancy_note = trade_grade.roster_redundancy_adjustment(
            send_assets,
            receive_assets,
            current_starter_ids=_starter_ids(current_snapshot),
            post_starter_ids=_starter_ids(post_snapshot),
            value_of=score_asset_value,
            positions=trade_grade.redundancy_positions(lineup_settings),
        )

    # Trade engine v2 (docs/trade-engine-v2.md): in season, ONE expected
    # lineup-points model replaces the three older single-signal pieces (the
    # healthy-equivalent starter-strength weight, the flat injury availability
    # cost and the this-week hole penalty). Offseason has no weekly claims, so
    # the older value-based pieces stand.
    lineup_model = None
    engine_status = model_status.from_codes(
        model_status.frame_codes(all_players_df) + model_status.frame_codes(waiver_df)
    )
    if not current_context.get("needs_available"):
        model_status.add(engine_status, "need_model_unavailable")
    if window.in_season:
        try:
            model_score_column = score_field if score_field in all_players_df.columns else score_column
            model_ctx = trade_lineup_model.get_context(
                all_players_df,
                lineup_settings,
                model_score_column,
                window=window,
                strategy=strategy_key,
                waiver_df=waiver_df,
            )
            # A short-term injury is priced here in lineup points, so the
            # market's risk discount on those players is restored first.
            healthy_by_id = {line.player_id: line.healthy_value for line in injury_lines}

            def model_asset_value(asset):
                if asset.get("asset_type") == "player":
                    pid = str(asset.get("player_id") or "")
                    if pid in healthy_by_id:
                        return float(healthy_by_id[pid])
                return float(score_asset_value(asset))

            healthy_restore = sum(
                line.healthy_value - line.listed_value for line in injury_lines if line.side == "receive"
            ) - sum(line.healthy_value - line.listed_value for line in injury_lines if line.side == "send")
            lineup_model = trade_lineup_model.evaluate_trade(
                my_team_df,
                post_team_df,
                model_ctx,
                send_assets=send_assets,
                receive_assets=receive_assets,
                raw_value_delta=raw_value_delta + redundancy_adjustment,
                healthy_restore=healthy_restore,
                consolidation_adjustment=consolidation_adjustment,
                asset_value=model_asset_value,
            )
        except model_status.DATA_ERRORS:
            # Expected failure class (a malformed row, a missing column): not
            # the same thing as "offseason, no weekly data". The verdict falls
            # back to the value-only ladder, but the payload says so and the
            # Hub/Finder gate refuses to suggest ideas graded this way.
            # Anything that is not a data error is a bug and propagates.
            logger.warning(
                "trade lineup model failed; grading on the value-only ladder (strategy=%s, send=%d, receive=%d)",
                strategy_key,
                len(send_assets or ()),
                len(receive_assets or ()),
                exc_info=True,
            )
            lineup_model = None
            model_status.add(engine_status, "lineup_model_failed")
    team_posture = dict(posture) if posture else trade_posture.posture_from_strategy(strategy_key)
    one_season = bool(team_posture.get("one_season"))  # a redraft league: no next season, so no age, pick or future-value fit terms
    posture_assessment = trade_posture.assess(team_posture, lineup_model) if lineup_model is not None else None
    if lineup_model is not None:
        injury_value_adjustment = 0
        starter_adjustment = 0
        weekly_lineup_component = 0
        # Competitive-window and direction terms (modules.trade_posture) sit on
        # top of the lineup model's score; the components stay inspectable.
        trade_score = int(lineup_model["trade_score"]) + int(posture_assessment["adjustment"])
        lineup_model["components"]["posture_window"] = posture_assessment["window_term"]
        lineup_model["components"]["posture_direction"] = posture_assessment["direction_term"]
        lineup_model["components"]["posture_present"] = posture_assessment["present_term"]
        lineup_model["trade_score_before_posture"] = int(lineup_model["trade_score"])
        lineup_model["trade_score"] = trade_score
        if posture_assessment["adjustment"]:
            conf_pct, conf_label = trade_posture.adjusted_confidence(lineup_model, trade_score)
            lineup_model["confidence_pct"] = conf_pct
            lineup_model["confidence_label"] = conf_label
        value_delta = int(raw_value_delta + redundancy_adjustment + consolidation_adjustment)
        injury_value_adjustment = int(lineup_model["components"]["injury_value_restore"])
    else:
        injury_value_adjustment = legacy_injury_value_adjustment
        starter_adjustment = legacy_starter_adjustment
        value_delta = int(
            raw_value_delta + redundancy_adjustment + injury_value_adjustment + consolidation_adjustment + starter_adjustment
        )
        trade_score = value_delta
    current_needs = current_context["needs"]
    need_set = {str(pos).upper() for pos in current_needs}
    surplus_ids = current_context.get("surplus_ids") or {}

    send_positions = {
        str(asset.get("position") or "").upper()
        for asset in send_assets or []
        if asset.get("asset_type") == "player"
    }
    receive_positions = {
        str(asset.get("position") or "").upper()
        for asset in receive_assets or []
        if asset.get("asset_type") == "player"
    }
    filled_needs = sorted(pos for pos in receive_positions & need_set if pos)
    exposed_needs = sorted(pos for pos in (send_positions & need_set) - receive_positions if pos)
    # "Moving from surplus" is a claim about the players in THIS package: only
    # a player the need model calls surplus counts, never just his position.
    sent_player_ids = {
        str(asset.get("player_id") or "")
        for asset in send_assets or []
        if asset.get("asset_type") == "player"
    }
    surplus_moves = sorted(pos for pos, ids in surplus_ids.items() if ids & sent_player_ids)

    current_counts = _team_position_counts(my_team_df, score_column)
    post_counts = _team_position_counts(post_team_df, score_column)
    depth_thresholds = _lineup_depth_thresholds(lineup_settings)
    depth_losses = [
        pos
        for pos in ["QB", "RB", "WR", "TE"]
        if post_counts.get(pos, 0) < current_counts.get(pos, 0)
        and post_counts.get(pos, 0) < depth_thresholds.get(pos, 0)
    ]

    position_deltas = {}
    for pos in ["QB", "RB", "WR", "TE", "K"]:
        before = float(current_snapshot["position_scores"].get(pos, 0.0))
        after = float(post_snapshot["position_scores"].get(pos, 0.0))
        position_deltas[pos] = int(round(after - before))
    improved_positions = [
        pos
        for pos, delta in sorted(position_deltas.items(), key=lambda item: item[1], reverse=True)
        if delta >= 120
    ]
    weakened_positions = [
        pos
        for pos, delta in sorted(position_deltas.items(), key=lambda item: item[1])
        if delta <= -120
    ]

    # known_player_ages drops the age-99 "unknown birth date" placeholder,
    # which otherwise made receiving one UDFA read as aging the roster.
    current_avg_age = known_player_ages(list(my_team_df.get("age", pd.Series(dtype="float64"))))
    post_avg_age = known_player_ages(list(post_team_df.get("age", pd.Series(dtype="float64"))))
    current_age = float(current_avg_age.mean()) if not current_avg_age.empty else None
    new_age = float(post_avg_age.mean()) if not post_avg_age.empty else None
    age_delta = (new_age - current_age) if current_age is not None and new_age is not None else None

    current_lineup_df = current_snapshot.get("lineup_df", pd.DataFrame())
    post_lineup_df = post_snapshot.get("lineup_df", pd.DataFrame())
    current_starters = (
        current_lineup_df[current_lineup_df["suggested_starter"].fillna(False)].copy()
        if not current_lineup_df.empty and "suggested_starter" in current_lineup_df.columns
        else pd.DataFrame()
    )
    post_starters = (
        post_lineup_df[post_lineup_df["suggested_starter"].fillna(False)].copy()
        if not post_lineup_df.empty and "suggested_starter" in post_lineup_df.columns
        else pd.DataFrame()
    )
    current_health_ctx = current_context["health"]
    post_health_ctx = roster_injury_context(post_team_df, post_lineup_df)
    current_injured_starters = int(current_health_ctx.get("injured_starters") or 0)
    post_injured_starters = int(post_health_ctx.get("injured_starters") or 0)
    current_injury_burden = float(current_health_ctx.get("injury_burden") or 0.0)
    post_injury_burden = float(post_health_ctx.get("injury_burden") or 0.0)
    current_health_flag = _safe_text(current_health_ctx.get("health_flag"), "Stable")
    post_health_flag = _safe_text(post_health_ctx.get("health_flag"), "Stable")
    current_injury_positions = (
        {
            str(pos).upper()
            for pos in (current_health_ctx.get("injured_positions") or [])
            if str(pos).upper()
        }
    )
    send_healthy_positions = {
        str(asset.get("position") or "").upper()
        for asset in send_assets or []
        if asset.get("asset_type") == "player" and not is_injury_status(asset)
    }
    receive_healthy_positions = {
        str(asset.get("position") or "").upper()
        for asset in receive_assets or []
        if asset.get("asset_type") == "player" and not is_injury_status(asset)
    }
    receive_injury_levels = [
        injury_level(asset.get("status"), asset.get("injury_status"))
        for asset in receive_assets or []
        if asset.get("asset_type") == "player"
    ]
    incoming_major_injuries = sum(1 for level in receive_injury_levels if level == "major")
    incoming_moderate_injuries = sum(1 for level in receive_injury_levels if level == "moderate")
    injury_reinforcements = sorted(pos for pos in receive_healthy_positions & current_injury_positions if pos)
    injury_exposure = sorted(pos for pos in send_healthy_positions & current_injury_positions if pos)

    send_pick_value = int(sum(score_asset_value(asset) for asset in send_assets if asset.get("asset_type") == "pick"))
    receive_pick_value = int(sum(score_asset_value(asset) for asset in receive_assets if asset.get("asset_type") == "pick"))
    send_pick_count = sum(1 for asset in send_assets if asset.get("asset_type") == "pick")
    receive_pick_count = sum(1 for asset in receive_assets if asset.get("asset_type") == "pick")

    _cuts = trade_value_bands.cuts_for(
        trade_value_bands.deal_size_for(
            sum(score_asset_value(a) for a in send_assets), sum(score_asset_value(a) for a in receive_assets)
        )
    )
    value_component = (
        2 if trade_score >= _cuts.close
        else 1 if trade_score >= _cuts.edge
        else 0 if trade_score > _cuts.counter
        else -1 if trade_score > _cuts.decline
        else -2
    )
    # Model mode: the lineup component is the model's win-now delta (value
    # units, same bands); otherwise the season-value starter delta.
    lineup_basis = int(lineup_model["win_now_delta"]) if lineup_model is not None else lineup_delta
    lineup_component = 2 if lineup_basis >= 500 else 1 if lineup_basis >= 120 else 0 if lineup_basis > -120 else -1 if lineup_basis > -500 else -2
    need_component = min(2, len(filled_needs)) - min(2, len(exposed_needs) + len(depth_losses))
    if surplus_moves:
        need_component = min(2, need_component + 1)

    age_component = 0
    if age_delta is not None and not one_season:
        if strategy_key in {"rebuild", "tank"}:
            if age_delta <= age_profile.FIT_REBUILD_YOUNGER_STRONG_DELTA:
                age_component = 2
            elif age_delta < 0:
                age_component = 1
            elif age_delta >= age_profile.FIT_REBUILD_OLDER_STRONG_DELTA:
                age_component = -2
            elif age_delta > 0:
                age_component = -1
        elif strategy_key in {"contender", "fringe_contender"}:
            if lineup_delta >= 120 and age_delta <= age_profile.FIT_CONTENDER_OK_OLDER_DELTA:
                age_component = 1
            elif age_delta >= age_profile.FIT_CONTENDER_BAD_OLDER_DELTA and lineup_delta <= 0:
                age_component = -1
        else:
            if age_delta <= age_profile.FIT_RETOOL_YOUNGER_DELTA:
                age_component = 1
            elif age_delta >= age_profile.FIT_RETOOL_OLDER_DELTA and lineup_delta <= 0:
                age_component = -1

    draft_component = 0
    if (send_pick_count or receive_pick_count) and not one_season:
        pick_delta = receive_pick_value - send_pick_value
        if strategy_key in {"rebuild", "tank"}:
            if pick_delta > 0:
                draft_component = 2
            elif pick_delta < 0:
                draft_component = -2
        elif strategy_key in {"contender", "fringe_contender"}:
            if send_pick_value > 0 and lineup_delta >= 120:
                draft_component = 1
            elif receive_pick_value > send_pick_value and lineup_delta <= 0:
                draft_component = -1
        else:
            if pick_delta > 0:
                draft_component = 1
            elif pick_delta < 0 and lineup_delta <= 0:
                draft_component = -1

    strategy_component = 0
    if strategy_key in {"contender", "fringe_contender"}:
        if lineup_delta >= 120:
            strategy_component += 2
        if filled_needs:
            strategy_component += 1
        if depth_losses or exposed_needs:
            strategy_component -= 2
        if receive_pick_count > send_pick_count and lineup_delta <= 0:
            strategy_component -= 1
    elif strategy_key in {"rebuild", "tank"} and one_season:
        if lineup_delta <= -500:
            strategy_component -= 1
    elif strategy_key in {"rebuild", "tank"}:
        if receive_pick_value > send_pick_value:
            strategy_component += 2
        if age_delta is not None and age_delta < 0:
            strategy_component += 1
        if send_pick_value > receive_pick_value:
            strategy_component -= 2
        if lineup_delta <= -500 and receive_pick_value <= send_pick_value:
            strategy_component -= 1
    else:
        if filled_needs:
            strategy_component += 1
        if lineup_delta >= 120:
            strategy_component += 1
        if age_delta is not None and age_delta < 0:
            strategy_component += 1
        if depth_losses:
            strategy_component -= 1

    # Injured players' missed weeks are priced in value_delta (posture- and
    # duration-aware, see modules.trade_grade). The component keeps only the
    # positional-cover signal, so an injury is not also charged here as a
    # flat per-player penalty.
    injury_component = 0
    if injury_reinforcements:
        injury_component += 1
    if injury_exposure:
        injury_component -= 1
    injury_burden_delta = post_injury_burden - current_injury_burden

    fit_total = (
        value_component
        + lineup_component
        + need_component
        + age_component
        + draft_component
        + strategy_component
        + injury_component
        + weekly_lineup_component
    )
    if fit_total >= 5:
        roster_fit_verdict = "Strong Fit"
    elif fit_total >= 2:
        roster_fit_verdict = "Helpful Fit"
    elif fit_total >= 0:
        roster_fit_verdict = "Mixed Fit"
    elif fit_total >= -2:
        roster_fit_verdict = "Risky Fit"
    else:
        roster_fit_verdict = "Poor Fit"
    if critical_warnings and roster_fit_verdict in {"Strong Fit", "Helpful Fit", "Mixed Fit"}:
        roster_fit_verdict = "Risky Fit"

    if not send_positions and not receive_positions:
        lineup_summary = "No direct starter-lineup change because only draft capital moves."
    else:
        if lineup_delta >= 120:
            lineup_summary = f"Starter lineup improves by +{_format_score(lineup_delta)}."
        elif lineup_delta <= -120:
            lineup_summary = f"Starter lineup drops by {_format_score(abs(lineup_delta))}."
        elif lineup_warnings:
            lineup_summary = "Season-long starter strength stays close to neutral."
        else:
            lineup_summary = "Starter lineup stays close to neutral."
        if improved_positions:
            lineup_summary += f" Biggest lift: {' / '.join(improved_positions[:2])}."
        if weakened_positions:
            lineup_summary += f" Weakest hit: {' / '.join(weakened_positions[:2])}."
        if depth_losses:
            lineup_summary += f" Depth gets thinner at {' / '.join(depth_losses[:2])}."
        if current_injured_starters > post_injured_starters:
            lineup_summary += f" Injury pressure eases from {current_injured_starters} to {post_injured_starters} injured starters."
        elif post_injured_starters > current_injured_starters:
            lineup_summary += f" Injury pressure rises to {post_injured_starters} injured starters."
        elif injury_reinforcements:
            lineup_summary += f" Adds healthy cover at {' / '.join(injury_reinforcements[:2])}."
    if lineup_warnings:
        lineup_summary = (
            " ".join(f"{w['headline']}. {w['detail']}" for w in lineup_warnings[:2]) + " " + lineup_summary
        ).strip()

    strategy_parts = []
    if strategy_key in {"contender", "fringe_contender"}:
        strategy_parts.append("Contender-friendly" if strategy_component >= 1 else "Mixed contender fit" if strategy_component >= 0 else "Poor contender fit")
        if filled_needs:
            strategy_parts.append(f"fills {' / '.join(filled_needs[:2])} need")
        if one_season:
            pass
        elif send_pick_value > 0 and lineup_delta >= 120:
            strategy_parts.append("uses future capital to improve now")
        elif receive_pick_value > send_pick_value:
            strategy_parts.append("keeps more future flexibility")
        if injury_reinforcements:
            strategy_parts.append(f"adds healthy cover at {' / '.join(injury_reinforcements[:2])}")
        elif incoming_major_injuries:
            strategy_parts.append("takes on injured production")
    elif strategy_key in {"rebuild", "tank"}:
        strategy_parts.append("Rebuild-friendly" if strategy_component >= 1 else "Mixed rebuild fit" if strategy_component >= 0 else "Poor rebuild fit")
        if one_season:
            pass
        elif receive_pick_value > send_pick_value:
            strategy_parts.append("adds future draft capital")
        if one_season:
            pass
        elif age_delta is not None and age_delta < 0:
            strategy_parts.append("gets the roster younger")
        elif age_delta is not None and age_delta > age_profile.FIT_NOTE_OLDER_DELTA:
            strategy_parts.append("pushes the roster older")
        if incoming_major_injuries and receive_pick_value > send_pick_value and not one_season:
            strategy_parts.append("can absorb a longer injury timeline")
    else:
        strategy_parts.append("Retool-friendly" if strategy_component >= 1 else "Mixed retool fit" if strategy_component >= 0 else "Poor retool fit")
        if filled_needs:
            strategy_parts.append(f"addresses {' / '.join(filled_needs[:2])}")
        if age_delta is not None and age_delta < 0 and not one_season:
            strategy_parts.append("keeps the future outlook healthier")
        if injury_reinforcements:
            strategy_parts.append("stabilizes injury depth")
    strategy_fit_label = strategy_parts[0] if strategy_parts else team_strategy_label(strategy)
    strategy_summary = ". ".join(
        part[:1].upper() + part[1:] if idx == 0 and part else part
        for idx, part in enumerate(strategy_parts)
        if part
    )
    if strategy_summary and not strategy_summary.endswith("."):
        strategy_summary += "."
    if not strategy_summary:
        strategy_summary = strategy_trade_result_note(strategy, one_season)

    positives = []
    negatives = []
    if raw_value_delta > 0:
        positives.append("wins on raw value")
    if consolidation_adjustment > 0:
        positives.append("consolidates into the best asset in the deal")
    model_pts = (lineup_model or {}).get("points") or {}
    if lineup_model is not None:
        if model_pts.get("ros_delta", 0) >= 5:
            positives.append(f"adds ~{model_pts['ros_delta']:.0f} lineup points over the rest of the season")
    elif lineup_delta > 0:
        positives.append("improves the starting lineup")
    if filled_needs:
        positives.append(f"helps at {' / '.join(filled_needs[:2])}")
    if receive_pick_value > send_pick_value and not one_season:
        positives.append("adds future capital")
    if age_delta is not None and age_delta < 0 and not one_season:
        positives.append("gets a bit younger")
    if injury_reinforcements or post_injured_starters < current_injured_starters:
        positives.append("improves injury cover")

    for warning in lineup_warnings:
        if warning.get("severity") != trade_lineup_impact.SEVERITY_CRITICAL and len(negatives) < 3:
            negatives.append(f"thins this week's {warning['position']} lineup")
    if raw_value_delta < 0:
        negatives.append("pays a raw-value premium")
    if lineup_model is not None:
        if model_pts.get("ros_delta", 0) <= -5:
            negatives.append(f"costs ~{abs(model_pts['ros_delta']):.0f} lineup points over the rest of the season")
    elif lineup_delta < 0:
        negatives.append("costs starter strength")
    if consolidation_adjustment < 0:
        negatives.append("breaks up the best asset in the deal for depth")
    if exposed_needs:
        negatives.append(f"gives up players from a weak {' / '.join(exposed_needs[:2])} room")
    if depth_losses:
        negatives.append(f"thins {' / '.join(depth_losses[:2])} depth")
    if send_pick_value > receive_pick_value and not one_season:
        negatives.append("spends future draft capital")
    if age_delta is not None and age_delta > age_profile.FIT_NEGATIVE_OLDER_DELTA and not one_season:
        negatives.append("ages the roster up")
    if incoming_major_injuries or incoming_moderate_injuries:
        negatives.append("brings back injured production")
    if injury_exposure:
        negatives.append(f"removes healthy cover at {' / '.join(injury_exposure[:2])}")

    if positives and negatives:
        pos_text, neg_text = ", ".join(positives[:2]), ", ".join(negatives[:2])
        net_negative = (
            trade_score < 0 if lineup_model is not None else (value_delta < 0 and fit_total <= 0)
        )
        net_positive = (
            trade_score >= _cuts.edge if lineup_model is not None else (value_delta >= 0 and fit_total >= 1)
        )
        # Never "Helps" when the lineup cost is the contender's problem.
        if posture_assessment and (
            posture_assessment.get("lineup_costly")
            or (
                trade_posture.WINDOW_WIN_WEIGHT.get(strategy_key, 0) > 0
                and posture_assessment.get("lineup_points", 0) <= -5
            )
        ):
            net_positive = False
        if (critical_warnings and not (lineup_model is not None and trade_score >= _cuts.edge)) or net_negative:
            # Net-negative: lead with the cost, never "Helps because" over a
            # negative value balance.
            explanation = f"Falls short: it {neg_text}, even though it {pos_text}."
        elif net_positive:
            explanation = f"Helps because it {pos_text}, but it also {neg_text}."
        else:
            explanation = f"Mixed: it {pos_text}, but it also {neg_text}."
    elif positives:
        explanation = f"Helps because it {', '.join(positives[:3])}."
    elif negatives:
        explanation = f"Hurts because it {', '.join(negatives[:3])}."
    else:
        explanation = "This is mostly a value-level reshuffle without a strong roster-fit swing."

    if critical_warnings:
        explanation = " ".join(f"{w['headline']}." for w in critical_warnings[:2]) + " " + explanation
    if lineup_model is not None:
        warning_prefix = (
            " ".join(f"{w['headline']}. {w['detail']}" for w in lineup_warnings[:2]) + " " if lineup_warnings else ""
        )
        lineup_summary = (warning_prefix + lineup_model["explanation"]).strip()
        explanation = f"{explanation} {lineup_model['explanation']}".strip()
    wk = (lineup_model or {}).get("weeks") or {}
    posture_note = (
        trade_posture.posture_sentence(
            team_posture,
            posture_assessment,
            weeks_text=f"over Weeks {wk['first']}-{wk['last']}" if wk.get("count") else "",
        )
        if posture_assessment
        else ""
    )
    if posture_note:
        explanation = f"{posture_note} {explanation}"

    injury_summary_parts = []
    if injury_reinforcements:
        injury_summary_parts.append(f"adds healthy cover at {' / '.join(injury_reinforcements[:2])}")
    if injury_exposure:
        injury_summary_parts.append(f"removes healthy cover at {' / '.join(injury_exposure[:2])}")
    if incoming_major_injuries:
        injury_summary_parts.append(
            f"acquires {incoming_major_injuries} major injury risk{'s' if incoming_major_injuries != 1 else ''}"
        )
    elif incoming_moderate_injuries:
        injury_summary_parts.append(
            f"acquires {incoming_moderate_injuries} shorter-term injury risk{'s' if incoming_moderate_injuries != 1 else ''}"
        )
    same_flag = current_health_flag == post_health_flag
    if post_injury_burden <= current_injury_burden - 1.0:
        lead = (
            f"Injury risk eases but stays at {post_health_flag}."
            if same_flag
            else f"Injury risk improves from {current_health_flag} to {post_health_flag}."
        )
        injury_summary = (
            lead
            + " "
            + (_sentence(", ".join(injury_summary_parts)) if injury_summary_parts else "The roster comes out healthier overall.")
        )
    elif post_injury_burden >= current_injury_burden + 1.0:
        lead = (
            f"Injury risk rises but stays at {post_health_flag}."
            if same_flag
            else f"Injury risk rises from {current_health_flag} to {post_health_flag}."
        )
        injury_summary = (
            lead
            + " "
            + (_sentence(", ".join(injury_summary_parts)) if injury_summary_parts else "The return adds more health volatility than it removes.")
        )
    elif injury_summary_parts:
        injury_summary = (
            "Health context: "
            + ", ".join(injury_summary_parts)
            + "."
        )
    elif current_health_flag != "Stable" and same_flag:
        injury_summary = f"Injury risk is unchanged ({post_health_flag})."
    else:
        injury_summary = "Health context stays close to neutral."
    if lineup_model is not None:
        injury_summary = _model_risk_summary(lineup_model, injury_lines, window)
    elif injury_lines:
        injury_summary += " " + " ".join(line.note(strategy_key, window) for line in injury_lines)

    return {
        "available": True,
        "value_delta": value_delta,
        "trade_score": trade_score,
        # Larger side's asset value: the yardstick the verdict ladder scales to.
        "deal_size": trade_value_bands.deal_size_for(
            sum(score_asset_value(a) for a in send_assets), sum(score_asset_value(a) for a in receive_assets)
        ),
        "lineup_model": lineup_model,
        "model_status": engine_status,
        "posture": team_posture,
        "posture_assessment": posture_assessment,
        "posture_note": posture_note,
        "confidence_pct": (lineup_model or {}).get("confidence_pct"),
        "raw_value_delta": raw_value_delta,
        "score_breakdown": build_score_breakdown(
            trade_score=trade_score,
            market=raw_value_delta,
            injury=int(
                sum(line.cost for line in send_injury_lines) - sum(line.cost for line in receive_injury_lines)
            ),
        ),
        "value_adjustments": {
            "injury": injury_value_adjustment,
            "consolidation": consolidation_adjustment,
            "redundancy": redundancy_adjustment,
            "starter_strength": starter_adjustment,
            "lineup_model": (
                {k: v for k, v in lineup_model["components"].items() if k not in {"raw_value_delta", "consolidation"}}
                if lineup_model is not None
                else None
            ),
        },
        "value_adjustment_notes": [
            note
            for note in (
                consolidation_note,
                (
                    f"starter-lineup change {lineup_delta:+,} weighted x"
                    f"{trade_grade.starter_strength_weight(strategy_key):.2f} for this posture ({starter_adjustment:+,})"
                    if starter_adjustment
                    else ""
                ),
            )
            if note
        ],
        "injury_lines": [
            {
                "player_id": line.player_id,
                "name": line.name,
                "side": line.side,
                "status": line.absence.status_label,
                "estimated_weeks_out": line.absence.weeks,
                "season_ending": line.absence.season_ending,
                "basis": line.absence.basis,
                "unconfirmed": line.absence.unconfirmed,
                "estimated_weeks_low": line.absence.weeks_low,
                "estimated_weeks_high": line.absence.weeks_high,
                "listed_value": line.listed_value,
                "healthy_value": line.healthy_value,
                "availability_cost": line.cost,
            }
            for line in injury_lines
        ],
        "season_week": {
            "current_week": window.current_week,
            "remaining_weeks": window.remaining_weeks,
            "effective_weeks": round(window.effective_weeks, 2),
            "in_season": window.in_season,
            "source": window.source,
            "last_week": window.last_week,
            "playoff_start_week": window.playoff_start_week,
            "note": window.describe(),
        },
        "value_verdict": trade_value_verdict(value_delta, trade_value_bands.deal_size_for(
            sum(score_asset_value(a) for a in send_assets), sum(score_asset_value(a) for a in receive_assets)
        )),
        "roster_fit_verdict": roster_fit_verdict,
        "lineup_delta": lineup_delta,
        "lineup_summary": lineup_summary,
        "strategy_fit_label": strategy_fit_label,
        "strategy_summary": strategy_summary,
        "injury_summary": injury_summary,
        "explanation": explanation,
        "component_scores": {
            "value": value_component,
            "lineup": lineup_component,
            "needs": need_component,
            "age": age_component,
            "draft": draft_component,
            "strategy": strategy_component,
            "injury": injury_component,
            "weekly_lineup": weekly_lineup_component,
        },
        "weekly_lineup": {
            key: weekly_impact.get(key)
            for key in ("available", "week", "new_open_slots", "startable_before", "startable_after")
        },
        "lineup_warnings": lineup_warnings,
        "injury_burden_delta": injury_burden_delta,
    }
