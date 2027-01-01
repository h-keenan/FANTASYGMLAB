"""The Waiver Board: "what is worth doing on the wire" for ANY roster, strong ones included.

Priority Adds (``modules.waivers_logic.shared_waiver_adds``) answers one question, "what does your lineup NEED",
and a strong team has no need, so its list is empty (docs: the strong-roster probe). This module answers the other
questions and is purely additive: it never loosens a Priority Adds gate, never touches their ranking and reads the
same lineup model (``modules.roster_value_model``) and the same drop engine (``modules.drop_candidates``).

Seven categories, each with its own honest empty reason:

* ``upgrades``        any priced add worth >= UPGRADE_MIN_PPW lineup pts/wk over your starter (pricing the top
                      WIRE_PRICED_PER_POSITION per position), at ANY need tier;
* ``streamers``       this week only: weekly projection (opponent-defense adjusted) vs your weakest starter;
* ``stashes``         handcuffs to YOUR starters only (insurance, never ahead of an upgrade or a streamer);
* ``block``           free agents a likely playoff opponent needs (their own need model prices the add);
* ``next_year``       dynasty only: age-curve value gain for young players with a rising role (and a future gap);
* ``dynasty_upside``  dynasty only: young, high-value players with little or no production yet (a stash for the future),
                      with reasons built only from facts the data holds;
* ``swap``            your worst droppable bench player vs the best free agent by value, even with open roster spots.

A player appears ONCE, in the first category (in the order above) he qualifies for; the rest become ``also`` tags.
Every item carries the evidence numbers and an add/drop pair. Nothing here is a new opaque score: the "signals agree"
list is the evidence rows themselves (four of them, see ``_signals``).

"Best move" is a weighted choice, not a signal count. Each pick gets a strength (0-1) against a meaningful-move bar, and
the categories are weighted by the posture (``posture_model.ORIENTATION``) and the season calendar
(``trade_grade.SeasonWindow``, the team's playoff odds): a contender or a team in a playoff race values this week's
points, a rebuilder or the offseason values future value. The winner explains in one line why it won.
"""

from __future__ import annotations

from typing import Any, Callable, Mapping, Sequence

import pandas as pd

from modules import waiver_never_played
from modules import age_profile, drop_candidates as dc, draft_capital, posture_model, roster_value_model as rvm, trade_lineup_model as tlm
from modules.coerce import float_finite_or_default, float_finite_or_none
from modules.frame_records import frame_records
from modules.rankings import age_multiplier, is_ruled_out

MODEL_VERSION = "waiver-board-v2"
CATEGORY_ORDER = ("upgrades", "streamers", "stashes", "block", "next_year", "dynasty_upside", "swap")
CATEGORY_LABELS = {
    "upgrades": "Upgrades",
    "stashes": "Stashes",
    "block": "Block",
    "streamers": "Streamers this week",
    "next_year": "Next-year stashes",
    "dynasty_upside": "Dynasty upside",
    "swap": "Swap dead weight",
}
UPGRADE_MIN_PPW = rvm.FILLS_NEED_MIN_PPW  # 0.25 pts/wk; the same bar a Priority Add uses, minus the need-tier gate
WIRE_PRICED_PER_POSITION = 10  # Priority Adds prices 5; the board prices 10
STASH_TOP_STARTERS = 3
# Share of a starter's weekly points a direct backup inherits when he misses time. Measured by the season replay
# (scripts/waiver_board_replay.py tune; docs/audits/2026-12-waiver-board-replay.md): the stash's points in the weeks
# his lead was out over the lead's projection, shrunk toward the previous judgment values (30 pseudo-observations).
# Was QB 0.9 / RB 0.7 / WR 0.4 / TE 0.5.
BACKUP_TRANSFER_SHARE = {"QB": 0.7, "RB": 0.6, "WR": 0.35, "TE": 0.4}
STASH_HORIZON_WEEKS = 4  # a stash is insurance for the next month: he must be able to play in it
STASH_MIN_AVAILABILITY = 0.5  # mean availability (lineup model: bye, ruled out, absence) over that window
SIGNAL_MIN_SNAP_PCT = 40.0  # "Role" signal: snap share at or above this
ROLE_MIN_SNAP_PCT = 20.0  # headline gate: the least season snap share that counts as a real role
STASH_NO_ROLE_LABEL = "Stash, no role yet"
SIGNAL_MIN_PPG = 9.0  # "Output" signal: points per game at or above this (replay: best separation of winners, was 7.0)
UPSIDE_LABELS = frozenset({"backup with upside", "starter at risk", "committee back", "handcuff"})
UPSIDE_VALUE_QUANTILE = 0.75  # upside stashes must sit in the top quartile of the wire's value at their position
STREAMER_MIN_GAIN = 1.5  # projected points this week over your weakest starter at the slot
TIER_FACTOR = {"weak": 1.08, "average": 1.0, "tough": 0.92}  # opponent-defense tier -> weekly projection factor
BLOCK_MIN_OPPONENT_PPW = 1.0
BLOCK_MAX_OPPONENTS = 3
BLOCK_MIN_PLAYOFF_PROB = 20.0
NEXT_YEAR_MIN_GAIN = 150.0  # value points gained by next year's age curve
# Dynasty upside: a young, valuable player the wire holds because he has not produced yet.
DYNASTY_UPSIDE_LOW_PPG = 6.0  # "little or no production": below FLEX-startable output (or no ppg on record)
DYNASTY_UPSIDE_TOP_PER_POSITION = 6  # best by value at the position among the wire's low-production young players
# --- best move: weighted choice across categories ---------------------------------------------------------------------
NOW_MEANINGFUL_PPW = 3.0  # a move worth +3 pts/wk over the weeks that still count is a full-strength "now" pick
STARTER_MISS_RATE = 0.10  # share of games a starter misses: how often a handcuff is actually used
INSURANCE_WEIGHT = 0.5  # a handcuff insures; it is weighted at half a lineup upgrade and never outranks one
BLOCK_WEIGHT = 0.5  # denying a playoff rival is worth half of improving yourself
# Weeks the "now" weight is read over, as a share of the schedule: the later it is, the more the race decides it.
MAX_ITEMS_PER_CATEGORY = 4
MAX_QUALIFYING_PER_CATEGORY = 8  # a category is its best picks, not every qualifying body on the wire
FLEX_POSITIONS = ("RB", "WR", "TE")
SKILL = ("QB", "RB", "WR", "TE")


def _text(value: Any) -> str:
    return rvm._text(value)


def _ppg(row: Mapping[str, Any]) -> float | None:
    proj = float_finite_or_none(row.get("proj_ppg"))
    return proj if proj is not None else float_finite_or_none(row.get("ppg"))


def _blocked(row: Mapping[str, Any]) -> bool:
    return _text(row.get("workload_trend")).casefold() == "blocked"


