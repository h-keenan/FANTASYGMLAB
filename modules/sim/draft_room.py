"""The live draft room as it is folded from the league log (``GameState.room``). Pure: no storage, no clock, nothing to look up.

Every moment in here is a whole number of epoch seconds that an event carried (``at``), never a reading of the wall clock, so a replay of the
log gives the same room and the same digest however late or by whom the events were written.

Events (written by modules/sim/live_draft.py, folded here; ``draft_pick`` and ``draft_complete`` are the engine's own events):

* ``draft_open``    {seconds, start_at, order, ai_pause, finish_by?}  the room exists, state ``scheduled``; ``order`` is round one's team ids, first
  pick first; ``finish_by`` (real leagues: the first kickoff) is a moment no clock and no pause runs past, however often the draft was paused
* ``draft_config``  {seconds?, start_at?, manual?}                the commissioner changed the clock or the start time (scheduled only)
* ``draft_order``   {order}                                  the commissioner set the order (scheduled only)
* ``draft_go``      {at}                                     the draft starts: pick 1 goes on the clock
* ``draft_pick``    {n, round, team, pid, auto, at, via}     via is ``user``, ``clock`` (time ran out), ``auto`` (autopick) or ``ai`` (an AI GM)
* ``draft_pause`` / ``draft_resume`` {at}                    the remaining time is kept across a pause
* ``draft_extra``   {at, add}                                the commissioner added time to the pick on the clock (once per pick)
* ``draft_undo``    {at}                                     the last pick is taken back (only while paused)
* ``draft_auto``    {at, tid, on, why}                       a person goes on autopick, or comes back
"""

from __future__ import annotations

from typing import Any, Mapping

MISS_LIMIT = 2  # picks missed in a row that put a person on autopick
KEPT = "kept"  # autopick the person turned on themselves: it stays on until they turn it off (autopick after missed picks ends when they act)
AI_PAUSE = 3  # seconds an AI GM (or a person on autopick) waits before its pick
PAUSE_CAP_S = 6 * 3600  # a pause ends by itself, so a commissioner who vanished cannot strand the draft
ADD_CHOICES = (30, 60)
STATES = ("scheduled", "live", "paused", "complete")


def snake(order: list[str], rounds: int) -> list[str]:
    """The team on the clock for every overall pick: ``order`` in odd rounds, reversed in even ones."""

    out: list[str] = []
    for rnd in range(1, rounds + 1):
        out.extend(order if rnd % 2 else reversed(order))
    return out


def total_picks(snap: Any) -> int:
    return int(snap.settings.teams) * int(snap.settings.rounds)


def on_clock(state: Any, snap: Any) -> str | None:
    room = state.room
    n = state.pick_index
    if room is None or n >= total_picks(snap):
        return None
    order = room["order"]
    rnd, k = divmod(n, len(order))
    orig = str(order[k] if rnd % 2 == 0 else order[len(order) - 1 - k])
    if snap.settings.dtrade_v:  # the owner of the slot is on the clock (a traded pick), see draft_slots
        return str(state.pick_owner.get(f"pick:{int(snap.settings.start_year)}:{rnd + 1}:{orig}", orig))
    return orig


def span(room: Mapping[str, Any], state: Any, tid: str) -> int:
    """How long a team has for its pick: a short fixed pause for an AI GM or a person on autopick, otherwise the room's clock."""

    if tid not in state.seats or tid in room["auto"] or state.seats[tid]["mode"] == "autopilot":
        return int(room["ai_pause"])
    return int(room["seconds"])


def _set_due(room: dict[str, Any], due: int) -> None:
    """The moment the pick on the clock runs out: never past ``finish_by`` (and never before the pick began)."""

    stop = room.get("finish_by")
    room["due"] = int(due) if stop is None else max(min(int(due), int(stop)), int(room["from"] or 0))


def pause_ends(room: Mapping[str, Any]) -> int:
    """When a pause ends by itself: ``PAUSE_CAP_S`` after it began, or at ``finish_by`` when that comes first."""

    ends, stop = int(room["paused_at"]) + PAUSE_CAP_S, room.get("finish_by")
    return ends if stop is None else max(min(ends, int(stop)), int(room["paused_at"]))


def _start_clock(state: Any, snap: Any, at: int) -> None:
    room = state.room
    tid = on_clock(state, snap)
    room["from"] = int(at)
    room["due"] = None
    if tid is not None:
        _set_due(room, int(at) + span(room, state, tid))
    room["left"] = None


def on_open(state: Any, snap: Any, p: Mapping[str, Any]) -> None:
    state.room = {"state": "scheduled", "seconds": int(p["seconds"]), "start_at": int(p["start_at"]), "order": [str(t) for t in p["order"]],
                  "ai_pause": int(p.get("ai_pause", AI_PAUSE)), "from": None, "due": None, "left": None, "extra_n": -1, "paused_at": None,
                  "missed": {}, "auto": {}, "meta": []}
    if p.get("finish_by") is not None:
        state.room["finish_by"] = int(p["finish_by"])
    if p.get("manual"):  # the commissioner starts it; ``start_at`` is only the time it starts by itself if nobody does
        state.room["manual"] = True


