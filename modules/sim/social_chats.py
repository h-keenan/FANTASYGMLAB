"""The Chats tab of the Social page: every friends league the person is in that has chat, newest activity first, in ONE request.

Nothing here is stored and nothing is written. It only reads what league chat already keeps (``league_chat``) and shows what the chat page
itself would show this person, with the same hiding rules: people you blocked or who blocked you, people muted in that league, messages
removed or hidden by reports, and names reported by you never reach a preview. A person who has not accepted the chat terms (or is under 13,
or turned chat off) sees the league rows with no preview text and no number; a stranger never sees a league (the rows come from the person's
own seats). Off (``SIM_CHAT_ENABLED``), the answer is an empty list and the numbers are zero.

Reads are bounded and do not grow with the number of leagues: memberships, the leagues, their seats, the person's chat settings and age, the
read points, mutes, blocks (two), name reports, the newest messages of ALL these leagues in one read (a second read only for leagues the first
did not reach), the reports on those messages and one username read. See docs/fantasy-sim-api.md.
"""

from __future__ import annotations

from typing import Any, Mapping

from modules.sim import age_check, league_chat as chat, usernames
from modules.sim.league_store import CHAT_MESSAGES, CHAT_MUTES, CHAT_REPORTS, CHAT_STATE, LeagueStore
from modules.sim.store import BUSY_CODES, SimStoreError

MAX_LEAGUES = 60  # the person's newest seats looked at
FIRST_WINDOW = 400  # newest messages of all leagues in the first read
SECOND_WINDOW = 200  # and for the leagues that read did not reach
PREVIEW_CHARS = 120


def _rows(store: LeagueStore, table: str, **kw: Any) -> list[dict[str, Any]]:
    return chat._rows(store, table, **kw)


def _in(ids: list[Any]) -> str:
    return chat._in(ids)


def _my_leagues(store: LeagueStore, viewer: str) -> list[dict[str, Any]]:
    """The leagues this person is an active member of that have chat, newest seat first. Two reads."""

    mine = sorted(store.memberships(viewer), key=lambda m: str(m.get("joined_at") or ""), reverse=True)
    ids = list(dict.fromkeys(str(m["league_id"]) for m in mine))[:MAX_LEAGUES]
    return [r for r in store.by_ids(ids) if chat.available(r)]


def _newest(store: LeagueStore, ids: list[str], limit: int) -> list[dict[str, Any]]:
    return _rows(store, CHAT_MESSAGES, filters={"league_id": _in(ids)}, order="id.desc", limit=limit) if ids else []


