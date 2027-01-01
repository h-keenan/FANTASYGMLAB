"""Storage for the Daily Season (docs/supabase_sim_daily.sql).

Everything here is read and written with the service role only (RLS on, no policy, nothing granted to a user JWT): the day's
definition holds the secret seed, and the players' own game rows hold it too, so a person must not be able to read either
straight from the database. A daily game is an ordinary ``GameStore`` save, kept in its own tables (``sim_daily_games`` and its
event and checkpoint twins), which is why it never counts against a free account's one season or the game cap.

``RoutedGameStore`` is how the existing ``/v1/sim/games/{id}`` routes reach those saves: a game id the person's own saves do not
have is looked up in the daily tables, and a game found there is marked ``daily`` so the routes hide the seed and refuse the
tools that would let a daily season be replayed.
"""

from __future__ import annotations

import threading
import uuid
from collections import OrderedDict
from typing import Any, Callable, Mapping

from modules.sim.backend import _session
from modules.sim.game_store import CHECKPOINTS, EVENTS, GAMES, SNAPSHOTS, GameStore
from modules.sim.game_types import GAME_ENGINE_VERSION, GameSnapshot
from modules.sim.league_store import InMemoryLeagueBackend, ServiceRoleLeagueBackend
from modules.sim.store import CONFLICT, SimStoreError, _now

DEFS = "sim_daily_defs"
ATTEMPTS = "sim_daily_attempts"
D_GAMES = "sim_daily_games"
D_EVENTS = "sim_daily_events"
D_CHECKPOINTS = "sim_daily_checkpoints"
D_REPORTS = "sim_daily_name_reports"
ALL_TABLES = (DEFS, ATTEMPTS, D_GAMES, D_EVENTS, D_CHECKPOINTS, D_REPORTS)
GAME_TABLE_MAP = {GAMES: D_GAMES, EVENTS: D_EVENTS, CHECKPOINTS: D_CHECKPOINTS}
NOT_READY = "The Daily Season is not available yet."
SCAN = 1000


class InMemoryDailyBackend(InMemoryLeagueBackend):
    """Test/dev twin of ``ServiceRoleDailyBackend``: the same unique keys as docs/supabase_sim_daily.sql."""

    KEYS = {**InMemoryLeagueBackend.KEYS, DEFS: ("day_key",), ATTEMPTS: ("day_key", "user_id"), D_GAMES: ("id",),
            D_EVENTS: ("game_id", "seq"), D_CHECKPOINTS: ("game_id", "week"), D_REPORTS: ("day_key", "user_id", "reporter_id")}
    UNIQUE = InMemoryLeagueBackend.UNIQUE

    def select(self, table, *, filters=None, order="", limit=0, columns=""):
        rows, err = super().select(table, filters=filters, order=order, limit=limit)
        if columns and columns != "*" and not err:
            keep = [c for c in columns.split(",") if c]
            rows = [{k: r[k] for k in keep if k in r} for r in rows]
        return rows, err


class ServiceRoleDailyBackend(ServiceRoleLeagueBackend):
    """PostgREST with the service role key; adds ``select=`` so a list never downloads a whole snapshot."""

    def select(self, table, *, filters=None, order="", limit=0, columns=""):
        parts = self._query(filters) + ([f"select={columns}"] if columns and columns != "*" else []) \
            + ([f"order={order}"] if order else []) + ([f"limit={int(limit)}"] if limit else [])
        try:
            res = (self.session or _session()).get(
                f"{self.base}/rest/v1/{table}?{'&'.join(parts)}", headers=self.headers, timeout=15)
        except Exception:  # noqa: BLE001 - any transport failure is "storage unavailable"
            return [], "Could not reach Supabase table storage."
        if res.status_code >= 400:
            return [], f"Supabase tables are not set up yet. ({res.status_code})"
        try:
            rows = res.json()
        except Exception:  # noqa: BLE001
            return [], "Supabase returned invalid JSON."
        return (rows if isinstance(rows, list) else []), ""


class DailyGameBackend:
    """The ``SimBackend`` a ``GameStore`` expects, served from the daily game tables with the service role. Every call is scoped
    to ``user_id`` here (the role bypasses row-level security, so the store's own scoping is the only one)."""

    def __init__(self, raw: Any) -> None:
        self.raw = raw

    @staticmethod
    def _table(table: str) -> str:
        if table not in GAME_TABLE_MAP:
            raise ValueError(f"not a daily game table: {table}")
        return GAME_TABLE_MAP[table]

    def select(self, table, *, user_id, filters=None, columns="*", order="", limit=0):
        return self.raw.select(self._table(table), filters={**(filters or {}), "user_id": user_id}, order=order, limit=limit, columns=columns)

    def upsert(self, table, row, *, on_conflict):
        name = self._table(table)
        ok, err = self.raw.insert(name, row)
        if ok:
            return True, ""
        if err != CONFLICT:
            return False, err
        keys = [k.strip() for k in on_conflict.split(",")]
        _, err = self.raw.update(name, filters={k: row[k] for k in keys}, values=dict(row))
        return (not err), err

    def update(self, table, *, user_id, filters, values):
        _, err = self.raw.update(self._table(table), filters={**filters, "user_id": user_id}, values=values)
        return (not err), err

    def delete(self, table, *, user_id, filters):
        return self.raw.delete(self._table(table), filters={**filters, "user_id": user_id})

    def insert_many(self, table, rows):
        return self.raw.insert_many(self._table(table), rows)


