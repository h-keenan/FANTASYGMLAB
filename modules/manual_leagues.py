"""A typed-in team: the fallback when a league cannot be imported from its platform.

ESPN has no official route and can stop working; Yahoo, MFL and Fleaflicker can
also fail. A person pastes (or types) their own roster, confirms each player,
and still gets advice. This module has three parts:

* ``parse_roster_text``: untrusted pasted text -> ``matched`` / ``uncertain`` /
  ``unmatched`` entries. It NEVER guesses: a name is only ``matched`` when it
  resolves to exactly one real player and nothing in the line contradicts it
  (position, NFL team, Jr./Sr. suffix). Everything else is ``uncertain`` with up
  to three choices, or ``unmatched``. The raw text is never stored.
* settings: team count, scoring preset, tight end premium, superflex, lineup
  slots, dynasty or redraft -> a Sleeper-shaped league payload, the same shape
  every imported platform produces, so the lineup / values / waiver engines read
  it through ``modules.sleeper`` unchanged.
* storage: the confirmed player ids and settings live in the caller's own
  ``user_settings.settings["manual_leagues"]`` blob (the existing per-user JSON
  store, no new table), next to a normal ``saved_leagues`` row keyed
  ``manual:{16 hex}`` so the existing league caps count it.

A typed-in team has exactly one roster and no opponents, standings, live matchup
or league trades; ``MANUAL_SUPPORTED_ROUTES`` is the complete list of league
routes it can serve, everything else is refused with a clear "not available".
"""

from __future__ import annotations

import contextvars
import difflib
import re
import secrets
import threading
import time
import unicodedata
from typing import Any, Callable

import pandas as pd

from modules import season_clock
from modules.nfl_teams import NFL_TEAM_CODES, TEAM_CODE_ALIASES, canonical_team
from modules.player_identity import ensure_identity_columns, normalize_player_id
from modules.player_names import GENERATIONAL_SUFFIXES, loose_name_key, normalize_player_name

MANUAL_PLATFORM = "manual"
MANUAL_LABEL = "Typed-in team"
KEY_PREFIX = "manual:"
SETTINGS_KEY = "manual_leagues"
NOT_AVAILABLE_REASON = "manual_not_supported"
NOT_AVAILABLE_MESSAGE = "Not available for a typed-in team."
LEAGUE_NOT_FOUND_MESSAGE = "We couldn't find that typed-in team."

MAX_TEXT_CHARS = 20_000
MAX_LINES = 400
MAX_LINE_CHARS = 200  # one player's text; a comma list on one line may be longer (MAX_RAW_LINE_CHARS)
MAX_RAW_LINE_CHARS = 5_000
MAX_ENTRIES = 200
MAX_ROSTER_PLAYERS = 80
MAX_MANUAL_LEAGUES = 10
MAX_CHOICES = 3
MAX_UNMATCHED_LISTED = 60
MAX_FUZZY_LOOKUPS = 25
ENTRY_ECHO_CHARS = 80
SNAPSHOT_TTL_SECONDS = 10.0

PARSE_RATE_LIMIT = (20, 60)  # requests, per seconds, per user
WRITE_RATE_LIMIT = (30, 60)

_KEY_PATTERN = re.compile(r"^manual:[0-9a-f]{16}$")

FANTASY_POSITIONS = frozenset({"QB", "RB", "WR", "TE", "K", "DEF", "DL", "LB", "DB"})
_POSITION_ALIASES = {
    "PK": "K", "DST": "DEF", "D/ST": "DEF", "DEFENSE": "DEF", "DE": "DL", "DT": "DL", "EDGE": "DL", "NT": "DL",
    "OLB": "LB", "ILB": "LB", "MLB": "LB", "CB": "DB", "S": "DB", "FS": "DB", "SS": "DB",
    "HB": "RB", "FB": "RB", "PK.": "K",
}
_POSITION_TOKENS = FANTASY_POSITIONS | set(_POSITION_ALIASES)
_TEAM_TOKENS = frozenset(NFL_TEAM_CODES) | frozenset(TEAM_CODE_ALIASES) | {"FA", "LAR", "FAA"}
_INJURY_TOKENS = frozenset(
    {"Q", "D", "O", "P", "IR", "IR-R", "OUT", "PUP", "SUSP", "NFI", "DNR", "INJ", "COV", "BYE",
     "QUESTIONABLE", "DOUBTFUL", "PROBABLE", "INJURED", "SUSPENDED", "SUSPENSION", "EXEMPT", "IR-NFI", "IR-PUP"}
)
_DEFENSE_MARKERS = frozenset({"D/ST", "DST", "DEF", "DEFENSE", "D/S", "D-ST"})
_SLOT_LABELS = frozenset(
    {
        "QB", "RB", "WR", "TE", "K", "PK", "DEF", "DST", "D/ST", "FLEX", "SUPERFLEX", "SUPER FLEX", "SUPER_FLEX", "SF", "OP",
        "BN", "BENCH", "IR", "TAXI", "TAXI SQUAD", "RESERVE", "RES", "STARTERS", "STARTER", "STARTING LINEUP", "LINEUP",
        "INJURED RESERVE", "W/R", "W/R/T", "WRT", "R/W", "R/W/T", "RB/WR", "WR/RB", "WR/TE", "RB/WR/TE", "W/T", "DL", "LB", "DB",
        "IDP", "D", "DE", "DT", "CB", "S", "ROSTER", "MY TEAM", "MY ROSTER", "TOTAL", "TOTALS", "PLAYER", "PLAYERS", "POS",
        "POSITION", "SLOT", "PROJ", "PROJECTED", "OPP", "OPPONENT", "STATUS", "ACTION", "ACTIONS", "FPTS", "AVG", "LAST", "WEEK",
        "BYE WEEK", "EMPTY", "(EMPTY)", "--", "-", "---", "NAME", "TEAM", "NEWS", "STATS", "ADD", "DROP", "TRADE", "MOVE",
        "STARTING", "BENCH PLAYERS", "COACH", "HEAD COACH", "OFFENSE", "DEFENSE/ST",
    }
)
_NUMBERISH = re.compile(r"^[\s\d.,:%/+\-@$()]*$")
_RANK_PREFIX = re.compile(r"^\s*(?:\d{1,3}\s*[.):\-]\s+|[-*•·▪►>]+\s*)")
_SEPARATOR_CHARS = re.compile(r"[\t;|•·▪►]+")
_BRACKETS = re.compile(r"[\[\]()<>{}]")
_JUNK_TOKEN = re.compile(r"^[-–—/:,.*•·|]+$")
_SUFFIX_FORMS = {"jr": "jr", "sr": "sr", "ii": "ii", "iii": "iii", "iv": "iv", "v": "v"}
_ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")
# Cells of a roster table that are not players: opponents ("@ DEN", "vs MIA"), kickoff times, results, byes.
_NOISE = re.compile(r"^\s*(?:@|vs\.?\s|v\.?\s)|\d{1,2}:\d{2}|^\s*(?:bye|final|live|[wl]\s+\d+)\b", re.IGNORECASE)
_URLISH = re.compile(r"https?://|www\.|@[a-z0-9_]+\.", re.IGNORECASE)

