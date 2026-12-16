"""Minute-cadence injury sync: Sleeper -> Supabase ``live_injury_status`` -> push sweep.

Replaces the slow path (Sleeper -> commit players.db -> box autopull -> sweep)
for time-sensitive injury alerts. Safe to run every minute:

* no git commit, no players.db write (only the usual Sleeper dump cache file);
* upserts ONLY changed rows, plus one durable event per change;
* a Sleeper or Supabase hiccup keeps the last good state and exits non-zero
  without touching anything;
* when a change is push-worthy it runs the push sweep in-process under the
  shared lock (dedup `injury:{player_id}:{status}`, quiet hours, caps are the
  sweep's own, unchanged).

Exit codes: 0 ok (incl. no changes, sweep busy); 2 Sleeper fetch failed;
3 Supabase unreachable/write failed; 4 not configured. 

    python scripts/live_injury_sync.py              # real run
    python scripts/live_injury_sync.py --dry-run    # fetch + diff + print, write nothing, no sweep
    python scripts/live_injury_sync.py --no-sweep   # write table, skip the sweep trigger

Reads SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY from the environment. Applying
docs/supabase_live_injury.sql is a manual step (see docs/live_injury_alerts.md).
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

import requests

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from modules import injury_status, live_injury  # noqa: E402

EXIT_OK, EXIT_SLEEPER, EXIT_SUPABASE, EXIT_CONFIG = 0, 2, 3, 4
STATE_DIR_ENV = "LIVE_INJURY_STATE_DIR"
DEFAULT_STATE_DIR = "/var/tmp/dynastygm"
STATE_FILE = "live_injury_last_ok.json"
WRITE_CHUNK = 500


def state_path() -> Path:
    return Path(os.environ.get(STATE_DIR_ENV, "").strip() or DEFAULT_STATE_DIR) / STATE_FILE


def write_last_ok(info: dict[str, Any]) -> None:
    """Heartbeat for the watchdog. Best effort: a read-only disk must not fail the sync."""

    try:
        path = state_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(info), encoding="utf-8")
        os.replace(tmp, path)
    except OSError as exc:
        print(f"could not write heartbeat: {exc}", file=sys.stderr)


def fetch_sleeper_players() -> dict[str, Any] | None:
    """Fresh Sleeper dump or None. Uses the conditional-GET downloader directly so a
    failure can never be masked by a stale disk cache (which could look like a
    status regression against the newer table)."""

    from modules import sleeper

    try:
        players = sleeper._download_players()  # noqa: SLF001 - raises on any failure, unlike get_players()
    except Exception as exc:  # noqa: BLE001
        print(f"sleeper fetch failed: {type(exc).__name__}: {exc}", file=sys.stderr)
        return None
    return players if isinstance(players, dict) and players else None


def _post(config: live_injury.SupabaseConfig, table: str, rows: list[dict[str, Any]], *, prefer: str, on_conflict: str) -> None:
    for start in range(0, len(rows), WRITE_CHUNK):
        resp = requests.post(
            f"{config.url}/rest/v1/{table}",
            headers=config.headers(prefer),
            params={"on_conflict": on_conflict},
            data=json.dumps(rows[start : start + WRITE_CHUNK]),
            timeout=30,
        )
        resp.raise_for_status()


def write_changes(config: live_injury.SupabaseConfig, upserts: list[dict[str, Any]], events: list[dict[str, Any]], *, fetched_at: str, now_iso: str) -> None:
    """Events first (ignore-duplicates on event_key), then rows. If the row write
    fails after the events landed, the next run recomputes the same version, so
    the same event_key is regenerated and deduped: no duplicate, no lost event."""

    if events:
        stamped = [{**e, "sleeper_fetched_at": fetched_at, "detected_at": now_iso} for e in events]
        _post(config, live_injury.EVENTS_TABLE, stamped, prefer="resolution=ignore-duplicates,return=minimal", on_conflict="event_key")
    if upserts:
        stamped = [{**u, "updated_at": now_iso, "source_changed_at": now_iso} for u in upserts]
        _post(config, live_injury.STATUS_TABLE, stamped, prefer="resolution=merge-duplicates,return=minimal", on_conflict="player_id")


def is_push_worthy(event: dict[str, Any]) -> bool:
    """Only an unavailable status can produce an injury push, so only those trigger a sweep."""

    return bool(injury_status.is_unavailable(event.get("status"), event.get("injury_status")))


def mark_sweep_done(config: live_injury.SupabaseConfig, event_keys: list[str], *, pushes_sent: int, done_iso: str) -> None:
    """Record sweep completion on the events (latency measurement). Best effort."""

    for key in event_keys:
        try:
            requests.patch(
                f"{config.url}/rest/v1/{live_injury.EVENTS_TABLE}",
                headers=config.headers("return=minimal"),
                params={"event_key": f"eq.{key}"},
                data=json.dumps({"sweep_completed_at": done_iso, "sweep_pushes_sent": pushes_sent}),
                timeout=15,
            ).raise_for_status()
        except Exception as exc:  # noqa: BLE001
            print(f"could not stamp sweep completion on {key}: {exc}", file=sys.stderr)


def default_sweep() -> tuple[dict[str, Any], int] | None:
    """Run the push sweep in-process under the shared lock; None when another sweep holds it."""

    from scripts import run_push_trigger_sweep

    try:
        return run_push_trigger_sweep.run_locked()
    except run_push_trigger_sweep.SweepLocked:
        return None


def run(
    *,
    dry_run: bool = False,
    no_sweep: bool = False,
    environ: dict[str, Any] | None = None,
    fetch: Callable[[], dict[str, Any] | None] = fetch_sleeper_players,
    sweep: Callable[[], tuple[dict[str, Any], int] | None] = default_sweep,
    clock: Callable[[], datetime] = lambda: datetime.now(timezone.utc),
) -> tuple[int, dict[str, Any]]:
    started = time.monotonic()
    config = live_injury.load_config(environ)
    summary: dict[str, Any] = {"ok": False, "dry_run": dry_run}
    if not config.configured:
        summary["error"] = "SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set"
        return EXIT_CONFIG, summary

    players = fetch()
    fetched_dt = clock()
    if not players:
        summary["error"] = "sleeper fetch failed; kept last good state"
        return EXIT_SLEEPER, summary
    existing = live_injury.fetch_live_rows(config)
    if existing is None:
        summary["error"] = "live_injury_status unreachable; wrote nothing"
        return EXIT_SUPABASE, summary

    upserts, events = live_injury.diff_players(existing, players)
    summary.update(players=len(players), seeding=not existing, changed=len(upserts), events=len(events))
    fetched_iso = fetched_dt.isoformat()
    now_iso = clock().isoformat()

    if dry_run:
        summary["ok"] = True
        summary["would_write"] = [
            {"player_id": e["player_id"], "from": e["prev_normalized_status"], "to": e["normalized_status"]} for e in events[:20]
        ]
        return EXIT_OK, summary

    try:
        write_changes(config, upserts, events, fetched_at=fetched_iso, now_iso=now_iso)
    except Exception as exc:  # noqa: BLE001
        summary["error"] = f"supabase write failed: {type(exc).__name__}"
        return EXIT_SUPABASE, summary

    worthy = [e for e in events if is_push_worthy(e)]
    summary["push_worthy"] = len(worthy)
    if worthy and not no_sweep:
        try:
            result = sweep()
        except Exception as exc:  # noqa: BLE001 - table is already updated; the box timer sweep still catches up
            result = None
            summary["sweep_error"] = f"{type(exc).__name__}: {exc}"
        if result is None:
            summary["sweep"] = "skipped (busy or failed); the 2-minute sweep timer will deliver"
        else:
            payload, code = result
            done = clock()
            sent = int((payload.get("briefing_sweep") or {}).get("pushes_sent") or 0)
            summary.update(sweep="ran", sweep_exit=code, pushes_sent=sent)
            mark_sweep_done(config, [e["event_key"] for e in worthy], pushes_sent=sent, done_iso=done.isoformat())
            summary["fetch_to_sweep_done_seconds"] = round((done - fetched_dt).total_seconds(), 1)

    summary["ok"] = True
    summary["runtime_seconds"] = round(time.monotonic() - started, 1)
    write_last_ok({"at": clock().isoformat(), "epoch": time.time(), **{k: summary.get(k) for k in ("players", "changed", "events")}})
    return EXIT_OK, summary


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--dry-run", action="store_true", help="fetch and diff only; write nothing, no sweep, no heartbeat")
    parser.add_argument("--no-sweep", action="store_true", help="update the table but do not trigger the push sweep")
    args = parser.parse_args(argv)
    try:
        code, summary = run(dry_run=args.dry_run, no_sweep=args.no_sweep)
    except Exception as exc:  # noqa: BLE001 - never crash the timer with a traceback storm
        code, summary = EXIT_SUPABASE, {"ok": False, "error": f"unexpected {type(exc).__name__}: {exc}"}
    print("live_injury_sync " + json.dumps(summary, sort_keys=True))
    return code


if __name__ == "__main__":
    raise SystemExit(main())
