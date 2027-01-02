"""Game-day status (``status_v`` 1, player-model-10): a hurt player is listed Questionable or Doubtful before kickoff, and whether a Questionable player plays is
settled only at kickoff.

Two halves, kept apart on purpose:

* PUBLIC: ``state.gameday`` ({pid: "questionable" | "doubtful"}) for the week to be played, written by the ``game_day`` event, and ``state.out`` (players announced
  out). Every view, AI decision, projection and alert reads only these.
* HIDDEN: the model's availability mask (who really plays). Only ``run_week``'s scoring step (``hidden_out``) and the announcement after the week (``close_week``)
  ask the scoring session for it. Nothing here returns it to a caller that renders or decides.

A listed player who does not play is a late scratch: he scores nothing, autosub covers his slot when it is on, and the rest of his absence is announced after the
week is scored, like any injury. An unlisted absence is announced the moment the player is hurt, exactly as before ``status_v``.
"""

from __future__ import annotations

from typing import Any

from modules.sim.game_state import GameState
from modules.sim.game_types import GameSnapshot

LABELS = ("questionable", "doubtful")


def enabled(snap: GameSnapshot, session: Any) -> bool:
    """Does this game list players on game day? Needs the flag and a model that carries the labels (player-model-10+)."""

    return bool(snap.settings.status_v) and bool(getattr(session.model, "game_day", False))


def hidden_out(snap: GameSnapshot, state: GameState, session: Any, week: int) -> list[str]:
    """HIDDEN: the players the game lists as able to play (not announced out, not on a bye) whom the model keeps out of ``week``'s game: the late scratches.
    Called by the scoring step only."""

    return [pid for pid in snap.pids
            if snap.players[pid].pos != "DEF" and state.out.get(pid, 0) <= 0 and session.truth_out(pid, week)]


def close_week(snap: GameSnapshot, state: GameState, session: Any, week: int) -> tuple[list[list], dict[str, str]]:
    """Called while week ``week`` is being closed, BEFORE its ``week_scored`` event ticks the out counters: the injuries to announce and the labels of the next week.

    ``injuries`` is [[pid, weeks_out], ...]: every player the model keeps out of the next game whom nobody has announced out (a player hurt in this game, or one
    listed for this game who did not play) and whom the model does not list for it. ``labels`` is the public list of the next game: a listed absence (the player
    is really out, the public cannot tell) and a listed player who will play, side by side. A team defense is a unit, never listed, and keeps the caller's own rows."""

    nxt = week + 1
    injuries: list[list] = []
    labels: dict[str, str] = {}
    for pid in snap.pids:
        if snap.players[pid].pos == "DEF":
            continue
        label = session.game_day(pid, nxt)
        announced = state.out.get(pid, 0) - 1 > 0  # his out counter still covers the next game after this week's tick
        if session.truth_out(pid, nxt) and not announced:
            if label:
                labels[pid] = label  # listed, and the model keeps him out: the scratch nobody can see coming
            else:
                injuries.append([pid, int(session.run_after(pid, week))])
        elif label and not announced:
            labels[pid] = label  # listed and he plays (a bye or a later week shows no label: the model leaves those empty)
    return [row for row in injuries if row[1] > 0], labels


def open_week(snap: GameSnapshot, state: GameState, session: Any, week: int) -> dict[str, str]:
    """The labels of ``week`` when a season opens (week 1): a listed player who plays. No absence exists yet."""

    return {pid: label for pid in snap.pids if snap.players[pid].pos != "DEF" and (label := session.game_day(pid, week)) and not session.truth_out(pid, week)}


def first_week_labels(snap: GameSnapshot, state: GameState, session: Any) -> dict[str, str]:
    return open_week(snap, state, session, 1)


__all__ = ["enabled", "hidden_out", "close_week", "open_week", "first_week_labels", "LABELS"]
