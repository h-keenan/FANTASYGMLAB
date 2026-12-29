"""Season Wrapped for a real (Sleeper) league, from the weekly matchup payloads the app already reads.

Same card ids and shapes as the Sim deck (the Fantasy Sim deck builder) so one client component draws both. Only the cards the
real data can honestly support are built: record, MVP, best/worst week (plus every week's score), rival, points left on the table, lineup calls
(bench, needs the league's ``roster_positions``), luck, rank journey.
Projection history, draft, trade and waiver grading are not stored for real leagues yet, so those cards (bust, steal, trades,
consistency, grade) are left out rather than invented. ``playoffs`` (modules.wrapped_real_playoffs) and ``bestmove``
(modules.wrapped_real_moves) are built from the league's bracket and transactions when the caller passes them; when one cannot be
built, ``deck["unavailable"][card id]`` says why in a plain sentence. Nothing here is Pro-locked for that reason.

``partial`` is True while the season is still being played: the deck is the "so far" version and says so.
"""

from __future__ import annotations

from typing import Any, Mapping, Sequence

from modules.wrapped_real_data import roster_season
from modules.wrapped_rival import rival_data
from modules.coerce import float_finite_or_none, float_or_default
from modules.weekly_roundup import normalize_position, optimal_lineup, starting_slots
from modules.wrapped_bench import bench_card_data
from modules.wrapped_real_moves import best_move
from modules.wrapped_real_recap import build_recap_cards, made_by_owner, takeover_proven, trades_tied_to_owner
from modules.wrapped_real_playoffs import MISSED, playoff_path, playoff_unavailable

MIN_WEEKS = 2


def _ord(n: int) -> str:
    return f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def _player(pid: str, lookup: Mapping[str, Mapping[str, Any]]) -> dict[str, Any]:
    info = lookup.get(pid) or {}
    return {"id": pid, "headshot_id": pid if pid.isdigit() else None, "name": info.get("name") or "Unavailable player",
            "pos": info.get("position") or "", "team": info.get("team") or ""}


def _lineup_calls(
    played: Sequence[tuple[int, Sequence[Mapping[str, Any]]]], my_roster_id: int, wk_rows: Sequence[Mapping[str, Any]],
    lookup: Mapping[str, Mapping[str, Any]], roster_positions: Sequence[Any] | None,
) -> dict[str, Any] | None:
    """Hindsight-best lineup vs the one started, week by week, from each week's own ``players_points`` and the league's lineup slots.
    A week is skipped (never estimated) when it carries no per-player points or a scoring player's position is unknown."""

    slots = starting_slots(roster_positions)
    if not slots:
        return None
    by_week = {w["week"]: w for w in wk_rows}
    weeks: list[dict[str, Any]] = []
    miss: dict[str, Any] | None = None
    misses: list[dict[str, Any]] = []
    worst = 0.0
    for wk, rows in played:
        row = next((r for r in rows if r.get("roster_id") == my_roster_id), None)
        pp = (row or {}).get("players_points")
        if not isinstance(pp, Mapping) or not pp or wk not in by_week:
            continue
        points = {str(pid): float_finite_or_none(v) for pid, v in pp.items()}
        points = {pid: v for pid, v in points.items() if v is not None}
        positions = {pid: normalize_position((lookup.get(pid) or {}).get("position")) for pid in points}
        if not points or any(not pos for pid, pos in positions.items() if points[pid] != 0):
            continue
        started = {str(s) for s in (row.get("starters") or ()) if str(s) != "0"}
        actual = sum(points.get(pid, 0.0) for pid in started)
        lineup = optimal_lineup(slots, points, {pid: pos for pid, pos in positions.items() if pos})
        best = sum(points[pid] for _, pid in lineup if pid)
        left = max(0.0, best - actual)
        entry = by_week[wk]
        opp_pts = entry["opp_pts"]
        weeks.append({"week": wk, "pts": actual, "left": left, "margin": None if opp_pts is None else entry["pts"] - opp_pts})
        gained = [(points[pid], pid) for _, pid in lineup if pid and pid not in started]
        for pts_g, pid_g in gained:
            if pts_g > 0:
                misses.append({"player": _player(pid_g, lookup), "week": wk, "slot": positions.get(pid_g) or "", "pts": pts_g})
        if left > worst and gained:
            worst = left
            top = max(gained)
            miss = {"player": _player(top[1], lookup), "week": wk, "pts": top[0]}
    return bench_card_data(weeks, miss, misses)


