"""Real per-game (weekly) fantasy point projections.

Before this module, FantasyDesk had no per-game projection anywhere — only
``modules.rankings``'s season-long ``value_score`` composite (a dynasty asset
value, not a "how many points will this player score in Week N" number) and,
once a game is live, real already-scored points via ``modules.sleeper.
get_matchups``. This module is the first-pass foundation for an honest
before-the-game weekly projection, built entirely from data already flowing
through the pipeline:

- ``modules.sleeper.get_season_player_stats(..., retain_weekly=True)`` — each
  player's compact per-week rows for the current season (targets, receptions,
  rush/pass attempts, snap share, and PPR fantasy points). See
  ``WEEKLY_RETAIN_SOURCE_FIELDS`` there.
- ``modules.nfl_schedule.team_schedule`` — each team's real opponent per week
  (nflverse's published schedule), used both to know who a defense played
  each week (so we can attribute points allowed) and to find a player's
  upcoming opponent (or bye).

What's new here (nothing like it existed before):

1. ``team_defense_points_allowed_by_position`` — for every NFL team, how many
   PPR fantasy points it has allowed to each offensive skill position
   (QB/RB/WR/TE) recently, recency-weighted so a defense trending worse/better
   lately outweighs early-season noise. This is distinct from
   ``modules.nfl_schedule.team_defense_strength``, which only tracks total
   points allowed per game (not broken out by offensive position) and is
   explicitly documented there as context-only/not a matchup-difficulty
   score. The position breakdown here is the first signal of this kind in
   the codebase (nothing tracked points allowed broken out by position
   before this), and is intentionally still not wired into value_score, rankings,
   or lineup optimization — it exists only to feed the projection below.
2. ``project_player_week`` — a first-pass weekly point projection for one
   player in one upcoming week: the player's own recency-weighted recent
   production, adjusted by the opponent's defense-strength-by-position
   signal for that specific matchup. Returns a point estimate *and* an
   honest low/high range plus a plain confidence label — never a single
   falsely-precise number — matching the "recommendations should be
   stronger than raw data, but never fabricate certainty" pattern used
   elsewhere in this app (see modules.methodology_page's CONFIDENCE_COPY
   and modules.trade_ideas's pick-range bucketing instead of a single
   fake draft slot).
3. ``team_qb_quality_by_team`` / ``modules.rankings.team_starting_qb_quality``
   — closes a real gap a read-only projection audit flagged: a WR/TE's
   projection above had zero awareness of its own team's starting QB
   quality/situation, even though a WR's ceiling is capped by how good his
   own team's passing offense actually is. For WR/TE only (never QB/RB —
   see ``TEAM_QB_QUALITY_POSITIONS``), the point estimate is additionally
   nudged by the team's starting QB's existing usage-quality score
   relative to league average, clamped to a narrower, more conservative
   range than the opponent-defense multiplier (see
   ``_TEAM_QB_QUALITY_MULTIPLIER_BOUNDS`` — this signal is newer and less
   validated than the points-allowed-based opponent signal). Deliberately
   scoped to this weekly projection only; never wired into ``value_score``
   or ``modules.rankings``'s composite valuation — a short-term QB injury
   and a genuine long-term downgrade need different guardrails than a
   single-week estimate does, and that disambiguation is explicit future
   follow-up work, not part of this fix.

Known, deliberate simplifications (first pass — do not over-engineer):

- A player's *current* Sleeper team is used to look up their opponent for
  every week, including past weeks used to build the defense signal. A
  player traded mid-season will have their pre-trade weeks attributed to
  their current team's schedule. This is a real but narrow inaccuracy
  (affects a small number of traded players' historical weeks feeding the
  defense signal) — acceptable for a first pass, called out here rather
  than silently ignored.
- The opponent multiplier is clamped to a modest range so a small defensive
  sample can't wildly swing a projection (see ``_OPPONENT_MULTIPLIER_BOUNDS``).
- Uncertainty bands are a plain-language "low/mid/high" estimate, not a
  statistically rigorous confidence interval — this codebase does not claim
  precision it does not have (see modules.methodology_page.CONFIDENCE_COPY).
- Kickers (K) get a real projection from the same recent-scoring-trend
  formula as every other position, but never an opponent-defense
  multiplier — ``team_defense_points_allowed_by_position`` intentionally
  doesn't track K (see ``OFFENSIVE_POSITIONS``'s docstring comment), so
  ``_opponent_multiplier`` naturally falls back to its neutral (1.0, no
  signal) default for every kicker matchup. A kicker's confidence is
  therefore capped at "medium" — never "high" — since ``_confidence_label``
  requires a defense signal for "high".
- The team-QB-quality multiplier is clamped even tighter than the opponent
  multiplier (see ``_TEAM_QB_QUALITY_MULTIPLIER_BOUNDS``) for the same
  "small/noisy sample shouldn't swing the number" reason, and additionally
  because this signal cannot yet tell a short-term QB injury apart from a
  genuine long-term downgrade — a conservative clamp limits the damage
  either way.
- ``basis.team_qb_situation_changed_recently`` (WR/TE only) is a best-effort
  derived flag, not new tracked state: it reads back "who started" from
  each QB's own real weekly pass-attempt volume (Sleeper's depth chart is
  only ever a current snapshot, so there is no stored history of past
  starters to compare against). ``None`` when there isn't at least two past
  weeks of QB attempt data for the team to compare.
- A near-zero-usage player's own recent weekly PPR rows can genuinely be
  negative (a catch behind the line of scrimmage, a lost fumble), so
  ``_player_recent_trend``'s weighted average — and therefore the raw,
  pre-floor point estimate — can legitimately come out negative. That is
  not a bug; it is an honest read of a real bad stretch. ``project_player_week``
  still floors the *displayed* ``point_estimate``/``low``/``high`` at 0.0
  (matching the convention most fantasy platforms use: "less than zero
  points expected" is not a usefully different, or honestly communicable,
  forecast from "approximately zero points expected"), while leaving the
  real unfloored trend visible in ``basis.recent_weighted_avg_ppr`` and
  flagging the floor via ``basis.point_estimate_floored``. A near-identical
  small estimate repeating across several consecutive future weeks for a
  player who hasn't played a new game is *also* not a bug by itself: per
  ``_most_recent_played_week``'s "as-of" anchoring (the fix in PR #868),
  the recency window correctly stays anchored on his real last game for
  every future week projected, so the baseline trend is genuinely stable
  until he plays again — only the bounded opponent-defense multiplier
  (``_OPPONENT_MULTIPLIER_BOUNDS``) can move the number week to week, which
  is why it was observed to vary only slightly (e.g. -0.7/-0.7/-0.6/-0.6/
  -0.7) rather than being perfectly identical or wildly different.

Update (the "separate follow-up work" below happened): ``project_player_week``
is wired into the weekly-context consumers this was always meant for —
``services/mobile_api_service.py``'s ``GET /v1/players/{id}/schedule`` (each
remaining week) and the Matchup screen's REAL current-week lineup rows (see
``_weekly_projection_for_player``/``_project_real_starter_row`` there), both
mobile and web (``modules.web_matchup_ui``). It is still deliberately NOT
wired into ``value_score``/``dynasty_score``/rankings/trade-value/waiver-
suggestion, nor into the Matchup/My Team screens' SUGGESTED (season-value)
lineup recommendation or ``modules.team_eval.suggest_optimal_lineup``'s own
slot-assignment ranking — a single week's matchup-dependent point estimate
has no business swinging a long-term dynasty asset value or which player
this app recommends rostering as a starter, which is a season-long-value
question, not a this-week's-matchup one. That split stays deliberate, not
an oversight.
"""

from __future__ import annotations

import threading
import time
from typing import Any, Dict, Iterable, List, Optional, Sequence

import pandas as pd

from modules import injury_status, nfl_schedule, projection_calibration, rankings, redis_cache, sleeper

# Positions with a real opponent-defense-strength-by-position signal (see
# ``team_defense_points_allowed_by_position``). Kickers are deliberately
# excluded from this set: "points allowed to kickers" isn't a meaningful
# defense-strength signal the way it is for QB/RB/WR/TE — a kicker's scoring
# chances are driven almost entirely by his *own* offense's ability to drive
# into scoring range, not by the opposing defense being specifically weak
# against kickers. Sleeper/nflverse also don't track anything like
# "points allowed to opposing kickers" as a real defensive stat.
OFFENSIVE_POSITIONS: tuple[str, ...] = ("QB", "RB", "WR", "TE")

# A kicker still gets a real weekly projection (see ``project_player_week``)
# built the same way as every other position — his own recency-weighted
# recent-scoring trend — just without an opponent-defense multiplier (see
# ``OFFENSIVE_POSITIONS`` above for why). ``PROJECTABLE_POSITIONS`` is the
# full set of positions ``project_player_week`` will produce a projection
# for; ``OFFENSIVE_POSITIONS`` stays narrower because it also gates the
# defense-strength-by-position aggregation, which only makes sense for
# skill-position offense.
KICKER_POSITION = "K"
PROJECTABLE_POSITIONS: tuple[str, ...] = OFFENSIVE_POSITIONS + (KICKER_POSITION,)

# --- Defense-strength-by-position tuning -----------------------------------
DEFENSE_MAX_WEEKS_BACK = 8
DEFENSE_HALF_LIFE_WEEKS = 3.0
MIN_GAMES_FOR_DEFENSE_TIER = 2

# --- Player recent-trend tuning ---------------------------------------------
PLAYER_MAX_WEEKS_BACK = 6
PLAYER_HALF_LIFE_WEEKS = 2.5
MIN_GAMES_FOR_FULL_CONFIDENCE = 4

# An opponent's defense-strength signal can only nudge a projection within
# this range of the player's own baseline — a thin defensive sample (or a
# genuinely extreme one) should never swing the number more than this.
_OPPONENT_MULTIPLIER_BOUNDS = (0.75, 1.25)

# Positions whose weekly projection is nudged by their own team's starting
# QB passing-offense tier (see ``team_starting_qb_quality`` /
# ``_team_qb_quality_multiplier``). QB and RB are deliberately excluded: a
# QB's own projection has nothing to do with "the team's starting QB" (he
# IS the team's starting QB — this would be circular), and an RB's
# workload/scoring is driven far more by his own role/volume than by how
# good the team's passing offense is, so folding this signal into RB would
# be speculative. WR/TE scoring is much more directly downstream of the
# team's passing-game quality (targets only matter if the QB can hit them).
TEAM_QB_QUALITY_POSITIONS: tuple[str, ...] = ("WR", "TE")

# A team's starting-QB-quality signal can only nudge a WR/TE projection
# within this range — deliberately tighter than ``_OPPONENT_MULTIPLIER_BOUNDS``
# (0.75-1.25). This signal is less validated than the opponent-defense one
# (it is brand new, derived from a 0..1 usage-quality heuristic rather than
# real points allowed) and QB situations can change suddenly (injury,
# benching) in ways this first pass does not try to disambiguate from a
# genuine long-term downgrade — so a thin or noisy read here must move the
# projection even less than a thin defensive sample would.
_TEAM_QB_QUALITY_MULTIPLIER_BOUNDS = (0.85, 1.15)

# A league-average team-QB-quality baseline (the denominator of the ratio
# below, same pattern as ``_league_average_points_allowed``) needs at least
# this many teams with a usable quality score to be meaningful — with only
# one team sampled, "average" is just that one team's own score, which
# would always normalize to a 1.0 ratio and silently masquerade as a real
# signal.
_MIN_TEAMS_FOR_QB_QUALITY_LEAGUE_AVERAGE = 2

# Floor for the honest range so a single-game sample doesn't produce a
# suspiciously tight band.
_MIN_BAND_HALF_WIDTH = 2.5

# Bumped whenever the estimator changes; surfaced in ``basis.model_version``.
PROJECTION_MODEL_VERSION = "v3.4-p1-2026-11"


def _recency_weight(weeks_ago: int, half_life_weeks: float) -> float:
    """Exponential recency weight — more recent weeks count more.

    ``weeks_ago`` of 0 is the most recent observation. Weight halves every
    ``half_life_weeks``.
    """

    if weeks_ago < 0:
        weeks_ago = 0
    half_life = max(0.1, float(half_life_weeks))
    return 0.5 ** (float(weeks_ago) / half_life)


def _weighted_mean(values_by_week: Dict[int, float], reference_week: int, half_life_weeks: float) -> Optional[float]:
    if not values_by_week:
        return None
    weight_sum = 0.0
    total = 0.0
    for week, value in values_by_week.items():
        weight = _recency_weight(reference_week - int(week), half_life_weeks)
        weight_sum += weight
        total += weight * float(value)
    if weight_sum <= 0:
        return None
    return total / weight_sum