# Team names for defenses: code -> (city, nickname).
_TEAM_NAMES: dict[str, tuple[str, str]] = {
    "ARI": ("Arizona", "Cardinals"), "ATL": ("Atlanta", "Falcons"), "BAL": ("Baltimore", "Ravens"),
    "BUF": ("Buffalo", "Bills"), "CAR": ("Carolina", "Panthers"), "CHI": ("Chicago", "Bears"),
    "CIN": ("Cincinnati", "Bengals"), "CLE": ("Cleveland", "Browns"), "DAL": ("Dallas", "Cowboys"),
    "DEN": ("Denver", "Broncos"), "DET": ("Detroit", "Lions"), "GB": ("Green Bay", "Packers"),
    "HOU": ("Houston", "Texans"), "IND": ("Indianapolis", "Colts"), "JAX": ("Jacksonville", "Jaguars"),
    "KC": ("Kansas City", "Chiefs"), "LAC": ("Los Angeles", "Chargers"), "LAR": ("Los Angeles", "Rams"),
    "LV": ("Las Vegas", "Raiders"), "MIA": ("Miami", "Dolphins"), "MIN": ("Minnesota", "Vikings"),
    "NE": ("New England", "Patriots"), "NO": ("New Orleans", "Saints"), "NYG": ("New York", "Giants"),
    "NYJ": ("New York", "Jets"), "PHI": ("Philadelphia", "Eagles"), "PIT": ("Pittsburgh", "Steelers"),
    "SEA": ("Seattle", "Seahawks"), "SF": ("San Francisco", "49ers"), "TB": ("Tampa Bay", "Buccaneers"),
    "TEN": ("Tennessee", "Titans"), "WAS": ("Washington", "Commanders"),
}


class ManualLeagueError(RuntimeError):
    """A typed-in team request that cannot be served. ``reason`` is a stable client-facing code."""

    def __init__(self, reason: str, message: str, status: int = 422):
        super().__init__(message)
        self.reason = reason
        self.message = message
        self.status = status


# --- league keys -----------------------------------------------------------------------------------


def new_league_key() -> str:
    return f"{KEY_PREFIX}{secrets.token_hex(8)}"


def is_league_key(value: Any) -> bool:
    return isinstance(value, str) and bool(_KEY_PATTERN.match(value))


# --- the player index ------------------------------------------------------------------------------


def _clean(value: Any) -> str:
    if value is None:
        return ""
    try:
        if pd.isna(value):
            return ""
    except (TypeError, ValueError):
        pass
    return str(value).strip()


def _suffix_of(name: str) -> str:
    tokens = re.sub(r"[.,]", " ", unicodedata.normalize("NFKC", str(name or ""))).casefold().split()
    return _SUFFIX_FORMS.get(tokens[-1], "") if len(tokens) > 1 and tokens[-1] in GENERATIONAL_SUFFIXES else ""


def _canonical_position(value: Any) -> str:
    text = _clean(value).upper()
    return _POSITION_ALIASES.get(text, text)


class PlayerIndex:
    """Every player a pasted name can resolve to, keyed by normalized name.

    Built from the valued player table first and Sleeper's full player dump
    second (same sources the platform imports use). A player in both appears
    once, with the table's fields."""

    def __init__(self, df_players: pd.DataFrame | None, sleeper_players: dict[str, Any] | None):
        self.by_key: dict[str, dict[str, dict[str, Any]]] = {}
        self.by_id: dict[str, dict[str, Any]] = {}
        df = ensure_identity_columns(df_players)
        if not df.empty and "name" in df.columns:
            blank = pd.Series([None] * len(df), index=df.index)
            for name, pid, position, team, active in zip(
                df["name"],
                df["canonical_player_id"],
                df["position"] if "position" in df.columns else blank,
                df["team"] if "team" in df.columns else blank,
                df["active"] if "active" in df.columns else blank,
            ):
                self._add(pid, name, position, team, active, in_table=True)
        for sleeper_id, record in (sleeper_players or {}).items():
            if not isinstance(record, dict):
                continue
            position = _canonical_position(record.get("position"))
            if position == "DEF" or position not in FANTASY_POSITIONS:
                positions = {_canonical_position(p) for p in record.get("fantasy_positions") or []}
                positions &= FANTASY_POSITIONS - {"DEF"}
                if position == "DEF" or not positions:
                    continue
                position = sorted(positions)[0]
            name = record.get("full_name") or " ".join(
                _clean(part) for part in (record.get("first_name"), record.get("last_name")) if part
            )
            self._add(record.get("player_id") or sleeper_id, name, position, record.get("team"), record.get("active"), in_table=False)
        self._fuzzy_buckets: dict[tuple[str, int], list[str]] | None = None
        self._by_loose: dict[str, list[dict[str, Any]]] | None = None
        self._by_surname: dict[str, list[dict[str, Any]]] | None = None

    def _add(self, pid: Any, name: Any, position: Any, team: Any, active: Any, *, in_table: bool) -> None:
        player_id = normalize_player_id(pid)
        key = normalize_player_name(name)
        if not player_id or not key:
            return
        position_text = _canonical_position(position)
        if position_text and position_text not in FANTASY_POSITIONS:
            return
        existing = self.by_id.get(player_id)
        if existing is not None:
            if in_table and not existing["in_table"]:
                existing.update(in_table=True, position=position_text or existing["position"])
            return
        active_flag = None
        if isinstance(active, bool):
            active_flag = active
        elif _clean(active).casefold() in {"1", "1.0", "true", "yes"}:
            active_flag = True
        elif _clean(active).casefold() in {"0", "0.0", "false", "no"}:
            active_flag = False
        entry = {
            "player_id": player_id,
            "name": _clean(name),
            "key": key,
            "suffix": _suffix_of(_clean(name)),
            "position": position_text,
            "team": canonical_team(_clean(team)) if _clean(team) else "",
            "active": active_flag,
            "in_table": in_table,
        }
        self.by_id[player_id] = entry
        self.by_key.setdefault(key, {})[player_id] = entry

    @staticmethod
    def relevant(entry: dict[str, Any]) -> bool:
        """A player someone could plausibly roster: in the valued table, or active / on a team."""

        return bool(entry["in_table"] or entry["active"] or (entry["active"] is None and entry["team"]))

    def candidates(self, key: str) -> list[dict[str, Any]]:
        return [e for e in self.by_key.get(key, {}).values() if self.relevant(e)]

    def all_relevant(self) -> list[dict[str, Any]]:
        return [e for e in self.by_id.values() if self.relevant(e)]

    def loose_matches(self, key: str) -> list[dict[str, Any]]:
        """Relevant players whose name equals ``key`` once first-name nicknames are folded (Kenny/Kenneth)."""

        if self._by_loose is None:
            self._by_loose = {}
            for entry in self.all_relevant():
                self._by_loose.setdefault(loose_name_key(entry["key"]), []).append(entry)
        return list(self._by_loose.get(loose_name_key(key), []))

    def surname_matches(self, surname: str) -> list[dict[str, Any]]:
        if self._by_surname is None:
            self._by_surname = {}
            for entry in self.all_relevant():
                self._by_surname.setdefault(entry["key"].split()[-1], []).append(entry)
        return list(self._by_surname.get(surname, []))

    def fuzzy_keys(self, key: str) -> list[str]:
        if self._fuzzy_buckets is None:
            buckets: dict[tuple[str, int], list[str]] = {}
            for k, entries in self.by_key.items():
                if any(self.relevant(e) for e in entries.values()):
                    buckets.setdefault((k[:1], len(k)), []).append(k)
            self._fuzzy_buckets = buckets
        pool: list[str] = []
        for delta in (-2, -1, 0, 1, 2):
            pool.extend(self._fuzzy_buckets.get((key[:1], len(key) + delta), []))
        return pool


