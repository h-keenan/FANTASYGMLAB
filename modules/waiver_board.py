"""The Waiver Board: "what is worth doing on the wire" for ANY roster, strong ones included.

Priority Adds (``modules.waivers_logic.shared_waiver_adds``) answers one question, "what does your lineup NEED",
and a strong team has no need, so its list is empty (docs: the strong-roster probe). This module answers the other
questions and is purely additive: it never loosens a Priority Adds gate, never touches their ranking and reads the
same lineup model (``modules.roster_value_model``) and the same drop engine (``modules.drop_candidates``).

Six categories, each with its own honest empty reason:

* ``upgrades``  any priced add worth >= UPGRADE_MIN_PPW lineup pts/wk over your starter (pricing the top
                WIRE_PRICED_PER_POSITION per position), at ANY need tier;
* ``stashes``   handcuffs / backups behind your top-3 starters per position and rising young upside backups;
* ``block``     free agents a likely playoff opponent needs (their own need model prices the add);
* ``streamers`` this week only: weekly projection (opponent-defense adjusted) vs your weakest starter;
* ``next_year`` dynasty only: age-curve value gain for young players with a rising role (and a future gap);
* ``swap``      your worst droppable bench player vs the best free agent by value, even with open roster spots.

A player appears ONCE, in the first category (in the order above) he qualifies for; the rest become ``also`` tags.
Every item carries the evidence numbers and an add/drop pair. Nothing here is a new opaque score: the "signals agree"
list is the evidence rows themselves.
"""

from __future__ import annotations

from typing import Any, Callable, Mapping, Sequence

import pandas as pd

from modules import age_profile, drop_candidates as dc, roster_value_model as rvm, trade_lineup_model as tlm
from modules.coerce import float_finite_or_default, float_finite_or_none
from modules.frame_records import frame_records
from modules.rankings import age_multiplier

