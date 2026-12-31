"""League invites between friends (part of the friends list, ``FRIENDS_ENABLED``; modules/sim/friends.py holds the people rules).

A member of a friends league lobby that has not started invites friends (several at once). The invited person joins through the ONE normal join
route (``POST /lobbies/{code}/join``) with every rule it has (a seat, who is in, the start); an invite never skips a rule, it only tells the friend
the lobby code. Only friends can be invited, and a blocked pair never can.

An invite lives exactly as long as the lobby stays open for it: it ends when the league starts, fills or is closed, when the inviter leaves, and when
the invited person joins. Nothing keeps a list of them up to date: every read checks the lobby (two reads for all invites together) and the rows that
ended are taken out then.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Mapping, Sequence

from modules.sim import friends
from modules.sim.friends import Person, rows
from modules.sim.league_store import FRIEND_INVITES, LeagueStore, iso
from modules.sim.lobby import LobbyStore, normalize_code
from modules.sim.store import CONFLICT, SimStoreError

MAX_AT_ONCE = 20
INVITE_LIMITS = (("friend_invite", 60, 10), ("friend_invite_day", 86400, 100))
RESULTS = ("invited", "already_in", "already_invited", "league_full", "not_allowed")


def lobby_view(lobby: Mapping[str, Any], members: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    teams = int(lobby["teams"])
    return {"name": lobby["name"], "code": lobby["code"], "seats_total": teams, "seats_filled": len(members), "seats_open": max(0, teams - len(members))}


def live(store: LeagueStore, lobbies: LobbyStore | None, invites: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """The invites that still stand, each with its lobby: ``{"row", "lobby" (the view), "members"}``. The rest are deleted (best effort). Two reads
    of the lobby tables for all of them."""

    if not invites or lobbies is None:
        return []
    ids = list(dict.fromkeys(str(r["lobby_id"]) for r in invites))
    found = {str(r["id"]): r for r in lobbies.by_ids(ids)}
    members = lobbies.members(ids)
    out, ended = [], []
    for row in invites:
        lobby = found.get(str(row["lobby_id"]))
        seats = members.get(str(row["lobby_id"]), [])
        people = {str(m["user_id"]) for m in seats}
        if (lobby is None or lobby.get("started_at") or len(seats) >= int(lobby["teams"]) or str(row["inviter_id"]) not in people
                or str(row["invitee_id"]) in people):
            ended.append(row["id"])
            continue
        out.append({"row": row, "lobby": lobby_view(lobby, seats), "members": people})
    for row_id in ended:
        store.b.delete(FRIEND_INVITES, filters={"id": row_id})  # ended: the league started, filled, closed, the inviter left or the friend joined
    return out


def _lobby_of_member(lobbies: LobbyStore, user_id: str, code: object) -> tuple[dict[str, Any] | None, list[dict[str, Any]]]:
    clean = normalize_code(code)
    lobby = lobbies.by_code(clean) if clean else None
    if lobby is None:
        return None, []
    seats = lobbies.members([str(lobby["id"])])[str(lobby["id"])]
    return (lobby, seats) if any(str(m["user_id"]) == user_id for m in seats) else (None, [])


def invite(store: LeagueStore, lobbies: LobbyStore | None, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """Invite friends (``usernames``: a list, at most 20) to the lobby ``code`` the caller is a member of. One answer per name:
    ``invited``, ``already_in``, ``already_invited``, ``league_full`` or ``not_allowed`` (not a friend, blocked, or nobody by that name: one answer)."""

    if lobbies is None:
        return friends.say("friends_unavailable")
    reason = friends.gate(store, user_id)
    if reason:
        return friends.say(reason)
    command = friends.command_id(body)
    names = body.get("usernames")
    if not isinstance(names, list) or not names or len(names) > MAX_AT_ONCE or not all(isinstance(n, str) for n in names):
        raise ValueError(f"usernames must be a list of 1 to {MAX_AT_ONCE} names.")
    lobby, seats = _lobby_of_member(lobbies, user_id, body.get("code"))
    if lobby is None:
        return friends.say("lobby_not_found")
    if lobby.get("started_at"):
        return friends.say("league_started")
    if not friends.throttle(store, user_id, INVITE_LIMITS, now):
        return friends.say("rate_limited")
    lid, teams = str(lobby["id"]), int(lobby["teams"])
    people = {str(m["user_id"]) for m in seats}
    mine = friends.friend_ids(store, user_id)
    blocked = friends.blocked_with(store, user_id)
    standing = {str(e["row"]["invitee_id"]): e["row"] for e in live(store, lobbies, rows(store, FRIEND_INVITES, filters={"lobby_id": lid}, limit=friends.ROWS_MAX))}
    found = friends.find_people(store, names)
    results: list[dict[str, Any]] = []
    seen: set[str] = set()
    for typed in names:
        shown = str(typed).strip().lstrip("@")[:40]
        folded = shown.lower()
        if folded in seen:
            continue
        seen.add(folded)
        person: Person | None = found.get(folded)
        if person is None or person.user_id not in mine or person.user_id in blocked:
            results.append({"username": shown, "result": "not_allowed"})
        elif person.user_id in people:
            results.append({"username": person.display, "result": "already_in"})
        elif person.user_id in standing:
            same = standing[person.user_id].get("command_id") == command and str(standing[person.user_id]["inviter_id"]) == user_id
            results.append({"username": person.display, "result": "invited" if same else "already_invited"})  # a repeated command answers as it did
        elif len(people) >= teams:
            results.append({"username": person.display, "result": "league_full"})
        else:
            ok, err = store.b.insert(FRIEND_INVITES, {"lobby_id": lid, "inviter_id": user_id, "invitee_id": person.user_id, "command_id": command,
                                                      "created_at": iso(now)})
            if not ok and err != CONFLICT:
                raise SimStoreError(err)
            if ok:
                friends._alert("after_invite", store, lobby, user_id, person.user_id, now)
            results.append({"username": person.display, "result": "invited" if ok else "already_invited"})
    return friends.say(results=results, invited=sum(1 for r in results if r["result"] == "invited"), lobby=lobby_view(lobby, seats))


def decline(store: LeagueStore, user_id: str, lobbies: LobbyStore | None, body: Mapping[str, Any]) -> dict[str, Any]:
    """The invited person turns an invite down (it goes; the inviter is not told)."""

    clean = normalize_code(body.get("code"))
    lobby = lobbies.by_code(clean) if lobbies is not None and clean else None
    if lobby is not None:
        friends.write(store.b.delete(FRIEND_INVITES, filters={"lobby_id": str(lobby["id"]), "invitee_id": user_id}))
    return friends.say()
