"""Season Wrapped "best move" for a real (Sleeper) league: the season's best waiver add, trade or start.

Same card id (``bestmove``) and data shape as the Fantasy Sim's ``best_move_card``::

    {"type": "pickup" | "trade" | "start", "week", "net", "player"/"dropped" (pickup, start) | "got"/"sent" (trade), "runner_up",
     "reason", "weeks_started", "points", "baseline", "complete"}

``net`` is the points the move added to your starting lineup, measured only from what Sleeper recorded: each week's ``starters`` and
``players_points`` and the league's transactions. For every week an acquired (or promoted) player started for you, the gain is his
points minus what the best same-position player you left on the bench scored that week (nothing is subtracted when your bench had no
one at that position). A trade also subtracts what the players you sent scored in their new team's starting lineup afterwards.
Season-long starters, weekly decisions and one-week flukes are all measured in the same unit, points added, so they compete fairly.
The card is left out (never invented) when no move added points, or when per-player points or the move history cannot be read.
"""

from __future__ import annotations

from typing import Any, Callable, Mapping, Sequence

from modules.coerce import float_finite_or_none
from modules.weekly_roundup import normalize_position

MIN_NET = 1.0  # under one point added there is no story worth telling
UNREADABLE = "We could not read this league's waiver and trade history right now, so the best move is left out."
NO_POINTS = "This league's weekly player scores were not available, so the best move is left out."
NONE_ADDED = "None of your waiver adds, trades or lineup calls added points to your starting lineup."

_SUFFIXES = {"jr", "jr.", "sr", "sr.", "ii", "iii", "iv", "v"}


def short_name(name: Any) -> str:
    """"Jalen Pruitt" -> "J. Pruitt": body copy never carries a full player name."""

    parts = str(name or "").split()
    if len(parts) < 2:
        return parts[0] if parts else "A player"
    last = " ".join(parts[-2:]) if parts[-1].lower() in _SUFFIXES and len(parts) > 2 else parts[-1]
    return f"{parts[0][0].upper()}. {last}"


def _week_view(rows: Sequence[Mapping[str, Any]]) -> dict[int, dict[str, Any]]:
    out: dict[int, dict[str, Any]] = {}
    for r in rows:
        rid = r.get("roster_id")
        pp = r.get("players_points")
        if not isinstance(rid, int) or not isinstance(pp, Mapping) or not pp:
            continue
        pts = {str(k): v for k, v in ((k, float_finite_or_none(v)) for k, v in pp.items()) if v is not None}
        starters = {str(s) for s in (r.get("starters") or ()) if str(s) != "0"}
        players = {str(p) for p in (r.get("players") or ())} | set(pts)
        out[rid] = {"pts": pts, "starters": starters, "bench": players - starters}
    return out


def _gain(view: Mapping[int, Mapping[str, Any]], rid: int, pid: str, pos_of: Mapping[str, str]) -> tuple[float, float] | None:
    """(points added, baseline) for ``pid`` starting for ``rid`` in one week, or None when he did not start for them."""

    v = view.get(rid)
    if not v or pid not in v["starters"] or pid not in v["pts"]:
        return None
    pts = v["pts"][pid]
    pos = pos_of.get(pid) or ""
    alts = [v["pts"].get(b, 0.0) for b in v["bench"] if pos and pos_of.get(b) == pos and b != pid]
    base = max(alts) if alts else 0.0
    return pts - base, base


