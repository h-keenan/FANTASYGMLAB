"""Fantasy Sim friend lobbies: invite-code and public lobbies (``/v1/sim/lobbies*``).

The smallest slice of the multiplayer league plan (docs/audits/2026-11-public-sim-leagues.md): create a lobby,
share its six-letter code, let people take a seat, list the public ones. Starting is ``POST /lobbies/{code}/start``: it locks
the lobby, fixes one seed and gives every member their own save of that league (AI GMs hold the empty seats).

A lobby is read by people who do not own it, so unlike the per-user ``sim_*`` tables this store talks to a
``LobbyBackend`` that is not scoped to one user: the service role in production, an in-memory twin in tests.
Every authorisation decision is made in this module, never left to the client.
"""

from __future__ import annotations

import copy
import secrets
import threading
import uuid
from datetime import datetime, timezone
from typing import Any, Mapping, Protocol

from modules.sim.game_types import MAX_GAMES_PRO, TEAM_COUNTS
from modules.sim.names import free_variant, name_key
from modules.sim.store import CONFLICT, SimStoreError

LOBBIES = "sim_lobbies"
MEMBERS = "sim_lobby_members"

WEEK_HOURS = (24, 48, 72)
DEFAULT_WEEK_HOURS = 48
DEFAULT_TEAMS = 12
SEASON_WEEKS = 17  # 14 regular weeks plus 3 playoff rounds, the length the sim plays
VISIBILITIES = ("invite", "public")
NAME_MAX = 30
TEAM_NAME_MAX = 40
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O or 1/I
CODE_LENGTH = 6
MAX_HOSTED_FREE = 1
MAX_HOSTED_PRO = MAX_GAMES_PRO
PUBLIC_LIST_LIMIT = 50


def hosting_limit(pro: bool) -> int:
    return MAX_HOSTED_PRO if pro else MAX_HOSTED_FREE

MIN_START_MEMBERS = 2

WEEK_LABELS = {24: "Fast", 48: "Standard", 72: "Slow"}

UPSELL_HOST = {
    "title": "Creating a league needs Pro",
    "body": "Joining is free. You get 1 free sim season to try it, then Pro to keep creating leagues.",
}


def limit_message(pro: bool) -> str:
    """Why creating is blocked at the limit and what the person can do (each thing here works: a finished league stops counting, the
    Commissioner role can be handed on, a league that has not started can be deleted)."""

    if pro:
        return (f"You run {MAX_HOSTED_PRO} leagues right now, the most Pro allows at once. A league stops counting when its season ends. "
                "You can also hand the Commissioner role to someone in a league, or delete a league that has not started.")
    return ("A Free account runs one league. Delete the one you have if it has not started, or get Pro to run up to "
            f"{MAX_HOSTED_PRO} at once.")


class LobbyBackend(Protocol):
    def select(self, table: str, *, filters: Mapping[str, str] | None = None, order: str = "",
               limit: int = 0) -> tuple[list[dict[str, Any]], str]: ...

    def insert(self, table: str, row: Mapping[str, Any]) -> tuple[bool, str]: ...

    def delete(self, table: str, *, filters: Mapping[str, str]) -> tuple[bool, str]: ...

    def update(self, table: str, *, filters: Mapping[str, str], values: Mapping[str, Any]) -> tuple[list[dict[str, Any]], str]:
        """Set ``values`` on the matching rows and return the rows that changed (empty when none matched)."""
        ...


def _match(row_value: Any, expr: str) -> bool:
    if expr == "is.null":
        return row_value is None
    if expr.startswith("in.(") and expr.endswith(")"):
        return str(row_value) in {p for p in expr[4:-1].split(",") if p}
    return str(row_value) == str(expr)


