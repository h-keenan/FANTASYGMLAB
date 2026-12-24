"""Live injury status: Supabase-backed, minutes-fresh, instead of git-backed.

Why: injury status used to travel Sleeper -> commit to data/players.db ->
box autopull -> push sweep, which could take hours when GitHub's cron ran
late. scripts/live_injury_sync.py now writes changes straight to the
``live_injury_status`` table (docs/supabase_live_injury.sql) and this module
holds the pure logic around it:

* ``diff_players``      what changed between the table and a Sleeper dump
* ``fetch_live_rows``   read the table (None = unreachable, never "empty")
* ``apply_live_overlay`` let the push sweep prefer the table when
                         ``LIVE_INJURY_TABLE=1`` (default OFF; unreachable
                         table or flag unset leaves the frame untouched)

Raw Sleeper -> status mapping is NOT duplicated: it is
modules.rankings.normalize_player_record, same as the players.db rebuild.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass
from typing import Any, Mapping

from modules import supabase_http

from modules import app_config

STATUS_TABLE = "live_injury_status"
EVENTS_TABLE = "live_injury_status_events"
FLAG = "LIVE_INJURY_TABLE"
PAGE_SIZE = 1000
REQUEST_TIMEOUT = 15
OVERLAY_CACHE_SECONDS = 15.0

OVERLAY_FETCH_TIMEOUT = 3
OVERLAY_FAILURE_COOLDOWN_SECONDS = 30.0
OVERLAY_STALE_MAX_SECONDS = 300.0

_overlay_cache: dict[str, Any] = {"at": 0.0, "rows": None, "failed_at": -1e9}
_overlay_lock = threading.Lock()


@dataclass(frozen=True)
class SupabaseConfig:
    url: str = ""
    service_role_key: str = ""

    @property
    def configured(self) -> bool:
        return bool(self.url and self.service_role_key)

    def headers(self, prefer: str = "") -> dict[str, str]:
        headers = {
            "apikey": self.service_role_key,
            "Authorization": f"Bearer {self.service_role_key}",
            "Content-Type": "application/json",
        }
        if prefer:
            headers["Prefer"] = prefer
        return headers


def load_config(environ: Mapping[str, Any] | None = None) -> SupabaseConfig:
    return SupabaseConfig(
        url=app_config.config_value("SUPABASE_URL", environ=environ).rstrip("/"),
        service_role_key=app_config.config_value("SUPABASE_SERVICE_ROLE_KEY", environ=environ),
    )


def table_enabled(environ: Mapping[str, Any] | None = None) -> bool:
    return app_config.config_value(FLAG, environ=environ).strip().lower() in {"1", "true", "yes", "on"}


def normalized_key(status: Any, injury_status: Any) -> str:
    """Same text push_triggers keys its dedup id on: injury_status, else roster status, casefolded."""

    text = str(injury_status or "").strip() or str(status or "").strip()
    return text.casefold()


def row_from_sleeper(pid: str, raw: Mapping[str, Any]) -> dict[str, str]:
    from modules.rankings import normalize_player_record  # lazy: heavy import

    record = normalize_player_record(str(pid), dict(raw))
    status = str(record.get("status") or "")
    injury_status = str(record.get("injury_status") or "")
    return {"status": status, "injury_status": injury_status, "normalized_status": normalized_key(status, injury_status)}


def diff_players(
    existing: Mapping[str, Mapping[str, Any]],
    players: Mapping[str, Any],
    *,
    row_builder: Any = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """(rows_to_upsert, events) for ``players`` against ``existing`` table rows.

    ``existing`` empty means the table is being seeded: every player is
    inserted as a baseline (version 0) and NO events are produced, otherwise
    the first run would announce the whole league. After seeding, an unseen
    player is inserted at version 0 and only produces an event when it
    arrives already in a non-blank state. A known player produces a row and
    an event only when its (status, injury_status) pair actually changed;
    event ids derive from (player_id, version), so a retry after a partial
    failure regenerates the same event and the unique key dedups it.
    """

    build = row_builder or row_from_sleeper
    seeding = not existing
    upserts: list[dict[str, Any]] = []
    events: list[dict[str, Any]] = []
    for pid, raw in players.items():
        pid = str(pid)
        if not isinstance(raw, dict):
            continue
        new = build(pid, raw)
        old = existing.get(pid)
        if old is None:
            upserts.append({"player_id": pid, **new, "version": 0})
            if not seeding and new["normalized_status"] not in ("", "active"):
                events.append(_event(pid, 0, {"status": "", "injury_status": "", "normalized_status": ""}, new))
            continue
        if (str(old.get("status") or ""), str(old.get("injury_status") or "")) == (new["status"], new["injury_status"]):
            continue
        version = int(old.get("version") or 0) + 1
        upserts.append({"player_id": pid, **new, "version": version})
        events.append(_event(pid, version, old, new))
    return upserts, events


def _event(pid: str, version: int, old: Mapping[str, Any], new: Mapping[str, Any]) -> dict[str, Any]:
    return {
        "event_key": f"{pid}:{version}",
        "player_id": pid,
        "prev_status": str(old.get("status") or ""),
        "prev_injury_status": str(old.get("injury_status") or ""),
        "prev_normalized_status": str(old.get("normalized_status") or ""),
        "status": new["status"],
        "injury_status": new["injury_status"],
        "normalized_status": new["normalized_status"],
    }


def fetch_live_rows(
    config: SupabaseConfig, *, columns: str = "player_id,status,injury_status,normalized_status,version", timeout: float = REQUEST_TIMEOUT
) -> dict[str, dict[str, Any]] | None:
    """All table rows keyed by player_id, or None when the table cannot be read.

    None (not {}) on any failure so callers can tell "unreachable" from "empty
    table, seed it"; a partial read is also None, never a truncated dict.
    """

    if not config.configured:
        return None
    out: dict[str, dict[str, Any]] = {}
    offset = 0
    try:
        while True:
            resp = supabase_http.get(
                f"{config.url}/rest/v1/{STATUS_TABLE}",
                headers={**config.headers(), "Range-Unit": "items", "Range": f"{offset}-{offset + PAGE_SIZE - 1}"},
                params={"select": columns, "order": "player_id.asc"},
                timeout=timeout,
            )
            resp.raise_for_status()
            page = resp.json()
            if not isinstance(page, list):
                return None
            for row in page:
                out[str(row.get("player_id"))] = row
            if len(page) < PAGE_SIZE:
                return out
            offset += PAGE_SIZE
    except Exception:
        return None


def apply_live_overlay(players_df: Any, *, environ: Mapping[str, Any] | None = None, now: float | None = None) -> Any:
    """Return ``players_df`` with status/injury_status taken from the live table.

    No-op (same object back) unless LIVE_INJURY_TABLE is on, the table is
    reachable and non-empty, and the frame has the columns. Only those two
    columns change; valuation columns are never touched. Results are cached
    for a few seconds so one sweep does not re-read the table per call.
    """

    if not table_enabled(environ) or players_df is None or getattr(players_df, "empty", True):
        return players_df
    if "player_id" not in players_df.columns:
        return players_df
    clock = time.monotonic() if now is None else now
    rows = _overlay_cache["rows"]
    fresh = rows is not None and clock - float(_overlay_cache["at"]) <= OVERLAY_CACHE_SECONDS and now is None
    if not fresh:
        # Request-path safe: one caller refreshes (short timeout), the rest keep serving the last good rows; a failed read
        # starts a cooldown so an unreachable table never costs every request a timeout. Rows older than
        # OVERLAY_STALE_MAX_SECONDS are dropped, falling back to the players.db status.
        in_cooldown = now is None and clock - float(_overlay_cache["failed_at"]) < OVERLAY_FAILURE_COOLDOWN_SECONDS
        if not in_cooldown and _overlay_lock.acquire(blocking=False):
            try:
                fetched = fetch_live_rows(load_config(environ), columns="player_id,status,injury_status", timeout=OVERLAY_FETCH_TIMEOUT)
                if fetched is not None:
                    _overlay_cache.update(at=clock, rows=fetched)
                    rows = fetched
                else:
                    _overlay_cache["failed_at"] = clock
            finally:
                _overlay_lock.release()
        if rows is not None and now is None and clock - float(_overlay_cache["at"]) > OVERLAY_STALE_MAX_SECONDS:
            rows = None
    if not rows:
        return players_df
    frame = players_df.copy()
    ids = frame["player_id"].astype(str)
    for column in ("status", "injury_status"):
        mapping = {pid: str(row.get(column) or "") for pid, row in rows.items()}
        if column in frame.columns:
            frame[column] = ids.map(mapping).where(ids.isin(mapping.keys()), frame[column])
        else:
            frame[column] = ids.map(mapping).fillna("")
    return frame


def clear_overlay_cache() -> None:
    _overlay_cache.update(at=0.0, rows=None, failed_at=-1e9)
