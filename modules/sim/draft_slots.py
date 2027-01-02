"""Who owns each pick of the draft being run (``dtrade_v`` 1). Pure: reads the snapshot and the state, nothing else.

Every slot of a startup draft is a pick like the dynasty rookie picks: ``pick:<start year>:<round>:<original team>``, held in ``GameState.pick_owner``
from the first moment, so a trade moves it with the same event as any other pick. The team on the clock for overall pick ``n`` is the OWNER of the slot
the draft order puts there (``effective_order``); a slot that was used leaves ``pick_owner`` (the pick event does it, and the undo puts it back), so
"is this pick still there" is one lookup for every trade check. Nothing here runs for a game without ``dtrade_v``.

What may move: a slot after the one on the clock, a future-season pick, and a player already drafted. The startup slot on the clock (and one already used) may
not: a timer, an autopick or a second person can act on it at the same moment, so it is simply not in any offer, with the reason said in plain words.

Legal rosters: a team's roster plus the picks it still holds must stay between what it needs to field a starting lineup and the roster limit, and the
positions it still lacks must be fillable by its remaining picks (the draft's own starter rule), for BOTH sides of a deal.
"""

from __future__ import annotations

from typing import Any, Mapping, Sequence

from modules.sim.game_types import GameSnapshot
from modules.sim.types import is_pick_id

ON_CLOCK = "That pick is on the clock now. Make it, or trade a later one."
USED = "That pick has already been used."
FULL = "That would leave a team with more picks and players than a roster can hold."
SHORT = "That would leave a team without enough picks to fill a starting lineup."


def enabled(snap: GameSnapshot) -> bool:
    return bool(snap.settings.dtrade_v)


def startup_prefix(snap: GameSnapshot) -> str:
    return f"pick:{int(snap.settings.start_year)}:"


def slot_id(snap: GameSnapshot, rnd: int, orig: str) -> str:
    return f"{startup_prefix(snap)}{int(rnd)}:{orig}"


def is_slot_id(snap: GameSnapshot, pid: str) -> bool:
    """A slot of the startup draft (a rookie pick is ``pick:<a later year>:...``, so the year tells them apart)."""

    return enabled(snap) and pid.startswith(startup_prefix(snap))


def all_slot_ids(snap: GameSnapshot) -> list[str]:
    return [slot_id(snap, r, t.tid) for r in range(1, int(snap.settings.rounds) + 1) for t in snap.teams]


def base_order(snap: GameSnapshot, state: Any) -> list[str]:
    """The original team at every overall pick: the room's snake when there is a live room, else the snapshot's own order."""

    if state.room is not None:
        from modules.sim import draft_room

        return draft_room.snake(state.room["order"], int(snap.settings.rounds))
    from modules.sim.game_setup import draft_order

    return draft_order(snap)


