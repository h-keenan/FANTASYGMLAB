"""The one lineup fill: the best assignment of players to slots, for any mix of flex slots.

Every lineup calculation (suggested lineup, team strength, trade lineup solve, FAAB need, league integrity)
calls ``assign_to_slots``. Players come best-first; slots come in canonical fill order (narrowest first).

* When the slots' eligibility sets nest or never overlap (QB, RB, WR, TE, WR/RB, FLEX, SUPER_FLEX, IDP flexes: the
  usual formats) filling slot by slot, narrowest first, is already optimal, and that fast pass is all that runs.
* When two slots overlap without nesting (a WR/RB slot beside a WR/TE slot), slot-by-slot filling can bench a
  better player. The starters are then chosen by the matroid greedy: walk the players best-first and keep each
  one the slots can still accommodate (augmenting path). That set is the best set whatever the player values are.
  Slot labels are then settled in fill order, giving each slot its best-ranked player that still lets every other
  starter keep a slot.

Deterministic: the result depends only on the order of the players and of the slots.
"""

from __future__ import annotations

from typing import Any, Hashable, Iterable, Mapping, Sequence

Slot = tuple[Hashable, frozenset]  # (slot key, eligible positions)


def _is_laminar(slots: Sequence[Slot]) -> bool:
    distinct = {eligible for _, eligible in slots}
    sets = list(distinct)
    for i, a in enumerate(sets):
        for b in sets[i + 1 :]:
            if a & b and not (a <= b or b <= a):
                return False
    return True


def _fill_in_order(items: Sequence[tuple[Hashable, str]], slots: Sequence[Slot]) -> dict[Hashable, Hashable]:
    used: set[Hashable] = set()
    out: dict[Hashable, Hashable] = {}
    for slot_key, eligible in slots:
        for key, position in items:
            if key in used or position not in eligible:
                continue
            used.add(key)
            out[slot_key] = key
            break
    return out


def _matching(items: Sequence[tuple[Hashable, str]], slots: Sequence[Slot], must_place: Iterable[int] | None = None) -> dict[int, int]:
    """Kuhn matching of item indexes to slot indexes, adding items in the order given. {slot index: item index}."""

    slot_owner: dict[int, int] = {}

    def augment(item_idx: int, seen: set[int]) -> bool:
        position = items[item_idx][1]
        for slot_idx, (_, eligible) in enumerate(slots):
            if slot_idx in seen or position not in eligible:
                continue
            seen.add(slot_idx)
            holder = slot_owner.get(slot_idx)
            if holder is None or augment(holder, seen):
                slot_owner[slot_idx] = item_idx
                return True
        return False

    for item_idx in (range(len(items)) if must_place is None else must_place):
        augment(item_idx, set())
    return slot_owner


def assign_to_slots(
    items: Sequence[tuple[Hashable, str]],
    slots: Sequence[Slot],
) -> dict[Hashable, Hashable]:
    """``{slot key: item key}`` for the best lineup.

    ``items``: ``(key, position)`` best first. ``slots``: ``(key, eligible positions)`` in fill order, one entry
    per slot instance. A slot nobody can fill is simply absent."""

    slots = [(key, frozenset(eligible)) for key, eligible in slots]
    if not slots or not items:
        return {}
    if _is_laminar(slots):
        return _fill_in_order(items, slots)

    # Best starter set: best-first, keep whoever the slots can still take.
    owner = _matching(items, slots)
    starters = sorted(owner.values())  # item indexes, best-first
    remaining = list(starters)
    out: dict[Hashable, Hashable] = {}
    for slot_idx, (slot_key, eligible) in enumerate(slots):
        later = list(slots[slot_idx + 1 :])
        for item_idx in remaining:
            if items[item_idx][1] not in eligible:
                continue
            rest = [i for i in remaining if i != item_idx]
            if len(_matching([items[i] for i in rest], later)) == len(rest):
                out[slot_key] = items[item_idx][0]
                remaining = rest
                break
    return out


def slot_specs(slots: Mapping[str, int], eligibility: Mapping[str, Iterable[str]], order: Sequence[str]) -> list[Slot]:
    """One ``((name, n), eligible positions)`` entry per slot instance, in ``order`` (a slot with count 0 adds none)."""

    out: list[Slot] = []
    for name in order:
        count = int(slots.get(name, 0) or 0)
        eligible = frozenset(eligibility[name])
        out.extend(((name, n), eligible) for n in range(count))
    return out
