"""One roster-value model for "what does MY roster need" and "who can I drop".

This is the ONE need / surplus model. It replaced ``roster_needs``'s
coverage-count policy (``classify_roster_rooms``), whose value thresholds
(18 / 20 / 24 / 55) were written for a 0-100 scale while the valued frame runs
0-11,000: every rostered player cleared "playable cover" and every young
player was a "core young asset", so a dynasty roster could never have a need
(see ``docs/suggested-drops-and-needs.md``). Waivers, the Dashboard, My Team,
the league glance, push triggers, the opponent profile, the Trade Analyzer fit
and Trade Hub / Finder all read it now (through ``league_needs`` and
``roster_needs.assessment_from_model``), and it is shared with
``modules.drop_candidates`` so no two surfaces can disagree about a player's
worth to the roster. Every fact comes from the lineup model the Trade Analyzer
uses (``modules.trade_lineup_model``) and is league-scaled (ranks, percentiles
and the league's own rostered values), never a fixed number on a value scale:

* ``start_share``      share of remaining weeks a player is in the best lineup;
* ``slot ranks``       each starter slot at a position vs the same slot on every
                       other team in the league ("your WR3 is 8th of 12");
* ``upgrade gain``     lineup points over the rest of the season if the best
                       real free agent at the position were added;
* ``depth``            healthy players at the position vs starters + one cover;
* ``future``           dynasty only: aging starters (the repo age curve) with no
                       young cover behind them;
* ``injury pressure``  starters who are ruled out;
* ``surplus``          healthy players beyond starters + one cover who could
                       start for the average team in this league. These are
                       the only players a trade may call "moving from surplus".

Nothing here is silent: a lookup that fails for an expected reason is reported
through ``modules.model_status`` and the caller says so; anything else is a bug
and propagates.
"""

from __future__ import annotations

import copy
import logging
import math
import time
from dataclasses import dataclass, field
from typing import Any, Iterable, Mapping, Sequence

import numpy as np

import pandas as pd

from modules import age_profile, derived_cache, model_status, trade_lineup_model as tlm
from modules.frame_records import frame_records
from modules.injury_status import is_ruled_out
from modules.rankings import injury_level
from modules.rankings import age_multiplier
from modules.trade_grade import FANTASY_SEASON_WEEKS, SeasonWindow, healthy_equivalent_roster, season_window
from modules.coerce import float_finite_or_default

logger = logging.getLogger(__name__)

MODEL_VERSION = "roster-value-v1"
CORE_POSITIONS = ("QB", "RB", "WR", "TE")
# Positions the lineup model prices. Anything else (IDP, D/ST) is not
# evaluated by either the need model or the drop engine, and says so.
MODELED_POSITIONS = tlm.SCORED_POSITIONS

# A player is "core" when he is in the best lineup in at least this share of
# the remaining weeks.
CORE_START_SHARE = 0.5

# "High-value asset": healthy value at or above the value of the player ranked
# league_size * max(3, starters // 2) among ALL rostered players, i.e. roughly
# each team's top handful of assets, scaled by league size and lineup size
# (never a fixed number).
HIGH_VALUE_PLAYERS_PER_TEAM_MIN = 3

# Need tiers (documented judgement calls, all in one place). Slot rank is the
# league rank of a starter slot as a 0..1 percentile (0 = best team, 1 = worst).
PRIMARY_RANK_PCT = 0.60  # 8th of 12 or worse
SECONDARY_RANK_PCT = 0.45  # 6th of 12 or worse (watch-list only)
# A room is a "strength" when even its weakest starting slot ranks in the top
# third of the league (4th of 12 or better).
STRENGTH_RANK_PCT = 1 / 3
# A weak slot rank alone (no free agent upgrade, no injury) is a real need only
# when it is bottom-quarter; between PRIMARY and this it is a watch item.
RANK_ONLY_SECONDARY_PCT = 0.75
# Lineup points per week the best free agent would add before it counts as a
# real upgrade (about a typical flex's weekly spread, not noise).
MATERIAL_UPGRADE_PPW = 0.75
# A free agent "fills a need" (Priority Add tag, ranking by need) only when the
# lineup model says adding him is worth at least this many points per week.
FILLS_NEED_MIN_PPW = 0.25
# How many of a position's best projected free agents are priced by the lineup
# model (one swap each) when looking for the best real add at a position.
WIRE_OPTIONS_PER_POSITION = 5

# An add "outprices" the biggest need's best fix when it is worth at least
# max(floor, need fix + margin, need fix x ratio) lineup points per week. All
# three are judgment calls, not backtested: 1.0 pt/wk is a clear lineup change
# (a material upgrade is 0.75); the margin is one material upgrade, so a gap
# smaller than "noticeable" never reorders; the ratio keeps big need fixes from
# being leapfrogged by a merely larger one. Points only: a value-only edge
# (a stash) is not a lineup upgrade and keeps its current rank.
OUTSIZED_MIN_PPW = 1.0
OUTSIZED_MARGIN_PPW = MATERIAL_UPGRADE_PPW
OUTSIZED_RATIO = 1.5
OUTSIZED_MAX_ADDS = 3
# Aging: a starter whose age-curve multiplier falls by this share within two
# years is "aging" (modules.rankings.age_multiplier, the curve valuation uses).
AGING_DROP_SHARE = 0.12
# A young cover is a player at or under this age at the position.
YOUNG_COVER_AGE = {"QB": 27.0, "RB": 24.0, "WR": 25.0, "TE": 25.0}

TIER_ORDER = {"primary": 3, "secondary": 2, "watch": 1, "covered": 0}


def _text(value: Any) -> str:
    if value is None:
        return ""
    try:
        if pd.isna(value):
            return ""
    except (TypeError, ValueError):
        pass
    return str(value).strip()


