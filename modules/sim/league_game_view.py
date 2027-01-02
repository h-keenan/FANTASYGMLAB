"""A shared league seen through the solo game's views (the same payloads, from one member's seat).

The solo screens read ``/games/{id}/...``. A shared league plays on the same engine and the same event log, so its screens read the very same
payloads from ``/leagues/{id}/game/...``: the builders in game_view / game_home / game_history / game_story are reused, never copied. The one
thing this module adds is the strip: the shared state holds everybody's rows, so before a builder runs, the state the builder sees is a
shallow copy in which

* every other seat's queued lineup is replaced by that team's best lineup (the opponent's projection never shows what a person chose),
* only the viewer's own waiver claims and bids remain, and nobody's AI offers or draft queue (the trade block is public and stays),
* the weekly recaps keep the league-wide parts (scores, table), with a claim that lost shown only to its team; the viewer's own game, moves
  and rival line are the engine's own, derived from the log for their seat (``league_recaps``), and a week not derived yet shows a light
  version of the game read from the scores,
* the head-to-head book is read for each seat from the season's played games (it is the same book the solo game keeps),
* a name hidden after reports shows as "Team N" to everybody but its owner,
* the event log a history is folded from has other people's queued moves taken out.

Nothing here writes, advances or reads more than the routes it serves already read.
"""

from __future__ import annotations

import dataclasses
from collections import OrderedDict
from datetime import datetime, timedelta
from typing import Any, Callable, Iterable, Mapping, Sequence

from modules.sim import game_dynasty as dyn
from modules.sim import game_history as hist
from modules.sim import game_story as story
from modules.sim import game_view as view
from modules.sim import game_home as home
from modules.sim import game_dynasty_view as dview
from modules.sim import game_wire
from modules.sim import league_recaps as recaps
from modules.sim.game_engine import ensure_rank_movement
from modules.sim.game_eval import Evaluator
from modules.sim.game_result import build_result
from modules.sim.game_state import GameState, h2h_from_history, seat_settings
from modules.sim.game_types import GameSnapshot
from modules.sim.game_wrapped import build_wrapped
from modules.sim.league_core import CUTOFF_MINUTES, viewer_snapshot
from modules.sim.league_store import parse_time
from modules.sim.league_views import away_info

PRIVATE_EVENTS = recaps.PRIVATE_EVENTS  # what one person queues for the coming week: another person's copy never reaches a view

WAIVER_KIND = {"worst": "claims", "rolling": "claims", "bidding": "bidding"}


@dataclasses.dataclass(frozen=True)
class Seen:
    """One member's view of a league: the stripped snapshot and state every solo builder takes."""

    league_id: str
    row: Mapping[str, Any]
    game_row: dict[str, Any]
    snap: GameSnapshot
    state: GameState
    tid: str
    seed: int
    raw: GameState  # the state as loaded, with every seat's rows: only read to derive this seat's own pages (never handed to a builder)
    names: Mapping[str, str]


def is_supported(row: Mapping[str, Any]) -> bool:
    """A Gauntlet pool keeps its own pages (its nights and knockout are not a season). A league on real NFL players reads the same views."""

    return row.get("variant") != "gauntlet"