def build_real_wrapped(
    weeks: Sequence[Sequence[Mapping[str, Any]]], my_roster_id: int, *, season: str, team_name: str,
    profiles: Mapping[str, Mapping[str, Any]], lookup: Mapping[str, Mapping[str, Any]], partial: bool,
    roster_positions: Sequence[Any] | None = None, playoff_data: Mapping[str, Any] | None = None,
    transactions: Mapping[int, Sequence[Mapping[str, Any]] | None] | None = None, recap_cards: bool = False,
    league_settings: Mapping[str, Any] | None = None, draft_data: Mapping[str, Any] | None = None,
    owner_ids: Sequence[str] | None = None,
) -> dict[str, Any]:
    """``weeks[i]`` is Sleeper's ``/matchups/{i+1}`` list; weeks with no points for anyone (not played yet) are skipped.
    ``recap_cards`` (off by default) adds the trades, waiver, draft and persona cards from modules.wrapped_real_recap."""

    played = [(i + 1, rows) for i, rows in enumerate(weeks) if any(float_or_default(r.get("points")) for r in rows)]
    deck: dict[str, Any] = {"kind": "real", "partial": partial, "season_label": f"{season} season" if season else "Season",
                            "team_name": team_name, "cards": []}
    if len(played) < MIN_WEEKS:
        return deck
    teams = len({r.get("roster_id") for _, rows in played for r in rows})
    wins: dict[Any, float] = {}
    pf: dict[Any, float] = {}
    journey: list[int] = []
    wk_rows: list[dict[str, Any]] = []
    for wk, rows in played:
        by_matchup: dict[Any, list[Mapping[str, Any]]] = {}
        for r in rows:
            by_matchup.setdefault(r.get("matchup_id"), []).append(r)
        for r in rows:
            pf[r.get("roster_id")] = pf.get(r.get("roster_id"), 0.0) + float_or_default(r.get("points"))
            wins.setdefault(r.get("roster_id"), 0.0)
        mine = next((r for r in rows if r.get("roster_id") == my_roster_id), None)
        for group in by_matchup.values():
            if len(group) == 2:
                a, b = group
                pa, pb = float_or_default(a.get("points")), float_or_default(b.get("points"))
                if pa != pb:
                    wins[(a if pa > pb else b).get("roster_id")] += 1.0
                else:
                    wins[a.get("roster_id")] += 0.5
                    wins[b.get("roster_id")] += 0.5
        order = sorted(wins, key=lambda k: (-wins[k], -pf.get(k, 0.0), str(k)))
        if my_roster_id in order:
            journey.append(order.index(my_roster_id) + 1)
        if mine is not None:
            opp = next((r for r in by_matchup.get(mine.get("matchup_id"), []) if r.get("roster_id") != my_roster_id), None)
            wk_rows.append({"week": wk, "pts": round(float_or_default(mine.get("points")), 2),
                            "opp_pts": None if opp is None else round(float_or_default(opp.get("points")), 2),
                            "opponent": (profiles.get(str(opp.get("roster_id"))) or {}).get("team_name") if opp else None})
    if len(wk_rows) < MIN_WEEKS:
        return deck
    season_stats = roster_season([rows for _, rows in played], my_roster_id)
    losses = sum(1 for w in wk_rows if w["opp_pts"] is not None and w["pts"] < w["opp_pts"])
    win_n = sum(1 for w in wk_rows if w["opp_pts"] is not None and w["pts"] > w["opp_pts"])
    ties = sum(1 for w in wk_rows if w["opp_pts"] is not None and w["pts"] == w["opp_pts"])
    record = f"{win_n}-{losses}" + (f"-{ties}" if ties else "")
    cards: list[dict[str, Any]] = []

    def add(cid: str, eyebrow: str, title: str, sub: str | None, data: dict[str, Any]) -> None:
        cards.append({"id": cid, "eyebrow": eyebrow, "title": title, "sub": sub, "pro": False, "locked": False, "data": data})

    so_far = "Through the week so far" if partial else None
    rank = journey[-1] if journey else None
    add("intro", "SEASON SO FAR" if partial else deck["season_label"].upper(), "Your season, wrapped", team_name,
        {"record": record, "outcome": f"Rank {rank} of {teams}" if rank else None, "rank": rank, "weeks": len(wk_rows),
         "teams": teams, "points_for": round(pf.get(my_roster_id, 0.0), 1)})

    totals: dict[str, list[float]] = {}
    for _, rows in played:
        row = next((r for r in rows if r.get("roster_id") == my_roster_id), None)
        pp = (row or {}).get("players_points")
        if isinstance(pp, Mapping):
            for pid in (row.get("starters") or ()):
                if pid in pp and pid != "0":
                    totals.setdefault(pid, []).append(float_or_default(pp[pid]))
    if totals:
        pid, vals = max(totals.items(), key=lambda kv: (sum(kv[1]), kv[0]))
        mine_total = sum(sum(v) for v in totals.values()) or 1.0
        add("mvp", "MVP", "Your most valuable player", so_far or "Points in your lineup",
            {"player": _player(pid, lookup), "pts": round(sum(vals), 1), "over_proj": None, "ppg": round(sum(vals) / len(vals), 1),
             "best": {"week": None, "pts": round(max(vals), 1)}, "share": round(100.0 * sum(vals) / mine_total)})

    best = max(wk_rows, key=lambda w: (w["pts"], -w["week"]))
    worst = min(wk_rows, key=lambda w: (w["pts"], w["week"]))
    add("weeks", "BEST AND WORST WEEK", "Peak and valley", so_far, {"best": best, "worst": worst, "series": [{"week": w["week"], "pts": w["pts"]} for w in wk_rows]})

    rival = rival_data(wk_rows)
    if rival:
        add("rival", "YOUR RIVAL", "The one you could not shake" if rival["meetings"] > 1 else "Your closest matchup", so_far, rival)

    lost = [w for w in wk_rows if w["opp_pts"] is not None and w["pts"] < w["opp_pts"]]
    won = [w for w in wk_rows if w["opp_pts"] is not None and w["pts"] > w["opp_pts"]]
    bench = season_stats["bench"]
    if bench["available"]:
        miss = bench["best"]
        add("close", "CLOSE CALLS", "Points left on the table", so_far,
            {"lost_by": min(({"margin": round(w["opp_pts"] - w["pts"], 1), "week": w["week"]} for w in lost), key=lambda m: m["margin"], default=None),
             "won_by": min(({"margin": round(w["pts"] - w["opp_pts"], 1), "week": w["week"]} for w in won), key=lambda m: m["margin"], default=None),
             "bench_pts": bench["total"], "left_on_bench": None, "complete": True,
             "miss": None if not miss else {"player": _player(miss["player_id"], lookup), "week": miss["week"], "pts": miss["pts"], "proj": None}})

    calls = _lineup_calls(played, my_roster_id, wk_rows, lookup, roster_positions)
    if calls:
        add("bench", "LINEUP CALLS", "Points left on the bench", "Your best lineup in hindsight vs the one you started", calls)

    unavailable: dict[str, str] = {}
    if playoff_data is not None:
        winners, losers, settings = playoff_data.get("winners"), playoff_data.get("losers"), playoff_data.get("settings")
        path = playoff_path(weeks, my_roster_id, winners, losers, settings, profiles)
        if path:
            last = path["rounds"][-1]["round"] if path["rounds"] else ""
            add("playoffs", "POSTSEASON", "Your road to the final" if last == "Final" else "Your playoff run",
                ", ".join(x for x in (f"Seed {path['seed']}" if path["seed"] else "", "first-round bye" if path["bye"] else "") if x).capitalize() or None, path)
        else:
            unavailable["playoffs"] = playoff_unavailable(winners, settings, played[-1][0]) or MISSED
    if transactions is not None:
        is_mine = None
        if owner_ids and transactions and takeover_proven(my_roster_id, transactions, draft_data, owner_ids):
            # A roster that changed hands: only moves the current manager made can be "your best move" (a trade counts only when every
            # trade of the roster was proposed by them).
            tied = trades_tied_to_owner(my_roster_id, transactions, owner_ids)
            is_mine = lambda tx: made_by_owner(tx, owner_ids) if tx.get("type") != "trade" else tied  # noqa: E731
        move, why = best_move(weeks, my_roster_id, transactions, lookup, is_mine)
        if move:
            add("bestmove", "BEST MOVE", "Your best move of the year", "Points it added to your starting lineup", move)
        else:
            unavailable["bestmove"] = why or ""

    add("luck", "LUCK", "You deserved better" if season_stats["diff"] < -0.4 else "How the season fell", None,
        {"actual_wins": season_stats["actual_wins"], "expected_wins": season_stats["expected_wins"], "diff": season_stats["diff"], "games": season_stats["games"]})

    if len(journey) >= MIN_WEEKS:
        add("journey", "RANK JOURNEY", f"{_ord(journey[0])} to {_ord(journey[-1])}", f"Peaked at {_ord(min(journey))}",
            {"ranks": journey, "weeks": [wk for wk, _ in played][: len(journey)], "teams": teams})

    if recap_cards:
        extra, why = build_recap_cards(
            weeks, played, my_roster_id, transactions=transactions, lookup=lookup, league_settings=league_settings, draft_data=draft_data,
            roster_positions=roster_positions, season=season, partial=partial, owner_ids=owner_ids)
        cards.extend(extra)
        unavailable.update(why)

    deck["cards"] = cards
    if unavailable:
        deck["unavailable"] = unavailable  # optional: why a card is missing, in plain words
    return deck


__all__ = ["build_real_wrapped"]