def has_real_role(item: Mapping[str, Any], row: Mapping[str, Any]) -> bool:
    """True when a free agent has real playing time right now: the one gate for the "Best add this week" headline.

    Never a role: a dynasty-upside stash (he has not produced yet, by definition), the rankings' own "no current role"
    tier (``workload_trend == Blocked``) and a player ruled out. Otherwise a role is shown by usage (season snap share at
    or above ``ROLE_MIN_SNAP_PCT`` or any opportunity volume) or, where usage is not tracked (QB, K) or unavailable, by
    real production this season (``ppg`` above zero). A rookie with no snaps and no points has none of these."""

    if item.get("category") == "dynasty_upside" or _blocked(row):
        return False
    if is_ruled_out(_text(row.get("status")), _text(row.get("injury_status"))):
        return False
    usage = (item.get("evidence") or {}).get("usage")
    if usage:
        snap = usage.get("snap_pct")
        volume = (usage.get("volume") or {}).get("per_game")
        if (snap is not None and snap >= ROLE_MIN_SNAP_PCT) or (volume is not None and volume > 0):
            return True
        if snap is not None or volume is not None:
            return False
    ppg = float_finite_or_none(row.get("ppg"))
    return ppg is not None and ppg > 0


def _value(row: Mapping[str, Any], score_field: str) -> float:
    return float_finite_or_default(row.get(score_field), 0.0)


def _starters(rvc: rvm.RosterValueContext) -> list[Any]:
    """Roster players in the best lineup at least half the remaining weeks, best first by ppg."""

    out = [
        rvc.profiles[pid] for pid, share in rvc.start_share.items()
        if share >= rvm.CORE_START_SHARE and pid in rvc.profiles and rvc.profiles[pid].ppg is not None
    ]
    out.sort(key=lambda p: (-(p.ppg or 0.0), p.player_id))
    return out


def _weakest_starter(rvc: rvm.RosterValueContext, position: str, *, flex: bool = False) -> Any | None:
    pool = [p for p in _starters(rvc) if (p.position in FLEX_POSITIONS if flex else p.position == position)]
    return min(pool, key=lambda p: (p.ppg or 0.0, p.player_id)) if pool else None


def _availability(rvc: rvm.RosterValueContext, rows: Sequence[Mapping[str, Any]], weeks: int = 1) -> dict[str, float]:
    """Mean availability of each free agent row over the next ``weeks`` weeks, from the lineup model's own profile of him
    (bye, ruled out, estimated absence). Every row is profiled: ``model_ctx.waiver`` only keeps the few who could crack a lineup."""

    if not rows:
        return {}
    now = max(1, rvc.window.current_week)
    span = range(now, now + max(1, weeks))
    profiles = tlm.profile_roster(pd.DataFrame(list(rows)), rvc.model_ctx, free_agent=True)
    return {p.player_id: sum(p.availability(w, now) for w in span) / len(span) for p in profiles}


def _fa_rows(
    free_agents: pd.DataFrame,
    played_ids: set[str] | None,
    players: pd.DataFrame | None = None,
    *,
    never_played_rule: bool = True,
) -> list[dict[str, Any]]:
    """Real, actionable free agents: not stale, not role-blocked, not locked, and (when known) with a game played.

    Nobody with no recorded NFL game is ever a board item unless real news backs him
    (``modules.waiver_never_played``, the same rule Priority Adds apply). ``never_played_rule=False`` is only for the
    dynasty-upside rows, see the note in ``build_waiver_board``."""

    rows: list[dict[str, Any]] = []
    frame = waiver_never_played.gate(free_agents, players=players) if never_played_rule else free_agents
    for row in frame_records(frame):
        pid = _text(row.get("player_id"))
        if not pid or row.get("stale_free_agent") or _blocked(row):
            continue
        if _text(row.get("acquisition")) == "locked_until_waivers":
            continue
        if played_ids is not None and pid not in played_ids:
            continue
        rows.append(row)
    return rows


# --- candidate builders (each returns [(player_id, score, extra)] best first) ---------------------------------------


def _upgrade_candidates(rvc: rvm.RosterValueContext, by_id: Mapping[str, Mapping[str, Any]]) -> tuple[list, dict[str, Any]]:
    out: list[tuple[str, float, dict[str, Any]]] = []
    best: dict[str, float] = {}
    for pos in SKILL:
        wire = rvm.wire_options(rvc, pos, limit=WIRE_PRICED_PER_POSITION)
        best[pos] = max([o["ppw"] for o in wire], default=0.0)
        for o in wire:
            if o["ppw"] < UPGRADE_MIN_PPW or o["player_id"] not in by_id:
                continue
            slot = _weakest_starter(rvc, pos, flex=False)
            flex = _weakest_starter(rvc, pos, flex=True) if pos in FLEX_POSITIONS else None
            # The starter the add actually displaces: the weakest at his room that he outscores, else the flex.
            target = slot if slot is not None and o["ppg"] > (slot.ppg or 0.0) else flex or slot
            out.append((o["player_id"], o["ppw"], {
                "lineup": {
                    "ppw": o["ppw"], "ros": o["ros"], "bar": UPGRADE_MIN_PPW,
                    "vs_name": target.name if target else None, "vs_ppg": round(target.ppg, 1) if target and target.ppg is not None else None,
                },
                "why": (
                    f"Beats your {target.position} {target.name} by +{o['ppw']:.1f} pts/wk (+{o['ros']:.0f} pts rest of season)."
                    if target else f"Worth +{o['ppw']:.1f} pts/wk in your lineup."
                ),
            }))
    out.sort(key=lambda e: (-e[1], e[0]))
    return out, best


def _stash_candidates(rvc: rvm.RosterValueContext, rows: Sequence[Mapping[str, Any]], score_field: str) -> list:
    # Insurance is only worth a roster spot if the stash can play in the window it insures (not hurt himself).
    availability = _availability(rvc, rows, STASH_HORIZON_WEEKS)
    rows = [r for r in rows if availability.get(_text(r.get("player_id")), 1.0) >= STASH_MIN_AVAILABILITY]
    starters_by_pos: dict[str, list[Any]] = {}
    for p in _starters(rvc):
        if p.position in BACKUP_TRANSFER_SHARE:
            starters_by_pos.setdefault(p.position, []).append(p)
    # Top-3 starters per position by weekly points.
    cuffable = [p for ps in starters_by_pos.values() for p in ps[:STASH_TOP_STARTERS]]
    best_by_team_pos: dict[tuple[str, str], float] = {}
    for r in rows:
        key = (_text(r.get("team")).upper(), _text(r.get("position")).upper())
        best_by_team_pos[key] = max(best_by_team_pos.get(key, 0.0), _value(r, score_field))
    out: list[tuple[str, float, dict[str, Any]]] = []
    seen: set[str] = set()
    for r in rows:
        pid, pos, team = _text(r["player_id"]), _text(r.get("position")).upper(), _text(r.get("team")).upper()
        value = _value(r, score_field)
        if pos not in BACKUP_TRANSFER_SHARE or value <= 0 or not team:
            continue
        behind = [p for p in cuffable if p.position == pos and p.team.upper() == team and value < rvc.healthy_value.get(p.player_id, 1e12)]
        label = _text(r.get("opportunity_label")).casefold()
        direct = value >= best_by_team_pos.get((team, pos), 0.0) or label in UPSIDE_LABELS or _text(r.get("handcuff_of"))
        if behind and direct:
            lead = max(behind, key=lambda p: rvc.start_share.get(p.player_id, 0.0) * (p.ppg or 0.0))
            share = rvc.start_share.get(lead.player_id, 0.0)
            at_risk = share * (lead.ppg or 0.0) * BACKUP_TRANSFER_SHARE[pos]
            out.append((pid, 100.0 + at_risk, {
                "stash_kind": "handcuff",
                "stash_for": {"player_id": lead.player_id, "name": lead.name, "position": pos, "ppg": round(lead.ppg or 0.0, 1)},
                "lineup": {"at_risk_ppw": round(at_risk, 1), "transfer_share": BACKUP_TRANSFER_SHARE[pos]},
                "why": (
                    f"Handcuff to your {lead.name}: if he misses time, this player inherits about "
                    f"{int(BACKUP_TRANSFER_SHARE[pos] * 100)}% of that work ({at_risk:.1f} pts/wk of your lineup rides on it)."
                ),
            }))
            seen.add(pid)
    out.sort(key=lambda e: (-e[1], e[0]))
    return out


