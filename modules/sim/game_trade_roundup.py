"""Trade activity per manager for the Fantasy Sim "Season in Review" and the dynasty year-by-year list.

Pure and read-only: it folds the stored event log once and writes nothing, so no table, schema or stored state changes.
Everything it counts is already in the log:

* the user's own offers: ``trade`` (source ``user_offer``, completed), ``trade_counter`` (the AI countered), ``trade_reject``
  (declined);
* the AI managers' offers to the user: ``inbox_offer``, answered by ``inbox_response`` (accept or decline) or left to expire;
* AI-to-AI deals: ``trade`` (source ``ai_ai``). The engine only ever records a deal it made, so these count as sent and completed
  for the manager that started them. The engine has no AI-to-AI decline stage, so there is nothing else to count.

Friend lobbies give every member their own save with AI managers in the empty seats, so there are no human-to-human offers:
this covers them too. The payload is plain JSON and every key is optional for clients.

A season is "not tracked" (``tracked: false``) when the log holds no events for it, and a league that was started mid-season
carries ``tracked_from_week``: earlier weeks were played before the sim began recording. Never shown as zero.
"""

from __future__ import annotations

from typing import Any, Mapping, Sequence

from modules.sim.game_types import GameSnapshot

NOT_TRACKED_NOTE = "Trade offers were not recorded for this season."
AI_DEALS_NOTE = "Deals between computer managers are made on the spot, so each one counts as sent and completed."


def _blank() -> dict[str, int]:
    return {"sent": 0, "completed": 0, "declined": 0, "countered": 0, "expired": 0, "open": 0}


def _team_name(snap: GameSnapshot, tid: str) -> str:
    try:
        return snap.team(tid).name
    except Exception:  # noqa: BLE001 - a missing team never breaks the round-up
        return str(tid)


def _rate(sent: int, completed: int) -> float | None:
    """Share of sent offers that were completed; empty when nothing was sent."""

    return round(completed / sent, 3) if sent > 0 else None


def _rows(snap: GameSnapshot, counts: Mapping[str, Mapping[str, int]]) -> list[dict[str, Any]]:
    user = snap.user_team.tid
    rows = []
    for tid in snap.tids:
        c = counts.get(tid) or _blank()
        rows.append({"team_id": tid, "name": _team_name(snap, tid), "is_you": tid == user, **c,
                     "completion_rate": _rate(c["sent"], c["completed"])})
    rows.sort(key=lambda r: (-r["sent"], -r["completed"], r["name"], r["team_id"]))
    return rows


def _busiest(rows: Sequence[Mapping[str, Any]]) -> dict[str, Any] | None:
    """The manager(s) who sent the most; a tie names every tied manager and nobody wins by sort order."""

    top = max((r["sent"] for r in rows), default=0)
    if top <= 0:
        return None
    tied = sorted((r for r in rows if r["sent"] == top), key=lambda r: (r["name"], r["team_id"]))
    return {"sent": top, "tie": len(tied) > 1, "team_ids": [r["team_id"] for r in tied], "names": [r["name"] for r in tied],
            "includes_you": any(r["is_you"] for r in tied)}


def _sentence(rows: Sequence[Mapping[str, Any]], busiest: Mapping[str, Any] | None, totals: Mapping[str, int]) -> str:
    if not totals["sent"]:
        return "No trade offers were made this season."
    names = busiest["names"] if busiest else []
    who = (" and ".join(names) if len(names) <= 2 else f"{', '.join(names[:-1])} and {names[-1]}")
    lead = (f"{who} tied for the most offers sent ({busiest['sent']} each)." if busiest and busiest["tie"]
            else f"{who} sent the most offers ({busiest['sent']}).")
    return f"{lead} {totals['completed']} of {totals['sent']} offers across the league ended in a trade."


