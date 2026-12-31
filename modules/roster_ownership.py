"""Which roster is this person's.

One answer for every comparison site: a Sleeper roster belongs to its ``owner_id``
and to every user Sleeper itself lists in ``co_owners`` (shared dynasty teams are
common). Nobody else matches, so no access is widened beyond what Sleeper says.

A person who owns one team and co-owns another in the same league gets the owned
one; among several of the same kind the lowest roster id wins, so the answer never
depends on the order Sleeper (or a cache) returned the rosters in.

Pure and import-free: callers pass the rosters they already fetched.
"""

from __future__ import annotations

from typing import Any, Iterable, Mapping


def _text(value: Any) -> str:
    return "" if value is None else str(value).strip()


def roster_owner_ids(roster: Mapping[str, Any] | None) -> tuple[str, ...]:
    """The owner, then each co-owner, as text ids (blanks and repeats dropped)."""

    if not isinstance(roster, Mapping):
        return ()
    co_owners = roster.get("co_owners")
    ids = [_text(roster.get("owner_id")), *(_text(c) for c in (co_owners if isinstance(co_owners, (list, tuple)) else ()))]
    seen: list[str] = []
    for item in ids:
        if item and item not in seen:
            seen.append(item)
    return tuple(seen)


def co_owner_ids(roster: Mapping[str, Any] | None) -> tuple[str, ...]:
    """The co-owners only (the owner left out)."""

    owner = _text(roster.get("owner_id")) if isinstance(roster, Mapping) else ""
    return tuple(i for i in roster_owner_ids(roster) if i != owner)


def managers_of_row(owner_id: Any, co_owner_ids_text: Any) -> frozenset[str]:
    """Manager ids of a summary row (``owner_id`` plus the comma-joined ``co_owner_ids`` column)."""

    def _clean(value: Any) -> str:
        text = _text(value)
        return "" if text.lower() in {"none", "nan", "null"} else text

    ids = [_clean(owner_id), *(_clean(part) for part in _text(co_owner_ids_text).split(","))]
    return frozenset(i for i in ids if i)


def is_owner(roster: Mapping[str, Any] | None, user_id: Any) -> bool:
    """True when ``user_id`` is the roster's owner (not merely a co-owner)."""

    uid = _text(user_id)
    return bool(uid) and isinstance(roster, Mapping) and _text(roster.get("owner_id")) == uid


def user_has_roster(roster: Mapping[str, Any] | None, user_id: Any) -> bool:
    """True when ``user_id`` owns or co-owns the roster."""

    uid = _text(user_id)
    return bool(uid) and uid in roster_owner_ids(roster)


def _order_key(item: tuple[int, Mapping[str, Any]]) -> tuple[int, int, int]:
    index, roster = item
    try:
        return (0, int(roster.get("roster_id")), index)
    except (TypeError, ValueError):
        return (1, 0, index)


def rosters_for_user(rosters: Iterable[Mapping[str, Any]] | None, user_id: Any) -> list[Mapping[str, Any]]:
    """Every roster the person owns or co-owns: owned first, each group by roster id."""

    uid = _text(user_id)
    if not uid:
        return []
    indexed = list(enumerate(r for r in (rosters or ()) if isinstance(r, Mapping)))
    owned = sorted((item for item in indexed if is_owner(item[1], uid)), key=_order_key)
    shared = sorted((item for item in indexed if not is_owner(item[1], uid) and user_has_roster(item[1], uid)), key=_order_key)
    return [roster for _, roster in owned + shared]


def roster_for_user(rosters: Iterable[Mapping[str, Any]] | None, user_id: Any) -> Mapping[str, Any] | None:
    """The one roster that is this person's (owner first, then co-owner), or None."""

    found = rosters_for_user(rosters, user_id)
    return found[0] if found else None