class InMemoryLobbyBackend:
    """Test/dev backend with the same contract as the service-role one."""

    seats_enforced = True  # the database's seat rule (docs/supabase_sim_lobby_seats.sql); False = a database where it is not run yet

    def __init__(self, *, fail: bool = False) -> None:
        self.tables: dict[str, list[dict[str, Any]]] = {}
        self.fail = fail
        self._lock = threading.RLock()

    _KEYS = {LOBBIES: ("id",), MEMBERS: ("lobby_id", "user_id"), "sim_lobby_removed": ("lobby_id", "user_id"), "sim_age_checks": ("user_id",)}
    _UNIQUE = {LOBBIES: ("code",), MEMBERS: ("seat_key",)}  # a seat is held once; rows with no seat (every lobby but a real league's) never clash
    _DEFAULTS = {LOBBIES: {"settings_rev": 0}}  # a column default, so a row written before the column existed still answers it

    def _hits(self, table, filters):
        defaults = self._DEFAULTS.get(table, {})
        return [r for r in self.tables.get(table, []) if all(_match(r.get(k, defaults.get(k)), v) for k, v in (filters or {}).items())]

    def select(self, table, *, filters=None, order="", limit=0):
        with self._lock:
            if self.fail:
                return [], "Supabase tables are not set up yet."
            rows = self._hits(table, filters)
            if order:
                name, _, direction = order.partition(".")
                rows.sort(key=lambda r: str(r.get(name)), reverse=direction == "desc")
            if limit:
                rows = rows[:limit]
            return copy.deepcopy(rows), ""

    def insert(self, table, row):
        with self._lock:
            if self.fail:
                return False, "Supabase tables are not set up yet."
            rows = self.tables.setdefault(table, [])
            if table == MEMBERS and any(  # the twin of the trigger in docs/supabase_sim_lobby.sql: a shared lobby's seats freeze at the start
                    r["id"] == row.get("lobby_id") and r.get("started_at") and r.get("engine") == "shared" for r in self.tables.get(LOBBIES, [])):
                return False, "lobby_started"
            if table == MEMBERS and self.seats_enforced and any(
                    r["id"] == row.get("lobby_id") and r.get("teams") and sum(m["lobby_id"] == r["id"] for m in rows) >= int(r["teams"]) for r in self.tables.get(LOBBIES, [])):
                return False, "lobby_full"
            for keys in (self._KEYS.get(table, ()), self._UNIQUE.get(table, ())):
                if keys and all(row.get(k) is not None for k in keys) and any(all(r.get(k) == row.get(k) for k in keys) for r in rows):
                    return False, CONFLICT
            rows.append(copy.deepcopy(dict(row)))
            return True, ""

    def update(self, table, *, filters, values):
        with self._lock:
            if self.fail:
                return [], "Supabase tables are not set up yet."
            hit = self._hits(table, filters)
            for r in hit:
                r.update(copy.deepcopy(dict(values)))
            return copy.deepcopy(hit), ""

    def delete(self, table, *, filters):
        with self._lock:
            if self.fail:
                return False, "Supabase tables are not set up yet."
            self.tables[table] = [
                r for r in self.tables.get(table, []) if not all(_match(r.get(k), v) for k, v in filters.items())
            ]
            return True, ""


def clean_text(value: Any, limit: int) -> str:
    return " ".join(str(value or "").split())[:limit]


def season_days(week_hours: int) -> int:
    return round(SEASON_WEEKS * week_hours / 24)


def new_code(length: int = CODE_LENGTH) -> str:
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(length))


def normalize_code(raw: Any, length: int = CODE_LENGTH) -> str:
    code = "".join(ch for ch in str(raw or "").upper() if ch.isalnum())
    if len(code) != length or any(ch not in CODE_ALPHABET for ch in code):
        return ""
    return code


def seated(members: list[dict[str, Any]], teams: int) -> list[dict[str, Any]]:
    """The members who hold a seat: the first ``teams`` to join (a tie goes by user id). Everybody who joins at the same moment works out the
    same list, so exactly the free seats fill and only the people after them step back."""

    return sorted(members, key=lambda m: (str(m.get("joined_at") or ""), str(m["user_id"])))[:teams]


def name_for(kept: list[dict[str, Any]], user_id: str, fallback: str) -> str:
    """The team name this member ends up with: their own when no earlier member has it, else the next free "``fallback`` 2". Worked out for
    everybody in joining order, so people who picked the same name at the same moment each get a different one."""

    used = {name_key(m["team_name"]) for m in kept}
    held: set[str] = set()
    for m in kept:
        name, key = str(m["team_name"]), name_key(m["team_name"])
        if key in held:
            name = free_variant(fallback, used, TEAM_NAME_MAX)
            used.add(name_key(name))
        held.add(name_key(name))
        if str(m["user_id"]) == user_id:
            return name
    return ""