class DailyGameStore(GameStore):
    """A ``GameStore`` over the daily tables. Its rows say ``daily`` so the game routes know what they are looking at."""

    def get_game(self, user_id: str, game_id: str) -> dict[str, Any] | None:
        row = super().get_game(user_id, game_id)
        return {**row, "daily": True} if row else None

    def create_game(self, user_id: str, *, snapshot: GameSnapshot, seed: int, status: str = "drafting", max_games: int | None = None,
                    game_id: str | None = None) -> dict[str, Any]:
        """Insert the save under a chosen id. A row that is already there (the same attempt resumed) is left alone."""

        gid = game_id or str(uuid.uuid4())
        now = _now()
        settings = snapshot.settings
        row = {"id": gid, "user_id": user_id, "seed": seed, "engine_version": GAME_ENGINE_VERSION, "scoring_model": snapshot.scoring_model,
               "settings": settings.to_dict(), "status": status, "current_week": 0, "difficulty": settings.difficulty,
               "snapshot": snapshot.to_dict(), "event_count": 0, "created_at": now, "updated_at": now}
        ok, err = self.backend.insert_many(GAMES, [row])
        if not ok and err != CONFLICT:
            raise SimStoreError(err or "write failed")
        SNAPSHOTS.put(gid, snapshot)
        return {**{k: v for k, v in row.items() if k not in ("snapshot", "user_id")}, "daily": True}


class RoutedGameStore:
    """The person's own saves first, the daily tables for a game id they do not have. Everything else is the plain ``GameStore``.

    Only per-game calls are routed. Creating, counting and listing saves, and the free-season claim, always belong to the person's
    own saves, so a daily season is invisible to all of them."""

    PER_GAME = ("get_snapshot", "get_result", "save_result", "touch", "append_events", "load_events", "delete_events_from",
                "delete_checkpoints_after", "event_stamps", "save_checkpoint", "latest_checkpoint", "load_state", "load_game", "commit",
                "cached_checkpoint_week")

    _KNOWN: "OrderedDict[str, bool]" = OrderedDict()  # game id -> is a daily game (process wide; every route reads the game row first)
    _LOCK = threading.Lock()

    def __init__(self, primary: GameStore, daily: Callable[[], DailyGameStore]) -> None:
        self.primary, self._daily_factory = primary, daily
        self._daily: DailyGameStore | None = None

    @classmethod
    def _note(cls, gid: str, daily: bool) -> None:
        with cls._LOCK:
            cls._KNOWN[gid] = daily
            cls._KNOWN.move_to_end(gid)
            while len(cls._KNOWN) > 512:
                cls._KNOWN.popitem(last=False)

    @classmethod
    def _is_daily(cls, gid: str) -> bool:
        with cls._LOCK:
            return bool(cls._KNOWN.get(gid))

    def _daily_store(self) -> DailyGameStore:
        if self._daily is None:
            self._daily = self._daily_factory()
        return self._daily

    def get_game(self, user_id: str, game_id: str) -> dict[str, Any] | None:
        if self._is_daily(game_id):
            row = self._daily_store().get_game(user_id, game_id)
            if row is not None:
                return row
        row = self.primary.get_game(user_id, game_id)
        if row is not None:
            self._note(game_id, False)
            return row
        try:
            row = self._daily_store().get_game(user_id, game_id)
        except SimStoreError:
            return None  # the daily tables are not there: an unknown id is simply unknown
        if row is not None:
            self._note(game_id, True)
        return row

    def delete_game(self, user_id: str, game_id: str) -> None:
        """Both places: the attempt it belonged to stays used either way (the attempt row is not touched)."""

        if self._is_daily(game_id):
            self._daily_store().delete_game(user_id, game_id)
            return
        self.primary.delete_game(user_id, game_id)
        try:
            self._daily_store().delete_game(user_id, game_id)
        except SimStoreError:
            pass

    def _target(self, game_id: str) -> GameStore:
        return self._daily_store() if self._is_daily(game_id) else self.primary

    def __getattr__(self, name: str) -> Any:
        if name in self.PER_GAME:
            def routed(user_id: str, game_id: str, *args: Any, **kwargs: Any) -> Any:
                return getattr(self._target(game_id), name)(user_id, game_id, *args, **kwargs)
            return routed
        return getattr(self.primary, name)


