"""The one rule for whether a person's public name is shown to a viewer, across leagues and Daily Seasons.

A name is a (person, name) pair. It reads as the neutral label ``Hidden name`` to everyone but its owner when ANY of these holds:

* a league member row or a daily attempt row for that person and name is ``name_review == 'hidden'`` (enough people reported it, or a
  founder hid it), so a name hidden in one place is hidden in the other;
* the name no longer passes the name filter;
* THIS viewer reported that person and name, in a league or on a daily board (per-reporter hiding, in both directions).

Used by the ranks leaderboard and profile (``league_results``) and the daily boards (``daily_play``): one rule, no second copy.
Storage that is not set up yet reads as "nothing flagged", never an error.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from modules.sim.names import name_allowed
from modules.sim.store import SimStoreError

HIDDEN_NAME = "Hidden name"


@dataclass
class NameFlags:
    hidden: set[tuple[str, str]] = field(default_factory=set)  # (user_id, name) hidden for everyone
    reported: set[tuple[str, str]] = field(default_factory=set)  # (user_id, name) this viewer reported

    def shown(self, viewer: str, user_id: str, name: str) -> tuple[str, bool]:
        """(what the viewer reads, whether it was replaced). Your own name is always yours."""

        if user_id == viewer:
            return name, False
        if (user_id, name) in self.hidden or (user_id, name) in self.reported or not name_allowed(name):
            return HIDDEN_NAME, True
        return name, False


def load_flags(league_store: Any, viewer: str) -> NameFlags:
    from modules.sim.daily_store import DailyStore

    flags = NameFlags()
    try:
        flags.hidden |= {(str(m["user_id"]), str(m["team_name"])) for m in league_store.hidden_members()}
        mine = league_store.reports(reporter_id=viewer)
        members = league_store.members_of(sorted({str(r["league_id"]) for r in mine}))
        for r in mine:
            owner = next((m for m in members.get(str(r["league_id"]), []) if str(m.get("tid")) == str(r["tid"])), None)
            if owner is not None:
                flags.reported.add((str(owner["user_id"]), str(r["team_name"])))
    except SimStoreError:
        pass
    daily = DailyStore(league_store.b)
    try:
        flags.hidden |= {(str(a["user_id"]), str(a["team_name"])) for a in daily.hidden_attempts()}
        flags.reported |= {(str(r["user_id"]), str(r["team_name"])) for r in daily.reports(reporter_id=viewer)}
    except SimStoreError:
        pass
    return flags
