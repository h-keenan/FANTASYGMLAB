"""Per-player injury record for the Player Quick View: the current injury
line plus a per-season history of stints and games missed.

Data (nothing new is fetched or stored): the official nflverse weekly injury
reports already committed under ``data/injury_history/nflverse_reports_<season>
.csv.gz`` (modules/nflverse_injury_reports.py), which carry each team/player/
week's FINAL game-status designation and the reported injury. A regular-season
week whose final designation is "Out" is a missed game. "Doubtful" and
"Questionable" are not counted: a designation is not a missed game, and we hold
no snap/game logs that could prove the player sat. A bye week is not a missed
game: it has no report, and a stint bridges exactly one such gap (a week where
the player's own team filed no report at all).

The per-season index is parsed once per file change (mtime + size) and shared
by every request in the process.

Pure functions below take rows/mappings and never touch the network, so the
derivation is tested from small fixtures.
"""

from __future__ import annotations

from collections import Counter
from pathlib import Path
from typing import Any, Iterable, Mapping, Sequence

from modules import injury_history
from modules import nflverse_injury_reports as reports
from modules import player_availability

MISSED_STATUS = "out"
SOURCE_TEXT = "Official NFL injury reports (nflverse, CC BY 4.0)"
METHOD_NOTE = "Games missed = regular-season weeks the final report listed him Out. Doubtful and Questionable are not counted."

_PRACTICE_SHORT = {
    "did not participate in practice": "Did not practice",
    "limited participation in practice": "Limited in practice",
    "full participation in practice": "Full practice",
}


def _text(value: Any) -> str:
    if value is None:
        return ""
    text = str(value).strip()
    return "" if text.lower() in {"nan", "none", "null"} else text


def _week(row: Mapping[str, Any]) -> int | None:
    try:
        return int(str(row.get("week", "")).strip())
    except (TypeError, ValueError):
        return None


def _injury_label(row: Mapping[str, Any]) -> str:
    """The reported injury for one report row; "Not injury related" reasons
    (rest, coach's decision) are not an injury."""

    for key in ("report_primary_injury", "practice_primary_injury"):
        value = _text(row.get(key))
        if value and not value.lower().startswith("not injury related"):
            return value
    return ""


class SeasonReports:
    """One season's regular-season reports, indexed for lookups."""

    def __init__(self, season: int, rows: Iterable[Mapping[str, Any]]):
        self.season = season
        self.by_sleeper: dict[str, list[Mapping[str, Any]]] = {}
        self.by_gsis: dict[str, list[Mapping[str, Any]]] = {}
        self.team_weeks: dict[str, set[int]] = {}
        for row in rows:
            if _text(row.get("season_type")).upper() not in {"", "REG"}:
                continue
            week = _week(row)
            if week is None:
                continue
            team = _text(row.get("team")).upper()
            if team:
                self.team_weeks.setdefault(team, set()).add(week)
            sid, gsis = _text(row.get("sleeper_id")), _text(row.get("gsis_id"))
            if sid:
                self.by_sleeper.setdefault(sid, []).append(row)
            if gsis:
                self.by_gsis.setdefault(gsis, []).append(row)

    def player_rows(self, sleeper_id: str, gsis_id: str) -> list[Mapping[str, Any]]:
        merged: dict[int, Mapping[str, Any]] = {}
        # The same player can be reachable by both keys; one row per week wins.
        for row in (*self.by_sleeper.get(sleeper_id, ()), *(self.by_gsis.get(gsis_id, ()) if gsis_id else ())):
            week = _week(row)
            if week is not None:
                merged.setdefault(week, row)
        return [merged[w] for w in sorted(merged)]


_CACHE: dict[Path, tuple[tuple[int, int], SeasonReports]] = {}


def load_season(root: Path, season: int) -> SeasonReports | None:
    """The season's report index, cached per file version; None when absent."""

    path = reports.report_path(root, season)
    try:
        stat = path.stat()
    except OSError:
        return None
    version = (stat.st_mtime_ns, stat.st_size)
    cached = _CACHE.get(path)
    if cached and cached[0] == version:
        return cached[1]
    try:
        rows = reports.read_existing(path)
    except Exception:
        return None
    index = SeasonReports(season, rows)
    _CACHE[path] = (version, index)
    return index


