"""Storage for The Gauntlet (docs/supabase_sim_gauntlet.sql). Same backend and conventions as the league store: a table that was never
created reads as ``SimStoreError``, which hides the feature and never reaches a ranked tick. Every write that a second runner or a retry
could repeat is a unique-key insert (``CONFLICT`` means somebody already wrote the same row) or a conditional update.
"""

from __future__ import annotations

from typing import Any, Mapping, Sequence

from modules.sim.league_store import (GAUNTLET_CUTS, GAUNTLET_ENTRANTS, GAUNTLET_RESULTS, GAUNTLET_SCORES, GAUNTLETS, GONE, LeagueStore, _is_id)
from modules.sim.store import CONFLICT, SimStoreError

PAGE = 1000
CHUNK = 200  # ids per ``in.(...)`` filter, so one answer stays under the page size and the address stays short


def chunks(items: Sequence[Any], size: int):
    items = list(items)
    for i in range(0, len(items), size):
        yield items[i:i + size]


class GauntletStore:
    def __init__(self, league_store: LeagueStore) -> None:
        self.leagues = league_store
        self.b = league_store.b

    def _rows(self, table: str, **kw: Any) -> list[dict[str, Any]]:
        rows, err = self.b.select(table, **kw)
        if err:
            raise SimStoreError(err)
        return rows

    def _add(self, table: str, row: Mapping[str, Any]) -> bool:
        ok, err = self.b.insert(table, row)
        if ok:
            return True
        if err == CONFLICT:
            return False
        raise SimStoreError(err)

    def _add_many(self, table: str, rows: Sequence[Mapping[str, Any]]) -> bool:
        """All rows or none; False when some already exist."""

        if not rows:
            return True
        ok, err = self.b.insert_many(table, list(rows))
        if ok:
            return True
        if err == CONFLICT:
            return False
        raise SimStoreError(err)

    def ready(self) -> None:
        for table in (GAUNTLETS, GAUNTLET_ENTRANTS, GAUNTLET_SCORES, GAUNTLET_CUTS, GAUNTLET_RESULTS):
            self._rows(table, limit=1)

    # ------------------------------------------------------------ gauntlets

    def latest(self) -> dict[str, Any] | None:
        rows = self._rows(GAUNTLETS, order="season.desc", limit=1)
        return rows[0] if rows else None

    def get(self, gauntlet_id: str) -> dict[str, Any] | None:
        if not _is_id(str(gauntlet_id)):
            return None
        rows = self._rows(GAUNTLETS, filters={"id": gauntlet_id}, limit=1)
        return rows[0] if rows else None

    def by_season(self, season: int) -> dict[str, Any] | None:
        rows = self._rows(GAUNTLETS, filters={"season": str(int(season))}, limit=1)
        return rows[0] if rows else None

    def by_ids(self, ids: Sequence[str]) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for part in chunks([i for i in ids if _is_id(str(i))], 25):
            out += self._rows(GAUNTLETS, filters={"id": f"in.({','.join(part)})"}, order="season.desc")
        return out

    def running(self) -> list[dict[str, Any]]:
        return self._rows(GAUNTLETS, filters={"status": "in.(open,playing)"}, order="season.asc", limit=20)

    def finished(self, limit: int = 12) -> list[dict[str, Any]]:
        return self._rows(GAUNTLETS, filters={"status": "in.(complete,put_off)"}, order="season.desc", limit=limit)

    def create(self, row: Mapping[str, Any]) -> bool:
        return self._add(GAUNTLETS, row)

    def set(self, gauntlet_id: str, values: Mapping[str, Any], *, where: Mapping[str, str] | None = None) -> bool:
        rows, err = self.b.update(GAUNTLETS, filters={"id": gauntlet_id, **(where or {})}, values=values)
        if err:
            raise SimStoreError(err)
        return bool(rows)

    # ------------------------------------------------------------- entrants

    def entrant(self, gauntlet_id: str, user_id: str) -> dict[str, Any] | None:
        rows = self._rows(GAUNTLET_ENTRANTS, filters={"gauntlet_id": gauntlet_id, "user_id": user_id}, limit=1)
        return rows[0] if rows else None

    def add_entrant(self, row: Mapping[str, Any]) -> bool:
        return self._add(GAUNTLET_ENTRANTS, row)

    def remove_entrant(self, gauntlet_id: str, user_id: str) -> None:
        ok, err = self.b.delete(GAUNTLET_ENTRANTS, filters={"gauntlet_id": gauntlet_id, "user_id": user_id})
        if not ok:
            raise SimStoreError(err)

    def set_entrant_if(self, gauntlet_id: str, user_id: str, where: Mapping[str, str], values: Mapping[str, Any]) -> bool:
        rows, err = self.b.update(GAUNTLET_ENTRANTS, filters={"gauntlet_id": gauntlet_id, "user_id": user_id, **where}, values=values)
        if err:
            raise SimStoreError(err)
        return bool(rows)

    def entrants(self, gauntlet_id: str, *, status: str = "entered") -> list[dict[str, Any]]:
        """Everybody with this status, by account id, a page at a time (the service caps one answer)."""

        out: list[dict[str, Any]] = []
        cursor = ""
        while True:
            filters = {"gauntlet_id": gauntlet_id, "status": status, **({"user_id": f"gt.{cursor}"} if cursor else {})}
            rows = self._rows(GAUNTLET_ENTRANTS, filters=filters, order="user_id.asc", limit=PAGE)
            out += rows
            if len(rows) < PAGE:
                return out
            cursor = str(rows[-1]["user_id"])

    # --------------------------------------------------------------- scores

    def scores(self, gauntlet_id: str, night: int, *, pools: Sequence[int] | None = None, per_pool: int = 10, **filters: str) -> list[dict[str, Any]]:
        """The score rows of one night (all pools, or just the pools listed), in chunks of pools so one answer stays under the page size."""

        base = {"gauntlet_id": gauntlet_id, "night": str(int(night)), **filters}
        if pools is None:
            return self._rows(GAUNTLET_SCORES, filters=base, order="pool_no.asc", limit=PAGE)
        out: list[dict[str, Any]] = []
        for part in chunks(sorted(set(int(p) for p in pools)), max(1, PAGE // max(1, per_pool))):
            out += self._rows(GAUNTLET_SCORES, filters={**base, "pool_no": f"in.({','.join(str(p) for p in part)})"}, limit=PAGE)
        return out

    def add_scores(self, rows: Sequence[Mapping[str, Any]]) -> bool:
        return self._add_many(GAUNTLET_SCORES, rows)

    # ----------------------------------------------------------------- cuts

    def cut(self, gauntlet_id: str, night: int) -> dict[str, Any] | None:
        rows = self._rows(GAUNTLET_CUTS, filters={"gauntlet_id": gauntlet_id, "night": str(int(night))}, limit=1)
        return rows[0] if rows else None

    def last_cut(self, gauntlet_id: str) -> dict[str, Any] | None:
        rows = self._rows(GAUNTLET_CUTS, filters={"gauntlet_id": gauntlet_id}, order="night.desc", limit=1)
        return rows[0] if rows else None

    def add_cut(self, row: Mapping[str, Any]) -> bool:
        return self._add(GAUNTLET_CUTS, row)

    # -------------------------------------------------------------- results

    def result(self, gauntlet_id: str, user_id: str) -> dict[str, Any] | None:
        rows = self._rows(GAUNTLET_RESULTS, filters={"gauntlet_id": gauntlet_id, "user_id": user_id}, limit=1)
        return rows[0] if rows else None

    def results_of(self, user_id: str, limit: int = 24) -> list[dict[str, Any]]:
        return self._rows(GAUNTLET_RESULTS, filters={"user_id": user_id}, order="season.desc", limit=limit)

    def add_results(self, rows: Sequence[Mapping[str, Any]]) -> None:
        """Write every result row that is not there yet. Idempotent: a retry, a second runner or a crash halfway writes only what is missing."""

        for part in chunks(rows, 200):
            if self._add_many(GAUNTLET_RESULTS, part):
                continue
            for row in part:  # some of these exist already: one by one, skipping the ones that do
                self._add(GAUNTLET_RESULTS, row)

    def claim_result(self, gauntlet_id: str, user_id: str, stamp: str) -> dict[str, Any] | None:
        """The result row, to the ONE call that moves it from unread to read; None to every later call and to a person with no result."""

        rows, err = self.b.update(GAUNTLET_RESULTS, filters={"gauntlet_id": gauntlet_id, "user_id": user_id, "claimed_at": "is.null"},
                                  values={"claimed_at": stamp})
        if err:
            raise SimStoreError(err)
        return rows[0] if rows else None

    # ----------------------------------------------------------------- pools

    def pool_members(self, league_ids: Sequence[str]) -> dict[str, list[dict[str, Any]]]:
        return self.leagues.members_of(league_ids)

    def people_by_team(self, league_ids: Sequence[str]) -> dict[tuple[str, str], dict[str, Any]]:
        """``{(league_id, tid): member row}`` for every seat a person who is still in holds."""

        out: dict[tuple[str, str], dict[str, Any]] = {}
        for lid, members in self.pool_members(league_ids).items():
            for m in members:
                if m.get("tid") and m.get("status") not in GONE:
                    out[(lid, str(m["tid"]))] = m
        return out
