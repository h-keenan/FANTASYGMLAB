from typing import Dict, Any, Iterable, List, Mapping, Optional

import numpy as np
import pandas as pd

from modules import age_profile, roster_ownership, runtime_trace, team_stance_model
from modules.rank_tie_metadata import add_rank_tie_metadata
from modules.league_recaps import league_history_window
from modules.record_signal import blend_percentile_with_record, season_progress_fraction
from modules.sleeper import get_league_roster_profiles
from modules.platforms.sleeper import get_sleeper_adapter
from modules.coerce import float_or_default_any

STARTER_SLOTS = {
    "QB": 1,
    "RB": 2,
    "WR": 3,
    "TE": 1,
    "FLEX": 1,
    "WR/RB": 1,
    "REC_FLEX": 0,
    "SUPER_FLEX": 0,
    "K": 0,
}
# start_ineligible_reason for a player whose own NFL game has already kicked
# off but who is not in the real lineup: Sleeper locks him on the bench.
GAME_LOCKED_REASON = "Game started"
BENCH_WEIGHT = 0.18
MAX_BENCH_PLAYERS = 4
# Value-score level (0-10000 scale) of a freely available replacement player.
# A bench body only adds roster value for what he is worth ABOVE this, so ten
# 1,200-value fillers add nothing while one 5,000-value reserve adds real depth.
REPLACEMENT_LEVEL = 1500.0
TEAM_STRATEGY_LABELS = {
    "contender": "Contender",
    "fringe_contender": "Fringe Contender",
    "retool": "Retool",
    "rebuild": "Rebuild",
    "tank": "Tank/Rebuild",
}
TEAM_STRATEGY_MODE_MAP = {
    "contender": "contender",
    "fringe_contender": "competitive",
    "retool": "competitive",
    "rebuild": "rebuild",
    "tank": "rebuild",
}


def normalize_team_strategy(value, default: str = "retool") -> str:
    raw = str(value or "").strip().lower().replace("-", "_").replace(" ", "_")
    aliases = {
        "auto": "",
        "competitive": "retool",
        "middle": "retool",
        "fringe": "fringe_contender",
        "fringe_contender": "fringe_contender",
        "tank_rebuild": "tank",
        "tank/rebuild": "tank",
        "tanking": "tank",
    }
    strategy = aliases.get(raw, raw)
    if strategy in TEAM_STRATEGY_LABELS:
        return strategy
    return default if default in TEAM_STRATEGY_LABELS else "retool"


def team_strategy_label(value) -> str:
    return TEAM_STRATEGY_LABELS.get(normalize_team_strategy(value), "Retool")


def team_strategy_mode(value) -> str:
    return TEAM_STRATEGY_MODE_MAP.get(normalize_team_strategy(value), "competitive")


# modules.rankings fills a missing birth date with age 99.0, and that
# placeholder is persisted into players.db (212 rows in the audited
# snapshot, mostly UDFA rookies). Any age above this is treated as unknown
# when averaging a roster, a trade side, or a team, so one rostered
# placeholder can't add years to a team's average age.
MAX_KNOWN_PLAYER_AGE = 50.0


def known_player_ages(values) -> pd.Series:
    """Numeric ages with missing and placeholder (99) values dropped."""

    ages = pd.to_numeric(pd.Series(values, dtype="object"), errors="coerce")
    return ages[(ages > 0) & (ages <= MAX_KNOWN_PLAYER_AGE)]


def _safe_int(value, default: int = 0) -> int:
    try:
        parsed = int(value)
    except Exception:
        return default
    return parsed


IDP_LINEUP_SLOTS = ("DL", "LB", "DB", "IDP_FLEX")
_IDP_POSITIONS = frozenset({"DL", "LB", "DB"})


def _lineup_slots(lineup_settings: Optional[Dict[str, Any]] = None) -> Dict[str, int]:
    if not lineup_settings:
        return dict(STARTER_SLOTS)

    slots = dict(STARTER_SLOTS)
    slots["SUPER_FLEX"] = max(0, _safe_int(lineup_settings.get("superflex_count"), 0))
    # A SUPER_FLEX-only league has no QB slot: don't invent one (a QB can still
    # fill the SUPER_FLEX slot).
    min_qb = 0 if slots["SUPER_FLEX"] > 0 and _safe_int(lineup_settings.get("qb_count"), 1) <= 0 else 1
    slots["QB"] = max(min_qb, _safe_int(lineup_settings.get("qb_count"), slots["QB"]))
    slots["RB"] = max(0, _safe_int(lineup_settings.get("rb_count"), slots["RB"]))
    slots["WR"] = max(0, _safe_int(lineup_settings.get("wr_count"), slots["WR"]))
    slots["TE"] = max(0, _safe_int(lineup_settings.get("te_count"), slots["TE"]))
    slots["FLEX"] = max(0, _safe_int(lineup_settings.get("regular_flex_count"), _safe_int(lineup_settings.get("flex_count"), slots["FLEX"])))
    slots["WR/RB"] = max(0, _safe_int(lineup_settings.get("wrrb_flex_count"), 0))
    slots["REC_FLEX"] = max(0, _safe_int(lineup_settings.get("rec_flex_count"), 0))
    if str(lineup_settings.get("qb_format") or "") == "2QB":
        slots["QB"] = max(2, slots["QB"])
    elif str(lineup_settings.get("qb_format") or "") == "Superflex":
        slots["SUPER_FLEX"] = max(1, slots["SUPER_FLEX"])
    slots["K"] = max(0, _safe_int(lineup_settings.get("k_count"), slots.get("K", 0)))
    # Team-defense (D/ST) slots exist only when the league lists them.
    def_count = max(0, _safe_int(lineup_settings.get("def_count"), 0))
    if def_count:
        slots["DEF"] = def_count
    # Defensive slots exist only in IDP leagues (settings["idp_slots"]).
    for name, count in (lineup_settings.get("idp_slots") or {}).items():
        if name in IDP_LINEUP_SLOTS:
            slots[name] = max(0, _safe_int(count, 0))
    return slots


def _ruled_out_flags(df: pd.DataFrame) -> List[bool]:
    """Per-row "confirmed unavailable this week" flags for a roster frame.

    Uses modules.injury_status.is_ruled_out (the one injury table) so the
    lineup builder shares the codebase's single injury vocabulary instead of
    re-deriving severity from raw status strings. A frame without the status
    columns — several callers build score-only frames — reads as all
    available, i.e. exactly the pre-existing behaviour.
    """

    from modules.injury_status import is_ruled_out

    n = len(df)
    statuses = df["status"].tolist() if "status" in df.columns else [None] * n
    injuries = df["injury_status"].tolist() if "injury_status" in df.columns else [None] * n

    def _text(value) -> str:
        # A missing cell surfaces as None or NaN; both mean "no status".
        return "" if value is None or (isinstance(value, float) and pd.isna(value)) else str(value)

    return [is_ruled_out(_text(status), _text(injury)) for status, injury in zip(statuses, injuries)]


def _bench_score_limit(lineup_settings: Optional[Dict[str, Any]] = None) -> int:
    if not lineup_settings:
        return MAX_BENCH_PLAYERS
    bench_count = _safe_int(lineup_settings.get("bench_count"), 0)
    taxi_count = _safe_int(lineup_settings.get("taxi_count"), 0)
    ir_count = _safe_int(lineup_settings.get("ir_count"), 0)
    reserve_count = bench_count + taxi_count + ir_count
    if reserve_count <= 0:
        return MAX_BENCH_PLAYERS
    return max(2, min(reserve_count, 10))


def _empty_summary_row(
    league_id: str, roster_id: int, owner_id: str, team_name: str, co_owner_ids: str = ""
) -> Dict[str, Any]:
    return {
        "league_id": league_id,
        "roster_id": roster_id,
        "owner_id": owner_id,
        "co_owner_ids": co_owner_ids,
        "team_name": team_name,
        "owner_name": team_name,
        "avatar_url": "",
        "total_score": 0.0,
        "starter_score": 0.0,
        "bench_score": 0.0,
        "current_roster_score": 0.0,
        "raw_roster_score": 0.0,
        "avg_age": None,
        "qb_score": 0.0,
        "rb_score": 0.0,
        "wr_score": 0.0,
        "te_score": 0.0,
        "mode": "unknown",
        "strategy": "retool",
        "strategy_label": "Retool",
    }


def _league_is_one_season(league: Any) -> bool:
    """True for a redraft league (the one shared rule, modules.league_format_context). Anything undetectable is False."""

    if not isinstance(league, dict) or not league:
        return False
    from modules import league_value_settings
    from modules.league_format_context import one_season_for_settings

    return one_season_for_settings(league_value_settings.detect_league_value_settings_from_payload(league))


