"""Raise gsis_id coverage for the official-injury-report join, without guessing.

Inputs (all free, all already used elsewhere in the repo):
* Sleeper ``players/nfl`` dump         (sleeper_id, gsis_id, espn_id, yahoo_id, name, team, position)
* nflverse ``rosters`` release        (gsis_id + sleeper_id + espn_id + yahoo_id; CC BY 4.0)
* DynastyProcess ``db_playerids``     (gsis_id + sleeper_id + espn_id + yahoo_id)

A Sleeper player gets a ``gsis_id`` only from evidence of these kinds, in order:
``sleeper_dump`` / ``exact_sleeper_id`` (same sleeper id in another table) /
``exact_espn_id`` / ``exact_yahoo_id`` (an id shared with a table that carries
the gsis) / ``unique_name_team_position`` (exactly one record in a table, only
when no id-based evidence exists). Rules:

* every candidate must match ``00-\\d{7}``;
* candidates that name different gsis ids -> null, reason ``sources_disagree``;
* a gsis claimed by several Sleeper ids -> null for all, ``gsis_shared_by_multiple_sleeper_ids``;
* an id-based match contradicted by a unique name+team+position match -> null;
* a platform id (espn/yahoo) listed for several gsis ids in a table is unusable.

Pure functions; ``scripts/build_gsis_crosswalk.py`` does the fetching and writes
``data/gsis_crosswalk.csv``, which ``modules.external_ad_evidence`` reads.
"""

from __future__ import annotations

import csv
import re
from collections import defaultdict
from pathlib import Path
from typing import Any, Iterable, Mapping, Sequence

from modules.player_names import normalize_player_name

GSIS_RE = re.compile(r"^00-\d{7}$")
CROSSWALK_PATH = "data/gsis_crosswalk.csv"
COLUMNS = ("sleeper_id", "gsis_id", "match_methods", "null_reason", "name", "team", "position")
FANTASY_POSITIONS = ("QB", "RB", "WR", "TE", "K")
_MISSING = {"", "nan", "none", "null", "na", "n/a"}

NO_CANDIDATE = "no_gsis_in_any_source"
DISAGREE = "sources_disagree"
SHARED = "gsis_shared_by_multiple_sleeper_ids"
NAME_CONFLICT = "id_match_contradicted_by_unique_name_match"


def _id(value: Any) -> str:
    text = "" if value is None else str(value).strip()
    if text.lower() in _MISSING:
        return ""
    if re.fullmatch(r"\d+\.0+", text):
        text = text.split(".")[0]
    return text


def _gsis(value: Any) -> str:
    text = _id(value)
    return text if GSIS_RE.match(text) else ""


def _triple(name: Any, team: Any, position: Any) -> tuple[str, str, str]:
    return (normalize_player_name(name), str(team or "").strip().upper(), str(position or "").strip().upper())


class _Table:
    """gsis lookups by platform id / unique name triple for one external table."""

    def __init__(self, records: Iterable[Mapping[str, Any]], label: str):
        self.label = label
        self.by_key: dict[tuple[str, str], set[str]] = defaultdict(set)
        self.by_triple: dict[tuple[str, str, str], set[str]] = defaultdict(set)
        for rec in records:
            g = _gsis(rec.get("gsis_id"))
            if not g:
                continue
            for key in ("sleeper_id", "espn_id", "yahoo_id"):
                v = _id(rec.get(key))
                if v:
                    self.by_key[(key, v)].add(g)
            t = _triple(rec.get("name") or rec.get("full_name"), rec.get("team"), rec.get("position"))
            if all(t):
                self.by_triple[t].add(g)

    def get(self, key: str, value: str) -> set[str]:
        return self.by_key.get((key, value), set()) if value else set()

    def by_name(self, triple: tuple[str, str, str]) -> set[str]:
        return self.by_triple.get(triple, set()) if all(triple) else set()