def _default_players_frame() -> pd.DataFrame:
    from modules import espn_leagues

    return espn_leagues.players_frame_provider()


def _default_sleeper_players() -> dict[str, Any]:
    from modules import espn_leagues

    return espn_leagues.sleeper_players_provider()


# Indirection points for tests (production reads the same sources the platform imports read).
players_frame_provider: Callable[[], pd.DataFrame] = _default_players_frame
sleeper_players_provider: Callable[[], dict[str, Any]] = _default_sleeper_players

_INDEX_TTL_SECONDS = 600.0
_index_lock = threading.Lock()
_index_cache: tuple[float, PlayerIndex] | None = None


def get_player_index(*, refresh: bool = False) -> PlayerIndex:
    global _index_cache
    cached = _index_cache
    if cached and not refresh and time.time() - cached[0] < _INDEX_TTL_SECONDS:
        return cached[1]
    with _index_lock:
        cached = _index_cache
        if cached and not refresh and time.time() - cached[0] < _INDEX_TTL_SECONDS:
            return cached[1]
        try:
            df = players_frame_provider()
        except Exception:
            df = pd.DataFrame()
        try:
            sleeper_players = sleeper_players_provider() or {}
        except Exception:
            sleeper_players = {}
        index = PlayerIndex(df, sleeper_players)
        if not index.by_id:
            raise ManualLeagueError("player_data_unavailable", "Player data isn't available right now. Try again soon.", 503)
        _index_cache = (time.time(), index)
        return index


def clear_player_index() -> None:
    global _index_cache
    _index_cache = None


# --- the parser ------------------------------------------------------------------------------------


def _choice(entry: dict[str, Any]) -> dict[str, Any]:
    return {
        "player_id": entry["player_id"],
        "name": entry["name"],
        "position": entry["position"],
        "team": entry["team"],
    }


def _defense_choice(code: str) -> dict[str, Any]:
    city, nickname = _TEAM_NAMES[code]
    return {"player_id": code, "name": f"{city} {nickname} D/ST", "position": "DEF", "team": code}


def _norm_text(value: str) -> str:
    return normalize_player_name(value)


_DEFENSE_LOOKUP: dict[str, set[str]] = {}
for _code, (_city, _nick) in _TEAM_NAMES.items():
    for _form in (_city, _nick, f"{_city} {_nick}", _code.casefold()):
        _DEFENSE_LOOKUP.setdefault(_norm_text(_form), set()).add(_code)
for _alias, _canon in TEAM_CODE_ALIASES.items():
    _DEFENSE_LOOKUP.setdefault(_alias.casefold(), set()).add(_canon)
_DEFENSE_LOOKUP["la"] = {"LAR", "LAC"}  # "LA" alone could be either Los Angeles team: never silently pick


def _is_tag(token: str) -> bool:
    upper = token.upper()
    return upper in _POSITION_TOKENS or upper in _TEAM_TOKENS or upper in _INJURY_TOKENS or upper in _DEFENSE_MARKERS


def _split_entries(text: str) -> list[tuple[int, str]]:
    """Cut pasted text into (line number, segment) pairs. Lines are split on tabs, ``;``, ``|`` and bullets; a comma splits a
    line only when it separates players ("Josh Allen, Justin Jefferson"), never inside "Allen, Josh" or "Josh Allen, BUF, QB"."""

    entries: list[tuple[int, str]] = []
    for number, raw in enumerate(text.splitlines(), start=1):
        line = _ANSI.sub("", unicodedata.normalize("NFKC", raw))
        line = "".join(ch for ch in line if ch.isprintable() or ch == "\t").strip()
        if not line:
            continue
        pieces: list[str] = []
        for chunk in _SEPARATOR_CHARS.split(line):
            chunk = chunk.strip()
            if chunk:
                pieces.extend(_split_commas(chunk))
        for piece in pieces:
            piece = _RANK_PREFIX.sub("", piece).strip()
            if piece:
                entries.append((number, piece))
    return entries


def _split_commas(chunk: str) -> list[str]:
    if "," not in chunk:
        return [chunk]
    parts = [p.strip() for p in chunk.split(",") if p.strip()]
    if len(parts) < 2:
        return parts or [chunk]

    def words(part: str) -> list[str]:
        tokens = [t for t in _BRACKETS.sub(" ", part).split() if not _JUNK_TOKEN.match(t)]
        while len(tokens) > 1 and _is_tag(tokens[-1]):
            tokens.pop()
        return tokens

    # "Allen, Josh" / "Allen, Josh KC QB" (MFL, Fleaflicker): two single-word pieces are one player, last name first.
    if len(words(parts[0])) == 1 and len(words(parts[1])) == 1 and not _is_tag(parts[0]):
        tokens = [t for t in _BRACKETS.sub(" ", parts[1]).split() if not _JUNK_TOKEN.match(t)]
        tags: list[str] = []
        while len(tokens) > 1 and _is_tag(tokens[-1]):
            tags.insert(0, tokens.pop())
        first = tokens[0]
        if not _is_tag(first) or first.upper() in {"JR", "SR"}:
            return [" ".join([first, parts[0], *tags])] + _glue_tag_pieces(parts[2:])
    return _glue_tag_pieces(parts)


