"""Season Wrapped recap cards for a real (Sleeper) league: ``trades``, ``waiver``, ``draft`` and ``persona``.

Every number comes from what Sleeper recorded: the weekly matchups (``starters``, ``players_points``, ``players``), the league's
transactions and its draft picks. Nothing is projected or invented; a card that cannot be built is left out and
``deck["unavailable"][card id]`` says why in a plain sentence. The card builders never raise: one failing card never breaks the deck.

Points maths is not repeated here. Trades and waiver pickups are measured by ``modules.wrapped_real_moves.Measure``, the same
"points added to your starting lineup" the ``bestmove`` card uses. Everything is points so far: a trade with picks or young
players in it carries ``future_assets`` and gets neutral wording, because those have value this season's points cannot show.

Card data (all players are ``{id, headshot_id, name, pos, team}``):

* ``trades``  {count, measured, gained, best: {week, net, got, gave, got_picks, gave_picks, future_assets, weeks_started, got_pts,
  gave_pts, reason} | None, points_only, complete}
* ``waiver``  {pickups: [{player, week, pts, net, starts, bid?, dropped}], pickup_count, total_pts, rank, teams, faab?: {spent,
  budget}, got_away: {player, week_dropped, pts, starts} | None, plus player/net/pts/week/dropped of the top pickup}
* ``draft``   {kind: rookie|full, type: snake|linear|auction, season, teams, best, others, graded, kept, picks_total, rule}
* ``persona`` {key, name, glyph, runner_up, lines, axes: {trades, waivers, lineups, keeps} (0..1 within-league percentiles or None),
  axes_missing, facts, risk_axis: None, axes_note, rule}

On by default; ``DGM_WRAPPED_RECAP_CARDS=0`` turns the cards off, see ``recap_enabled``.
"""

from __future__ import annotations

import logging
import os
from typing import Any, Mapping, Sequence

from modules.coerce import float_finite_or_none, float_or_default
from modules.weekly_roundup import normalize_position, optimal_lineup, starting_slots
from modules.wrapped_real_moves import Measure, short_name

logger = logging.getLogger(__name__)

YOUNG_AGE = 23  # a player this young or younger in a trade counts as a future asset (age is only used when the data has it)
TOP_PICKUPS = 3
MAX_OTHER_PICKS = 3
MIN_POOL = 2  # a draft position needs two players to compare
PERCENTILE_HIGH = 0.6
PERCENTILE_LOW = 0.4
GRADE_RULE = (
    "Each pick is compared with the other players drafted at his position: where he was taken (1 = first taken, or most expensive in "
    "an auction) against where he finished that position on points scored on a roster in this league. Score = (taken rank minus "
    "finish rank) divided by the larger of taken rank and 8. A is 0.5 or more, B is 0.2 or more, C is above -0.2, D is above -0.5, "
    "F is lower. Keepers are not graded."
)
PERSONA_RULE = (
    "Each axis is your percentile among the league's managers (0 lowest, 1 highest, ties share the middle). Your type is the axis "
    "you are highest on, if it is 0.6 or more (ties go to trades, then waivers, then lineups, then keeps). Otherwise it is The Steady "
    "Hand when trades and waivers are both 0.4 or less, and The All-Rounder for everyone else."
)
AXES_NOTE = "Four axes. No recorded fact measures risk-taking honestly, so no risk axis is shown."

_WAIVER_KINDS = ("waiver", "free_agent")


def recap_enabled() -> bool:
    """On by default (approved by the product owner 2026-12-29). ``DGM_WRAPPED_RECAP_CARDS=0`` switches the four recap cards,
    and the extra draft requests they need, off again without a release."""

    return os.environ.get("DGM_WRAPPED_RECAP_CARDS", "").strip().lower() not in {"0", "false", "no", "off"}


def _info(pid: str, lookup: Mapping[str, Mapping[str, Any]], meta: Mapping[str, Any] | None = None) -> dict[str, Any]:
    i = lookup.get(pid) or {}
    meta = meta or {}
    name = i.get("name") or " ".join(x for x in (meta.get("first_name"), meta.get("last_name")) if x) or "Unavailable player"
    return {"id": pid, "headshot_id": pid if pid.isdigit() else None, "name": name,
            "pos": i.get("position") or meta.get("position") or "", "team": i.get("team") or meta.get("team") or ""}


