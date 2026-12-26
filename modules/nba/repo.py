"""Storage for the basketball API: an interface, an in-memory copy for tests, and a
Supabase (PostgREST) copy. Every user-owned read and write carries the user id."""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from datetime import datetime
from typing import Any, Optional, Protocol

from modules.nba.types import Game, Period, Pick, Player


@dataclass
class SquadRecord:
    settings: dict = field(default_factory=dict)
    player_ids: list = field(default_factory=list)


class BasketballRepo(Protocol):
    def current_period(self, now: datetime) -> Optional[tuple]: ...  # (season, Period)
    def games_for_period(self, period_id: str) -> list: ...
    def players(self, ids) -> dict: ...  # id -> Player (unknown ids are absent)
    def availability(self, ids) -> dict: ...  # id -> available|questionable|out
    def get_squad(self, user_id: str, season: str) -> Optional[SquadRecord]: ...
    def save_squad(self, user_id: str, season: str, settings: dict, player_ids, now: datetime) -> None: ...
    def live_picks(self, user_id: str, period_id: str) -> list: ...
    def replace_pick(self, user_id: str, old: Optional[Pick], new: Pick) -> Pick: ...
    def confirm_pick(self, user_id: str, pick: Pick) -> Pick: ...


class RepoError(RuntimeError):
    """Storage failed (network, policy, constraint). The API answers storage_unavailable."""


class InMemoryRepo:
    """Reference data is passed in; user data is keyed by user id so scoping is testable."""

    def __init__(self, periods=(), games=(), players=(), availability=None):
        self._periods = list(periods)  # [(season, Period)]
        self._games = list(games)
        self._players = {p.player_id: p for p in players}
        self._availability = dict(availability or {})
        self._squads: dict = {}
        self._picks: dict = {}  # user_id -> list of live Pick

    def current_period(self, now):
        ordered = sorted(self._periods, key=lambda sp: sp[1].start_utc)
        for season, p in ordered:
            if p.start_utc <= now < p.end_utc:
                return season, p
        later = [sp for sp in ordered if sp[1].start_utc > now]
        return later[0] if later else None

    def games_for_period(self, period_id):
        for _s, p in self._periods:
            if p.period_id == period_id:
                return [g for g in self._games if g.game_id in p.game_ids]
        return []

    def players(self, ids):
        return {i: self._players[i] for i in ids if i in self._players}

    def availability(self, ids):
        return {i: self._availability.get(i, "available") for i in ids}

    def get_squad(self, user_id, season):
        rec = self._squads.get((user_id, season))
        return SquadRecord(dict(rec.settings), list(rec.player_ids)) if rec else None

    def save_squad(self, user_id, season, settings, player_ids, now):
        self._squads[(user_id, season)] = SquadRecord(dict(settings), list(player_ids))

    def live_picks(self, user_id, period_id):
        return [p for p in self._picks.get(user_id, []) if p.period_id == period_id]

    def replace_pick(self, user_id, old, new):
        rows = [p for p in self._picks.get(user_id, [])
                if not (old and (p.period_id, p.player_id) == (old.period_id, old.player_id))]
        self._picks[user_id] = rows + [new]
        return new

    def confirm_pick(self, user_id, pick):
        out = replace(pick, confirmed=True)
        self._picks[user_id] = [out if (p.period_id, p.player_id) == (pick.period_id, pick.player_id) else p
                                for p in self._picks.get(user_id, [])]
        return out


class PostgrestClient:
    """Minimal PostgREST client acting as the signed-in user (row-level security applies).

    Filter values: scalar = eq, None = is null, list = in, (op, value) = that operator."""

    def __init__(self, config: dict, access_token: str):
        self.config, self.access_token = config, access_token

    @staticmethod
    def _q(filters: Optional[dict]) -> str:
        from urllib.parse import quote

        parts = []
        for col, v in (filters or {}).items():
            if v is None:
                expr = "is.null"
            elif isinstance(v, list):
                expr = "in.(" + ",".join(quote(str(x), safe="") for x in v) + ")"
            elif isinstance(v, tuple):
                expr = f"{v[0]}.{quote(str(v[1]), safe='')}"
            else:
                expr = f"eq.{quote(str(v), safe='')}"
            parts.append(f"{col}={expr}")
        return "&".join(parts)

    def _call(self, method: str, table: str, query: str, **kw):
        import requests

        from modules import auth_supabase

        if not auth_supabase.is_configured(self.config):
            raise RepoError("accounts_not_configured")
        headers = {**auth_supabase.auth_headers(self.config, self.access_token), **kw.pop("headers", {})}
        try:
            r = requests.request(method, auth_supabase.rest_api_url(self.config, table, query),
                                 headers=headers, timeout=15, **kw)
        except Exception as exc:  # noqa: BLE001
            raise RepoError("unreachable") from exc
        if r.status_code >= 400:
            raise RepoError(f"http_{r.status_code}")
        return r.json() if r.content else []

    def select(self, table, filters=None, order="", limit=0):
        q = [self._q(filters), "select=*"] + ([f"order={order}"] if order else []) + ([f"limit={limit}"] if limit else [])
        return self._call("GET", table, "&".join(x for x in q if x))

    def insert(self, table, row):
        return self._call("POST", table, "", json=row, headers={"Prefer": "return=representation"})

    def update(self, table, filters, values):
        return self._call("PATCH", table, self._q(filters), json=values, headers={"Prefer": "return=minimal"})