def _classify_team_strategy(
    score_percentile: float,
    avg_age,
    age_median,
    *,
    roster_record: Optional[Mapping[str, Any]] = None,
    season_progress: Optional[float] = None,
    one_season: bool = False,
) -> str:
    """Classify a team's roster "posture" from a roster-value percentile
    (`score_percentile`, from `total_score`) blended with the team's REAL
    win-loss record (`roster_record` = Sleeper's own roster `settings` dict,
    `{"wins", "losses", "ties"}`).

    Previously this was pure roster-value: a team with a strong roster on
    paper but a bad real start (e.g. 0-2) still classified as "Contender" --
    the same bug class flagged by coridian_ for draft pick projections
    (fixed in `modules.trade_ideas._pick_team_context`). The blend here
    reuses that fix's exact formula (`modules.record_signal`), weighted by
    how much of the season has actually been played via `season_progress`:
    early on, a couple of results are noisy so roster value still leads;
    late in the season the record carries most of the weight instead.
    """

    try:
        pct = float(score_percentile)
    except Exception:
        pct = 0.5

    pct, _record_weight = blend_percentile_with_record(
        pct,
        roster_record,
        season_progress,
        record_strength_is_high=True,
    )

    age_delta = 0.0
    try:
        if not one_season and pd.notna(avg_age) and pd.notna(age_median):
            age_delta = float(avg_age) - float(age_median)
    except Exception:
        age_delta = 0.0

    if pct >= 0.82:
        return "contender"
    if pct >= 0.62:
        return "retool" if age_delta >= age_profile.TEAM_OLDER_RETOOL_DELTA_YEARS else "fringe_contender"
    if pct >= 0.38:
        return "retool"
    if pct >= 0.18:
        return "tank" if age_delta >= age_profile.TEAM_OLDER_TANK_DELTA_YEARS else "rebuild"
    return "tank"


def _score_starter_weighted_roster(
    df_team: pd.DataFrame,
    score_field: str = "dynasty_score",
    lineup_settings: Optional[Dict[str, Any]] = None,
) -> Dict[str, float]:
    if df_team.empty:
        return {
            "total_score": 0.0,
            "starter_score": 0.0,
            "bench_score": 0.0,
            "raw_roster_score": 0.0,
            "qb_score": 0.0,
            "rb_score": 0.0,
            "wr_score": 0.0,
            "te_score": 0.0,
        }

    df = df_team.copy()
    score_field = score_field if score_field in df.columns else "dynasty_score"
    df[score_field] = pd.to_numeric(df[score_field], errors="coerce").fillna(0)
    df = df.sort_values(score_field, ascending=False).reset_index(drop=True)
    slots = _lineup_slots(lineup_settings)
    used_idx = set()
    starter_idx = []

    # Positions read once into plain Python / numpy: the per-call
    # `df["position"] == pos` and per-row `df.loc[...]` lookups were the
    # dominant CPU cost of a cold Dashboard (pyarrow-backed string column).
    # Same selection, same order, same scores.
    positions = df["position"].tolist()
    position_array = np.array(positions, dtype=object)
    df_index = list(df.index)

    def pick_for_pos(pos: str, limit: int) -> None:
        picked = 0
        for idx, row_pos in zip(df_index, positions):
            if row_pos != pos:
                continue
            if picked >= limit:
                break
            if idx not in used_idx:
                used_idx.add(idx)
                starter_idx.append(idx)
                picked += 1

    pick_for_pos("QB", slots["QB"])
    pick_for_pos("RB", slots["RB"])
    pick_for_pos("WR", slots["WR"])
    pick_for_pos("TE", slots["TE"])
    pick_for_pos("K", slots.get("K", 0))

    # Narrowest flex first (WR/RB, then FLEX, then SUPER_FLEX) — same order
    # as suggest_optimal_lineup's assign_slots.
    for eligible, slot_name in (
        (["RB", "WR"], "WR/RB"),
        (["WR", "TE"], "REC_FLEX"),
        (["RB", "WR", "TE"], "FLEX"),
        (["QB", "RB", "WR", "TE"], "SUPER_FLEX"),
    ):
        candidates = [
            idx
            for idx, row_pos in zip(df_index, positions)
            if row_pos in eligible and idx not in used_idx
        ]
        for idx in candidates[: slots.get(slot_name, 0)]:
            used_idx.add(idx)
            starter_idx.append(idx)

    starter_mask = df.index.isin(starter_idx)
    bench_mask = ~starter_mask
    starter_score = float(df.loc[starter_mask, score_field].sum())
    # Only the best few reserves count (the lineup-relevant bench), so roster
    # headcount cannot buy a score: quality at the top of the bench is what
    # carries over, and everything below the cap is ignored.
    bench_top = df.loc[bench_mask, score_field].nlargest(_bench_score_limit(lineup_settings))
    bench_score = float(bench_top.sum()) * BENCH_WEIGHT
    bench_top_idx = set(bench_top.index)
    # Unweighted roster value = full starters + the capped bench measured above
    # replacement level (not the sum of every rostered player).
    raw_roster_score = starter_score + float((bench_top - REPLACEMENT_LEVEL).clip(lower=0).sum())

    # Room scores: starters in full; only the capped bench, and only its value
    # above replacement level, at BENCH_WEIGHT. Filler depth adds nothing.
    score_values = df[score_field]
    weighted_scores = score_values.where(
        df.index.isin(starter_idx),
        ((score_values - REPLACEMENT_LEVEL).clip(lower=0) * BENCH_WEIGHT).where(
            df.index.isin(list(bench_top_idx)), 0.0
        ),
    )

    def pos_score(pos: str) -> float:
        mask = position_array == pos
        if not mask.any():
            return 0.0
        return float(weighted_scores.loc[mask].sum())

    return {
        "total_score": starter_score + bench_score,
        "starter_score": starter_score,
        "bench_score": bench_score,
        "raw_roster_score": raw_roster_score,
        "qb_score": pos_score("QB"),
        "rb_score": pos_score("RB"),
        "wr_score": pos_score("WR"),
        "te_score": pos_score("TE"),
    }


def _cell_text(value) -> str:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return ""
    return str(value).strip()


def _ineligible_injury_reason(status: str, injury_status: str) -> str:
    """Short label for a ruled-out player: "Out", "IR", "PUP", "Suspended"."""

    for text in (injury_status, status):
        token = text.strip()
        if not token:
            continue
        lowered = token.casefold()
        if lowered == "ir" or "reserve" in lowered:
            return "IR"
        if "pup" in lowered:
            return "PUP"
        if lowered.startswith("sus"):
            return "Suspended"
        if lowered in {"nfi", "na", "dnr"}:
            return token.upper()
        if "out" in lowered:
            return "Out"
    return "Out"


def _weekly_point_or_none(value) -> Optional[float]:
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return None
    if pd.isna(parsed):
        return None
    return parsed


def _value_matched_points(
    df: pd.DataFrame, points: List[Optional[float]], projected_mask: List[bool]
) -> List[Optional[float]]:
    """Points estimate per row. Projected rows keep their projection.

    A row without one (no usable recent production: a deep backup, a
    rookie who hasn't played, a player back from injury) is matched
    conservatively on season value against projected players at his
    position (any position if none): he gets the projection of the
    projected player just below him in season value, so he never outranks
    a projected player he doesn't out-value on the strength of a guess. If
    every projected peer out-values him, he gets the least valuable peer's
    projection scaled down by their value ratio. All ``None`` when nothing
    in the frame is projected."""

    positions = df["position"].tolist()
    values = [max(0.0, float(v)) for v in df["sort_score"].tolist()]
    projected = [i for i, ok in enumerate(projected_mask) if ok]
    if not projected:
        return [None] * len(df)
    estimates: List[Optional[float]] = []
    for i, ok in enumerate(projected_mask):
        if ok:
            estimates.append(float(points[i]))
            continue
        pool = [j for j in projected if positions[j] == positions[i]] or projected
        below = [j for j in pool if values[j] <= values[i]]
        if below:
            match = max(below, key=lambda j: values[j])
            estimates.append(float(points[match]))
        else:
            match = min(pool, key=lambda j: values[j])
            ratio = values[i] / values[match] if values[match] > 0 else 0.0
            estimates.append(float(points[match]) * ratio)
    return estimates


def _listed_backup(df: pd.DataFrame) -> List[bool]:
    """True for a player the team's own depth chart lists behind a starter
    (``depth_chart_order`` >= 2). Missing/unknown order is not a backup."""

    if "depth_chart_order" not in df.columns:
        return [False] * len(df)
    order = pd.to_numeric(df["depth_chart_order"], errors="coerce")
    return [bool(v >= 2) if pd.notna(v) else False for v in order]


