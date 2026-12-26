"""Fantasy Sim friend lobbies: invite-code and public lobbies (``/v1/sim/lobbies*``).

The smallest slice of the multiplayer league plan (docs/audits/2026-11-public-sim-leagues.md): create a lobby,
share its six-letter code, let people take a seat, list the public ones. Starting the league (draft, the shared
clock, AI GMs in empty seats) is not built here.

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
from typing import Any, Callable, Mapping, Protocol

import requests
from fastapi import APIRouter, Body, Depends, HTTPException

from modules import app_config
from modules.sim.game_types import MAX_GAMES_PRO, TEAM_COUNTS
from modules.sim.store import SimStoreError

LOBBIES = "sim_lobbies"
MEMBERS = "sim_lobby_members"
CONFLICT = "CONFLICT"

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

WEEK_LABELS = {24: "Fast", 48: "Standard", 72: "Slow"}

UPSELL_HOST = {
    "title": "Creating a league needs Pro",
    "body": "Joining is free. You get 1 free sim season to try it, then Pro to keep creating leagues.",
}


class LobbyBackend(Protocol):
    def select(self, table: str, *, filters: Mapping[str, str] | None = None, order: str = "",
               limit: int = 0) -> tuple[list[dict[str, Any]], str]: ...

    def insert(self, table: str, row: Mapping[str, Any]) -> tuple[bool, str]: ...

    def delete(self, table: str, *, filters: Mapping[str, str]) -> tuple[bool, str]: ...


def _match(row_value: Any, expr: str) -> bool:
    if expr.startswith("in.(") and expr.endswith(")"):
        return str(row_value) in {p for p in expr[4:-1].split(",") if p}
    return str(row_value) == str(expr)


class InMemoryLobbyBackend:
    """Test/dev backend with the same contract as the service-role one."""

    def __init__(self, *, fail: bool = False) -> None:
        self.tables: dict[str, list[dict[str, Any]]] = {}
        self.fail = fail
        self._lock = threading.RLock()

    _KEYS = {LOBBIES: ("id",), MEMBERS: ("lobby_id", "user_id")}
    _UNIQUE = {LOBBIES: ("code",)}

    def select(self, table, *, filters=None, order="", limit=0):
        with self._lock:
            if self.fail:
                return [], "Supabase tables are not set up yet."
            rows = [r for r in self.tables.get(table, []) if all(_match(r.get(k), v) for k, v in (filters or {}).items())]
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
            for keys in (self._KEYS.get(table, ()), self._UNIQUE.get(table, ())):
                if keys and any(all(r.get(k) == row.get(k) for k in keys) for r in rows):
                    return False, CONFLICT
            rows.append(copy.deepcopy(dict(row)))
            return True, ""

    def delete(self, table, *, filters):
        with self._lock:
            if self.fail:
                return False, "Supabase tables are not set up yet."
            self.tables[table] = [
                r for r in self.tables.get(table, []) if not all(_match(r.get(k), v) for k, v in filters.items())
            ]
            return True, ""


class ServiceRoleLobbyBackend:
    """PostgREST with the service role key (server only; the tables have RLS on and no policy)."""

    def __init__(self, url: str, service_role_key: str, session: Any = requests) -> None:
        self.base = url.rstrip("/")
        self.headers = {"apikey": service_role_key, "Authorization": f"Bearer {service_role_key}",
                        "Content-Type": "application/json"}
        self.session = session

    def _query(self, filters: Mapping[str, str] | None) -> list[str]:
        return [f"{k}={v if str(v).startswith('in.(') else 'eq.' + str(v)}" for k, v in (filters or {}).items()]

    def select(self, table, *, filters=None, order="", limit=0):
        parts = self._query(filters) + ([f"order={order}"] if order else []) + ([f"limit={int(limit)}"] if limit else [])
        try:
            res = self.session.get(f"{self.base}/rest/v1/{table}?{'&'.join(parts)}", headers=self.headers, timeout=15)
        except Exception:  # noqa: BLE001 - any transport failure is "storage unavailable"
            return [], "Could not reach Supabase table storage."
        if res.status_code >= 400:
            return [], f"Supabase tables are not set up yet. ({res.status_code})"
        try:
            rows = res.json()
        except Exception:  # noqa: BLE001
            return [], "Supabase returned invalid JSON."
        return (rows if isinstance(rows, list) else []), ""

    def insert(self, table, row):
        try:
            res = self.session.post(f"{self.base}/rest/v1/{table}", headers={**self.headers, "Prefer": "return=minimal"},
                                    json=dict(row), timeout=15)
        except Exception:  # noqa: BLE001
            return False, "Could not reach Supabase table storage."
        if res.status_code == 409:
            return False, CONFLICT
        return (True, "") if res.status_code < 400 else (False, f"Supabase insert failed. ({res.status_code})")

    def delete(self, table, *, filters):
        try:
            res = self.session.delete(f"{self.base}/rest/v1/{table}?{'&'.join(self._query(filters))}",
                                      headers=self.headers, timeout=15)
        except Exception:  # noqa: BLE001
            return False, "Could not reach Supabase table storage."
        return (True, "") if res.status_code < 400 else (False, f"Supabase delete failed. ({res.status_code})")


def default_backend() -> LobbyBackend:
    url = app_config.config_value("SUPABASE_URL")
    key = app_config.config_value("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        raise SimStoreError("Supabase tables are not set up yet.")
    return ServiceRoleLobbyBackend(str(url), str(key))


def clean_text(value: Any, limit: int) -> str:
    return " ".join(str(value or "").split())[:limit]


def season_days(week_hours: int) -> int:
    return round(SEASON_WEEKS * week_hours / 24)


def new_code() -> str:
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))


def normalize_code(raw: Any) -> str:
    code = "".join(ch for ch in str(raw or "").upper() if ch.isalnum())
    if len(code) != CODE_LENGTH or any(ch not in CODE_ALPHABET for ch in code):
        return ""
    return code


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
        return len(self._rows(LOBBIES, filters={"host_user_id": user_id}))

    def create(self, host_id: str, *, name: str, visibility: str, week_hours: int, teams: int, team_name: str) -> dict[str, Any]:
        for _ in range(8):
            row = {"id": str(uuid.uuid4()), "code": new_code(), "host_user_id": host_id, "name": name,
                   "visibility": visibility, "week_hours": week_hours, "teams": teams,
                   "created_at": datetime.now(timezone.utc).isoformat()}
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

    def remove_member(self, lobby_id: str, user_id: str) -> None:
        ok, err = self.b.delete(MEMBERS, filters={"lobby_id": lobby_id, "user_id": user_id})
        if not ok:
            raise SimStoreError(err)

    def delete_lobby(self, lobby_id: str) -> None:
        self.b.delete(MEMBERS, filters={"lobby_id": lobby_id})
        ok, err = self.b.delete(LOBBIES, filters={"id": lobby_id})
        if not ok:
            raise SimStoreError(err)

    def memberships(self, user_id: str) -> list[dict[str, Any]]:
        return self._rows(MEMBERS, filters={"user_id": user_id})

    def by_ids(self, ids: list[str]) -> list[dict[str, Any]]:
        return self._rows(LOBBIES, filters={"id": f"in.({','.join(ids)})"}, order="created_at.desc") if ids else []

    def public_open(self, week_hours: int | None) -> list[dict[str, Any]]:
        filters = {"visibility": "public", **({"week_hours": str(week_hours)} if week_hours else {})}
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
        "members": [{"team_name": m["team_name"], "is_host": str(m["user_id"]) == host, "is_you": str(m["user_id"]) == user_id}
                    for m in members],
        "created_at": row.get("created_at"),
    }


def _reply(reason: str = "", **extra: Any) -> dict[str, Any]:
    return {"ok": not reason, "reason": reason, **extra}


def add_lobby_routes(
    router: APIRouter, *, require_user: Callable[..., dict[str, Any]], is_pro: Callable[[dict[str, Any]], bool],
    free_season_used: Callable[[dict[str, Any]], bool], backend_factory: Callable[[], LobbyBackend] | None = None,
) -> None:
    factory = backend_factory or default_backend

    def store() -> LobbyStore:
        return LobbyStore(factory())

    def guarded(fn: Callable[..., Any]) -> Callable[..., Any]:
        import functools

        @functools.wraps(fn)
        def wrapper(*args: Any, **kwargs: Any) -> Any:
            try:
                return fn(*args, **kwargs)
            except SimStoreError:
                return _reply("sim_storage_unavailable")
            except ValueError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from None

        return wrapper

    def one(s: LobbyStore, code: str, uid: str) -> dict[str, Any] | None:
        row = s.by_code(code)
        return None if row is None else lobby_view(row, s.members([str(row["id"])])[str(row["id"])], uid)

    @router.get("/lobbies/options")
    @guarded
    def lobby_options(user: dict[str, Any] = Depends(require_user)):
        pro = bool(is_pro(user))
        used = False if pro else bool(free_season_used(user))
        return {"ok": True, "reason": "", "is_premium": pro, "free_season_used": used,
                "can_create": pro or not used, "upsell": None if pro or not used else UPSELL_HOST,
                "week_hours": [{"hours": h, "label": WEEK_LABELS[h], "season_days": season_days(h)} for h in WEEK_HOURS],
                "default_week_hours": DEFAULT_WEEK_HOURS, "team_counts": list(TEAM_COUNTS), "default_teams": DEFAULT_TEAMS,
                "name_max": NAME_MAX, "team_name_max": TEAM_NAME_MAX}

    @router.get("/lobbies/mine")
    @guarded
    def my_lobbies(user: dict[str, Any] = Depends(require_user)):
        uid, s = str(user.get("id") or ""), store()
        rows = s.by_ids([str(m["lobby_id"]) for m in s.memberships(uid)])
        mem = s.members([str(r["id"]) for r in rows])
        return _reply(lobbies=[lobby_view(r, mem[str(r["id"])], uid) for r in rows])

    @router.get("/lobbies")
    @guarded
    def public_lobbies(week_hours: int = 0, user: dict[str, Any] = Depends(require_user)):
        if week_hours and week_hours not in WEEK_HOURS:
            raise ValueError("week_hours must be 24, 48 or 72.")
        uid, s = str(user.get("id") or ""), store()
        rows = s.public_open(week_hours or None)
        mem = s.members([str(r["id"]) for r in rows])
        views = [lobby_view(r, mem[str(r["id"])], uid) for r in rows]
        return _reply(lobbies=[v for v in views if v["seats_open"] > 0 or v["is_member"]])

    @router.post("/lobbies")
    @guarded
    def create_lobby(body: dict[str, Any] | None = Body(default=None), user: dict[str, Any] = Depends(require_user)):
        raw = dict(body or {})
        uid = str(user.get("id") or "")
        name = clean_text(raw.get("name"), NAME_MAX + 1)
        if not name:
            raise ValueError("name is required.")
        if len(name) > NAME_MAX:
            raise ValueError(f"name must be at most {NAME_MAX} characters.")
        visibility = raw.get("visibility", "invite")
        if visibility not in VISIBILITIES:
            raise ValueError("visibility must be invite or public.")
        hours = raw.get("week_hours", DEFAULT_WEEK_HOURS)
        if isinstance(hours, bool) or hours not in WEEK_HOURS:
            raise ValueError("week_hours must be 24, 48 or 72.")
        teams = raw.get("teams", DEFAULT_TEAMS)
        if isinstance(teams, bool) or teams not in TEAM_COUNTS:
            raise ValueError("teams must be one of: " + ", ".join(str(t) for t in TEAM_COUNTS))
        team_name = clean_text(raw.get("team_name"), TEAM_NAME_MAX + 1) or "Your Team"
        if len(team_name) > TEAM_NAME_MAX:
            raise ValueError(f"team_name must be at most {TEAM_NAME_MAX} characters.")
        pro = bool(is_pro(user))
        if not pro and free_season_used(user):
            return _reply("premium_required", is_premium=False, upsell=UPSELL_HOST)
        s = store()
        if s.hosted_count(uid) >= (MAX_HOSTED_PRO if pro else MAX_HOSTED_FREE):
            return _reply("lobby_limit_reached", is_premium=pro, upsell=None if pro else UPSELL_HOST)
        row = s.create(uid, name=name, visibility=visibility, week_hours=hours, teams=teams, team_name=team_name)
        return _reply(lobby=one(s, row["code"], uid), is_premium=pro)

    @router.get("/lobbies/{code}")
    @guarded
    def get_lobby(code: str, user: dict[str, Any] = Depends(require_user)):
        clean = normalize_code(code)
        lobby = one(store(), clean, str(user.get("id") or "")) if clean else None
        return _reply(lobby=lobby) if lobby else _reply("lobby_not_found")

    @router.post("/lobbies/{code}/join")
    @guarded
    def join_lobby(code: str, body: dict[str, Any] | None = Body(default=None), user: dict[str, Any] = Depends(require_user)):
        uid, s = str(user.get("id") or ""), store()
        clean = normalize_code(code)
        row = s.by_code(clean) if clean else None
        if row is None:
            return _reply("lobby_not_found")
        lid = str(row["id"])
        existing = s.members([lid])[lid]
        if any(str(m["user_id"]) == uid for m in existing):
            return _reply("already_joined", lobby=lobby_view(row, existing, uid))
        if len(existing) >= int(row["teams"]):
            return _reply("lobby_full", lobby=lobby_view(row, existing, uid))
        team_name = clean_text((body or {}).get("team_name"), TEAM_NAME_MAX + 1) or "Your Team"
        if len(team_name) > TEAM_NAME_MAX:
            raise ValueError(f"team_name must be at most {TEAM_NAME_MAX} characters.")
        s.add_member(lid, uid, team_name)
        after = s.members([lid])[lid]
        if len(after) > int(row["teams"]):  # lost a race for the last seat: give it back
            s.remove_member(lid, uid)
            return _reply("lobby_full", lobby=lobby_view(row, [m for m in after if str(m["user_id"]) != uid], uid))
        return _reply(lobby=lobby_view(row, after, uid))

    @router.post("/lobbies/{code}/leave")
    @guarded
    def leave_lobby(code: str, user: dict[str, Any] = Depends(require_user)):
        uid, s = str(user.get("id") or ""), store()
        clean = normalize_code(code)
        row = s.by_code(clean) if clean else None
        if row is None:
            return _reply("lobby_not_found")
        if str(row["host_user_id"]) == uid:
            return _reply("host_cannot_leave")
        s.remove_member(str(row["id"]), uid)
        return _reply()

    @router.delete("/lobbies/{code}")
    @guarded
    def delete_lobby(code: str, user: dict[str, Any] = Depends(require_user)):
        uid, s = str(user.get("id") or ""), store()
        clean = normalize_code(code)
        row = s.by_code(clean) if clean else None
        if row is None:
            return _reply("lobby_not_found")
        if str(row["host_user_id"]) != uid:
            return _reply("not_host")
        s.delete_lobby(str(row["id"]))
        return _reply()