class Measure:
    """The one points-added measure: weekly views, positions, the run of a player's starts, and the trade net. ``best_move`` and the
    Season Wrapped trades and waiver cards (modules.wrapped_real_recap) all read it, so no card has its own maths."""

    def __init__(self, weeks: Sequence[Sequence[Mapping[str, Any]]], lookup: Mapping[str, Mapping[str, Any]]) -> None:
        self.n_weeks = len(weeks)
        self.views = {wk: _week_view(rows) for wk, rows in enumerate(weeks, start=1)}
        self.pos_of = {pid: normalize_position(info.get("position")) for pid, info in lookup.items()}
        for v in self.views.values():  # a player missing from the lookup gets no position, so no baseline: never a guess
            for side in v.values():
                for pid in side["pts"]:
                    self.pos_of.setdefault(pid, "")

    def has_points(self, rid: int) -> bool:
        return any(rid in v for v in self.views.values())

    def run(self, pid: str, rid: int, from_week: int, *, streak: bool = False, to_week: int | None = None) -> tuple[float, float, list[int]]:
        net = base_sum = 0.0
        started: list[int] = []
        for wk in range(max(1, from_week), min(self.n_weeks, to_week if to_week is not None else self.n_weeks) + 1):
            g = _gain(self.views[wk], rid, pid, self.pos_of)
            if g is None:
                if streak and started:
                    break
                continue
            net, base_sum = net + g[0], base_sum + g[1]
            started.append(wk)
        return net, base_sum, started

    def trade(self, tx: Mapping[str, Any], rid: int, leg: int) -> dict[str, Any]:
        """Net points of one trade for roster ``rid``: what he got added to the lineup, minus what he sent scored in the new
        owner's starting lineup afterwards. Picks have no points here, ``picks`` only says there were some."""

        adds = {str(p): r for p, r in (tx.get("adds") or {}).items()}
        drops = {str(p): r for p, r in (tx.get("drops") or {}).items()}
        got = [p for p, r in adds.items() if r == rid]
        sent = [p for p, r in drops.items() if r == rid]
        gain = [self.run(p, rid, leg) for p in got]
        gave = 0.0
        for p in sent:
            new_owner = adds.get(p)
            if isinstance(new_owner, int):
                for w2 in range(max(1, leg), self.n_weeks + 1):
                    v = self.views[w2].get(new_owner)
                    if v and p in v["starters"]:
                        gave += v["pts"].get(p, 0.0)
        got_pts = sum(g[0] for g in gain)
        return {"week": leg, "net": got_pts - gave, "baseline": sum(g[1] for g in gain),
                "weeks_started": sorted({w for g in gain for w in g[2]}), "got": got, "sent": sent, "gave_pts": gave,
                "got_pts": got_pts, "picks": bool(tx.get("draft_picks"))}