def slot_at(snap: GameSnapshot, state: Any, n: int) -> str:
    base = base_order(snap, state)
    return slot_id(snap, n // int(snap.settings.teams) + 1, base[n])


def effective_order(snap: GameSnapshot, state: Any, base: Sequence[str]) -> list[str]:
    """The team on the clock for every overall pick: the owner of the slot, and for a pick already made the team that made it."""

    if not enabled(snap):
        return list(base)
    teams = int(snap.settings.teams)
    made = {int(p["n"]): str(p["team"]) for p in state.picks}
    out: list[str] = []
    for n, orig in enumerate(base):
        if n in made:
            out.append(made[n])
        else:
            out.append(state.pick_owner.get(slot_id(snap, n // teams + 1, orig), orig))
    return out


def owner_at(snap: GameSnapshot, state: Any, n: int, base: Sequence[str] | None = None) -> str | None:
    if n >= int(snap.settings.teams) * int(snap.settings.rounds):
        return None
    base = base if base is not None else base_order(snap, state)
    if not enabled(snap):
        return str(base[n])
    return effective_order(snap, state, base)[n]


def overall_of(snap: GameSnapshot, state: Any, pid: str) -> int | None:
    """0-based overall pick of a startup slot, or None when it is not one."""

    if not is_slot_id(snap, pid):
        return None
    _, _, rnd, orig = pid.split(":", 3)
    teams = int(snap.settings.teams)
    base = base_order(snap, state)
    lo = (int(rnd) - 1) * teams
    for n in range(lo, min(lo + teams, len(base))):
        if base[n] == orig:
            return n
    return None


def spend(state: Any, snap: GameSnapshot, n: int, team: str) -> None:
    """The pick event for overall pick ``n`` was folded: the slot is used. (Called by the state fold.)"""

    if not enabled(snap):
        return
    pid = slot_at(snap, state, n)
    was = state.pick_owner.pop(pid, None)
    state.spent_picks.append({"pick": pid, "team": team, "was": was if was is not None else team, "n": int(n), "year": int(snap.settings.start_year)})


def unspend(state: Any, snap: GameSnapshot, n: int, team: str) -> None:
    """The last pick was taken back (a live draft's undo): the slot is back with the team that made the pick."""

    if not enabled(snap):
        return
    pid = slot_at(snap, state, n)
    if state.spent_picks and state.spent_picks[-1]["pick"] == pid:
        state.spent_picks.pop()
    state.pick_owner[pid] = team


# ----------------------------------------------------------------- what may move


def phase(state: Any) -> str | None:
    """``startup`` while the first draft is run, ``rookie`` during a dynasty rookie draft, else None."""

    if state.status == "drafting":
        return "startup"
    off = state.offseason
    if state.status == "offseason" and off and off.get("stage") == "rookie_draft" and off["pick_index"] < len(off["order"]):
        return "rookie"
    return None


def on_clock_pick(snap: GameSnapshot, state: Any) -> str | None:
    """The startup pick on the clock right now (it cannot be traded), or None. A rookie draft locks nothing: it has no timer and waits for the
    person, who has always been able to trade down from the clock there, and the new owner's pick follows at once."""

    if phase(state) != "startup" or state.pick_index >= int(snap.settings.teams) * int(snap.settings.rounds):
        return None
    return slot_at(snap, state, state.pick_index)


def refusal(snap: GameSnapshot, state: Any, pid: str) -> tuple[str, str] | None:
    """(code, words) when the pick ``pid`` may not be in an offer right now, else None. Future-season picks are always fine."""

    if not enabled(snap) or not is_pick_id(pid):
        return None
    if pid == on_clock_pick(snap, state):
        return "pick_on_clock", ON_CLOCK
    if state.status == "drafting" and is_slot_id(snap, pid) and pid not in state.pick_owner:
        return "picks_locked", USED
    return None


def movable(snap: GameSnapshot, state: Any, pid: str) -> bool:
    return refusal(snap, state, pid) is None


# ----------------------------------------------------------------- legal rosters


def _picks_held(snap: GameSnapshot, state: Any, tid: str) -> list[str]:
    return [p for p in state.picks_of(tid) if is_slot_id(snap, p)]


def roster_problem(snap: GameSnapshot, state: Any, tid: str, give: Sequence[str], get: Sequence[str]) -> str | None:
    """Why ``tid`` (sending ``give``, receiving ``get``) could not end a startup draft with a legal roster, or None.
    Only the startup draft is checked: a rookie draft is followed by the cut-down, which already keeps the roster within its limit."""

    if not enabled(snap) or state.status != "drafting":
        return None
    from modules.sim.game_draft import starter_shortage
    from modules.sim.types import GAME_POSITIONS

    s = snap.settings
    give_set, get_set = set(give), set(get)
    roster = [p for p in state.rosters[tid] if p not in give_set] + [p for p in get if not is_pick_id(p)]
    picks = [p for p in _picks_held(snap, state, tid) if p not in give_set] + [p for p in get_set if is_slot_id(snap, p)]
    left = len(picks)
    if len(roster) + left > int(s.roster_limit):
        return FULL
    if len(roster) + left < len(s.slots):
        return SHORT
    counts = {pos: 0 for pos in GAME_POSITIONS}
    for pid in roster:
        counts[snap.players[pid].pos] += 1
    if sum(starter_shortage(s.slots, counts).values()) > left:
        return SHORT
    return None


def offer_problem(snap: GameSnapshot, state: Any, a: str, b: str, give: Sequence[str], get: Sequence[str]) -> tuple[str, str, str] | None:
    """(team, code, words) for the first side of a deal between ``a`` (sends ``give``) and ``b`` that could not end the draft with a legal roster."""

    for tid, out, inn in ((a, give, get), (b, get, give)):
        why = roster_problem(snap, state, tid, out, inn)
        if why:
            return tid, "draft_roster", why
    return None


def picks_until(snap: GameSnapshot, state: Any, tid: str) -> int | None:
    """How many picks before ``tid`` is next on the clock (0 = now), or None when it has none left."""

    if state.status != "drafting":
        return None
    order = effective_order(snap, state, base_order(snap, state))
    for n in range(state.pick_index, len(order)):
        if order[n] == tid:
            return n - state.pick_index
    return None


def label(snap: GameSnapshot, state: Any, pid: str) -> dict[str, Any] | None:
    """How a startup slot is shown: ``{"pick_number", "round", "in_round", "text", "picks_away"}``, or None for any other asset."""

    n = overall_of(snap, state, pid)
    if n is None:
        return None
    teams = int(snap.settings.teams)
    rnd, k = divmod(n, teams)
    away = n - state.pick_index
    return {"pick_number": n + 1, "round": rnd + 1, "in_round": k + 1, "text": f"{rnd + 1}.{k + 1:02d}", "picks_away": away}


def picks_sorted(snap: GameSnapshot, state: Any, tid: str) -> list[str]:
    """``tid``'s picks: this draft's slots in draft order, then the future picks by year and round."""

    def key(p: str) -> tuple:
        n = overall_of(snap, state, p)
        return (0, n, p) if n is not None else (1, 0, p)

    return sorted(state.picks_of(tid), key=key)
