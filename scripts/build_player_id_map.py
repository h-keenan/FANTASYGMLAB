"""Rebuild data/player_id_map.csv, FantasyDesk's own cross-platform player-id map.

    python scripts/build_player_id_map.py --report   # fetch, print coverage, write nothing
    python scripts/build_player_id_map.py            # fetch + write data/player_id_map.csv
    python scripts/build_player_id_map.py --from-dir DIR   # read roster_<season>.csv / players.csv from DIR (offline)
    python scripts/build_player_id_map.py --push     # CI: write, commit and fast-forward push to main (built-in GITHUB_TOKEN)

Sources: data/sleeper_players.json (Sleeper's public dump) and the nflverse
``rosters`` / ``players`` releases (CC BY 4.0). Rules: modules/player_id_map.py.
If neither nflverse table can be fetched the committed map is left untouched.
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

from modules import player_id_map as M  # noqa: E402

ROSTER_URL = "https://github.com/nflverse/nflverse-data/releases/download/rosters/roster_{season}.csv"
PLAYERS_URL = "https://github.com/nflverse/nflverse-data/releases/download/players/players.csv"


def _parse(text: str) -> list[dict[str, str]]:
    return list(csv.DictReader(io.StringIO(text)))


def _get_csv(url: str) -> list[dict[str, str]]:
    import requests

    resp = requests.get(url, timeout=90)
    resp.raise_for_status()
    return _parse(resp.content.decode("utf-8"))


def fetch_sources(season: int, from_dir: Path | None = None) -> tuple[list[dict], list[dict], list[str]]:
    notes: list[str] = []
    rosters: list[dict] = []
    players: list[dict] = []
    for s in (season, season - 1):
        try:
            if from_dir:
                rosters += _parse((from_dir / f"roster_{s}.csv").read_text(encoding="utf-8"))
            else:
                rosters += _get_csv(ROSTER_URL.format(season=s))
        except Exception as exc:  # noqa: BLE001
            notes.append(f"nflverse roster {s} unavailable: {type(exc).__name__}")
    try:
        players = _parse((from_dir / "players.csv").read_text(encoding="utf-8")) if from_dir else _get_csv(PLAYERS_URL)
    except Exception as exc:  # noqa: BLE001
        notes.append(f"nflverse players unavailable: {type(exc).__name__}")
    return rosters, players, notes


def commit_and_push(push_url: str | None) -> int:
    import os

    from scripts.refresh_and_commit_players_db import _run_git

    env = dict(os.environ, GIT_AUTHOR_NAME="FantasyDesk Player ID Map Bot", GIT_AUTHOR_EMAIL="player-id-map-bot@users.noreply.github.com",
               GIT_COMMITTER_NAME="FantasyDesk Player ID Map Bot", GIT_COMMITTER_EMAIL="player-id-map-bot@users.noreply.github.com")
    if _run_git(ROOT, ["add", M.MAP_PATH]).returncode != 0:
        return 1
    if _run_git(ROOT, ["diff", "--cached", "--quiet"]).returncode == 0:
        print("nothing staged; no commit")
        return 0
    msg = "chore(data): daily player id map\n\nSleeper public dump + nflverse rosters/players (CC BY 4.0, nflverse)."
    if _run_git(ROOT, ["commit", "-m", msg], env=env).returncode != 0 or not push_url:
        print("commit failed or no GITHUB_PUSH_TOKEN", file=sys.stderr)
        return 1
    if _run_git(ROOT, ["push", push_url, "HEAD:main"]).returncode != 0:
        print("git push failed (non-fast-forward or auth)", file=sys.stderr)  # never print stderr: it can echo the token URL
        return 1
    print("pushed player id map")
    return 0


def main(argv: list[str]) -> int:
    if "--push" in argv:
        import os

        from scripts.refresh_and_commit_players_db import DEFAULT_REPO_SLUG, sync_to_latest_branch

        token = os.environ.get("GITHUB_PUSH_TOKEN", "").strip()
        slug = os.environ.get("GITHUB_REPO_SLUG", DEFAULT_REPO_SLUG).strip()
        url = f"https://x-access-token:{token}@github.com/{slug}.git" if token else None
        for _ in range(3):
            if not sync_to_latest_branch(ROOT, "origin", "main"):
                return 1
            code = main([a for a in argv if a != "--push"])
            if code != 0:
                return code
            if commit_and_push(url) == 0:
                return 0
        return 1

    from modules import nflverse_injury_reports as nir

    from_dir = Path(argv[argv.index("--from-dir") + 1]) if "--from-dir" in argv else None
    dump = json.loads((ROOT / "data" / "sleeper_players.json").read_text(encoding="utf-8"))
    rosters, players, notes = fetch_sources(nir.current_season_now(), from_dir)
    rows = M.build_player_id_map(dump, rosters, players)
    cov = M.coverage(rows, only_ids=M.active_ids(dump))
    print(json.dumps({"rows": len(rows), "active_with_team_coverage_pct": {f: {p: v["pct"] for p, v in per.items()} for f, per in cov.items()}, "notes": notes}, indent=2))
    if "--report" in argv:
        return 0
    if not rosters:
        print("no nflverse roster table fetched; leaving the committed map untouched", file=sys.stderr)
        return 1  # fail loudly (the scheduled workflow opens an alert); the committed map is untouched
    print("changed" if M.write_map(ROOT / M.MAP_PATH, rows) else "unchanged")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