def on_config(state: Any, snap: Any, p: Mapping[str, Any]) -> None:
    room = state.room
    if "seconds" in p:
        room["seconds"] = int(p["seconds"])
        if room["state"] == "paused":  # the team on the clock gets the new time, whole
            tid = on_clock(state, snap)
            room["left"] = span(room, state, tid) if tid is not None else 0
    if "start_at" in p:
        room["start_at"] = int(p["start_at"])
    if "manual" in p:
        if p["manual"]:
            room["manual"] = True
        else:
            room.pop("manual", None)


def on_order(state: Any, snap: Any, p: Mapping[str, Any]) -> None:
    state.room["order"] = [str(t) for t in p["order"]]


def on_go(state: Any, snap: Any, p: Mapping[str, Any]) -> None:
    room = state.room
    room["state"] = "live"
    room["started_at"] = int(p["at"])
    _start_clock(state, snap, int(p["at"]))


def after_pick(state: Any, snap: Any, p: Mapping[str, Any]) -> None:
    """Called by the engine's ``draft_pick`` fold once the pick itself is applied, when the log has a room."""

    room = state.room
    at = int(p.get("at") if p.get("at") is not None else (room["from"] or 0))
    via, tid = str(p.get("via") or "user"), str(p["team"])
    meta = {"n": int(p["n"]), "via": via, "missed_before": int(room["missed"].get(tid, 0)), "auto_before": room["auto"].get(tid) or False}
    if via == "user":
        room["missed"].pop(tid, None)
        if room["auto"].get(tid) != KEPT:
            room["auto"].pop(tid, None)
    elif via == "clock":
        miss = int(room["missed"].get(tid, 0)) + 1
        room["missed"][tid] = miss
        if miss >= MISS_LIMIT:
            room["auto"][tid] = True
    room["meta"].append(meta)
    if state.pick_index < total_picks(snap):
        _start_clock(state, snap, at)
    else:
        room["due"], room["left"] = None, None


def on_pause(state: Any, snap: Any, p: Mapping[str, Any]) -> None:
    room = state.room
    at = int(p["at"])
    room["left"] = max(0, int(room["due"]) - at) if room["due"] is not None else 0
    room["due"], room["state"], room["paused_at"] = None, "paused", at


def on_resume(state: Any, snap: Any, p: Mapping[str, Any]) -> None:
    room = state.room
    at = int(p["at"])
    _set_due(room, at + int(room["left"] or 0))
    room["left"], room["state"], room["paused_at"] = None, "live", None


def on_extra(state: Any, snap: Any, p: Mapping[str, Any]) -> None:
    room = state.room
    add = int(p["add"])
    if room["state"] == "paused":
        room["left"] = int(room["left"] or 0) + add
    elif room["due"] is not None:
        _set_due(room, int(room["due"]) + add)
    room["extra_n"] = int(state.pick_index)


def on_undo(state: Any, snap: Any, p: Mapping[str, Any]) -> None:
    """Take back the last pick: the player goes back to the pool, the team is on the clock again with its whole time, and the miss counts it
    caused are put back. The room stays paused."""

    room = state.room
    pick = state.picks.pop()
    for roster in state.rosters.values():  # the player may have been traded since: he comes back from wherever he is
        if pick["pid"] in roster:
            roster.remove(pick["pid"])
            break
    state.pick_index = int(pick["n"])
    if snap.settings.dtrade_v:
        from modules.sim import draft_slots

        draft_slots.unspend(state, snap, int(pick["n"]), str(pick["team"]))
    meta = room["meta"].pop()
    tid = str(pick["team"])
    if meta["missed_before"]:
        room["missed"][tid] = meta["missed_before"]
    else:
        room["missed"].pop(tid, None)
    if meta["auto_before"]:
        room["auto"][tid] = meta["auto_before"]
    else:
        room["auto"].pop(tid, None)
    room["left"] = span(room, state, tid)
    room["extra_n"] = -1
    room["undo_seq"] = int(state.seq)  # a page that last read at or before this must take the whole pick list again


def on_auto(state: Any, snap: Any, p: Mapping[str, Any]) -> None:
    room = state.room
    tid = str(p["tid"])
    if p["on"]:
        room["auto"][tid] = KEPT if p.get("kept") else True
        if room["state"] == "live" and room["due"] is not None and on_clock(state, snap) == tid:
            room["due"] = min(int(room["due"]), int(p["at"]) + int(room["ai_pause"]))
    else:
        room["auto"].pop(tid, None)
        room["missed"].pop(tid, None)
        if room["state"] == "live" and room["due"] is not None and on_clock(state, snap) == tid:
            _set_due(room, max(int(room["due"]), int(room["from"]) + int(room["seconds"])))


def on_complete(state: Any) -> None:
    if state.room is not None:
        state.room["state"] = "complete"
        state.room["due"], state.room["left"] = None, None
