"""FantasyDesk's own cross-platform player-id map (Sleeper id is our id).

Built ONLY from sources with clear terms:

* Sleeper's public ``players/nfl`` dump (``data/sleeper_players.json``): carries
  gsis_id, espn_id, yahoo_id, sportradar_id, rotowire_id for many players.
* nflverse ``rosters`` release (``roster_<season>.csv``; CC BY 4.0, attribution
  to nflverse): gsis_id, sleeper_id, espn_id, yahoo_id, pfr_id, sportradar_id,
  rotowire_id.
* nflverse ``players`` release (``players.csv``, same nflverse-data licence):
  gsis_id, espn_id, pfr_id (no Sleeper/Yahoo ids).

``scripts/build_player_id_map.py`` fetches those and writes the committed
``data/player_id_map.csv``; everything else in the repo reads that file.

Matching, in order, per Sleeper player (one row per active/rostered player):

1. exact id joins: nflverse roster rows are linked to a Sleeper player by an
   exact ``sleeper_id``, or by an exact gsis/espn/yahoo/sportradar/rotowire id
   the Sleeper dump already holds; nflverse ``players`` rows by gsis/espn id.
2. a unique normalised name + team + position match against nflverse roster
   rows, used ONLY when no id links the player to any roster row, the triple is
   unique on both sides, and the candidate row contradicts no id the Sleeper
   dump holds (and carries a sleeper/gsis/espn/... id no other player owns).
3. anything else is null with a machine-readable reason. Never a guess.

Conflicts go null: two sources naming different values for the same id
(``sources_disagree``); id-linked rows that disagree about who the player is
(``linked_records_disagree``); an id claimed by more than one Sleeper player
(``id_shared_by_multiple_sleeper_ids``); a malformed gsis (``malformed``).
FantasyPros, MFL, Fleaflicker and CBS ids are NOT in either source, so they
are not in the map.
"""

from __future__ import annotations

import csv
import io
import re
from collections import defaultdict
from pathlib import Path
from typing import Any, Iterable, Mapping, Sequence

from modules.player_names import normalize_player_name

MAP_PATH = "data/player_id_map.csv"
ID_FIELDS = ("gsis_id", "espn_id", "yahoo_id", "pfr_id", "sportradar_id", "rotowire_id")
COLUMNS = ("sleeper_id", "name", "team", "position", *ID_FIELDS, *(f"{f[:-3]}_source" for f in ID_FIELDS), "null_reasons")
FANTASY_POSITIONS = ("QB", "RB", "WR", "TE", "K")
GSIS_RE = re.compile(r"^00-\d{7}$")
_MISSING = {"", "nan", "none", "null", "na", "n/a"}
# ids the Sleeper dump can already hold, usable as exact join keys into nflverse rosters
_DUMP_LINK_FIELDS = ("gsis_id", "espn_id", "yahoo_id", "sportradar_id", "rotowire_id")
_PLAYERS_LINK_FIELDS = ("gsis_id", "espn_id")

NO_ID = "no_id_in_sources"
DISAGREE = "sources_disagree"
LINKED_DISAGREE = "linked_records_disagree"
SHARED = "id_shared_by_multiple_sleeper_ids"
MALFORMED = "malformed"


def clean_id(value: Any) -> str:
    text = "" if value is None else str(value).strip()
    if text.lower() in _MISSING:
        return ""
    if re.fullmatch(r"\d+\.0+", text):
        text = text.split(".")[0]
    return text


def _triple(name: Any, team: Any, position: Any) -> tuple[str, str, str]:
    return (normalize_player_name(name), str(team or "").strip().upper(), str(position or "").strip().upper())


def _name_of(rec: Mapping[str, Any]) -> str:
    return str(rec.get("full_name") or rec.get("display_name") or " ".join(str(rec.get(k) or "") for k in ("first_name", "last_name"))).strip()


def _index(rows: Sequence[Mapping[str, Any]], fields: Iterable[str]) -> dict[tuple[str, str], list[int]]:
    idx: dict[tuple[str, str], list[int]] = defaultdict(list)
    for i, row in enumerate(rows):
        for f in fields:
            v = clean_id(row.get(f))
            if v:
                idx[(f, v)].append(i)
    return idx