def _slot_label(pos: str) -> str:
    return "FLEX" if pos in FLEX_POSITIONS else pos


def _streamer_candidates(
    rvc: rvm.RosterValueContext, rows: Sequence[Mapping[str, Any]], tier_for: Callable[[str, str], str | None]
) -> list:
    out: list[tuple[str, float, dict[str, Any]]] = []
    # A streamer only scores if he plays THIS week: weight his projection by the lineup model's own availability
    # (bye, ruled out, partial absence), the same figure that prices every roster player.
    availability = _availability(rvc, rows, 1)
    for r in rows:
        pos = _text(r.get("position")).upper()
        if pos not in ("TE", "K", "RB", "WR") or (_ppg(r) is None):
            continue
        target = _weakest_starter(rvc, pos, flex=pos in ("RB", "WR"))
        if pos == "TE":
            target = _weakest_starter(rvc, "TE")
        if target is None or target.ppg is None:
            continue
        team = _text(r.get("team"))
        fa_tier, st_tier = tier_for(team, pos), tier_for(target.team, target.position)
        fa_week = _ppg(r) * TIER_FACTOR.get(fa_tier or "average", 1.0) * availability.get(_text(r["player_id"]), 1.0)
        st_week = target.ppg * TIER_FACTOR.get(st_tier or "average", 1.0)
        gain = fa_week - st_week
        if gain >= STREAMER_MIN_GAIN and (fa_tier == "weak" or fa_tier is None or gain >= STREAMER_MIN_GAIN * 1.5):
            out.append((_text(r["player_id"]), gain, {
                "week_only": True,
                "lineup": {"week_gain": round(gain, 1), "week_proj": round(fa_week, 1), "vs_name": target.name, "vs_week_proj": round(st_week, 1)},
                "why": (
                    f"Projects {fa_week:.1f} this week vs {st_week:.1f} for your {_slot_label(pos)} {target.name} "
                    f"({gain:+.1f}){' against a soft defense for his position' if fa_tier == 'weak' else ''}."
                ),
            }))
    out.sort(key=lambda e: (-e[1], e[0]))
    return out


def _next_year_candidates(
    rvc: rvm.RosterValueContext, rows: Sequence[Mapping[str, Any]], score_field: str, needs_model: Mapping[str, Any] | None
) -> list:
    gap_positions = {e["position"] for e in (needs_model or {}).get("positions") or () if e.get("future_gap")}
    out: list[tuple[str, float, dict[str, Any]]] = []
    for r in rows:
        pos, age, value = _text(r.get("position")).upper(), float_finite_or_none(r.get("age")), _value(r, score_field)
        if pos not in SKILL or age is None or value <= 0 or age > age_profile.YOUNG_UPSIDE_MAX_AGE + 1:
            continue
        rising = _text(r.get("workload_trend")).casefold() == "rising" or _text(r.get("opportunity_label")).casefold() in UPSIDE_LABELS
        if not rising:
            continue
        base = age_multiplier(pos, age)
        gain = value * (age_multiplier(pos, age + 1) / base - 1.0) if base else 0.0
        gap = pos in gap_positions
        if gain < NEXT_YEAR_MIN_GAIN and not gap:
            continue
        out.append((_text(r["player_id"]), max(gain, 0.0) * (1.5 if gap else 1.0) + (1.0 if gap else 0.0), {
            "next_year_gain": round(gain),
            "fills_future_gap": gap,
            "lineup": {},
            "why": (
                f"Young and rising: age {age:.0f}, value {value:,.0f} now and about {value + gain:,.0f} next year on the age curve"
                + (f". Your {pos} room has aging starters and no young cover." if gap else ".")
            ),
        }))
    out.sort(key=lambda e: (-e[1], e[0]))
    return out


def _ordinal_word(n: int) -> str:
    return {1: "first", 2: "second", 3: "third", 4: "fourth", 5: "fifth"}.get(n, f"{n}th")


def _league_position_ranks(rvc: rvm.RosterValueContext, score_field: str) -> dict[str, list[float]]:
    """Valued players' values per position, best first (the league-wide scale a position rank is read against)."""

    cached = getattr(rvc, "_board_rank_cache", None)
    if cached is not None:
        return cached
    out: dict[str, list[float]] = {}
    frame = rvc.all_players if rvc.all_players is not None else rvc.frame
    if frame is not None and not frame.empty and score_field in frame.columns and "position" in frame.columns:
        for pos, vals in frame.assign(_v=pd.to_numeric(frame[score_field], errors="coerce")).dropna(subset=["_v"]).groupby(
            frame["position"].astype(str).str.upper()
        )["_v"]:
            out[str(pos)] = sorted((float(v) for v in vals if v > 0), reverse=True)
    try:
        object.__setattr__(rvc, "_board_rank_cache", out)
    except Exception:  # a frozen/slotted context just recomputes
        pass
    return out


def league_position_rank(rvc: rvm.RosterValueContext, score_field: str, position: str, value: float) -> int | None:
    """1-based rank of ``value`` among every valued player at ``position`` (by the same value scale); None without data."""

    vals = _league_position_ranks(rvc, score_field).get(position.upper())
    if not vals or value <= 0:
        return None
    return 1 + sum(1 for v in vals if v > value)


def _depth_context(rvc: rvm.RosterValueContext, row: Mapping[str, Any]) -> dict[str, Any] | None:
    """His depth-chart slot and the starter ahead of him, only when the data holds both."""

    order = float_finite_or_none(row.get("depth_chart_order"))
    team, pos = _text(row.get("team")).upper(), _text(row.get("position")).upper()
    frame = rvc.all_players
    if not order or order < 1 or not team or frame is None or frame.empty:
        return None
    pid = _text(row.get("player_id"))
    same = frame[
        (frame["team"].astype(str).str.upper() == team)
        & (frame["position"].astype(str).str.upper() == pos)
        & (frame["player_id"].astype(str) != pid)
    ]
    if "depth_chart_order" not in same.columns:
        return {"slot": int(order), "ahead": None}
    ahead = same[pd.to_numeric(same["depth_chart_order"], errors="coerce") < order].copy()
    ahead["_o"] = pd.to_numeric(ahead["depth_chart_order"], errors="coerce")
    ahead = ahead[ahead["_o"] >= 1].sort_values("_o")
    lead = ahead.iloc[0].to_dict() if not ahead.empty else None
    return {
        "slot": int(order),
        "ahead": (
            {"name": _text(lead.get("name")), "age": float_finite_or_none(lead.get("age"))} if lead and _text(lead.get("name")) else None
        ),
    }