def _complete_txs(transactions: Mapping[int, Sequence[Mapping[str, Any]] | None]) -> list[tuple[int, Mapping[str, Any]]]:
    """Completed transactions as ``(week, tx)`` in the order they happened, each transaction once."""

    out: list[tuple[int, Mapping[str, Any]]] = []
    seen: set[str] = set()
    for wk in sorted(transactions):
        for tx in transactions[wk] or ():
            if not isinstance(tx, Mapping) or tx.get("status") != "complete":
                continue
            tid = str(tx.get("transaction_id") or "")
            if tid:
                if tid in seen:
                    continue
                seen.add(tid)
            try:
                leg = int(tx.get("leg") or wk)
            except (TypeError, ValueError):
                leg = wk
            out.append((leg, tx))
    out.sort(key=lambda lt: (lt[0], float_or_default(lt[1].get("created"))))
    return out


def _owner_map(raw: Any) -> dict[str, Any]:
    return {str(p): r for p, r in raw.items()} if isinstance(raw, Mapping) else {}


def _percentile(values: Mapping[Any, float | None], who: Any) -> float | None:
    """Mid-rank percentile of ``who`` among the managers that have a value: 1.0 is above everyone, 0.0 below everyone, 0.5 all tied."""

    mine = values.get(who)
    others = [v for k, v in values.items() if k != who and v is not None]
    if mine is None or not others:
        return None
    below = sum(1 for v in others if v < mine) + 0.5 * sum(1 for v in others if v == mine)
    return round(below / len(others), 3)


# ---------------------------------------------------------------- who made the moves

def made_by_owner(tx: Mapping[str, Any], owner_ids: Sequence[str] | None) -> bool:
    """A transaction's ``creator`` is the Sleeper user who submitted it: the claimant for a waiver or free agent move, only the proposer
    for a trade, the commissioner for a ``commissioner`` move. True when that user is the roster's current owner or a co-owner."""

    return bool(owner_ids) and str(tx.get("creator") or "") in {str(o) for o in owner_ids or ()}


def takeover_proven(
    rid: int, transactions: Mapping[int, Sequence[Mapping[str, Any]] | None] | None, draft_data: Mapping[str, Any] | None, owner_ids: Sequence[str] | None,
) -> bool:
    """True only on hard evidence that someone else ran this roster: a draft pick the roster made that Sleeper says another user made, or a
    completed waiver or free agent move on it whose creator is not the current owner or a co-owner. Trades prove nothing (the creator is
    the proposer, who may be the other side) and neither do commissioner moves (the commissioner's id is not a manager's). No owner known:
    never proven."""

    if not owner_ids:
        return False
    all_picks = (draft_data or {}).get("picks") or ()
    proxies = pick_proxies(all_picks)
    if any(isinstance(p, Mapping) and p.get("roster_id") == rid and not made_by_me(p, owner_ids, proxies) for p in all_picks):
        return True
    for _, tx in _complete_txs(transactions or {}):
        if tx.get("type") in _WAIVER_KINDS and rid in (tx.get("roster_ids") or ()) and str(tx.get("creator") or "") and not made_by_owner(tx, owner_ids):
            return True
    return False


def trades_tied_to_owner(rid: int, transactions: Mapping[int, Sequence[Mapping[str, Any]] | None] | None, owner_ids: Sequence[str] | None) -> bool:
    """Every trade of this roster was proposed by the current owner or a co-owner (the only way a trade can be tied to one person)."""

    mine = [tx for _, tx in _complete_txs(transactions or {}) if tx.get("type") == "trade" and rid in (tx.get("roster_ids") or ())]
    return bool(mine) and all(made_by_owner(tx, owner_ids) for tx in mine)


# ---------------------------------------------------------------- trades

def _picks_of(tx: Mapping[str, Any], rid: int) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    got: list[dict[str, Any]] = []
    gave: list[dict[str, Any]] = []
    for pk in tx.get("draft_picks") or ():
        if not isinstance(pk, Mapping):
            continue
        row = {"season": str(pk.get("season") or ""), "round": pk.get("round")}
        row["label"] = f"{row['season']} round {row['round']} pick".strip() if row["round"] else "A draft pick"
        if pk.get("owner_id") == rid and pk.get("previous_owner_id") != rid:
            got.append(row)
        elif pk.get("previous_owner_id") == rid:
            gave.append(row)
    return got, gave


def _is_young(pid: str, lookup: Mapping[str, Mapping[str, Any]]) -> bool:
    age = float_finite_or_none((lookup.get(pid) or {}).get("age"))
    return age is not None and 0 < age <= YOUNG_AGE