def build_player_id_map(
    sleeper_dump: Mapping[str, Any],
    nflverse_rosters: Sequence[Mapping[str, Any]] = (),
    nflverse_players: Sequence[Mapping[str, Any]] = (),
) -> list[dict[str, str]]:
    """One row per Sleeper player that is on a team, or active at a fantasy position (QB/RB/WR/TE/K)."""

    players: dict[str, Mapping[str, Any]] = {}
    for key, rec in sleeper_dump.items():
        pos = str(rec.get("position") or "").strip().upper() if isinstance(rec, Mapping) else ""
        if pos and (rec.get("team") or (rec.get("active") and pos in FANTASY_POSITIONS)):
            sid = clean_id(rec.get("player_id") or key)
            if sid:
                players[sid] = rec
    roster_idx = _index(nflverse_rosters, ("sleeper_id", *_DUMP_LINK_FIELDS))
    players_idx = _index(nflverse_players, _PLAYERS_LINK_FIELDS)
    # triples, unique on the Sleeper side too
    sleeper_triples: dict[tuple[str, str, str], int] = defaultdict(int)
    for rec in players.values():
        t = _triple(_name_of(rec), rec.get("team"), rec.get("position"))
        if all(t):
            sleeper_triples[t] += 1
    roster_by_triple: dict[tuple[str, str, str], set[int]] = defaultdict(set)
    for i, row in enumerate(nflverse_rosters):
        t = _triple(row.get("full_name"), row.get("team"), row.get("position"))
        if all(t):
            roster_by_triple[t].add(i)
    # ids the dump itself attributes to a player: a name-matched roster row must not carry one
    dump_owned = {(f, clean_id(r.get(f))) for r in players.values() for f in _DUMP_LINK_FIELDS if clean_id(r.get(f))}

    out: dict[str, dict[str, Any]] = {}
    for sid in sorted(players, key=lambda s: (int(s) if s.isdigit() else 10**12, s)):
        rec = players[sid]
        name = _name_of(rec)
        pos = str(rec.get("position") or "").upper()
        cands: dict[str, dict[str, set[str]]] = {f: defaultdict(set) for f in ID_FIELDS}  # field -> value -> sources
        reasons: dict[str, str] = {}

        def add(row: Mapping[str, Any], source: str, fields: Iterable[str] = ID_FIELDS) -> None:
            for f in fields:
                v = clean_id(row.get(f))
                if v:
                    cands[f][v].add(source)

        dump_link = [(f, clean_id(rec.get(f))) for f in _DUMP_LINK_FIELDS if clean_id(rec.get(f))]
        add(rec, "sleeper_dump", _DUMP_LINK_FIELDS)

        linked: set[int] = set(roster_idx.get(("sleeper_id", sid), ()))
        for key in dump_link:
            linked.update(roster_idx.get(key, ()))
        linked_ok = True
        if linked:
            rows = [nflverse_rosters[i] for i in sorted(linked)]
            gsis_set = {clean_id(r.get("gsis_id")) for r in rows} - {""}
            other_sleeper = {clean_id(r.get("sleeper_id")) for r in rows} - {"", sid}
            if len(gsis_set) > 1 or other_sleeper:
                linked_ok = False
                reasons["nflverse_roster"] = LINKED_DISAGREE
            else:
                for r in rows:
                    add(r, "nflverse_roster")
        else:
            # no id-linked row: unique name+team+position, provided the candidate row does
            # not contradict any id the dump holds (a differing espn/yahoo/... id is evidence)
            t = _triple(name, rec.get("team"), pos)
            hits = roster_by_triple.get(t, set()) if all(t) and sleeper_triples[t] == 1 else set()
            hits = {i for i in hits if clean_id(nflverse_rosters[i].get("sleeper_id")) in ("", sid)
                    and not any((f, clean_id(nflverse_rosters[i].get(f))) in dump_owned for f in _DUMP_LINK_FIELDS)
                    and not any(clean_id(nflverse_rosters[i].get(f)) not in ("", v) for f, v in dump_link)}
            ident = {clean_id(nflverse_rosters[i].get("gsis_id")) or f"row{i}" for i in hits}
            if len(ident) == 1:
                for i in hits:
                    add(nflverse_rosters[i], "name_team_position:nflverse_roster")
        if linked_ok:
            # nflverse players: join on a single gsis (else a single espn id) already established
            gs = set(cands["gsis_id"])
            es = set(cands["espn_id"])
            pl: set[int] = set()
            if len(gs) == 1:
                pl = set(players_idx.get(("gsis_id", next(iter(gs))), ()))
            elif not gs and len(es) == 1:
                pl = set(players_idx.get(("espn_id", next(iter(es))), ()))
            if pl and len(pl) == 1:
                prow = nflverse_players[next(iter(pl))]
                pg = clean_id(prow.get("gsis_id"))
                pe = clean_id(prow.get("espn_id"))
                if (gs and pg and pg not in gs) or (es and pe and pe not in es):
                    reasons["nflverse_players"] = LINKED_DISAGREE
                else:
                    add(prow, "nflverse_players", ("gsis_id", "espn_id", "pfr_id"))
        row: dict[str, Any] = {"sleeper_id": sid, "name": name, "team": str(rec.get("team") or ""), "position": pos}
        for f in ID_FIELDS:
            stem = f[:-3]
            vals = cands[f]
            row[f], row[f"{stem}_source"] = "", ""
            if len(vals) > 1:
                reasons[f] = DISAGREE
            elif vals:
                v, srcs = next(iter(vals.items()))
                if f == "gsis_id" and not GSIS_RE.match(v):
                    reasons[f] = MALFORMED
                else:
                    row[f], row[f"{stem}_source"] = v, "+".join(sorted(srcs))
            else:
                reasons.setdefault(f, LINKED_DISAGREE if reasons.get("nflverse_roster") or reasons.get("nflverse_players") else NO_ID)
        row["_reasons"] = reasons
        out[sid] = row
    # an id claimed by several Sleeper players is unusable for all of them
    owners: dict[tuple[str, str], list[str]] = defaultdict(list)
    for sid, row in out.items():
        for f in ID_FIELDS:
            if row[f]:
                owners[(f, row[f])].append(sid)
    for (f, _v), sids in owners.items():
        if len(sids) > 1:
            for sid in sids:
                out[sid][f] = ""
                out[sid][f"{f[:-3]}_source"] = ""
                out[sid]["_reasons"][f] = SHARED
    final = []
    for sid, row in out.items():
        reasons = row.pop("_reasons")
        row["null_reasons"] = ";".join(f"{f}={reasons[f]}" for f in ID_FIELDS if not row[f] and f in reasons)
        final.append(row)
    return final