def _upside_reasons(
    rvc: rvm.RosterValueContext, row: Mapping[str, Any], score_field: str, *, age: float, value: float, posture: str
) -> list[str]:
    """Explicit reasons, each from a field the row or roster actually holds. A missing fact is never claimed."""

    pos, team = _text(row.get("position")).upper(), _text(row.get("team")).upper()
    reasons: list[str] = []
    phase = age_profile.phase(pos, age)
    left = age_profile.prime_years_left(pos, age)
    if phase in ("rising", "prime") and left is not None:
        reasons.append(f"Age {age:.0f}: {left:.0f} prime year{'s' if round(left) != 1 else ''} left at {pos}.")
    else:
        reasons.append(f"Age {age:.0f}.")
    years = float_finite_or_none(row.get("years_exp"))
    if years is not None:
        n = int(years) + 1
        reasons.append(f"Season {n} in the league.")
    rank = league_position_rank(rvc, score_field, pos, value)
    mine = sorted((v for pid, v in rvc.healthy_value.items() if pid in rvc.profiles and rvc.profiles[pid].position == pos), reverse=True)
    place = 1 + sum(1 for v in mine if v > value)
    bits = [f"Value {value:,.0f}"]
    if rank is not None:
        bits.append(f"{pos}{rank} in the league")
    bits.append(f"would be your {_ordinal_word(place)}-most valuable {pos}" if mine else f"you roster no other {pos}")
    reasons.append(", ".join(bits) + ".")
    depth = _depth_context(rvc, row)
    if depth:
        line = f"Depth chart: {pos}{depth['slot']} on {team}"
        if depth["ahead"]:
            ahead = depth["ahead"]
            line += f", behind {ahead['name']}" + (f" (age {ahead['age']:.0f})" if ahead.get("age") is not None else "")
        reasons.append(line + ".")
    rnd = draft_capital.draft_round_for(row.get("name"), pos)
    if rnd:
        reasons.append(f"Drafted in round {rnd}.")
    ppg = _ppg(row)
    reasons.append("No game stats on record yet." if ppg is None else f"{ppg:.1f} ppg so far.")
    if posture in ("rebuild", "tank"):
        reasons.append("A rebuild buys this kind of asset.")
    return reasons


def _dynasty_upside_candidates(
    rvc: rvm.RosterValueContext, rows: Sequence[Mapping[str, Any]], score_field: str
) -> list:
    """Young, valuable, not producing yet: the dynasty stash. Needs only data the row holds (age, value, ppg)."""

    floor = dc.DROP_MAX_VALUE_SHARE * max(rvc.high_value, 1.0)
    pool: dict[str, list[tuple[float, Mapping[str, Any], float]]] = {}
    for r in rows:
        pos, value = _text(r.get("position")).upper(), _value(r, score_field)
        age = float_finite_or_none(r.get("age"))
        if pos not in SKILL or age is None or value < floor:
            continue
        if not age_profile.is_young(pos, age, legacy_max=age_profile.YOUNG_UPSIDE_MAX_AGE):
            continue
        ppg = _ppg(r)
        if ppg is not None and ppg >= DYNASTY_UPSIDE_LOW_PPG:
            continue
        pool.setdefault(pos, []).append((value, r, age))
    out: list[tuple[str, float, dict[str, Any]]] = []
    for pos, entries in pool.items():
        entries.sort(key=lambda e: (-e[0], _text(e[1].get("player_id"))))
        for value, r, age in entries[:DYNASTY_UPSIDE_TOP_PER_POSITION]:
            reasons = _upside_reasons(rvc, r, score_field, age=age, value=value, posture=rvc.strategy)
            out.append((_text(r["player_id"]), value, {
                "lineup": {},
                "upside_reasons": reasons,
                "why": " ".join(reasons),
            }))
    out.sort(key=lambda e: (-e[1], e[0]))
    return out


def _block_candidates(
    rvc: rvm.RosterValueContext,
    by_id: Mapping[str, Mapping[str, Any]],
    opponents: Sequence[Mapping[str, Any]],
    opponent_needs: Mapping[str, Mapping[str, Any]],
) -> list:
    out: dict[str, tuple[str, float, dict[str, Any]]] = {}
    for opp in opponents[:BLOCK_MAX_OPPONENTS]:
        rid = str(opp.get("roster_id"))
        model = opponent_needs.get(rid)
        if not model:
            continue
        for entry in model.get("positions") or ():
            for o in (entry.get("wire") or [])[:3]:
                pid = str(o.get("player_id"))
                ppw = float(o.get("ppw") or 0.0)
                if ppw < BLOCK_MIN_OPPONENT_PPW or pid not in by_id:
                    continue
                ws = entry.get("weakest_slot") or {}
                extra = {
                    "block_for": {
                        "roster_id": rid, "team_name": opp.get("team_name"), "seed": opp.get("seed"),
                        "playoff_probability": opp.get("playoff_probability"), "meet_note": opp.get("meet_note"),
                        "their_ppw": round(ppw, 1), "their_slot": ws.get("slot"), "their_slot_rank": ws.get("rank"),
                    },
                    "lineup": {"their_ppw": round(ppw, 1)},
                    "why": (
                        f"{opp.get('team_name') or 'A likely playoff opponent'} would start him: +{ppw:.1f} pts/wk"
                        f"{' (their ' + str(ws['slot']) + ' ranks ' + str(ws['rank']) + ' of ' + str(ws['of']) + ')' if ws.get('slot') else ''}."
                        " Adding him costs you only the cut."
                    ),
                }
                if pid not in out or ppw > out[pid][1]:
                    out[pid] = (pid, ppw, extra)
    return sorted(out.values(), key=lambda e: (-e[1], e[0]))


def _swap_candidates(
    rvc: rvm.RosterValueContext,
    rows: Sequence[Mapping[str, Any]],
    score_field: str,
    untouchable: set[str],
    usage_guard: Mapping[str, Mapping[str, Any]],
) -> tuple[list, dict[str, Any]]:
    droppable = dc.droppable_players(rvc, untouchable=untouchable, usage=usage_guard, limit=3)
    players = droppable.get("players") or []
    info: dict[str, Any] = {"droppable": len(players)}
    if not players:
        return [], info
    worst = players[0]
    wid = str(worst["player_id"])
    pool = sorted((r for r in rows if _text(r.get("position")).upper() in SKILL), key=lambda r: -_value(r, score_field))[:12]
    scored: list[tuple[str, float, dict[str, Any]]] = []
    for r in pool:
        result = dc._score(rvc, wid, [r])
        effect = dc._effect(result)
        if effect["value_delta"] <= 0 or effect["score"] <= 0:
            continue
        scored.append((_text(r["player_id"]), float(effect["score"]), {
            "swap_out": {"player_id": wid, "name": worst.get("name"), "position": worst.get("position")},
            "lineup": {"ros": effect["lineup_points_ros"], "ppw": effect["lineup_points_per_week"]},
            "value_delta": effect["value_delta"],
            "why": (
                f"{worst.get('name')} is your most cuttable player ({'; '.join(worst.get('reasons') or [])[:90] or 'no lineup role'}). "
                f"Swapping gains {effect['value_delta']:+,.0f} value and {effect['lineup_points_ros']:+.0f} lineup pts."
            ),
        }))
    scored.sort(key=lambda e: (-e[1], e[0]))
    info["worst"] = wid
    info["worst_name"] = worst.get("name")
    info["worst_value"] = rvc.healthy_value.get(wid, 0.0)
    return scored, info