# --- FantasyDesk's own Sleeper status snapshots (data/injury_history/snapshots_<season>.csv) ---------------------
# The official reports drop players on IR, so for the current season we also read our own twice-weekly snapshots.
# Keys are Sleeper ids (the same ids as the route's player_id). A snapshot lists only players who are NOT fully
# healthy, so for a week we hold a snapshot for, absence means healthy; a week with no snapshot is UNKNOWN.
# A snapshot week counts as missed when the player's latest snapshot that week shows IR, PUP, Out or Doubtful
# (the designations that mean he is not expected to play). Questionable (practice-report-only) never counts.
SNAPSHOT_MISSED = {"ir": "IR", "pup": "PUP", "out": "Out", "doubtful": "Doubtful"}
SNAPSHOT_METHOD_NOTE = (
    "This season also uses FantasyDesk's own twice-weekly status snapshots: a week counts when his latest snapshot "
    "that week was IR, PUP, Out or Doubtful. Weeks with no snapshot are unknown, not healthy."
)


class SeasonSnapshots:
    """One season's snapshots: covered weeks, plus each player's latest row per week."""

    def __init__(self, season: int, snapshot_rows: Iterable[Mapping[str, Any]], index_rows: Iterable[Mapping[str, Any]]):
        self.season = season
        self.covered_weeks: set[int] = set()
        self.by_player: dict[str, dict[int, Mapping[str, Any]]] = {}
        for row in index_rows:
            week = _week(row)
            if week is not None and _text(row.get("season")) in {"", str(season)}:
                self.covered_weeks.add(week)
        # (captured_at, key) orders snapshots; the latest in a week carries the final designation.
        for row in sorted(snapshot_rows, key=lambda r: _text(r.get("captured_at"))):
            week, pid = _week(row), _text(row.get("player_id"))
            if week is None or not pid or _text(row.get("season")) not in {"", str(season)}:
                continue
            self.covered_weeks.add(week)
            self.by_player.setdefault(pid, {})[week] = row

    def player_weeks(self, sleeper_id: str) -> dict[int, Mapping[str, Any]]:
        return self.by_player.get(str(sleeper_id), {})


_SNAP_CACHE: dict[Path, tuple[tuple, SeasonSnapshots]] = {}


def load_snapshots(root: Path, season: int) -> SeasonSnapshots | None:
    path = injury_history.snapshots_path(root, season)
    index_path = injury_history.index_path(root)
    try:
        st = path.stat()
        ist = index_path.stat() if index_path.exists() else None
    except OSError:
        return None
    version = (st.st_mtime_ns, st.st_size, ist.st_mtime_ns if ist else 0, ist.st_size if ist else 0)
    cached = _SNAP_CACHE.get(path)
    if cached and cached[0] == version:
        return cached[1]
    try:
        loaded = SeasonSnapshots(season, injury_history.read_rows(path), injury_history.read_rows(index_path))
    except Exception:
        return None
    _SNAP_CACHE[path] = (version, loaded)
    return loaded


def _snapshot_status(row: Mapping[str, Any]) -> str | None:
    """The countable designation of one snapshot row, or None."""

    for key in ("injury_status", "status"):
        label = SNAPSHOT_MISSED.get(_text(row.get(key)).lower())
        if label:
            return label
    return None


def build_snapshot_season(
    sleeper_id: str,
    snaps: SeasonSnapshots,
    nflverse_rows: Sequence[Mapping[str, Any]],
    team_weeks: Mapping[str, set[int]],
    through_week: int | None,
) -> dict[str, Any]:
    """Merge snapshot-derived missed weeks with the nflverse Out weeks for one season. A week is counted once even
    when both sources list it. ``expected_return`` stays None: no source field carries a return date."""

    limit = through_week if through_week is not None else max(snaps.covered_weeks, default=0)
    player = snaps.player_weeks(sleeper_id)
    missed: dict[int, dict[str, Any]] = {}
    for row in nflverse_rows:
        week = _week(row)
        if week is not None and week <= limit and _text(row.get("report_status")).lower() == MISSED_STATUS:
            missed[week] = {
                "week": week, "status": "Out", "body_part": _injury_label(row) or None,
                "source": "nflverse", "team": _text(row.get("team")).upper(),
            }
    for week, row in player.items():
        label = _snapshot_status(row)
        if label is None or week > limit:
            continue
        body = _text(row.get("body_part")) or None
        if week in missed:  # same week from both sources: keep one entry, fill gaps from the snapshot
            missed[week]["source"] = "nflverse+snapshot"
            missed[week]["body_part"] = missed[week]["body_part"] or body
            continue
        missed[week] = {"week": week, "status": label, "body_part": body, "source": "snapshot", "team": _text(row.get("team")).upper()}
    covered = sorted(w for w in snaps.covered_weeks if w <= limit)
    unknown = [w for w in range(1, limit + 1) if w not in snaps.covered_weeks]
    return {
        "missed_weeks": [{k: v for k, v in missed[w].items() if k != "team"} for w in sorted(missed)],
        "games_missed": len(missed),
        "covered_weeks": covered,
        "unknown_weeks": unknown,
        "expected_return": None,
        "_teams": {w: missed[w]["team"] for w in missed},
    }


