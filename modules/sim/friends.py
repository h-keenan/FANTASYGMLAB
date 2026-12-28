"""Friends leagues: rules and storage on top of the sim lobby tables (``/v1/sim/friend-leagues*``).

A friends league is a ``sim_lobbies`` row with ``kind = 'friends'`` (docs/supabase_friend_leagues.sql). It is NOT started
with ``/lobbies/{code}/start`` and never locks: each member practises in their own copy of a shared-seed sim league
(``practice``), so friends can keep joining. The original sim-lobby routes cannot see these rows.

Everything is decided here on the server: membership, seats, bans, ages. Responses never carry user ids.
"""

from __future__ import annotations

import os
import threading
import time
import uuid
from datetime import date, datetime, timezone
from typing import Any, Mapping

from modules.community_shared_trades import _URL, contains_blocked_language
from modules.nfl_teams import NFL_TEAM_CODES
from modules.sim import lobby
from modules.sim.lobby import LOBBIES, MEMBERS
from modules.sim.store import CONFLICT, SimStoreError

ENV_FLAG = "FRIEND_LEAGUES_ENABLED"
ENV_ONE_FREE = "FRIEND_LEAGUE_ONE_FREE"  # founders have not decided: default off keeps today's Pro rule
_ON = {"1", "true", "yes", "on"}

REMOVED = "sim_lobby_removed"
AGE_CHECKS = "age_checks"
REPORTS = "league_reports"
BLOCKS = "league_blocks"
LEARN = "learn_progress"

SEASON = 2027
SPORTS = ("football",)
RULES = ("simple", "custom")
LESSON_KEYS = ("lineup", "points", "waivers", "trades", "week")
REPORT_REASONS = ("rude", "harassment", "spam", "other")
REPORT_TARGETS = ("league_name", "team_name", "member")
REPORTS_PER_HOUR = 10
MIN_AGE = 13
HOST_FIRST_NAME_MAX = 20
PRACTICE_CLAIM_STALE_SECONDS = 120
BLOCKED_NAME = "Blocked member"

UNAVAILABLE = "friend_leagues_unavailable"


def enabled(environ: Mapping[str, str] | None = None) -> bool:
    return (environ if environ is not None else os.environ).get(ENV_FLAG, "").strip().lower() in _ON


def one_free_enabled(environ: Mapping[str, str] | None = None) -> bool:
    return (environ if environ is not None else os.environ).get(ENV_ONE_FREE, "").strip().lower() in _ON


class NameNotAllowed(ValueError):
    def __init__(self, field: str) -> None:
        super().__init__(field)
        self.field = field


def clean_name(value: Any, limit: int, field: str, default: str = "") -> str:
    """Whitespace-folded name, run through the community cleaner's rules (blocked language, links, emails) over the
    WHOLE text. ValueError for a bad shape or length; NameNotAllowed for rude or link-bearing text."""

    if value is not None and not isinstance(value, str):
        raise ValueError(f"{field} must be text.")
    text = lobby.clean_text(value, limit + 1)
    if len(text) > limit:
        raise ValueError(f"{field} must be at most {limit} characters.")
    if not text:
        return default
    if _URL.search(text) or "@" in text or contains_blocked_language(text):
        raise NameNotAllowed(field)
    return text


def first_name(value: Any) -> str:
    """A host's first name for the public preview: first word, filtered, short. Anything doubtful becomes ''."""

    try:
        word = (lobby.clean_text(value, 60).split() or [""])[0][:HOST_FIRST_NAME_MAX]
        return clean_name(word, HOST_FIRST_NAME_MAX, "display_name")
    except (ValueError, NameNotAllowed):
        return ""


def clean_fav_team(value: Any) -> str | None:
    if value in (None, ""):
        return None
    code = str(value).strip().upper()
    if code not in NFL_TEAM_CODES:
        raise ValueError("fav_team must be an NFL team code.")
    return code