def _dt(v) -> datetime:
    return datetime.fromisoformat(str(v).replace("Z", "+00:00"))


def _pick_from_row(r: dict) -> Pick:
    return Pick(
        user_id=str(r["user_id"]), period_id=r["period_id"], player_id=r["player_id"],
        game_id=r.get("game_id"), source=r.get("source", "auto"), reason_code=r.get("reason_code") or "",
        reason_text=r.get("reason_text") or "", state=r.get("state", "open"),
        void_reason=r.get("void_reason") or "", locked_at=_dt(r["locked_at"]) if r.get("locked_at") else None,
        points=None if r.get("points") is None else float(r["points"]),
        reopened=bool(r.get("reopened")), confirmed=bool(r.get("confirmed")))


def _pick_row(user_id: str, p: Pick) -> dict:
    return {"user_id": user_id, "period_id": p.period_id, "player_id": p.player_id, "game_id": p.game_id,
            "source": p.source, "reason_code": p.reason_code, "reason_text": p.reason_text, "state": p.state,
            "void_reason": p.void_reason, "locked_at": p.locked_at.isoformat() if p.locked_at else None,
            "points": p.points, "reopened": p.reopened, "confirmed": p.confirmed}


class SupabaseRepo:
    """bb_* tables through a client with select/insert/update (PostgrestClient or a fake)."""

    def __init__(self, client: Any):
        self.c = client

    def current_period(self, now):
        iso = now.isoformat()
        rows = self.c.select("bb_period", {"start_utc": ("lte", iso)}, order="start_utc.desc", limit=1)
        if rows and _dt(rows[0]["end_utc"]) > now:
            row = rows[0]
        else:
            rows = self.c.select("bb_period", {"start_utc": ("gt", iso)}, order="start_utc.asc", limit=1)
            if not rows:
                return None
            row = rows[0]
        games = self.c.select("bb_game", {"period_id": row["period_id"]}, order="tip_utc.asc")
        period = Period(row["period_id"], row["label"], _dt(row["start_utc"]), _dt(row["end_utc"]),
                        row.get("kind", "week"), tuple(g["game_id"] for g in games))
        return row["season"], period

    def games_for_period(self, period_id):
        return [Game(g["game_id"], g["home_team_id"], g["away_team_id"], _dt(g["tip_utc"]),
                     g.get("status", "scheduled"))
                for g in self.c.select("bb_game", {"period_id": period_id}, order="tip_utc.asc")]

    def _player_rows(self, ids):
        return self.c.select("bb_player", {"player_id": list(ids)}) if ids else []

    def players(self, ids):
        return {r["player_id"]: Player(r["player_id"], r.get("team_id") or "", r.get("name", ""), r.get("pos", ""))
                for r in self._player_rows(ids)}

    def availability(self, ids):
        found = {r["player_id"]: r.get("status") or "available" for r in self._player_rows(ids)}
        return {i: found.get(i, "available") for i in ids}

    def get_squad(self, user_id, season):
        head = self.c.select("bb_squad", {"user_id": user_id, "season": season}, limit=1)
        if not head:
            return None
        rows = self.c.select("bb_squad_player",
                             {"user_id": user_id, "season": season, "dropped_at": None}, order="added_at.asc")
        return SquadRecord(dict(head[0].get("settings") or {}), [r["player_id"] for r in rows])

    def save_squad(self, user_id, season, settings, player_ids, now):
        want = list(player_ids)
        if self.c.select("bb_squad", {"user_id": user_id, "season": season}, limit=1):
            self.c.update("bb_squad", {"user_id": user_id, "season": season}, {"settings": settings})
        else:
            self.c.insert("bb_squad", {"user_id": user_id, "season": season, "settings": settings})
        have = {r["player_id"] for r in self.c.select(
            "bb_squad_player", {"user_id": user_id, "season": season, "dropped_at": None})}
        for pid in sorted(have - set(want)):
            self.c.update("bb_squad_player", {"user_id": user_id, "season": season, "player_id": pid,
                                              "dropped_at": None}, {"dropped_at": now.isoformat()})
        for pid in want:
            if pid not in have:
                self.c.insert("bb_squad_player", {"user_id": user_id, "season": season, "player_id": pid,
                                                  "added_at": now.isoformat()})

    def live_picks(self, user_id, period_id):
        rows = self.c.select("bb_pick", {"user_id": user_id, "period_id": period_id, "superseded_by": None})
        return [_pick_from_row(r) for r in rows]

    def replace_pick(self, user_id, old, new):
        live = {"user_id": user_id, "period_id": new.period_id, "player_id": new.player_id, "superseded_by": None}
        prior = self.c.select("bb_pick", live, limit=1) if old is not None else []
        if prior:
            # Leave the unique "one live pick" index first (point at itself), then link to the new row.
            self.c.update("bb_pick", {"user_id": user_id, "id": prior[0]["id"]}, {"superseded_by": prior[0]["id"]})
        made = self.c.insert("bb_pick", _pick_row(user_id, new))
        if prior and made:
            self.c.update("bb_pick", {"user_id": user_id, "id": prior[0]["id"]}, {"superseded_by": made[0]["id"]})
        return new

    def confirm_pick(self, user_id, pick):
        self.c.update("bb_pick", {"user_id": user_id, "period_id": pick.period_id, "player_id": pick.player_id,
                                  "superseded_by": None}, {"confirmed": True})
        return replace(pick, confirmed=True)