def _stdev(values: List[float]) -> Optional[float]:
    n = len(values)
    if n < 2:
        return None
    mean = sum(values) / n
    variance = sum((v - mean) ** 2 for v in values) / (n - 1)
    return variance ** 0.5


# ---------------------------------------------------------------------------
# Defense strength by position
# ---------------------------------------------------------------------------


def _team_defense_points_allowed_by_position_uncached(
    season: int,
    *,
    upto_week: Optional[int] = None,
    weekly_stats: Optional[Dict[str, Dict[str, Any]]] = None,
    players: Optional[Dict[str, Any]] = None,
    max_weeks_back: int = DEFENSE_MAX_WEEKS_BACK,
    half_life_weeks: float = DEFENSE_HALF_LIFE_WEEKS,
) -> Dict[str, Dict[str, Dict[str, Any]]]:
    """Real work behind ``team_defense_points_allowed_by_position`` — see
    that function's docstring for the contract. Split out so the cached
    front door below can wrap just the expensive aggregation in
    ``redis_single_flight_cache`` without duplicating it."""

    weekly_stats = weekly_stats if weekly_stats is not None else sleeper.get_season_player_stats(season=season)
    players = players if players is not None else sleeper.get_players()

    schedule_cache: Dict[str, Dict[int, str]] = {}

    def _week_to_opponent(team: str) -> Dict[int, str]:
        if team not in schedule_cache:
            rows = nfl_schedule.team_schedule(team, season)
            schedule_cache[team] = {
                int(row["week"]): str(row["opponent"])
                for row in rows
                if row.get("opponent")
            }
        return schedule_cache[team]

    # defense_team -> position -> week -> points allowed that week
    raw: Dict[str, Dict[str, Dict[int, float]]] = {}

    for player_id, record in (weekly_stats or {}).items():
        if not isinstance(record, dict):
            continue
        weekly_rows = record.get("weekly")
        if not weekly_rows:
            continue
        player = players.get(str(player_id)) or {}
        position = str(player.get("position") or "").strip().upper()
        team = player.get("team")
        if position not in OFFENSIVE_POSITIONS or not team:
            continue
        week_to_opponent = _week_to_opponent(str(team))
        if not week_to_opponent:
            continue
        for row in weekly_rows:
            if not isinstance(row, dict):
                continue
            week = row.get("week")
            points = sleeper.week_row_fantasy_points_ppr(row)
            if week is None or points is None:
                continue
            week = int(week)
            if upto_week is not None and week > int(upto_week):
                continue
            opponent = week_to_opponent.get(week)
            if not opponent:
                continue
            position_map = raw.setdefault(opponent, {}).setdefault(position, {})
            position_map[week] = position_map.get(week, 0.0) + float(points)

    all_weeks = {
        week
        for position_map in raw.values()
        for week_map in position_map.values()
        for week in week_map
    }
    if upto_week is not None:
        reference_week = int(upto_week)
    else:
        reference_week = max(all_weeks) if all_weeks else 0

    results: Dict[str, Dict[str, Dict[str, Any]]] = {}
    for defense_team, position_map in raw.items():
        results[defense_team] = {}
        for position, week_map in position_map.items():
            recent_weeks = {
                week: points
                for week, points in week_map.items()
                if 0 <= reference_week - week < max(1, int(max_weeks_back))
            }
            if not recent_weeks:
                continue
            weighted = _weighted_mean(recent_weeks, reference_week, half_life_weeks)
            if weighted is None:
                continue
            simple = sum(recent_weeks.values()) / len(recent_weeks)
            games_sampled = len(recent_weeks)
            results[defense_team][position] = {
                "weighted_points_allowed_per_game": round(weighted, 2),
                "simple_points_allowed_per_game": round(simple, 2),
                "games_sampled": games_sampled,
                "low_sample": games_sampled < MIN_GAMES_FOR_DEFENSE_TIER,
            }

    # Rank/tier per position, only among teams with enough sample.
    for position in OFFENSIVE_POSITIONS:
        eligible = [
            (team, entries[position]["weighted_points_allowed_per_game"])
            for team, entries in results.items()
            if position in entries and not entries[position]["low_sample"]
        ]
        if not eligible:
            continue
        ranked = sorted(eligible, key=lambda pair: pair[1])
        total = len(ranked)
        tough_cutoff = max(1, round(total / 3))
        weak_cutoff = total - max(1, round(total / 3))
        for index, (team, _value) in enumerate(ranked):
            rank = index + 1
            entry = results[team][position]
            entry["rank"] = rank
            if rank <= tough_cutoff:
                entry["tier"] = "tough"
            elif rank > weak_cutoff:
                entry["tier"] = "weak"
            else:
                entry["tier"] = "average"

    return results


# Walks every player's weekly stat rows for the whole season to build the
# per-team/per-position recency-weighted map above — real work, and (like
# modules.trade_hub_engine/modules.playoff_simulator/modules.league_rankings)
# identical output for every caller hitting the same (season, upto_week)
# within the window below, yet until now it was recomputed from scratch on
# EVERY call — including services/mobile_api_service.py's hot
# GET /v1/players/{player_id}/schedule path, which calls this once per
# request. Same live-time-bucket idiom those three already use for their
# own Redis caches (see docker-compose.yml's mobile-api comment for the
# full "why": one GIL per uvicorn worker means one CPU-heavy request here
# could otherwise stall every other concurrent request on that worker).
DEFENSE_STRENGTH_TTL_SECONDS = 30 * 60


