"""Refresh the real-league tables from the public nflverse release files: schedule, final scores, weekly stats, players and rosters.

    python scripts/ingest_real_leagues.py [--season 2026] [--history 3] [--state FILE] [--dry-run] [--save-to DIR]

A timer runs it hourly. It is safe to run any time, any number of times: every write is a no-op when nothing changed, a stats row is
insert-only (a correction is a new row), a game a person marked cancelled stays cancelled, and a file whose ETag has not moved since the
last run (kept in ``--state``, with the fingerprint of every week already stored) is not even read or sent again. It prints one line for every change and ``nothing changed`` otherwise.

Network: only the public nflverse files below (https://github.com/nflverse, CC BY 4.0), with a generic user agent, a size cap and no
credentials. Database: the league tables through the service role in the environment (``SUPABASE_URL``, ``SUPABASE_SERVICE_ROLE_KEY``),
the same as the league timer. ``--dry-run`` uses an in-memory store instead, so nothing remote is touched; ``--save-to DIR`` keeps the
downloaded files there (use an empty folder).

Exit code 0 when every step worked, 1 when a download or a write failed (the other steps still ran).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Mapping

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from modules import fantasy_stats_source as fss  # noqa: E402
from modules.sim import real_clock, real_data, real_pool  # noqa: E402
from modules.sim.league_store import NFL_GAMES, NFL_PLAYER_STATUS, NFL_PLAYERS, NFL_ROSTERS, NFL_WEEK_STATS, InMemoryLeagueBackend  # noqa: E402
from modules.sim.store import CONFLICT, SimStoreError  # noqa: E402

BASE = "https://github.com/nflverse/nflverse-data/releases/download"
URLS = {
    "games": "https://github.com/nflverse/nfldata/raw/master/data/games.csv",
    "players": f"{BASE}/players/players.csv",
    "roster": f"{BASE}/rosters/roster_{{season}}.csv",
    "stats": f"{BASE}/stats_player/stats_player_week_{{season}}.csv.gz",
    "injuries": f"{BASE}/injuries/injuries_{{season}}.csv",
}
REPORT_WORDS = ("Out", "Doubtful", "Questionable")
USER_AGENT = "Mozilla/5.0 (compatible; data-refresh)"
MAX_BYTES = 40 * 1024 * 1024
TIMEOUT = 90.0
HISTORY_YEARS = 3

Fetch = Callable[[str, str], "bytes | None"]  # (name, url) -> the file's bytes, or None when it has not changed since the last run


def now_text() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class Downloader:
    """Plain HTTPS GETs of the nflverse files. ``state`` (a dict, saved by the caller) remembers each file's ETag and hash."""

    def __init__(self, state: dict[str, Any], save_to: str | None = None) -> None:
        self.state, self.save_to = state, save_to
        self.seconds: dict[str, float] = {}

    def __call__(self, name: str, url: str) -> bytes | None:
        if not url.startswith("https://github.com/nflverse/"):
            raise ValueError("only nflverse files are read")
        headers = {"User-Agent": USER_AGENT, "Accept": "*/*"}
        old = self.state.get(url) or {}
        if old.get("etag"):
            headers["If-None-Match"] = old["etag"]
        started = time.monotonic()
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=TIMEOUT) as resp:  # noqa: S310
                raw = resp.read(MAX_BYTES + 1)
                etag = resp.headers.get("ETag") or ""
        except urllib.error.HTTPError as err:
            if err.code == 304:
                self.seconds[name] = round(time.monotonic() - started, 1)
                return None
            raise
        self.seconds[name] = round(time.monotonic() - started, 1)
        if len(raw) > MAX_BYTES:
            raise ValueError(f"{name} is larger than expected")
        digest = hashlib.sha256(raw).hexdigest()
        if old.get("sha256") == digest:  # the file came again unchanged (no ETag, or a new one for the same bytes)
            self.state[url] = {"etag": etag, "sha256": digest}
            return None
        self.state[url] = {"etag": etag, "sha256": digest}
        if self.save_to:
            (Path(self.save_to) / name).write_bytes(raw)
        return raw