class LobbyStore:
    def __init__(self, backend: LobbyBackend) -> None:
        self.b = backend

    def _rows(self, table: str, **kw: Any) -> list[dict[str, Any]]:
        rows, err = self.b.select(table, **kw)
        if err:
            raise SimStoreError(err)
        return rows

    def by_code(self, code: str) -> dict[str, Any] | None:
        rows = self._rows(LOBBIES, filters={"code": code}, limit=1)
        return rows[0] if rows else None

    def members(self, lobby_ids: list[str]) -> dict[str, list[dict[str, Any]]]:
        out: dict[str, list[dict[str, Any]]] = {i: [] for i in lobby_ids}
        if not lobby_ids:
            return out
        for row in self._rows(MEMBERS, filters={"lobby_id": f"in.({','.join(lobby_ids)})"}, order="joined_at.asc"):
            out.setdefault(str(row["lobby_id"]), []).append(row)
        return out

    def hosted_count(self, user_id: str) -> int:
        """Every lobby row this person ever made. It is the Free rule (one league, for good); Pro's limit is ``running_hosted``."""

        return len(self._rows(LOBBIES, filters={"host_user_id": user_id}))

    def running_hosted(self, user_id: str, leagues: Any = None) -> list[tuple[str, str]]:
        """The leagues this person runs NOW, as ``(created_at, id)`` oldest first: a lobby still waiting, a league drafting or in season.
        A finished league is not counted, and neither is one the commissioner role has passed to somebody else. ``leagues`` is the league
        store; without it a started lobby cannot be told apart from a finished one, so it counts (the old answer)."""

        out: dict[str, str] = {}
        for row in self._rows(LOBBIES, filters={"host_user_id": user_id}):
            lid = str(row["id"])
            if not row.get("started_at") or leagues is None or row.get("engine") != "shared":
                out[lid] = str(row.get("created_at") or "")
                continue
            league = leagues.get(lid)
            if league is None:  # started a moment ago and the league row is not written yet
                out[lid] = str(row.get("created_at") or "")
            elif str(league.get("host_user_id") or "") == user_id and league.get("status") in ("open", "playing"):
                out[lid] = str(league.get("created_at") or row.get("created_at") or "")
        if leagues is not None:  # a league handed to this person (the lobby row still names the first commissioner)
            for league in leagues.running_hosted(user_id):
                out.setdefault(str(league["id"]), str(league.get("created_at") or ""))
        return sorted(((at, lid) for lid, at in out.items()))

    def hosting_slots(self, user_id: str, pro: bool, leagues: Any = None) -> list[tuple[str, str]]:
        """What counts against the hosting limit: Free keeps its rule (every league ever made), Pro counts the ones running now."""

        if pro:
            return self.running_hosted(user_id, leagues)
        return sorted((str(r.get("created_at") or ""), str(r["id"])) for r in self._rows(LOBBIES, filters={"host_user_id": user_id}))

    def hosting_left(self, user_id: str, pro: bool, leagues: Any = None) -> int:
        return max(0, hosting_limit(pro) - len(self.hosting_slots(user_id, pro, leagues)))

    def lost_hosting_race(self, lobby_id: str, user_id: str, pro: bool, leagues: Any = None) -> bool:
        """After a create: True when this new lobby is not among the first ``limit`` the person has, so a second create that landed at the
        same moment (both passed the count before either wrote) is the one that gives way. Both see the same oldest-first order, so exactly
        the later one loses. The caller then deletes its row."""

        slots = self.hosting_slots(user_id, pro, leagues)
        return lobby_id not in [lid for _, lid in slots[:hosting_limit(pro)]]

    def create(self, host_id: str, *, name: str, visibility: str, week_hours: int, teams: int, team_name: str,
               settings: Mapping[str, Any] | None = None, rules: Mapping[str, Any] | None = None) -> dict[str, Any]:
        for _ in range(8):
            row = {"id": str(uuid.uuid4()), "code": new_code(), "host_user_id": host_id, "name": name,
                   "visibility": visibility, "week_hours": week_hours, "teams": teams,
                   "created_at": datetime.now(timezone.utc).isoformat()}
            if settings is not None:  # the host's league settings (friend_league.py); absent on every lobby made without them
                row["settings"] = dict(settings)
                row["settings_rev"] = 0
            if rules:  # the draft choice sent with the create call (friend_league.parse_create_draft); absent on every lobby that made none
                row["rules"] = dict(rules)
            ok, err = self.b.insert(LOBBIES, row)
            if ok:
                self.add_member(row["id"], host_id, team_name)
                return row
            if err != CONFLICT:
                raise SimStoreError(err)
        raise SimStoreError("Could not allocate a lobby code.")

    def add_member(self, lobby_id: str, user_id: str, team_name: str) -> None:
        ok, err = self.b.insert(MEMBERS, {"lobby_id": lobby_id, "user_id": user_id, "team_name": team_name,
                                          "joined_at": datetime.now(timezone.utc).isoformat()})
        if not ok:
            raise SimStoreError(err)

    def set_member_name(self, lobby_id: str, user_id: str, team_name: str) -> None:
        _, err = self.b.update(MEMBERS, filters={"lobby_id": lobby_id, "user_id": user_id}, values={"team_name": team_name})
        if err:
            raise SimStoreError(err)

    def remove_member(self, lobby_id: str, user_id: str) -> None:
        ok, err = self.b.delete(MEMBERS, filters={"lobby_id": lobby_id, "user_id": user_id})
        if not ok:
            raise SimStoreError(err)

    def delete_lobby(self, lobby_id: str) -> None:
        self.b.delete(MEMBERS, filters={"lobby_id": lobby_id})
        ok, err = self.b.delete(LOBBIES, filters={"id": lobby_id})
        if not ok:
            raise SimStoreError(err)

    def claim_start(self, lobby_id: str, seed: int, engine: str | None = None, at: datetime | None = None) -> bool:
        """Lock the lobby and fix the league's seed. True only for the one caller that flips it, so a double tap
        (or two hosts' devices) can never start the league twice. ``engine`` ("shared") is written in the same flip; ``at`` is the moment
        it started (the league's own clock), the wall clock when not given."""

        rows, err = self.b.update(LOBBIES, filters={"id": lobby_id, "started_at": "is.null"},
                                  values={"started_at": (at or datetime.now(timezone.utc)).isoformat(), "seed": seed,
                                          **({"engine": engine} if engine else {})})
        if err:
            raise SimStoreError(err)
        return bool(rows)

    def by_id(self, lobby_id: str) -> dict[str, Any] | None:
        rows = self._rows(LOBBIES, filters={"id": lobby_id}, limit=1)
        return rows[0] if rows else None

    def update_settings(self, lobby_id: str, expected_rev: int, values: Mapping[str, Any]) -> bool:
        """Change the host's settings of a lobby that has not started, only if nobody changed them since ``expected_rev`` was read.
        The ``started_at`` and revision conditions are in the one update, so an edit can never land after the start."""

        rows, err = self.b.update(LOBBIES, filters={"id": lobby_id, "started_at": "is.null", "settings_rev": str(expected_rev)},
                                  values={**values, "settings_rev": expected_rev + 1})
        if err:
            raise SimStoreError(err)
        return bool(rows)

    def without_host(self) -> list[dict[str, Any]]:
        """Lobbies whose commissioner's account was deleted. Only exists once docs/supabase_sim_host_deleted.sql is run (before it a deleted
        host takes the lobby row with them), so on a database without it this is simply empty."""

        return self._rows(LOBBIES, filters={"host_user_id": "is.null"})

    def set_host(self, lobby_id: str, user_id: str, *, was: str | None = None) -> bool:
        """Name the lobby's commissioner, only if it still has the commissioner ``was`` (None = none); True when this call changed it."""

        rows, err = self.b.update(LOBBIES, filters={"id": lobby_id, "host_user_id": was if was else "is.null"}, values={"host_user_id": user_id})
        if err:
            raise SimStoreError(err)
        return bool(rows)

    def set_league(self, lobby_id: str, league_id: str) -> None:
        _, err = self.b.update(LOBBIES, filters={"id": lobby_id}, values={"league_id": league_id})
        if err:
            raise SimStoreError(err)

    def set_member_queue(self, lobby_id: str, user_id: str, pids: list[str]) -> None:
        _, err = self.b.update(MEMBERS, filters={"lobby_id": lobby_id, "user_id": user_id}, values={"draft_queue": pids})
        if err:
            raise SimStoreError(err)

    def set_member_game(self, lobby_id: str, user_id: str, game_id: str) -> None:
        _, err = self.b.update(MEMBERS, filters={"lobby_id": lobby_id, "user_id": user_id}, values={"game_id": game_id})
        if err:
            raise SimStoreError(err)

    def memberships(self, user_id: str) -> list[dict[str, Any]]:
        return self._rows(MEMBERS, filters={"user_id": user_id})

    def by_ids(self, ids: list[str]) -> list[dict[str, Any]]:
        return self._rows(LOBBIES, filters={"id": f"in.({','.join(ids)})"}, order="created_at.desc") if ids else []

    def public_open(self, week_hours: int | None) -> list[dict[str, Any]]:
        # Only lobbies still filling: started leagues never leave the table, so without this they would crowd the newest-50 window
        # and push older open lobbies out of the list.
        filters = {"visibility": "public", "started_at": "is.null", **({"week_hours": str(week_hours)} if week_hours else {})}
        return self._rows(LOBBIES, filters=filters, order="created_at.desc", limit=PUBLIC_LIST_LIMIT)