def trades_card(
    m: Measure, rid: int, transactions: Mapping[int, Sequence[Mapping[str, Any]] | None], lookup: Mapping[str, Mapping[str, Any]],
    *, partial: bool, takeover: bool = False, owner_ids: Sequence[str] | None = None,
) -> tuple[dict[str, Any] | None, str | None]:
    """``(data, why-not)`` for the trades card. Net points are ``Measure.trade``: what you got added to your lineup minus what you sent
    scored in the new owner's lineup, from the week of the trade on."""

    if takeover and not trades_tied_to_owner(rid, transactions, owner_ids):
        return None, "This team changed hands during the season and its trades cannot be tied to you, so they are left out."
    rows: list[dict[str, Any]] = []
    count = 0
    for leg, tx in _complete_txs(transactions):
        if tx.get("type") != "trade" or rid not in (tx.get("roster_ids") or ()):
            continue
        count += 1
        t = m.trade(tx, rid, leg)
        got_picks, gave_picks = _picks_of(tx, rid)
        t.update({"got_picks": got_picks, "gave_picks": gave_picks, "measured": bool(t["got"] or t["sent"]),
                  "future_assets": bool(got_picks or gave_picks or any(_is_young(p, lookup) for p in t["got"] + t["sent"]))})
        rows.append(t)
    if not count:
        return None, "You have not made a trade so far this season." if partial else "You did not make a trade this season."
    measured = [t for t in rows if t["measured"]]
    best = max(measured, key=lambda t: (round(t["net"], 1), -t["week"])) if measured else None
    packed = None
    if best:
        got_txt = " and ".join([short_name(_info(p, lookup)["name"]) for p in best["got"]] + [p["label"] for p in best["got_picks"]]) or "nothing"
        gave_txt = " and ".join([short_name(_info(p, lookup)["name"]) for p in best["sent"]] + [p["label"] for p in best["gave_picks"]]) or "nothing"
        span = "so far " if partial else ""
        reason = f"In week {best['week']} you got {got_txt} for {gave_txt}. On points {span}this season it is a net of {best['net']:+.1f}."
        if best["future_assets"]:
            reason += " Picks and young players are worth more than one season of points, so this is not the whole story."
        packed = {"week": best["week"], "net": round(best["net"], 1), "got": [_info(p, lookup) for p in best["got"]],
                  "gave": [_info(p, lookup) for p in best["sent"]], "got_picks": best["got_picks"], "gave_picks": best["gave_picks"],
                  "future_assets": best["future_assets"], "weeks_started": best["weeks_started"], "got_pts": round(best["got_pts"], 1),
                  "gave_pts": round(best["gave_pts"], 1), "reason": reason}
    missing = [wk for wk, tx in transactions.items() if tx is None]
    return {"count": count, "measured": len(measured), "gained": sum(1 for t in measured if t["net"] > 0), "best": packed,
            "points_only": True, "complete": not missing}, None


# ---------------------------------------------------------------- waiver

def _pickups(
    m: Measure, rid: int, txs: Sequence[tuple[int, Mapping[str, Any]]], owner_ids: Sequence[str] | None = None, *, only_owner: bool = False,
) -> list[dict[str, Any]]:
    """Waiver and free-agent adds of one roster with the points they scored in that roster's starting lineup. A player's weeks belong to
    his latest acquisition by this roster (so a player picked up, traded away and traded back is not counted twice)."""

    events: dict[str, list[tuple[int, Mapping[str, Any]]]] = {}
    for leg, tx in txs:
        for pid, owner in _owner_map(tx.get("adds")).items():
            if owner == rid:
                events.setdefault(pid, []).append((leg, tx))
    out: list[dict[str, Any]] = []
    for pid, evs in events.items():
        for i, (leg, tx) in enumerate(evs):
            if tx.get("type") not in _WAIVER_KINDS:
                continue
            if only_owner and not made_by_owner(tx, owner_ids):
                continue  # a previous manager's move
            nxt = evs[i + 1][0] if i + 1 < len(evs) else None
            if nxt is not None and nxt <= leg:
                continue
            net, base, started = m.run(pid, rid, leg, to_week=None if nxt is None else nxt - 1)
            bid = (tx.get("settings") or {}).get("waiver_bid") if isinstance(tx.get("settings"), Mapping) else None
            drop = next((p for p, r in _owner_map(tx.get("drops")).items() if r == rid), None)
            out.append({"pid": pid, "week": leg, "pts": net + base, "net": net, "starts": len(started), "bid": bid, "drop": drop,
                        "type": tx.get("type")})
    return out