def _assign_weekly_lineup(
    df: pd.DataFrame,
    assign_slots,
    value_order: List[int],
    *,
    weekly_points: Mapping[str, Any],
    bye_player_ids: Iterable[Any],
    started_player_ids: Iterable[Any] = (),
    locked_starter_ids: Iterable[Any] = (),
) -> pd.DataFrame:
    """Weekly-mode slot assignment (see suggest_optimal_lineup). ``df`` is
    already value-sorted with a 0..n-1 index, ``sort_score`` and
    ``ruled_out`` attached."""

    bye_ids = {str(pid) for pid in bye_player_ids if pid not in (None, "")}
    started_ids = {str(pid) for pid in started_player_ids if pid not in (None, "")}
    locked_starters = {str(pid) for pid in locked_starter_ids if pid not in (None, "")} & started_ids
    points_by_id = {str(pid): _weekly_point_or_none(pts) for pid, pts in weekly_points.items()}
    n = len(df)
    ids = df["player_id"].astype(str).tolist() if "player_id" in df.columns else [""] * n
    statuses = df["status"].tolist() if "status" in df.columns else [None] * n
    injuries = df["injury_status"].tolist() if "injury_status" in df.columns else [None] * n
    ruled_out = df["ruled_out"].tolist()

    on_bye = [pid in bye_ids for pid in ids]
    # Sleeper locks a player the moment his own game kicks off: a started
    # player already in the lineup cannot be benched, and a started player
    # on the bench cannot be started. Suggesting either is impossible advice.
    locked_in = [ids[i] in locked_starters and not on_bye[i] for i in range(n)]
    game_locked = [ids[i] in started_ids and not on_bye[i] for i in range(n)]
    reasons: List[Optional[str]] = []
    for i in range(n):
        if on_bye[i]:
            reasons.append("Bye")
        elif locked_in[i]:
            reasons.append(None)
        elif game_locked[i]:
            reasons.append(GAME_LOCKED_REASON)
        elif ruled_out[i]:
            reasons.append(_ineligible_injury_reason(_cell_text(statuses[i]), _cell_text(injuries[i])))
        else:
            reasons.append(None)

    points = [points_by_id.get(pid) for pid in ids]
    projected_mask = [points[i] is not None and not on_bye[i] for i in range(n)]
    estimates = _value_matched_points(df, points, projected_mask)
    has_projection = any(projected_mask)
    # A defender must never borrow an offensive player's projection: he has
    # no points estimate, is ordered by his own model value, and only ever
    # competes with other defenders (IDP slots admit nothing else).
    idp_rows = [str(pos).upper() in _IDP_POSITIONS for pos in df["position"].tolist()]
    # Team defenses likewise have no points estimate (no invented projection).
    def_rows = [str(pos).upper() == "DEF" for pos in df["position"].tolist()]
    for i in range(n):
        if idp_rows[i] or def_rows[i]:
            estimates[i] = None

    if has_projection:
        df["lineup_points"] = [None if on_bye[i] else estimates[i] for i in range(n)]
        df["lineup_points_basis"] = [
            None
            if on_bye[i]
            else (
                None
                if def_rows[i]
                else ("value" if idp_rows[i] else ("projection" if projected_mask[i] else "value_estimate"))
            )
            for i in range(n)
        ]
        eligible = [i for i in range(n) if reasons[i] is None]
        # Stable on value order, so equal projections keep season value as
        # the tiebreak. Locked-in starters are placed first: they keep their
        # slots no matter what this week's projections say.
        sort_scores = df["sort_score"].tolist()
        listed_backup = _listed_backup(df)
        unprojected_backup = [
            listed_backup[i] and not projected_mask[i] and not (idp_rows[i] or def_rows[i]) for i in range(n)
        ]
        selection_order = sorted(
            eligible,
            key=lambda i: (
                not locked_in[i],
                # An unprojected depth-chart backup is a value-matched guess,
                # not a forecast (coridian_, 2026-11-07: "suggested lineup
                # wants me to start someone with no projection" - a backup QB
                # with a dynasty-value estimate beat projected players). He
                # only starts when no projected player can fill the slot. A
                # player with no depth listing (e.g. back from injury) keeps
                # the value-matched estimate.
                unprojected_backup[i],
                -float(sort_scores[i] if (idp_rows[i] or def_rows[i]) else estimates[i]),
            ),
        )
    else:
        df["lineup_points"] = None
        df["lineup_points_basis"] = [None if on_bye[i] else "value" for i in range(n)]
        selection_order = sorted(
            (i for i in value_order if reasons[i] is None), key=lambda i: not locked_in[i]
        )

    assigned = assign_slots(selection_order)
    # Who the bye/injury actually cost a starting spot: he'd have started
    # on season value alone.
    value_assigned = assign_slots(value_order)

    df["on_bye"] = on_bye
    df["game_locked"] = game_locked
    df["start_ineligible_reason"] = reasons
    df["slot"] = [assigned.get(i, "BENCH") for i in range(n)]
    df["displaced_by_injury"] = [
        bool(ruled_out[i]) and not on_bye[i] and not locked_in[i] and i in value_assigned and i not in assigned
        for i in range(n)
    ]
    df["displaced_by_bye"] = [on_bye[i] and i in value_assigned for i in range(n)]
    df["suggested_starter"] = df["slot"] != "BENCH"
    return df


def lineup_open_slots(
    lineup_df: pd.DataFrame, lineup_settings: Optional[Dict[str, Any]] = None
) -> List[str]:
    """Starting slots ``suggest_optimal_lineup`` could not fill. Weekly mode
    leaves a slot open rather than start a bye or ruled-out player."""

    slots = _lineup_slots(lineup_settings)
    filled: Dict[str, int] = {}
    if not lineup_df.empty and "slot" in lineup_df.columns:
        for slot in lineup_df["slot"].tolist():
            filled[str(slot)] = filled.get(str(slot), 0) + 1
    open_slots: List[str] = []
    for slot_name in ("QB", "RB", "WR", "TE", "K", "DEF", "WR/RB", "REC_FLEX", "FLEX", "SUPER_FLEX", *IDP_LINEUP_SLOTS):
        missing = int(slots.get(slot_name, 0) or 0) - filled.get(slot_name, 0)
        open_slots.extend([slot_name] * max(0, missing))
    return open_slots