def _glue_tag_pieces(parts: list[str]) -> list[str]:
    out: list[str] = []
    for part in parts:
        tokens = [t for t in _BRACKETS.sub(" ", part).split() if not _JUNK_TOKEN.match(t)]
        if out and tokens and all(_is_tag(t) for t in tokens):
            out[-1] = f"{out[-1]} {part}"
        else:
            out.append(part)
    return out


class _Entry:
    __slots__ = ("line", "text", "name", "position", "team", "defense", "suffix", "tag_only")

    def __init__(self, line: int, text: str):
        self.line = line
        self.text = text[:ENTRY_ECHO_CHARS]
        self.name = ""
        self.position = ""
        self.team = ""
        self.defense = False
        self.suffix = ""
        self.tag_only = False


def _read_entry(line: int, segment: str) -> _Entry | None:
    """Break one segment into a name and its tags (position, team, injury, defense marker). None for headings, slot labels,
    numbers and anything else that is not a player."""

    if _NOISE.search(segment):
        return None
    entry = _Entry(line, segment)
    cleaned = _BRACKETS.sub(" ", segment)
    tokens = [t.strip(",;:") for t in cleaned.split()]
    tokens = [t for t in tokens if t and not _JUNK_TOKEN.match(t)]
    if not tokens:
        return None
    joined = " ".join(tokens).upper()
    if joined in _SLOT_LABELS or _NUMBERISH.match(joined):
        return None
    # A line made only of tags ("BUF QB", "QB - KC", "Q") belongs to the player above it; "SEA D/ST" is a defense on its own.
    if all(_is_tag(t) for t in tokens):
        upper = [t.upper() for t in tokens]
        if any(t in _DEFENSE_MARKERS for t in upper) and any(t in _TEAM_TOKENS for t in upper):
            for token in upper:
                _apply_tag(entry, token)
            entry.defense = True
            return entry
        entry.tag_only = True
        for token in upper:
            _apply_tag(entry, token)
        return entry
    # Leading slot label ("QB Josh Allen", "FLEX Chris Olave", "Bench Chris Olave"). A strict position slot is a hint: the
    # platform only lets that position fill it.
    while len(tokens) > 1 and (
        tokens[0].upper() in _SLOT_LABELS or " ".join(tokens[:2]).upper() in _SLOT_LABELS
    ) and tokens[0].upper() not in _DEFENSE_MARKERS:
        drop = 2 if " ".join(tokens[:2]).upper() in _SLOT_LABELS else 1
        if drop == 1 and tokens[0].upper() in {"QB", "RB", "WR", "TE", "K"} and not entry.position:
            entry.position = tokens[0].upper()
        tokens = tokens[drop:]
    # Tags peeled from the tail: "Josh Allen BUF QB Q", "Justin Jefferson MIN - WR".
    tags: list[str] = []
    while len(tokens) > 1 and _is_tag(tokens[-1]):
        tags.append(tokens.pop().upper())
    for tag in tags:
        _apply_tag(entry, tag)
    # Tags may also sit in front of a defense name ("DEF Seattle Seahawks").
    while len(tokens) > 1 and tokens[0].upper() in _DEFENSE_MARKERS:
        entry.defense = True
        tokens.pop(0)
    if entry.defense:
        entry.name = " ".join(tokens)
        return entry
    if tokens[-1].casefold().strip(".") in _SUFFIX_FORMS and len(tokens) > 1:
        entry.suffix = _SUFFIX_FORMS[tokens[-1].casefold().strip(".")]
    name = " ".join(tokens).strip(" .,-")
    if not name or len(name) > 60 or any(ch.isdigit() for ch in name.replace("49ers", "")) or _URLISH.search(name):
        entry.name = name
        return entry
    entry.name = name
    return entry


def _apply_tag(entry: _Entry, token: str) -> None:
    if token in _DEFENSE_MARKERS:
        entry.defense = True
        entry.position = "DEF"
    elif token in _POSITION_TOKENS:
        position = _POSITION_ALIASES.get(token, token)
        if not entry.position:
            entry.position = position
    elif token in _TEAM_TOKENS:
        if not entry.team and token != "FA":
            entry.team = canonical_team(token)


def _merge_tag_only(entries: list[_Entry]) -> list[_Entry]:
    """Attach tag-only lines ("BUF QB", "QB - KC") to the player above them. A bare position line ("RB") never gets here: it is a
    slot label, and guessing which neighbour it describes would be a guess."""

    out: list[_Entry] = []
    for entry in entries:
        if not entry.tag_only:
            out.append(entry)
            continue
        previous = out[-1] if out else None
        if previous is None or previous.tag_only:
            continue
        if entry.team and not previous.team:
            previous.team = entry.team
        if entry.position and not previous.position:
            previous.position = entry.position
        if entry.defense:
            previous.defense = True
    return out


def _resolve_defense(entry: _Entry) -> dict[str, Any]:
    key = _norm_text(entry.name)
    codes = set(_DEFENSE_LOOKUP.get(key, set()))
    if not key and entry.team in _TEAM_NAMES:
        codes = {entry.team}
    if len(codes) == 1:
        code = next(iter(codes))
        if entry.team and entry.team != code:
            return {"status": "uncertain", "reason": "defense_unclear", "choices": [_defense_choice(code)]}
        return {"status": "matched", "choice": _defense_choice(code)}
    if codes:
        return {"status": "uncertain", "reason": "defense_unclear", "choices": [_defense_choice(c) for c in sorted(codes)][:MAX_CHOICES]}
    # Part of a team name ("New York", "Los Angeles", a typo): offer teams, never pick.
    near = sorted({c for form, cs in _DEFENSE_LOOKUP.items() if key and (key in form or form in key) and len(key) >= 3 for c in cs})
    if near:
        return {"status": "uncertain", "reason": "defense_unclear", "choices": [_defense_choice(c) for c in near][:MAX_CHOICES]}
    return {"status": "unmatched", "reason": "no_match"}


def _rank_choices(entries: list[dict[str, Any]], entry: _Entry) -> list[dict[str, Any]]:
    def score(candidate: dict[str, Any]) -> tuple[int, int, int, str]:
        return (
            0 if entry.position and candidate["position"] == entry.position else 1,
            0 if entry.team and candidate["team"] == entry.team else 1,
            0 if candidate["in_table"] else 1,
            candidate["name"],
        )

    return sorted(entries, key=score)