def waiver_card(
    m: Measure, rid: int, roster_ids: Sequence[int], transactions: Mapping[int, Sequence[Mapping[str, Any]] | None],
    lookup: Mapping[str, Mapping[str, Any]], settings: Mapping[str, Any] | None, *, partial: bool, takeover: bool = False,
    owner_ids: Sequence[str] | None = None,
) -> tuple[dict[str, Any] | None, str | None]:
    txs = _complete_txs(transactions)
    mine = _pickups(m, rid, txs, owner_ids, only_owner=takeover)
    if not mine and takeover:
        return None, "This team changed hands during the season and its waiver moves were made by a previous manager, so they are left out."
    if not mine:
        return None, "You have not added anyone from waivers or free agency so far." if partial else "You did not add anyone from waivers or free agency."
    totals = {r: sum(p["pts"] for p in _pickups(m, r, txs)) for r in roster_ids}
    totals[rid] = sum(p["pts"] for p in mine)
    rank = None if takeover else 1 + sum(1 for r, v in totals.items() if r != rid and v > totals[rid])  # never ranked on part of a season
    started = sorted((p for p in mine if p["starts"]), key=lambda p: (-p["pts"], p["week"], p["pid"]))
    if not started:
        return None, "None of your waiver adds started for you yet." if partial else "None of your waiver adds started for you."
    settings = settings or {}
    faab = int(float_or_default(settings.get("waiver_type"))) == 2
    top: list[dict[str, Any]] = []
    for p in started[:TOP_PICKUPS]:
        row: dict[str, Any] = {"player": _info(p["pid"], lookup), "week": p["week"], "pts": round(p["pts"], 1), "net": round(p["net"], 1),
                               "starts": p["starts"], "dropped": _info(p["drop"], lookup) if p["drop"] else None}
        if faab and p["type"] == "waiver" and p["bid"] is not None:
            row["bid"] = int(float_or_default(p["bid"]))
        top.append(row)
    data: dict[str, Any] = {"pickups": top, "pickup_count": len(mine), "total_pts": round(totals[rid], 1), "rank": rank, "teams": len(totals),
                            "got_away": _got_away(m, rid, txs, lookup, owner_ids if takeover else None), **{k: top[0][k] for k in ("player", "net", "pts", "week", "dropped")}}
    if takeover:
        data["partial_owner"] = True
        data.pop("rank")
        data.pop("teams")
    if faab and not takeover:  # money spent before the takeover is not yours to report, so no budget line
        budget = int(float_or_default(settings.get("waiver_budget"), 100.0))
        spent = 0
        for _, tx in txs:
            if tx.get("type") == "waiver" and any(r == rid for r in _owner_map(tx.get("adds")).values()):
                bid = (tx.get("settings") or {}).get("waiver_bid") if isinstance(tx.get("settings"), Mapping) else None
                spent += int(float_or_default(bid))
            elif tx.get("type") == "trade":
                for mv in tx.get("waiver_budget") or ():
                    if isinstance(mv, Mapping):
                        amt = int(float_or_default(mv.get("amount")))
                        budget += amt if mv.get("receiver") == rid else -amt if mv.get("sender") == rid else 0
        data["faab"] = {"spent": spent, "budget": budget}
    return data, None


def _got_away(
    m: Measure, rid: int, txs: Sequence[tuple[int, Mapping[str, Any]]], lookup: Mapping[str, Mapping[str, Any]], only_by: Sequence[str] | None = None,
) -> dict[str, Any] | None:
    """A player you dropped (not traded) who then scored the most in other rosters' starting lineups."""

    best: dict[str, Any] | None = None
    for leg, tx in txs:
        if tx.get("type") not in _WAIVER_KINDS and tx.get("type") != "commissioner":
            continue
        if only_by is not None and not made_by_owner(tx, only_by):
            continue
        for pid, owner in _owner_map(tx.get("drops")).items():
            if owner != rid:
                continue
            pts = 0.0
            starts = 0
            for wk in range(max(1, leg), m.n_weeks + 1):
                for r, v in m.views[wk].items():
                    if r != rid and pid in v["starters"] and pid in v["pts"]:
                        pts += v["pts"][pid]
                        starts += 1
            if starts and pts > 0 and (best is None or (pts, -leg) > (best["pts"], -best["leg"])):
                best = {"pid": pid, "pts": pts, "starts": starts, "leg": leg}
    if not best:
        return None
    return {"player": _info(best["pid"], lookup), "week_dropped": best["leg"], "pts": round(best["pts"], 1), "starts": best["starts"]}


# ---------------------------------------------------------------- draft

def pick_proxies(picks: Sequence[Mapping[str, Any]] | None) -> frozenset[str]:
    """Users who entered picks for two or more rosters of this draft (an offline draft run by one person, or a commissioner covering for an
    absent manager). Such a user's ``picked_by`` says nothing about who owned the roster, so it counts as no name at all."""

    rosters: dict[str, set[Any]] = {}
    for p in picks or ():
        if isinstance(p, Mapping) and p.get("picked_by") and p.get("roster_id") is not None:
            rosters.setdefault(str(p["picked_by"]), set()).add(p["roster_id"])
    return frozenset(u for u, r in rosters.items() if len(r) >= 2)