@runtime_trace.traced("suggest_optimal_lineup", phase="lineup_generation")
def suggest_optimal_lineup(
    df_team: pd.DataFrame,
    lineup_settings: Optional[Dict[str, Any]] = None,
    *,
    score_field: Optional[str] = None,
    weekly_points: Optional[Mapping[str, Any]] = None,
    bye_player_ids: Optional[Iterable[Any]] = None,
    started_player_ids: Optional[Iterable[Any]] = None,
    locked_starter_ids: Optional[Iterable[Any]] = None,
) -> pd.DataFrame:
    """Best lineup for a roster frame.

    Default (season) mode ranks by season value: the structural "who are
    this roster's starters" answer that team strength, needs and trade
    logic rely on. A ruled-out player sinks below every available one but
    can still fill a slot nothing else can.

    Weekly mode, enabled by passing ``weekly_points`` and/or
    ``bye_player_ids``, answers "who should start THIS week". A player on
    bye or ruled out (Out/IR/PUP/Suspended, per
    ``modules.rankings.is_ruled_out``) is never slotted: his slot stays
    open (see ``lineup_open_slots``) and he carries
    ``start_ineligible_reason``. Starters rank by this week's projected
    points (``weekly_points``: player_id -> points). A player without a
    usable projection gets a conservative value-matched estimate (see
    ``_value_matched_points``) so everyone is compared on one points
    scale. With no projections at all the order falls back to season
    value.
    """

    weekly_mode = weekly_points is not None or bye_player_ids is not None
    if df_team.empty:
        out = df_team.assign(
            slot="BENCH", suggested_starter=False, ruled_out=False, displaced_by_injury=False
        )
        if weekly_mode:
            out = out.assign(
                on_bye=False,
                start_ineligible_reason=None,
                displaced_by_bye=False,
                game_locked=False,
                lineup_points=None,
                lineup_points_basis=None,
            )
        return out

    df = df_team.copy()
    resolved_field = str(score_field or "").strip()
    if not resolved_field or resolved_field not in df.columns:
        if "value_score" in df.columns:
            resolved_field = "value_score"
        elif "dynasty_score" in df.columns:
            resolved_field = "dynasty_score"
        else:
            resolved_field = ""
    if resolved_field:
        df["sort_score"] = pd.to_numeric(df[resolved_field], errors="coerce").fillna(0)
    else:
        df["sort_score"] = 0
    df = df.sort_values("sort_score", ascending=False).reset_index(drop=True)
    # Real bug (coridian_, 2026-10-17, screenshots showing Ashton Jeanty/
    # Marvin Harrison/Parker Washington/Cam Skattebo each filling TWO
    # lineup slots): `assign_slots` below tracks uniqueness by row INDEX,
    # not by player_id, so if the incoming frame ever has the same
    # player_id on two separate rows (upstream data duplication — not yet
    # root-caused), each row gets independently assigned to its own slot
    # and the same player appears twice. Deduping here, at the one shared
    # engine every roster/lineup surface calls, is a guaranteed guard
    # regardless of where the upstream duplicate came from. Kept row is
    # the highest-`sort_score` one (sorted above), so this can't silently
    # downgrade which copy of the player's data gets used.
    if "player_id" in df.columns:
        df = df.drop_duplicates(subset="player_id", keep="first").reset_index(drop=True)
    df["ruled_out"] = _ruled_out_flags(df)

    slots = _lineup_slots(lineup_settings)
    positions = df["position"].tolist()

    def assign_slots(order: List[int]) -> Dict[int, str]:
        """Fill every slot from `order`, best-first. Pure function of the order."""

        used_idx: set = set()
        assigned: Dict[int, str] = {}

        def take(eligible: List[str], slot_name: str, limit: int) -> None:
            taken = 0
            for i in order:
                if taken >= limit:
                    break
                if i in used_idx or positions[i] not in eligible:
                    continue
                used_idx.add(i)
                assigned[i] = slot_name
                taken += 1

        take(["QB"], "QB", slots["QB"])
        take(["RB"], "RB", slots["RB"])
        take(["WR"], "WR", slots["WR"])
        take(["TE"], "TE", slots["TE"])
        take(["K"], "K", slots["K"])
        take(["DEF"], "DEF", slots.get("DEF", 0))
        # Narrowest flex first: WR/RB ⊂ FLEX ⊂ SUPER_FLEX. Filling FLEX
        # before WR/RB let FLEX take the best RB/WR and left WR/RB a worse
        # player while a better TE sat on the bench.
        take(["RB", "WR"], "WR/RB", slots["WR/RB"])
        take(["WR", "TE"], "REC_FLEX", slots.get("REC_FLEX", 0))
        take(["RB", "WR", "TE"], "FLEX", slots["FLEX"])
        take(["QB", "RB", "WR", "TE"], "SUPER_FLEX", slots.get("SUPER_FLEX", 0))
        # Defenders (IDP leagues only; limits are 0 otherwise). Dedicated
        # slots first, then the flex takes the best of what is left.
        for idp_slot in ("DL", "LB", "DB"):
            take([idp_slot], idp_slot, slots.get(idp_slot, 0))
        take(["DL", "LB", "DB"], "IDP_FLEX", slots.get("IDP_FLEX", 0))
        return assigned

    value_order = df.index.tolist()  # already season-value descending
    ruled_out = df["ruled_out"].tolist()

    if weekly_mode:
        return _assign_weekly_lineup(
            df,
            assign_slots,
            value_order,
            weekly_points=weekly_points or {},
            bye_player_ids=bye_player_ids or (),
            started_player_ids=started_player_ids or (),
            locked_starter_ids=locked_starter_ids or (),
        )

    if any(ruled_out):
        # Fill order, not row order: players confirmed unavailable this week
        # sink below every available player, so any healthy alternative at the
        # same position wins the slot first. A ruled-out player is only ever
        # slotted when nothing else can fill that slot at all — the lineup
        # stays complete, and his row says `ruled_out` so the surface can flag
        # him instead of presenting a clean start. Season value still decides
        # everything within each group: this is an availability gate, not a
        # re-ranking.
        selection_order = df.sort_values(
            ["ruled_out", "sort_score"], ascending=[True, False], kind="stable"
        ).index.tolist()
        assigned = assign_slots(selection_order)
        # Who the injury actually cost a starting spot: he would have started
        # on value alone. Injury/health summaries count these as injured
        # starters — routing around a ruled-out player must not make the
        # roster read as healthier than it is.
        value_assigned = assign_slots(value_order)
        displaced = [
            bool(ruled_out[i]) and i in value_assigned and i not in assigned
            for i in df.index
        ]
    else:
        # Healthy roster: identical to the pre-availability behaviour, and no
        # second pass (this runs once per roster per lineup call).
        assigned = assign_slots(value_order)
        displaced = [False] * len(df)

    df["slot"] = [assigned.get(i, "BENCH") for i in df.index]
    df["displaced_by_injury"] = displaced
    df["suggested_starter"] = df["slot"] != "BENCH"
    return df


@runtime_trace.traced("build_league_summary", phase="league_summary")
def build_league_summary(
    df_players: pd.DataFrame,
    league_id: str,
    score_field: str = "dynasty_score",
    current_score_field: str = "value_score",
    lineup_settings: Optional[Dict[str, Any]] = None,
    adapter=None,
) -> pd.DataFrame:
    """
    Build a per-team summary for a Sleeper league.
    """
    df_players = df_players.copy()
    if "player_id" in df_players.columns:
        df_players["player_id"] = df_players["player_id"].astype(str)

    platform_adapter = adapter or get_sleeper_adapter()
    rosters = platform_adapter.get_rosters(league_id)
    users = platform_adapter.get_users(league_id)

    if not rosters or not users:
        return pd.DataFrame()

    # Real win-loss record per roster + how much of the regular season has
    # been played -- both already present on the `league`/`rosters` payloads
    # fetched above -- fed into _classify_team_strategy so a team's actual
    # standing (not just roster talent) moves its posture classification.
    # Same signal, same shared helper (modules.record_signal) as
    # trade_ideas._pick_team_context's fix for this exact bug class.
    try:
        league = platform_adapter.get_league(league_id)
    except Exception:
        league = {}
    season_progress = season_progress_fraction(league)
    roster_settings_by_id: Dict[Any, Any] = {
        r.get("roster_id"): r.get("settings")
        for r in rosters
        if r.get("roster_id") is not None and isinstance(r.get("settings"), dict)
    }

    user_map: Dict[str, str] = {}
    for u in users:
        name = u.get("display_name") or u.get("username") or "Unknown"
        user_map[u.get("user_id")] = name
    roster_profiles = get_league_roster_profiles(league_id)

    rows: List[Dict[str, Any]] = []
    players_by_id = df_players.set_index("player_id")

    # First pass: build rows with a starter-weighted total score and raw depth.
    for r in rosters:
        roster_id = r.get("roster_id")
        owner_id = r.get("owner_id")
        co_owner_ids = ",".join(roster_ownership.co_owner_ids(r))
        profile = roster_profiles.get(str(roster_id), {})
        team_name = profile.get("team_name") or user_map.get(owner_id, f"Team {roster_id}")
        owner_name = profile.get("owner_name") or user_map.get(owner_id, f"Team {roster_id}")
        avatar_url = profile.get("avatar_url", "")

        player_ids = r.get("players") or []
        if not isinstance(player_ids, list):
            player_ids = []
        player_ids = [str(pid) for pid in player_ids]

        if not player_ids:
            rows.append(_empty_summary_row(league_id, roster_id, owner_id, team_name, co_owner_ids))
            continue

        df_team = players_by_id.loc[
            players_by_id.index.isin(player_ids)
        ].copy()

        if df_team.empty:
            rows.append(_empty_summary_row(league_id, roster_id, owner_id, team_name, co_owner_ids))
            continue

        current_scores = _score_starter_weighted_roster(df_team, current_score_field, lineup_settings)
        # When the two score fields are the same column (e.g. GET
        # .../my-team-needs in services/mobile_api_service.py always
        # passes current_score_field=score_field, and any lens whose
        # score_field is "value_score" -- today only "Non-Dynasty" -- makes
        # every OTHER caller's current_score_field default collide with it
        # too), this would otherwise re-run the identical sort/starter-pick/
        # weighting pass over the same roster a second time for a
        # byte-for-byte identical result. Reuse it instead -- this is a
        # per-roster cost paid for every roster in the league, on every
        # call, so it compounds across a whole league's worth of rosters
        # each time.
        long_term_scores = (
            current_scores
            if score_field == current_score_field
            else _score_starter_weighted_roster(df_team, score_field, lineup_settings)
        )
        team_ages = known_player_ages(df_team["age"].tolist())
        avg_age = float(team_ages.mean()) if not team_ages.empty else None

        rows.append(
            {
                "league_id": league_id,
                "roster_id": roster_id,
                "owner_id": owner_id,
                "co_owner_ids": co_owner_ids,
                "team_name": team_name,
                "owner_name": owner_name,
                "avatar_url": avatar_url,
                "total_score": current_scores["total_score"],
                "starter_score": current_scores["starter_score"],
                "bench_score": current_scores["bench_score"],
                "current_roster_score": current_scores["raw_roster_score"],
                "raw_roster_score": long_term_scores["raw_roster_score"],
                "avg_age": avg_age,
                "qb_score": current_scores["qb_score"],
                "rb_score": current_scores["rb_score"],
                "wr_score": current_scores["wr_score"],
                "te_score": current_scores["te_score"],
                "mode": "unknown",  # filled later
                "strategy": "retool",
                "strategy_label": "Retool",
            }
        )

    df_summary = pd.DataFrame.from_records(rows)

    if df_summary.empty:
        return df_summary

    one_season = _league_is_one_season(league)
    # Second pass: classify strategy using score percentile with age as a tie-breaker.
    score_percentiles = df_summary["total_score"].rank(pct=True, method="average")
    age_median = df_summary["avg_age"].median(skipna=True)

    modes = []
    strategies = []
    strategy_labels = []
    for idx, row in df_summary.iterrows():
        strategy = _classify_team_strategy(
            float(score_percentiles.loc[idx]),
            row.get("avg_age"),
            age_median,
            roster_record=roster_settings_by_id.get(row.get("roster_id")),
            season_progress=season_progress,
            one_season=one_season,
        )
        strategies.append(strategy)
        strategy_labels.append(team_strategy_label(strategy))
        modes.append(team_strategy_mode(strategy))

    df_summary["mode"] = modes
    if one_season:
        df_summary["one_season"] = True  # read by refine_team_directions; absent (so no new column) for dynasty and keeper
    df_summary["strategy"] = strategies
    df_summary["strategy_label"] = strategy_labels
    df_summary = _attach_season_state(df_summary, league, roster_settings_by_id)

    df_summary = _assign_team_rankings(df_summary)
    return df_summary