def _merged_stints(snapshot_season: Mapping[str, Any], team_weeks: Mapping[str, set[int]]) -> list[dict[str, Any]]:
    """Stints over the merged missed weeks (consecutive weeks, bridging exactly one team bye)."""

    entries = snapshot_season["missed_weeks"]
    teams = snapshot_season["_teams"]
    groups: list[list[Mapping[str, Any]]] = []
    for entry in entries:
        if groups:
            prev = groups[-1][-1]["week"]
            gap = entry["week"] - prev
            team = teams.get(entry["week"], "")
            if gap == 1 or (gap == 2 and team and (prev + 1) not in team_weeks.get(team, set())):
                groups[-1].append(entry)
                continue
        groups.append([entry])
    stints = []
    for group in groups:
        labels = Counter(e["body_part"] for e in group if e["body_part"])
        stints.append({
            "start_week": group[0]["week"],
            "end_week": group[-1]["week"],
            "games_missed": len(group),
            "injury": labels.most_common(1)[0][0] if labels else None,
            "status": group[-1]["status"],
        })
    return stints


def _stints(rows: Sequence[Mapping[str, Any]], team_weeks: Mapping[str, set[int]], through_week: int | None) -> list[dict[str, Any]]:
    """Group the player's Out weeks into stints (consecutive weeks, bridging
    exactly one team bye)."""

    out_rows = [
        r for r in rows
        if _text(r.get("report_status")).lower() == MISSED_STATUS
        and (through_week is None or (_week(r) or 0) <= through_week)
    ]
    groups: list[list[Mapping[str, Any]]] = []
    for row in out_rows:
        week = _week(row) or 0
        if groups:
            prev_week = _week(groups[-1][-1]) or 0
            gap = week - prev_week
            team = _text(row.get("team")).upper()
            bye_bridge = gap == 2 and (prev_week + 1) not in team_weeks.get(team, set())
            if gap == 1 or bye_bridge:
                groups[-1].append(row)
                continue
        groups.append([row])
    stints: list[dict[str, Any]] = []
    for group in groups:
        labels = Counter(label for label in (_injury_label(r) for r in group) if label)
        stints.append({
            "start_week": _week(group[0]),
            "end_week": _week(group[-1]),
            "games_missed": len(group),
            "injury": labels.most_common(1)[0][0] if labels else None,
        })
    return stints


def build_history(
    sleeper_id: str,
    gsis_id: str,
    seasons: Mapping[int, SeasonReports],
    *,
    current_season: int | None = None,
    through_week: int | None = None,
) -> dict[str, Any]:
    """Per-season stints and games missed, newest season first. For
    ``current_season`` only weeks up to ``through_week`` count (a week still
    being played has no final result)."""

    out: list[dict[str, Any]] = []
    career = 0
    for season in sorted(seasons, reverse=True):
        index = seasons[season]
        limit = through_week if season == current_season else None
        stints = _stints(index.player_rows(sleeper_id, gsis_id), index.team_weeks, limit)
        if not stints:
            continue
        missed = sum(s["games_missed"] for s in stints)
        career += missed
        out.append({"season": season, "games_missed": missed, "stints": stints})
    return {
        "seasons": out,
        "career_games_missed": career,
        "since_season": min(seasons) if seasons else None,
    }


def practice_line(row: Mapping[str, Any] | None) -> str | None:
    if not row:
        return None
    raw = _text(row.get("practice_status"))
    return _PRACTICE_SHORT.get(raw.lower(), raw) or None


def build_current(directory: Mapping[str, Any] | None, latest_report: Mapping[str, Any] | None) -> dict[str, Any] | None:
    """The current injury line ("Hamstring · Questionable") from Sleeper's
    directory (status, body part, notes, practice participation), with the
    latest official report's practice status as the fallback source. None
    when the player is healthy."""

    directory = directory or {}
    availability = player_availability.build_availability(
        directory.get("injury_status"), directory.get("injury_body_part"), directory.get("injury_notes")
    )
    if availability is None:
        return None
    body_part = availability["body_part"] or (_injury_label(latest_report or {}) or None)
    practice = (
        _text(directory.get("practice_description"))
        or _text(directory.get("practice_participation"))
        or practice_line(latest_report)
    )
    return {
        "label": availability["label"],
        "status": availability["status"],
        "severity": availability["severity"],
        "unavailable": availability["unavailable"],
        "body_part": body_part,
        "practice": practice or None,
        "report": availability["report"],
        "line": " · ".join(part for part in (body_part, availability["label"]) if part),
    }


