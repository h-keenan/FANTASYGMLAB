"""Read-only scoring of the projection status log (no model changes, no network).

    python scripts/projection_status_score.py snapshots.csv actuals.csv

snapshots.csv: export of projection_status_snapshots (needs captured_at, season, week,
player_id, sleeper_status, sleeper_injury_status, point_estimate, zero_reason).
actuals.csv: season, week, player_id, played (1/0 or true/false), optionally points.

Prints (1) false-zero rate: snapshots where the model served an availability zero and the
player played anyway, and (2) the share of players whose status changed between the
first (Tuesday) and last (Friday-or-later) snapshot of a week.
"""

from __future__ import annotations

import csv
import sys
from collections import defaultdict

_TRUE = {"1", "true", "yes", "y", "t"}


def _played(value: str) -> bool:
    return str(value).strip().lower() in _TRUE


def _read(path: str) -> list[dict[str, str]]:
    with open(path, newline="", encoding="utf-8") as handle:
        return list(csv.DictReader(handle))


def score(snapshots: list[dict[str, str]], actuals: list[dict[str, str]]) -> dict[str, float | int]:
    played = {(r["season"], r["week"], r["player_id"]): _played(r.get("played", "")) for r in actuals}
    zeros = fz = 0
    by_player: dict[tuple, list[dict[str, str]]] = defaultdict(list)
    for r in snapshots:
        key = (r["season"], r["week"], r["player_id"])
        by_player[key].append(r)
        if (r.get("zero_reason") or "").strip() and key in played:
            zeros += 1
            fz += played[key]
    changed = comparable = 0
    for rows in by_player.values():
        if len(rows) < 2:
            continue
        rows = sorted(rows, key=lambda x: x["captured_at"])
        first, last = rows[0], rows[-1]
        comparable += 1
        sig = lambda x: (x.get("sleeper_status", ""), x.get("sleeper_injury_status", ""))  # noqa: E731
        changed += sig(first) != sig(last)
    return {
        "zero_snapshots_scored": zeros,
        "false_zeros": fz,
        "false_zero_rate": round(fz / zeros, 4) if zeros else 0.0,
        "players_with_two_snapshots": comparable,
        "status_changed_first_to_last": changed,
        "status_change_rate": round(changed / comparable, 4) if comparable else 0.0,
    }


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    for k, v in score(_read(sys.argv[1]), _read(sys.argv[2])).items():
        print(f"{k}: {v}")