def made_by_me(pick: Mapping[str, Any], owner_ids: Sequence[str] | None, proxies: frozenset[str] = frozenset()) -> bool:
    """False only when Sleeper names who made the pick, that user made picks for this roster alone, and they are not the roster's current
    manager (a team taken over after the draft). With no owner known, no ``picked_by``, or a ``picked_by`` who entered picks for several
    rosters, the roster that made the pick decides."""

    if not owner_ids:
        return True
    who = str(pick.get("picked_by") or "")
    return not who or who in proxies or who in {str(o) for o in owner_ids}


def choose_draft(drafts: Sequence[Mapping[str, Any]] | None, season: str) -> Mapping[str, Any] | None:
    """This league's draft for the season: a finished one beats an unfinished one, then the most recent start."""

    ours = [d for d in drafts or () if isinstance(d, Mapping) and str(d.get("season") or "") == str(season) and d.get("draft_id")]
    if not ours:
        return None
    return max(ours, key=lambda d: (d.get("status") == "complete", float_or_default(d.get("start_time")), str(d.get("draft_id"))))


def season_points(weeks: Sequence[Sequence[Mapping[str, Any]]]) -> dict[str, float] | None:
    """Points every player scored on any roster of the league (``None`` when no week carried per-player points)."""

    out: dict[str, float] = {}
    seen = False
    for rows in weeks:
        for r in rows:
            pp = r.get("players_points")
            if isinstance(pp, Mapping) and pp:
                seen = True
                for pid, v in pp.items():
                    f = float_finite_or_none(v)
                    if f is not None:
                        out[str(pid)] = out.get(str(pid), 0.0) + f
    return out if seen else None


def _grade(score: float) -> str:
    return "A" if score >= 0.5 else "B" if score >= 0.2 else "C" if score > -0.2 else "D" if score > -0.5 else "F"


def draft_card(
    draft_data: Mapping[str, Any] | None, rid: int, weeks: Sequence[Sequence[Mapping[str, Any]]], lookup: Mapping[str, Mapping[str, Any]],
    *, season: str, partial: bool, owner_ids: Sequence[str] | None = None,
) -> tuple[dict[str, Any] | None, str | None]:
    if draft_data is None:
        return None, "We could not read this league's draft right now."
    draft = draft_data.get("chosen")
    if not draft:
        return None, f"This league has no draft recorded for the {season} season." if season else "This league has no draft recorded this season."
    if draft.get("status") != "complete":
        return None, "This season's draft has not finished, so there is nothing to grade yet."
    picks = [p for p in draft_data.get("picks") or () if isinstance(p, Mapping) and p.get("player_id") and isinstance(p.get("roster_id"), int)]
    if not picks:
        return None, "We could not read this season's draft picks right now."
    pts = season_points(weeks)
    if pts is None:
        return None, "This league's weekly player scores were not available, so the draft is left out."
    settings = draft.get("settings") if isinstance(draft.get("settings"), Mapping) else {}
    kind = "rookie" if int(float_or_default(settings.get("player_type"), -1.0)) == 1 else "full"
    dtype = str(draft.get("type") or "snake")
    auction = dtype == "auction"
    teams = int(float_or_default(settings.get("teams"))) or len({p["roster_id"] for p in picks})

    def pos_of(p: Mapping[str, Any]) -> str:
        meta = p.get("metadata") if isinstance(p.get("metadata"), Mapping) else {}
        return normalize_position(meta.get("position") or (lookup.get(str(p["player_id"])) or {}).get("position"))

    def cost(p: Mapping[str, Any]) -> float:
        meta = p.get("metadata") if isinstance(p.get("metadata"), Mapping) else {}
        return float_or_default(meta.get("amount"))

    proxies = pick_proxies(picks)
    kept = [p for p in picks if p.get("is_keeper")]
    chosen = [p for p in picks if not p.get("is_keeper") and pos_of(p)]
    pools: dict[str, list[Mapping[str, Any]]] = {}
    for p in chosen:
        pools.setdefault(pos_of(p), []).append(p)
    rows: list[dict[str, Any]] = []
    for pos, pool in pools.items():
        if len(pool) < MIN_POOL:
            continue
        order = sorted(pool, key=(lambda p: (-cost(p), int(float_or_default(p.get("pick_no"))))) if auction
                       else (lambda p: int(float_or_default(p.get("pick_no")))))
        taken = {str(p["player_id"]): i + 1 for i, p in enumerate(order)}
        score_of = {str(p["player_id"]): pts.get(str(p["player_id"]), 0.0) for p in pool}
        for p in pool:
            if p["roster_id"] != rid or not made_by_me(p, owner_ids, proxies):  # the roster that made the pick owns it, unless a previous manager made it
                continue
            pid = str(p["player_id"])
            finish = 1 + sum(1 for v in score_of.values() if v > score_of[pid])
            n = taken[pid]
            score = (n - finish) / max(n, 8)
            no = int(float_or_default(p.get("pick_no")))
            row: dict[str, Any] = {"player": _info(pid, lookup, p.get("metadata") if isinstance(p.get("metadata"), Mapping) else None),
                                   "position": pos, "taken_rank": n, "finish": finish, "pts": round(score_of[pid], 1),
                                   "grade": _grade(score), "score": round(score, 2), "overall": None, "round": None, "pick": None, "label": None}
            if auction:
                row["cost"] = int(cost(p))
            else:
                per = (no - 1) % teams + 1 if teams else None
                row.update({"overall": no, "round": p.get("round"), "pick": per, "label": f"{p.get('round')}.{per:02d}" if per and p.get("round") else None})
            rows.append({**row, "_k": (score, n - finish, -no)})
    on_roster = [p for p in picks if p["roster_id"] == rid]
    mine_all = [p for p in on_roster if made_by_me(p, owner_ids, proxies)]
    if on_roster and not mine_all:
        return None, "This team's picks in the draft were made by a previous manager, so there is nothing of yours to show."
    if not mine_all:
        return None, "You did not make any picks in this season's draft."
    if not rows:
        return None, "None of your picks in this season's draft can be compared yet."
    rows.sort(key=lambda r: r["_k"], reverse=True)
    for r in rows:
        r.pop("_k")
    return {"kind": kind, "type": dtype, "season": season, "teams": teams, "best": rows[0], "others": rows[1:1 + MAX_OTHER_PICKS],
            "graded": len(rows), "kept": sum(1 for p in kept if p["roster_id"] == rid and made_by_me(p, owner_ids, proxies)), "picks_total": len(mine_all),
            "points_so_far": partial, "rule": GRADE_RULE}, None