def _ordinal(n: int) -> str:
    if 10 <= n % 100 <= 20:
        suffix = "th"
    else:
        suffix = {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return f"{n}{suffix}"


# --- roster limits -----------------------------------------------------------

_IR_ALWAYS = {"ir", "injured reserve", "pup", "physically unable to perform", "nfi", "non football injury"}


@dataclass(frozen=True)
class RosterLimits:
    """Real roster shape for one team (Sleeper roster + league settings)."""

    active_limit: int | None  # starters + bench; IR and taxi are extra
    active_ids: tuple[str, ...]
    ir_ids: tuple[str, ...]
    taxi_ids: tuple[str, ...]
    reserve_slots: int
    taxi_slots: int

    @property
    def active_count(self) -> int:
        return len(self.active_ids)

    @property
    def is_full(self) -> bool:
        return self.active_limit is not None and self.active_count >= self.active_limit

    @property
    def open_spots(self) -> int | None:
        return None if self.active_limit is None else max(0, self.active_limit - self.active_count)

    @property
    def open_ir_slots(self) -> int:
        return max(0, self.reserve_slots - len(self.ir_ids))

    def to_public(self) -> dict[str, Any]:
        return {
            "active_limit": self.active_limit,
            "active_count": self.active_count,
            "open_spots": self.open_spots,
            "is_full": self.is_full,
            "reserve_slots": self.reserve_slots,
            "reserve_used": len(self.ir_ids),
            "taxi_slots": self.taxi_slots,
            "taxi_used": len(self.taxi_ids),
        }


def roster_limits(league: Mapping[str, Any] | None, roster: Mapping[str, Any] | None) -> RosterLimits:
    """Active-roster limit and who occupies it, from the real Sleeper payloads.

    Sleeper's ``roster.players`` lists everybody including IR (``reserve``) and
    taxi; only the remainder competes for the ``roster_positions`` slots, so
    only those players can make room for an add when dropped."""

    league = league or {}
    roster = roster or {}
    positions = [str(p or "").upper() for p in (league.get("roster_positions") or [])]
    active_slots = [p for p in positions if p not in {"IR", "TAXI"}]
    settings = league.get("settings") if isinstance(league.get("settings"), Mapping) else {}
    all_ids = [str(p) for p in (roster.get("players") or []) if p is not None]
    ir = {str(p) for p in (roster.get("reserve") or []) if p is not None}
    taxi = {str(p) for p in (roster.get("taxi") or []) if p is not None}
    active = tuple(p for p in all_ids if p not in ir and p not in taxi)
    return RosterLimits(
        active_limit=len(active_slots) or None,
        active_ids=active,
        ir_ids=tuple(p for p in all_ids if p in ir),
        taxi_ids=tuple(p for p in all_ids if p in taxi),
        reserve_slots=int(float_finite_or_default(settings.get("reserve_slots"), 0)),
        taxi_slots=int(float_finite_or_default(settings.get("taxi_slots"), 0)),
    )


def ir_eligible(status: Any, injury_status: Any, league: Mapping[str, Any] | None) -> bool:
    """Whether Sleeper would let this player sit in this league's IR slot.

    IR / PUP are always allowed; Out, Doubtful, Suspended, COVID, DNR and NA
    only when the league's ``reserve_allow_*`` setting says so (an absent
    setting is "not allowed")."""

    settings = ((league or {}).get("settings") or {}) if isinstance((league or {}).get("settings"), Mapping) else {}
    terms = {_text(status).casefold(), _text(injury_status).casefold()} - {""}
    if terms & _IR_ALWAYS:
        return True
    allow = {
        "out": "reserve_allow_out",
        "doubtful": "reserve_allow_doubtful",
        "suspended": "reserve_allow_sus",
        "covid-19": "reserve_allow_cov",
        "cov": "reserve_allow_cov",
        "dnr": "reserve_allow_dnr",
        "na": "reserve_allow_na",
    }
    return any(key in terms and bool(float_finite_or_default(settings.get(setting), 0)) for key, setting in allow.items())


# --- league-scaled thresholds and the league table --------------------------


def high_value_threshold(rostered_values: Sequence[float], league_size: int, starter_count: int) -> float:
    """Healthy value above which a player is a high-value asset in THIS league.

    The value of the player ranked ``league_size * max(3, starters // 2)``
    among all rostered players: about every team's top handful of assets,
    which grows with a bigger league or a bigger lineup and tracks whatever
    value scale the lens uses. 0.0 when there is nothing to rank."""

    values = sorted((float(v) for v in rostered_values if v is not None and math.isfinite(float(v))), reverse=True)
    if not values:
        return 0.0
    per_team = max(HIGH_VALUE_PLAYERS_PER_TEAM_MIN, int(starter_count) // 2)
    rank = min(len(values), max(1, int(league_size) * per_team))
    return float(values[rank - 1])


def league_position_table(
    all_players_df: pd.DataFrame,
    rosters: Iterable[Mapping[str, Any]],
    ctx: tlm.ModelContext,
) -> dict[str, dict[str, list[float]]]:
    """roster_id -> position -> expected PPG of each rostered player, best first.

    One consistent basis for every team (season average shrunk to the value
    prior, no per-player projection) so a rank compares like with like."""

    base = all_players_df
    if base is not None and "proj_ppg" in base.columns:
        base = base.drop(columns=[c for c in ("proj_ppg", "proj_sd") if c in base.columns])
    out: dict[str, dict[str, list[float]]] = {}
    by_id = None
    for roster in rosters:
        rid = str(roster.get("roster_id"))
        ids = {str(p) for p in (roster.get("players") or []) if p is not None}
        ir = {str(p) for p in (roster.get("reserve") or []) if p is not None}
        taxi = {str(p) for p in (roster.get("taxi") or []) if p is not None}
        ids -= ir | taxi
        if by_id is None:
            by_id = base
        frame = by_id[by_id["player_id"].astype(str).isin(ids)]
        table: dict[str, list[float]] = {pos: [] for pos in MODELED_POSITIONS}
        for p in tlm.profile_roster(frame, ctx):
            if p.position in table and p.ppg is not None and not p.out_all:
                table[p.position].append(float(p.ppg))
        for pos in table:
            table[pos].sort(reverse=True)
        out[rid] = table
    return out


# --- the context -------------------------------------------------------------


@dataclass
class RosterValueContext:
    frame: pd.DataFrame  # every player on the team (active + IR + taxi), valued, projections attached
    score_field: str
    settings: dict[str, Any]
    league: Mapping[str, Any]
    strategy: str
    window: SeasonWindow
    model_ctx: tlm.ModelContext
    profiles: dict[str, tlm.PlayerPoints]
    limits: RosterLimits
    healthy_value: dict[str, float]
    start_share: dict[str, float]
    high_value: float
    league_size: int
    pool: pd.DataFrame | None
    status: dict[str, Any] = field(default_factory=model_status.ok)
    all_players: pd.DataFrame | None = None
    wire_cache: dict[str, list[dict[str, Any]]] = field(default_factory=dict)
    # (drop ids, add-row signatures) -> ``evaluate_swap`` result (see there).
    swap_cache: dict[tuple, dict[str, Any]] = field(default_factory=dict, repr=False, compare=False)
    # drop ids -> ``trade_score`` of that drop-only swap (see ``swap_score``).
    score_cache: dict[tuple, float] = field(default_factory=dict, repr=False, compare=False)
    # player_id -> first matching row of ``frame`` (built lazily by ``row``).
    _row_index: dict[str, dict[str, Any]] | None = field(default=None, init=False, repr=False, compare=False)

    @property
    def weeks(self) -> int:
        return len(self.model_ctx.weeks)

    def row(self, player_id: str) -> dict[str, Any] | None:
        """The team frame's first row for ``player_id`` (a fresh dict each call).

        The frame is fixed for the life of the context, so the rows are
        extracted once into an id index instead of re-scanning (and
        re-converting) the whole frame for every lookup: the drop engine asks
        for the same few dozen rows thousands of times per trade-idea search.
        """

        index = self._row_index
        if index is None:
            index = {}
            frame = self.frame
            if frame is not None and not frame.empty and "player_id" in frame.columns:
                ids = frame["player_id"]
                present = ids.notna().tolist()
                id_text = ids.astype(str).tolist()
                for key, ok, record in zip(id_text, present, frame_records(frame)):
                    if ok and key not in index:
                        index[key] = record
            self._row_index = index
        record = index.get(str(player_id))
        return dict(record) if record is not None else None

    def active_profiles(self) -> list[tlm.PlayerPoints]:
        return [self.profiles[p] for p in self.limits.active_ids if p in self.profiles]

    def expected_starters(self) -> dict[str, float]:
        """Expected number of starters at each position (sum of start shares)."""

        out = {pos: 0.0 for pos in MODELED_POSITIONS}
        for pid, share in self.start_share.items():
            p = self.profiles.get(pid)
            if p is not None and p.position in out:
                out[p.position] += share
        return out


def _start_shares(profiles: Mapping[str, tlm.PlayerPoints], ctx: tlm.ModelContext, active: set[str]) -> dict[str, float]:
    weeks = ctx.weeks
    counts = {pid: 0 for pid in active}
    current = max(1, ctx.window.current_week)
    for week in weeks:
        cands = []
        for pid in active:
            p = profiles.get(pid)
            if p is None or p.ppg is None:
                continue
            # A player counts toward the best lineup when he is more likely
            # than not to be available that week.
            if p.availability(week, current) >= 0.5:
                cands.append((pid, p.position, float(p.ppg)))
        _, starters, _ = tlm.solve_lineup(cands, ctx.slots)
        for pid, *_ in starters:
            counts[pid] = counts.get(pid, 0) + 1
    n = max(1, len(weeks))
    return {pid: counts.get(pid, 0) / n for pid in active}


def build_context(
    *,
    roster_df: pd.DataFrame,
    all_players_df: pd.DataFrame,
    pool: pd.DataFrame | None,
    my_roster: Mapping[str, Any],
    league: Mapping[str, Any],
    settings: Mapping[str, Any],
    score_field: str,
    strategy: str,
    window: SeasonWindow,
    league_rostered_values: Sequence[float],
    status: Mapping[str, Any] | None = None,
) -> RosterValueContext:
    """Profile the roster once; everything else reads this."""

    settings = dict(settings)
    model_ctx = tlm.get_context(
        all_players_df, settings, score_field if score_field in all_players_df.columns else "value_score",
        window=window, strategy=strategy, waiver_df=pool,
    )
    limits = roster_limits(league, my_roster)
    profiles = {p.player_id: p for p in tlm.profile_roster(roster_df, model_ctx)}
    healthy = healthy_equivalent_roster(roster_df, score_column=score_field, window=window)
    healthy_cols = [c for c in ("player_id", score_field) if c in healthy.columns] if healthy.columns.is_unique else None
    healthy_value = {
        str(r["player_id"]): float_finite_or_default(r.get(score_field))
        for r in frame_records(healthy[healthy_cols] if healthy_cols is not None else healthy)
    }
    active = {pid for pid in limits.active_ids if pid in profiles}
    league_size = int(float_finite_or_default((league or {}).get("total_rosters"), 0)) or int(float_finite_or_default(settings.get("league_size"), 12)) or 12
    starter_count = int(float_finite_or_default(settings.get("starter_count"), sum(model_ctx.slots.values()) or 9))
    return RosterValueContext(
        frame=roster_df,
        score_field=score_field,
        settings=settings,
        league=league,
        strategy=strategy,
        window=window,
        model_ctx=model_ctx,
        profiles=profiles,
        limits=limits,
        healthy_value=healthy_value,
        start_share=_start_shares(profiles, model_ctx, active),
        high_value=high_value_threshold(league_rostered_values, league_size, starter_count),
        league_size=league_size,
        pool=pool,
        status=model_status.merge(status),
        all_players=all_players_df,
    )


# --- swaps: the shared "what changes if" evaluation -------------------------


def _asset(player_id: str, name: str, value: float) -> dict[str, Any]:
    return {"asset_type": "player", "player_id": player_id, "name": name, "score": value}


_SWAP_CACHE_MAX = 4096
_SIMPLE_CELL_TYPES = (str, int, float, bool, type(None), np.generic)


def _swap_key(drop_ids: Sequence[str], add_rows: Sequence[Mapping[str, Any]]) -> tuple | None:
    """Hashable identity of a swap's inputs, or None when a row holds anything
    but plain scalars (then the swap is simply not memoized)."""

    signatures = []
    for row in add_rows:
        items = []
        # ``.items()`` serves dict rows and pandas Series rows (callers pass both).
        for name, value in sorted(row.items(), key=lambda kv: str(kv[0])):
            if not isinstance(value, _SIMPLE_CELL_TYPES):
                return None
            items.append((str(name), type(value).__name__, repr(value)))
        signatures.append(tuple(items))
    return (tuple(str(p) for p in drop_ids), tuple(signatures))


def evaluate_swap(
    rvc: RosterValueContext,
    drop_ids: Sequence[str],
    add_rows: Sequence[Mapping[str, Any]] = (),
) -> dict[str, Any]:
    """The lineup model's verdict on dropping ``drop_ids`` and adding ``add_rows``.

    A drop-for-add is a trade with the waiver wire: the same expected-points
    model, the same posture weighting and the same value scale as the Trade
    Analyzer (``trade_lineup_model.evaluate_trade``). Values are healthy
    equivalents; the model prices an injury as missed weeks, so a stash is not
    double-penalised.

    The context's frame, profiles and model are fixed for its lifetime, so a
    swap is a pure function of (drops, added rows): the drop board, the
    per-add suggestions and the overflow planner ask for the same swap many
    times, and the repeats are served from ``rvc.swap_cache`` (a private deep
    copy each time, since callers decorate the result)."""

    key = _swap_key(drop_ids, add_rows)
    if key is not None:
        hit = rvc.swap_cache.get(key)
        if hit is not None:
            return copy.deepcopy(hit)
    result = _evaluate_swap_uncached(rvc, drop_ids, add_rows)
    if key is not None and len(rvc.swap_cache) < _SWAP_CACHE_MAX:
        rvc.swap_cache[key] = copy.deepcopy(result)
    return result


def swap_score(rvc: RosterValueContext, drop_ids: Sequence[str]) -> float:
    """``evaluate_swap(rvc, drop_ids, ())["trade_score"]`` without the parts of the verdict that never feed the score (future-year
    lineups, confidence, per-position story, pickup). Bit-identical to the full verdict's score (same expression, same inputs);
    used to rank many candidate cuts, after which only the winner needs the full ``evaluate_swap``."""

    key = _swap_key(drop_ids, ())
    if key is None:
        return evaluate_swap(rvc, drop_ids, ())["trade_score"]
    hit = rvc.swap_cache.get(key)
    if hit is not None:
        return hit["trade_score"]
    cached = rvc.score_cache.get(key)
    if cached is not None:
        return cached
    score = _evaluate_swap_uncached(rvc, drop_ids, (), score_only=True)["trade_score"]
    if len(rvc.score_cache) < _SWAP_CACHE_MAX:
        rvc.score_cache[key] = score
    return score


def _evaluate_swap_uncached(
    rvc: RosterValueContext,
    drop_ids: Sequence[str],
    add_rows: Sequence[Mapping[str, Any]] = (),
    score_only: bool = False,
) -> dict[str, Any]:
    drop_set = {str(p) for p in drop_ids}
    before = rvc.frame
    add_frame = pd.DataFrame(list(add_rows)) if add_rows else pd.DataFrame()
    after_profiles = tlm.profile_swap_after(before, drop_set, add_frame, rvc.model_ctx)
    if after_profiles is None:
        keep = before[~before["player_id"].astype(str).isin(drop_set)]
        after = pd.concat([keep, add_frame], ignore_index=True) if not add_frame.empty else keep
    else:
        # The model reads the precomputed profiles; the frame is never consulted,
        # so the kept-rows slice is not built.
        after = before
    send = [
        _asset(pid, rvc.profiles[pid].name if pid in rvc.profiles else pid, rvc.healthy_value.get(pid, 0.0))
        for pid in drop_ids
    ]
    add_values = healthy_equivalent_roster(add_frame, score_column=rvc.score_field, window=rvc.window) if not add_frame.empty else add_frame
    value_columns = [c for c in ("player_id", rvc.score_field) if c in add_values.columns]
    add_value_by_id = {
        str(r["player_id"]): float_finite_or_default(r.get(rvc.score_field)) for r in frame_records(add_values[value_columns] if not add_values.empty else add_values)
    }
    receive = [_asset(str(r["player_id"]), _text(r.get("name")), add_value_by_id.get(str(r["player_id"]), 0.0)) for r in add_rows]
    raw = sum(a["score"] for a in receive) - sum(a["score"] for a in send)
    result = tlm.evaluate_trade(
        before,
        after,
        rvc.model_ctx,
        send_assets=send,
        receive_assets=receive,
        raw_value_delta=raw,
        asset_value=lambda a: float(a.get("score") or 0.0),
        after_profiles=after_profiles,
        score_only=score_only,
    )
    if score_only:
        return result
    result["raw_value_delta"] = round(raw)
    return result


# --- needs -------------------------------------------------------------------


def has_path_to_play(pool: pd.DataFrame, all_players: pd.DataFrame | None) -> pd.Series:
    """True for free agents who can realistically take lineup snaps.

    The lineup model prices a free agent by what he scores *when he plays*, so
    a fourth-string quarterback with one garbage-time game can look like a
    15-point starter. A quarterback only plays when the quarterbacks ahead of
    him on the team's depth chart are out: he needs depth-chart rank 1, or
    every quarterback listed ahead of him must be injured / ruled out. A free
    agent with no depth-chart rank has no path either. Role-blocked players
    (``workload_trend == Blocked``, the rankings' own "no current role" tier)
    never qualify. Other positions share snaps (committees, slot receivers), so
    only the role-blocked rule applies to them."""

    if pool is None or pool.empty:
        return pd.Series(dtype=bool)
    position = pool["position"].fillna("").astype(str).str.upper()
    blocked = (
        pool.get("workload_trend", pd.Series("", index=pool.index)).fillna("").astype(str).str.strip().str.casefold()
        == "blocked"
    )
    ok = ~blocked
    qb_idx = pool.index[(position == "QB") & ok]
    if len(qb_idx) == 0:
        return ok
    order = pd.to_numeric(pool.get("depth_chart_order", pd.Series(float("nan"), index=pool.index)), errors="coerce")
    ahead_healthy: dict[str, set[int]] = {}
    if all_players is not None and not all_players.empty and "depth_chart_order" in all_players.columns:
        qbs = all_players[all_players["position"].fillna("").astype(str).str.upper() == "QB"]
        for _, r in qbs.iterrows():
            rank = float_finite_or_default(r.get("depth_chart_order"), 0.0)
            team = _text(r.get("team")).upper()
            if rank <= 0 or not team:
                continue
            if injury_level(_text(r.get("status")), _text(r.get("injury_status"))) == "healthy":
                ahead_healthy.setdefault(team, set()).add(int(rank))
    for idx in qb_idx:
        rank = order.get(idx)
        team = _text(pool.at[idx, "team"]).upper() if "team" in pool.columns else ""
        if rank is None or pd.isna(rank) or rank <= 0:
            ok.at[idx] = False
        elif rank > 1 and any(r < rank for r in ahead_healthy.get(team, ())):
            ok.at[idx] = False
    return ok


def _pool_by_position(pool: pd.DataFrame | None, score_field: str) -> dict[str, list[dict[str, Any]]]:
    out: dict[str, list[dict[str, Any]]] = {pos: [] for pos in MODELED_POSITIONS}
    if pool is None or pool.empty:
        return out
    for row in frame_records(pool):
        pos = _text(row.get("position")).upper()
        if pos in out:
            out[pos].append(row)
    for pos in out:
        out[pos].sort(key=lambda r: -(float_finite_or_default(r.get("proj_ppg"), float_finite_or_default(r.get(score_field)) / 1000.0)))
    return out


def best_free_agents(rvc: RosterValueContext, position: str, limit: int = 3) -> list[tlm.PlayerPoints]:
    """Best real free agents at a position by the model's expected PPG."""

    pool = [p for p in rvc.model_ctx.waiver if p.position == position and p.ppg is not None]
    pool.sort(key=lambda p: (-(p.ppg or 0.0), p.player_id))
    return pool[:limit]


def wire_options(rvc: RosterValueContext, position: str, limit: int = WIRE_OPTIONS_PER_POSITION) -> list[dict[str, Any]]:
    """The best real adds at a position, priced by the lineup model.

    Only free agents with a path to play (``has_path_to_play``) are priced, the
    top ``limit`` by expected PPG, each as one swap on this roster: points per
    week over the rest of the season (byes, injuries, superflex / flex slots
    and the league's scoring are all in the lineup model). Best add first. This
    is the one list both the need headline and the Priority Adds ranking read,
    so they cannot disagree about who helps."""

    cache_key = position if limit == WIRE_OPTIONS_PER_POSITION else f"{position}:{limit}"
    cached = rvc.wire_cache.get(cache_key)
    if cached is not None:
        return cached
    out: list[dict[str, Any]] = []
    pool = rvc.pool
    if pool is not None and not pool.empty:
        rows = pool[pool["position"].fillna("").astype(str).str.upper() == position]
        if not rows.empty:
            rows = rows[has_path_to_play(rows, rvc.all_players).reindex(rows.index).fillna(False)]
        if not rows.empty:
            by_id = {str(r["player_id"]): r for r in frame_records(rows)}
            profiles = [
                p for p in tlm.profile_roster(rows, rvc.model_ctx, free_agent=True)
                if p.ppg is not None and not p.out_all
            ]
            profiles.sort(key=lambda p: (-(p.ppg or 0.0), p.player_id))
            weeks = max(1, rvc.weeks)
            for p in profiles[: max(1, limit)]:
                swap = evaluate_swap(rvc, [], [by_id[p.player_id]])
                ros = float(swap["points"]["ros_delta"])
                out.append({
                    "player_id": p.player_id, "name": p.name, "team": p.team, "position": position,
                    "ppg": round(float(p.ppg or 0.0), 1), "ppw": round(ros / weeks, 2), "ros": round(ros, 1),
                })
            out.sort(key=lambda o: (-o["ppw"], -o["ppg"], o["player_id"]))
    rvc.wire_cache[cache_key] = out
    return out


def best_stash(rvc: RosterValueContext, position: str, exclude: Iterable[str] = ()) -> dict[str, Any] | None:
    """The most valuable free agent at a position who would not help the
    lineup now (a backup or a stash), by the league's valuation, or None."""

    pool = rvc.pool
    if pool is None or pool.empty:
        return None
    skip = {str(x) for x in exclude}
    rows = pool[pool["position"].fillna("").astype(str).str.upper() == position]
    if rows.empty or rvc.score_field not in rows.columns:
        return None
    blocked = rows.get("workload_trend", pd.Series("", index=rows.index)).fillna("").astype(str).str.strip().str.casefold() == "blocked"
    rows = rows[~blocked & ~rows["player_id"].astype(str).isin(skip)]
    if rows.empty:
        return None
    values = pd.to_numeric(rows[rvc.score_field], errors="coerce").fillna(0.0)
    if float(values.max()) <= 0:
        return None
    row = rows.loc[values.idxmax()]
    return {"player_id": str(row["player_id"]), "name": _text(row.get("name")), "team": _text(row.get("team")), "position": position}


def _aging(p: tlm.PlayerPoints) -> bool:
    if p.age is None:
        return False
    now = age_multiplier(p.position, p.age)
    then = age_multiplier(p.position, p.age + 2)
    return now > 0 and (now - then) / now >= AGING_DROP_SHARE


def _median(values: Sequence[float]) -> float:
    ordered = sorted(float(v) for v in values)
    if not ordered:
        return 0.0
    mid = len(ordered) // 2
    return ordered[mid] if len(ordered) % 2 else (ordered[mid - 1] + ordered[mid]) / 2.0


def _need_type(tier: str, *, depth_short: int, future_gap: bool) -> str:
    """The short room label the trade copy and the share card's plain-English
    rewrite key on (the words ``tradeShareCopy.plainTradeWhy`` understands).
    A primary/secondary tier is always about the starting lineup (a missing,
    injured, weak or upgradeable starter); depth and aging alone only reach
    ``watch``."""

    if tier in ("primary", "secondary"):
        return "short-term starter coverage"
    if future_gap:
        return "long-term upside"
    if depth_short:
        return "short-term backup only"
    return "covered"


def wire_clause(entry: Mapping[str, Any]) -> str:
    """The sentence that ties a need to what the wire can actually do about it,
    so the headline and the Priority Adds can never seem to disagree."""

    pos = entry["position"]
    up = entry["upgrade"]
    verdict = entry.get("wire_verdict")
    if verdict in (None, "unknown"):
        return ""
    if verdict == "upgrade":
        return " " + _sentence(f"Best add: {up['name']} (+{up['ppw']:.1f} pts/wk)")
    if verdict == "marginal":
        return " " + _sentence(
            f"No {pos} on the wire would start for you; best available: {up['name']} (+{up['ppw']:.1f} pts/wk)"
        )
    stash = entry.get("stash")
    if stash:
        return " " + _sentence(f"No {pos} on the wire would help your lineup now; best stash: {stash['name']}")
    return f" No {pos} on the wire would help your lineup."


def _sentence(text: str) -> str:
    """``text`` as a sentence, without doubling a period that already ends it
    (a name like "Anthony Richardson Sr.")."""

    text = text.rstrip()
    return text if text.endswith((".", "!", "?")) else text + "."


def outsized_threshold(need_ppw: float) -> float:
    """Lineup points per week an add elsewhere must be worth to outprice a
    need whose best fix is worth ``need_ppw``."""

    need = max(0.0, float(need_ppw))
    return max(OUTSIZED_MIN_PPW, need + OUTSIZED_MARGIN_PPW, need * OUTSIZED_RATIO)


def outsized_adds(positions: Sequence[Mapping[str, Any]], biggest_need: str | None) -> list[dict[str, Any]]:
    """Real adds at another position that are worth far more lineup points than
    the best fix at the biggest need (see ``OUTSIZED_*``), best first.

    Never changes which position is a need; it only says an add elsewhere is
    the bigger move. Empty when there is no biggest need, or the surface has no
    free-agent data (``unknown`` wire): nothing to compare against."""

    ref = next((e for e in positions if e.get("position") == biggest_need), None)
    if ref is None or ref.get("wire_verdict") in (None, "unknown"):
        return []
    ref_ppw = float((ref.get("upgrade") or {}).get("ppw") or 0.0)
    threshold = outsized_threshold(ref_ppw)
    found = [
        {
            "player_id": str(o["player_id"]), "name": o.get("name"), "position": e["position"],
            "ppw": float(o["ppw"]), "over_position": ref["position"], "over_ppw": round(ref_ppw, 2),
        }
        for e in positions if e.get("position") != biggest_need
        for o in e.get("wire") or () if float(o["ppw"]) >= threshold
    ]
    found.sort(key=lambda o: (-o["ppw"], o["player_id"]))
    return found[:OUTSIZED_MAX_ADDS]


def assess_needs(
    rvc: RosterValueContext,
    league_table: Mapping[str, Mapping[str, Sequence[float]]],
    my_roster_id: str,
    *,
    dynasty: bool,
) -> dict[str, Any]:
    """Per-position need with the numbers behind it, weakest first.

    Always names the relative weakest position; says "no need" only when every
    position is covered by the model (``covered`` is a result, not a default).
    """

    status = model_status.merge(rvc.status)
    expected = rvc.expected_starters()
    mine: dict[str, list[tlm.PlayerPoints]] = {pos: [] for pos in MODELED_POSITIONS}
    for p in rvc.active_profiles():
        if p.position in mine and p.ppg is not None:
            mine[p.position].append(p)
    for pos in mine:
        mine[pos].sort(key=lambda p: -(p.ppg or 0.0))
    # League ranks use the same basis for every team.
    base_mine = league_table.get(str(my_roster_id), {})
    weeks = max(1, rvc.weeks)
    positions: list[dict[str, Any]] = []
    for pos in CORE_POSITIONS:
        starters_n = max(int(round(expected.get(pos, 0.0))), int(rvc.model_ctx.slots.get(pos, 0) or 0))
        if starters_n <= 0:
            continue
        roster_pts = base_mine.get(pos, [])
        # Rank each starter slot against the same slot on every other team.
        slot_ranks: list[dict[str, Any]] = []
        for k in range(starters_n):
            mine_k = roster_pts[k] if k < len(roster_pts) else 0.0
            better = sum(
                1
                for rid, table in league_table.items()
                if rid != str(my_roster_id) and (table.get(pos, [])[k] if k < len(table.get(pos, [])) else 0.0) > mine_k
            )
            league_n = max(1, len(league_table))
            rank = better + 1
            slot_ranks.append({
                "slot": f"{pos}{k + 1}" if starters_n > 1 or pos != "QB" else pos,
                "rank": rank,
                "of": league_n,
                "pct": 0.0 if league_n <= 1 else (rank - 1) / (league_n - 1),
                "ppg": round(mine_k, 1),
            })
        weakest = max(slot_ranks, key=lambda s: (s["pct"], s["slot"]))
        # Upgrade: the best real add at the position, priced as a rostered
        # player by the lineup model (only free agents with a path to play).
        wire = wire_options(rvc, pos)
        upgrade = {"ppw": 0.0, "ros": 0.0, "name": "", "player_id": "", "ppg": None}
        if wire and wire[0]["ppw"] > 0:
            top = wire[0]
            upgrade = {
                "ppw": top["ppw"], "ros": top["ros"], "name": top["name"],
                "player_id": top["player_id"], "ppg": top["ppg"],
            }
        # What the wire can do for this position, in one word: "upgrade" (the
        # best add is worth FILLS_NEED_MIN_PPW or more), "marginal" (helps a
        # little), "none" (nobody on the wire adds lineup points).
        wire_verdict = (
            "unknown" if rvc.pool is None  # no free-agent data on this surface: say nothing about the wire
            else "upgrade" if upgrade["ppw"] >= FILLS_NEED_MIN_PPW
            else "marginal" if upgrade["ppw"] > 0 else "none"
        )
        stash = None
        if wire_verdict == "none":
            stash = best_stash(rvc, pos)
        healthy_here = [p for p in mine[pos] if not p.out_all and (p.absence is None or p.absence.weeks < 3)]
        required_depth = starters_n + (1 if pos != "K" else 0)
        depth_short = max(0, required_depth - len(healthy_here))
        # A player who would start if healthy: at least as good as the weakest
        # healthy starter (start_share ignores him while he is unavailable).
        floor_ppg = float(healthy_here[starters_n - 1].ppg or 0.0) if len(healthy_here) >= starters_n else 0.0
        injured_starters = [
            p for p in rvc.active_profiles()
            if p.position == pos and (p.out_all or (p.absence is not None and p.absence.weeks >= 3))
            and (p.ppg or 0.0) >= floor_ppg
        ]
        # Players parked in an IR slot are off the active roster the lineup model scores, so a
        # lost starter there does not show up above; name him so the reason can say so.
        ir_starters = [
            prof for pid in rvc.limits.ir_ids
            if (prof := rvc.profiles.get(pid)) is not None and prof.position == pos and (prof.ppg or 0.0) >= floor_ppg
        ]
        # Surplus: healthy players beyond starters + one cover who could start
        # for the typical team in this league (at least the median weakest
        # starter at the position). Anyone else on the bench is depth or a
        # stash, not a chip.
        slot_floor = _median([
            (table.get(pos, [])[starters_n - 1] if len(table.get(pos, [])) >= starters_n else 0.0)
            for table in league_table.values()
        ])
        spare = [p for p in healthy_here[required_depth:] if (p.ppg or 0.0) >= slot_floor]
        aging = [p for p in mine[pos][:starters_n] if _aging(p)]
        young_cover = [
            p for p in rvc.profiles.values()
            if p.position == pos and p.age is not None
            and age_profile.is_young(pos, p.age, legacy_max=YOUNG_COVER_AGE[pos])
            and p.player_id not in {a.player_id for a in aging}
        ]
        future_gap = bool(dynasty and aging and not young_cover)

        rank_bad = weakest["pct"] >= PRIMARY_RANK_PCT
        material_upgrade = upgrade["ppw"] >= MATERIAL_UPGRADE_PPW
        reasons: list[str] = []
        if depth_short and len(healthy_here) < starters_n:
            tier = "primary"
            reasons.append(
                f"only {len(healthy_here)} healthy {pos} for {starters_n} starting spot{'s' if starters_n != 1 else ''}"
            )
        elif rank_bad and material_upgrade:
            tier = "primary"
        elif weakest["pct"] >= RANK_ONLY_SECONDARY_PCT or material_upgrade or injured_starters:
            tier = "secondary"
        elif weakest["pct"] >= SECONDARY_RANK_PCT or depth_short or future_gap:
            tier = "watch"
        else:
            tier = "covered"
        if depth_short and len(healthy_here) >= starters_n:
            reasons.append(f"thin depth: {len(healthy_here)} healthy {pos} for {starters_n} starter{'s' if starters_n != 1 else ''} plus a bye/injury cover")
        if weakest["pct"] >= SECONDARY_RANK_PCT:
            reasons.append(f"{weakest['slot']} is {_ordinal(weakest['rank'])} of {weakest['of']} in the league")
        if upgrade["ppw"] >= MATERIAL_UPGRADE_PPW and upgrade["name"]:
            reasons.append(f"{upgrade['name']} on the wire would add ~{upgrade['ppw']:.1f} pts/week")
        if injured_starters:
            reasons.append("injured: " + ", ".join(p.name for p in injured_starters[:2]))
        if future_gap:
            reasons.append("aging starter(s) " + ", ".join(p.name for p in aging[:2]) + " with no young cover")
        need_type = _need_type(tier, depth_short=depth_short, future_gap=future_gap)
        score = (
            weakest["pct"]
            + min(1.0, max(0.0, upgrade["ppw"]) / (MATERIAL_UPGRADE_PPW * 4))
            + 0.25 * min(2, depth_short)
            + 0.15 * (1 if future_gap else 0)
            + 0.20 * (1 if injured_starters else 0)
        )
        positions.append({
            "position": pos,
            "tier": tier,
            "score": round(score, 3),
            "starters": starters_n,
            "weakest_slot": weakest,
            "slot_ranks": slot_ranks,
            "upgrade": upgrade,
            "wire": wire,
            "wire_verdict": wire_verdict,
            "stash": stash,
            "healthy_count": len(healthy_here),
            "required_depth": required_depth,
            "depth_short": depth_short,
            "injured_starters": [p.name for p in injured_starters],
            "injured_starter_ids": [str(p.player_id) for p in injured_starters],
            "ir_starters": [p.name for p in ir_starters],
            "aging_starters": [p.name for p in aging],
            "future_gap": future_gap,
            "need_type": need_type,
            "relative_weakness": weakest["pct"] >= SECONDARY_RANK_PCT,
            "strength": weakest["pct"] <= STRENGTH_RANK_PCT and tier == "covered",
            "surplus": bool(spare) and tier in ("watch", "covered"),
            "surplus_player_ids": [p.player_id for p in spare] if tier in ("watch", "covered") else [],
            "reasons": reasons,
        })
    positions.sort(key=lambda d: (-TIER_ORDER[d["tier"]], -d["score"], d["position"]))
    needed = [d["position"] for d in positions if d["tier"] in ("primary", "secondary")]
    biggest = positions[0] if positions else None
    no_need = bool(biggest) and biggest["tier"] in ("watch", "covered")
    biggest_need = biggest["position"] if biggest and biggest["tier"] in ("primary", "secondary") else None
    headline = ""
    if biggest:
        ws = biggest["weakest_slot"]
        if biggest["tier"] in ("primary", "secondary"):
            # ``positions[0]`` is the weakest position by tier then score: the
            # biggest need, whatever the tier (a tier only grades how fixable it is).
            lead = "Biggest need"
            detail = f"your {ws['slot']} is {_ordinal(ws['rank'])} of {ws['of']}"
            if biggest["reasons"] and ws["pct"] < SECONDARY_RANK_PCT:
                detail = biggest["reasons"][0]
            headline = f"{lead}: {biggest['position']}, {detail}.{wire_clause(biggest)}"
        else:
            headline = (
                f"No urgent need: your weakest spot is {ws['slot']} ({_ordinal(ws['rank'])} of {ws['of']}, "
                f"no free agent adds a meaningful {biggest['position']} upgrade)."
                if biggest["upgrade"]["ppw"] < MATERIAL_UPGRADE_PPW
                else f"No urgent need: your weakest spot is {ws['slot']} ({_ordinal(ws['rank'])} of {ws['of']})."
            )
    return {
        "model_version": MODEL_VERSION,
        "needed_positions": needed,
        "biggest_need": biggest_need,
        "outsized_adds": outsized_adds(positions, biggest_need),
        "weakest_position": biggest["position"] if biggest else None,
        "no_need": no_need,
        "headline": headline,
        "positions": positions,
        "league_size": len(league_table),
        "basis": "offseason" if not rvc.window.in_season else "in_season",
        "dynasty": bool(dynasty),
        "model_status": status,
    }


# --- the league-wide need table ----------------------------------------------

# Strategy used when a surface has no declared posture of its own. Needs are
# lineup-points and league-rank facts; the posture only reweights value, so one
# neutral key keeps every non-Waivers surface answering identically.
NEUTRAL_STRATEGY = "retool"


@dataclass(frozen=True)
class LeagueNeeds:
    """``assess_needs`` for every roster in a league, built once."""

    by_roster: Mapping[str, Mapping[str, Any]]
    status: Mapping[str, Any]

    def for_roster(self, roster_id: Any) -> Mapping[str, Any] | None:
        return self.by_roster.get(str(roster_id))


_LEAGUE_NEEDS_CACHE: list[tuple[tuple, Any, LeagueNeeds, float]] = []
_LEAGUE_NEEDS_CACHE_MAX = 16
# A frame tag names a shared-cache entry, not a snapshot, so an entry keyed on tags is reused for at most the derived-cache
# window (the same bound every other tag-keyed memo uses). Entries keyed on object identity are exact and never age out.
_LEAGUE_NEEDS_TAG_TTL = derived_cache.DEFAULT_TTL_SECONDS


def _frame_identity(frame: pd.DataFrame | None) -> tuple | None:
    """Cache identity of an input frame: its shared-cache content tag when it has one (``derived_cache.tag_frame``), so two
    requests (or two surfaces) holding separate copies of the same cached frame share one need model; otherwise the object
    itself (an untagged or since-modified frame only matches itself)."""

    if frame is None:
        return None
    tag = derived_cache.frame_key(frame) if derived_cache.ENABLED else ""
    return ("tag", tag) if tag else ("id", id(frame))


def _rosters_signature(rosters: Iterable[Mapping[str, Any]]) -> tuple:
    return tuple(sorted(
        (
            str(r.get("roster_id")),
            tuple(sorted(str(p) for p in (r.get("players") or []) if p is not None)),
            tuple(sorted(str(p) for p in (r.get("reserve") or []) if p is not None)),
            tuple(sorted(str(p) for p in (r.get("taxi") or []) if p is not None)),
        )
        for r in rosters
    ))


def league_needs(
    *,
    valued: pd.DataFrame,
    rosters: Sequence[Mapping[str, Any]],
    league: Mapping[str, Any] | None,
    settings: Mapping[str, Any],
    score_field: str,
    strategy: str = NEUTRAL_STRATEGY,
    pool: pd.DataFrame | None = None,
    status: Mapping[str, Any] | None = None,
    only_roster_ids: Iterable[Any] | None = None,
) -> LeagueNeeds:
    """Need / surplus for every roster, from one lineup-model calibration.

    ``only_roster_ids`` limits the per-roster assessment to those rosters (the league-wide
    calibration, rostered-value scale and position table are still built from every roster, so
    each assessed roster's entry is identical to the full table's). Callers that read a single
    roster (``for_roster``) pass it and skip the other rosters' lineup-model runs. A cached
    full-league table serves a subset request.

    The one entry point for surfaces that are not Waivers (Waivers builds its
    own context with the caller's posture, projections and real free-agent
    pool and calls ``assess_needs`` directly; same function, same thresholds).
    Memoized per (valued frame object, rosters, settings, strategy, pool).

    Expected data / lookup failures for ONE roster are reported through
    ``model_status`` (``need_model_failed``) and that roster is absent from the
    table; anything else is a bug and propagates."""

    league = league or {}
    settings = dict(settings)
    pool_id = _frame_identity(pool)
    settings_key = repr(sorted((str(k), repr(v)) for k, v in settings.items()))
    wanted = None if only_roster_ids is None else frozenset(str(r) for r in only_roster_ids)
    base_key = (_frame_identity(valued), pool_id, score_field, strategy, _rosters_signature(rosters), settings_key)
    key = base_key + (wanted,)
    now = time.monotonic()
    tagged = "tag" in {ident[0] for ident in (base_key[0], pool_id) if ident}
    for entry_key, _held, cached, stored_at in _LEAGUE_NEEDS_CACHE:
        if entry_key == key or (wanted is not None and entry_key == base_key + (None,)):
            if tagged and now - stored_at > _LEAGUE_NEEDS_TAG_TTL:
                continue
            return cached

    out_status = model_status.merge(status)
    by_roster: dict[str, Mapping[str, Any]] = {}
    if valued is not None and not valued.empty and rosters:
        window = season_window(settings)
        dynasty = str(settings.get("league_format") or "") == "Dynasty"
        ids_by_roster = {
            str(r.get("roster_id")): {str(p) for p in (r.get("players") or []) if p is not None} for r in rosters
        }
        rostered = set().union(*ids_by_roster.values())
        values = pd.to_numeric(
            valued[valued["player_id"].astype(str).isin(rostered)][score_field], errors="coerce"
        ).dropna().tolist()
        model_ctx = tlm.get_context(
            valued, settings, score_field if score_field in valued.columns else "value_score",
            window=window, strategy=strategy, waiver_df=pool,
        )
        league_table = league_position_table(valued, rosters, model_ctx)
        for roster in rosters:
            rid = str(roster.get("roster_id"))
            if wanted is not None and rid not in wanted:
                continue
            roster_df = valued[valued["player_id"].astype(str).isin(ids_by_roster[rid])].copy()
            if roster_df.empty:
                continue
            try:
                rvc = build_context(
                    roster_df=roster_df, all_players_df=valued, pool=pool, my_roster=roster, league=league,
                    settings=settings, score_field=score_field, strategy=strategy, window=window,
                    league_rostered_values=values, status=out_status,
                )
                by_roster[rid] = assess_needs(rvc, league_table, rid, dynasty=dynasty)
            except model_status.LOOKUP_ERRORS:
                logger.warning("need model failed (roster=%s)", rid, exc_info=True)
                model_status.add(out_status, "need_model_failed")
    result = LeagueNeeds(by_roster=by_roster, status=out_status)
    _LEAGUE_NEEDS_CACHE.append((key, (valued, pool), result, now))
    del _LEAGUE_NEEDS_CACHE[:-_LEAGUE_NEEDS_CACHE_MAX]
    return result