def _resolve_player(entry: _Entry, index: PlayerIndex, budget: dict[str, int]) -> dict[str, Any]:
    key = _norm_text(entry.name)
    if not key:
        return {"status": "unmatched", "reason": "no_match"}
    tokens = key.split()
    exact = index.candidates(key)
    if exact:
        pool = list(exact)
        if entry.suffix and len(pool) > 1:
            same_suffix = [c for c in pool if c["suffix"] == entry.suffix]
            if same_suffix:
                pool = same_suffix
        wrong_position = False
        if entry.position:
            at_position = [c for c in pool if c["position"] == entry.position]
            if at_position:
                pool = at_position
            else:
                wrong_position = True
        if wrong_position:
            return {
                "status": "uncertain",
                "reason": "position_differs",
                "choices": [_choice(c) for c in _rank_choices(exact, entry)[:MAX_CHOICES]],
            }
        if entry.team and len(pool) > 1:
            on_team = [c for c in pool if c["team"] == entry.team]
            if on_team:
                pool = on_team
        if len(pool) > 1:
            reason = "suffix_differs" if len({c["suffix"] for c in pool}) > 1 else "same_name"
            return {"status": "uncertain", "reason": reason, "choices": [_choice(c) for c in _rank_choices(pool, entry)[:MAX_CHOICES]]}
        only = pool[0]
        # Same-name people we are not choosing between still count: a retired "Marvin Harrison Sr." next to the active Jr.
        others = [e for e in index.by_key.get(key, {}).values() if e["player_id"] != only["player_id"]]
        if others and not entry.suffix and only["suffix"] and any(o["suffix"] != only["suffix"] for o in others):
            return {"status": "uncertain", "reason": "suffix_differs", "choices": [_choice(c) for c in _rank_choices([only] + others, entry)[:MAX_CHOICES]]}
        if entry.suffix and only["suffix"] and entry.suffix != only["suffix"]:
            return {"status": "uncertain", "reason": "suffix_differs", "choices": [_choice(only)]}
        if entry.team and only["team"] and entry.team != only["team"]:
            return {"status": "uncertain", "reason": "team_differs", "choices": [_choice(only)]}
        return {"status": "matched", "choice": _choice(only)}

    # Not an exact name. Everything below is a suggestion for the person to confirm, never a match.
    suggestions: list[dict[str, Any]] = []
    reason = ""
    folded = loose_name_key(entry.name)
    if folded and len(tokens) > 1:
        suggestions = index.loose_matches(entry.name)
        reason = "nickname"
    if not suggestions and len(tokens) == 2 and len(tokens[0]) <= 2:
        # "J. Allen" / "A J Brown": first initials and a full surname.
        initials, surname = tokens[0], tokens[1]
        suggestions = [e for e in index.surname_matches(surname) if e["key"][:1] == initials[:1]]
        reason = "initial_only"
    if not suggestions and len(tokens) == 1 and (entry.position or entry.team):
        surname = tokens[0]
        pool = index.surname_matches(surname)
        if entry.position:
            pool = [e for e in pool if e["position"] == entry.position]
        if entry.team:
            pool = [e for e in pool if e["team"] == entry.team]
        suggestions = pool
        reason = "last_name_only"
    if not suggestions and len(key) >= 5 and budget["fuzzy"] > 0:
        budget["fuzzy"] -= 1
        close = difflib.get_close_matches(key, index.fuzzy_keys(key), n=MAX_CHOICES, cutoff=0.86)
        suggestions = [e for k in close for e in index.by_key[k].values() if index.relevant(e)]
        reason = "similar_name"
    if entry.position:
        narrowed = [e for e in suggestions if e["position"] == entry.position]
        suggestions = narrowed or suggestions
    if suggestions:
        ranked = _rank_choices(list({e["player_id"]: e for e in suggestions}.values()), entry)[:MAX_CHOICES]
        return {"status": "uncertain", "reason": reason, "choices": [_choice(c) for c in ranked]}
    return {"status": "unmatched", "reason": "no_match"}


_UNCERTAIN_MESSAGES = {
    "same_name": "More than one player has this name. Pick the right one.",
    "suffix_differs": "Players with this name differ by Jr., Sr. or II. Pick the right one.",
    "team_differs": "The team on this line doesn't match the player we know. Did he change teams? Confirm him.",
    "position_differs": "The position on this line doesn't match this name. Pick the right player.",
    "nickname": "We found a similar name. Is this who you meant?",
    "initial_only": "Only an initial was given. Pick the right player.",
    "last_name_only": "Only a last name was given. Pick the right player.",
    "similar_name": "We found a similar spelling. Is this who you meant?",
    "defense_unclear": "Which team defense is this?",
}
_UNMATCHED_MESSAGES = {
    "no_match": "We couldn't match this to a player.",
    "not_a_player": "This doesn't look like a player name.",
}


def parse_roster_text(text: Any, *, index: PlayerIndex | None = None) -> dict[str, Any]:
    """Pasted roster text -> ``{matched, uncertain, unmatched, ...}``. Pure apart from the player index; never stores the text.

    Raises ``ManualLeagueError`` for empty or oversized input."""

    if not isinstance(text, str) or not text.strip():
        raise ManualLeagueError("empty_text", "Paste or type at least one player.")
    if len(text) > MAX_TEXT_CHARS:
        raise ManualLeagueError("text_too_large", f"That's too much text. Paste up to {MAX_TEXT_CHARS:,} characters.", 413)
    lines = text.splitlines()
    if len(lines) > MAX_LINES:
        raise ManualLeagueError("too_many_lines", f"That's too many lines. Paste up to {MAX_LINES} lines.", 413)
    if any(len(line) > MAX_RAW_LINE_CHARS for line in lines):
        raise ManualLeagueError("line_too_long", "One of the lines is far too long to be a player.", 413)

    segments = _split_entries(text)
    ignored = 0
    parsed: list[_Entry] = []
    for number, segment in segments:
        entry = _read_entry(number, segment[:MAX_LINE_CHARS])
        if entry is None:
            ignored += 1
        else:
            parsed.append(entry)
    parsed = _merge_tag_only(parsed)
    parsed = [e for e in parsed if not e.tag_only]
    if len(parsed) > MAX_ENTRIES:
        raise ManualLeagueError("too_many_entries", f"That's too many players. Paste up to {MAX_ENTRIES}.", 413)

    index = index or get_player_index()
    matched: list[dict[str, Any]] = []
    uncertain: list[dict[str, Any]] = []
    unmatched: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    duplicates = 0
    budget = {"fuzzy": MAX_FUZZY_LOOKUPS}
    for entry in parsed:
        if not entry.defense and (not entry.name or any(ch.isdigit() for ch in entry.name.replace("49ers", "")) or _URLISH.search(entry.name) or len(entry.name) > 60):
            result = {"status": "unmatched", "reason": "not_a_player"}
        elif entry.defense:
            result = _resolve_defense(entry)
        else:
            result = _resolve_player(entry, index, budget)
        base = {"line": entry.line, "text": entry.text}
        if result["status"] == "matched":
            choice = result["choice"]
            if choice["player_id"] in seen_ids:
                duplicates += 1
                continue
            seen_ids.add(choice["player_id"])
            matched.append({**base, **choice})
        elif result["status"] == "uncertain":
            uncertain.append(
                {**base, "reason": result["reason"], "message": _UNCERTAIN_MESSAGES[result["reason"]], "choices": result["choices"]}
            )
        else:
            unmatched.append({**base, "reason": result["reason"], "message": _UNMATCHED_MESSAGES[result["reason"]]})
    return {
        "ok": True,
        "matched": matched,
        "uncertain": uncertain,
        "unmatched": unmatched[:MAX_UNMATCHED_LISTED],
        "unmatched_total": len(unmatched),
        "ignored_count": ignored,
        "duplicate_count": duplicates,
        "line_count": len([line for line in lines if line.strip()]),
    }