def lobby_view(row: Mapping[str, Any], members: list[dict[str, Any]], user_id: str) -> dict[str, Any]:
    teams = int(row["teams"])
    hours = int(row["week_hours"])
    host = str(row["host_user_id"])
    return {
        "code": row["code"], "name": row["name"], "visibility": row["visibility"], "week_hours": hours,
        "week_label": WEEK_LABELS.get(hours, ""), "season_days": season_days(hours), "teams": teams,
        "seats_filled": len(members), "seats_open": max(0, teams - len(members)),
        "is_host": host == user_id, "is_member": any(str(m["user_id"]) == user_id for m in members),
        "started": bool(row.get("started_at")), "started_at": row.get("started_at"),
        "ai_seats": max(0, teams - len(members)), "can_start": len(members) >= MIN_START_MEMBERS and not row.get("started_at"),
        "game_id": next((m.get("game_id") for m in members if str(m["user_id"]) == user_id), None) if row.get("started_at") else None,
        "members": [{"team_name": m["team_name"], "is_host": str(m["user_id"]) == host, "is_you": str(m["user_id"]) == user_id}
                    for m in members],
        "created_at": row.get("created_at"),
    }


WEEK_WORDS = {24: "every day", 48: "every 2 days", 72: "every 3 days"}
INVITE_STARTS = "Starts when the commissioner starts it"
INVITE_SEASON = "Full season with playoffs"
INVITE_NOT_FOUND = {"status": "not_found"}


