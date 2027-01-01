"""A shared league's weekly recap, head-to-head book and season pages for one seat, derived from the event log.

The engine writes a week's recap once, for the team the league's snapshot calls "yours", so the log holds one seat's starters, bench, bench
points, win chance, best and worst decisions and rival line. Every other seat's are worked out here, at read time, from what the log does hold
for everybody: the lineups and rosters going into the week (the state just before ``week_scored``), every player's points (``week_scored``)
and the games. The week's own numbers come from the engine's builders (``game_engine._your_game``, ``game_moves``), never from a copy of them,
so a seat's recap is the one the solo game would have written for that team. Nothing is simulated and nothing is stored: one fold of the log
(``apply_event``, the fold a league already uses to load) with one evaluator for each week asked for.

What the log does not hold: a player's stat line for a week (``week_scored`` keeps points only), so a derived row has ``stats: None``; and the
slots the engine filled for the person (``auto_filled_slots``), which are left empty.

Who may see what: only weeks already played are derived, and each one reads the state before its own ``week_scored``, so nothing queued for a
later week can reach it. The log a season page is built from drops other people's claims, bids, draft queue and offers (``safe_log``).
"""

from __future__ import annotations

from collections import OrderedDict
from typing import Any, Callable, Collection, Mapping, Sequence

from modules.sim import game_autosub, game_moves
from modules.sim.game_engine import _your_game
from modules.sim.game_eval import Evaluator
from modules.sim.game_scoring import PlayerWeek
from modules.sim.game_state import GameState, apply_event, effective_lineup
from modules.sim.game_types import GameSnapshot

# What one person queues for the coming week. Another person's copy of any of these never reaches a view. (The trade block is
# not here: a block is public.)
PRIVATE_EVENTS = frozenset({"seat_prefs", "lineup_set", "backup_set", "waiver_claim", "waiver_cancel", "draft_queue", "auto_manage_set", "inbox_offer", "inbox_response"})
DRAFT_EVENTS = ("draft_complete", "league_start", "midseason_start")


class _Status(dict):
    """``status_of`` for a week's rows, asked for only the players a row shows."""

    def __init__(self, ev: Evaluator, week: int) -> None:
        super().__init__()
        self._ev, self._week = ev, week

    def __missing__(self, pid: str) -> str:
        self[pid] = value = self._ev.status(pid, self._week)
        return value


def derive_weeks(root: GameSnapshot, events: Sequence[Mapping[str, Any]], tid: str, weeks: Collection[int]) -> dict[int, dict[str, Any]]:
    """For each played week in ``weeks``, ``tid``'s ``your_game``, ``moves`` and ``rival`` as the engine would have written them for that team.

    ``root`` is the snapshot with ``tid`` as "yours". One pass over ``events``; an evaluator is built only for the weeks asked for."""

    want = {int(w) for w in weeks}
    out: dict[int, dict[str, Any]] = {}
    if not want:
        return out
    state = GameState(root)
    pending: dict[int, tuple[Any, dict[str, float], GameSnapshot]] = {}
    for ev in events:
        kind = ev["type"]
        if kind == "week_scored" and state.week in want:
            pending[state.week] = _before_week(root, state, ev["payload"], tid)
        elif kind == "week_advanced" and int(ev["payload"]["week"]) in pending:
            week = int(ev["payload"]["week"])
            game, pts, view = pending.pop(week)
            moves = game_moves.your_moves(view, state, week, pts, game)
            rival = game_moves.rival_line(game_moves.rival_of(view, state), game)
            out[week] = {"your_game": game, "moves": moves, "rival": rival}
        apply_event(state, root, ev)
    return out