def build(store: LeagueStore, viewer: str) -> dict[str, Any]:
    """``{"chats": [...], "unread": total, "terms_needed": bool}`` for one person. Empty with chat off."""

    if not chat.enabled():
        return {"chats": [], "unread": 0, "terms_needed": False}
    leagues = _my_leagues(store, viewer)
    if not leagues:
        return {"chats": [], "unread": 0, "terms_needed": False}
    lids = [str(r["id"]) for r in leagues]
    seats = store.members(lids)
    prefs = chat._prefs(store, viewer)
    ready = chat.terms_accepted(prefs, "friend") and prefs.get("age") == age_check.OK and not prefs.get("off_all")
    if not ready:
        rows = [_row(r, None, 0) for r in sorted(leagues, key=lambda r: str(r.get("created_at") or ""), reverse=True)]
        return {"chats": rows, "unread": 0, "terms_needed": not chat.terms_accepted(prefs, "friend")}
    states = {str(s["league_id"]): s for s in _rows(store, CHAT_STATE, filters={"user_id": viewer, "league_id": _in(lids)}, limit=len(lids) + 1)}
    muted: dict[str, set[str]] = {}
    for m in _rows(store, CHAT_MUTES, filters={"league_id": _in(lids)}, limit=2000):
        muted.setdefault(str(m["league_id"]), set()).add(str(m["user_id"]))
    mine_blocked = chat.hidden_users(store, viewer, commissioner=True)  # their own blocks only: what a commissioner still sees
    all_blocked = chat.hidden_users(store, viewer)
    reported: dict[str, set[str]] = {}
    for r in store.reports(reporter_id=viewer):
        reported.setdefault(str(r.get("league_id") or ""), set()).add(str(r.get("tid") or ""))
    window = _newest(store, lids, FIRST_WINDOW)
    reached = {str(r["league_id"]) for r in window}
    if len(window) >= FIRST_WINDOW:
        window += _newest(store, [i for i in lids if i not in reached], SECOND_WINDOW)
    reports = chat._reporters(_rows(store, CHAT_REPORTS, filters={"message_id": _in(sorted({int(r["id"]) for r in window}))}, limit=3000)) if window else {}
    by_league: dict[str, list[dict[str, Any]]] = {}
    for r in window:
        by_league.setdefault(str(r["league_id"]), []).append(r)
    now_seen: dict[str, tuple[dict[str, Any], str]] = {}
    unread: dict[str, int] = {}
    for league in leagues:
        lid = str(league["id"])
        state = states.get(lid) or {}
        if state.get("off"):
            continue
        blocked = mine_blocked if chat._is_commissioner(league, viewer) else all_blocked
        members = {str(m["user_id"]): m for m in seats.get(lid, [])}
        last = int(state.get("last_read_id") or 0)
        count = 0
        for r in by_league.get(lid, []):  # newest first
            who = str(r["user_id"])
            if r.get("deleted_at") or who in blocked or who in muted.get(lid, set()):
                continue
            voters = reports.get(int(r["id"]), set())
            if viewer in voters or chat.hidden_for_all(r, voters):
                continue
            if lid not in now_seen:
                now_seen[lid] = (r, chat._author_name(r, members.get(who), viewer, reported.get(lid, set())))
            if who != viewer and int(r["id"]) > last:
                count += 1
        unread[lid] = min(count, chat.UNREAD_MAX)
    names = usernames.lookup(store, viewer, sorted({str(r["user_id"]) for r, _ in now_seen.values() if str(r["user_id"]) != viewer})) if now_seen else {}
    rows = []
    for league in leagues:
        lid = str(league["id"])
        seen = now_seen.get(lid)
        line = None
        if seen:
            row, team = seen
            who = str(row["user_id"])
            text = " ".join(str(row["body"]).split())[:PREVIEW_CHARS]
            if who == viewer:
                line = {"text": f"You: {text}", "at": str(row["created_at"])}
            else:
                shown = names.get(who) if names.get(who) != usernames.HIDDEN else None
                line = {"text": f"{shown or team}: {text}", "at": str(row["created_at"])}
        rows.append(_row(league, line, unread.get(lid, 0)))
    rows.sort(key=lambda r: (str(r["at"]), r["league_id"]), reverse=True)
    return {"chats": rows, "unread": sum(r["unread"] for r in rows), "terms_needed": False}


def _row(league: Mapping[str, Any], line: Mapping[str, Any] | None, unread: int) -> dict[str, Any]:
    return {"league_id": str(league["id"]), "name": str(league.get("name") or ""), "last": line["text"] if line else None,
            "at": line["at"] if line else str(league.get("created_at") or ""), "unread": unread}


def chats(store: LeagueStore, viewer: str) -> dict[str, Any]:
    """The route's answer. A missing chat table only turns the tab off (``chat_on: false``); storage busy for a moment is passed on as a retry."""

    from modules.sim import friends

    reason = friends.gate(store, viewer, need_name=False)
    if reason:
        return friends.say(reason, chats=[], unread=0, chat_on=False)
    try:
        out = build(store, viewer)
    except SimStoreError as exc:
        if getattr(exc, "code", "") in BUSY_CODES:
            raise
        return friends.say(chats=[], unread=0, chat_on=False, terms_needed=False)
    return friends.say(chat_on=chat.enabled(), **out)


def unread_total(store: LeagueStore, viewer: str) -> int:
    """The number for the header badge. Zero with chat off, with a missing table, or for a person who may not chat."""

    if not chat.enabled():
        return 0
    try:
        return int(build(store, viewer)["unread"])
    except SimStoreError:
        return 0
