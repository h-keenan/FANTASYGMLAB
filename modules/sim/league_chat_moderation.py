"""Founders' tools for league chat (run on the server, via ``python -m modules.sim.league_moderation chat ...``).

    chat list                         a summary of the last day, then reported messages, undecided first
    chat keep <message id>            the message stays, and more reports no longer hide it
    chat remove <message id>          the message is deleted for everyone now
    chat mute <league id> <team id>   that team's manager can read but not write in that league
    chat unmute <league id> <team id>

``list`` shows message text (founders must read what was reported); nothing else prints text. Message ids are the numbers in the list.
"""

from __future__ import annotations

import os
import sys
from datetime import datetime, timedelta, timezone
from typing import Any

from modules.sim import league_chat as chat
from modules.sim.league_store import CHAT_MESSAGES, CHAT_MUTES, CHAT_REPORTS, EVENT_PAGE, LeagueStore, iso
from modules.sim.store import SimStoreError

USAGE = __doc__


def _chunks(ids: list[int], size: int = 100):
    for i in range(0, len(ids), size):
        yield ids[i:i + size]


def rows(store: LeagueStore) -> list[dict[str, Any]]:
    """One row per reported message: open (nobody decided, fewer than 3 reporters), hidden (3 or more), kept, or removed."""

    reports = chat._rows(store, CHAT_REPORTS, order="created_at.desc", limit=EVENT_PAGE)
    who = chat._reporters(reports)
    out = []
    ids = sorted(who)
    for part in _chunks(ids):
        for m in chat._rows(store, CHAT_MESSAGES, filters={"id": chat._in(part)}, limit=EVENT_PAGE):
            mine = [r for r in reports if int(r["message_id"]) == int(m["id"])]
            if m.get("deleted_at"):
                status = "removed"
            elif m.get("review") == "ok":
                status = "kept"
            else:
                status = "hidden" if chat.hidden_for_all(m, who[int(m["id"])]) else "open"
            out.append({"id": int(m["id"]), "league": str(m["league_id"]), "team": str(m.get("tid") or ""), "reports": len(who[int(m["id"])]),
                        "reasons": sorted({str(r["reason"]) for r in mine}), "status": status, "text": "" if m.get("deleted_at") else str(m["body"]),
                        "first": min(str(r["created_at"]) for r in mine)})
    return sorted(out, key=lambda r: (r["status"] in ("kept", "removed"), -r["reports"], r["first"]))


def summary(store: LeagueStore, now: datetime) -> dict[str, int]:
    since = iso(now - timedelta(days=1))
    sent = chat._rows(store, CHAT_MESSAGES, filters={"created_at": f"gte.{since}"}, limit=EVENT_PAGE * 5)
    reports = chat._rows(store, CHAT_REPORTS, filters={"created_at": f"gte.{since}"}, limit=EVENT_PAGE)
    return {"messages": len(sent), "reports": len(reports), "removed": sum(1 for m in sent if m.get("deleted_at") and m.get("deleted_by") != "self")}


def decide(store: LeagueStore, message_id: int, action: str, now: datetime) -> bool:
    found = chat._rows(store, CHAT_MESSAGES, filters={"id": message_id}, limit=1)
    if not found:
        return False
    values = {"review": "ok"} if action == "keep" else {"deleted_at": found[0].get("deleted_at") or iso(now), "deleted_by": found[0].get("deleted_by") or "founder", "review": "removed"}
    _, err = store.b.update(CHAT_MESSAGES, filters={"id": message_id}, values=values)
    if err:
        raise SimStoreError(err)
    return True


def set_mute(store: LeagueStore, league_id: str, tid: str, muted: bool, now: datetime) -> bool:
    member = next((m for m in store.members([league_id]).get(league_id, []) if str(m.get("tid") or "") == tid and m.get("status", "active") == "active"), None)
    if member is None:
        return False
    key = {"league_id": league_id, "user_id": str(member["user_id"])}
    if muted:
        chat._upsert(store, CHAT_MUTES, key, {"by_role": "founder", "by_user_id": None, "created_at": iso(now)})
    else:
        ok, err = store.b.delete(CHAT_MUTES, filters=key)
        if not ok:
            raise SimStoreError(err)
    return True


def main(argv: list[str], *, store: LeagueStore | None = None, out: Any = None, now: datetime | None = None) -> int:
    args, out = list(argv), out or sys.stdout
    moment = now or datetime.now(timezone.utc)
    shape = (args == ["list"] or (len(args) == 2 and args[0] in ("keep", "remove") and args[1].isdigit())
             or (len(args) == 3 and args[0] in ("mute", "unmute")))
    if not shape:
        print(USAGE, file=out)
        return 2
    try:
        if store is None:
            from modules.sim.league_worker import real_store

            store = real_store(os.environ)
        if args == ["list"]:
            day = summary(store, moment)
            print(f"Last 24 hours: {day['messages']} messages, {day['reports']} reports, {day['removed']} removed by moderation.", file=out)
            found = rows(store)
            for r in found:
                text = f"  {r['text']!r}" if r["text"] else ""
                print(f"message {r['id']}  {r['league']}  team {r['team']}  {r['reports']} reports ({', '.join(r['reasons'])})  {r['status']}{text}", file=out)
            if not found:
                print("No reported messages.", file=out)
            return 0
        if args[0] in ("keep", "remove"):
            ok = decide(store, int(args[1]), args[0], moment)
        else:
            ok = set_mute(store, args[1], args[2], args[0] == "mute", moment)
    except SimStoreError:
        print("The chat tables are not available.", file=out)
        return 1
    print("Done." if ok else "Not found.", file=out)
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