SEASON_STATE_DEFAULTS: Dict[str, Any] = {
    "season_phase": team_stance_model.PHASE_OFFSEASON,
    "season_weight": 0.0,
    "season_state": 0.5,
    "season_reach": 0.5,
    "season_record": "",
    "season_points_rank": 0,
    "season_games": 0,
}


def _attach_season_state(
    df_summary: pd.DataFrame, league: Optional[Mapping[str, Any]], records: Mapping[Any, Any]
) -> pd.DataFrame:
    """Per-roster current-season state (record, points, playoff reach) and the calendar weight the stance gives it.

    Fails open: no records or an unreadable league leaves the columns neutral (weight 0), so the stance falls back to
    the roster-only reading exactly as before."""

    out = df_summary.copy()
    for column, default in SEASON_STATE_DEFAULTS.items():
        out[column] = default
    try:
        recs = {str(k): v for k, v in records.items() if isinstance(v, Mapping)}
        if not recs:
            return out
        played = sorted(sum(float(v.get(x) or 0) for x in ("wins", "losses", "ties")) for v in recs.values())
        median_played = played[len(played) // 2]
        phase = team_stance_model.season_phase(league, games_played=int(median_played))
        _leg, regular_end, _hist = league_history_window(league)
        settings = (league or {}).get("settings") if isinstance((league or {}).get("settings"), Mapping) else {}
        playoff_teams = int(float(settings.get("playoff_teams") or 0)) or max(2, round(len(recs) * 0.5))
        games_left = 0.0 if phase == team_stance_model.PHASE_PLAYOFFS else max(0.0, float(regular_end) - median_played)
        states = team_stance_model.competitive_states(recs, playoff_teams=playoff_teams, games_left=games_left)
        weight = team_stance_model.calendar_weight(phase, median_played, games_left)
        for idx, row in out.iterrows():
            rid = str(row.get("roster_id"))
            st = states.get(rid)
            if st is None:
                continue
            rec = recs.get(rid) or {}
            ties = int(float(rec.get("ties") or 0))
            out.at[idx, "season_phase"] = phase
            out.at[idx, "season_weight"] = weight
            out.at[idx, "season_state"] = st["state"]
            out.at[idx, "season_reach"] = st["reach"]
            out.at[idx, "season_points_rank"] = st["points_rank"]
            out.at[idx, "season_games"] = st["games"]
            out.at[idx, "season_record"] = (
                f"{int(float(rec.get('wins') or 0))}-{int(float(rec.get('losses') or 0))}" + (f"-{ties}" if ties else "")
            )
    except Exception:
        for column, default in SEASON_STATE_DEFAULTS.items():
            out[column] = default
    return out


def _assign_team_rankings(df_summary: pd.DataFrame) -> pd.DataFrame:
    if df_summary.empty:
        return df_summary

    df_summary = df_summary.copy()
    df_summary["rank"] = (
        df_summary["total_score"]
        .rank(method="dense", ascending=False)
        .astype(int)
    )
    df_summary = add_rank_tie_metadata(df_summary, ["rank"])
    if len(df_summary) > 1:
        max_rank = int(df_summary["rank"].max())
        df_summary["percentile"] = (
            ((max_rank - df_summary["rank"]) / max_rank) * 100
        ).round(1)
    else:
        df_summary["percentile"] = 100.0

    return df_summary


@runtime_trace.traced("get_team_vs_league", phase="league_summary")
def get_team_vs_league(
    df_summary: pd.DataFrame, my_roster_id: int
) -> Optional[Dict[str, Any]]:
    if df_summary.empty:
        return None

    roster_ids = pd.to_numeric(df_summary["roster_id"], errors="coerce")
    target_roster_id = pd.to_numeric(pd.Series([my_roster_id]), errors="coerce").iloc[0]
    if pd.notna(target_roster_id):
        team_row = df_summary[roster_ids == target_roster_id]
    else:
        team_row = df_summary[df_summary["roster_id"].astype(str) == str(my_roster_id)]
    if team_row.empty:
        return None

    t = team_row.iloc[0]

    league_score_mean = float(df_summary["total_score"].mean())
    raw_league_age_mean = df_summary["avg_age"].mean(skipna=True)
    league_age_mean = (
        float(raw_league_age_mean) if pd.notna(raw_league_age_mean) else None
    )
    raw_avg_age = t["avg_age"]

    metrics: Dict[str, Any] = {
        "total_score": float(t["total_score"]),
        "avg_age": float(raw_avg_age) if pd.notna(raw_avg_age) else None,
        "league_score_mean": league_score_mean,
        "league_age_mean": league_age_mean,
        "mode": t["mode"],
        "strategy": normalize_team_strategy(t.get("strategy", t["mode"])),
        "strategy_label": t.get(
            "strategy_label",
            team_strategy_label(t.get("strategy", t["mode"])),
        ),
    }

    for field, default in {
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
        "injury_impact_flag": "Health Status Uncertain",
        "injury_data_quality": "uncertain",
        "injury_data_note": "Injury data quality could not be confirmed.",
        "health_flag": "Stable",
        "key_injuries_summary": "",
        "top_injury_impact_summary": "",
        "top_injury_impact_players": [],
        "top_heavy_ratio": 0.0,
        "archetype": "",
        "archetype_label": "",
        "archetype_explanation": "",
        "archetype_strengths": [],
        "archetype_risks": [],
        "archetype_recommendations": [],
        "starter_rank": None,
        "bench_rank": None,
        "roster_value_rank": None,
        "age_rank": None,
        "draft_capital_rank": None,
    }.items():
        if field not in t.index:
            metrics[field] = default
            continue
        value = t.get(field)
        if isinstance(value, list):
            metrics[field] = value
            continue
        if pd.isna(value):
            metrics[field] = default
        else:
            metrics[field] = value

    return metrics


def _normalized_rank_strength(series: pd.Series, ascending: bool = False) -> pd.Series:
    numeric = pd.to_numeric(series, errors="coerce")
    if numeric.empty:
        return pd.Series(dtype="float64")

    valid = numeric.notna()
    if not valid.any():
        return pd.Series(0.5, index=numeric.index, dtype="float64")

    ranked = numeric[valid].rank(method="dense", ascending=ascending)
    max_rank = float(ranked.max() or 1.0)
    if max_rank <= 1:
        strengths = pd.Series(1.0, index=ranked.index, dtype="float64")
    else:
        strengths = ((max_rank - ranked) / (max_rank - 1.0)).clip(lower=0.0, upper=1.0)

    result = pd.Series(0.5, index=numeric.index, dtype="float64")
    result.loc[valid] = strengths
    return result


def _rank_strength(
    df: pd.DataFrame,
    rank_col: str,
    raw_col: str,
    *,
    raw_ascending: bool = False,
) -> pd.Series:
    if rank_col in df.columns:
        # League rank columns are created with 1 = best / strongest, so lower
        # numeric ranks should map to stronger normalized signals.
        return _normalized_rank_strength(df[rank_col], ascending=True)
    if raw_col in df.columns:
        return _normalized_rank_strength(df[raw_col], ascending=raw_ascending)
    return pd.Series(0.5, index=df.index, dtype="float64")


# One-season (redraft) wording for the archetypes a one-season league can land in. No picks, youth, title windows or
# future flexibility: this season's lineup, depth, bye weeks and injuries only. Dynasty and keeper keep the profiles below.
_ONE_SEASON_PROFILES: dict[str, dict] = {
    "Juggernaut": {
        "explanation": "This roster has the cleanest mix of weekly lineup punch and depth in the league.",
        "strengths": [
            "Top-tier starter strength drives weekly ceilings.",
            "Depth is strong enough to absorb normal injuries.",
            "The lineup is already good enough to win the league without a big move.",
        ],
        "risks": [
            "A top-heavy roster can still feel thin if several starters go down.",
            "Other managers will ask a lot for your best players.",
        ],
        "recommendations": [
            "Protect starter depth before making luxury upgrades.",
            "Only trade for difference-making weekly starters.",
        ],
    },
    "Win-Now": {
        "explanation": "This team is built to score as many points as it can this season.",
        "strengths": [
            "The starting lineup is strong enough to justify weekly upgrades.",
            "Current power is ahead of the rest of the roster.",
        ],
        "risks": [
            "Depth losses hit harder if a few starters get hurt.",
            "A thin bench leaves little cover for bye weeks.",
        ],
        "recommendations": [
            "Spend on weekly starter upgrades, not bench pieces.",
            "Plan bye-week cover before the trade deadline.",
        ],
    },
    "Balanced Contender": {
        "explanation": "This contender has solid starters and enough depth to buy, hold or adjust.",
        "strengths": [
            "Starters, bench depth and health are reasonably aligned.",
            "The roster can handle a bye week or an injury without a scramble.",
        ],
        "risks": [
            "Without one elite edge, the team can drift into the playoff middle.",
            "Depth that never becomes a starter upgrade does not win weeks.",
        ],
        "recommendations": [
            "Turn surplus depth into one cleaner weekly advantage.",
            "Check your playoff-week byes and matchups now.",
        ],
    },
    "Retool Candidate": {
        "explanation": "This team sits in the middle and needs a clearer plan for the rest of the season.",
        "strengths": [
            "There is enough roster value to move in either direction.",
            "The team can still make the playoffs with a few good moves.",
        ],
        "risks": [
            "Standing still can leave the team stuck in the middle.",
            "Short-term patches can hide a bigger weak spot.",
        ],
        "recommendations": [
            "Decide whether to buy starter points now or sell depth for a starter.",
            "Use your weakest position room to guide your next trade.",
        ],
    },
    "Asset Consolidator": {
        "explanation": "This roster has more depth than starting-lineup edge, so it can trade depth for a better starter.",
        "strengths": [
            "The bench is stronger than the weekly lineup edge.",
            "Depth creates several trade paths.",
        ],
        "risks": [
            "Too much value is sitting on the bench instead of in the lineup.",
            "Holding every extra piece leaves the lineup short on Sundays.",
        ],
        "recommendations": [
            "Package depth into one better starter.",
            "Trade from surplus instead of chipping away at core positions.",
        ],
    },
    "One Move Away": {
        "explanation": "The starting core is close enough that one targeted move could change the season.",
        "strengths": [
            "The top of the roster already looks competitive.",
            "A focused trade can move this team from the middle into the race.",
        ],
        "risks": [
            "Thin depth or one weak room can still cap weekly points.",
            "Overpaying for the wrong upgrade can leave the roster stuck.",
        ],
        "recommendations": [
            "Target the clearest lineup weakness instead of buying general depth.",
            "Use two-for-one offers where the outgoing value is mostly bench.",
        ],
    },
    "Productive Struggle": {
        "explanation": "This team is behind in the race but still has enough lineup punch to win weeks.",
        "strengths": [
            "There is enough current value to make a useful trade.",
            "The lineup can still win matchups while you decide.",
        ],
        "risks": [
            "A few wins can make the team look closer to the race than it is.",
            "Holding productive veterans too long can waste their trade value.",
        ],
        "recommendations": [
            "Check your playoff odds before you buy or sell.",
            "Move players who will not help you win this season for ones who will.",
        ],
    },
    "Full Rebuild": {
        "explanation": "This roster is well off the pace this season, so lineup fixes cost more than they return.",
        "strengths": [
            "Few of your starters are hard to replace from the waiver wire.",
            "There is little reason to spend value on marginal lineup help.",
        ],
        "risks": [
            "Weak current power makes it hard to catch the playoff line.",
            "Waiting too long leaves less time to climb back into the race.",
        ],
        "recommendations": [
            "Check your playoff odds before making a move.",
            "Use waivers for starters and keep your trades value-neutral.",
        ],
    },
}
# A franchise-building archetype has no meaning in a one-season league: the closest season-only label stands in for it.
_ONE_SEASON_ARCHETYPE = {
    "Aging Contender": "Win-Now",
    "Young Competitive Team": "Balanced Contender",
    "Pick Hoarder": "Productive Struggle",
    "Youth Movement": "Productive Struggle",
}


def _archetype_cutoffs(league_size: int) -> dict:
    league_size = max(int(league_size or 0), 1)
    top_cut = max(2, int(round(league_size * 0.33)))
    young_cut = max(2, int(round(league_size * 0.33)))
    bottom_cut = max(top_cut + 1, int(round(league_size * 0.67)))
    return {
        "top": top_cut,
        "young": young_cut,
        "old": bottom_cut,
        "bottom": bottom_cut,
    }


def _archetype_profile(archetype: str, row: pd.Series, cutoffs: dict, one_season: bool = False) -> dict:
    power_rank = _safe_int(row.get("power_rank"), 99)
    franchise_rank = _safe_int(row.get("franchise_rank"), 99)
    draft_rank = _safe_int(row.get("draft_capital_rank"), 99)
    bench_rank = _safe_int(row.get("bench_rank"), 99)
    injury_burden = float_or_default_any(row.get("injury_burden"), 0.0)
    injured_starters = _safe_int(row.get("injured_starters"), 0)
    health_flag = str(row.get("health_flag") or "Stable")
    top_heavy_ratio = float_or_default_any(row.get("top_heavy_ratio"), 0.0)
    impact_tier_starters = _safe_int(row.get("impact_tier_starters"), 0)
    elite_tier_count = _safe_int(row.get("elite_tier_count"), 0)

    profiles = {
        "Juggernaut": {
            "explanation": "This roster has the cleanest mix of weekly lineup punch and depth in the league.",
            "strengths": [
                "Top-tier starter strength drives weekly ceilings.",
                "Depth profile is strong enough to absorb normal injuries.",
                "The current title window is already open without forcing a rebuild tradeoff.",
            ],
            "risks": [
                "League attention and trade-tax pressure will be high.",
                "A top-heavy roster can still feel thinner than it looks if multiple starters go down.",
            ],
            "recommendations": [
                "Protect starter depth before making luxury upgrades.",
                "Only spend premium picks for difference-making weekly starters.",
            ],
        },
        "Win-Now": {
            "explanation": "This team is built to maximize current weekly points more than long-term flexibility.",
            "strengths": [
                "Current power is stronger than the long-term asset base.",
                "The starting lineup is already good enough to justify aggressive weekly upgrades.",
            ],
            "risks": [
                "Future flexibility is thinner if the current season stalls.",
                "Depth losses can hit harder once premium picks are gone.",
            ],
            "recommendations": [
                "Spend selectively on weekly starter upgrades, not on luxury bench pieces.",
                "Avoid emptying the last meaningful future assets for marginal gains.",
            ],
        },
        "Aging Contender": {
            "explanation": "The current window is real, but the roster is older and needs careful value timing.",
            "strengths": [
                "Veteran production still supports a contender profile right now.",
                "The roster can push for points without another full build-up cycle.",
            ],
            "risks": [
                "Age-related value cliffs can arrive quickly.",
                "A thin draft cupboard makes it harder to reload on the fly.",
            ],
            "recommendations": [
                "Shop non-core veterans before their market turns.",
                "Prioritize younger return pieces when value is otherwise equal.",
            ],
        },
        "Balanced Contender": {
            "explanation": "This contender has enough current strength and enough future insulation to stay flexible.",
            "strengths": [
                "Current power, bench depth, and franchise value are reasonably aligned.",
                "The roster can buy, hold, or pivot without forcing one extreme path.",
            ],
            "risks": [
                "Without one elite edge, the team can drift into the playoff middle.",
                "Depth can get overvalued if it never converts into a real starter upgrade.",
            ],
            "recommendations": [
                "Turn surplus depth into one cleaner weekly advantage.",
                "Protect enough future capital to avoid a hard aging curve later.",
            ],
        },
        "Retool Candidate": {
            "explanation": "This team sits in the middle and needs a cleaner direction instead of more neutral moves.",
            "strengths": [
                "There is enough roster value here to move in either direction.",
                "The team is not forced into a tear-down unless value dictates it.",
            ],
            "risks": [
                "Standing still can trap the roster in the competitive middle.",
                "Short-term patches can hide the need for a bigger structural decision.",
            ],
            "recommendations": [
                "Decide whether to buy current starter points or recycle value into younger pieces.",
                "Use weak position rooms to guide the next trade cycle.",
            ],
        },
        "Asset Consolidator": {
            "explanation": "This roster has enough depth or future value to package into stronger, cleaner starters.",
            "strengths": [
                "The asset base is broader than the weekly lineup edge.",
                "Depth and draft flexibility create multiple trade paths.",
            ],
            "risks": [
                "Too much value may be living on the bench instead of in the starting lineup.",
                "Holding every extra piece can leave the roster underpowered on Sundays.",
            ],
            "recommendations": [
                "Package depth plus picks into one better starter.",
                "Trade from surplus instead of chipping away at core positions.",
            ],
        },
        "Young Competitive Team": {
            "explanation": "This roster is already competitive while still leaning young enough to build forward.",
            "strengths": [
                "Youth and franchise value give the team a wider runway than most middle-tier rosters.",
                "The current roster can still justify targeted weekly upgrades.",
            ],
            "risks": [
                "It is easy to buy too early and shorten the long-term advantage.",
                "A young roster can still be one position short of real contention.",
            ],
            "recommendations": [
                "Buy veterans only when the cost is depth rather than core future pieces.",
                "Keep building around long-term starters instead of chasing every weekly patch.",
            ],
        },
        "One Move Away": {
            "explanation": "The starting core is close enough that one targeted move could change the season outlook.",
            "strengths": [
                "The top of the roster already looks competitive.",
                "A focused trade can move this team from the middle into the real race.",
            ],
            "risks": [
                "Thin depth or one weak room can still cap weekly upside.",
                "Overpaying for the wrong upgrade can leave the roster stuck in place.",
            ],
            "recommendations": [
                "Target the clearest lineup weakness instead of buying general depth.",
                "Use two-for-one offers where the outgoing value is mostly bench or extra picks.",
            ],
        },
        "Productive Struggle": {
            "explanation": "This team is rebuilding, but it still has enough current lineup punch to avoid a total crater.",
            "strengths": [
                "There is enough present value here to create useful trade liquidity.",
                "The roster can keep some weekly credibility while shifting toward the future.",
            ],
            "risks": [
                "Short-term competence can create false-buy signals.",
                "Holding productive veterans too long can waste peak market value.",
            ],
            "recommendations": [
                "Sell productive pieces into future value when the return includes youth or picks.",
                "Do not let a few weekly wins distract from the larger rebuild path.",
            ],
        },
        "Youth Movement": {
            "explanation": "The defining edge here is a young roster that should gain value if the build stays disciplined.",
            "strengths": [
                "Age profile gives the roster time to compound value.",
                "The future core is more important than short-term weekly scoring.",
            ],
            "risks": [
                "Young rosters can still be light on immediate starter reliability.",
                "Patience is required because the current weekly floor can stay low.",
            ],
            "recommendations": [
                "Prioritize long-term starter traits over short-term patch pieces.",
                "Move older production for younger insulation when the market allows it.",
            ],
        },
        "Pick Hoarder": {
            "explanation": "This franchise is leaning into future flexibility and owns enough draft capital to shape multiple paths.",
            "strengths": [
                "Draft capital creates leverage for trades, rookie picks, or future pivots.",
                "The roster does not need to win immediately to be gaining value.",
            ],
            "risks": [
                "Too much future value can leave the current lineup underpowered for too long.",
                "Pick-heavy builds still need to convert assets into real starters at some point.",
            ],
            "recommendations": [
                "Protect premium picks until the market offers a real tier jump.",
                "Use extra picks to buy undervalued young starters before the roster turns the corner.",
            ],
        },
        "Full Rebuild": {
            "explanation": "This roster needs a longer runway and should optimize future value over short-term lineup fixes.",
            "strengths": [
                "A clean rebuild can reset the franchise timeline if the value discipline holds.",
                "There is little reason to spend assets on marginal current-season improvement.",
            ],
            "risks": [
                "Weak current power can make value extraction harder if veterans get stale.",
                "Without enough picks or youth, the rebuild can drift without a clear core.",
            ],
            "recommendations": [
                "Accumulate future picks and younger pieces before buying current production.",
                "Be willing to turn short-term value into a broader asset base.",
            ],
        },
    }
    if one_season:
        profiles = {**profiles, **_ONE_SEASON_PROFILES}
    profile = profiles.get(archetype, profiles["Retool Candidate"]).copy()
    profile["strengths"] = list(profile.get("strengths", []))
    profile["risks"] = list(profile.get("risks", []))
    profile["recommendations"] = list(profile.get("recommendations", []))

    if injury_burden >= 4 or injured_starters >= 2:
        profile["risks"].insert(0, f"{health_flag} is dragging more weekly value than this archetype usually wants.")
        profile["recommendations"].append("Add healthy cover before consolidating more depth away.")
    if one_season:  # the draft-capital and franchise-value notes below do not apply
        draft_rank, franchise_rank = 0, 99
    if draft_rank <= cutoffs["top"] and archetype in {"Juggernaut", "Balanced Contender", "Young Competitive Team", "Pick Hoarder"}:
        profile["strengths"].append("Above-average draft capital gives the roster more optionality than the label alone suggests.")
    if impact_tier_starters >= 4 and archetype in {"Juggernaut", "Balanced Contender", "Win-Now"}:
        profile["strengths"].append("Multiple impact-tier starters give the lineup more true weekly difference-makers.")
    if elite_tier_count <= 1 and archetype in {"One Move Away", "Productive Struggle", "Retool Candidate"}:
        profile["risks"].append("The roster may be short on true top-tier players even if the broader value base is workable.")
    if draft_rank >= cutoffs["old"] and archetype in {"Win-Now", "Aging Contender", "One Move Away"} and not one_season:
        profile["risks"].append("Draft flexibility is light, so the margin for a failed buy is smaller.")
    if bench_rank >= cutoffs["bottom"] and archetype in {"Juggernaut", "Win-Now", "Aging Contender", "Balanced Contender", "One Move Away"}:
        profile["risks"].append("Bench depth is weaker than the current-team label implies.")
    if top_heavy_ratio >= 2.1 and archetype in {"Juggernaut", "Win-Now", "Aging Contender", "Balanced Contender", "One Move Away"}:
        profile["risks"].append("Too much weekly value is concentrated in the starting lineup.")
    if franchise_rank <= power_rank - 2 and archetype in {"Young Competitive Team", "Pick Hoarder", "Productive Struggle"}:
        profile["strengths"].append("Franchise value is running ahead of current power, which is useful for a longer build.")

    profile["strengths"] = profile["strengths"][:3]
    profile["risks"] = profile["risks"][:3]
    profile["recommendations"] = profile["recommendations"][:3]
    return profile


def _assign_team_archetype(row: pd.Series, league_size: int, one_season: bool = False) -> dict:
    cutoffs = _archetype_cutoffs(league_size)
    strategy = normalize_team_strategy(row.get("strategy") or row.get("mode"))
    power_rank = _safe_int(row.get("power_rank"), 99)
    franchise_rank = _safe_int(row.get("franchise_rank"), 99)
    starter_rank = _safe_int(row.get("starter_rank"), 99)
    bench_rank = _safe_int(row.get("bench_rank"), 99)
    age_rank = _safe_int(row.get("age_rank"), 99)
    draft_rank = _safe_int(row.get("draft_capital_rank"), 99)
    current = float_or_default_any(row.get("_current_strength"), 0.5)
    future = float_or_default_any(row.get("_future_strength"), 0.5)
    youth = float_or_default_any(row.get("_youth_strength"), 0.5)
    draft = float_or_default_any(row.get("_draft_strength"), 0.5)
    fragility = float_or_default_any(row.get("_fragility"), 0.5)
    injury_burden = float_or_default_any(row.get("injury_burden"), 0.0)
    impact_tier_starters = _safe_int(row.get("impact_tier_starters"), 0)
    elite_tier_count = _safe_int(row.get("elite_tier_count"), 0)

    contender_like = strategy in {"contender", "fringe_contender"}

    if strategy == "contender":
        if power_rank <= max(2, cutoffs["top"] - 1) and starter_rank <= max(2, cutoffs["top"] - 1) and bench_rank <= cutoffs["top"] and injury_burden < 4 and impact_tier_starters >= 3:
            archetype = "Juggernaut"
        elif age_rank >= cutoffs["old"] and (draft_rank >= cutoffs["old"] or future < 0.45):
            archetype = "Aging Contender"
        elif franchise_rank - power_rank >= 2 or draft_rank >= cutoffs["old"]:
            archetype = "Win-Now"
        else:
            archetype = "Balanced Contender"
    elif strategy == "fringe_contender":
        if youth >= 0.68 and age_rank <= cutoffs["young"] and franchise_rank <= cutoffs["top"] + 2:
            archetype = "Young Competitive Team"
        elif starter_rank <= cutoffs["top"] + 1 and (bench_rank >= cutoffs["bottom"] or fragility >= 0.62 or injury_burden >= 4):
            archetype = "One Move Away"
        elif bench_rank <= cutoffs["top"] + 1 and (draft_rank <= cutoffs["top"] + 1 or franchise_rank <= power_rank):
            archetype = "Asset Consolidator"
        else:
            archetype = "Balanced Contender" if current >= 0.70 else "One Move Away"
    elif strategy == "retool":
        if youth >= 0.70 and age_rank <= cutoffs["young"] and power_rank <= cutoffs["top"] + 2:
            archetype = "Young Competitive Team"
        elif bench_rank <= cutoffs["top"] + 1 and (draft_rank <= cutoffs["top"] + 1 or franchise_rank <= power_rank):
            archetype = "Asset Consolidator"
        elif starter_rank <= cutoffs["top"] + 1 and (bench_rank >= cutoffs["bottom"] or fragility >= 0.62):
            archetype = "One Move Away"
        else:
            archetype = "Retool Candidate"
    else:
        if draft_rank <= cutoffs["top"] and (franchise_rank + 1 < power_rank or future >= 0.62 or draft >= 0.72):
            archetype = "Pick Hoarder"
        elif youth >= 0.68 and age_rank <= cutoffs["young"]:
            archetype = "Youth Movement"
        elif power_rank <= cutoffs["top"] + 3 or current >= 0.44 or impact_tier_starters >= 2 or elite_tier_count >= 2 or contender_like:
            archetype = "Productive Struggle"
        else:
            archetype = "Full Rebuild"

    if one_season:
        archetype = _ONE_SEASON_ARCHETYPE.get(archetype, archetype)
    profile = _archetype_profile(archetype, row, cutoffs, one_season)
    return {
        "archetype": archetype,
        "archetype_label": archetype,
        "archetype_explanation": profile["explanation"],
        "archetype_strengths": profile["strengths"],
        "archetype_risks": profile["risks"],
        "archetype_recommendations": profile["recommendations"],
    }


def refine_team_directions(df_summary: pd.DataFrame) -> pd.DataFrame:
    """
    Reclassify team direction using any richer league-context inputs that are available.
    Falls back gracefully to the existing score-percentile + age baseline when those
    inputs are missing.
    """
    if df_summary.empty:
        return df_summary

    refined = df_summary.copy()
    # A redraft league's summary frame carries ``one_season`` (build_league_summary): age, pick and youth strength are neutral,
    # so the classification reads only this season's roster, record and health.
    one_season = "one_season" in refined.columns and bool(refined["one_season"].astype("boolean").fillna(False).any())

    total_strength = _rank_strength(refined, "rank", "total_score", raw_ascending=False)
    roster_strength = _rank_strength(refined, "current_roster_rank", "current_roster_score", raw_ascending=False)
    starter_strength = _rank_strength(refined, "starter_rank", "starter_score", raw_ascending=False)
    bench_strength = _rank_strength(refined, "bench_rank", "bench_score", raw_ascending=False)
    youth_strength = _rank_strength(refined, "age_rank", "avg_age", raw_ascending=True)
    draft_strength = _rank_strength(refined, "draft_capital_rank", "draft_capital", raw_ascending=False)
    health_strength = _rank_strength(refined, "__health_rank__", "injury_burden", raw_ascending=True)
    balance_strength = _rank_strength(refined, "__balance_rank__", "top_heavy_ratio", raw_ascending=True)

    current_strength = (
        starter_strength * 0.42
        + roster_strength * 0.22
        + bench_strength * 0.14
        + total_strength * 0.12
        + health_strength * 0.10
    )
    future_strength = (
        draft_strength * 0.40
        + youth_strength * 0.30
        + bench_strength * 0.18
        + roster_strength * 0.12
    )
    if one_season:
        youth_strength = youth_strength * 0.0 + 0.5
        draft_strength = draft_strength * 0.0 + 0.5
        future_strength = future_strength * 0.0 + 0.5
    fragility = (((1.0 - balance_strength) * 0.6) + ((1.0 - bench_strength) * 0.4)).clip(0.0, 1.0)

    order = ["tank", "rebuild", "retool", "fringe_contender", "contender"]
    order_index = {label: idx for idx, label in enumerate(order)}

    def choose_strategy(row) -> str:
        baseline = normalize_team_strategy(row.get("strategy") or row.get("mode"))
        roster_now = float_or_default_any(row.get("_current_strength"), 0.5)
        future = float_or_default_any(row.get("_future_strength"), 0.5)
        roster_starter = float_or_default_any(row.get("_starter_strength"), 0.5)
        bench = float_or_default_any(row.get("_bench_strength"), 0.5)
        youth = float_or_default_any(row.get("_youth_strength"), 0.5)
        draft = float_or_default_any(row.get("_draft_strength"), 0.5)
        health = float_or_default_any(row.get("_health_strength"), 0.5)
        fragility_score = float_or_default_any(row.get("_fragility"), 0.5)

        # The calendar decides how much this season's competitive state counts against the roster-only reading:
        # nothing in the offseason (the long-term profile leads), most of it late in the season and in the playoffs.
        weight = float_or_default_any(row.get("season_weight"), 0.0)
        phase = str(row.get("season_phase") or team_stance_model.PHASE_OFFSEASON)
        reach = float_or_default_any(row.get("season_reach"), 0.5)
        state = float_or_default_any(row.get("season_state"), 0.5)
        games = float_or_default_any(row.get("season_games"), 0.0)
        current = team_stance_model.now_strength(state, roster_now, weight)
        starter = team_stance_model.now_strength(state, roster_starter, weight)

        # Health is already part of current_strength, so this gate should only
        # screen out truly injury-cratered contenders instead of blocking an
        # otherwise elite roster twice.
        if current >= 0.80 and starter >= 0.72 and health >= 0.10:
            target = "contender"
            if weight < 0.5 and future < 0.28 and bench < 0.25 and fragility_score > 0.65:
                target = "fringe_contender"
        elif current >= 0.64 and starter >= 0.56:
            target = "fringe_contender"
            if weight < 0.5 and future < 0.36 and bench < 0.30 and (health < 0.25 or fragility_score > 0.72):
                target = "retool"
        elif current <= 0.26 and one_season:
            target = "rebuild"  # there is no tank without a draft to tank for
        elif current <= 0.26:
            target = "rebuild" if (future >= 0.54 or draft >= 0.60 or youth >= 0.60) else "tank"
        elif current <= 0.42:
            if future >= 0.58:
                target = "rebuild"
            elif draft < 0.35 and youth < 0.35 and health < 0.30:
                target = "tank"
            else:
                target = "retool"
        else:
            target = "retool"

        baseline_idx = order_index.get(baseline, order_index["retool"])
        target_idx = order_index.get(target, baseline_idx)
        max_shift = 1
        if (
            (current >= 0.86 and starter >= 0.78)
            or (current <= 0.20 and future <= 0.40)
            or (current <= 0.28 and future >= 0.68)
        ):
            max_shift = 2
        if target_idx > baseline_idx + max_shift:
            target_idx = baseline_idx + max_shift
        elif target_idx < baseline_idx - max_shift:
            target_idx = baseline_idx - max_shift
        # Guard rails (modules/team_stance_model.py): a team inside the playoff picture in season is never
        # rebuild/tank, and an elite roster is never below retool whatever the standings say.
        target_idx = max(
            target_idx,
            team_stance_model.in_season_floor(phase, games, reach),
            team_stance_model.roster_floor(roster_now) if weight > 0 else 0,
        )
        return order[target_idx]

    def explain_strategy(row) -> str:
        weight = float_or_default_any(row.get("season_weight"), 0.0)
        try:
            lineup_rank = int(row.get("starter_rank") or 0)
        except (TypeError, ValueError):
            lineup_rank = 0
        return team_stance_model.explain(
            phase=str(row.get("season_phase") or team_stance_model.PHASE_OFFSEASON),
            record=str(row.get("season_record") or ""),
            points_rank=int(float_or_default_any(row.get("season_points_rank"), 0)),
            reach=float_or_default_any(row.get("season_reach"), 0.5),
            lineup_rank=lineup_rank,
            league_size=len(refined),
            future=float_or_default_any(row.get("_future_strength"), 0.5),
            weight=weight,
            one_season=one_season,
        )

    refined["_total_strength"] = total_strength
    refined["_roster_strength"] = roster_strength
    refined["_starter_strength"] = starter_strength
    refined["_bench_strength"] = bench_strength
    refined["_youth_strength"] = youth_strength
    refined["_draft_strength"] = draft_strength
    refined["_health_strength"] = health_strength
    refined["_balance_strength"] = balance_strength
    refined["_current_strength"] = current_strength
    refined["_future_strength"] = future_strength
    refined["_fragility"] = fragility

    refined["strategy"] = refined.apply(choose_strategy, axis=1)
    refined["strategy_reason"] = refined.apply(explain_strategy, axis=1)
    refined["strategy_label"] = refined["strategy"].map(team_strategy_label)
    refined["mode"] = refined["strategy"].map(team_strategy_mode)
    league_size = len(refined)
    archetype_profiles = refined.apply(lambda row: _assign_team_archetype(row, league_size, one_season), axis=1)
    refined["archetype"] = archetype_profiles.apply(lambda item: item.get("archetype"))
    refined["archetype_label"] = archetype_profiles.apply(lambda item: item.get("archetype_label"))
    refined["archetype_explanation"] = archetype_profiles.apply(lambda item: item.get("archetype_explanation"))
    refined["archetype_strengths"] = archetype_profiles.apply(lambda item: item.get("archetype_strengths"))
    refined["archetype_risks"] = archetype_profiles.apply(lambda item: item.get("archetype_risks"))
    refined["archetype_recommendations"] = archetype_profiles.apply(lambda item: item.get("archetype_recommendations"))

    return refined.drop(
        columns=[
            "_total_strength",
            "_roster_strength",
            "_starter_strength",
            "_bench_strength",
            "_youth_strength",
            "_draft_strength",
            "_health_strength",
            "_balance_strength",
            "_current_strength",
            "_future_strength",
            "_fragility",
        ],
        errors="ignore",
    )
