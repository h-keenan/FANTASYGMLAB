"""How a friends league ended, kept on its own row so a list can say it without reading the log.

``sim_leagues.final`` (docs/supabase_sim_league_final.sql) holds seats and team names only, never a user id:
``{"champion": {"tid", "name"}, "runner_up": {"tid", "name"} | null, "ranks": {tid: place}, "of": n}``. The places are the champion, the
runner-up, then everyone else in the order of the season's own table (``game_engine.standing_rows``): that table is the regular season's, so
on its own it could call the team that lost the final "1st". It is written once, in the write that marks the league complete, and for a
league that finished before the column existed, once, the first time a member opens it.

Everything here is optional on purpose: a row without the key means the column is not there yet (nothing is read or written then), and
nothing in this file may ever fail a completion, a tick or a list.
"""

from __future__ import annotations

import logging
from typing import Any, Mapping

from modules.sim.game_engine import standing_rows
from modules.sim.game_types import GameSnapshot
from modules.sim.game_state import GameState
from modules.sim.league_store import LeagueStore

LOG = logging.getLogger(__name__)
_GAVE_UP: set[str] = set()  # leagues whose lazy fill failed once in this process: not tried again, so a bad column never floods the log


def _counts(row: Mapping[str, Any]) -> bool:
    """Only a friends league that has the column (the key is on the row) keeps a final."""

    return row.get("variant") == "private" and "final" in row


def compute(snap: GameSnapshot, state: GameState) -> dict[str, Any] | None:
    """The final from a finished state, or None while the season is not over."""

    if state.status != "complete" or not state.champion:
        return None
    rows = standing_rows(snap, state)
    results = (state.playoff or {}).get("results", {})

    def seat(tid: str) -> dict[str, str]:
        return {"tid": tid, "name": snap.team(tid).name}

    runner = next((r["team_id"] for r in rows if results.get(r["team_id"]) == "runner_up"), None)
    top = [t for t in (state.champion, runner) if t]
    order = top + [r["team_id"] for r in rows if r["team_id"] not in top]
    return {"champion": seat(state.champion), "runner_up": seat(runner) if runner else None,
            "ranks": {tid: i + 1 for i, tid in enumerate(order)}, "of": len(order)}


def completion_values(row: Mapping[str, Any], snap: GameSnapshot, state: GameState) -> dict[str, Any]:
    """``{"final": ...}`` to add to the write that marks the league complete, or nothing (no column, not a friends league, already written,
    or a failure to compute it, which never stops the league finishing)."""

    if not _counts(row) or row.get("final"):
        return {}
    try:
        final = compute(snap, state)
    except Exception:  # noqa: BLE001 - the league finishing matters more than a line in a list
        LOG.warning("final not computed league=%s", row.get("id"))
        return {}
    return {"final": final} if final else {}


def fill(store: LeagueStore, row: Mapping[str, Any], snap: GameSnapshot, state: GameState) -> None:
    """A league that finished before the column existed gets its final the first time a member opens it (its state is loaded anyway).
    Written once, only while it is still empty; a failed write is not retried by this process."""

    lid = str(row.get("id"))
    if row.get("status") != "complete" or lid in _GAVE_UP:
        return
    values = completion_values(row, snap, state)
    if not values:
        return
    try:
        store.set_league(lid, values, where={"final": "is.null"})
    except Exception:  # noqa: BLE001 - a missing column or a storage hiccup must not fail the page
        _GAVE_UP.add(lid)
        LOG.warning("final not written league=%s", lid)


def finish(row: Mapping[str, Any], members: list[Mapping[str, Any]], user_id: str) -> dict[str, Any]:
    """What a list row says for this person: ``{"finish": {"place", "of", "champion", "won"}}``, or nothing. Only the signed-in person's own
    seat, how many played and the champion's team name (hidden the way the league's own pages hide a reported name)."""

    final = row.get("final")
    if row.get("status") != "complete" or not isinstance(final, dict):
        return {}
    mine = next((m for m in members if str(m["user_id"]) == user_id and m.get("status") not in ("left", "removed")), None)
    tid = str(mine["tid"]) if mine and mine.get("tid") else ""
    place = (final.get("ranks") or {}).get(tid)
    champ = final.get("champion") or {}
    if not tid or not isinstance(place, int) or not champ.get("name"):
        return {}
    name = str(champ["name"])
    holder = next((m for m in members if str(m.get("tid") or "") == str(champ.get("tid")) and m.get("status") not in ("left", "removed")), None)
    if holder is not None and str(holder["user_id"]) != user_id and holder.get("name_review") == "hidden":
        name = f"Team {champ['tid']}"
    won = str(champ.get("tid")) == tid
    return {"finish": {"place": place, "of": int(final.get("of") or len(final.get("ranks") or {})), "champion": name, "won": won}}
