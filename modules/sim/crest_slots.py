"""One crest slot per team, decided once: the colour of a Fantasy Sim team in a friends league never changes from the lobby on.

A team's shield takes its colour and mark from a slot number (web-next/src/lib/simCrest.ts ``crestSlotLook``: slot 1 to 12 are twelve different
colours). In a running league the slot IS the team id, so every screen that knows a team id already draws the right crest. Before the start there
is no team id yet (the seats are drawn by lot when the league starts), so the lobby holds the slot itself:

* a person gets the lowest free slot the moment they join (``settle`` writes it), and keeps it while they stay: somebody leaving or joining never
  moves anyone else, and a rename never changes it;
* somebody who leaves and comes back takes their old slot again if nobody else has it, else the lowest free one;
* at the start the league's teams are numbered by these slots (``league_core.member_tids``): a person's team id is their slot, and the draft
  position drawn by lot is the team's ``draft_slot``, which is a separate field, so the draw is exactly as fair as before;
* the AI teams hold the slots nobody took.

Where it lives: the lobby row's existing ``rules`` JSON under ``"crest"`` as ``{"slots": {member_ref: slot}}`` (an opaque, per-league ref of the
person, never an account id). No column and no migration: a lobby or league without the key plays as it always did (the team id is the seat
in the order the seats were dealt). A league that is already running keeps its team ids, so its colours do not change.
"""

from __future__ import annotations

from typing import Any, Mapping

from modules.sim import friend_rules

KEY = "crest"
TRIES = 4


def _ref(row: Mapping[str, Any], user_id: Any) -> str:
    return friend_rules.member_ref(str(row["id"]), str(user_id))


def stored(row: Mapping[str, Any]) -> dict[str, int]:
    """The slots a lobby or league row has stored, by member ref. Anything that is not a whole number of 1 or more is ignored."""

    rules = row.get("rules")
    raw = (rules.get(KEY) if isinstance(rules, Mapping) else None) or {}
    slots = raw.get("slots") if isinstance(raw, Mapping) else None
    if not isinstance(slots, Mapping):
        return {}
    return {str(k): int(v) for k, v in slots.items() if isinstance(v, int) and not isinstance(v, bool) and v >= 1}


def _joined_order(members: list[Mapping[str, Any]]) -> list[Mapping[str, Any]]:
    return sorted(members, key=lambda m: (str(m.get("joined_at") or ""), str(m["user_id"])))


def resolve(row: Mapping[str, Any], members: list[Mapping[str, Any]], teams: int | None = None) -> dict[str, int]:
    """``{user_id: slot}`` for these members: the stored slot when it is valid and nobody who joined earlier holds it, else the lowest free one.
    A pure function of the row and the members, so every reader (the lobby page, the invite, the start) works out the same answer."""

    n = int(teams if teams is not None else row["teams"])
    keep = stored(row)
    taken: set[int] = set()
    out: dict[str, int] = {}
    ordered = _joined_order(members)
    for m in ordered:
        slot = keep.get(_ref(row, m["user_id"]))
        if slot is not None and slot <= n and slot not in taken:
            out[str(m["user_id"])] = slot
            taken.add(slot)
    for m in ordered:
        if str(m["user_id"]) in out:
            continue
        free = next((s for s in range(1, n + 1) if s not in taken), None)
        if free is None:  # more people than teams cannot happen in a seated lobby; never leave someone without a slot
            free = n + len(taken) + 1
        out[str(m["user_id"])] = free
        taken.add(free)
    return out


def of_member(row: Mapping[str, Any], members: list[Mapping[str, Any]], user_id: Any) -> int | None:
    return resolve(row, members).get(str(user_id))


def settle(lobbies: Any, lobby_id: str) -> None:
    """Write the slots of everybody who is in the lobby now, so the next join or leave cannot move them. Best effort and safe to repeat:
    a lobby row that cannot hold it (no ``rules`` column, already started) is left as it is and the slots are worked out again on every read."""

    from modules.sim.store import SimStoreError

    for _ in range(TRIES):
        row = lobbies.by_id(lobby_id)
        if row is None or row.get("started_at"):
            return
        members = lobbies.members([lobby_id])[lobby_id]
        mine = resolve(row, members)
        by_ref = {_ref(row, uid): slot for uid, slot in mine.items()}
        old = stored(row)
        merged = {**{r: s for r, s in old.items() if r not in by_ref}, **by_ref}  # people who left keep theirs, so coming back can take it again
        if len(merged) > 3 * int(row["teams"]):  # a lobby people come and go from for a long time: forget the ones who left first
            merged = {r: s for r, s in merged.items() if r in by_ref}
        if merged == old:
            return
        rules = dict(row.get("rules") or {})
        rules[KEY] = {"slots": merged}
        # One conditional write that does NOT bump the revision (a host who is editing the settings must not be told "busy" by somebody joining):
        # it still holds only for a lobby that has not started and has not been edited since it was read.
        rev = row.get("settings_rev")
        where = {"id": lobby_id, "started_at": "is.null", **({"settings_rev": str(int(rev))} if rev is not None else {})}
        try:
            rows, err = lobbies.b.update("sim_lobbies", filters=where, values={"rules": rules})
        except SimStoreError:
            return
        if err:
            return  # a database without the column: the slots are worked out again on every read
        if rows:
            return


def for_start(row: Mapping[str, Any], members: list[Mapping[str, Any]]) -> dict[str, Any]:
    """The ``rules["crest"]`` value a league is born with: the final slot of everybody seated, by member ref."""

    slots = resolve(row, members)
    return {"slots": {_ref(row, uid): slot for uid, slot in slots.items()}}


def league_slots(league: Mapping[str, Any], members: list[Mapping[str, Any]]) -> dict[str, int] | None:
    """``{user_id: team id number}`` for a league that was born with slots, or None (a league made before this, or one whose slots do not fit:
    the seats are then dealt in order, as they always were). The slots must be distinct, within the team count, and cover everybody."""

    keep = stored(league)
    if not keep:
        return None
    n = int(league["teams"])
    out = {str(m["user_id"]): keep.get(_ref(league, m["user_id"])) for m in members}
    values = [v for v in out.values() if v is not None]
    if len(values) != len(out) or len(set(values)) != len(values) or any(v > n for v in values):
        return None
    return {u: int(v) for u, v in out.items() if v is not None}