# --- settings --------------------------------------------------------------------------------------

SCORING_PRESETS = ("standard", "half_ppr", "ppr")
FORMATS = ("redraft", "dynasty")
_REC_BY_PRESET = {"standard": 0.0, "half_ppr": 0.5, "ppr": 1.0}
TE_PREMIUM_BONUS = 0.5
DEFAULT_LINEUP = {"qb": 1, "rb": 2, "wr": 2, "te": 1, "flex": 1, "superflex": 0, "k": 0, "def": 0, "bench": 6}
_LINEUP_MAX = {"qb": 3, "rb": 6, "wr": 6, "te": 4, "flex": 6, "superflex": 3, "k": 2, "def": 2, "bench": 20}
_SLOT_NAMES = {"qb": "QB", "rb": "RB", "wr": "WR", "te": "TE", "flex": "FLEX", "superflex": "SUPER_FLEX", "k": "K", "def": "DEF", "bench": "BN"}
DEFAULT_SETTINGS = {
    "teams": 12,
    "scoring": "ppr",
    "te_premium": False,
    "superflex": False,
    "format": "redraft",
    "lineup": dict(DEFAULT_LINEUP),
}


def settings_options() -> dict[str, Any]:
    """What a screen needs to draw the settings form: allowed values, defaults and limits."""

    return {
        "defaults": {**DEFAULT_SETTINGS, "lineup": dict(DEFAULT_LINEUP)},
        "scoring_presets": list(SCORING_PRESETS),
        "formats": list(FORMATS),
        "teams": {"min": 2, "max": 32},
        "lineup_max": dict(_LINEUP_MAX),
        "te_premium_bonus": TE_PREMIUM_BONUS,
        "limits": {
            "max_text_chars": MAX_TEXT_CHARS,
            "max_lines": MAX_LINES,
            "max_roster_players": MAX_ROSTER_PLAYERS,
            "max_manual_leagues": MAX_MANUAL_LEAGUES,
        },
    }


def _int_in(value: Any, low: int, high: int, field: str) -> int:
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        raise ManualLeagueError("invalid_settings", f"{field} must be a whole number.")
    try:
        number = int(float(value))
    except (TypeError, ValueError):
        raise ManualLeagueError("invalid_settings", f"{field} must be a whole number.") from None
    if number < low or number > high:
        raise ManualLeagueError("invalid_settings", f"{field} must be between {low} and {high}.")
    return number


def normalize_settings(raw: Any, base: dict[str, Any] | None = None) -> dict[str, Any]:
    """Validate and complete the settings. ``base`` (an update) supplies values the request leaves out."""

    if raw is not None and not isinstance(raw, dict):
        raise ManualLeagueError("invalid_settings", "Settings must be an object.")
    raw = raw or {}
    merged = {**DEFAULT_SETTINGS, "lineup": dict(DEFAULT_LINEUP), **(base or {})}
    merged["lineup"] = {**DEFAULT_LINEUP, **dict((base or {}).get("lineup") or {})}
    for key in ("teams", "scoring", "te_premium", "superflex", "format"):
        if key in raw and raw[key] is not None:
            merged[key] = raw[key]
    lineup_raw = raw.get("lineup")
    if lineup_raw is not None:
        if not isinstance(lineup_raw, dict):
            raise ManualLeagueError("invalid_settings", "lineup must be an object.")
        unknown = set(lineup_raw) - set(_LINEUP_MAX)
        if unknown:
            raise ManualLeagueError("invalid_settings", f"Unknown lineup slot: {sorted(unknown)[0]}.")
        merged["lineup"].update(lineup_raw)
    merged["teams"] = _int_in(merged["teams"], 2, 32, "teams")
    if merged["scoring"] not in SCORING_PRESETS:
        raise ManualLeagueError("invalid_settings", "scoring must be one of: " + ", ".join(SCORING_PRESETS) + ".")
    if merged["format"] not in FORMATS:
        raise ManualLeagueError("invalid_settings", "format must be one of: " + ", ".join(FORMATS) + ".")
    for flag in ("te_premium", "superflex"):
        if not isinstance(merged[flag], bool):
            raise ManualLeagueError("invalid_settings", f"{flag} must be true or false.")
    lineup = {slot: _int_in(merged["lineup"].get(slot, 0), 0, _LINEUP_MAX[slot], f"lineup.{slot}") for slot in _LINEUP_MAX}
    if "superflex" in (lineup_raw or {}):
        pass  # an explicit slot count wins
    elif raw.get("superflex") is not None:
        lineup["superflex"] = max(1, lineup["superflex"]) if merged["superflex"] else 0
    merged["superflex"] = lineup["superflex"] > 0
    if sum(count for slot, count in lineup.items() if slot != "bench") < 1:
        raise ManualLeagueError("invalid_settings", "A lineup needs at least one starting slot.")
    merged["lineup"] = lineup
    return {key: merged[key] for key in DEFAULT_SETTINGS}


def roster_positions_for(settings: dict[str, Any]) -> list[str]:
    positions: list[str] = []
    for slot in ("qb", "rb", "wr", "te", "flex", "superflex", "k", "def", "bench"):
        positions.extend([_SLOT_NAMES[slot]] * int(settings["lineup"].get(slot, 0)))
    return positions


def scoring_settings_for(settings: dict[str, Any]) -> dict[str, float]:
    scoring = {
        "pass_yd": 0.04, "pass_td": 4.0, "pass_int": -2.0, "rush_yd": 0.1, "rush_td": 6.0,
        "rec": _REC_BY_PRESET[settings["scoring"]], "rec_yd": 0.1, "rec_td": 6.0, "fum_lost": -2.0,
    }
    if settings["te_premium"]:
        scoring["bonus_rec_te"] = TE_PREMIUM_BONUS
    return scoring


# --- records and snapshots -------------------------------------------------------------------------


def clean_label(value: Any, default: str, limit: int) -> str:
    text = " ".join("".join(ch for ch in unicodedata.normalize("NFKC", str(value or "")) if ch.isprintable()).split())
    return text[:limit].strip() or default