class DailyStore:
    """Definitions and attempts (``sim_daily_defs``, ``sim_daily_attempts``)."""

    def __init__(self, backend: Any) -> None:
        self.b = backend

    def _rows(self, table: str, **kw: Any) -> list[dict[str, Any]]:
        rows, err = self.b.select(table, **kw)
        if err:
            raise SimStoreError(err)
        return rows

    def ready(self) -> None:
        for table in ALL_TABLES:
            self._rows(table, limit=1)

    def game_store(self) -> DailyGameStore:
        return DailyGameStore(DailyGameBackend(self.b))

    # ---------------------------------------------------------- definitions

    def get_def(self, day_key: str) -> dict[str, Any] | None:
        rows = self._rows(DEFS, filters={"day_key": day_key}, limit=1)
        return rows[0] if rows else None

    def create_def(self, row: Mapping[str, Any]) -> bool:
        """True when this call stored the day's definition; False when the day already had one (the other creator won)."""

        ok, err = self.b.insert(DEFS, dict(row))
        if ok:
            return True
        if err == CONFLICT:
            return False
        raise SimStoreError(err)

    # ------------------------------------------------------------- attempts

    def attempt(self, day_key: str, user_id: str) -> dict[str, Any] | None:
        rows = self._rows(ATTEMPTS, filters={"day_key": day_key, "user_id": user_id}, limit=1)
        return rows[0] if rows else None

    def claim_attempt(self, row: Mapping[str, Any]) -> bool:
        """True for the one call that made the person's attempt for that day; False when it already existed."""

        ok, err = self.b.insert(ATTEMPTS, dict(row))
        if ok:
            return True
        if err == CONFLICT:
            return False
        raise SimStoreError(err)

    def move_attempt(self, day_key: str, user_id: str, values: Mapping[str, Any], *, only_if: Mapping[str, str]) -> bool:
        """Update the attempt only while it is in the state ``only_if`` names; True for the one call that did it."""

        rows, err = self.b.update(ATTEMPTS, filters={"day_key": day_key, "user_id": user_id, **only_if}, values=dict(values))
        if err:
            raise SimStoreError(err)
        return bool(rows)

    def set_attempt(self, day_key: str, user_id: str, values: Mapping[str, Any]) -> None:
        _, err = self.b.update(ATTEMPTS, filters={"day_key": day_key, "user_id": user_id}, values=dict(values))
        if err:
            raise SimStoreError(err)

    def attempt_for_game(self, user_id: str, game_id: str) -> dict[str, Any] | None:
        rows = self._rows(ATTEMPTS, filters={"user_id": user_id, "game_id": game_id}, limit=1)
        return rows[0] if rows else None

    def unsettled(self, user_id: str = "", limit: int = 200) -> list[dict[str, Any]]:
        """Finished attempts that count but whose rank row is not marked written yet (``ledger_at`` empty), for the sweep."""

        filters = {"status": "finished", "counts": "true", "ledger_at": "is.null", **({"user_id": user_id} if user_id else {})}
        return self._rows(ATTEMPTS, filters=filters, order="day_key.asc", limit=limit)

    def hidden_attempts(self) -> list[dict[str, Any]]:
        return self._rows(ATTEMPTS, filters={"name_review": "hidden"}, limit=SCAN)

    # -------------------------------------------------------- name reports

    def add_report(self, row: Mapping[str, Any]) -> bool:
        """False when this person already reported this name (one report each)."""

        ok, err = self.b.insert(D_REPORTS, dict(row))
        if ok:
            return True
        if err == CONFLICT:
            return False
        raise SimStoreError(err)

    def reports(self, *, day_key: str = "", user_id: str = "", reporter_id: str = "") -> list[dict[str, Any]]:
        filters = {k: v for k, v in (("day_key", day_key), ("user_id", user_id), ("reporter_id", reporter_id)) if v}
        return self._rows(D_REPORTS, filters=filters, order="created_at.desc", limit=SCAN)

    def board_rows(self, day_key: str) -> list[dict[str, Any]]:
        """Finished attempts that count on the day's board (the caller orders them)."""

        return self._rows(ATTEMPTS, filters={"day_key": day_key, "status": "finished", "counts": "true"}, limit=SCAN,
                          order="finish_rank.desc,wins.desc,points.desc,finished_at.asc")

    def finished_days(self, user_id: str) -> list[str]:
        rows = self._rows(ATTEMPTS, filters={"user_id": user_id, "status": "finished"}, order="day_key.desc", limit=400)
        return [str(r["day_key"]) for r in rows]

    def attempts_between(self, first_day: str, last_day: str) -> list[dict[str, Any]]:
        """Admin reads: every attempt whose day lies in the range, oldest first."""

        rows = self._rows(ATTEMPTS, filters={"day_key": f"gte.{first_day}"}, order="day_key.asc", limit=SCAN * 10)
        return [r for r in rows if str(r["day_key"]) <= last_day]


def real_daily_backend(url: str, key: str) -> ServiceRoleDailyBackend:
    return ServiceRoleDailyBackend(url, key)


__all__ = [
    "ALL_TABLES", "ATTEMPTS", "DEFS", "D_CHECKPOINTS", "D_EVENTS", "D_GAMES", "DailyGameBackend", "DailyGameStore", "DailyStore",
    "InMemoryDailyBackend", "NOT_READY", "RoutedGameStore", "ServiceRoleDailyBackend", "real_daily_backend",
]