def age_result(birth_month: Any, birth_year: Any, today: date | None = None) -> str:
    """'13_plus' or 'under_13' from month and year alone. Conservative: only counts as 13 once the whole month of the
    13th birthday has passed, since the day is never asked. ValueError for an impossible date."""

    today = today or datetime.now(timezone.utc).date()
    for v in (birth_month, birth_year):
        if isinstance(v, bool) or not isinstance(v, int):
            raise ValueError("birth_month and birth_year must be whole numbers.")
    if not 1 <= birth_month <= 12 or not 1900 <= birth_year <= today.year:
        raise ValueError("Enter a real birth month and year.")
    months = (today.year * 12 + today.month) - (birth_year * 12 + birth_month)
    if months < 0:
        raise ValueError("Enter a real birth month and year.")
    return "13_plus" if months > MIN_AGE * 12 else "under_13"


class FriendStore:
    def __init__(self, store: lobby.LobbyStore) -> None:
        self.s = store
        self.b = store.b

    def _rows(self, table: str, **kw: Any) -> list[dict[str, Any]]:
        return self.s._rows(table, **kw)

    # ---------------------------------------------------------------- age
    def age(self, user_id: str) -> str | None:
        rows = self._rows(AGE_CHECKS, filters={"user_id": user_id}, limit=1)
        return rows[0]["result"] if rows else None

    def record_age(self, user_id: str, result: str) -> str:
        """Store only the result. under_13 is sticky: a later try can only move an account toward under_13."""

        current = self.age(user_id)
        if current == "under_13" or current == result:
            return "under_13" if current == "under_13" else result
        now = datetime.now(timezone.utc).isoformat()
        if current is None:
            ok, err = self.b.insert(AGE_CHECKS, {"user_id": user_id, "result": result, "checked_at": now})
            if ok:
                return result
            if err != CONFLICT:
                raise SimStoreError(err)
            return self.record_age(user_id, result)
        _, err = self.b.update(AGE_CHECKS, filters={"user_id": user_id}, values={"result": result, "checked_at": now})
        if err:
            raise SimStoreError(err)
        return result

    # ------------------------------------------------------------ leagues
    def create(self, host_id: str, *, name: str, teams: int, rules: str, team_name: str, fav_team: str | None,
               host_first_name: str, practice_seed: int) -> dict[str, Any]:
        for _ in range(8):
            row = {"id": str(uuid.uuid4()), "code": lobby.new_code(), "host_user_id": host_id, "name": name,
                   "visibility": "invite", "week_hours": lobby.DEFAULT_WEEK_HOURS, "teams": teams,
                   "created_at": datetime.now(timezone.utc).isoformat(), "kind": "friends", "sport": "football",
                   "season": SEASON, "rules": rules, "practice_seed": practice_seed,
                   "host_first_name": host_first_name or None}
            ok, err = self.b.insert(LOBBIES, row)
            if ok:
                try:
                    status, _seat = self.claim_seat(row["id"], host_id, team_name, fav_team, teams)
                    if status != "ok":
                        raise SimStoreError("Could not seat the commissioner.")
                except SimStoreError:
                    self.b.delete(MEMBERS, filters={"lobby_id": row["id"]})
                    self.b.delete(LOBBIES, filters={"id": row["id"]})
                    raise
                return row
            if err != CONFLICT:
                raise SimStoreError(err)
        raise SimStoreError("Could not allocate a league code.")

    def by_code(self, code: str) -> dict[str, Any] | None:
        return self.s.by_code(code, friends=True) if code else None

    def members(self, lobby_id: str) -> list[dict[str, Any]]:
        rows = self.s.members([lobby_id])[lobby_id]
        return sorted(rows, key=lambda m: int(m.get("seat") or 0))

    def mine(self, user_id: str) -> list[dict[str, Any]]:
        rows = self.s.by_ids([str(m["lobby_id"]) for m in self.s.memberships(user_id)])
        return [r for r in rows if r.get("kind") == "friends"]

    def hosted(self, user_id: str) -> int:
        return self.s.hosted_count(user_id, friends=True)

    def is_removed(self, lobby_id: str, user_id: str) -> bool:
        return bool(self._rows(REMOVED, filters={"lobby_id": lobby_id, "user_id": user_id}, limit=1))

    def claim_seat(self, lobby_id: str, user_id: str, team_name: str, fav_team: str | None, teams: int) -> tuple[str, int]:
        """Take the lowest free seat. The unique (lobby_id, seat) index picks exactly one winner when two people go
        for the same seat; the loser re-reads and tries the next free one. -> ('ok'|'already'|'full'|'team_name_taken', seat)"""

        for _ in range(teams + 2):
            members = self.s.members([lobby_id])[lobby_id]
            if any(str(m["user_id"]) == user_id for m in members):
                return "already", 0
            taken = {int(m["seat"]) for m in members if m.get("seat") is not None}
            free = [n for n in range(1, teams + 1) if n not in taken]
            if not free:
                return "full", 0
            name = team_name or f"Team {free[0]}"
            key = name.casefold()
            if any(m.get("team_key") == key for m in members):
                return "team_name_taken", 0
            ok, err = self.b.insert(MEMBERS, {"lobby_id": lobby_id, "user_id": user_id, "team_name": name,
                                              "team_key": key, "seat": free[0], "fav_team": fav_team,
                                              "joined_at": datetime.now(timezone.utc).isoformat()})
            if ok:
                return "ok", free[0]
            if err != CONFLICT:
                raise SimStoreError(err)
        return "full", 0

    def remove_banned(self, lobby_id: str, user_id: str) -> None:
        ok, err = self.b.insert(REMOVED, {"lobby_id": lobby_id, "user_id": user_id,
                                          "removed_at": datetime.now(timezone.utc).isoformat()})
        if not ok and err != CONFLICT:
            raise SimStoreError(err)
        self.s.remove_member(lobby_id, user_id)

    def set_fav(self, lobby_id: str, user_id: str, fav: str | None) -> None:
        _, err = self.b.update(MEMBERS, filters={"lobby_id": lobby_id, "user_id": user_id}, values={"fav_team": fav})
        if err:
            raise SimStoreError(err)

    # ------------------------------------------------------------- safety
    def blocked_by(self, user_id: str) -> set[str]:
        return {str(r["blocked_id"]) for r in self._rows(BLOCKS, filters={"blocker_id": user_id})}

    def block(self, blocker: str, blocked: str) -> None:
        ok, err = self.b.insert(BLOCKS, {"blocker_id": blocker, "blocked_id": blocked,
                                         "created_at": datetime.now(timezone.utc).isoformat()})
        if not ok and err != CONFLICT:
            raise SimStoreError(err)

    def unblock(self, blocker: str, blocked: str) -> None:
        ok, err = self.b.delete(BLOCKS, filters={"blocker_id": blocker, "blocked_id": blocked})
        if not ok:
            raise SimStoreError(err)

    def recent_reports(self, reporter: str, now: float | None = None) -> int:
        cutoff = (now if now is not None else time.time()) - 3600
        n = 0
        for r in self._rows(REPORTS, filters={"reporter_id": reporter}):
            try:
                if datetime.fromisoformat(str(r["created_at"])).timestamp() >= cutoff:
                    n += 1
            except (ValueError, KeyError):
                n += 1  # an unreadable timestamp counts against the cap rather than around it
        return n

    def add_report(self, row: Mapping[str, Any]) -> None:
        ok, err = self.b.insert(REPORTS, dict(row))
        if not ok:
            raise SimStoreError(err)

    # ------------------------------------------------------------ lessons
    def lessons_done(self, user_id: str) -> list[str]:
        done = {r["lesson_key"] for r in self._rows(LEARN, filters={"user_id": user_id})}
        return [k for k in LESSON_KEYS if k in done]

    def mark_lesson(self, user_id: str, key: str) -> None:
        ok, err = self.b.insert(LEARN, {"user_id": user_id, "lesson_key": key,
                                        "done_at": datetime.now(timezone.utc).isoformat()})
        if not ok and err != CONFLICT:
            raise SimStoreError(err)

    # ----------------------------------------------------------- practice
    def claim_practice(self, lobby_id: str, user_id: str, stale_after: float = PRACTICE_CLAIM_STALE_SECONDS) -> bool:
        """Compare-and-set so two devices (or two workers) cannot both build a practice copy. A claim that never
        finished (crash) can be taken over once it is older than ``stale_after`` seconds."""

        member = next((m for m in self.s.members([lobby_id])[lobby_id] if str(m["user_id"]) == user_id), None)
        if member is None or member.get("practice_game_id"):
            return False
        now = datetime.now(timezone.utc)
        old = member.get("practice_started_at")
        if old:
            try:
                if (now - datetime.fromisoformat(str(old))).total_seconds() < stale_after:
                    return False
            except ValueError:
                return False
        # Compare-and-set on a random token (a timestamp would not survive a PostgREST round trip as a filter).
        filt = {"lobby_id": lobby_id, "user_id": user_id, "practice_claim": str(member.get("practice_claim") or "is.null")}
        rows, err = self.b.update(MEMBERS, filters=filt, values={"practice_started_at": now.isoformat(),
                                                                 "practice_claim": uuid.uuid4().hex})
        if err:
            raise SimStoreError(err)
        return bool(rows)

    def finish_practice(self, lobby_id: str, user_id: str, game_id: str | None) -> None:
        values = {"practice_game_id": game_id} if game_id else {"practice_started_at": None, "practice_claim": None}
        _, err = self.b.update(MEMBERS, filters={"lobby_id": lobby_id, "user_id": user_id}, values=values)
        if err:
            raise SimStoreError(err)


