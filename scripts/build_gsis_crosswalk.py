"""Rebuild data/gsis_crosswalk.csv (Sleeper id -> NFL gsis_id) from free sources.

    python scripts/build_gsis_crosswalk.py --report   # fetch, print coverage before/after, write nothing
    python scripts/build_gsis_crosswalk.py            # fetch + write data/gsis_crosswalk.csv

Fetch failures of the optional tables degrade to the Sleeper dump alone (never
an error, never a guess). See modules/gsis_id_crosswalk.py for the match rules.
Never touches data/players.db.
"""

from __future__ import annotations

import csv
import io
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from modules import gsis_id_crosswalk as X  # noqa: E402

ROSTER_URL = "https://github.com/nflverse/nflverse-data/releases/download/rosters/roster_{season}.csv"
DP_URL = "https://raw.githubusercontent.com/dynastyprocess/data/master/files/db_playerids.csv"


def _get_csv(url: str) -> list[dict[str, str]]:
    import requests

    resp = requests.get(url, timeout=60)
    resp.raise_for_status()
    return list(csv.DictReader(io.StringIO(resp.content.decode("utf-8"))))


def fetch_sources(season: int) -> tuple[list[dict], list[dict], list[str]]:
    notes: list[str] = []
    rosters: list[dict] = []
    for s in (season, season - 1):
        try:
            rosters += _get_csv(ROSTER_URL.format(season=s))
        except Exception as exc:  # noqa: BLE001
            notes.append(f"nflverse roster {s} unavailable: {type(exc).__name__}")
    try:
        dp = _get_csv(DP_URL)
        dp = [r for r in dp if r.get("gsis_id")]
        # the id table lists a sleeper/espn/yahoo id for one player; duplicates are dropped by _Table logic
    except Exception as exc:  # noqa: BLE001
        dp = []
        notes.append(f"dynastyprocess db_playerids unavailable: {type(exc).__name__}")
    return rosters, dp, notes


def main(argv: list[str]) -> int:
    from modules import nflverse_injury_reports as nir

    dump = json.loads((ROOT / "data" / "sleeper_players.json").read_text(encoding="utf-8"))
    rosters, dp, notes = fetch_sources(nir.current_season_now())
    rows = X.build_crosswalk(dump, rosters, dp)
    print(json.dumps({"before_sleeper_dump_only_active_with_team": X.dump_coverage(dump), "after_active_with_team": X.coverage(rows, only_ids=X.active_ids(dump)), "notes": notes}, indent=2))
    if "--report" in argv:
        return 0
    if not rosters and not dp:
        print("no external id tables fetched; leaving committed crosswalk untouched", file=sys.stderr)
        return 0
    print("changed" if X.write_crosswalk(ROOT / X.CROSSWALK_PATH, rows) else "unchanged")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