def viewer_state(snap: GameSnapshot, state: GameState, tid: str, names: Mapping[str, str] | None = None,
                 derived: Mapping[int, Mapping[str, Any]] | None = None) -> GameState:
    """``state`` with everything private to the other seats taken out. A shallow copy: nothing in ``state`` itself is changed, and the
    builders only read. ``derived`` holds this seat's own games for the weeks already worked out from the log (``league_recaps``)."""

    new = GameState.__new__(GameState)
    new.__dict__.update(state.__dict__)
    new.claims = [c for c in state.claims if c.get("team", tid) == tid]
    new.offers = []
    new.block = dict(state.block)  # the trade block is public: every seat sees whose players are on it (the solo builders read only the viewer's own as "yours")
    new.queue = []
    new.backups = {t: v for t, v in state.backups.items() if t == tid}  # a backup is its own person's choice: nobody else's is in a view
    new.draft_clock = None
    new.auto_draft = None
    others = [t for t in state.seats if t != tid]
    new.seats = {t: ({**v, "manual_week": 0} if t != tid else v) for t, v in state.seats.items()}
    if others and state.status in ("in_season", "playoffs"):
        week = max(state.week, 1)
        ev = Evaluator(snap, state)
        lineups = dict(state.lineups)
        for t in others:
            if state.rosters.get(t):
                lineups[t] = [list(r) for r in ev.best_lineup(state.rosters[t], week)[0]]
        new.lineups = lineups
    new.recaps = {k: light_recap(r, tid, names or {}, (derived or {}).get(int(k))) for k, r in state.recaps.items()}
    new.awards = [{**w, "items": [_named_item(i, names or {}) for i in w.get("items") or []]} for w in state.awards]
    new.h2h_user, new.h2h_since = h2h_from_history(state.history, tid, state.season_no)  # every seat's own book, from the games the season played
    return new


def _named_item(item: Mapping[str, Any], names: Mapping[str, str]) -> dict[str, Any]:
    """One award with each team under the name this member may see (an award keeps the name it was given when the week was played)."""

    out = dict(item)
    for field, owner in (("team_name", "team_id"), ("opponent_name", "opponent_id")):
        if out.get(owner) in names:
            out[field] = names[out[owner]]
    return out


def light_recap(recap: Mapping[str, Any], tid: str, names: Mapping[str, str], derived: Mapping[str, Any] | None = None) -> dict[str, Any]:
    """A recap as one member may see it. The log's recap was written for the snapshot's own seat, so what is that seat's (the game, the moves
    and rival line, the injury marks) is dropped and put back from ``derived`` (this seat's own, see ``league_recaps``); without it the game is
    read from the scores and has no starters. A claim that lost stays with its team."""

    def named(row: Mapping[str, Any], *keys: tuple[str, str]) -> dict[str, Any]:
        out = dict(row)
        for field, owner in keys:
            if row.get(owner) in names:
                out[field] = names[row[owner]]
        return out

    out = {k: v for k, v in recap.items() if k not in ("your_game", "waivers", "scores", "standings", "moves", "rival", "injuries", "awards")}
    scores = [named(g, ("home_name", "home"), ("away_name", "away")) for g in recap.get("scores") or []]
    out["scores"] = scores
    out["standings"] = [{**named(r, ("name", "team_id")), "is_you": r.get("team_id") == tid} for r in recap.get("standings") or []]
    out["injuries"] = [{**i, "is_yours": i.get("team_id") == tid} for i in recap.get("injuries") or []]
    if recap.get("awards") is not None:
        out["awards"] = [_named_item(i, names) for i in recap["awards"]]
    if derived is not None:
        out["your_game"] = derived["your_game"]
        if derived.get("moves"):
            out["moves"] = derived["moves"]
        if derived.get("rival"):
            out["rival"] = derived["rival"]
    else:
        out["your_game"] = _game_from_scores(scores, tid)
    out["waivers"] = [{**named(w, ("name", "team_id")), "is_you": w.get("team_id") == tid} for w in recap.get("waivers") or [] if w.get("ok") or w.get("team_id") == tid]
    return out


def _game_from_scores(scores: Sequence[Mapping[str, Any]], tid: str) -> dict[str, Any] | None:
    """The result of one seat's game read from the week's scores alone (no starters)."""

    mine = next((g for g in scores if tid in (g["home"], g["away"])), None)
    if mine is None:
        return None
    home_side = mine["home"] == tid
    a, b = (mine["home_pts"], mine["away_pts"]) if home_side else (mine["away_pts"], mine["home_pts"])
    winner = mine.get("winner")
    result = "win" if winner == tid else "loss" if winner else ("win" if a > b + 1e-9 else "loss" if a < b - 1e-9 else "tie")
    return {"opponent_id": mine["away"] if home_side else mine["home"], "opponent_name": mine["away_name"] if home_side else mine["home_name"],
            "your_pts": a, "opp_pts": b, "result": result, "starters": [], "bench": [], "opp_starters": []}


