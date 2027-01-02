"""What the live draft room tells a member: the whole room (``room``) and a light poll (``poll``) that costs three reads.

Server time is always sent (``now``, whole seconds, and ``now_iso``) next to the moment a clock ends (``ends_at``), so a page can correct its own
clock and count down without trusting it. Nobody's account, another person's queue, or the hidden player value is ever here.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Mapping

from modules.sim import draft_config, friend_rules
from modules.sim import draft_room as room_rules
from modules.sim import game_draft as draft
from modules.sim import league_core as core
from modules.sim import league_views as views
from modules.sim import live_draft as live
from modules.sim import draft_slots
from modules.sim.game_setup import pick_round
from modules.sim.game_state import GameState
from modules.sim.game_types import GameSnapshot, headshot_id
from modules.sim.league_store import GONE, LeagueStore, iso, parse_time
from modules.sim.lobby import reply
from modules.sim.store import SimStoreError

PAGE_MAX = 50
AI_LABEL = "AI GM"  # every AI seat is labelled
NEXT_PICKS = 8
POSITIONS = ("QB", "RB", "WR", "TE", "K", "DEF")


# A league on real NFL players has no simulated model: no projection, grade or ADP value exists, so none is sent (the room's ``caps`` say so once).
REAL_CAPS = {"real": True, "projections": False, "grades": False}
MODEL_KEYS = ("grade", "grade_range", "grade_uncertain", "projection", "adp", "floor", "ceiling", "ros_mean", "next_projection", "role", "projection_note",
              "projection_week", "value_over_adp")


def is_real(league: Mapping[str, Any]) -> bool:
    return league.get("real_season") is not None


def _overall(snap: GameSnapshot) -> dict[str, int]:
    """Each player's overall rank in the pool (1 is first), from the pool's own order. A real league shows it where a simulated one shows ADP."""

    ranks = getattr(snap, "_overall_ranks", None)
    if ranks is None:
        ranks = {p: i + 1 for i, p in enumerate(sorted(snap.players, key=lambda p: (snap.players[p].adp, p)))}
        object.__setattr__(snap, "_overall_ranks", ranks)
    return ranks


def _compact(snap: GameSnapshot, pid: str, real: bool = False) -> dict[str, Any]:
    p = snap.players[pid]
    return {"id": pid, "headshot_id": headshot_id(pid), "name": p.name, "pos": p.pos, "team": p.nfl_team, **_public(snap, pid, real)}


def _public(snap: GameSnapshot, pid: str, real: bool = False) -> dict[str, Any]:
    """The public numbers a player row shows (age, the public projection, bye week), the ones the solo draft and the free agent list show. Never the hidden value or the ADP.
    A real league shows his overall rank in place of the projection."""

    p = snap.players[pid]
    if real:
        return {"age": p.age, "overall_rank": _overall(snap).get(pid), "bye_week": snap.bye_of(pid) or None}
    return {"age": p.age, "projection": round(p.mean, 1), "bye_week": snap.bye_of(pid) or None}


def _pick_row(snap: GameSnapshot, p: Mapping[str, Any], real: bool = False) -> dict[str, Any]:
    row = {"n": int(p["n"]) + 1, "round": int(p["round"]), "pick_in_round": int(p["n"]) % int(snap.settings.teams) + 1, "team_id": p["team"],
           "player": _compact(snap, p["pid"], real), "auto": bool(p.get("auto"))}
    return row if real else {**row, "value_over_adp": round(int(p["n"]) + 1 - snap.players[p["pid"]].adp, 1)}


def _clock(state: GameState, snap: GameSnapshot, now_s: int) -> dict[str, Any] | None:
    room = state.room
    tid = room_rules.on_clock(state, snap)
    if tid is None:
        return None
    n = state.pick_index
    due = room["due"]
    return {"pick": n + 1, "round": pick_round(snap, n), "pick_in_round": n % int(snap.settings.teams) + 1, "team_id": tid,
            "ends_at": due, "ends_at_iso": iso(datetime.fromtimestamp(due, tz=timezone.utc)) if due is not None else None,
            "seconds_left": max(0, int(due) - now_s) if due is not None else None, "paused_seconds_left": room["left"] if room["state"] == "paused" else None,
            "seconds": room["seconds"], "time_added": room["extra_n"] == n, "short_clock": room_rules.span(room, state, tid) == room["ai_pause"]}


def _times(now: datetime) -> dict[str, Any]:
    return {"now": int(now.timestamp()), "now_iso": iso(now)}


def _config(room: Mapping[str, Any]) -> dict[str, Any]:
    start = datetime.fromtimestamp(room["start_at"], tz=timezone.utc)
    manual = bool(room.get("manual"))
    shown = draft_config.say({"type": "live", "start_at": iso(start), "seconds": room["seconds"], "manual": manual or None})
    return {"seconds": room["seconds"], "start_at": iso(start), "start_text": draft_config.eastern_text(start), "text": shown,
            "when": "manual" if manual else "set",
            "when_text": draft_config.manual_text(iso(start)) if manual else f"Starts {draft_config.eastern_text(start)}."}


def _shape(snap: GameSnapshot) -> dict[str, Any]:
    """The roster shape a page needs to draw needs and a team's lineup: the starting slots, the draft's rounds and the roster limit (league settings, public)."""

    s = snap.settings
    return {"slots": list(s.slots), "rounds": int(s.rounds), "roster_limit": int(s.roster_limit), "bench": int(s.bench)}


def _unopened(league: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    cfg = draft_config.stored_of(league)
    shown = draft_config.view(league)
    return reply(state="scheduled", opened=False, draft={k: shown[k] for k in ("seconds", "start_at", "start_text", "text", "when", "when_text")},
                 message="The draft room opens in a moment.", **_times(now))


def _needs(snap: GameSnapshot, state: GameState, tid: str) -> dict[str, Any]:
    counts = {pos: 0 for pos in POSITIONS}
    for pid in state.rosters[tid]:
        counts[snap.players[pid].pos] = counts.get(snap.players[pid].pos, 0) + 1
    short = draft.starter_shortage(snap.settings.slots, counts)
    return {"counts": counts, "roster_size": len(state.rosters[tid]), "rounds": int(snap.settings.rounds),
            "needs": [pos for pos in POSITIONS if short.get(pos, 0) > 0], "flex_open": int(short.get("FLEX", 0))}


def _my_queue(snap: GameSnapshot, state: GameState, member: Mapping[str, Any], real: bool = False) -> list[dict[str, Any]]:
    taken = {p["pid"] for p in state.picks}
    return [_compact(snap, p, real) for p in (member.get("draft_queue") or []) if p in snap.players and p not in taken]


def _head(state: GameState, snap: GameSnapshot, now: datetime) -> dict[str, Any]:
    room = state.room
    return {"state": room["state"], "opened": True, "seq": state.seq, "picks_made": len(state.picks), "picks_total": room_rules.total_picks(snap),
            "clock": _clock(state, snap, int(now.timestamp())) if room["state"] != "complete" else None, **_times(now)}


def poll(store: LeagueStore, league_id: str, user_id: str, since: Any, now: datetime, have: Any = None) -> dict[str, Any]:
    """The light read: three reads when nothing changed (the league, the caller's seat, the log's tail). ``since`` is the ``seq`` the page last had;
    ``have`` (optional) is how many picks it holds, so only the new ones come back. ``picks_from`` is where the returned picks start: 0 replaces the
    whole list, which is what a page gets after a pick it already had was taken back."""

    league, me, miss = live.gate(store, league_id, user_id)
    if miss:
        return miss
    lid = str(league["id"])
    try:
        snap = core.get_snapshot(store, lid)
    except SimStoreError:
        return _unopened(league, now)
    state = live.evaluate(store, league, snap, now)
    if state.room is None:
        return _unopened(league, now)
    live.touch(store, lid, user_id, now)
    out = reply(**_head(state, snap, now), changed=not _same(since, state.seq))
    if out["changed"]:
        start = max(0, int(have)) if isinstance(have, int) and not isinstance(have, bool) else 0
        if not _after(since, state.room.get("undo_seq")):  # a pick was taken back since that read: the same count can hold another player
            start = 0
        out["picks_from"] = start
        out["picks"] = [_pick_row(snap, p, is_real(league)) for p in state.picks[start:]]
        out["my_queue"] = _my_queue(snap, state, me, is_real(league))
        out["you"] = {"team_id": str(me["tid"]) if me.get("tid") else None, "auto": bool(state.room["auto"].get(str(me.get("tid") or "")))}
    return out


def _after(since: Any, undo_seq: Any) -> bool:
    if undo_seq is None:
        return True
    try:
        return int(since) > int(undo_seq)
    except (TypeError, ValueError):
        return False


def _same(since: Any, seq: int) -> bool:
    try:
        return since is not None and int(since) == seq
    except (TypeError, ValueError):
        return False


def room(store: LeagueStore, league_id: str, user_id: str, now: datetime, *, q: str = "", pos: str = "", page: int = 1, page_size: int = 25,
         players_only: bool = False) -> dict[str, Any]:
    """The whole room for a member. Raises ValueError for a position that does not exist. ``players_only`` answers just the list of players still on
    the board (the page's own list re-reads often while computers pick), without the reads the rest of the room needs."""

    pos = pos.upper()
    if pos and pos not in POSITIONS:
        raise ValueError("pos must be one of " + ", ".join(POSITIONS) + ".")
    league, me, miss = live.gate(store, league_id, user_id)
    if miss:
        return miss
    lid = str(league["id"])
    try:
        snap = core.get_snapshot(store, lid)
    except SimStoreError:
        return _unopened(league, now)
    state = live.evaluate(store, league, snap, now)
    if state.room is None:
        return _unopened(league, now)
    live.touch(store, lid, user_id, now)
    if players_only:
        out = reply(**_head(state, snap, now))
        if state.status == "drafting" and state.room["state"] != "complete":
            out["best"] = _best_for(snap, state, me, league, q=q, pos=pos, page=page, page_size=page_size)
        return out
    members = [m for m in store.members([lid])[lid]]
    active = [m for m in members if m.get("status", "active") not in GONE]
    reported = {str(r["tid"]) for r in store.reports(lid, reporter_id=user_id)}
    names = views.team_names(snap, active, user_id, reported)
    tid = str(me["tid"]) if me.get("tid") else None
    seen = live.here_now(store, lid, now)
    people = {str(m["tid"]): m for m in active if m.get("tid")}
    r = state.room
    real = is_real(league)
    teams = [{"team_id": t, "name": names[t], "is_you": t == tid, "is_person": t in state.seats, "is_ai": t not in state.seats, "label": None if t in state.seats else AI_LABEL,
              "ref": friend_rules.member_ref(lid, str(people[t]["user_id"])) if t in people else None,
              "here": None if seen is None or t not in people else str(people[t]["user_id"]) in seen or str(people[t]["user_id"]) == user_id,
              "auto": bool(r["auto"].get(t)), "picks_made": len(state.rosters[t])} for t in snap.tids]
    out = reply(**_head(state, snap, now), draft={**_config(r), **_shape(snap)}, teams=teams, order=_order(snap, state, names),
                picks=[_pick_row(snap, p, real) for p in state.picks], next=_next(snap, state, names), here=[t for t in teams if t["here"]])
    if tid is not None:
        out["you"] = {"team_id": tid, "auto": bool(r["auto"].get(tid)), "missed_in_a_row": int(r["missed"].get(tid, 0)), "on_the_clock": room_rules.on_clock(state, snap) == tid,
                      "roster": [_compact(snap, p, real) for p in state.rosters[tid]], **_needs(snap, state, tid)}
        out["my_queue"] = _my_queue(snap, state, me, real)
    if state.status == "drafting" and r["state"] != "complete":
        out["best"] = _best_for(snap, state, me, league, q=q, pos=pos, page=page, page_size=page_size)
    host = str(league.get("host_user_id") or "") == user_id
    out["commissioner"] = {"is_host": host, "can": {
        "pause": host and r["state"] == "live", "resume": host and r["state"] == "paused", "undo": host and r["state"] == "paused" and bool(state.picks),
        "add_time": host and r["state"] in ("live", "paused") and r["extra_n"] != state.pick_index, "start_now": host and r["state"] == "scheduled",
        "settings": host and r["state"] == "scheduled", "pick_time": host and r["state"] in ("scheduled", "paused"), "auto_all": host and r["state"] == "scheduled"}}
    out["league_started"] = state.status != "drafting"
    if snap.settings.dtrade_v and not real and tid is not None:  # the draft room shows its Trade tab (a new random league only)
        out["trade"] = {"open": state.status == "drafting" and r["state"] in ("live", "paused")}
    if real:
        out["caps"] = dict(REAL_CAPS)
    return out


def _order(snap: GameSnapshot, state: GameState, names: Mapping[str, str]) -> list[dict[str, Any]]:
    return [{"pick": i + 1, "team_id": t, "name": names[t]} for i, t in enumerate(state.room["order"])]


def _next(snap: GameSnapshot, state: GameState, names: Mapping[str, str]) -> list[dict[str, Any]]:
    base = room_rules.snake(state.room["order"], int(snap.settings.rounds))
    order = draft_slots.effective_order(snap, state, base)  # the owner of each pick (a traded one is its new owner's)
    return [{"n": n + 1, "round": pick_round(snap, n), "pick_in_round": n % int(snap.settings.teams) + 1, "team_id": order[n], "name": names[order[n]],
             **({"orig_team_id": base[n], "traded": base[n] != order[n]} if snap.settings.dtrade_v else {})}
            for n in range(state.pick_index, min(len(order), state.pick_index + NEXT_PICKS))]


def _best_for(snap: GameSnapshot, state: GameState, me: Mapping[str, Any], league: Mapping[str, Any], **asked: Any) -> dict[str, Any]:
    return best_available(snap, state, str(me["tid"]) if me.get("tid") else None, queued={str(p) for p in (me.get("draft_queue") or [])}, real=is_real(league), **asked)


def best_available(snap: GameSnapshot, state: GameState, tid: str | None, *, q: str = "", pos: str = "", page: int = 1, page_size: int = 25,
                   queued: set[str] = frozenset(), real: bool = False) -> dict[str, Any]:
    """Players still on the board, best first by the public ADP, with search and position filters and paging. ``fits`` says whether the caller's
    team could take the player at its next pick (a team always has to be able to fill its starting lineup)."""

    taken = {p["pid"] for p in state.picks}
    needle = q.strip().lower()[:40]
    by_adp = getattr(snap, "_by_adp", None)
    if by_adp is None:
        by_adp = sorted(snap.players, key=lambda p: (snap.players[p].adp, p))
        object.__setattr__(snap, "_by_adp", by_adp)
    pids = [p for p in by_adp if p not in taken and (not pos or snap.players[p].pos == pos)
            and (not needle or needle in snap.players[p].name.lower() or needle == snap.players[p].nfl_team.lower())]
    page_size = max(1, min(PAGE_MAX, int(page_size)))
    page = max(1, int(page))
    chunk = pids[(page - 1) * page_size: page * page_size]
    legal = None
    if tid is not None and tid in state.rosters:
        ctx = live.make_ctx(snap, state)
        legal = set(draft._candidates(ctx, tid, state.pick_index, limit=live.BIG)) or None
    items = [{**{k: v for k, v in views._player(snap, state, p).items() if not (real and k in MODEL_KEYS)}, **_public(snap, p, real), "fits": legal is None or p in legal, "queued": p in queued} for p in chunk]
    return {"items": items, "total": len(pids), "page": page, "page_size": page_size}
