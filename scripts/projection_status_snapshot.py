"""Box-timer entry point: snapshot Sleeper status + served projection (default OFF).

    PROJECTION_STATUS_LOG_ENABLED=1 python scripts/projection_status_snapshot.py [--season S --week W] [--dry-run]

Exit codes: 0 ok or disabled (writes nothing); 4 enabled but Supabase env missing;
3 write failed; 2 no regular-season week to log. Runbook: docs/projection_status_log.md.
"""

from __future__ import annotations

import argparse
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from modules import projection_status_log as psl  # noqa: E402

EXIT_OK, EXIT_NO_WEEK, EXIT_WRITE, EXIT_CONFIG = 0, 2, 3, 4


def main(argv: list[str] | None = None, *, environ=None, collect=None, writer=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--season", type=int)
    parser.add_argument("--week", type=int)
    parser.add_argument("--dry-run", action="store_true", help="collect and print the row count, write nothing")
    args = parser.parse_args(argv)

    if not psl.enabled(environ=environ):
        print(f"{psl.FLAG} is off; nothing logged.")
        return EXIT_OK
    config = psl.load_config(environ=environ)
    if not config.configured and not args.dry_run:
        print("projection status log: SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing; nothing written.", file=sys.stderr)
        return EXIT_CONFIG

    season, week = args.season, args.week
    if season is None or week is None:
        from modules import season_clock, sleeper

        season = season if season is not None else sleeper.default_player_stats_season()
        week = week if week is not None else season_clock.nfl_week()
    if not week:
        print("projection status log: no regular-season week to log.", file=sys.stderr)
        return EXIT_NO_WEEK

    rows = (collect or psl.collect_rows)(season, week, captured_at=datetime.now(timezone.utc))
    if args.dry_run:
        print(f"dry run: {len(rows)} rows for {season} week {week}; nothing written.")
        return EXIT_OK
    try:
        written = (writer or psl.write_rows)(config, rows)
    except Exception as exc:  # noqa: BLE001
        print(f"projection status log: write failed: {type(exc).__name__}: {exc}", file=sys.stderr)
        return EXIT_WRITE
    print(f"projection status log: {written} rows for {season} week {week}.")
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