# -------------------------------------------------------------------- writers


def _upsert(backend: Any, table: str, key: tuple[str, ...], rows: list[dict[str, Any]], have: Mapping[tuple, Mapping[str, Any]], skip: tuple[str, ...] = ("updated_at",)) -> tuple[int, int]:
    """Insert new rows and update changed ones. Returns (added, changed)."""

    added = changed = 0
    for row in rows:
        k = tuple(row[c] for c in key)
        old = have.get(k)
        if old is None:
            ok, err = backend.insert_many(table, [row])
            if not ok and err != CONFLICT:
                raise SimStoreError(err)
            added += 1
        elif any(old.get(c) != row[c] for c in row if c not in skip):
            _, err = backend.update(table, filters={c: str(row[c]) for c in key}, values=row)
            if err:
                raise SimStoreError(err)
            changed += 1
    return added, changed


def ingest_games(backend: Any, raw: bytes, season: int, stamp: str) -> list[str]:
    rows = fss.read_csv_bytes(raw)
    have = {str(g["game_id"]): g for g in real_data.TableSource(backend).games(season)}
    kept = {gid: str(g.get("reason") or "cancelled") for gid, g in have.items() if g.get("status") == "cancelled"}  # a cancelled game stays cancelled
    games = [g for g in real_clock.games_from_nflverse(rows, updated_at=stamp, cancelled=kept) if g["season"] == season]
    out: list[str] = []
    for g in games:
        old = have.get(g["game_id"])
        what = "new game" if old is None else None
        if old is not None:
            diffs = [k for k in ("kickoff_at", "status", "away_score", "home_score") if old.get(k) != g[k]]
            what = "changed " + ", ".join(diffs) if diffs else None
        if what:
            out.append(f"game {g['game_id']}: {what}" + (f" (kickoff {old.get('kickoff_at')} -> {g['kickoff_at']})" if old and old.get("kickoff_at") != g["kickoff_at"] else ""))
    real_data.save_games(backend, games)
    return out


def ingest_players(backend: Any, raw: bytes, season: int, stamp: str) -> list[str]:
    keep = []
    for r in fss.read_csv_bytes(raw):
        if r.get("position") not in real_pool.POSITIONS or not r.get("gsis_id"):
            continue
        recent = max(real_pool._int(r.get("last_season")), real_pool._int(r.get("rookie_season")), real_pool._int(r.get("draft_year")))
        if recent >= season - HISTORY_YEARS - 1:
            keep.append({**real_pool.player_row(r), "updated_at": stamp})
    have = {(p["gsis_id"],): p for p in real_pool.TablePoolData(backend).players()}
    added, changed = _upsert(backend, NFL_PLAYERS, ("gsis_id",), keep, have)
    return [f"players: {added} new, {changed} changed"] if added or changed else []


def ingest_roster(backend: Any, raw: bytes, season: int, stamp: str) -> list[str]:
    keep = [{**real_pool.roster_row(r, season), "updated_at": stamp} for r in fss.read_csv_bytes(raw) if r.get("position") in real_pool.POSITIONS and r.get("gsis_id")]
    have = {(season, r["gsis_id"]): r for r in real_pool.TablePoolData(backend).roster(season)}
    added, changed = _upsert(backend, NFL_ROSTERS, ("season", "gsis_id"), keep, have)
    return [f"roster {season}: {added} new, {changed} changed"] if added or changed else []