def viewer_snap(snap: GameSnapshot, league_id: str, tid: str, names: Mapping[str, str], state: GameState,
                league: Mapping[str, Any] | None = None) -> GameSnapshot:
    """The snapshot with this member's team as "yours" and each team under the name this member may see (and, given the league row, the
    commissioner's trade deadline)."""

    mine = viewer_snapshot(snap, league_id, tid, league)
    if any(t.name != names.get(t.tid, t.name) for t in mine.teams):
        mine = dataclasses.replace(mine, teams=tuple(dataclasses.replace(t, name=names.get(t.tid, t.name)) for t in mine.teams))
    return mine.view_for(state)


def game_row(row: Mapping[str, Any]) -> dict[str, Any]:
    return {"id": row["id"], "seed": row.get("seed"), "engine_version": row.get("engine_version"), "scoring_model": row.get("scoring_model"),
            "grade_letter": None, "created_at": row.get("created_at"), "updated_at": row.get("updated_at")}


def open_view(league_id: str, row: Mapping[str, Any], snap: GameSnapshot, state: GameState, tid: str, names: Mapping[str, str]) -> Seen:
    mine = viewer_snap(snap, league_id, tid, names, state, row)
    return Seen(league_id, row, game_row(row), mine, viewer_state(mine, state, tid, names), tid, dyn.season_seed(int(row["seed"]), state.view_no), state, names)


# ---------------------------------------------------------------- what the screens may ask the server


def capabilities(row: Mapping[str, Any], seen: Seen, now: datetime, *, people_trades: bool, chat: Mapping[str, Any] | None,
                 in_trade: Iterable[str] | None = None) -> dict[str, Any]:
    """The small flags a screen reads instead of asking which kind of game it is: no advance, undo or skip; the waiver rule; when the next
    game is and whether commands are closed until then. ``in_trade`` is the players in a trade two people agreed that has not gone through yet
    (a private league only): the server refuses to drop or trade them, so a screen can leave the button out and say why."""

    snap, state, tid = seen.snap, seen.state, seen.tid
    due = row.get("next_due_at")
    closes = parse_time(due) - timedelta(minutes=CUTOFF_MINUTES) if due else None
    mode = snap.settings.waiver_mode
    seat = state.seats.get(tid) or {}
    out: dict[str, Any] = {
        "kind": "league", "can_advance": False, "can_undo": False, "can_skip": False, "can_revert": False, "can_auto_manage": False,
        "can_recap": True, "can_review": True,
        "waiver_kind": WAIVER_KIND.get(mode, "claims"), "waiver_mode": mode,
        "next_game_at": due, "commands_close_at": closes.isoformat().replace("+00:00", "Z") if closes else None,
        "closed": bool(closes and now >= closes), "week_hours": int(row.get("cadence_hours") or 0) or None,
        "people_trades": bool(people_trades), "ai_trades": bool(people_trades), "block": bool(people_trades and snap.settings.block), "chat": dict(chat) if chat else None, "ranked": bool(row.get("ranked")),
        "variant": row.get("variant"), "seat_mode": seat.get("mode"), "paused": bool(row.get("paused_at")),
    }
    if row.get("variant") == "private" and row.get("status") != "complete":  # a friend league's own-seat choices (never anyone else's; none once the season is over); absent in ranked, Gauntlet and solo
        out["my_settings"] = seat_settings(state, tid, snap, autosub=row.get("real_season") is None)
        everyone = sorted({p for seat in state.seats.values() for p in seat.get("untouchable") or ()})
        if everyone:  # public on purpose: people must know not to ask for them
            out["untouchable"] = everyone
    away = away_info(row, state, tid, state.seats.get(tid))  # only a friends league's person who missed a week or is covered by an AI GM; else no key
    if away is not None:
        out["away"] = away
    if in_trade is not None:
        out["in_trade"] = sorted(str(p) for p in in_trade if p in seen.raw.holdings(tid))  # his own players only: nobody learns who is in another pair's deal
    if mode == "bidding":
        out["budget_total"], out["budget_left"] = snap.settings.waiver_budget, game_wire.left(snap, state, tid)
    return out