def build_crosswalk(
    sleeper_dump: Mapping[str, Any],
    nflverse_rosters: Sequence[Mapping[str, Any]] = (),
    dp_rows: Sequence[Mapping[str, Any]] = (),
    *,
    positions: Sequence[str] = FANTASY_POSITIONS,
) -> list[dict[str, str]]:
    """One row per active/rostered Sleeper player at ``positions``."""

    tables = [_Table(nflverse_rosters, "nflverse"), _Table(dp_rows, "dynastyprocess")]
    results: dict[str, dict[str, Any]] = {}
    for key, rec in sorted(sleeper_dump.items()):
        if not isinstance(rec, Mapping):
            continue
        pos = str(rec.get("position") or "").upper()
        if pos not in positions or not (rec.get("active") or rec.get("team")):
            continue
        sid = _id(rec.get("player_id") or key)
        if not sid:
            continue
        name = rec.get("full_name") or " ".join(str(rec.get(k) or "") for k in ("first_name", "last_name")).strip()
        triple = _triple(name, rec.get("team"), pos)
        id_cands: dict[str, set[str]] = defaultdict(set)  # gsis -> methods
        direct = _gsis(rec.get("gsis_id"))
        if direct:
            id_cands[direct].add("sleeper_dump")
        for t in tables:
            for g in t.get("sleeper_id", sid):
                id_cands[g].add(f"exact_sleeper_id:{t.label}")
            for field in ("espn_id", "yahoo_id"):
                for g in t.get(field, _id(rec.get(field))):
                    id_cands[g].add(f"exact_{field}:{t.label}")
        name_cands: dict[str, set[str]] = defaultdict(set)
        for t in tables:
            found = t.by_name(triple)
            if len(found) == 1:
                name_cands[next(iter(found))].add(f"unique_name_team_position:{t.label}")
        row: dict[str, Any] = {"sleeper_id": sid, "gsis_id": "", "match_methods": "", "null_reason": "",
                               "name": name, "team": str(rec.get("team") or ""), "position": pos}
        if len(id_cands) > 1:
            row["null_reason"] = DISAGREE
        elif id_cands:
            g, methods = next(iter(id_cands.items()))
            if name_cands and set(name_cands) != {g}:
                row["null_reason"] = NAME_CONFLICT
            else:
                row["gsis_id"], row["match_methods"] = g, "+".join(sorted(methods | name_cands.get(g, set())))
        elif len(name_cands) == 1:
            g, methods = next(iter(name_cands.items()))
            row["gsis_id"], row["match_methods"] = g, "+".join(sorted(methods))
        elif len(name_cands) > 1:
            row["null_reason"] = DISAGREE
        else:
            row["null_reason"] = NO_CANDIDATE
        results[sid] = row
    owners: dict[str, list[str]] = defaultdict(list)
    for sid, row in results.items():
        if row["gsis_id"]:
            owners[row["gsis_id"]].append(sid)
    for g, sids in owners.items():
        if len(sids) > 1:
            for sid in sids:
                results[sid].update(gsis_id="", match_methods="", null_reason=SHARED)
    return [results[k] for k in sorted(results, key=lambda s: (int(s) if s.isdigit() else 10**12, s))]


def coverage(rows: Sequence[Mapping[str, Any]], *, only_ids: set[str] | None = None) -> dict[str, dict[str, Any]]:
    """Per-position mapped share; ``only_ids`` limits it to those Sleeper ids."""

    if only_ids is not None:
        rows = [r for r in rows if r.get("sleeper_id") in only_ids]
    out: dict[str, dict[str, Any]] = {}
    for pos in (*FANTASY_POSITIONS, "ALL"):
        sel = [r for r in rows if pos == "ALL" or r.get("position") == pos]
        mapped = sum(1 for r in sel if r.get("gsis_id"))
        out[pos] = {"players": len(sel), "mapped": mapped, "pct": round(100.0 * mapped / len(sel), 1) if sel else None}
    return out


def active_ids(sleeper_dump: Mapping[str, Any]) -> set[str]:
    """Sleeper ids flagged active AND on a team: the population coverage is quoted for."""

    return {_id(r.get("player_id") or k) for k, r in sleeper_dump.items() if isinstance(r, Mapping) and r.get("active") and r.get("team")}


def dump_coverage(sleeper_dump: Mapping[str, Any], positions: Sequence[str] = FANTASY_POSITIONS) -> dict[str, dict[str, Any]]:
    """Baseline: gsis present in the Sleeper dump alone (active players on a team)."""

    rows = []
    for key, rec in sleeper_dump.items():
        if isinstance(rec, Mapping) and str(rec.get("position") or "").upper() in positions and (rec.get("active") or rec.get("team")):
            rows.append({"sleeper_id": _id(rec.get("player_id") or key), "position": str(rec["position"]).upper(), "gsis_id": _gsis(rec.get("gsis_id"))})
    return coverage(rows, only_ids=active_ids(sleeper_dump))


def write_crosswalk(path: Path, rows: Sequence[Mapping[str, Any]]) -> bool:
    """Write deterministically; return True when the file changed."""

    import io

    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=list(COLUMNS), lineterminator="\n")
    w.writeheader()
    for r in rows:
        w.writerow({c: r.get(c, "") for c in COLUMNS})
    data = buf.getvalue()
    if path.exists() and path.read_text(encoding="utf-8") == data:
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(data, encoding="utf-8")
    return True


def read_crosswalk(path: Path) -> dict[str, dict[str, str]]:
    """sleeper_id -> row; {} when the file is absent/unreadable."""

    try:
        with path.open(encoding="utf-8", newline="") as fh:
            return {r["sleeper_id"]: r for r in csv.DictReader(fh) if r.get("sleeper_id")}
    except (OSError, KeyError):
        return {}