def default_season() -> int:
    try:
        from modules import sleeper

        return int(sleeper.default_player_stats_season())
    except Exception:
        return season_clock.current_season()


def validate_player_ids(player_ids: Any, index: PlayerIndex | None = None) -> list[str]:
    """The confirmed ids for a roster: unique, known and few. Unknown ids are refused, never dropped silently."""

    if not isinstance(player_ids, (list, tuple)):
        raise ManualLeagueError("invalid_players", "players must be a list of confirmed player ids.")
    ids: list[str] = []
    for raw in player_ids:
        player_id = normalize_player_id(raw) if isinstance(raw, (str, int)) and not isinstance(raw, bool) else ""
        if not player_id or len(player_id) > 24:
            raise ManualLeagueError("invalid_players", "Every player must be a confirmed player id.")
        if player_id not in ids:
            ids.append(player_id)
    if not ids:
        raise ManualLeagueError("invalid_players", "Add at least one confirmed player.")
    if len(ids) > MAX_ROSTER_PLAYERS:
        raise ManualLeagueError("too_many_players", f"A roster can hold up to {MAX_ROSTER_PLAYERS} players.", 413)
    index = index or get_player_index()
    unknown = [pid for pid in ids if pid not in index.by_id and pid not in _TEAM_NAMES]
    if unknown:
        raise ManualLeagueError("unknown_players", "Some players aren't ones we know. Re-check them and confirm again.")
    return ids


def build_record(
    *,
    name: Any,
    team_name: Any,
    season: Any,
    settings: dict[str, Any],
    player_ids: list[str],
    source_league_key: str = "",
    created_at: float | None = None,
) -> dict[str, Any]:
    now = time.time()
    year = default_season()
    if season in (None, ""):
        season_value = year
    else:
        season_value = _int_in(season, 2018, 2035, "season")
    return {
        "name": clean_label(name, "My typed-in team", 60),
        "team_name": clean_label(team_name, "My team", 40),
        "season": season_value,
        "settings": settings,
        "player_ids": list(player_ids),
        # A reference only (e.g. the ESPN league this replaces); the original league is never read, changed or removed from here.
        "source_league_key": clean_label(source_league_key, "", 64),
        "created_at": created_at or now,
        "updated_at": now,
    }


def build_snapshot(record: dict[str, Any], *, league_key: str, user_id: str) -> dict[str, Any]:
    settings = normalize_settings(record.get("settings") or {})
    player_ids = [str(pid) for pid in record.get("player_ids") or []]
    owner_id = "manual-team-1"
    team_name = clean_label(record.get("team_name"), "My team", 40)
    league = {
        "platform": MANUAL_PLATFORM,
        "manual": True,
        "league_id": league_key,
        "external_league_id": league_key,
        "name": clean_label(record.get("name"), "My typed-in team", 60),
        "season": str(record.get("season") or default_season()),
        "sport": "nfl",
        "status": "in_season",
        "total_rosters": settings["teams"],
        "settings": {"num_teams": settings["teams"], "type": 2 if settings["format"] == "dynasty" else 0},
        "scoring_settings": scoring_settings_for(settings),
        "roster_positions": roster_positions_for(settings),
    }
    roster = {
        "platform": MANUAL_PLATFORM,
        "roster_id": 1,
        "owner_id": owner_id,
        "players": player_ids,
        "starters": [],
        "reserve": [],
        "taxi": [],
        # No record: a typed-in team has no games. Zeros here would read as a real 0-0 record, so the keys are absent.
        "settings": {},
        "metadata": {"team_name": team_name},
    }
    user = {"user_id": owner_id, "username": "", "display_name": team_name, "avatar": "", "metadata": {"team_name": team_name}}
    return {
        "league_key": league_key,
        "league": league,
        "rosters": [roster],
        "users": [user],
        "teams": [{"roster_id": "1", "team_name": team_name, "owner_name": team_name, "player_count": len(player_ids), "matched_player_count": len(player_ids)}],
        "id_map": {},
        "diagnostics": {
            "teams_found": 1,
            "total_players_seen": len(player_ids),
            "canonical_matched_count": len(player_ids),
            "unmatched_count": 0,
            "ambiguous_count": 0,
            "ignored_non_player_count": 0,
            "matched_rate": 1.0,
            "unmapped_players": [],
        },
        "owner_user_id": user_id,
        "loaded_at": time.time(),
    }


def record_view(record: dict[str, Any], *, league_key: str, index: PlayerIndex | None = None) -> dict[str, Any]:
    """The editable form of a stored team: settings plus each player resolved for display."""

    index = index or get_player_index()
    players = []
    for pid in record.get("player_ids") or []:
        entry = index.by_id.get(str(pid))
        if entry:
            players.append(_choice(entry))
        elif str(pid) in _TEAM_NAMES:
            players.append(_defense_choice(str(pid)))
        else:
            players.append({"player_id": str(pid), "name": "", "position": "", "team": ""})
    return {
        "league_id": league_key,
        "platform": MANUAL_PLATFORM,
        "name": record.get("name") or "",
        "team_name": record.get("team_name") or "",
        "season": record.get("season"),
        "settings": normalize_settings(record.get("settings") or {}),
        "players": players,
        "source_league_id": record.get("source_league_key") or "",
        "created_at": record.get("created_at"),
        "updated_at": record.get("updated_at"),
    }


# --- storage (user_settings blob) ------------------------------------------------------------------


def read_records(config: dict, access_token: str, user_id: str) -> tuple[dict[str, dict[str, Any]], dict[str, Any], str]:
    """(records, the whole settings blob, error). Only the caller's own row is ever read (the token is theirs)."""

    from modules import account_store

    row, error = account_store.fetch_user_settings(config, access_token, user_id=user_id)
    if error:
        return {}, {}, error
    blob = dict(row.get("settings") or {})
    records = blob.get(SETTINGS_KEY)
    return (dict(records) if isinstance(records, dict) else {}), blob, ""


def store_record(
    config: dict, access_token: str, user_id: str, league_key: str, record: dict[str, Any] | None, *, must_exist: bool = False
) -> tuple[bool, str]:
    """Save one typed-in team (``record`` None removes it). (ok, reason); reason is "not_available", "not_found" or "too_many".

    The settings blob is read again and written under the per-user settings lock, so a change to anything else in it (another
    team, an alert choice) that lands at the same moment is kept."""

    from modules import account_store

    with account_store.user_settings_write_lock(user_id):
        records, blob, error = read_records(config, access_token, user_id)
        if error:
            return False, "not_available"
        if record is None:
            if league_key not in records:
                return True, ""
            records.pop(league_key)
        elif league_key not in records:
            if must_exist:
                return False, "not_found"
            if len(records) >= MAX_MANUAL_LEAGUES:
                return False, "too_many"
            records[league_key] = record
        else:
            records[league_key] = record
        if records:
            blob[SETTINGS_KEY] = records
        else:
            blob.pop(SETTINGS_KEY, None)
        payload = account_store.build_user_settings_payload(user_id=user_id, settings=blob)
        ok, _error = account_store.upsert_user_settings(config, access_token, payload)
        return (True, "") if ok else (False, "not_available")