# ------------------------------------------------------------------- the views, one per solo route

_MEMO: "OrderedDict[tuple, Any]" = OrderedDict()
MEMO_MAX = 128


def memo(seen: Seen, key: tuple, build: Callable[[], Any]) -> Any:
    """A view is a pure function of the log's length, the seat and the team names it may see, so the answer is reused until the next event (bounded LRU)."""

    # The names too: a report or a hidden name changes what this member may see without adding an event to the log.
    ck = (seen.league_id, seen.tid, int(seen.state.seq), tuple(t.name for t in seen.snap.teams), *key)
    hit = _MEMO.get(ck)
    if hit is not None:
        _MEMO.move_to_end(ck)
        return hit
    out = build()
    _MEMO[ck] = out
    while len(_MEMO) > MEMO_MAX:
        _MEMO.popitem(last=False)
    return out


def clear() -> None:
    _MEMO.clear()


def game(seen: Seen, grade_letter: str | None = None) -> dict[str, Any]:
    out = view.game_view({**seen.game_row, "grade_letter": grade_letter}, seen.snap, seen.state, is_pro=True)
    out["seed"] = None  # the league's random seed is the league's: every page of a shared league hides it (the engine above needed it, the page does not)
    return out


def home_payload(seen: Seen) -> dict[str, Any]:
    return memo(seen, ("home",), lambda: home.home_view(seen.snap, seen.state, seen.seed))


def lineup_payload(seen: Seen) -> dict[str, Any]:
    return memo(seen, ("lineup",), lambda: view.lineup_view(seen.snap, seen.state, seen.seed))


def players_payload(seen: Seen, *, q: str, pos: str, status: str, team: str, sort: str, page: int, page_size: int) -> dict[str, Any]:
    body = memo(seen, ("players", q, pos, status, team, sort, page, page_size), lambda: view.players_page(
        seen.snap, seen.state, q=q, pos=pos, status=status, team=team, sort=sort, page=page, page_size=page_size, seed=seen.seed))
    return {**body, "queued_claims": view.pending_claims(seen.snap, seen.state)}


def player_payload(seen: Seen, pid: str) -> dict[str, Any]:
    return memo(seen, ("player", pid), lambda: view.player_detail(seen.snap, seen.state, pid, seed=seen.seed))


def team_payload(seen: Seen, tid: str) -> dict[str, Any]:
    return memo(seen, ("team", tid), lambda: home.team_detail(seen.snap, seen.state, tid, seen.seed))


def league_payload(seen: Seen) -> dict[str, Any]:
    return memo(seen, ("league",), lambda: view.league_view(seen.snap, seen.state))


def rosters_payload(seen: Seen) -> dict[str, Any]:
    return memo(seen, ("league_rosters",), lambda: home.league_rosters(seen.snap, seen.state, seen.seed))


def draft_assets_payload(seen: Seen) -> dict[str, Any]:
    """The draft's trade assets (``game_view.draft_assets``) and the rosters page's teams, so one read feeds the builder."""

    return {**view.draft_assets(seen.snap, seen.state), "roster_teams": home.league_rosters(seen.snap, seen.state, seen.seed)["teams"]}


def picks_payload(seen: Seen) -> dict[str, Any]:
    return dview.picks_view(seen.snap, seen.state)


def recap_payload(seen: Seen, week: int, load_events: Callable[[], list[Mapping[str, Any]]]) -> dict[str, Any] | None:
    """A played week's recap for this seat: the league-wide parts as written, this seat's own game, moves and rival line as the engine would
    have written them for their team. ``load_events`` is only called when that week has not been worked out yet."""

    stored = seen.raw.recaps.get(str(week))
    if stored is None:
        return None
    got = _derived(seen, load_events, [week])
    return memo(seen, ("recap", week), lambda: ensure_rank_movement(light_recap(stored, seen.tid, seen.names, got.get(week)), seen.state))