def member_view(row: Mapping[str, Any], members: list[dict[str, Any]], viewer: str, blocked: set[str]) -> dict[str, Any]:
    """What a member of the league sees. No user ids anywhere; blocked members' names are hidden from the blocker."""

    teams, host = int(row["teams"]), str(row["host_user_id"])
    mine = next((m for m in members if str(m["user_id"]) == viewer), None)
    return {
        "code": row["code"], "name": row["name"], "sport": row.get("sport") or "football", "season": row.get("season"),
        "rules": row.get("rules") or "simple", "teams": teams, "seats_filled": len(members),
        "seats_open": max(0, teams - len(members)), "ai_seats": max(0, teams - len(members)),
        "is_commissioner": host == viewer, "your_seat": int(mine["seat"]) if mine else None,
        "practice": {"done": bool(mine and mine.get("practice_game_id")),
                     "game_id": mine.get("practice_game_id") if mine else None},
        "members": [{
            "seat": int(m["seat"]), "is_you": str(m["user_id"]) == viewer, "is_commissioner": str(m["user_id"]) == host,
            "blocked": str(m["user_id"]) in blocked,
            "team_name": BLOCKED_NAME if str(m["user_id"]) in blocked else m["team_name"],
            "fav_team": m.get("fav_team"), "practice_done": bool(m.get("practice_game_id")),
        } for m in members],
        "created_at": row.get("created_at"),
    }


def preview_view(row: Mapping[str, Any], seats_filled: int) -> dict[str, Any]:
    """The logged-out preview: exactly these four facts, nothing about who is inside."""

    return {"league_name": row["name"], "host_first_name": row.get("host_first_name") or "",
            "seats_filled": seats_filled, "seats_total": int(row["teams"])}


class InProcessLimiter:
    """Fixed-window per-key counter used when the service does not hand in its shared (Redis) limiter."""

    def __init__(self) -> None:
        self._hits: dict[str, tuple[float, int]] = {}
        self._lock = threading.Lock()

    def hit(self, key: str, limit: int, window: int) -> tuple[bool, float]:
        now = time.time()
        start = (now // window) * window
        with self._lock:
            if len(self._hits) > 5000:
                self._hits = {k: v for k, v in self._hits.items() if v[0] == start}
            began, count = self._hits.get(key, (start, 0))
            if began != start:
                began, count = start, 0
            count += 1
            self._hits[key] = (began, count)
        return (count <= limit, max(0.0, window - (now - start)) if count > limit else 0.0)