# ---------------------------------------------------------------- persona

def lineup_efficiency(
    played: Sequence[tuple[int, Sequence[Mapping[str, Any]]]], rid: int, lookup: Mapping[str, Mapping[str, Any]], slots: Sequence[str],
) -> float | None:
    """Points started over the hindsight-best lineup, summed over the weeks that carry per-player points and known positions."""

    actual = best = 0.0
    for _, rows in played:
        row = next((r for r in rows if r.get("roster_id") == rid), None)
        pp = (row or {}).get("players_points")
        if not isinstance(pp, Mapping) or not pp or not slots:
            continue
        points = {k: v for k, v in ((str(p), float_finite_or_none(v)) for p, v in pp.items()) if v is not None}
        positions = {pid: normalize_position((lookup.get(pid) or {}).get("position")) for pid in points}
        if not points or any(not pos for pid, pos in positions.items() if points[pid] != 0):
            continue
        started = {str(s) for s in (row.get("starters") or ()) if str(s) != "0"}
        lineup = optimal_lineup(list(slots), points, {pid: pos for pid, pos in positions.items() if pos})
        actual += sum(points.get(pid, 0.0) for pid in started)
        best += sum(points[pid] for _, pid in lineup if pid)
    return actual / best if best > 0 else None


_TYPES = {
    "deal_maker": ("The Deal Maker", "swap", "trades"), "waiver_hawk": ("The Waiver Hawk", "swap", "waivers"),
    "lineup_perfectionist": ("The Lineup Perfectionist", "check", "lineups"), "loyal_drafter": ("The Loyal Drafter", "target", "keeps"),
    "steady_hand": ("The Steady Hand", "clock", ""), "all_rounder": ("The All-Rounder", "check", ""),
}
_AXIS_ORDER = (("trades", "deal_maker"), ("waivers", "waiver_hawk"), ("lineups", "lineup_perfectionist"), ("keeps", "loyal_drafter"))


def classify(axes: Mapping[str, float | None]) -> tuple[str, str | None]:
    """``(type key, runner-up type key)`` from within-league percentiles. Deterministic, and defined for every combination of axes."""

    have = [(a, k) for a, k in _AXIS_ORDER if axes.get(a) is not None]
    ranked = sorted(have, key=lambda ak: (-float(axes[ak[0]] or 0.0), [a for a, _ in _AXIS_ORDER].index(ak[0])))
    if ranked and float(axes[ranked[0][0]] or 0.0) >= PERCENTILE_HIGH:
        return ranked[0][1], ranked[1][1] if len(ranked) > 1 else None
    runner = ranked[0][1] if ranked else None
    action = [float(axes[a] or 0.0) for a in ("trades", "waivers") if axes.get(a) is not None]
    if action and all(v <= PERCENTILE_LOW for v in action):
        return "steady_hand", runner
    return "all_rounder", runner