def _derived(seen: Seen, load_events: Callable[[], list[Mapping[str, Any]]], weeks: Sequence[int]) -> dict[int, dict[str, Any]]:
    return recaps.weeks_for(seen.league_id, seen.tid, tuple(t.name for t in seen.snap.teams), seen.snap.root, load_events, weeks)


def season_seen(seen: Seen, load_events: Callable[[], list[Mapping[str, Any]]]) -> Seen:
    """This seat's view with every played week's recap its own (what the season pages read: efficiency, results, bench points, the grade)."""

    got = _derived(seen, load_events, [int(k) for k in seen.raw.recaps])
    return dataclasses.replace(seen, state=viewer_state(seen.snap, seen.raw, seen.tid, seen.names, got))


def _once(load: Callable[[], list[Mapping[str, Any]]]) -> Callable[[], list[Mapping[str, Any]]]:
    box: list[list[Mapping[str, Any]]] = []

    def get() -> list[Mapping[str, Any]]:
        if not box:
            box.append(load())
        return box[0]

    return get


def result_payload(seen: Seen, load_events: Callable[[], list[Mapping[str, Any]]]) -> dict[str, Any]:
    """The solo end-of-season result (grade, decisions that mattered, season review, final table) for this seat. Cheap: one pass over the log
    for the weeks, one for the counterfactual tape and one for the review; no season is replayed. The league's own result page keeps its own table."""

    def build() -> dict[str, Any]:
        events = _once(load_events)
        full = season_seen(seen, events)
        result = build_result(full.snap, 0, recaps.seat_log(events(), seen.tid, season_over=True), full.state)
        return {**result, "seed": None}  # a league's seed is the league's, not a seat's

    return memo(seen, ("result",), build)


def wrapped_payload(seen: Seen, load_events: Callable[[], list[Mapping[str, Any]]]) -> dict[str, Any]:
    """The Wrapped deck for this seat: the whole season once the league is complete, "so far" before."""

    def build() -> dict[str, Any]:
        events = _once(load_events)
        full = season_seen(seen, events)
        done = seen.state.status == "complete"
        log = recaps.seat_log(events(), seen.tid, season_over=done)
        return build_wrapped(full.snap, full.state, log, result_payload(seen, events) if done else None, is_pro=True)

    return memo(seen, ("wrapped",), build)


def safe_events(events: list[Mapping[str, Any]], tid: str) -> list[Mapping[str, Any]]:
    """The log a history is folded from, without other people's queued moves and without a claim that lost (only its team sees those)."""

    out = []
    for ev in events:
        kind, p = ev["type"], ev.get("payload") or {}
        if kind in PRIVATE_EVENTS and ev.get("actor") != tid and p.get("team", ev.get("actor")) != tid:
            continue
        if kind == "waiver_result" and not p.get("ok") and p.get("team") != tid:
            continue
        out.append(ev)
    return out


def player_history(seen: Seen, load_events: Callable[[], list[Mapping[str, Any]]], pid: str) -> dict[str, Any]:
    """``load_events`` is only called on a miss: a history is folded once per log length and member, never re-read for a repeat view."""

    return memo(seen, ("phist", pid), lambda: story.player_view(seen.snap.root, safe_events(load_events(), seen.tid), pid))


def team_history(seen: Seen, load_events: Callable[[], list[Mapping[str, Any]]], tid: str) -> dict[str, Any]:
    return memo(seen, ("thist", tid), lambda: hist.team_history(seen.snap.root, safe_events(load_events(), seen.tid), tid))


def best_lineup_slots(seen: Seen) -> list[list[Any]]:
    """The best lineup this member's roster can field this week, as the [slot, player] pairs the ``lineup`` command takes."""

    state = seen.state
    return [list(r) for r in Evaluator(seen.snap, state).best_lineup(state.rosters[seen.tid], max(state.week, 1))[0]]
