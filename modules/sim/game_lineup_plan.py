"""The lineup that WILL be played this week: the one answer every projection, win chance, warning and checklist line reads.

The stored lineup (``state.lineups``) is what was set last, not always what plays. When the game sets the lineup itself (the user's Auto-manage, or a friends
league seat on "Best lineup every week") and nobody set this week's lineup by hand, the engine replaces the stored lineup with the week's best one as the
week is played. Reading the stored lineup before that step showed last week's team: the wrong projection, the wrong win chance, warnings about holes the game
was about to fill. ``auto_sets`` is the one rule (the engine's own step calls it too, so the two cannot drift) and ``planned_lineup`` is the one read.

A lineup that stays as set is shown with the autosub swaps that would be made for the players who are already out, on a bye or missing, because those
are the lineup that plays too. An AI team's lineup is the one its manager is about to set (``ai_lineup``).

Pure: reads the snapshot and the state, never writes and never draws randomness beyond the AI manager's own replayed choice.
"""

from __future__ import annotations

from typing import Any, Sequence

from modules.sim import game_autosub
from modules.sim.game_ai import ai_lineup
from modules.sim.game_eval import Evaluator
from modules.sim.game_state import GameState, apply_swaps, auto_manage_on, best_lineup_for
from modules.sim.game_types import GameSnapshot
from modules.sim.types import is_pick_id


def auto_sets(snap: GameSnapshot, state: GameState, tid: str, week: int) -> bool:
    """Will the game set ``tid``'s lineup for ``week`` itself? True for the user of a solo game with Auto-manage on (and a lineup to replace) who did not set
    this week's by hand, and for a friends league seat on "Best lineup every week" that did not either. False for every AI team (their own manager sets it)."""

    if state.seats:
        seat = state.seats.get(tid)
        return bool(seat) and seat["manual_week"] != week and best_lineup_for(state, tid)
    return tid == snap.user_team.tid and auto_manage_on(snap, state) and bool(state.lineups[tid]) and state.manual_lineup_week != week


def planned_lineup(snap: GameSnapshot, state: GameState, ev: Evaluator, tid: str, week: int, seed: int = 0) -> list[list[Any]]:
    """The lineup ``tid`` will field in ``week``, [[slot, player id or None], ...] in slot order."""

    if state.seats and tid not in state.seats or (not state.seats and tid != snap.user_team.tid):
        return ai_lineup(ev, tid, week, seed)
    if auto_sets(snap, state, tid, week):
        return ev.best_lineup(state.rosters[tid], week)[0]
    lineup = [list(r) for r in state.lineups[tid]]
    if not game_autosub.team_on(snap, state, tid):
        return lineup
    swaps = game_autosub.plan_swaps(snap, state, ev, tid, game_autosub.in_now(state, ev, tid, week), week)
    return apply_swaps(lineup, swaps)


def trade_lineup_change(snap: GameSnapshot, state: GameState, ev: Evaluator, give: Sequence[str], get: Sequence[str]) -> float:
    """What a trade does to the user's weekly lineup, in points a week (+ better, - worse): the best lineup the roster would field before and after, on
    the same season-style projection the power rank uses (byes ignored, long injuries out). Picks change nothing on the roster. Reads only the user's
    own side (public projections), never a trade value."""

    user = snap.user_team.tid
    roster = state.rosters[user]
    gone = set(give)
    after = [p for p in roster if p not in gone] + [p for p in get if not is_pick_id(p) and p in snap.players and p not in gone]
    return round(ev.lineup_total(after) - ev.lineup_total(roster), 1)


__all__ = ["auto_sets", "planned_lineup", "trade_lineup_change"]