def _season_block(snap: GameSnapshot, season_no: int, counts: Mapping[str, Mapping[str, int]], *, tracked_from_week: int | None) -> dict[str, Any]:
    rows = _rows(snap, counts)
    totals = _blank()
    for r in rows:
        for k in totals:
            totals[k] += r[k]
    busiest = _busiest(rows)
    block: dict[str, Any] = {
        "tracked": True, "season_no": season_no, "managers": rows, "totals": {**totals, "completion_rate": _rate(totals["sent"], totals["completed"])},
        "busiest": busiest, "summary": _sentence(rows, busiest, totals), "note": AI_DEALS_NOTE,
    }
    if tracked_from_week:
        block["tracked_from_week"] = tracked_from_week
        block["note"] = f"{AI_DEALS_NOTE} Offers before week {tracked_from_week} were made before this league was tracked."
    return block


def untracked(season_no: int) -> dict[str, Any]:
    return {"tracked": False, "season_no": season_no, "managers": [], "totals": None, "busiest": None,
            "summary": NOT_TRACKED_NOTE, "note": NOT_TRACKED_NOTE}


def build_trade_roundups(
    snap: GameSnapshot, events: Sequence[Mapping[str, Any]], live_offer_ids: Sequence[str] = (), *, current_season: int | None = None,
    season_over: bool = True, known_seasons: Sequence[int] = (),
) -> dict[int, dict[str, Any]]:
    """One block per season found in the log, keyed by season number. ``known_seasons`` lists seasons the game says were played;
    any of them with no events in the log comes back as "not tracked". ``live_offer_ids`` are the offers still in the inbox now:
    in the season in progress they are "open", every other unanswered offer expired."""

    season = 1
    seen: set[int] = set()
    counts: dict[int, dict[str, dict[str, int]]] = {}
    offers: dict[int, dict[str, str]] = {}  # season -> offer id -> sender
    answered: set[str] = set()
    from_week: dict[int, int] = {}
    live = {str(o) for o in live_offer_ids}

    def bump(tid: str, key: str) -> None:
        row = counts.setdefault(season, {}).setdefault(str(tid), _blank())
        row[key] += 1

    for ev in events:
        kind, p = ev["type"], ev["payload"]
        if kind == "season_started":
            season = int(p["season_no"])
        seen.add(season)
        if kind == "midseason_start" and season == 1 and int(ev.get("week") or 1) > 1:
            from_week[season] = int(ev["week"])
        user = snap.user_team.tid
        if kind == "trade":
            src = p.get("source")
            if src == "user_offer":
                bump(user, "sent")
                bump(user, "completed")
            elif src == "ai_ai":
                bump(p["team_a"], "sent")
                bump(p["team_a"], "completed")
            elif src == "ai_offer":
                bump(p["team_a"], "completed")  # sent was counted when the offer arrived
        elif kind in ("trade_counter", "trade_reject"):
            bump(user, "sent")
            bump(user, "countered" if kind == "trade_counter" else "declined")
        elif kind == "inbox_offer":
            offers.setdefault(season, {})[str(p["id"])] = str(p["team"])
            bump(p["team"], "sent")
        elif kind == "inbox_response":
            oid = str(p["id"])
            answered.add(oid)
            sender = next((o[oid] for o in offers.values() if oid in o), None)
            if sender is not None and p.get("action") == "decline":
                bump(sender, "declined")
    for s, sent in offers.items():
        for oid, tid in sent.items():
            if oid in answered:
                continue
            open_now = (not season_over) and s == current_season and oid in live
            season_saved = season
            season = s
            bump(tid, "open" if open_now else "expired")
            season = season_saved
    out = {s: _season_block(snap, s, counts.get(s, {}), tracked_from_week=from_week.get(s)) for s in sorted(seen)}
    for s in known_seasons:
        out.setdefault(int(s), untracked(int(s)))
    return out


def trade_roundup_for(snap: GameSnapshot, events: Sequence[Mapping[str, Any]], season_no: int, **kw: Any) -> dict[str, Any]:
    return build_trade_roundups(snap, events, **kw).get(season_no) or untracked(season_no)


__all__ = ["build_trade_roundups", "trade_roundup_for", "untracked"]