def _defense_strength_cache_bucket() -> int:
    return int(time.time() // DEFENSE_STRENGTH_TTL_SECONDS)


# Redis-backed single-flight + cache (modules.redis_cache.redis_single_flight_cache)
# — same pattern, and same reason, as modules.trade_hub_engine's/
# modules.playoff_simulator's/modules.league_rankings's own caches: without
# a single-flight guard, N concurrent requests that all miss the same
# (season, upto_week, max_weeks_back, half_life_weeks, bucket) key before
# the first one finishes would each independently redo the full
# season-long aggregation instead of sharing one.
#
# ``weekly_stats``/``players`` are deliberately NOT part of the cache key
# (and never touch Redis — only the small aggregated result does): both
# default to, and in practice always resolve to, modules.sleeper's own
# already-cached season stats/players snapshot, so every real caller for
# the same (season, upto_week) within this TTL window is aggregating the
# same underlying data regardless of which one happened to fetch it (see
# ``team_defense_points_allowed_by_position``'s docstring). A caller that
# injects deliberately different data (this module's own tests) still gets
# a correct, freshly-computed result keyed off the same tuple, because
# each test run starts with its own empty fakeredis instance (see
# tests/conftest.py) — there is never a same-process collision between two
# different injected-data calls sharing a cache key within one test.
_DEFENSE_STRENGTH_LOCK_TIMEOUT_SECONDS = 15.0


def team_defense_points_allowed_by_position(
    season: int,
    *,
    upto_week: Optional[int] = None,
    weekly_stats: Optional[Dict[str, Dict[str, Any]]] = None,
    players: Optional[Dict[str, Any]] = None,
    max_weeks_back: int = DEFENSE_MAX_WEEKS_BACK,
    half_life_weeks: float = DEFENSE_HALF_LIFE_WEEKS,
) -> Dict[str, Dict[str, Dict[str, Any]]]:
    """Real PPR fantasy points allowed by every team, broken out per offensive
    skill position, recency-weighted.

    Returns ``{team_code: {position: {"weighted_points_allowed_per_game",
    "simple_points_allowed_per_game", "games_sampled", "low_sample", "rank",
    "tier"}}}``. A team/position pair with zero sampled weeks is omitted
    entirely (never a fabricated 0). ``rank``/``tier`` (1 = toughest / "tough"
    | "average" | "weak") are computed only among teams with
    ``games_sampled >= MIN_GAMES_FOR_DEFENSE_TIER`` for that position — a
    team with a single sampled week gets a value but no rank/tier.

    ``weekly_stats``/``players`` may be injected (tests, or a caller that
    already has them in hand) to avoid a second fetch; both default to the
    real cached sources (``modules.sleeper``).

    Cached front door — see ``DEFENSE_STRENGTH_TTL_SECONDS``'s comment
    above and ``modules.redis_cache.redis_single_flight_cache`` for the
    shared caching mechanics (also used by modules.trade_hub_engine,
    modules.playoff_simulator, and modules.league_rankings). Single-flight
    + cache, shared across every mobile-api worker via Redis.
    """

    key = (
        season,
        upto_week,
        max_weeks_back,
        half_life_weeks,
        _defense_strength_cache_bucket(),
    )
    cache_key = redis_cache.build_cache_key("team_defense_points_allowed_by_position", *key)
    return redis_cache.redis_single_flight_cache(
        cache_key=cache_key,
        ttl_seconds=DEFENSE_STRENGTH_TTL_SECONDS,
        compute=lambda: _team_defense_points_allowed_by_position_uncached(
            season,
            upto_week=upto_week,
            weekly_stats=weekly_stats,
            players=players,
            max_weeks_back=max_weeks_back,
            half_life_weeks=half_life_weeks,
        ),
        lock_timeout_seconds=_DEFENSE_STRENGTH_LOCK_TIMEOUT_SECONDS,
    )


def _league_average_points_allowed(
    defense_map: Dict[str, Dict[str, Dict[str, Any]]], position: str
) -> Optional[float]:
    values = [
        entries[position]["weighted_points_allowed_per_game"]
        for entries in defense_map.values()
        if position in entries and not entries[position].get("low_sample")
    ]
    if not values:
        return None
    return sum(values) / len(values)


def _opponent_multiplier(
    defense_map: Dict[str, Dict[str, Dict[str, Any]]],
    opponent: str,
    position: str,
) -> tuple[float, bool]:
    """Multiplier applied to a player's baseline for this specific matchup.

    Returns ``(multiplier, has_reliable_signal)``. Neutral (1.0, False) when
    there is no usable defense-strength data for this opponent/position —
    an unknown matchup should never be treated as "average" with false
    confidence, but it also shouldn't block a projection outright.
    """

    entry = (defense_map.get(opponent) or {}).get(position)
    league_avg = _league_average_points_allowed(defense_map, position)
    if not entry or league_avg is None or league_avg <= 0 or entry.get("low_sample"):
        return 1.0, False
    raw_multiplier = entry["weighted_points_allowed_per_game"] / league_avg
    low, high = _OPPONENT_MULTIPLIER_BOUNDS
    return max(low, min(high, raw_multiplier)), True


# ---------------------------------------------------------------------------
# Team starting-QB quality (WR/TE only — see TEAM_QB_QUALITY_POSITIONS)
# ---------------------------------------------------------------------------
#
# A gap the read-only projection audit flagged: a WR/TE's weekly projection
# above only ever looks at the player's own recent trend and the opponent's
# defense-by-position tier — it has zero awareness of its OWN team's
# starting QB quality/situation. A great WR stuck with a backup-caliber QB
# (or who just lost his starter to injury) should project a little lower
# than the same WR's raw recent trend implies; a WR who just inherited an
# upgrade at QB should project a little higher. This section builds that
# signal and ``_team_qb_quality_multiplier`` below turns it into a bounded
# nudge, following the exact same "ratio to league average, then clamp"
# shape as ``_opponent_multiplier``/``_league_average_points_allowed`` above.
#
# Deliberately scoped to the weekly projection only (never value_score or
# modules.rankings's composite valuation) — per the audit, a short-term QB
# injury and a genuine long-term downgrade need different guardrails than a
# single-week point estimate does, and disambiguating those is explicit
# future follow-up work, not part of this fix.


def _team_qb_quality_pool_frame(
    players: Dict[str, Any],
    weekly_stats: Dict[str, Dict[str, Any]],
) -> pd.DataFrame:
    """A minimal QB-only frame with exactly the columns
    ``modules.rankings.team_starting_qb_quality`` needs (position, team,
    depth_chart_position, depth_chart_order, pass_attempts, games_played,
    rushing_yards) — built from the same raw sources
    (``modules.sleeper.get_players`` / ``get_season_player_stats``) this
    module already uses elsewhere, not ``modules.rankings.load_players``/
    ``build_players_table`` (real DB I/O plus the full composite-valuation
    pipeline — far more than this signal needs, and exactly the
    rankings/value_score machinery this fix is scoped to stay out of).
    """

    rows: List[Dict[str, Any]] = []
    for player_id, player in (players or {}).items():
        if not isinstance(player, dict):
            continue
        if str(player.get("position") or "").strip().upper() != "QB":
            continue
        team = player.get("team")
        if not team:
            continue
        stats = (weekly_stats or {}).get(str(player_id))
        stats = stats if isinstance(stats, dict) else {}
        rows.append(
            {
                "player_id": str(player_id),
                "position": "QB",
                "team": str(team),
                "depth_chart_position": player.get("depth_chart_position"),
                "depth_chart_order": player.get("depth_chart_order"),
                "pass_attempts": stats.get("pass_attempts"),
                "games_played": stats.get("games_played"),
                "rushing_yards": stats.get("rushing_yards"),
            }
        )
    return pd.DataFrame(
        rows,
        columns=[
            "player_id",
            "position",
            "team",
            "depth_chart_position",
            "depth_chart_order",
            "pass_attempts",
            "games_played",
            "rushing_yards",
        ],
    )


def _team_qb_quality_by_team_uncached(
    season: int,
    *,
    weekly_stats: Optional[Dict[str, Dict[str, Any]]] = None,
    players: Optional[Dict[str, Any]] = None,
) -> Dict[str, Dict[str, Any]]:
    """Real work behind ``team_qb_quality_by_team`` — see that function's
    docstring for the contract."""

    weekly_stats = weekly_stats if weekly_stats is not None else sleeper.get_season_player_stats(season=season)
    players = players if players is not None else sleeper.get_players()

    qb_pool = _team_qb_quality_pool_frame(players, weekly_stats)
    if qb_pool.empty:
        return {}

    teams = sorted({str(team) for team in qb_pool["team"].dropna().tolist()})
    results: Dict[str, Dict[str, Any]] = {}
    for team in teams:
        quality, info = rankings.team_starting_qb_quality(team, qb_pool)
        results[team] = {"quality": quality, **info}
    return results


# Same live-time-bucket cadence as DEFENSE_STRENGTH_TTL_SECONDS above, for
# the same reason: this aggregates across every QB in the league, so it
# should be computed at most once per bucket window cluster-wide, not once
# per WR/TE projected.
TEAM_QB_QUALITY_TTL_SECONDS = 30 * 60


def _team_qb_quality_cache_bucket() -> int:
    return int(time.time() // TEAM_QB_QUALITY_TTL_SECONDS)


_TEAM_QB_QUALITY_LOCK_TIMEOUT_SECONDS = 15.0


def team_qb_quality_by_team(
    season: int,
    *,
    weekly_stats: Optional[Dict[str, Dict[str, Any]]] = None,
    players: Optional[Dict[str, Any]] = None,
) -> Dict[str, Dict[str, Any]]:
    """Every team's starting-QB-quality signal (see
    ``modules.rankings.team_starting_qb_quality``), keyed by team code.

    Returns ``{team: {"quality": float | None, "qb_count", "selected_player_id",
    "selection_method", "pass_att_pg", "quality_detail"}}`` — ``info`` from
    ``team_starting_qb_quality`` merged with its own ``quality`` score. A
    team with no QB on the roster at all is simply omitted.

    ``weekly_stats``/``players`` may be injected (tests, or a caller who
    already has them in hand); both default to the real cached sources
    (``modules.sleeper``), same as ``team_defense_points_allowed_by_position``.

    Cached front door (``TEAM_QB_QUALITY_TTL_SECONDS``/
    ``redis_cache.redis_single_flight_cache``) — same single-flight + TTL
    bucket mechanics as ``team_defense_points_allowed_by_position`` above,
    for the same reason: an uncached per-request rebuild would redo a
    league-wide scan on every WR/TE projected.
    """

    cache_key = redis_cache.build_cache_key(
        "team_qb_quality_by_team", season, _team_qb_quality_cache_bucket()
    )
    return redis_cache.redis_single_flight_cache(
        cache_key=cache_key,
        ttl_seconds=TEAM_QB_QUALITY_TTL_SECONDS,
        compute=lambda: _team_qb_quality_by_team_uncached(
            season, weekly_stats=weekly_stats, players=players
        ),
        lock_timeout_seconds=_TEAM_QB_QUALITY_LOCK_TIMEOUT_SECONDS,
    )


def _team_qb_quality_multiplier(
    team_qb_quality_map: Dict[str, Dict[str, Any]],
    team: str,
) -> tuple[float, bool]:
    """Multiplier applied to a WR/TE's baseline from their own team's
    starting-QB-quality tier, relative to league average.

    Returns ``(multiplier, has_reliable_signal)`` — neutral (1.0, False)
    when there's no usable quality score for ``team``, or fewer than
    ``_MIN_TEAMS_FOR_QB_QUALITY_LEAGUE_AVERAGE`` teams have one (so "league
    average" would not be meaningful) — same "never fabricate a signal from
    nothing" contract as ``_opponent_multiplier``.
    """

    entry = (team_qb_quality_map or {}).get(str(team))
    quality = entry.get("quality") if entry else None
    if quality is None:
        return 1.0, False

    qualities = [
        v.get("quality")
        for v in (team_qb_quality_map or {}).values()
        if v.get("quality") is not None
    ]
    if len(qualities) < _MIN_TEAMS_FOR_QB_QUALITY_LEAGUE_AVERAGE:
        return 1.0, False
    league_avg = sum(qualities) / len(qualities)
    if league_avg <= 0:
        return 1.0, False

    raw_multiplier = float(quality) / league_avg
    low, high = _TEAM_QB_QUALITY_MULTIPLIER_BOUNDS
    return max(low, min(high, raw_multiplier)), True


# One-slot identity memo for ``team_qb_pass_attempts_by_week``. The inputs are the process-wide player dump and season
# stats (``sleeper.get_players`` / ``get_season_player_stats`` hand back the same parsed objects until the file changes),
# so every my-team / matchup / dashboard request used to rescan ~11k players for an answer that only changes when those
# objects do. The slot holds strong references to both inputs, so an identity hit can never be a recycled ``id``; any
# other object (a copy, a refreshed dump, a test double) misses and computes exactly as before. The stored map is
# treated as read-only by every caller (they only ``.get`` from it), and a lock keeps the slot consistent across threads.
_QB_ATTEMPTS_SLOT: tuple[object, object, Dict[str, Dict[int, Dict[str, float]]]] | None = None
_QB_ATTEMPTS_LOCK = threading.Lock()


def team_qb_pass_attempts_by_week(
    players: Dict[str, Any],
    weekly_stats: Dict[str, Dict[str, Any]],
) -> Dict[str, Dict[int, Dict[str, float]]]:
    global _QB_ATTEMPTS_SLOT
    with _QB_ATTEMPTS_LOCK:
        slot = _QB_ATTEMPTS_SLOT
    if slot is not None and slot[0] is players and slot[1] is weekly_stats and players:
        return slot[2]
    built = _build_team_qb_pass_attempts_by_week(players, weekly_stats)
    with _QB_ATTEMPTS_LOCK:
        _QB_ATTEMPTS_SLOT = (players, weekly_stats, built)
    return built


def _build_team_qb_pass_attempts_by_week(
    players: Dict[str, Any],
    weekly_stats: Dict[str, Dict[str, Any]],
) -> Dict[str, Dict[int, Dict[str, float]]]:
    """Every team's QBs' weekly pass-attempt volume, ``{team: {week:
    {qb_player_id: pass_attempts}}}}`` — the expensive part of
    ``_team_starting_qb_changed_recently`` (a full scan of every player in
    ``players``, ~11k entries), done ONCE for every team in a single pass
    instead of once per team.

    coridian_'s performance audit, 2026-10-19: ``project_player_week``
    calls ``_team_starting_qb_changed_recently`` for every WR/TE it
    projects (hundreds per request on GET /v1/external/projections, up to
    ``MAX_TRANSACTION_WEEK``-many times per request on GET
    /v1/players/{id}/schedule's per-remaining-week loop), and that function
    used to re-scan this same ~11k-entry ``players`` dict from scratch on
    every single call, filtering down to one team's QBs each time — the
    exact "redone from scratch" cost class already fixed elsewhere this
    session. The result only depends on (team, players, weekly_stats), not
    on ``before_week``, so a caller looping over many players and/or many
    weeks can build this ONE map up front and pass it into every
    ``project_player_week`` call via its ``team_qb_pass_attempts_by_team``
    parameter.
    """

    by_team: Dict[str, Dict[int, Dict[str, float]]] = {}
    for player_id, player in (players or {}).items():
        if not isinstance(player, dict):
            continue
        if str(player.get("position") or "").strip().upper() != "QB":
            continue
        team = str(player.get("team") or "")
        if not team:
            continue
        record = (weekly_stats or {}).get(str(player_id))
        weekly_rows = record.get("weekly") if isinstance(record, dict) else None
        for row in weekly_rows or []:
            if not isinstance(row, dict):
                continue
            week = row.get("week")
            attempts = row.get("pass_attempts")
            if week is None or attempts is None:
                continue
            by_team.setdefault(team, {}).setdefault(int(week), {})[str(player_id)] = float(attempts)
    return by_team


def _team_starting_qb_changed_recently(
    team: str,
    *,
    before_week: int,
    weekly_stats: Dict[str, Dict[str, Any]],
    players: Dict[str, Any],
    by_week: Optional[Dict[int, Dict[str, float]]] = None,
) -> Optional[bool]:
    """Secondary/optional signal the audit also flagged: did this team's
    starting QB (by weekly pass-attempt plurality among its own QBs) change
    between the two most recent weeks with recorded QB data, strictly
    before ``before_week``? Built entirely from weekly pass-attempt rows
    this module already has in hand for every QB (no new state tracking —
    Sleeper's depth chart is only ever a current snapshot, so "who started
    last week" is read back out of real per-week pass-attempt volume
    instead, the same signal weekly fantasy sites use to infer a change in
    starter).

    ``by_week`` is this team's precomputed, UNFILTERED (every week, not
    just weeks before ``before_week``) pass-attempt map — see
    ``team_qb_pass_attempts_by_week``. When a caller already has it (or the
    whole by-team map) in hand, passing it here skips the expensive
    ``players`` scan entirely; omitting it computes the same thing fresh,
    exactly as before, for backward compatibility.

    Returns ``None`` (never a fabricated True/False) when there are fewer
    than two past weeks of QB pass-attempt data for this team, or either of
    the two most recent weeks has no attempts recorded for any of its QBs.
    """

    if by_week is None:
        by_week = team_qb_pass_attempts_by_week(players, weekly_stats).get(str(team), {})

    past_weeks = sorted(week for week in by_week.keys() if int(week) < int(before_week))
    if len(past_weeks) < 2:
        return None

    def _leader(week: int) -> Optional[str]:
        attempts_by_qb = by_week.get(week) or {}
        if not attempts_by_qb:
            return None
        return max(attempts_by_qb.items(), key=lambda pair: pair[1])[0]

    last_leader = _leader(past_weeks[-1])
    prior_leader = _leader(past_weeks[-2])
    if last_leader is None or prior_leader is None:
        return None
    return last_leader != prior_leader


# ---------------------------------------------------------------------------
# Player recent-trend
# ---------------------------------------------------------------------------


def _most_recent_played_week(weekly_rows: List[Dict[str, Any]], *, before_week: int) -> int:
    """The real "as-of" week to anchor a player's recency window on.

    This is the latest week actually reflected in ``weekly_rows`` (strictly
    before ``before_week``, the week being projected) — NOT
    ``before_week - 1`` itself. Anchoring the lookback window on the week
    being projected (as this module used to do) silently ages games out of
    the window purely because a *later* week is being projected, even
    though no additional real time — and no additional games — has
    actually passed since those games were played. A player last seen in
    week 3 must get the exact same recency-weighted trend whether he's
    being projected for week 4 or week 9; only the opponent (and its
    matchup multiplier) should vary across a loop like
    ``services.mobile_api_service.get_player_schedule``'s per-remaining-
    week projection loop. Falls back to ``before_week - 1`` when there is
    no usable row at all, so ``_player_recent_trend`` still returns
    ``None`` (and ``project_player_week`` still reports
    ``"insufficient_player_data"``) exactly as before for a player with no
    recorded games.
    """

    played_weeks = [
        int(row["week"])
        for row in (weekly_rows or [])
        if isinstance(row, dict)
        and row.get("week") is not None
        and sleeper.week_row_fantasy_points_ppr(row) is not None
        and int(row["week"]) < int(before_week)
    ]
    return max(played_weeks) if played_weeks else int(before_week) - 1


def _player_recent_trend(
    weekly_rows: List[Dict[str, Any]],
    *,
    upto_week: Optional[int],
    max_weeks_back: int = PLAYER_MAX_WEEKS_BACK,
    half_life_weeks: float = PLAYER_HALF_LIFE_WEEKS,
) -> Optional[Dict[str, Any]]:
    usable = [
        row
        for row in (weekly_rows or [])
        if isinstance(row, dict)
        and row.get("week") is not None
        and sleeper.week_row_fantasy_points_ppr(row) is not None
        and (upto_week is None or int(row["week"]) <= int(upto_week))
    ]
    if not usable:
        return None
    usable.sort(key=lambda row: int(row["week"]))
    reference_week = int(upto_week) if upto_week is not None else int(usable[-1]["week"])
    recent = [
        row
        for row in usable
        if 0 <= reference_week - int(row["week"]) < max(1, int(max_weeks_back))
    ]
    if not recent:
        return None
    # A played week Sleeper omitted ``pts_ppr`` for is a real 0, not a DNP
    # (see ``sleeper.week_row_played``); a true DNP never reaches here.
    values_by_week = {int(row["week"]): float(sleeper.week_row_fantasy_points_ppr(row)) for row in recent}
    weighted = _weighted_mean(values_by_week, reference_week, half_life_weeks)
    if weighted is None:
        return None
    points = list(values_by_week.values())
    return {
        "weighted_avg_ppr": weighted,
        "simple_avg_ppr": sum(points) / len(points),
        "games_played": len(points),
        "stdev_ppr": _stdev(points),
        "weeks_used": sorted(values_by_week.keys()),
    }


def _player_identity_fields(player: Dict[str, Any]) -> Dict[str, Any]:
    """Canonical identity context for one Sleeper player row — added so a
    caller (the external content-bot API: ``services/mobile_api_service.py``'s
    ``/v1/external/*`` routes) never has to run its own separate name/id
    join against a second player index; Sleeper's own ``player_id`` already
    *is* this app's canonical player id (see ``modules.player_identity``'s
    ``SUPPORTED_DIRECT_PLATFORMS``), so every field below is read straight
    off the same ``players`` dict ``project_player_week`` already has in
    hand — no new fetch, no guessing by name.

    ``display_name`` falls back to ``first_name``/``last_name`` only when
    Sleeper's own ``full_name`` is missing. ``active``/``roster_status``/
    ``injury_status`` are Sleeper's own typed fields, passed through
    honestly (``None`` when Sleeper has nothing on record) — never inferred
    from projection status.
    """

    full_name = player.get("full_name")
    if not full_name:
        first = str(player.get("first_name") or "").strip()
        last = str(player.get("last_name") or "").strip()
        full_name = f"{first} {last}".strip() or None
    return {
        "display_name": str(full_name) if full_name else None,
        "active": player.get("active") if player.get("active") is not None else None,
        "roster_status": player.get("status") or None,
        "injury_status": player.get("injury_status") or None,
    }


def _confidence_label(games_played: int, defense_has_signal: bool) -> str:
    if games_played >= MIN_GAMES_FOR_FULL_CONFIDENCE and defense_has_signal:
        return "high"
    if games_played >= 2:
        return "medium"
    return "low"


def _band_half_width(trend: Dict[str, Any], *, defense_has_signal: bool) -> float:
    games_played = trend["games_played"]
    stdev = trend.get("stdev_ppr")
    if stdev is not None:
        base = stdev
    else:
        # Single-game sample: no variance to measure — fall back to a
        # fraction of the observed average rather than pretending the one
        # data point is exact.
        base = max(trend["weighted_avg_ppr"] * 0.5, _MIN_BAND_HALF_WIDTH)

    # Small-sample penalty: widen further the fewer games we have to go on.
    if games_played < MIN_GAMES_FOR_FULL_CONFIDENCE:
        shortfall = MIN_GAMES_FOR_FULL_CONFIDENCE - games_played
        base *= 1.0 + (0.25 * shortfall)

    if not defense_has_signal:
        base *= 1.15

    return max(base, _MIN_BAND_HALF_WIDTH)


# ---------------------------------------------------------------------------
# Projections v2 (2026-10): usage-based empirical-Bayes baseline
# ---------------------------------------------------------------------------
#
# Built bottom-up from our own player data; Sleeper's projections are never an
# input (they are only the benchmark in the backtest). v3 (2026-10): every
# constant below was fit or tuned on the 2021-2025 seasons and validated by
# walk-forward evaluation (each season scored with constants fit only on
# earlier seasons; 2026 weeks 4-6 as the frozen holdout), see
# docs/projections-v3-walkforward.md. v2 was tuned on 2024 alone.
#
# 1. Volume-implied points. A per-position linear map from a game's opportunity
#    (pass attempts, carries, targets) to PPR points, fit on 2021-2025 games
#    (``_V2_USAGE_COEF``: intercept, then one coefficient per usage feature in
#    ``_V2_USAGE_FEATURES`` order). The player's expected opportunity is the
#    recency-weighted mean of his prior games' volume-implied points.
# 2. Efficiency, regressed. What a player scored above/below his volume-implied
#    points (TDs, yards per touch, ...) is mostly noise over a few games, so
#    only ``n / (n + k)`` of the recency-weighted residual is kept, with
#    ``n`` = games played and ``k`` tuned per position (empirical-Bayes
#    shrinkage toward "average efficiency"). One game cannot swing the number.
# 3. Honest range. Half-widths come from the observed absolute error of this
#    exact estimator over 2021-2025, as a piecewise-linear function of the estimate
#    (per position), times empirical 16th/84th percentile multipliers per
#    sample-size bucket, so the low-high range is a 68% interval.
#
# Layers that were backtested and did NOT beat the plain estimator out of
# sample, and so are not applied: the opponent-defense multiplier, the
# team-QB-quality multiplier, a small-sample uplift, a returning-from-absence
# ramp-up, and an affine bias correction. The opponent/QB-quality signals are
# still computed and returned in ``basis`` as context, flagged
# ``*_applied: False``.

_V2_USAGE_FEATURES: Dict[str, tuple] = {
    "QB": ("pass_attempts", "rush_attempts"),
    "RB": ("rush_attempts", "targets"),
    "WR": ("targets", "rush_attempts"),
    "TE": ("targets", "rush_attempts"),
    "K": (),
}
_V2_USAGE_COEF: Dict[str, tuple] = {
    "QB": (-0.1018, 0.4010, 0.9250),
    "RB": (-0.2742, 0.6865, 1.3894),
    "WR": (-0.0725, 1.7261, 0.9411),
    "TE": (0.0395, 1.7234, 1.1462),
    "K": (7.7969,),
}
# (usage half-life weeks | None, efficiency-residual half-life weeks | None, k).
# v3: one pooled setting for QB/RB/WR/TE (per-position values did not beat it
# out of sample, see docs/projections-v3-walkforward.md). K has no usage
# features, so only its shrinkage ``k`` matters.
_V2_SHRINKAGE: Dict[str, tuple] = {
    "QB": (6.0, 6.0, 8.0),
    "RB": (6.0, 6.0, 8.0),
    "WR": (6.0, 6.0, 8.0),
    "TE": (6.0, 6.0, 8.0),
    "K": (None, None, 48.0),
}
# Per position: (estimate knots, mean absolute error at those knots).
_V2_ERROR_SCALE: Dict[str, tuple] = {
    "QB": ((3.76, 12.97, 15.49, 17.49, 20.71), (4.91, 6.20, 5.81, 6.14, 6.69)),
    "RB": ((0.17, 2.21, 5.42, 10.23, 16.34), (1.16, 2.72, 4.20, 5.62, 6.80)),
    "WR": ((0.39, 2.38, 5.23, 9.23, 15.07), (1.24, 2.82, 4.12, 5.41, 6.87)),
    "TE": ((0.15, 1.06, 2.52, 5.25, 10.55), (0.61, 1.62, 2.58, 3.94, 5.52)),
    "K": ((7.50, 7.70, 7.82, 7.93, 8.16), (3.74, 3.84, 3.72, 3.51, 3.88)),
}
# Position -> (16th percentile, 84th percentile) of error / scale. v3 fits
# these per position (v2 fit them per sample-size bucket): per-position
# coverage was off by up to 11 points under the bucket version.
_V2_INTERVAL_Z: Dict[str, tuple] = {
    "QB": (-1.209, 1.284),
    "RB": (-0.979, 1.288),
    "WR": (-1.039, 1.208),
    "TE": (-0.903, 1.234),
    "K": (-1.257, 1.162),
}
# v3.1: the single per-position multipliers above under-cover high-estimate
# players (the ones people actually start): errors grow faster with the estimate
# than the 5-knot scale captures. 68% coverage on the "relevant players" pool was
# QB 67 / RB 61 / WR 60 / TE 53 (2022-26 walk-forward, out of sample). These are
# the 16th/84th percentiles of error / scale in five estimate quintiles per
# position (same data, ``scripts/projection_walkforward.py``), interpolated.
# Per position: (estimate knots, low z at knots, high z at knots).
_V2_INTERVAL_Z_KNOTS: Dict[str, tuple] = {
    "QB": ((2.87, 13.09, 15.52, 17.36, 19.89), (-0.717, -1.163, -1.263, -1.183, -1.339), (1.643, 1.393, 1.34, 1.218, 1.118)),
    "RB": ((0.05, 2.10, 5.21, 10.17, 15.78), (-0.318, -0.785, -1.093, -1.225, -1.361), (1.163, 1.427, 1.28, 1.325, 1.193)),
    "WR": ((0.29, 2.28, 5.13, 9.12, 14.28), (-0.527, -0.88, -1.152, -1.229, -1.404), (1.251, 1.103, 1.152, 1.295, 1.165)),
    "TE": ((0.04, 1.04, 2.42, 5.08, 9.93), (-0.399, -0.717, -0.967, -1.178, -1.319), (1.0, 1.184, 1.152, 1.449, 1.276)),
    "K": ((7.19, 7.5, 7.69, 7.88, 8.19), (-1.105, -1.211, -0.989, -1.25, -1.271), (1.508, 1.215, 1.382, 1.35, 1.155)),
}
# Availability multipliers for the player's NEXT game come from the one injury
# table (modules.injury_status): Out/IR/PUP/NFI/Suspended are certain zeros;
# Doubtful/Questionable/Probable are prior-based play probabilities (NOT
# backtested: Sleeper does not publish point-in-time injury history, so those
# rows are flagged ``calibrated=False``). A reserve list keeps a player out at
# least ``injury_status.RESERVE_MIN_GAMES_OUT`` games.
_V2_DOUBTFUL_MULTIPLIER = injury_status.ROWS_BY_KEY["doubtful"].p_play
_V2_QUESTIONABLE_MULTIPLIER = injury_status.ROWS_BY_KEY["questionable"].p_play
_V2_RESERVE_MIN_GAMES_OUT = injury_status.RESERVE_MIN_GAMES_OUT

# A Questionable player who DOES play scores less than his usage baseline says.
# v3.3: refit on the 2021-26 nflverse point-in-time replay
# (docs/audits/2026-11-projections-backtest.md, 1,250 Questionable player-weeks that
# played): actual / unadjusted baseline was 0.94 pooled (0.88, 0.95, 0.95, 0.98, 0.97 in
# 2022-26; 0.90 for baselines >= 12 points), so the earlier 0.87 was low for the recent
# seasons. This is a conditional-on-playing factor and is separate from ``p_play`` (the
# chance he plays at all: 0.70 measured, see ``injury_status``); expected points are
# p_play x this x the baseline (0.70 x 0.95 = 0.67 vs 0.68 measured). Doubtful players who played came out at ~1.0 and the practice-limited
# tag is not in Sleeper's feed, so neither gets a factor.
_V2_QUESTIONABLE_PLAYS_FACTOR = 0.95

# --- v3.3 participation prior (docs/audits/2026-11-projections-backtest.md) ---
# A player who missed some of his team's last games and carries NO injury designation
# (healthy scratch, role loss, slow return, unreported injury) is far less likely to
# play, and his baseline still reflects the games he did play. Measured on 2021-26
# (21,000 healthy-designated player-weeks with an estimate >= 1): the share of the
# team's last 4 games he missed -> actual / estimate, normalised to a regular's 1.0
# (never above it, so regulars are untouched). Stable by season (a player who missed
# all 4 plays 35-56% of the time every year).
PARTICIPATION_WINDOW_GAMES = 4
PARTICIPATION_MIN_WINDOW_GAMES = 2
# (max share of the window missed, multiplier on the baseline), compared with <=.
_PARTICIPATION_FACTORS = ((0.0, 1.0), (0.34, 0.89), (0.67, 0.758), (0.99, 0.669), (1.0, 0.331))
# A multiplier below this also drops the low end of the range to 0 (he may not play).
_PARTICIPATION_ZERO_LOW_BELOW = 0.85

# --- v3.3 durability for FUTURE games ----------------------------------------------
# The projection of a game several weeks away (the rest-of-season view in
# ``GET /v1/players/{id}/schedule``) used to assume the player is available. Measured
# 2021-26 on healthy-designated players with an estimate >= 4: the share who play the
# game k team games ahead, relative to the next game (k=0), by position. Rest-of-season
# totals built from the old numbers over-projected by 12-22% (bias 22% of actual at
# week 1, 15% at week 5). Knots are (games ahead, relative P(play)); linear between,
# flat beyond the last. Applied only to games AFTER the next one: the next game keeps
# its MAE-validated behaviour (availability handles its designation).
_DURABILITY_KNOTS: Dict[str, tuple] = {
    "QB": ((0.0, 1.0), (1.5, 0.903), (3.9, 0.822), (7.4, 0.777), (12.4, 0.716)),
    "RB": ((0.0, 1.0), (1.5, 0.928), (3.9, 0.877), (7.4, 0.851), (12.5, 0.802)),
    "WR": ((0.0, 1.0), (1.5, 0.933), (3.9, 0.874), (7.4, 0.845), (12.5, 0.811)),
    "TE": ((0.0, 1.0), (1.5, 0.922), (3.9, 0.875), (7.4, 0.839), (12.5, 0.821)),
    # v3.4 kickers (2016-25, 4,000+ kickers with a field-goal attempt, share still on the field k games later
    # relative to the next game): kickers are rarely hurt but are cut / replaced, so rest-of-season totals were
    # +11.7% over. Same measurement on QB/RB/WR/TE reproduces the knots above within 2 points.
    "K": ((0.0, 1.0), (1.5, 0.962), (3.9, 0.930), (7.4, 0.900), (12.4, 0.860)),
}


# --- v3.4 mean-calibrated estimate -----------------------------------------------------------
# ``point_estimate`` is MAE-optimal (median-like: fantasy points are right-skewed), so a lineup
# built from it is light: summed over a 9-starter lineup it under-projects the team total by 6-8
# points. ``mean_estimate`` is the same projection times a per-position lift (ratio of mean actual
# to mean estimate over the top-N pool incl. non-appearances). Walk-forward (each season 2022-26 scored
# with the lift fit on the seasons before it, 2016 on) the lifts stay at QB 1.025 / RB 1.045-1.05 / WR
# 1.066-1.074 / TE 1.13-1.14 and the pool bias goes from -0.42..-0.93 to -0.35..+0.17 points; the constants
# are the 2021-26 pooled fit. Use it wherever projections are SUMMED (team totals, win probability, trade
# lineup totals); keep ``point_estimate`` for single-player start/sit, where the median-like number has the
# better MAE, and for rest-of-season sums (the durability knots below were fit so that point-estimate totals are
# unbiased, so a lifted rest-of-season total would run 5% high).
MEAN_LIFT: Dict[str, float] = {"QB": 1.02, "RB": 1.05, "WR": 1.07, "TE": 1.15, "K": 1.0}

# --- v3.4 new-team prior -----------------------------------------------------------------------
# A RB/WR/TE whose last game was for another team is projected from his old team's usage. Backtest
# 2016-26 (about 700 movers with an estimate >= 4): before his first game for the new team he scores
# 0.76 of the estimate (played 77-81%, vs 93% for everyone else; the same in 2016-22 and 2023-26),
# after one game 0.91-0.96, after two 1.0. The loss is concentrated where the role is unclear:
# depth-1 players 0.87-0.95, depth 2+ 0.64. The prior is therefore ``1 - cut(role) x decay(games with
# the new team)``: the cut by depth-chart role (clear role = small, unclear = large, unknown =
# between) and the decay by how many games he has already played for the new team (weeks 1-3 of a
# new season for a player who moved in the offseason). QB movers were not over-projected (0.97).
_NEW_TEAM_POSITIONS = ("RB", "WR", "TE")
_NEW_TEAM_DECAY = ((0.0, 1.0), (1.0, 0.3), (2.0, 0.0))
_NEW_TEAM_CUT_DEPTH1 = 0.08
_NEW_TEAM_CUT_BACKUP = 0.36
_NEW_TEAM_CUT_UNKNOWN = 0.22


def _interp(x: float, xs: tuple, ys: tuple) -> float:
    if x <= xs[0]:
        return float(ys[0])
    if x >= xs[-1]:
        return float(ys[-1])
    for index in range(1, len(xs)):
        if x <= xs[index]:
            span = xs[index] - xs[index - 1]
            frac = (x - xs[index - 1]) / span if span else 0.0
            return float(ys[index - 1] + frac * (ys[index] - ys[index - 1]))
    return float(ys[-1])


def _v2_weight(age: int, half_life: Optional[float]) -> float:
    return 1.0 if not half_life else 0.5 ** (age / float(half_life))


def _row_number(row: Dict[str, Any], key: str) -> float:
    # Sleeper omits zero-valued stat keys, so an absent usage key is a real 0.
    try:
        value = float(row.get(key) or 0.0)
    except (TypeError, ValueError):
        return 0.0
    return value if value == value else 0.0


def _player_usage_trend(
    weekly_rows: List[Dict[str, Any]],
    *,
    position: str,
    upto_week: Optional[int],
) -> Optional[Dict[str, Any]]:
    """v2 baseline for one player from played weeks ``<= upto_week`` only."""

    played: Dict[int, Dict[str, Any]] = {}
    for row in weekly_rows or []:
        if not isinstance(row, dict) or row.get("week") is None:
            continue
        if upto_week is not None and int(row["week"]) > int(upto_week):
            continue
        if sleeper.week_row_fantasy_points_ppr(row) is None:
            continue
        played[int(row["week"])] = row
    if not played:
        return None
    features = _V2_USAGE_FEATURES[position]
    coef = _V2_USAGE_COEF[position]
    usage_half_life, residual_half_life, k = _V2_SHRINKAGE[position]
    weeks = sorted(played)
    reference = int(upto_week) if upto_week is not None else weeks[-1]
    sum_u = sum_ru = sum_r = sum_rr = 0.0
    points: List[float] = []
    for week in weeks:
        row = played[week]
        actual = float(sleeper.week_row_fantasy_points_ppr(row))
        implied = coef[0] + sum(c * _row_number(row, f) for c, f in zip(coef[1:], features))
        age = max(0, reference - week)
        wu = _v2_weight(age, usage_half_life)
        wr = _v2_weight(age, residual_half_life)
        sum_u += wu
        sum_ru += wu * implied
        sum_r += wr
        sum_rr += wr * (actual - implied)
        points.append(actual)
    games = len(weeks)
    implied_mean = sum_ru / sum_u
    residual_mean = sum_rr / sum_r
    shrink = games / (games + k)
    baseline = implied_mean + shrink * residual_mean
    recent_weeks = weeks[-PLAYER_MAX_WEEKS_BACK:]
    recent_weights = [_v2_weight(max(0, reference - w), PLAYER_HALF_LIFE_WEEKS) for w in recent_weeks]
    recent_values = [float(sleeper.week_row_fantasy_points_ppr(played[w])) for w in recent_weeks]
    return {
        "baseline_ppr": baseline,
        "usage_implied_ppr": implied_mean,
        "efficiency_adjustment_ppr": shrink * residual_mean,
        "efficiency_weight": shrink,
        "weighted_avg_ppr": sum(w * v for w, v in zip(recent_weights, recent_values)) / sum(recent_weights),
        "simple_avg_ppr": sum(points) / games,
        "games_played": games,
        "recent_games": len(recent_weeks),
        "stdev_ppr": _stdev(points),
        "weeks_used": recent_weeks,
    }


def _v2_confidence(games_played: int) -> str:
    if games_played >= 4:
        return "high"
    if games_played >= 2:
        return "medium"
    return "low"


def _v2_range(estimate: float, position: str, confidence: str) -> tuple:
    knots, errors = _V2_ERROR_SCALE[position]
    scale = _interp(estimate, knots, errors)
    # ``confidence`` is kept in the signature (callers pass it) but the v3
    # interval multipliers are per position.
    z_knots, z_lows, z_highs = _V2_INTERVAL_Z_KNOTS[position]
    z_low = _interp(estimate, z_knots, z_lows)
    z_high = _interp(estimate, z_knots, z_highs)
    return max(0.0, estimate + z_low * scale), max(0.0, estimate + z_high * scale)


# v3.4 high-end trim for low estimates (``_high_scale``): the share of the (point estimate -> high) distance kept so
# that P(actual > high) is the nominal 16%. Fit on 2016-22 point-in-time rows (78,000 player-weeks, non-appearances
# included) in estimate buckets per position, validated on 2023-26 (miss rate moves from 1-12% toward 16%). Only
# trims (<= 1.0): the top tier's slightly narrow high end is left alone. Knots: (point estimate, share kept).
_HIGH_SCALE_KNOTS: Dict[str, tuple] = {
    "QB": ((0.4, 0.25), (1.7, 0.25), (3.2, 0.40), (4.9, 0.83), (7.7, 0.95), (11.4, 1.0)),
    "RB": ((0.4, 0.30), (1.8, 0.40), (3.3, 0.68), (5.0, 0.80), (7.5, 0.90), (11.0, 1.0)),
    "WR": ((0.4, 0.30), (1.8, 0.58), (3.3, 0.90), (5.0, 0.95), (7.5, 0.95), (10.9, 1.0)),
    "TE": ((0.5, 0.25), (1.75, 0.43), (3.3, 0.70), (5.0, 0.78), (7.3, 1.0), (10.4, 1.0)),
}


def _high_scale(position: str, estimate: float) -> float:
    knots = _HIGH_SCALE_KNOTS.get(position)
    if not knots:
        return 1.0
    xs, ys = zip(*knots)
    return min(1.0, _interp(float(estimate), xs, ys))


def _games_ahead(schedule: List[Dict[str, Any]], week: int) -> int:
    """Unplayed games on this team's schedule strictly before ``week``."""

    return sum(
        1
        for row in schedule
        if int(row["week"]) < int(week) and not row.get("bye") and not row.get("played")
    )


# A QB the depth chart lists behind a healthy starter plays only when the
# starter is hurt or pulled. His usage-based baseline reflects past starts, not
# the role he has now (Brissett, 8 starts, was projected 16.2 over the
# depth-chart-1 Minshew at 10.3). This prior is uncalibrated, like the
# game-time probabilities above, so the range and confidence say so.
BACKUP_QB_PLAY_SHARE = 0.2


# Share of a hurt starter's production a depth-chart backup inherits when the
# starter misses the game. Uncalibrated priors (no backtest yet), like the
# backup-QB share above: a lead back's carries and receiving work split with
# the rest of the backfield, a tight end's routes go mostly to the next TE,
# and a receiver's targets spread across the whole group.
HANDCUFF_INHERIT_SHARE = {"RB": 0.65, "TE": 0.6, "WR": 0.4}


def _depth_order(player: Dict[str, Any]) -> Optional[int]:
    try:
        return int(float(player.get("depth_chart_order")))
    except (TypeError, ValueError):
        return None


_TEAM_POSITION_INDEX: Optional[tuple] = None  # (players dict, its length, index): one entry, replaced whole (thread-safe)


def _team_position_index(players: Dict[str, Any]) -> Dict[tuple, List[tuple]]:
    """``(team, POSITION) -> [(player_id, row), ...]`` in the lookup's own order.

    ``_role_adjustment`` asks "who is ahead of him at his position on his team" once per
    projected player; scanning the whole player pool each time made a lineup build O(players x
    roster). The lookup dict is built once per request and not mutated while projecting, so the
    index is kept by identity and size (a different or resized dict rebuilds it)."""

    global _TEAM_POSITION_INDEX
    held = _TEAM_POSITION_INDEX
    if held is not None and held[0] is players and held[1] == len(players):
        return held[2]
    index: Dict[tuple, List[tuple]] = {}
    for pid, other in players.items():
        index.setdefault((str(other.get("team") or ""), str(other.get("position") or "").upper()), []).append(
            (pid, other)
        )
    _TEAM_POSITION_INDEX = (players, len(players), index)
    return index


def _role_adjustment(player: Dict[str, Any], players: Dict[str, Any]) -> Dict[str, Any]:
    """Role layer, from the depth chart and the teammate ahead of him.

    * QB behind a depth-chart starter: a multiplier (his usage baseline
      reflects past starts, not the role he has now).
    * RB / WR / TE behind a teammate at the same position who is Out or
      Doubtful: a handcuff. The starter's absence is a share of production
      the backup inherits, so the role is returned as ``handcuff_starter_out``
      with the starter's play probability and the inherited share; the
      projection mixes the backup's usual output with that inheritance by the
      probability the starter misses (``project_player_week``).
    """

    none = {"multiplier": 1.0, "reason": None, "applied": False, "starter_player_id": None}
    position = str(player.get("position") or "").upper()
    if position not in ("QB", "RB", "WR", "TE"):
        return none
    order = _depth_order(player)
    team = player.get("team")
    if order is None or order < 2 or not team:
        return none
    ahead: List[tuple] = []
    for pid, other in _team_position_index(players).get((str(team), position), ()):
        if other is player:
            continue
        other_order = _depth_order(other)
        if other_order is None or other_order >= order:
            continue
        ahead.append((other_order, str(pid), other))
    if not ahead:
        return none
    # The teammate directly ahead of him on the depth chart.
    _other_order, pid, other = max(ahead, key=lambda item: item[0])
    cls = injury_status.classify(str(other.get("status") or ""), str(other.get("injury_status") or ""))
    if position != "QB":
        if cls.p_play >= 1.0 and not cls.ruled_out:
            return none  # a healthy starter keeps his workload
        miss = 1.0 if cls.ruled_out else 1.0 - float(cls.p_play)
        return {
            "multiplier": 1.0,
            "reason": "handcuff_starter_out",
            "applied": True,
            "starter_player_id": pid,
            "starter_p_miss": round(miss, 3),
            "inherit_share": HANDCUFF_INHERIT_SHARE[position],
            "uncalibrated": True,
        }
    if cls.ruled_out:
        return none  # the starter is out, so this QB is the one playing
    # The backup plays in the games the starter does not: a Doubtful starter (p_play 0.15) leaves his backup about 85 percent of the snaps, not the
    # 20 percent a healthy starter's backup sees. Never below the garbage-time floor.
    share = max(BACKUP_QB_PLAY_SHARE, 1.0 - float(cls.p_play))
    return {
        "multiplier": round(min(1.0, share), 3),
        "reason": "backup_qb",
        "applied": True,
        "starter_player_id": pid,
    }


def _handcuff_estimate(
    own_scored: float,
    role: Dict[str, Any],
    players: Dict[str, Any],
    *,
    season: int,
    week: int,
    weekly_stats: Optional[Dict[str, Any]],
    scoring_settings: Optional[Dict[str, Any]],
) -> Dict[str, Any]:
    """The handcuff's expected points with the starter's absence priced in.

    ``own_scored`` is his usual (league-scored) baseline. If the starter misses
    (probability ``starter_p_miss``) he inherits ``inherit_share`` of the
    starter's own baseline, never less than his usual output:

        expected = (1 - p_miss) * own + p_miss * max(own, share * starter)

    When the starter's history cannot be read there is nothing to inherit
    from, so the estimate stays at his usual baseline and says so."""

    out = {"estimate": own_scored, "starter_baseline_ppr": None, "inherited_ppr": None}
    starter_id = str(role.get("starter_player_id") or "")
    starter = players.get(starter_id) or {}
    position = str(starter.get("position") or "").upper()
    if not starter_id or position not in HANDCUFF_INHERIT_SHARE:
        return out
    rows = None
    if weekly_stats is not None:
        entry = weekly_stats.get(starter_id)
        if isinstance(entry, dict):
            rows = entry.get("weekly")
    if rows is None:
        rows = sleeper.cached_season_player_weekly(starter_id, season)
    if not rows:
        return out
    as_of = _most_recent_played_week(rows, before_week=week)
    trend = _player_usage_trend(rows, position=position, upto_week=as_of)
    if trend is None:
        return out
    raw = _calibrated_baseline(trend["baseline_ppr"], position)
    adjustment = _scoring_adjustment(rows, position, scoring_settings, as_of)
    starter_scored, _lo, _hi = projection_calibration.apply_scoring_to_projection(max(0.0, raw), 0.0, 0.0, adjustment)
    inherited = float(role["inherit_share"]) * starter_scored
    miss = float(role["starter_p_miss"])
    out["estimate"] = (1.0 - miss) * own_scored + miss * max(own_scored, inherited)
    out["starter_baseline_ppr"] = round(starter_scored, 2)
    out["inherited_ppr"] = round(inherited, 2)
    return out


def _availability_adjustment(player: Dict[str, Any], games_ahead: int) -> Dict[str, Any]:
    """Availability layer: roster/injury status -> multiplier on the estimate."""

    status = str(player.get("status") or "")
    injury = str(player.get("injury_status") or "")
    label = rankings.injury_display_label(status, injury) or None
    cls = injury_status.classify(status, injury)
    multiplier = 1.0
    reason = None
    if cls.ruled_out:
        if cls.kind in ("reserve", "season_ending", "inactive"):
            if games_ahead < injury_status.RESERVE_MIN_GAMES_OUT:
                multiplier, reason = 0.0, "reserve_list"
        elif games_ahead == 0:
            multiplier, reason = 0.0, "suspended" if cls.suspended else "ruled_out"
    elif games_ahead == 0 and cls.p_play < 1.0:
        multiplier, reason = cls.p_play, cls.row.key if cls.row.key != "unknown" else "questionable"
    return {
        "injury_label": label,
        "multiplier": multiplier,
        "reason": reason,
        "applied": multiplier != 1.0,
        # Zeros for confirmed-out statuses are certain; game-time probabilities
        # are priors that could not be backtested (no point-in-time injury data).
        "calibrated": reason is None or cls.row.calibrated,
    }


def _questionable_plays_adjustment(player: Dict[str, Any], games_ahead: int) -> Dict[str, Any]:
    """Conditional-on-playing factor for a Questionable designation (next game only)."""

    cls = injury_status.classify(str(player.get("status") or ""), str(player.get("injury_status") or ""))
    applies = games_ahead == 0 and not cls.ruled_out and cls.row.key == "questionable"
    return {
        "multiplier": _V2_QUESTIONABLE_PLAYS_FACTOR if applies else 1.0,
        "applied": applies,
    }


_GAME_DURATION_SECONDS = 4 * 3600


def _stats_cover_game(game_row: Dict[str, Any], stats_built_at: Optional[float]) -> bool:
    """True unless the stats aggregate was built before this game could have finished."""

    if stats_built_at is None:
        return True
    kickoff = game_row.get("kickoff_at")
    if not kickoff:
        return True
    try:
        from datetime import datetime

        started = datetime.fromisoformat(str(kickoff).replace("Z", "+00:00")).timestamp()
    except (TypeError, ValueError):
        return True
    return float(stats_built_at) >= started + _GAME_DURATION_SECONDS


def _participation_adjustment(
    player: Dict[str, Any],
    position: str,
    schedule: List[Dict[str, Any]],
    weekly_rows: List[Dict[str, Any]],
    week: int,
    games_ahead: int,
    stats_through_week: Optional[int],
    stats_built_at: Optional[float] = None,
    inactive_weeks: Optional[Iterable[int]] = None,
) -> Dict[str, Any]:
    """Participation prior for the NEXT game: how many of his team's last completed games (up to
    ``PARTICIPATION_WINDOW_GAMES``) did he not appear in?

    Only counts a missed game when the weekly stats for that week are known to be loaded
    (``stats_through_week``) and, when the cache build time is known, only for games that had finished
    (kickoff + 4 h) before that build; with no such guarantee nothing is applied, so a stale stats cache can
    never read as "everyone missed last week". Players carrying an injury designation keep the availability layer
    (no double counting); K is not adjusted."""

    none = {"multiplier": 1.0, "applied": False, "missed": None, "window": None}
    if games_ahead != 0 or position not in ("QB", "RB", "WR", "TE"):
        return none
    cls = injury_status.classify(str(player.get("status") or ""), str(player.get("injury_status") or ""))
    if cls.ruled_out or cls.p_play < 1.0:
        return none
    if stats_through_week is None:
        return _confirmed_scratch_adjustment(schedule, week, inactive_weeks, none)
    completed = sorted(
        (
            int(row["week"])
            for row in schedule
            if not row.get("bye")
            and row.get("played")
            and int(row["week"]) < int(week)
            and int(row["week"]) <= int(stats_through_week)
            and _stats_cover_game(row, stats_built_at)
        ),
        reverse=True,
    )[:PARTICIPATION_WINDOW_GAMES]
    if len(completed) < PARTICIPATION_MIN_WINDOW_GAMES:
        return none
    played = {
        int(row["week"])
        for row in weekly_rows or []
        if isinstance(row, dict) and row.get("week") is not None and sleeper.week_row_fantasy_points_ppr(row) is not None
    }
    missed = sum(1 for w in completed if w not in played)
    share = missed / len(completed)
    multiplier = next((m for cap, m in _PARTICIPATION_FACTORS if share <= cap + 1e-9), _PARTICIPATION_FACTORS[-1][1])
    return {
        "multiplier": multiplier,
        "applied": multiplier < 1.0,
        "missed": missed,
        "window": len(completed),
    }


def _confirmed_scratch_adjustment(
    schedule: List[Dict[str, Any]], week: int, inactive_weeks: Optional[Iterable[int]], none: Dict[str, Any]
) -> Dict[str, Any]:
    """Secondary participation signal, used only when the stats-coverage guard cannot vouch for the schedule rule
    (``stats_through_week`` unknown): the weeks Sleeper itself lists as the player's confirmed inactive games
    (``inactive_weeks`` on the weekly stats record). Sleeper lists only about 70% of healthy no-shows (10% of injured
    ones), so this is a lower bound on misses and is never the primary rule; when the schedule rule is available it
    already counts every one of these weeks (a listed inactive week has no played row), so nothing is added twice."""

    listed = {int(w) for w in (inactive_weeks or ()) if isinstance(w, (int, float))}
    if not listed:
        return none
    completed = sorted(
        (int(row["week"]) for row in schedule if not row.get("bye") and row.get("played") and int(row["week"]) < int(week)),
        reverse=True,
    )[:PARTICIPATION_WINDOW_GAMES]
    if len(completed) < PARTICIPATION_MIN_WINDOW_GAMES:
        return none
    missed = sum(1 for w in completed if w in listed)
    if not missed:
        return none
    share = missed / len(completed)
    multiplier = next((m for cap, m in _PARTICIPATION_FACTORS if share <= cap + 1e-9), _PARTICIPATION_FACTORS[-1][1])
    return {
        "multiplier": multiplier,
        "applied": multiplier < 1.0,
        "missed": missed,
        "window": len(completed),
        "source": "sleeper_inactive_weeks",
    }


def _new_team_adjustment(
    player: Dict[str, Any],
    position: str,
    team: Any,
    team_history: Optional[Sequence[Optional[str]]],
    games_ahead: int,
) -> Dict[str, Any]:
    """New-team prior (see ``_NEW_TEAM_DECAY``): ``team_history`` is the team code of each game he played,
    oldest first (last season's games, then this season's). ``None`` / empty / unknown teams switch it off."""

    none = {"multiplier": 1.0, "applied": False, "games_with_team": None, "cut": None}
    if position not in _NEW_TEAM_POSITIONS or not team or not team_history:
        return none
    current = str(team).strip().upper()
    codes = [str(t).strip().upper() if t else None for t in team_history]
    games_with_team = 0
    for code in reversed(codes):
        if code == current:
            games_with_team += 1
        else:
            break
    earlier = codes[: len(codes) - games_with_team]
    if not earlier or earlier[-1] is None or earlier[-1] == current:
        return none  # never moved (or the previous team is unknown): nothing to say
    depth = _depth_order(player)
    cut = _NEW_TEAM_CUT_UNKNOWN if depth is None else (_NEW_TEAM_CUT_DEPTH1 if depth <= 1 else _NEW_TEAM_CUT_BACKUP)
    xs, ys = zip(*_NEW_TEAM_DECAY)
    decay = _interp(float(games_with_team + max(0, games_ahead)), xs, ys)
    multiplier = 1.0 - cut * decay
    return {
        "multiplier": multiplier,
        "applied": multiplier < 0.995,
        "games_with_team": games_with_team,
        "cut": cut,
    }


def team_history_for_player(player_id: str, season: int) -> List[Optional[str]]:
    """Teams of the games a RB/WR/TE played last season and this season, oldest first, from the nflverse
    advanced-stats files the scheduled job already builds (``modules.nflverse_advanced_stats``; no QB or K
    rows). ``[]`` when a file or the player is missing: the new-team prior is then off, never guessed."""

    history: List[Optional[str]] = []
    try:
        from modules import nflverse_advanced_stats

        for year in (int(season) - 1, int(season)):
            data = nflverse_advanced_stats.weekly_for_sleeper_id(player_id, year)
            if not data.get("available"):
                continue
            for week in sorted(data.get("weeks") or {}):
                team = (data["weeks"][week] or {}).get("team")
                history.append(str(team) if team else None)
    except Exception:
        return []
    return history


def _durability_multiplier(position: str, games_ahead: int) -> float:
    """Relative chance a healthy player is available ``games_ahead`` team games from now (1.0 for the
    next game), by position; see ``_DURABILITY_KNOTS``."""

    knots = _DURABILITY_KNOTS.get(position)
    if not knots or games_ahead <= 0:
        return 1.0
    xs, ys = zip(*knots)
    return _interp(float(games_ahead), xs, ys)


# ---------------------------------------------------------------------------
# Public projection entry point
# ---------------------------------------------------------------------------


_PRIOR_SEASON_MAP_TTL_SECONDS = 6 * 60 * 60
_prior_season_map_cache: Dict[int, tuple] = {}


def prior_season_weekly_map(season: int) -> Dict[str, List[Dict[str, Any]]]:
    """Every player's weekly rows for the season BEFORE ``season`` (cached
    process-wide for hours: a completed season is immutable and the file read is
    the expensive part). Empty when that season is not on disk."""

    previous = int(season) - 1
    cached = _prior_season_map_cache.get(previous)
    now = time.time()
    if cached is not None and now - cached[0] < _PRIOR_SEASON_MAP_TTL_SECONDS:
        return cached[1]
    try:
        weekly = sleeper.cached_season_weekly_map(previous)
    except Exception:
        weekly = {}
    _prior_season_map_cache[previous] = (now, weekly)
    return weekly


def _calibrated_baseline(baseline_ppr: float, position: str) -> float:
    """The usage estimator's PPR baseline after the validated top-tier shrink
    (``projection_calibration.TOP_SHRINK``)."""

    return projection_calibration.shrink_top_tier(float(baseline_ppr), position)


def _scoring_adjustment(
    weekly_rows: List[Dict[str, Any]],
    position: str,
    scoring_settings: Optional[Dict[str, Any]],
    as_of_week: Optional[int],
) -> float:
    """Per-game (league scoring - PPR) points for this player, from his own
    played games up to ``as_of_week`` (see ``modules.projection_calibration``).
    0.0 when no scoring was given or it is PPR."""

    scoring = projection_calibration.numeric_scoring_settings(scoring_settings)
    if projection_calibration.is_ppr_scoring(scoring) or as_of_week is None:
        return 0.0
    played = [
        row
        for row in weekly_rows or []
        if isinstance(row, dict)
        and row.get("week") is not None
        and int(row["week"]) <= int(as_of_week)
        and sleeper.week_row_fantasy_points_ppr(row) is not None
    ]
    return projection_calibration.league_scoring_adjustment(
        played, position, scoring, reference_week=int(as_of_week)
    )


def project_player_week(
    player_id: str,
    week: int,
    season: Optional[int] = None,
    *,
    players: Optional[Dict[str, Any]] = None,
    player_weekly_rows: Optional[List[Dict[str, Any]]] = None,
    defense_strength: Optional[Dict[str, Dict[str, Dict[str, Any]]]] = None,
    team_qb_quality: Optional[Dict[str, Dict[str, Any]]] = None,
    weekly_stats: Optional[Dict[str, Dict[str, Any]]] = None,
    team_qb_pass_attempts_by_team: Optional[Dict[str, Dict[int, Dict[str, float]]]] = None,
    scoring_settings: Optional[Dict[str, Any]] = None,
    prior_weekly_rows: Optional[List[Dict[str, Any]]] = None,
    stats_through_week: Optional[int] = None,
    stats_built_at: Optional[float] = None,
    team_history: Optional[Sequence[Optional[str]]] = None,
    inactive_weeks: Optional[Iterable[int]] = None,
) -> Dict[str, Any]:
    """A first-pass real weekly point projection for one player, one week.

    ``team_history`` (team of each game he played, oldest first; see ``team_history_for_player``) switches on the
    new-team prior for RB/WR/TE; ``None`` or empty leaves it off. When ``player_weekly_rows`` is not injected the
    history is read from the nflverse advanced-stats files. ``inactive_weeks`` (Sleeper's confirmed inactive weeks
    for this player) is the secondary participation signal used only when ``stats_through_week`` is unknown.

    ``stats_through_week`` is the highest week whose weekly stats are known to be fully loaded (see
    ``sleeper.complete_stats_through_week``). It is what lets the participation prior treat "no played row"
    as a real missed game; ``None`` (unknown) switches that prior off. Defaults to the on-disk completeness
    manifest of that season's stats cache.

    ``prior_weekly_rows`` (last season's rows for this player) seed the
    estimator so week 1 has a projection and weeks 2-4 improve
    (``projection_calibration.seed_with_prior_season``). When
    ``player_weekly_rows`` is not injected they are read from the cached prior
    season; an injecting caller passes them (or none) explicitly.

    ``scoring_settings`` (a Sleeper league's ``scoring_settings``) converts
    the PPR estimate to that league's scoring at the source: the player's own
    recency-weighted per-game (league - PPR) difference is added to the point
    estimate and the band (``projection_calibration.league_scoring_adjustment``;
    validated: projected-vs-actual league-points bias -1.11 -> -0.58, MAE
    6.571 -> 6.436). Without it the output is PPR, exactly as before, and
    ``basis.league_scoring_applied`` is False.

    Always returns a dict with a ``status`` key:

    - ``"ok"`` — a projection was produced. Carries ``point_estimate``,
      ``low``, ``high`` (all PPR points), ``confidence`` ("low"/"medium"/
      "high"), ``opponent``, and a ``basis`` dict explaining the inputs.
    - ``"bye_week"`` — the player's team has no game that week. No point
      estimate is returned (never a fabricated 0).
    - ``"no_opponent"`` / ``"no_schedule_data"`` — the schedule has no game
      on record for that team/week (also no fabricated 0).
    - ``"insufficient_player_data"`` — no usable recent-week production to
      build a trend from (new player, or none played the relevant weeks
      yet). No projection is fabricated from nothing.
    - ``"unsupported_position"`` — position isn't one of QB/RB/WR/TE/K (no
      recent-scoring-trend projection is attempted for DEF/IDP). A kicker
      (K) still gets a real ``"ok"`` projection from his own recent-scoring
      trend; he just never gets an opponent-defense-strength multiplier
      (``basis.opponent_defense_has_signal`` is always ``False`` for K — see
      ``OFFENSIVE_POSITIONS``'s docstring comment for why), so his
      confidence can reach at most "medium", never "high".
    - ``"unknown_player"`` / ``"no_team"`` — player not found, or has no
      current team (free agent/retired) so no schedule applies.

    For WR/TE only (see ``TEAM_QB_QUALITY_POSITIONS``), the point estimate
    is additionally nudged by the player's own team's starting-QB-quality
    tier relative to league average (``basis.team_qb_quality_multiplier``,
    bounded by ``_TEAM_QB_QUALITY_MULTIPLIER_BOUNDS`` — see
    ``_team_qb_quality_multiplier``/``modules.rankings.team_starting_qb_quality``).
    QB and RB projections are completely unaffected by this signal — it is
    never computed, let alone applied, for those positions.

    ``season`` defaults to the canonical active Sleeper season
    (``modules.sleeper.default_player_stats_season``). ``players``,
    ``player_weekly_rows``, ``defense_strength``, ``team_qb_quality``, and
    ``weekly_stats`` may be injected (tests, or a caller batching many
    players who already has these in hand); each otherwise defaults to the
    real cached source. ``weekly_stats`` is only ever read for WR/TE (to
    default-compute ``team_qb_quality`` and the optional
    ``team_qb_situation_changed_recently`` basis flag) — it is never
    fetched at all for QB/RB/K.

    ``team_qb_pass_attempts_by_team`` (see
    ``team_qb_pass_attempts_by_week``) lets a caller looping over many
    players and/or many weeks skip this function's own internal, otherwise
    repeated, full scan of ``players`` for the
    ``team_qb_situation_changed_recently`` basis flag — build it once up
    front and pass the same map into every call.
    """

    player_id = str(player_id)
    season = int(season) if season is not None else sleeper.default_player_stats_season()
    week = int(week)

    players = players if players is not None else sleeper.get_players()
    player = players.get(player_id)
    if not player:
        return {"status": "unknown_player", "player_id": player_id}

    position = str(player.get("position") or "").strip().upper()
    team = player.get("team")
    # Identity context (display name, active/roster/injury status) — same
    # canonical ``players`` row already resolved above, no new fetch. See
    # ``_player_identity_fields``'s own docstring for why this exists at
    # all: the external content-bot API attaches this to every response
    # branch below so a caller never has to run its own separate identity
    # join against a second player index.
    identity_fields = _player_identity_fields(player)

    if position not in PROJECTABLE_POSITIONS:
        return {
            "status": "unsupported_position",
            "player_id": player_id,
            "position": position or None,
            "team": str(team) if team else None,
            **identity_fields,
        }

    if not team:
        return {"status": "no_team", "player_id": player_id, "position": position, **identity_fields}

    schedule = nfl_schedule.team_schedule(str(team), season)
    matchup = next((row for row in schedule if int(row["week"]) == week), None)
    if matchup is None:
        return {
            "status": "no_schedule_data",
            "player_id": player_id,
            "position": position,
            "team": str(team),
            "week": week,
            "season": season,
            **identity_fields,
        }
    if matchup.get("bye"):
        return {
            "status": "bye_week",
            "player_id": player_id,
            "position": position,
            "team": str(team),
            "week": week,
            "season": season,
            "opponent": None,
            "is_home": None,
            "game_id": None,
            "kickoff_at": None,
            "bye": True,
            "played": False,
            **identity_fields,
        }
    opponent = matchup.get("opponent")
    if not opponent:
        return {
            "status": "no_opponent",
            "player_id": player_id,
            "position": position,
            "team": str(team),
            "week": week,
            "season": season,
            "is_home": matchup.get("is_home"),
            "game_id": matchup.get("game_id"),
            "kickoff_at": matchup.get("kickoff_at"),
            "bye": bool(matchup.get("bye")),
            "played": bool(matchup.get("played")),
            **identity_fields,
        }

    injected_rows = player_weekly_rows is not None
    if player_weekly_rows is not None:
        weekly_rows = player_weekly_rows
    else:
        weekly_rows = sleeper.cached_season_player_weekly(player_id, season)
        if prior_weekly_rows is None:
            prior_weekly_rows = prior_season_weekly_map(season).get(player_id)
    if stats_through_week is None:
        # Callers that inject the cached rows (the mobile API) read them from the same season cache this manifest
        # describes; a season with no manifest (tests, unverifiable legacy cache) resolves to None = prior off.
        stats_through_week = sleeper.complete_stats_through_week(season)
        if stats_through_week is not None and stats_built_at is None:
            stats_built_at = sleeper.stats_built_at(season)
    current_season_games = sum(
        1 for row in weekly_rows or [] if isinstance(row, dict) and sleeper.week_row_fantasy_points_ppr(row) is not None
    )
    prior_seeded = bool(prior_weekly_rows)
    if prior_seeded:
        weekly_rows = projection_calibration.seed_with_prior_season(weekly_rows, prior_weekly_rows)
    # Anchor the recency window on the real "as-of" week — the latest week
    # actually reflected in this player's own weekly rows — not on
    # ``week - 1``, the target week being projected. Otherwise, projecting
    # far enough ahead of a player's last real game silently ages real
    # games out of the lookback window (or drops the trend to
    # "insufficient_player_data" entirely) even though zero real time has
    # passed since those games. See ``_most_recent_played_week``.
    as_of_week = _most_recent_played_week(weekly_rows, before_week=week)
    trend = _player_usage_trend(weekly_rows, position=position, upto_week=as_of_week)
    if trend is None:
        return {
            "status": "insufficient_player_data",
            "player_id": player_id,
            "position": position,
            "team": str(team),
            "week": week,
            "season": season,
            "opponent": opponent,
            "is_home": matchup.get("is_home"),
            "game_id": matchup.get("game_id"),
            "kickoff_at": matchup.get("kickoff_at"),
            "bye": False,
            "played": bool(matchup.get("played")),
            **identity_fields,
        }

    defense_strength = (
        defense_strength
        if defense_strength is not None
        else team_defense_points_allowed_by_position(season, upto_week=week - 1)
    )
    multiplier, defense_has_signal = _opponent_multiplier(defense_strength, str(opponent), position)

    # Team starting-QB-quality nudge — WR/TE only (see
    # TEAM_QB_QUALITY_POSITIONS's docstring comment for why QB/RB are
    # excluded). Never even computed for other positions, so QB/RB/K
    # projections are completely unaffected — not just neutral, but
    # literally untouched by any of this code.
    team_qb_quality_multiplier = 1.0
    team_qb_quality_has_signal = False
    team_qb_quality_score: Optional[float] = None
    team_qb_quality_selected_player_id: Optional[str] = None
    team_qb_situation_changed_recently: Optional[bool] = None
    if position in TEAM_QB_QUALITY_POSITIONS:
        resolved_weekly_stats = (
            weekly_stats if weekly_stats is not None else sleeper.get_season_player_stats(season=season)
        )
        team_qb_quality_map = (
            team_qb_quality
            if team_qb_quality is not None
            else team_qb_quality_by_team(season, weekly_stats=resolved_weekly_stats, players=players)
        )
        team_qb_quality_multiplier, team_qb_quality_has_signal = _team_qb_quality_multiplier(
            team_qb_quality_map, str(team)
        )
        team_entry = (team_qb_quality_map or {}).get(str(team))
        if team_entry:
            team_qb_quality_score = team_entry.get("quality")
            team_qb_quality_selected_player_id = team_entry.get("selected_player_id")
        team_qb_situation_changed_recently = _team_starting_qb_changed_recently(
            str(team),
            before_week=week,
            weekly_stats=resolved_weekly_stats,
            players=players,
            by_week=(
                team_qb_pass_attempts_by_team.get(str(team), {})
                if team_qb_pass_attempts_by_team is not None
                else None
            ),
        )

    # A player's real recent-week PPR rows can be genuinely negative — a
    # catch behind the line of scrimmage, a lost fumble — so
    # ``trend["weighted_avg_ppr"]`` (and therefore the raw multiplied
    # estimate below) is not itself a bug when it lands below zero; it is
    # an honest reflection of a real bad recent stretch. See Chimere Dike
    # (2026 WR, TEN): weeks 1 and 3 both carry a real negative
    # ``fantasy_points_ppr`` row (a negative-yardage catch each time), so
    # his recency-weighted average is genuinely negative on the real data.
    #
    # But a *forward-looking projection* is a different claim than a
    # historical fact, and every mainstream fantasy platform floors a
    # projection at 0 — "we expect less than zero points" isn't a
    # meaningfully different (or honestly communicable) forecast from "we
    # expect approximately zero points," and a precise-looking negative
    # decimal (e.g. "-0.7") reads as false confidence about an outcome that
    # is actually just "basically no usage expected." Floor the *displayed*
    # estimate/range here, at the output layer — never mutate ``trend``
    # itself (preserved below in ``basis.recent_weighted_avg_ppr`` so the
    # real underlying negative data stays visible/auditable).
    # v2: the usage-based empirical-Bayes baseline is the estimate. The
    # opponent and team-QB multipliers are computed above as context but NOT
    # applied: neither improved out-of-sample error in the 2024->2025 backtest
    # (docs/projections-v2-backtest.md).
    raw_point_estimate = _calibrated_baseline(trend["baseline_ppr"], position)
    availability = _availability_adjustment(player, _games_ahead(schedule, week))
    role = _role_adjustment(player, players)
    plays = _questionable_plays_adjustment(player, _games_ahead(schedule, week))
    scoring_adjustment = _scoring_adjustment(weekly_rows, position, scoring_settings, as_of_week)
    scored_estimate, _scored_low, _scored_high = projection_calibration.apply_scoring_to_projection(
        max(0.0, raw_point_estimate), 0.0, 0.0, scoring_adjustment
    )
    handcuff_lift = 1.0
    if role.get("reason") == "handcuff_starter_out":
        handcuff = _handcuff_estimate(
            scored_estimate, role, players, season=season, week=week,
            weekly_stats=weekly_stats, scoring_settings=scoring_settings,
        )
        role = {**role, "starter_baseline_ppr": handcuff["starter_baseline_ppr"], "inherited_ppr": handcuff["inherited_ppr"]}
        if scored_estimate > 0:
            handcuff_lift = handcuff["estimate"] / scored_estimate
        scored_estimate = handcuff["estimate"]
    games_ahead_now = _games_ahead(schedule, week)
    participation = _participation_adjustment(
        player, position, schedule, weekly_rows, week, games_ahead_now, stats_through_week, stats_built_at,
        inactive_weeks,
    )
    if team_history is None and injected_rows is False:
        team_history = team_history_for_player(player_id, season)
    new_team = _new_team_adjustment(player, position, team, team_history, games_ahead_now)
    # Both say "he may not play / not in the role the baseline assumes" for the same next game: take the
    # stronger one instead of stacking them (a mover who also missed games is not penalised twice).
    presence = min(participation["multiplier"], new_team["multiplier"])
    durability = _durability_multiplier(position, games_ahead_now)
    point_estimate = (
        scored_estimate
        * availability["multiplier"]
        * role["multiplier"]
        * plays["multiplier"]
        * presence
        * durability
    )
    mean_lift = MEAN_LIFT.get(position, 1.0)
    mean_estimate = point_estimate * mean_lift
    confidence = _v2_confidence(trend["games_played"])
    if prior_seeded and current_season_games < 2 and confidence == "high":
        # Mostly last season's games: usable, but not the same trust as a
        # full current-season sample.
        confidence = "medium"
    low, high = _v2_range(max(0.0, raw_point_estimate), position, confidence)
    _scored_est, low, high = projection_calibration.apply_scoring_to_projection(
        max(0.0, raw_point_estimate), low, high, scoring_adjustment
    )
    if availability["multiplier"] == 0.0:
        low = high = 0.0
        confidence = "high"
    elif availability["applied"] or role["applied"]:
        # A handcuff whose starter may miss can also hit the starter's workload.
        high = high * max(1.0, handcuff_lift)
        # Doubtful/Questionable: he may sit (0) or play a full game (the
        # unadjusted high), and the play probability itself is an uncalibrated
        # prior, so the label drops to "low".
        low = 0.0
        confidence = "low"
    if participation["applied"] or new_team["applied"]:
        # He may not appear at all, and his own range was built from games he did play.
        if presence < _PARTICIPATION_ZERO_LOW_BELOW:
            low = 0.0
            confidence = "low"
        high = max(high, point_estimate)
    if durability < 1.0:
        # A future game: the point estimate is an expectation over availability; keep it inside the band.
        low = min(low, point_estimate)
    # v3.4: low-estimate players (deep bench, handcuffs, backup QBs: the 'may sit' rows whose low end is 0) had a high
    # end of a full starter's game, so the 68% band covered 83-94%. Trim the high end toward the 84th percentile.
    high_scale = _high_scale(position, point_estimate)
    if high_scale < 1.0:
        high = max(point_estimate, point_estimate + high_scale * (high - point_estimate))

    defense_entry = (defense_strength.get(str(opponent)) or {}).get(position)

    return {
        "status": "ok",
        "player_id": player_id,
        "position": position,
        "team": str(team),
        "week": week,
        "season": season,
        "opponent": str(opponent),
        "is_home": matchup.get("is_home"),
        "game_id": matchup.get("game_id"),
        "kickoff_at": matchup.get("kickoff_at"),
        "bye": False,
        "played": bool(matchup.get("played")),
        **identity_fields,
        "point_estimate": round(point_estimate, 1),
        # Mean-calibrated twin of ``point_estimate`` (see ``MEAN_LIFT``): use it for sums (team totals, win
        # probability), ``point_estimate`` for single-player start/sit.
        "mean_estimate": round(mean_estimate, 1),
        "low": round(low, 1),
        "high": round(high, 1),
        "confidence": confidence,
        "basis": {
            "model_version": PROJECTION_MODEL_VERSION,
            "recent_games_played": trend["recent_games"],
            "season_games_played": trend["games_played"],
            "recent_weeks_used": [week for week in trend["weeks_used"] if week > 0],
            "prior_season_seeded": prior_seeded,
            "top_tier_shrink_applied": raw_point_estimate != trend["baseline_ppr"],
            "recent_weighted_avg_ppr": round(trend["weighted_avg_ppr"], 2),
            "season_avg_ppr": round(trend["simple_avg_ppr"], 2),
            "league_scoring_applied": bool(scoring_adjustment),
            "league_scoring_adjustment": round(scoring_adjustment, 2),
            "usage_implied_ppr": round(trend["usage_implied_ppr"], 2),
            "efficiency_adjustment_ppr": round(trend["efficiency_adjustment_ppr"], 2),
            "efficiency_weight": round(trend["efficiency_weight"], 3),
            "interval_nominal_coverage": 0.68,
            "availability": availability,
            "role": role,
            "questionable_plays": plays,
            "participation": participation,
            "new_team": new_team,
            "mean_lift": mean_lift,
            "future_game_durability": round(durability, 3),
            "opponent_multiplier_applied": False,
            "team_qb_quality_multiplier_applied": False,
            "opponent_multiplier": round(multiplier, 3),
            "opponent_defense_has_signal": defense_has_signal,
            "opponent_defense_games_sampled": (defense_entry or {}).get("games_sampled", 0),
            "opponent_defense_tier": (defense_entry or {}).get("tier"),
            "team_qb_quality_multiplier": round(team_qb_quality_multiplier, 3),
            "team_qb_quality_has_signal": team_qb_quality_has_signal,
            "team_qb_quality_score": (
                round(team_qb_quality_score, 3) if team_qb_quality_score is not None else None
            ),
            "team_starting_qb_player_id": team_qb_quality_selected_player_id,
            "team_qb_situation_changed_recently": team_qb_situation_changed_recently,
            # True when the real recency-weighted trend × opponent
            # multiplier × team-QB-quality multiplier was negative and got
            # floored to 0 for display — lets a caller distinguish
            # "genuinely projected ~0" from "recent production was actually
            # negative" without re-deriving it from recent_weighted_avg_ppr
            # itself.
            "point_estimate_floored": raw_point_estimate < 0.0,
        },
    }


# ---------------------------------------------------------------------------
# Batch baseline for the trade lineup model (trade engine v2)
# ---------------------------------------------------------------------------


def baseline_weekly_points(
    player_rows: List[Dict[str, Any]],
    *,
    season: Optional[int] = None,
    weekly_by_player: Optional[Dict[str, List[Dict[str, Any]]]] = None,
    as_of_week: Optional[int] = None,
    scoring_settings: Optional[Dict[str, Any]] = None,
    prior_weekly_by_player: Optional[Dict[str, List[Dict[str, Any]]]] = None,
) -> Dict[str, Dict[str, Any]]:
    """The v3 walk-forward baseline (PPR points per game, availability NOT
    applied) for many players at once, from the weekly rows already cached.

    This is the same estimator ``project_player_week`` uses for its point
    estimate, minus the schedule/availability layers: the trade lineup model
    handles byes and injuries itself, week by week. A player with no usable
    recent production gets NO entry (never a fabricated number); the model
    then falls back to his season average or a value-derived estimate and
    labels the basis.

    ``player_rows``: dicts with ``player_id`` and ``position``. Returns
    ``{player_id: {"ppg", "sd", "games", "confidence", "scoring_applied"}}``.
    With ``scoring_settings`` the ppg is in that league's scoring (same
    conversion as ``project_player_week``) and ``scoring_applied`` is True, so
    the trade lineup model does not convert it a second time.
    """

    season = int(season) if season is not None else sleeper.default_player_stats_season()
    if weekly_by_player is not None:
        weekly_map = weekly_by_player
    else:
        weekly_map = sleeper.cached_season_weekly_map(season)
        if prior_weekly_by_player is None:
            prior_weekly_by_player = prior_season_weekly_map(season)
    out: Dict[str, Dict[str, Any]] = {}
    for row in player_rows or []:
        pid = str(row.get("player_id") or "")
        position = str(row.get("position") or "").strip().upper()
        weekly_rows = weekly_map.get(pid) or []
        prior_rows = (prior_weekly_by_player or {}).get(pid)
        if prior_rows:
            weekly_rows = projection_calibration.seed_with_prior_season(weekly_rows, prior_rows)
        if not pid or position not in PROJECTABLE_POSITIONS or not weekly_rows:
            continue
        before = int(as_of_week) if as_of_week is not None else 99
        upto = _most_recent_played_week(weekly_rows, before_week=before)
        trend = _player_usage_trend(weekly_rows, position=position, upto_week=upto)
        if trend is None:
            continue
        estimate = max(0.0, _calibrated_baseline(trend["baseline_ppr"], position))
        confidence = _v2_confidence(trend["games_played"])
        low, high = _v2_range(estimate, position, confidence)
        scoring = projection_calibration.numeric_scoring_settings(scoring_settings)
        adjustment = _scoring_adjustment(weekly_rows, position, scoring, upto)
        estimate, low, high = projection_calibration.apply_scoring_to_projection(estimate, low, high, adjustment)
        out[pid] = {
            "ppg": round(estimate, 2),
            # Mean-calibrated twin (see ``MEAN_LIFT``) for callers that SUM lineups; ``ppg`` is unchanged.
            "mean_ppg": round(estimate * MEAN_LIFT.get(position, 1.0), 2),
            "sd": round(max(0.5, (high - low) / 2.0), 2),
            "games": trend["games_played"],
            "confidence": confidence,
            # True when this ppg is already in the league's scoring: a real
            # conversion happened, or the league IS PPR. A non-PPR league whose
            # rows carried no box-score stats gets a zero adjustment and stays
            # False, so the trade lineup model still converts it itself.
            "scoring_applied": bool(adjustment) or (
                projection_calibration.has_core_scoring(scoring)
                and projection_calibration.is_ppr_scoring(scoring)
            ),
        }
    return out