def ingest_injuries(backend: Any, raw: bytes, season: int, stamp: str) -> list[str]:
    """The weekly injury report (``injuries_<season>.csv``) into ``nfl_player_status``: one row per player and week, the words of the report. A
    player who dropped off a week's list gets his row cleared (an empty status), so an old "Out" never lingers. Only public report words are kept."""

    by_week: dict[int, dict[str, str]] = {}
    for r in fss.read_csv_bytes(raw):
        if str(r.get("season_type") or "REG") != "REG" or not r.get("gsis_id"):
            continue
        word = str(r.get("report_status") or "").strip()
        week = real_pool._int(r.get("week"))
        if week and word in REPORT_WORDS:
            by_week.setdefault(week, {})[str(r["gsis_id"])] = word
    pool = real_pool.TablePoolData(backend)
    added = changed = 0
    for week in range(1, max(by_week, default=0) + 1):
        have = {(season, week, r["gsis_id"]): r for r in pool._all(NFL_PLAYER_STATUS, "gsis_id", {"season": str(season), "week": str(week)})}
        now = by_week.get(week, {})
        rows = [{"season": season, "week": week, "gsis_id": pid, "status": word, "source": "nflverse", "updated_at": stamp} for pid, word in sorted(now.items())]
        rows += [{"season": season, "week": week, "gsis_id": k[2], "status": "", "source": "nflverse", "updated_at": stamp} for k, r in sorted(have.items()) if k[2] not in now and r.get("status")]
        a, c = _upsert(backend, NFL_PLAYER_STATUS, ("season", "week", "gsis_id"), rows, have)
        added, changed = added + a, changed + c
    return [f"injuries {season}: {added} new, {changed} changed"] if added or changed else []


def save_week(backend: Any, snap: fss.WeekSnapshot, final: bool) -> str:
    """Insert one week's stats. Returns ``new``, ``final`` (the same stats, now that the week is over) or ``same``."""

    if real_data.save_week_stats(backend, snap, final=final):
        return "new"
    if final:
        rows, err = backend.update(NFL_WEEK_STATS, filters={"season": str(snap.season), "week": str(snap.week), "fingerprint": snap.fingerprint, "final": "false"}, values={"final": True})
        if err:
            raise SimStoreError(err)
        if rows:
            return "final"
    return "same"


def ingest_stats(backend: Any, raw: bytes, game_rows: list[dict[str, str]], season: int, stamp: str, memo: dict[str, str] | None = None) -> list[str]:
    rows = fss.read_csv_bytes(raw)
    source = fss.NflverseSource(rows, game_rows, retrieved_at=stamp)
    by_week: dict[int, list[Mapping[str, Any]]] = {}
    for g in real_clock.games_from_nflverse(game_rows):
        if g["season"] == season:
            by_week.setdefault(g["week"], []).append(g)
    weeks = sorted({real_pool._int(r.get("week")) for r in rows if real_pool._int(r.get("season")) == season and str(r.get("season_type") or "REG") == "REG"})
    out: list[str] = []
    for week in weeks:
        games = by_week.get(week, [])
        final = bool(games) and all(g["status"] in ("final", "cancelled") for g in games)
        snap = source.fetch_week(season, week)
        key, seen = f"{season}:{week}", f"{snap.fingerprint}:{final}"
        if memo is not None and memo.get(key) == seen:  # this very week, as it is now, was stored by an earlier run
            continue
        did = save_week(backend, snap, final)
        if memo is not None:
            memo[key] = seen
        if did != "same":
            out.append(f"stats {season} week {week}: {'stored' if did == 'new' else 'marked final'}{' (final)' if final and did == 'new' else ' (not final yet)' if not final else ''}")
    return out


# ------------------------------------------------------------------------ run