def best_move(
    weeks: Sequence[Sequence[Mapping[str, Any]]], my_roster_id: int, transactions: Mapping[int, Sequence[Mapping[str, Any]] | None],
    lookup: Mapping[str, Mapping[str, Any]], is_mine: Callable[[Mapping[str, Any]], bool] | None = None,
) -> tuple[dict[str, Any] | None, str | None]:
    """``(card data, why-not)``: exactly one of the two is None. ``is_mine`` (given only for a roster that changed hands) says which moves the
    current manager made: a move that is not theirs is never a candidate (it still counts as acquired, so it is not a "promoted bench" move)."""

    m = Measure(weeks, lookup)
    views = m.views
    if not m.has_points(my_roster_id):
        return None, NO_POINTS
    missing = sorted(wk for wk, tx in transactions.items() if tx is None)
    if transactions and len(missing) == len(transactions):
        return None, UNREADABLE

    def info(pid: str) -> dict[str, Any]:
        i = lookup.get(pid) or {}
        return {"id": pid, "headshot_id": pid if pid.isdigit() else None, "name": i.get("name") or "Unavailable player",
                "pos": i.get("position") or "", "team": i.get("team") or ""}

    cands: list[dict[str, Any]] = []
    acquired: set[str] = set()
    for wk in sorted(transactions):
        for tx in transactions[wk] or ():
            if tx.get("status") != "complete" or my_roster_id not in (tx.get("roster_ids") or ()):
                continue
            adds = {str(p): r for p, r in (tx.get("adds") or {}).items()}
            drops = {str(p): r for p, r in (tx.get("drops") or {}).items()}
            got = [p for p, r in adds.items() if r == my_roster_id]
            acquired.update(got)
            leg = int(tx.get("leg") or wk)
            kind = tx.get("type")
            if is_mine is not None and not is_mine(tx):
                if kind == "trade":
                    acquired.update(m.trade(tx, my_roster_id, leg)["sent"])
                continue
            if kind in ("waiver", "free_agent"):
                for pid in got:
                    net, base, started = m.run(pid, my_roster_id, leg)
                    if started:
                        dropped = next((p for p, r in drops.items() if r == my_roster_id), None)
                        cands.append({"type": "pickup", "week": leg, "net": net, "baseline": base, "weeks_started": started, "pid": pid, "drop": dropped})
            elif kind == "trade":
                t = m.trade(tx, my_roster_id, leg)
                acquired.update(t["sent"])
                if t["got"] and (t["weeks_started"] or t["gave_pts"]):
                    cands.append({"type": "trade", "week": leg, "net": t["net"], "baseline": t["baseline"], "weeks_started": t["weeks_started"],
                                  "got": t["got"], "sent": t["sent"], "gave_pts": t["gave_pts"], "picks": t["picks"]})
    # a bench player promoted into the lineup (not someone acquired this season): his best unbroken run of starts
    mine_ids = {pid for v in views.values() for pid in (v.get(my_roster_id) or {}).get("bench", ())}
    for pid in sorted(mine_ids - acquired):
        for wk in range(2, len(weeks) + 1):
            prev, cur = views[wk - 1].get(my_roster_id), views[wk].get(my_roster_id)
            if prev and cur and pid in prev["bench"] and pid in cur["starters"]:
                net, base, started = m.run(pid, my_roster_id, wk, streak=True)
                if started:
                    cands.append({"type": "start", "week": wk, "net": net, "baseline": base, "weeks_started": started, "pid": pid})
    cands = [c for c in cands if c["net"] >= MIN_NET]
    if not cands:
        return None, NONE_ADDED
    best = max(cands, key=lambda c: (round(c["net"], 1), -c["week"], str(c.get("pid") or c.get("got"))))
    rest = [c for c in cands if c is not best and c.get("pid", "") != best.get("pid", "x")]

    def pack(c: Mapping[str, Any]) -> dict[str, Any]:
        n = len(c["weeks_started"])
        pts = f"{c['net']:.1f}"
        games = f"{n} start{'' if n == 1 else 's'}"
        after = ", after counting what your best same-position bench player scored" if c["baseline"] > 0 else ""
        if c["type"] == "trade":
            got = " and ".join(short_name(info(p)["name"]) for p in c["got"]) or "picks"
            sent = " and ".join(short_name(info(p)["name"]) for p in c["sent"]) or "picks"
            reason = (f"In week {c['week']} you got {got} for {sent}: what you got added {c['net'] + c['gave_pts']:.1f} points to your lineup "
                      f"over {games}{after}, and what you sent scored {c['gave_pts']:.1f} in their lineup, a net of {pts} points.")
            out = {"type": "trade", "week": c["week"], "net": round(c["net"], 1), "grade": None,
                   "got": [info(p) for p in c["got"]], "sent": [info(p) for p in c["sent"]]}
        else:
            who = short_name(info(c["pid"])["name"])
            if c["type"] == "pickup":
                reason = f"You added {who} in week {c['week']}, and his {games} added {pts} points to your lineup{after}."
            else:
                reason = f"You moved {who} from your bench into the lineup in week {c['week']}, and his {games} added {pts} points{after}."
            drop = c.get("drop")
            out = {"type": c["type"], "week": c["week"], "net": round(c["net"], 1), "player": info(c["pid"]),
                   "dropped": info(drop) if drop else None}
        out.update({"reason": reason, "weeks_started": c["weeks_started"], "points": round(c["net"], 1),
                    "baseline": round(c["baseline"], 1)})
        return out

    out = pack(best)
    runner = pack(max(rest, key=lambda c: (round(c["net"], 1), -c["week"]))) if rest else None
    out["runner_up"] = runner
    out["complete"] = not missing
    if missing:
        out["incomplete_weeks"] = missing
    return out, None


__all__ = ["best_move", "Measure", "short_name", "UNREADABLE", "NO_POINTS", "NONE_ADDED"]