# --- best move: a weighted choice across categories -------------------------------------------------------------------

# What each category is worth to: "now" (this season's points), "insurance" (a handcuff to a starter), "future" (value
# beyond this season), "block" (denying a rival). The weights below turn posture and calendar into the choice.
CATEGORY_KIND = {
    "upgrades": "now", "streamers": "now", "stashes": "insurance", "block": "block",
    "next_year": "future", "dynasty_upside": "future", "swap": "future",
}


def now_weight(
    strategy: str, window: Any, playoff_odds: float | None = None, one_season: bool = False
) -> tuple[float, str, str]:
    """(weight on this season's lineup points in 0-1, reason code, one-line reason).

    Posture sets the base: ``posture_model.ORIENTATION`` (+1 contender ... -1 tank) mapped to 0-1. The calendar then
    pulls an alive team toward the present: the later in the schedule, and the better the team's own playoff odds, the
    more of the remaining value is this week's points (``late`` squares the share of the season played). Offseason or a
    finished season is all future. A team already out of the race (odds 0) keeps only its posture base."""

    orient = posture_model.ORIENTATION.get(strategy, 0.0)
    base = (1.0 + orient) / 2.0
    if not getattr(window, "in_season", False):
        if one_season:
            return 0.0, "offseason", "The season is over: there is no lineup left to improve."
        return 0.0, "offseason", "The season is over: future value comes first."
    last = max(int(getattr(window, "last_week", 17) or 17), 1)
    week = int(getattr(window, "current_week", 1) or 1)
    start = getattr(window, "playoff_start_week", None)
    odds = playoff_odds if playoff_odds is not None else getattr(window, "playoff_reach", None)
    race = 0.5 if odds is None else max(0.0, min(1.0, float(odds)))
    late = min(1.0, week / last) ** 2
    weight = base + (1.0 - base) * race * late
    in_playoffs = start is not None and week >= start
    if in_playoffs and race <= 0.02:
        weight = min(weight, base)  # eliminated: only the posture is left
    weight = round(max(0.0, min(1.0, weight)), 3)
    if weight >= 0.7:
        if in_playoffs and race <= 0.02:
            if one_season:
                return weight, "eliminated", "Your team is out of the playoffs, so this week's points get no late-season boost."
            return weight, "eliminated", "Your team is out of the playoffs: your posture sets the weighting."
        if in_playoffs and race > 0.02:
            return weight, "playoffs", "It's the playoffs: this week's points come first."
        if race >= 0.5 and (start is None or week >= start - 5):
            return weight, "race", "You're in a playoff race: this week's points come first."
        return weight, "contender", "You're built to win now: this week's points come first."
    if weight <= 0.3:
        if one_season:  # no next year to build for: say where the team stands instead
            return weight, "future", "Your roster and record point away from a title run, so this week's points count for less here."
        return weight, "future", "You're building for the future: next year's value comes first."
    if one_season:
        return weight, "balanced", "You're in the middle of the race: this week's points and the rest of the season both count here."
    return weight, "balanced", "You're balancing this season and the future: both count here."


def _now_points(cat: str, extra: Mapping[str, Any]) -> tuple[float, float]:
    """(points, weeks they are counted over) for a now-type or insurance pick."""

    lineup = extra.get("lineup") or {}
    if cat == "streamers":
        return float(lineup.get("week_gain") or 0.0), 1.0
    if cat == "upgrades":
        return float(lineup.get("ros") or 0.0), 0.0  # weeks filled by the caller (window effective weeks)
    if cat == "stashes":
        return float(lineup.get("at_risk_ppw") or 0.0) * STARTER_MISS_RATE, 0.0
    if cat == "block":
        return float(lineup.get("their_ppw") or 0.0), 0.0
    return 0.0, 0.0


def priority_for(
    cat: str, extra: Mapping[str, Any], *, weight: float, effective_weeks: float, high_value: float, value: float
) -> float:
    """0-1 priority of one pick: category weight (from posture and calendar) times the pick's strength.

    Now-type picks measure points against a meaningful-move bar over the weeks that still count; future picks measure the
    value against the league's high-value threshold. Insurance and block are weighted at a fixed share of a lineup upgrade."""

    kind = CATEGORY_KIND[cat]
    weeks = max(1.0, effective_weeks)
    if kind in ("now", "insurance", "block"):
        points, fixed = _now_points(cat, extra)
        horizon = fixed or weeks
        if cat == "stashes":
            points *= weeks  # expected insured points over the window
            horizon = weeks
        strength = max(0.0, min(1.0, points / (NOW_MEANINGFUL_PPW * horizon if cat != "stashes" else NOW_MEANINGFUL_PPW * horizon)))
        factor = {"now": weight, "insurance": INSURANCE_WEIGHT * weight, "block": BLOCK_WEIGHT * weight}[kind]
        return round(factor * strength, 4)
    scale = max(high_value, 1.0)
    gain = float(extra.get("next_year_gain") or 0.0)
    basis = value + gain if cat == "next_year" else float(extra.get("value_delta") or 0.0) if cat == "swap" else value
    strength = max(0.0, min(1.0, basis / scale))
    return round((1.0 - weight) * strength, 4)


# --- assembly ------------------------------------------------------------------------------------------------------

SIGNAL_KEYS = ("role", "volume", "output", "outlook")