def invite_rules(row: Mapping[str, Any]) -> list[str]:
    """The league's main rules for the signed-out card, in two short lines: teams, pace and scoring, then the draft. Words only, no account data."""

    from modules.sim import draft_config, friend_settings

    try:
        rest = friend_settings.summary(friend_settings.terms(row))["headline"].split(", ")[2:]  # the teams and the week length are shown on their own lines
        return [f"Scoring: {', '.join(rest)}", draft_config.say(draft_config.stored_of(row))]
    except (KeyError, ValueError, TypeError):
        return []


def invite_view(row: Mapping[str, Any], members: list[dict[str, Any]], hidden: frozenset[tuple[str, str]] = frozenset(), open_seats: int | None = None) -> dict[str, Any]:
    """What a signed-out person sees when they open an invite link: the league, who saved the seat and how full it is. Nothing else.

    Never a user id, an email or a real name: team names only, and a team name that is under review (``hidden`` holds the
    (user id, team name) pairs a founder or enough reports hid) or no longer passes the name filter reads as ``None``.
    A lobby whose host seat is gone (it can never start) is answered exactly like a code that does not exist, so "closed"
    is not a different answer a guesser could tell apart.
    """

    from modules.sim.names import name_allowed

    host = str(row.get("host_user_id") or "")
    host_member = next((m for m in members if str(m.get("user_id")) == host), None)
    teams = int(row["teams"])
    hours = int(row["week_hours"])
    started = bool(row.get("started_at"))
    if host_member is None and not started:
        return dict(INVITE_NOT_FOUND)

    def shown(m: Mapping[str, Any]) -> str | None:
        name = str(m.get("team_name") or "")
        return None if (str(m.get("user_id")), name) in hidden or not name_allowed(name) else name

    seats = [{"team_name": shown(m)} for m in members]
    name = str(row.get("name") or "")
    seats_open = max(0, teams - len(members)) if not started else max(0, int(open_seats or 0))  # a started league: the teams its commissioner opened
    friend = {"seats_open": seats_open, "rules": invite_rules(row)} if open_seats is not None else {}  # only where friends leagues are on: the card of a lobby without them is as it was
    if open_seats is not None:
        from modules.sim import crest_slots  # late: it reads friend_rules

        slots = crest_slots.resolve(row, members)  # the same slot the lobby page and the running league draw, so the invite shows the colour the team keeps
        seats = [{**seat, "crest_slot": slots.get(str(m["user_id"]))} for seat, m in zip(seats, members)]
    status = "started" if started else "full" if len(members) >= teams else "open"
    return {
        "status": status,
        "league_name": name if name_allowed(name) else None,
        "host_team": shown(host_member) if host_member else None,
        "teams": teams,
        "seats_filled": len(members),
        "seats": seats,
        "starts_text": "Already started" if started else INVITE_STARTS,
        "week_hours": hours,
        "week_text": f"A new week {WEEK_WORDS.get(hours, f'every {hours} hours')}",
        "season_text": INVITE_SEASON,
        **friend,
    }


def reply(reason: str = "", **extra: Any) -> dict[str, Any]:
    return {"ok": not reason, "reason": reason, **extra}