# --- per-request login + snapshot cache (the Yahoo pattern: a typed-in team is read for its owner only) ---


class RequestLogin:
    """The caller's identity, resolved lazily so requests that never touch a typed-in team pay nothing.
    ``resolve`` returns ``(user_id, access_token)`` or None."""

    def __init__(self, resolver: Callable[[], tuple[str, str] | None]):
        self._resolver = resolver
        self._done = False
        self._value: tuple[str, str] | None = None

    def resolve(self) -> tuple[str, str] | None:
        if not self._done:
            try:
                self._value = self._resolver()
            except Exception:
                self._value = None
            self._done = True
        return self._value


_REQUEST_LOGIN: contextvars.ContextVar[RequestLogin | None] = contextvars.ContextVar("manual_request_login", default=None)


def bind_request_login(login: RequestLogin) -> contextvars.Token:
    return _REQUEST_LOGIN.set(login)


def bind_request_access(user_id: str, access_token: str) -> contextvars.Token:
    return _REQUEST_LOGIN.set(RequestLogin(lambda: (str(user_id), access_token)))


def reset_request_login(token: contextvars.Token) -> None:
    _REQUEST_LOGIN.reset(token)


_cache_lock = threading.Lock()
_snapshot_cache: dict[str, tuple[float, dict[str, Any]]] = {}


def _cache_key(league_key: str, user_id: str) -> str:
    return f"{league_key}\x00{user_id}"


def forget_snapshot(league_key: str, user_id: str) -> None:
    with _cache_lock:
        _snapshot_cache.pop(_cache_key(league_key, user_id), None)


def clear_snapshot_cache() -> None:
    with _cache_lock:
        _snapshot_cache.clear()


def get_league_snapshot(league_key: str, *, refresh: bool = False) -> dict[str, Any] | None:
    """The snapshot of the *bound* user's own typed-in team, or None (no login, not theirs, not found). Never served across
    users: the cache key carries the user id and the data is read with that user's own token."""

    if not is_league_key(league_key):
        return None
    login = _REQUEST_LOGIN.get()
    resolved = login.resolve() if login else None
    if not resolved:
        return None
    user_id, access_token = resolved
    key = _cache_key(league_key, user_id)
    cached = _snapshot_cache.get(key)
    if cached and not refresh and time.time() - cached[0] < SNAPSHOT_TTL_SECONDS:
        return cached[1]
    from modules import auth_supabase

    config = auth_supabase.get_supabase_config()
    records, _blob, error = read_records(config, access_token, user_id)
    if error:
        return cached[1] if cached else None
    record = records.get(league_key)
    if not isinstance(record, dict):
        return None
    snapshot = build_snapshot(record, league_key=league_key, user_id=user_id)
    with _cache_lock:
        if len(_snapshot_cache) > 512:
            _snapshot_cache.clear()
        _snapshot_cache[key] = (time.time(), snapshot)
    return snapshot


# --- which league routes a typed-in team can serve ---------------------------------------------------

MANUAL_SUPPORTED_ROUTES: tuple[str, ...] = (
    "",
    "/users",
    "/rosters",
    "/team-profiles",
    "/my-roster",
    "/my-team",
    "/rankings",
    "/players/search",
    "/waivers",
    "/trade-analyzer",
    "/alerts",  # news and injuries for the players on the team
    "/alerts/read",
    "/team-stance",  # the person's own declared Team Situation (contender / rebuild ...); the only posture a lone roster can have
    "/draft-picks",  # answers with an empty list and reason manual_not_supported
    "/settings-check",  # shows what the person typed (source "you"); nothing to ask
    "/save",
)
_SUPPORTED_DYNAMIC_ROUTES = (re.compile(r"^/players/[^/]+/rank$"),)


def is_supported_league_route(suffix: str) -> bool:
    clean = suffix.rstrip("/") if suffix not in ("", "/") else ""
    if clean in MANUAL_SUPPORTED_ROUTES:
        return True
    return any(pattern.match(clean) for pattern in _SUPPORTED_DYNAMIC_ROUTES)


def not_available_payload() -> dict[str, Any]:
    return {
        "ok": False,
        "error": NOT_AVAILABLE_MESSAGE,
        "detail": NOT_AVAILABLE_MESSAGE,
        "reason": NOT_AVAILABLE_REASON,
        "platform": MANUAL_PLATFORM,
    }


# Added to /waivers for a typed-in team: the pool is every current player not on the typed-in roster.
WAIVER_POOL_NOTE: dict[str, Any] = {
    "availability_unknown": True,
    "pool_scope": "not_on_your_team",
    "availability_note": "These are players who aren't on your team. Some may already be taken in your league.",
}

def apply_waiver_caveats(payload: dict[str, Any]) -> dict[str, Any]:
    """Waivers for a typed-in team: the pool is "not on your team", and the league's own waiver rules (FAAB or not, budget) are
    unknown, so bid guidance is switched off rather than invented."""

    def without_bids(item: Any) -> Any:
        if isinstance(item, dict) and "faab" in item:
            return {**item, "faab": {"applicable": False, "label": "", "why": "Your league's waiver rules aren't known for a typed-in team."}}
        return item

    out = {**payload, **WAIVER_POOL_NOTE}
    for field in ("players", "priority_adds"):
        if isinstance(out.get(field), list):
            out[field] = [without_bids(item) for item in out[field]]
    return out


FEATURE_SUPPORT: tuple[dict[str, str], ...] = (
    {"feature": "My Team", "status": "available", "note": "Your roster and suggested lineup."},
    {"feature": "Players", "status": "available", "note": "Player values for your scoring and lineup."},
    {"feature": "Waivers", "status": "available", "note": "Ideas from all players not on your team. Some may already be taken in your league."},
    {"feature": "News and injuries", "status": "available", "note": "For the players on your team."},
    {"feature": "Trade Analyzer", "status": "available", "note": "Player-for-player values. Draft picks aren't included."},
    {"feature": "Dashboard and team needs", "status": "not_available", "note": NOT_AVAILABLE_MESSAGE},
    {"feature": "Matchup", "status": "not_available", "note": NOT_AVAILABLE_MESSAGE},
    {"feature": "Standings and League Rankings", "status": "not_available", "note": NOT_AVAILABLE_MESSAGE},
    {"feature": "Trades with other teams", "status": "not_available", "note": NOT_AVAILABLE_MESSAGE},
)