def _signals(item: Mapping[str, Any], row: Mapping[str, Any]) -> list[dict[str, Any]]:
    """Four evidence rows; ``agree`` is True/False/None (None = not enough data).

    Chosen from the six the first version carried by what each separates in the 2026 replay (``waiver_board_replay.py``
    on the merged board: share of picks that beat the top-10 same-position free agents, signal true vs false):

    * ``role``     snap share (true 60% vs false 26%): does he play?
    * ``volume``   opportunities per game (65% vs 21%): is he used?
    * ``output``   points per game and wire rank (66% vs 21%): does he produce?
    * ``outlook``  this week's matchup for a this-week pick (47% vs 42%; weak, but the only context that changes week to
                   week), the age-curve value trend for a future pick, since a matchup says nothing about next year.

    Dropped: ``lineup math`` (true for 97% of picks by construction, it only inflated the count) and ``cost`` (true for
    every pick: a waiver price says nothing about the player). The opportunity or handcuff path is not a signal, it is
    the reason the pick is on the board, so it stays in the pick's own sentence and badges."""

    ev = item["evidence"]
    usage = ev.get("usage")
    cat = item.get("category")

    def usage_signal(key: str, label: str, fn: Callable[[Mapping[str, Any]], tuple[bool | None, str]]) -> dict[str, Any]:
        if not usage:
            return {"key": key, "label": label, "agree": None, "text": "No usage data yet"}
        agree, text = fn(usage)
        return {"key": key, "label": label, "agree": agree, "text": text}

    def role(u: Mapping[str, Any]) -> tuple[bool | None, str]:
        snap = u.get("snap_pct")
        if snap is None:
            return None, "No snap data"
        d = u.get("snap_delta")
        window = "last 4" if d is not None else "this season"
        return (u.get("direction") != "down" and snap >= SIGNAL_MIN_SNAP_PCT), f"Snaps {snap:.0f}% {window}" + (f" ({d:+.0f} pts)" if d is not None else "")

    def volume(u: Mapping[str, Any]) -> tuple[bool | None, str]:
        v = u.get("volume")
        if not v:
            return None, "No volume data"
        return (v["per_game"] >= v.get("good", 0)), f"{v['per_game']:.1f} {v['unit']}/g"

    ppg, rank = ev.get("ppg"), ev.get("position_rank")
    out_text = f"{ppg:.1f} PPG" + (f" ({item['position']}{rank} on the wire)" if rank else "") if ppg is not None else "No games yet"
    output = {"key": "output", "label": "Output", "agree": (ppg >= SIGNAL_MIN_PPG) if ppg is not None else None, "text": out_text}

    if CATEGORY_KIND.get(cat or "") in ("future",) or cat == "stashes":
        gain_ny = item.get("next_year_gain")
        age, pos = item.get("age"), item.get("position")
        phase = age_profile.phase(pos, age) if age is not None else "unknown"
        if gain_ny is not None and gain_ny > 0:
            outlook = {"key": "outlook", "label": "Value trend", "agree": True, "text": f"+{gain_ny:,.0f} value next year on the age curve"}
        elif phase == "unknown":
            outlook = {"key": "outlook", "label": "Value trend", "agree": None, "text": "No age on record"}
        else:
            outlook = {
                "key": "outlook", "label": "Value trend", "agree": phase in ("rising", "prime"),
                "text": f"Age {age:.0f}: {phase} years for a {pos}",
            }
    else:
        tier = ev.get("opponent_defense_tier")
        outlook = {
            "key": "outlook", "label": "Schedule", "agree": None if not tier else tier != "tough",
            "text": (f"{tier.capitalize()} matchup" + (f" vs {ev['opponent']}" if ev.get("opponent") else "")) if tier else "No matchup tier",
        }
    return [usage_signal("role", "Role", role), usage_signal("volume", "Volume", volume), output, outlook]


def _roster_player_cost(
    rvc: rvm.RosterValueContext, score_field: str, pid: str, *, add_value: float, add_ppg: float | None
) -> dict[str, Any]:
    """What a cut costs, in the numbers the user weighs it by: position rank, ppg, value, and the delta against the add."""

    p = rvc.profiles.get(pid)
    value = float(rvc.healthy_value.get(pid, 0.0))
    ppg = p.ppg if p is not None else None
    pos = p.position if p is not None else ""
    rank = league_position_rank(rvc, score_field, pos, value) if pos else None
    return {
        "player_id": pid,
        "name": p.name if p else None,
        "position": pos or None,
        "position_rank": rank,
        "ppg": round(ppg, 1) if ppg is not None else None,
        "value": round(value),
        "start_share": round(rvc.start_share.get(pid, 0.0), 2),
        "value_delta": round(add_value - value),
        "ppg_delta": round(add_ppg - ppg, 1) if (add_ppg is not None and ppg is not None) else None,
    }


def drop_cost_line(cost: Mapping[str, Any], add_name: str | None, action: str = "drop") -> str:
    """One sentence: what you give up and how the add compares. A move to IR gives nothing up: he stays on the roster."""

    bits = []
    if cost.get("position_rank"):
        bits.append(f"{cost['position']}{cost['position_rank']}")
    if cost.get("ppg") is not None:
        bits.append(f"{cost['ppg']:.1f} ppg")
    bits.append(f"value {cost['value']:,}")
    if action == "move_to_ir":
        return f"{cost['name']} ({', '.join(bits)}) moves to IR and stays on your roster."
    line = f"You lose {cost['name']} ({', '.join(bits)})."
    deltas = [f"{cost['value_delta']:+,} value"]
    if cost.get("ppg_delta") is not None:
        deltas.append(f"{cost['ppg_delta']:+.1f} ppg")
    return f"{line} {add_name or 'The add'} vs him: {', '.join(deltas)}."


NO_GOOD_DROP_TEXT = "No good drop: hold your spot."