def coverage(
    rows: Sequence[Mapping[str, Any]], *, only_ids: set[str] | None = None, positions: Sequence[str] = FANTASY_POSITIONS
) -> dict[str, dict[str, Any]]:
    """{id field: {position or ALL: {players, mapped, pct}}}."""

    if only_ids is not None:
        rows = [r for r in rows if r.get("sleeper_id") in only_ids]
    result: dict[str, dict[str, Any]] = {}
    for f in ID_FIELDS:
        per: dict[str, Any] = {}
        for pos in (*positions, "ALL"):
            sel = [r for r in rows if (pos == "ALL" and r.get("position") in positions) or r.get("position") == pos]
            mapped = sum(1 for r in sel if clean_id(r.get(f)))
            per[pos] = {"players": len(sel), "mapped": mapped, "pct": round(100.0 * mapped / len(sel), 1) if sel else None}
        result[f] = per
    return result


def active_ids(sleeper_dump: Mapping[str, Any]) -> set[str]:
    """Sleeper ids flagged active AND on a team: the population coverage is quoted for."""

    return {clean_id(r.get("player_id") or k) for k, r in sleeper_dump.items() if isinstance(r, Mapping) and r.get("active") and r.get("team")}


def write_map(path: Path, rows: Sequence[Mapping[str, Any]]) -> bool:
    """Write deterministically; True when the file changed."""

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


_CACHE: dict[str, tuple[int, dict[str, dict[str, str]]]] = {}


def read_map(path: Path | str | None = None) -> dict[str, dict[str, str]]:
    """sleeper_id -> row; {} when the file is absent or unreadable. Re-read when it changes."""

    p = Path(path) if path else Path(__file__).resolve().parent.parent / MAP_PATH
    try:
        stamp = p.stat().st_mtime_ns
    except OSError:
        return {}
    hit = _CACHE.get(str(p))
    if hit and hit[0] == stamp:
        return hit[1]
    try:
        with p.open(encoding="utf-8", newline="") as fh:
            rows = {r["sleeper_id"]: r for r in csv.DictReader(fh) if r.get("sleeper_id")}
    except (OSError, KeyError, csv.Error):
        return {}
    _CACHE[str(p)] = (stamp, rows)
    return rows


def platform_to_sleeper(field: str, rows: Mapping[str, Mapping[str, Any]] | None = None) -> dict[str, str]:
    """{platform id -> Sleeper id} for ``field`` (e.g. ``espn_id``); ids the map nulled are absent."""

    rows = read_map() if rows is None else rows
    return {clean_id(r.get(field)): sid for sid, r in rows.items() if clean_id(r.get(field))}


def sleeper_for_gsis(rows: Mapping[str, Mapping[str, Any]] | None = None) -> dict[str, str]:
    return platform_to_sleeper("gsis_id", rows)


def load_id_map_rows() -> tuple[dict[str, dict[str, str]], str | None]:
    """(rows, reason the map is unusable)."""

    p = Path(__file__).resolve().parent.parent / MAP_PATH
    if not p.exists():
        return {}, "player_id_map_not_present_on_this_server"
    rows = read_map(p)
    return rows, (None if rows else "player_id_map_unreadable_or_empty")

