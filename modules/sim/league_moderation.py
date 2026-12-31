"""Look at reported team names in shared leagues (run on the server, needs the same environment as the league timer).

    python -m modules.sim.league_moderation list
    python -m modules.sim.league_moderation hide <league id> <team id>
    python -m modules.sim.league_moderation keep <league id> <team id>

    python -m modules.sim.league_moderation username list
    python -m modules.sim.league_moderation username hide <name>
    python -m modules.sim.league_moderation username keep <name>
    python -m modules.sim.league_moderation chat list|keep <message id>|remove <message id>|mute <league id> <team id>|unmute <league id> <team id>

``chat`` is for league chat messages (modules/sim/league_chat_moderation.py): a summary of the last day, then reported messages.

Usernames work the same way: ``hide`` shows the name as "Player" to everybody and the owner must pick another (outside the 30 day limit);
``keep`` puts it back and later reports no longer hide it.

Daily Season names are listed too, as league ``daily:<day>`` and team ``<public id>``; hide and keep take those two values the same way.

``hide`` replaces the name for everyone; ``keep`` puts it back and further reports no longer hide it.
"""

from __future__ import annotations

import os
import sys
from collections import Counter
from typing import Any

from modules.sim import daily_play
from modules.sim.daily_store import DailyStore
from modules.sim.league_store import LeagueStore
from modules.sim.league_worker import real_store
from modules.sim.store import SimStoreError

REVIEW = {"hide": "hidden", "keep": "ok"}


def rows(store: LeagueStore) -> list[dict[str, Any]]:
    """One row per reported team, the ones nobody has decided on first, then the most reported."""

    found = store.reports()
    members = store.members(sorted({str(r["league_id"]) for r in found}))
    out = []
    for (lid, tid), count in Counter((str(r["league_id"]), str(r["tid"])) for r in found).items():
        mine = [r for r in found if (str(r["league_id"]), str(r["tid"])) == (lid, tid)]
        review = next((str(m.get("name_review") or "none") for m in members.get(lid, []) if str(m.get("tid")) == tid), "left")
        out.append({"league": lid, "team": tid, "name": mine[0]["team_name"], "reports": count, "status": review,
                    "reasons": sorted({str(r["reason"]) for r in mine}), "first": min(str(r["created_at"]) for r in mine)})
    try:
        out.extend(daily_play.moderation_rows(DailyStore(store.b)))
    except SimStoreError:
        pass  # the daily tables are not set up: only league names to look at
    return sorted(out, key=lambda r: (r["status"] == "ok", -r["reports"], r["first"]))


def decide(store: LeagueStore, league_id: str, tid: str, action: str) -> bool:
    if league_id.startswith("daily:"):
        return daily_play.decide_name(DailyStore(store.b), league_id[len("daily:"):], tid, REVIEW[action])
    member = next((m for m in store.members([league_id])[league_id] if str(m.get("tid")) == tid), None)
    if member is None:
        return False
    store.set_member(league_id, str(member["user_id"]), {"name_review": REVIEW[action]})
    return True


def main(argv: list[str] | None = None, *, store: LeagueStore | None = None, out: Any = None) -> int:
    args, out = list(sys.argv[1:] if argv is None else argv), out or sys.stdout
    if args[:1] == ["username"]:  # usernames: ``username list|hide <name>|keep <name>`` (modules/sim/usernames.py)
        from datetime import datetime, timezone

        from modules.sim import usernames

        try:
            return usernames.cli(args[1:], store or real_store(os.environ), out, datetime.now(timezone.utc))
        except SimStoreError:
            print("The league tables are not available.", file=out)
            return 1
    if args[:1] == ["chat"]:
        from modules.sim import league_chat_moderation

        return league_chat_moderation.main(args[1:], store=store, out=out)
    if not (args == ["list"] or (len(args) == 3 and args[0] in REVIEW)):
        print(__doc__, file=out)
        return 2
    try:
        league_store = store or real_store(os.environ)
        if args == ["list"]:
            found = rows(league_store)
            for r in found:
                print(f"{r['league']}  team {r['team']}  {r['name']!r}  {r['reports']} reports ({', '.join(r['reasons'])})  {r['status']}", file=out)
            if not found:
                print("No reported names.", file=out)
            return 0
        ok = decide(league_store, args[1], args[2], args[0])
    except SimStoreError:
        print("The league tables are not available.", file=out)
        return 1
    print("Done." if ok else "No such team.", file=out)
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