def build_waiver_board(
    *,
    rvc: rvm.RosterValueContext,
    free_agents: pd.DataFrame,
    score_field: str,
    needs_model: Mapping[str, Any] | None,
    project: Callable[[Mapping[str, Any]], dict[str, Any]],
    played_ids: set[str] | None = None,
    tier_for: Callable[[str, str], str | None] = lambda team, pos: None,
    opponents: Sequence[Mapping[str, Any]] = (),
    opponents_reason: str = "",
    opponent_needs: Mapping[str, Mapping[str, Any]] | None = None,
    dynasty: bool = False,
    in_season: bool = True,
    untouchable: set[str] | None = None,
    usage_guard: Mapping[str, Mapping[str, Any]] | None = None,
    usage_for: Callable[[Mapping[str, Any]], dict[str, Any] | None] | None = None,
    cost_for: Callable[[Mapping[str, Any]], dict[str, Any]] | None = None,
    needed_positions: Sequence[str] = (),
    max_items: int = MAX_ITEMS_PER_CATEGORY,
    playoff_odds: float | None = None,
) -> dict[str, Any]:
    rows = _fa_rows(free_agents, played_ids, rvc.all_players)
    by_id = {_text(r["player_id"]): r for r in rows}
    # Dynasty upside is about players who have NOT produced yet, so the "has played a game" filter that keeps the weekly
    # categories honest does not apply to it.
    # OPEN DECISION (not enforced here): the dynasty-upside category exists to list young players with no production
    # yet, and tests/test_waiver_board.py plus the board golden fixtures assert exactly that (a zero-game second-year
    # RB). Applying the never-played rule would empty the category, so those tests need a product decision first.
    upside_rows = _fa_rows(free_agents, None, rvc.all_players, never_played_rule=False) if dynasty else []
    for r in upside_rows:
        by_id.setdefault(_text(r["player_id"]), r)
    checked = int(len(free_agents)) if free_agents is not None else 0

    candidates: dict[str, list] = {c: [] for c in CATEGORY_ORDER}
    reasons: dict[str, str] = {}

    upgrades, best_ppw = _upgrade_candidates(rvc, by_id)
    candidates["upgrades"] = upgrades
    if not upgrades:
        parts = ", ".join(f"{p} {best_ppw[p]:+.1f}" for p in SKILL if p in best_ppw)
        reasons["upgrades"] = f"None. Best priced add per position (pts/wk): {parts}. The bar is {UPGRADE_MIN_PPW:.2f}."

    candidates["stashes"] = _stash_candidates(rvc, rows, score_field)
    if not candidates["stashes"]:
        reasons["stashes"] = (
            f"None. No free agent is a direct handcuff to one of your top {STASH_TOP_STARTERS} starters at QB/RB/WR/TE."
        )

    opponent_needs = opponent_needs or {}
    if opponents and opponent_needs:
        candidates["block"] = _block_candidates(rvc, by_id, opponents, opponent_needs)
        if not candidates["block"]:
            reasons["block"] = (
                f"None. No likely playoff opponent has a free agent worth {BLOCK_MIN_OPPONENT_PPW:.1f}+ pts/wk to their lineup."
            )
    else:
        reasons["block"] = opponents_reason or "Playoff odds are not ready, so likely opponents are unknown."

    if not in_season:
        reasons["streamers"] = "Streamers are week-specific and the season is not underway."
    else:
        candidates["streamers"] = _streamer_candidates(rvc, rows, tier_for)
        if not candidates["streamers"]:
            reasons["streamers"] = (
                f"None. No free agent TE/K/FLEX projects {STREAMER_MIN_GAIN:.1f}+ points over your weakest starter this week. "
                "Defenses (D/ST) are not projected, so no D/ST streamer is offered."
            )

    if not dynasty:
        reasons["next_year"] = "Dynasty and keeper leagues only. This league does not carry players to next year."
        reasons["dynasty_upside"] = "Dynasty and keeper leagues only. This league does not carry players to next year."
    else:
        candidates["next_year"] = _next_year_candidates(rvc, rows, score_field, needs_model)
        if not candidates["next_year"]:
            reasons["next_year"] = "None. No young free agent has a rising role and a meaningful age-curve gain."
        candidates["dynasty_upside"] = _dynasty_upside_candidates(rvc, upside_rows, score_field)
        if not candidates["dynasty_upside"]:
            reasons["dynasty_upside"] = (
                "None. No young free agent with little production yet carries real dynasty value "
                f"(at least {dc.DROP_MAX_VALUE_SHARE * 100:.0f}% of this league's high-value mark)."
            )

    swap, swap_info = _swap_candidates(rvc, rows, score_field, untouchable or set(), usage_guard or {})
    candidates["swap"] = swap
    if not swap:
        reasons["swap"] = (
            "None. No bench player is cuttable without costing lineup points or value."
            if not swap_info["droppable"]
            else "None. No free agent beats your most cuttable player by enough value."
        )

    for cat in CATEGORY_ORDER:
        candidates[cat] = candidates[cat][:MAX_QUALIFYING_PER_CATEGORY]

    # One player, one category: the first (in CATEGORY_ORDER) he qualifies for; the rest become "also" tags.
    home: dict[str, str] = {}
    also: dict[str, list[str]] = {}
    for cat in CATEGORY_ORDER:
        for pid, _score, _extra in candidates[cat]:
            if pid not in home:
                home[pid] = cat
            else:
                also.setdefault(pid, []).append(cat)

    window = rvc.window
    weight, weight_code, weight_reason = now_weight(rvc.strategy, window, playoff_odds, one_season=not dynasty)
    eff_weeks = float(getattr(window, "effective_weeks", 0.0) or 0.0) if in_season else 0.0
    # A pick that does not help this week's lineup may only cost you a player who is worth less than the add AND outside
    # your startable group (any lineup week, byes and injuries included).
    restricted = {"stashes", "next_year", "dynasty_upside", "block"}

    columns: dict[str, dict[str, Any]] = {}
    total = 0
    everything: list[dict[str, Any]] = []
    for cat in CATEGORY_ORDER:
        mine = [e for e in candidates[cat] if home.get(e[0]) == cat]
        items: list[dict[str, Any]] = []
        for pid, score, extra in mine[:max_items]:
            row = by_id[pid]
            base = project(row)
            add_value = _value(row, score_field)
            add_ppg = _ppg(row)
            restrict = cat in restricted
            drop = dc.suggest_drop_for_add(
                rvc, row, untouchable=untouchable or set(), usage=usage_guard or {},
                outside_startable=restrict, max_drop_value=add_value if restrict else None,
            )
            # A cut is only ever what the drop engine recommends. Its "cheapest" fallback is a diagnostic of the least-bad
            # option when nothing is good, so it is never shown as the pick.
            cut = drop.get("drop")
            no_good = bool(drop.get("no_good_drop"))
            weighted_note = ""
            weighted_cost = 0.0
            if cut is None and no_good and CATEGORY_KIND[cat] == "now" and weight > 0:
                # A this-week pick the drop engine called "no good drop" because every cut gives up value: weigh it. The
                # least valuable player OUTSIDE your startable group is a legal cut when this week's points, at the
                # posture/calendar weight, outweigh the value given up at the complement weight. His cost is shown, never hidden.
                legal = dc.suggest_drop_for_add(
                    rvc, row, untouchable=untouchable or set(), usage=usage_guard or {}, outside_startable=True
                ).get("cheapest")
                if legal:
                    lost = max(0.0, -float((legal.get("effect") or {}).get("value_delta") or 0.0))
                    weighted_cost = (1.0 - weight) * min(1.0, lost / max(rvc.high_value, 1.0))
                    gain_strength = priority_for(
                        cat, {**extra, "value_delta": 0.0}, weight=weight, effective_weeks=eff_weeks,
                        high_value=rvc.high_value, value=add_value,
                    )
                    if gain_strength - weighted_cost > 0:
                        cut, no_good = legal, False
                        weighted_note = (
                            f"This week's points outweigh the value you give up (weighted {gain_strength:.2f} vs {weighted_cost:.2f})."
                        )
            drop_cost = (
                _roster_player_cost(rvc, score_field, str(cut["player_id"]), add_value=add_value, add_ppg=add_ppg) if cut else None
            )
            if drop_cost is not None:
                drop_cost["lineup_pts_ros"] = (cut.get("effect") or {}).get("lineup_points_ros")
                drop_cost["text"] = drop_cost_line(drop_cost, base.get("name"), str(cut.get("action") or "drop"))
            kind = CATEGORY_KIND[cat]
            depth = _depth_context(rvc, row) if cat == "dynasty_upside" else None
            u = usage_for(row) if usage_for else None
            item = {
                **base,
                **{k: v for k, v in extra.items() if k not in ("lineup",)},
                "category": cat,
                "kind": kind,
                "score": base.get("score"),
                "board_score": round(score, 2),
                "also": [CATEGORY_LABELS[c] for c in also.get(pid, [])],
                "lineup": extra.get("lineup") or {},
                "value": add_value,
                "value_delta": (drop_cost["value_delta"] if drop_cost else extra.get("value_delta")),
                "depth": depth,
                "add_drop": {
                    "add": {"player_id": pid, "name": base.get("name"), "position": base.get("position")},
                    "drop": ({"player_id": cut["player_id"], "name": cut["name"], "position": cut.get("position")} if cut else None),
                    "drop_cost": drop_cost,
                    "open_spot": bool(drop.get("drop_required") is False),
                    "no_good_drop": no_good,
                    "hold": no_good and not cut,
                    "weighted": bool(weighted_note),
                    "why": weighted_note or (
                        (f"{NO_GOOD_DROP_TEXT} Nobody you could cut is worth less than {base.get('name')} and off your lineup."
                         if restrict else f"{NO_GOOD_DROP_TEXT} Every player you could cut costs more than he adds.")
                        if no_good else (drop.get("why") or "")
                    ),
                },
                "evidence": {
                    "ppg": float_finite_or_none(row.get("ppg")), "proj_ppg": float_finite_or_none(row.get("proj_ppg")),
                    "position_rank": base.get("position_rank"), "opponent": base.get("opponent"),
                    "opponent_defense_tier": base.get("opponent_defense_tier"),
                    "schedule_note": base.get("schedule_note"), "bye_week": base.get("bye_week"),
                    "usage": u,
                    "roster_pct": None,  # league-wide ownership is not in the data; never faked
                    "cost": (cost_for(row) if cost_for else {}) or {},
                },
            }
            news = _text(row.get(waiver_never_played.NEWS_COLUMN))
            if news:
                # No game on record: the card says in plain words why he is on the board anyway.
                item["zero_game_news"] = news
                item["why"] = f"{news}. {item.get('why') or ''}".strip()
            if cat == "dynasty_upside" and not waiver_never_played.has_played(row):
                # Dynasty stash with no NFL game on record (same definition as the weekly rule): both clients label him.
                item["never_played"] = True
            item["has_role"] = has_real_role(item, row)
            item["priority"] = round(max(0.0, priority_for(
                cat, {**extra, "value_delta": item["value_delta"]}, weight=weight, effective_weeks=eff_weeks,
                high_value=rvc.high_value, value=add_value,
            ) - weighted_cost), 4)
            signals = _signals(item, row)
            item["signals"] = signals
            item["signals_agree"] = sum(1 for s in signals if s["agree"] is True)
            item["signals_known"] = sum(1 for s in signals if s["agree"] is not None)
            item["signals_total"] = len(signals)
            items.append(item)
            everything.append(item)
        total += len(mine)
        columns[cat] = {
            "label": CATEGORY_LABELS[cat], "count": len(mine), "items": items,
            "empty_reason": "" if mine else reasons.get(cat) or _claimed_reason(candidates[cat], home),
        }

    # Insurance never outranks the best upgrade or streamer: it is capped just under them.
    now_best = max((i["priority"] for i in everything if i["kind"] == "now"), default=None)
    if now_best is not None:
        for i in everything:
            if i["kind"] == "insurance" and i["priority"] >= now_best:
                i["priority"] = round(now_best * 0.99, 4)

    # A best move is something you can do: an open spot, an IR move or a cut the engine recommends.
    # The headline also needs a real role: a player with no usage is never "Best add this week" (he may be a stash).
    doable = [i for i in everything if not i["add_drop"]["hold"] and i["priority"] > 0 and i["has_role"]]
    best = max(
        doable,
        key=lambda i: (i["priority"], i["signals_agree"], -CATEGORY_ORDER.index(i["category"])),
        default=None,
    )
    if best is not None:
        best["best_move_reason"] = weight_reason
    # No-role players with real long-term value: a labelled stash in its own lower slot, never a lineup upgrade.
    stash_pool = [
        i for i in everything
        if not i["has_role"] and not i["add_drop"]["hold"] and CATEGORY_KIND[i["category"]] == "future" and (i["value"] or 0) > 0
    ]
    stash_pick = max(stash_pool, key=lambda i: (i["value"], i["priority"]), default=None)
    if stash_pick is not None:
        stash_pick["stash_label"] = STASH_NO_ROLE_LABEL
    order = sorted(
        CATEGORY_ORDER,
        key=lambda c: (-max((i["priority"] for i in columns[c]["items"]), default=-1.0), CATEGORY_ORDER.index(c)),
    )
    return {
        "model_version": MODEL_VERSION,
        "checked": checked,
        "actionable": len(rows),
        "total": total,
        "counts": {c: columns[c]["count"] for c in CATEGORY_ORDER},
        "needs": len(needed_positions),
        "no_need": not needed_positions,
        "categories": columns,
        "category_order": order,
        "best_move": best,
        "stash_pick": stash_pick,
        "priorities": {
            "now_weight": weight, "code": weight_code, "reason": weight_reason, "posture": rvc.strategy,
            "week": getattr(window, "current_week", None), "in_season": bool(getattr(window, "in_season", False)),
            "playoff_odds": playoff_odds,
        },
        "not_shown": [
            {"category": c, "label": CATEGORY_LABELS[c], "reason": columns[c]["empty_reason"]}
            for c in CATEGORY_ORDER if not columns[c]["count"]
        ],
        # Explore all: which category each qualifying player lives in, and the cut every row's value delta is measured against.
        "fits": {pid: CATEGORY_LABELS[cat] for pid, cat in home.items()},
        "cut": (
            {"player_id": swap_info["worst"], "name": swap_info.get("worst_name"), "value": swap_info.get("worst_value")}
            if swap_info.get("worst") else None
        ),
    }