def persona_card(
    weeks: Sequence[Sequence[Mapping[str, Any]]], played: Sequence[tuple[int, Sequence[Mapping[str, Any]]]], rid: int,
    roster_ids: Sequence[int], transactions: Mapping[int, Sequence[Mapping[str, Any]] | None] | None, lookup: Mapping[str, Mapping[str, Any]],
    roster_positions: Sequence[Any] | None, draft_data: Mapping[str, Any] | None, *, partial: bool, owner_ids: Sequence[str] | None = None,
    takeover: bool = False,
) -> tuple[dict[str, Any] | None, str | None]:
    rids = list(dict.fromkeys(roster_ids))
    tx_ok = transactions is not None and any(v is not None for v in transactions.values())
    trades: dict[int, float | None] = {r: None for r in rids}
    adds: dict[int, float | None] = {r: None for r in rids}
    if tx_ok:
        trades = {r: 0.0 for r in rids}
        adds = {r: 0.0 for r in rids}
        for _, tx in _complete_txs(transactions or {}):
            if tx.get("type") == "trade":
                for r in set(tx.get("roster_ids") or ()):
                    if r in trades:
                        trades[r] = (trades[r] or 0.0) + 1.0
            elif tx.get("type") in _WAIVER_KINDS:
                for r in _owner_map(tx.get("adds")).values():
                    if r in adds:
                        adds[r] = (adds[r] or 0.0) + 1.0
    slots = starting_slots(list(roster_positions) if roster_positions else None)
    eff = {r: lineup_efficiency(played, r, lookup, slots) for r in rids}
    keeps: dict[int, float | None] = {r: None for r in rids}
    kept_n: dict[int, tuple[int, int]] = {}
    chosen = (draft_data or {}).get("chosen") if draft_data else None
    if chosen and chosen.get("status") == "complete" and played:
        final = {r.get("roster_id"): r for r in played[-1][1]}
        proxies = pick_proxies((draft_data or {}).get("picks"))
        drafted: dict[int, set[str]] = {}
        for p in (draft_data or {}).get("picks") or ():
            if isinstance(p, Mapping) and p.get("player_id") and isinstance(p.get("roster_id"), int) and not p.get("is_keeper"):
                if p["roster_id"] == rid and not made_by_me(p, owner_ids, proxies):
                    continue  # a previous manager's pick is not part of your loyalty
                drafted.setdefault(p["roster_id"], set()).add(str(p["player_id"]))
        for r, pids in drafted.items():
            row = final.get(r) or {}
            on = {str(x) for x in (row.get("players") or ())} or {str(x) for x in (row.get("players_points") or {})}
            if r in keeps and on and pids:
                kept_n[r] = (len(pids & on), len(pids))
                keeps[r] = kept_n[r][0] / kept_n[r][1]
    metrics = {"trades": trades, "waivers": adds, "lineups": eff, "keeps": keeps}
    axes = {a: _percentile(vals, rid) for a, vals in metrics.items()}
    for a, vals in metrics.items():
        if len({v for v in vals.values() if v is not None}) <= 1:
            axes[a] = None  # everyone is level on it (nobody traded, say): a middle-of-the-pack point would be invented, so the axis is left out
    if takeover:
        # Whole-roster averages stay the comparison, but a roster that changed hands is not ranked on a part of its season: waivers are
        # partial, and trades only count when every trade can be tied to the current owner.
        axes["waivers"] = None
        if not trades_tied_to_owner(rid, transactions, owner_ids):
            axes["trades"] = None
        if axes["trades"] is None and axes["keeps"] is None:
            return None, "This team changed hands during the season, so there is not enough of your own history to describe your style."
    missing = [a for a, v in axes.items() if v is None]
    if len(axes) - len(missing) < 2:
        return None, "There are not enough recorded moves and lineups yet to describe your style."

    def avg(vals: Mapping[int, float | None]) -> float:
        v = [x for x in vals.values() if x is not None]
        return sum(v) / len(v) if v else 0.0

    facts: list[dict[str, Any]] = []
    if axes["trades"] is not None:
        n = int(trades[rid] or 0)
        facts.append({"axis": "trades", "mine": n, "league_avg": round(avg(trades), 1),
                      "text": f"{n} trade{'' if n == 1 else 's'}, the league average was {avg(trades):.1f}"})
    if axes["waivers"] is not None:
        n = int(adds[rid] or 0)
        facts.append({"axis": "waivers", "mine": n, "league_avg": round(avg(adds), 1),
                      "text": f"{n} waiver or free agent add{'' if n == 1 else 's'}, the league average was {avg(adds):.1f}"})
    if axes["lineups"] is not None:
        facts.append({"axis": "lineups", "mine": round(float(eff[rid] or 0.0), 3), "league_avg": round(avg(eff), 3),
                      "text": f"Lineups at {round(100 * float(eff[rid] or 0.0))}% of the best you could have set"})
    if axes["keeps"] is not None and rid in kept_n:
        k, d = kept_n[rid]
        facts.append({"axis": "keeps", "mine": k, "of": d, "league_avg": round(avg(keeps), 3), "text": f"Still have {k} of the {d} players you drafted"})
    key, runner = classify(axes)
    return {"key": key, "name": _TYPES[key][0], "glyph": _TYPES[key][1], "runner_up": _TYPES[runner][0] if runner else None,
            "lines": [f["text"] for f in facts][:3], "axes": axes, "axes_missing": missing, "facts": facts, "risk_axis": None,
            "axes_note": AXES_NOTE, "rule": PERSONA_RULE, "teams": len(rids), "complete": tx_ok and all(v is not None for v in (transactions or {}).values())}, None