MODEL_VERSION = "waiver-board-v1"
CATEGORY_ORDER = ("upgrades", "stashes", "block", "streamers", "next_year", "swap")
CATEGORY_LABELS = {
    "upgrades": "Upgrades",
    "stashes": "Stashes",
    "block": "Block",
    "streamers": "Streamers this week",
    "next_year": "Next-year stashes",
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
SIGNAL_MIN_PPG = 9.0  # "Output" signal: points per game at or above this (replay: best separation of winners, was 7.0)
UPSIDE_LABELS = frozenset({"backup with upside", "starter at risk", "committee back", "handcuff"})
UPSIDE_VALUE_QUANTILE = 0.75  # upside stashes must sit in the top quartile of the wire's value at their position
STREAMER_MIN_GAIN = 1.5  # projected points this week over your weakest starter at the slot
TIER_FACTOR = {"weak": 1.08, "average": 1.0, "tough": 0.92}  # opponent-defense tier -> weekly projection factor
BLOCK_MIN_OPPONENT_PPW = 1.0
BLOCK_MAX_OPPONENTS = 3
BLOCK_MIN_PLAYOFF_PROB = 20.0
NEXT_YEAR_MIN_GAIN = 150.0  # value points gained by next year's age curve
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


def _fa_rows(free_agents: pd.DataFrame, played_ids: set[str] | None) -> list[dict[str, Any]]:
    """Real, actionable free agents: not stale, not role-blocked, not locked, and (when known) with a game played."""

    rows: list[dict[str, Any]] = []
    for row in frame_records(free_agents):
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
    # An "upside" stash must be a meaningful asset, not just any young player on the wire: top quartile of the
    # free-agent pool's value at his position.
    by_pos: dict[str, list[float]] = {}
    for r in rows:
        by_pos.setdefault(_text(r.get("position")).upper(), []).append(_value(r, score_field))
    floor = {pos: sorted(vals)[int(len(vals) * UPSIDE_VALUE_QUANTILE)] for pos, vals in by_pos.items() if vals}
    for r in rows:
        pid, pos = _text(r["player_id"]), _text(r.get("position")).upper()
        if pid in seen or pos not in SKILL or _value(r, score_field) < floor.get(pos, 0.0):
            continue
        age = float_finite_or_none(r.get("age"))
        rising = _text(r.get("workload_trend")).casefold() == "rising"
        label = _text(r.get("opportunity_label")).casefold() in UPSIDE_LABELS
        if (rising or label) and age is not None and age <= age_profile.YOUNG_UPSIDE_MAX_AGE and _value(r, score_field) > 0:
            ppg = _ppg(r) or 0.0
            out.append((pid, ppg * 0.3, {
                "stash_kind": "upside",
                "lineup": {},
                "why": f"Upside backup: age {age:.0f} with a {'rising role' if rising else _text(r.get('opportunity_label')).lower()}. One injury ahead of him and he is a starter.",
            }))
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


# --- assembly ------------------------------------------------------------------------------------------------------


def _signals(item: Mapping[str, Any]) -> list[dict[str, Any]]:
    """Six evidence rows; ``agree`` is True/False/None (None = not enough data)."""

    ev = item["evidence"]
    usage = ev.get("usage")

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
    tier = ev.get("opponent_defense_tier")
    lineup = item.get("lineup") or {}
    lineup_ok = (lineup.get("ppw") or lineup.get("week_gain") or lineup.get("at_risk_ppw") or lineup.get("their_ppw") or 0) > 0 or (item.get("value_delta") or 0) > 0
    cost = ev.get("cost") or {}
    return [
        usage_signal("role", "Role", role),
        usage_signal("volume", "Volume", volume),
        {"key": "output", "label": "Output", "agree": (ppg is not None and ppg >= SIGNAL_MIN_PPG) if ppg is not None else None, "text": out_text},
        {"key": "schedule", "label": "Schedule", "agree": None if not tier else tier != "tough",
         "text": f"{tier.capitalize()} matchup" + (f" vs {ev['opponent']}" if ev.get("opponent") else "") if tier else "No matchup tier"},
        {"key": "lineup", "label": "Lineup math", "agree": bool(lineup_ok), "text": item.get("why", "")},
        {"key": "cost", "label": "Cost", "agree": cost.get("fair"), "text": cost.get("text") or "No cost guidance"},
    ]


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
) -> dict[str, Any]:
    rows = _fa_rows(free_agents, played_ids)
    by_id = {_text(r["player_id"]): r for r in rows}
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
            f"None. No free agent is a direct backup behind your top {STASH_TOP_STARTERS} starters at QB/RB/WR/TE, "
            "and none is a young player with a rising role."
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
    else:
        candidates["next_year"] = _next_year_candidates(rvc, rows, score_field, needs_model)
        if not candidates["next_year"]:
            reasons["next_year"] = "None. No young free agent has a rising role and a meaningful age-curve gain."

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

    columns: dict[str, dict[str, Any]] = {}
    total = 0
    best: dict[str, Any] | None = None
    for cat in CATEGORY_ORDER:
        mine = [e for e in candidates[cat] if home.get(e[0]) == cat]
        items: list[dict[str, Any]] = []
        for pid, score, extra in mine[:max_items]:
            row = by_id[pid]
            base = project(row)
            drop = dc.suggest_drop_for_add(rvc, row, untouchable=untouchable or set(), usage=usage_guard or {})
            cut = drop.get("drop") or (drop.get("cheapest") if drop.get("no_good_drop") else None)
            opponent = base.get("opponent")
            u = usage_for(row) if usage_for else None
            item = {
                **base,
                **{k: v for k, v in extra.items() if k not in ("lineup",)},
                "category": cat,
                "score": base.get("score"),
                "board_score": round(score, 2),
                "also": [CATEGORY_LABELS[c] for c in also.get(pid, [])],
                "lineup": extra.get("lineup") or {},
                "value": _value(row, score_field),
                "value_delta": (cut["effect"]["value_delta"] if cut and cut.get("effect") else extra.get("value_delta")),
                "add_drop": {
                    "add": {"player_id": pid, "name": base.get("name"), "position": base.get("position")},
                    "drop": ({"player_id": cut["player_id"], "name": cut["name"], "position": cut.get("position")} if cut else None),
                    "open_spot": bool(drop.get("drop_required") is False),
                    "no_good_drop": bool(drop.get("no_good_drop")),
                    "why": drop.get("why") or "",
                },
                "evidence": {
                    "ppg": float_finite_or_none(row.get("ppg")), "proj_ppg": float_finite_or_none(row.get("proj_ppg")),
                    "position_rank": base.get("position_rank"), "opponent": opponent,
                    "opponent_defense_tier": base.get("opponent_defense_tier"),
                    "schedule_note": base.get("schedule_note"), "bye_week": base.get("bye_week"),
                    "usage": u,
                    "roster_pct": None,  # league-wide ownership is not in the data; never faked
                    "cost": (cost_for(row) if cost_for else {}) or {},
                },
            }
            signals = _signals(item)
            item["signals"] = signals
            item["signals_agree"] = sum(1 for s in signals if s["agree"] is True)
            item["signals_known"] = sum(1 for s in signals if s["agree"] is not None)
            item["signals_total"] = len(signals)
            items.append(item)
        total += len(mine)
        columns[cat] = {
            "label": CATEGORY_LABELS[cat], "count": len(mine), "items": items,
            "empty_reason": "" if mine else reasons.get(cat) or _claimed_reason(candidates[cat], home),
        }
        for item in items:
            if best is None or (item["signals_agree"], -CATEGORY_ORDER.index(cat)) > (best["signals_agree"], -CATEGORY_ORDER.index(best["category"])):
                best = item
    return {
        "model_version": MODEL_VERSION,
        "checked": checked,
        "actionable": len(rows),
        "total": total,
        "counts": {c: columns[c]["count"] for c in CATEGORY_ORDER},
        "needs": len(needed_positions),
        "no_need": not needed_positions,
        "categories": columns,
        "best_move": best,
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