def _claimed_reason(cands: Sequence[Any], home: Mapping[str, str]) -> str:
    where = sorted({CATEGORY_LABELS[home[c[0]]] for c in cands if c[0] in home})
    return f"None of its own: every qualifying player is already shown under {', '.join(where)}." if where else "None today."


def likely_opponents(odds: Mapping[str, Any] | None, my_roster_id: str) -> tuple[list[dict[str, Any]], str]:
    """Likely playoff opponents from the shared playoff odds: the other teams most likely to make the bracket.

    Sleeper's winners bracket is not fetched anywhere, so these are LIKELY opponents (a probability read from the
    simulation), never a confirmed pairing; the board labels them that way. Returns (opponents, reason-if-none)."""

    if not odds or odds.get("reason") or not odds.get("teams"):
        reason = {"offseason": "The season is over, so there are no playoff opponents to block."}.get(
            str((odds or {}).get("reason") or ""), "Playoff odds are not ready, so likely opponents are unknown."
        )
        return [], reason
    teams = odds["teams"]
    mine = next((t for t in teams if str(t.get("roster_id")) == str(my_roster_id)), None)
    others = [t for t in teams if str(t.get("roster_id")) != str(my_roster_id) and float(t.get("playoff_probability") or 0) >= BLOCK_MIN_PLAYOFF_PROB]
    if mine is not None:
        my_seed = float(mine.get("median_seed") or 0)
        others.sort(key=lambda t: (abs(float(t.get("median_seed") or 99) - my_seed), -float(t.get("playoff_probability") or 0)))
    out = []
    for t in others[:BLOCK_MAX_OPPONENTS]:
        seed = t.get("median_seed")
        prob = float(t.get("playoff_probability") or 0)
        out.append({
            "roster_id": str(t.get("roster_id")), "team_name": t.get("team_name"), "seed": seed,
            "playoff_probability": round(prob),
            "meet_note": f"likely opponent: projected {seed}{_suffix(seed)} seed, {round(prob)}% to make the playoffs",
        })
    return out, "" if out else f"No other team has a {BLOCK_MIN_PLAYOFF_PROB:.0f}%+ shot at the playoffs."


def _suffix(n: Any) -> str:
    try:
        i = int(n)
    except (TypeError, ValueError):
        return ""
    return "th" if 10 <= i % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(i % 10, "th")