# ---------------------------------------------------------------- deck wiring

def build_recap_cards(
    weeks: Sequence[Sequence[Mapping[str, Any]]], played: Sequence[tuple[int, Sequence[Mapping[str, Any]]]], my_roster_id: int, *,
    transactions: Mapping[int, Sequence[Mapping[str, Any]] | None] | None, lookup: Mapping[str, Mapping[str, Any]],
    league_settings: Mapping[str, Any] | None, draft_data: Mapping[str, Any] | None, roster_positions: Sequence[Any] | None, season: str, partial: bool,
    owner_ids: Sequence[str] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, str]]:
    """``(cards, unavailable)``: each of the four cards is built on its own, a failure only costs that card."""

    cards: list[dict[str, Any]] = []
    unavailable: dict[str, str] = {}
    so_far = "Points so far" if partial else "Points this season"
    roster_ids = sorted({r.get("roster_id") for _, rows in played for r in rows if isinstance(r.get("roster_id"), int)})
    no_moves = "We could not read this league's waiver and trade history right now."
    m = Measure(weeks, lookup)
    tx_ok = transactions is not None and any(v is not None for v in transactions.values())
    takeover = takeover_proven(my_roster_id, transactions, draft_data, owner_ids)

    def add(cid: str, eyebrow: str, title: str, sub: str | None, data: dict[str, Any]) -> None:
        cards.append({"id": cid, "eyebrow": eyebrow, "title": title, "sub": sub, "pro": False, "locked": False, "data": data})

    def run(cid: str, build: Any) -> None:
        try:
            data, why = build()
        except Exception:  # noqa: BLE001 - one failing card never breaks the deck
            logger.warning("wrapped recap card failed (card=%s)", cid, exc_info=True)
            unavailable[cid] = "We could not build this card right now."
            return
        if data is None:
            unavailable[cid] = why or "We could not build this card."
            return
        if cid == "trades":
            best = data["best"]
            future = bool(best and best["future_assets"])
            sub = f"{so_far}. Picks and young players count for later" if future else so_far
            n = data["count"]
            add(cid, "TRADES", "Your biggest trade" if future or not best else "Your best trade", sub,
                {**data, "headline": f"{n} trade{'' if n == 1 else 's'}, {data['gained']} added points"})
        elif cid == "waiver":
            add(cid, "WAIVER WIRE", "Your best pickups", f"{so_far} in your starting lineup", data)
        elif cid == "draft":
            add(cid, "DRAFT", "Your best draft pick", f"{season} {'rookie draft' if data['kind'] == 'rookie' else 'draft'}" + (", so far" if partial else ""), data)
        else:
            add(cid, "YOUR MANAGER TYPE", "Who you are so far" if partial else "Who you were this season", None, data)

    if tx_ok and m.has_points(my_roster_id):
        run("trades", lambda: trades_card(m, my_roster_id, transactions or {}, lookup, partial=partial, takeover=takeover, owner_ids=owner_ids))
        run("waiver", lambda: waiver_card(m, my_roster_id, roster_ids, transactions or {}, lookup, league_settings, partial=partial, takeover=takeover, owner_ids=owner_ids))
    else:
        reason = no_moves if not tx_ok and transactions is not None else "This league's weekly player scores were not available, so this card is left out."
        unavailable["trades"] = unavailable["waiver"] = reason
    run("draft", lambda: draft_card(draft_data, my_roster_id, weeks, lookup, season=season, partial=partial, owner_ids=owner_ids))
    run("persona", lambda: persona_card(weeks, played, my_roster_id, roster_ids, transactions, lookup, roster_positions, draft_data, partial=partial, owner_ids=owner_ids, takeover=takeover))
    return cards, unavailable


__all__ = ["build_recap_cards", "choose_draft", "classify", "recap_enabled", "trades_card", "waiver_card", "draft_card", "persona_card"]