def build_injury_record(
    player_id: str,
    directory: Mapping[str, Any] | None,
    *,
    root: Path,
    current_season: int,
    through_week: int | None,
    first_season: int = reports.FIRST_SEASON,
) -> dict[str, Any]:
    pid = str(player_id)
    gsis = _text((directory or {}).get("gsis_id"))
    loaded: dict[int, SeasonReports] = {}
    for season in range(first_season, current_season + 1):
        index = load_season(root, season)
        if index is not None:
            loaded[season] = index
    history = build_history(pid, gsis, loaded, current_season=current_season, through_week=through_week)
    latest = None
    season_rows: list[Mapping[str, Any]] = []
    if current_season in loaded:
        season_rows = loaded[current_season].player_rows(pid, gsis)
        latest = season_rows[-1] if season_rows else None
    current = build_current(directory, latest)
    # The official reports drop players on IR / PUP, so a player who is out with no row for this season has no countable
    # games here. Say it is untracked rather than letting "0 missed" stand (the client reads this flag).
    season_tracked = not (current and current["unavailable"] and not season_rows)
    method = METHOD_NOTE
    snapshot_block = None
    snaps = load_snapshots(root, current_season)
    if snaps is not None and snaps.covered_weeks:
        team_weeks = loaded[current_season].team_weeks if current_season in loaded else {}
        merged = build_snapshot_season(pid, snaps, season_rows, team_weeks, through_week)
        if snaps.player_weeks(pid):
            season_tracked = True
        stints = _merged_stints(merged, team_weeks)
        if stints:
            history["seasons"] = [s for s in history["seasons"] if s["season"] != current_season]
            history["seasons"].insert(0, {"season": current_season, "games_missed": merged["games_missed"], "stints": stints})
            history["career_games_missed"] = sum(s["games_missed"] for s in history["seasons"])
        merged.pop("_teams")
        snapshot_block = merged
        method = f"{METHOD_NOTE} {SNAPSHOT_METHOD_NOTE}"
    record = {
        "ok": True,
        "player_id": pid,
        "current_season": current_season,
        "current_season_tracked": season_tracked,
        "current": current,
        **history,
        "source": SOURCE_TEXT,
        "method": method,
    }
    if snapshot_block is not None:
        record["current_season_snapshots"] = snapshot_block
    return record


# --- Injury-affected weeks, for usage trends (modules/usage_trends.py) --------------------------------------------
# One question: in which weeks of a season was this player's usage likely shaped by injury, and for which weeks do we
# actually know? A week counts when the official report or our own snapshot lists him Out / Doubtful / IR / PUP,
# or when he practiced limited / did not practice with a real injury listed. A week we
# hold no report or snapshot for is UNKNOWN (never "healthy" and never "injured"), so callers keep the old behavior there.
AFFECTED_STATUSES = {"out": "Out", "doubtful": "Doubtful"}
AFFECTED_PRACTICE = ("did not participate", "limited participation")
_MISSED_LABELS = {"Out", "Doubtful", "IR", "PUP"}


def affected_weeks(
    sleeper_id: Any,
    gsis_id: Any,
    season: int,
    *,
    root: Path | None = None,
) -> dict[str, Any] | None:
    """``{"weeks": {week: label}, "missed_weeks": [..], "known_weeks": [..], "sources": [..]}`` for one season,
    or ``None`` when we hold neither an official report file nor snapshots for it (coverage unknown)."""

    base = root or Path(__file__).resolve().parents[1]
    pid, gsis = _text(sleeper_id), _text(gsis_id)
    index = load_season(base, season)
    snaps = load_snapshots(base, season)
    known: set[int] = set()
    sources: list[str] = []
    if index is not None:
        sources.append("nflverse")
        for weeks in index.team_weeks.values():
            known |= weeks
    if snaps is not None and snaps.covered_weeks:
        sources.append("snapshots")
        known |= snaps.covered_weeks
    if not known:
        return None
    labels: dict[int, str] = {}
    missed: set[int] = set()
    for row in (index.player_rows(pid, gsis) if index is not None else ()):
        week = _week(row)
        if week is None:
            continue
        status = _text(row.get("report_status")).lower()
        practice = _text(row.get("practice_status")).lower()
        label = AFFECTED_STATUSES.get(status)
        if label is None and any(practice.startswith(p) for p in AFFECTED_PRACTICE) and _injury_label(row):
            label = "Limited"
        if label:
            labels[week] = label
            if label in _MISSED_LABELS:
                missed.add(week)
    if snaps is not None:
        for week, row in snaps.player_weeks(pid).items():
            label = _snapshot_status(row)
            if label:
                labels.setdefault(week, label)
                if label in _MISSED_LABELS:
                    missed.add(week)
    return {"weeks": labels, "missed_weeks": sorted(missed), "known_weeks": sorted(known), "sources": sources}