def _before_week(root: GameSnapshot, state: GameState, payload: Mapping[str, Any], tid: str) -> tuple[Any, dict[str, float], GameSnapshot]:
    """``tid``'s game for the week about to be scored, from the state the engine had going into it."""

    week = state.week
    view = root.view_for(state)
    ev = Evaluator(view, state)
    pts = {pid: float(v) for pid, v in payload["points"].items()}
    played = {pid: PlayerWeek(v) for pid, v in pts.items()}
    kind = "regular" if week <= view.settings.regular_weeks else "playoff"
    lineups = {t: effective_lineup(state, t) for t in view.tids}  # the week's autosub swaps (written before ``week_scored``) are part of what was scored
    ran = {t: state.week_subs.get(t, []) for t in view.tids if game_autosub.team_on(view, state, t)}
    marks = game_autosub.recap_marks(state, ran, pts, week) if ran else None
    alive = list(state.playoff["alive"]) if kind == "playoff" and state.playoff else []
    ros_before = {pid: ev.ros_mean(pid) for pid in state.rosters[tid]}
    game = _your_game(view, ev, state, tid, payload["games"], lineups, played, pts, _Status(ev, week), ros_before, alive, kind, [], marks)
    return game, pts, view


# ------------------------------------------------------------------ the log a season page reads


def seat_log(events: Sequence[Mapping[str, Any]], tid: str, *, season_over: bool = False) -> list[Mapping[str, Any]]:
    """The log as the solo builders read it for ``tid``: the person's own moves (and a trade between people they are in) carry actor "user", and what other
    people queued or lost never appears. ``season_over`` keeps everybody's lineups: every week has been played, so they are history (a
    counterfactual needs each team's real score); the draft recap is aimed at ``tid`` too."""

    out = []
    for ev in events:
        kind, p = ev["type"], ev.get("payload") or {}
        mine = ev.get("actor") == tid or (kind == "trade" and p.get("source") == "people" and tid in (p.get("team_a"), p.get("team_b")))
        if kind in PRIVATE_EVENTS and not mine and p.get("team", ev.get("actor")) != tid and not (season_over and kind == "lineup_set"):
            continue
        if kind == "waiver_result" and not p.get("ok") and p.get("team") != tid:
            continue
        if mine:
            ev = {**ev, "actor": "user"}
        elif ev.get("actor") == "user":  # another person's pickup settling (the engine marks every person's results "user")
            ev = {**ev, "actor": "engine"}
        if kind in DRAFT_EVENTS and p.get("recap"):
            ev = {**ev, "payload": {**p, "recap": aim_draft(p["recap"], tid)}}
        out.append(ev)
    return out


def aim_draft(recap: Mapping[str, Any], tid: str) -> dict[str, Any]:
    """The draft recap the engine wrote for the snapshot's own team, read as ``tid``'s (every team's grade is in it already)."""

    teams = [{**t, "is_you": t["team_id"] == tid} for t in recap.get("teams") or []]
    mine = next((t for t in teams if t["is_you"]), None)
    return {**recap, "teams": teams, "your_team": mine if mine is not None else recap.get("your_team")}


# ----------------------------------------------------------------------------------- the cache

_WEEKS: "OrderedDict[tuple, dict[str, Any]]" = OrderedDict()
WEEKS_MAX = 256


def weeks_for(league_id: str, tid: str, names: tuple[str, ...], root: GameSnapshot, load_events: Callable[[], list[Mapping[str, Any]]],
              weeks: Collection[int]) -> dict[int, dict[str, Any]]:
    """The derived weeks, each worked out once: a played week never changes, so it is kept by league, seat and the names the viewer may see
    (not by the log's length) and the log is read only when a week is missing."""

    want = sorted({int(w) for w in weeks})
    got: dict[int, dict[str, Any]] = {}
    for w in want:
        hit = _WEEKS.get((league_id, tid, names, w))
        if hit is not None:
            _WEEKS.move_to_end((league_id, tid, names, w))
            got[w] = hit
    missing = [w for w in want if w not in got]
    if missing:
        for w, row in derive_weeks(root, load_events(), tid, missing).items():
            _WEEKS[(league_id, tid, names, w)] = got[w] = row
        while len(_WEEKS) > WEEKS_MAX:
            _WEEKS.popitem(last=False)
    return got


def clear() -> None:
    _WEEKS.clear()