def run(backend: Any, fetch: Fetch, *, season: int, history: int = HISTORY_YEARS, stamp: str | None = None, log: Callable[[str], None] = print,
        memo: dict[str, str] | None = None) -> dict[str, Any]:
    """One refresh. Every step is separate: a failure in one is reported and the others still run. Returns ``{"changes": [...], "errors": [...]}``."""

    stamp = stamp or now_text()
    changes: list[str] = []
    errors: list[str] = []
    game_raw: bytes | None = None
    game_rows: list[dict[str, str]] | None = None

    def step(name: str, call: Callable[[], list[str]]) -> None:
        try:
            got = call()
        except (SimStoreError, OSError, ValueError, urllib.error.URLError) as exc:
            errors.append(f"{name}: {type(exc).__name__}: {exc}"[:200])
            return
        changes.extend(got)

    try:
        game_raw = fetch("games.csv", URLS["games"])
    except (OSError, ValueError, urllib.error.URLError) as exc:
        errors.append(f"games download: {type(exc).__name__}"[:200])
    if game_raw is not None:
        game_rows = fss.read_csv_bytes(game_raw)
        step("games", lambda: ingest_games(backend, game_raw, season, stamp))
    if game_rows is None:  # unchanged since the last run (or failed): the stats steps still need the schedule for points allowed and finals
        rows, err = backend.select(NFL_GAMES, filters={"season": str(season)})
        if err:
            errors.append("games read: " + err[:100])
        have = rows if not err else []
        game_rows = [{"game_id": g["game_id"], "season": str(g["season"]), "week": str(g["week"]), "game_type": "REG", "away_team": g["away_team"], "home_team": g["home_team"],
                      "away_score": "" if g.get("away_score") is None else str(g["away_score"]), "home_score": "" if g.get("home_score") is None else str(g["home_score"]),
                      "gameday": "", "gametime": ""} for g in have]
    for name, key, call in (("players.csv", "players", lambda raw: ingest_players(backend, raw, season, stamp)),
                            (f"roster_{season}.csv", "roster", lambda raw: ingest_roster(backend, raw, season, stamp)),
                            (f"injuries_{season}.csv", "injuries", lambda raw: ingest_injuries(backend, raw, season, stamp))):
        try:
            raw = fetch(name, URLS[key].format(season=season))
        except (OSError, ValueError, urllib.error.URLError) as exc:
            errors.append(f"{name} download: {type(exc).__name__}"[:200])
            continue
        if raw is not None:
            step(name, lambda raw=raw, call=call: call(raw))
    for year in range(season, season - history - 1, -1):
        name = f"stats_player_week_{year}.csv.gz"
        try:
            raw = fetch(name, URLS["stats"].format(season=year))
        except (OSError, ValueError, urllib.error.URLError) as exc:
            errors.append(f"{name} download: {type(exc).__name__}"[:200])
            continue
        if raw is not None:
            step(name, lambda raw=raw, year=year: ingest_stats(backend, raw, game_rows or [], year, stamp, memo))
    for line in changes or ["nothing changed"]:
        log(line)
    for line in errors:
        log("ERROR " + line)
    return {"changes": changes, "errors": errors}


def _backend(environ: Mapping[str, str]) -> Any:
    from modules.sim import league_worker

    return league_worker.real_store(environ).b


def main(argv: list[str] | None = None, *, environ: Mapping[str, str] | None = None, fetch: Fetch | None = None, backend: Any = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--season", type=int, default=0, help="the season to follow (default: this year, or last year before March)")
    ap.add_argument("--history", type=int, default=HISTORY_YEARS)
    ap.add_argument("--state", default="", help="a small JSON file remembering each file's ETag, so unchanged files are skipped")
    ap.add_argument("--dry-run", action="store_true", help="use an in-memory store: nothing remote is read or written")
    ap.add_argument("--save-to", default="", help="keep the downloaded files in this (empty) folder")
    args = ap.parse_args(argv)
    env = environ if environ is not None else os.environ
    today = datetime.now(timezone.utc)
    season = args.season or (today.year if today.month >= 3 else today.year - 1)
    state: dict[str, Any] = {}
    if args.state and os.path.exists(args.state):
        try:
            state = json.loads(Path(args.state).read_text())
        except ValueError:
            state = {}
    if args.save_to:
        Path(args.save_to).mkdir(parents=True, exist_ok=True)
    dl = fetch or Downloader(state, args.save_to or None)
    started = time.monotonic()
    if backend is None:
        backend = InMemoryLeagueBackend() if args.dry_run else _backend(env)
    result = run(backend, dl, season=season, history=args.history, memo=state.setdefault("stored", {}))
    if isinstance(dl, Downloader):
        print(f"downloads: {dl.seconds}; total {round(time.monotonic() - started, 1)} s")
    if args.state and not result["errors"]:
        Path(args.state).write_text(json.dumps(state, sort_keys=True))
    return 1 if result["errors"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
