"""Article -> player identity for news surfaces (read-only, fail-closed).

Replaces bare "does the article text contain this player's name" with a
resolver that uses the identifiers we really hold:

* explicit ids carried on an item (Sleeper id / GSIS id) win outright;
* a name shared by several players (two "Mike Williams") is only resolved
  when exactly one candidate's team is also named in the article text
  (abbreviation, city or nickname); otherwise it is reported as ambiguous
  and NOT matched;
* a unique name matches on name alone (the previous behaviour);
* more than ``max_candidates`` distinct players still fails closed.

One matcher answers "is this article about this player?" for alerts, My news,
the player page's news and the news pushes (`concerns_player`,
`resolve_namesake_players`): ids the feed carries first, then the name (first-name
nicknames and "J. Allen" initials included) and, when two active players share
it, team and position evidence in the text (`resolve_among`). A shared name the
text cannot settle matches nobody.

GSIS ids come from the Sleeper dump already on disk
(``modules.gsis_crosswalk`` built from ``data/sleeper_players.json``).
Nothing here fetches a network resource or writes any file; the players
table is opened with SQLite's read-only mode so a request path can never
write back to ``data/players.db``.
"""

from __future__ import annotations

import re
import sqlite3
import unicodedata
import weakref
from collections import defaultdict
from dataclasses import dataclass
from typing import Any, Iterable, Mapping

import pandas as pd

from modules import news_signal
from modules.player_names import NICKNAMES

# Sleeper team abbreviation -> city / nickname spellings seen in headlines.
TEAM_ALIASES: dict[str, tuple[str, ...]] = {
    "ARI": ("cardinals", "arizona"),
    "ATL": ("falcons", "atlanta"),
    "BAL": ("ravens", "baltimore"),
    "BUF": ("bills", "buffalo"),
    "CAR": ("panthers", "carolina"),
    "CHI": ("bears", "chicago"),
    "CIN": ("bengals", "cincinnati"),
    "CLE": ("browns", "cleveland"),
    "DAL": ("cowboys", "dallas"),
    "DEN": ("broncos", "denver"),
    "DET": ("lions", "detroit"),
    "GB": ("packers", "green bay"),
    "HOU": ("texans", "houston"),
    "IND": ("colts", "indianapolis"),
    "JAX": ("jaguars", "jacksonville", "jags"),
    "KC": ("chiefs", "kansas city"),
    "LV": ("raiders", "las vegas"),
    "LAC": ("chargers",),
    "LAR": ("rams",),
    "MIA": ("dolphins", "miami"),
    "MIN": ("vikings", "minnesota"),
    "NE": ("patriots", "new england"),
    "NO": ("saints", "new orleans"),
    "NYG": ("giants",),
    "NYJ": ("jets",),
    "PHI": ("eagles", "philadelphia"),
    "PIT": ("steelers", "pittsburgh"),
    "SF": ("49ers", "san francisco", "niners"),
    "SEA": ("seahawks", "seattle"),
    "TB": ("buccaneers", "bucs", "tampa bay"),
    "TEN": ("titans", "tennessee"),
    "WAS": ("commanders", "washington"),
}

METHOD_EXPLICIT_ID = "explicit_id"
METHOD_UNIQUE_NAME = "unique_name"
METHOD_NAME_PLUS_TEAM = "name_plus_team"


@dataclass(frozen=True)
class PlayerMatch:
    player_id: str
    name: str
    team: str
    position: str
    method: str


def read_players_frame(db_path: str) -> pd.DataFrame:
    """The ``players`` table opened read-only; empty frame when missing.

    Deliberately not ``rankings.load_players`` / ``build_players_table``:
    those can write back to ``data/players.db``. Never raises.
    """

    try:
        uri = f"file:{db_path}?mode=ro"
        conn = sqlite3.connect(uri, uri=True)
        try:
            return pd.read_sql_query("SELECT * FROM players", conn)
        finally:
            conn.close()
    except Exception:  # noqa: BLE001 - missing file/table => honest empty
        return pd.DataFrame()


def team_mentioned(text_lower: str, team: str) -> bool:
    team = str(team or "").strip().upper()
    if not team:
        return False
    for alias in TEAM_ALIASES.get(team, ()):
        if news_signal.contains_phrase(text_lower, alias):
            return True
    return False


def _abbr_mentioned(raw_text: str, team: str) -> bool:
    team = str(team or "").strip().upper()
    return bool(team) and re.search(rf"(?<![A-Za-z0-9]){re.escape(team)}(?![A-Za-z0-9])", raw_text) is not None


class IdentityIndex:
    """Name -> candidate players, built once from a players frame."""

    def __init__(self, players_df: pd.DataFrame | None, *, sleeper_dump: Mapping[str, Any] | None = None):
        self.by_name: dict[str, list[PlayerMatch]] = defaultdict(list)
        self.by_id: dict[str, PlayerMatch] = {}
        self._gsis_to_id: dict[str, str] = {}
        self._crosswalk = None
        if sleeper_dump:
            from modules import gsis_crosswalk

            self._crosswalk = gsis_crosswalk.build_gsis_crosswalk(sleeper_dump)
            for sid in list(sleeper_dump):
                gsis, _ = self._crosswalk.lookup(sid)
                if gsis:
                    self._gsis_to_id[gsis] = str(sid)
        if players_df is None or getattr(players_df, "empty", True):
            return
        if "player_id" not in players_df.columns or "name" not in players_df.columns:
            return
        for record in players_df.to_dict("records"):
            pid = str(record.get("player_id") or "").strip()
            name = str(record.get("name") or "").strip()
            if not pid or not name:
                continue
            match = PlayerMatch(
                player_id=pid,
                name=name,
                team=str(record.get("team") or "").strip().upper(),
                position=str(record.get("position") or "").strip().upper(),
                method="",
            )
            self.by_id[pid] = match
            self.by_name[news_signal.normalize_player_name(name)].append(match)

    def gsis(self, sleeper_id: str) -> tuple[str | None, str | None]:
        """(gsis, unavailable_reason) for a Sleeper id; never guessed."""

        if self._crosswalk is None:
            return None, "no_gsis_crosswalk_available"
        return self._crosswalk.lookup(sleeper_id)

    def sleeper_id_for_gsis(self, gsis: str) -> str | None:
        return self._gsis_to_id.get(str(gsis or "").strip())


def _with_method(match: PlayerMatch, method: str) -> PlayerMatch:
    return PlayerMatch(match.player_id, match.name, match.team, match.position, method)


# Position words an article uses -> the position group they describe.
_POSITION_PHRASES: dict[str, tuple[str, ...]] = {
    "QB": ("quarterback", "qb"),
    "RB": ("running back", "runningback", "halfback", "tailback", "rb"),
    "WR": ("wide receiver", "wideout", "receiver", "wr"),
    "TE": ("tight end", "te"),
    "K": ("kicker", "placekicker"),
    "LB": ("linebacker", "lb"),
    "DL": ("defensive end", "defensive tackle", "defensive lineman", "edge rusher", "pass rusher", "nose tackle", "de", "dt"),
    "DB": ("cornerback", "safety", "defensive back", "cb"),
}
_POSITION_GROUP = {
    "QB": "QB", "RB": "RB", "FB": "RB", "WR": "WR", "TE": "TE", "K": "K", "PK": "K",
    "LB": "LB", "OLB": "LB", "ILB": "LB", "MLB": "LB",
    "DL": "DL", "DE": "DL", "DT": "DL", "NT": "DL", "EDGE": "DL",
    "DB": "DB", "CB": "DB", "S": "DB", "SS": "DB", "FS": "DB",
}
_JOINING = re.compile(r"[\'\u2018\u2019\u02bc`.]")
_NON_ALNUM = re.compile(r"[^a-z0-9]+")


def position_group(position: str) -> str:
    return _POSITION_GROUP.get(str(position or "").strip().upper(), "")


def _article_position_groups(raw_text: str) -> set[str]:
    lowered = raw_text.lower()
    found: set[str] = set()
    for group, phrases in _POSITION_PHRASES.items():
        for phrase in phrases:
            if re.search(rf"(?<![a-z0-9]){re.escape(phrase)}(?![a-z0-9])", lowered):
                found.add(group)
                break
    return found


def _tokens(text: str) -> list[str]:
    folded = unicodedata.normalize("NFKD", str(text or ""))
    folded = "".join(ch for ch in folded if not unicodedata.combining(ch)).casefold()
    return _NON_ALNUM.sub(" ", _JOINING.sub("", folded)).split()


def canon_name(name: str) -> str:
    """Normalized name (no suffix) with the first name folded through the nickname table:
    "Mike Williams Jr." and "Michael Williams" read the same."""

    tokens = news_signal.normalize_player_name(name).split()
    if len(tokens) > 1:
        tokens[0] = NICKNAMES.get(tokens[0], tokens[0])
    return " ".join(tokens)


def _canon_text(raw_text: str) -> str:
    """The article as ` token token `, every nickname token folded, for phrase tests."""

    tokens = [NICKNAMES.get(t, t) for t in _tokens(raw_text)]
    return " " + " ".join(tokens) + " "


def _initial_last(name: str) -> tuple[str, str]:
    parts = news_signal.normalize_player_name(name).split()
    if len(parts) < 2:
        return "", ""
    return parts[0][0], parts[-1]


def resolve_among(raw_text: str, candidates: Iterable[PlayerMatch]) -> PlayerMatch | None:
    """Which of several same-named players an article is about, from the text alone.

    A team named in the text (abbreviation, city or nickname) settles it when it is
    exactly one candidate's team; several candidates on the named teams are told apart
    by a position word. With no team named, a position word alone can settle it. Anything
    else (no evidence, or evidence for two) is None: the article is about nobody here."""

    cands = list(candidates)
    if not cands:
        return None
    lowered = raw_text.lower()
    by_team = [c for c in cands if team_mentioned(lowered, c.team) or _abbr_mentioned(raw_text, c.team)]
    groups = _article_position_groups(raw_text)
    pool = by_team if by_team else cands
    if len(by_team) == 1:
        return by_team[0]
    if groups:
        by_position = [c for c in pool if position_group(c.position) in groups]
        if len(by_position) == 1:
            return by_position[0]
    return None


class NamesakeDirectory:
    """Active players grouped by canonical name and by first initial plus surname."""

    def __init__(self, players_df: pd.DataFrame | None):
        self.by_canon: dict[str, list[PlayerMatch]] = defaultdict(list)
        self.by_initial_last: dict[tuple[str, str], list[PlayerMatch]] = defaultdict(list)
        self.by_last: dict[str, list[PlayerMatch]] = defaultdict(list)
        if players_df is None or getattr(players_df, "empty", True):
            return
        if "player_id" not in players_df.columns or "name" not in players_df.columns:
            return
        has_status = "status" in players_df.columns
        for record in players_df.to_dict("records"):
            pid = str(record.get("player_id") or "").strip()
            name = str(record.get("name") or "").strip()
            if not pid or not name:
                continue
            if has_status and str(record.get("status") or "").strip().lower() in {"inactive", "retired"}:
                continue
            ref = PlayerMatch(
                pid, name, str(record.get("team") or "").strip().upper(), str(record.get("position") or "").strip().upper(), ""
            )
            self.by_canon[canon_name(name)].append(ref)
            key = _initial_last(name)
            if key[0]:
                self.by_initial_last[key].append(ref)
                self.by_last[key[1]].append(ref)

    def surname_mates(self, player: PlayerMatch) -> list[PlayerMatch]:
        """Other active players with the same surname (a surname alone cannot tell them apart)."""

        return [c for c in self.by_last.get(_initial_last(player.name)[1], []) if c.player_id != player.player_id]

    def namesakes(self, player: PlayerMatch) -> list[PlayerMatch]:
        return [c for c in self.by_canon.get(canon_name(player.name), []) if c.player_id != player.player_id]


_DIRECTORY_CACHE: dict[str, Any] = {"frame": None, "value": None}


def namesake_directory(players_df: pd.DataFrame | None) -> NamesakeDirectory:
    """A directory for a frame, remembered for the last frame so one request builds it once.

    The frame is remembered by a weak reference, not by its id: a new day's frame can land on the
    freed address of the old one, and then an id would hand back yesterday's teams."""

    held = _DIRECTORY_CACHE["frame"]
    if players_df is not None and held is not None and held() is players_df:
        return _DIRECTORY_CACHE["value"]
    value = NamesakeDirectory(players_df)
    if players_df is not None:
        _DIRECTORY_CACHE.update(value=value, frame=weakref.ref(players_df))
    return value


_ID_KEYS = ("matched_player_id", "player_id", "sleeper_id")


def item_ids(item: Mapping[str, Any]) -> set[str]:
    ids = {str(item.get(k) or "").strip() for k in _ID_KEYS}
    for entry in item.get("matched_players") or []:
        if isinstance(entry, Mapping):
            ids.add(str(entry.get("matched_player_id") or "").strip())
    ids.discard("")
    return ids


def _name_text(item: Mapping[str, Any]) -> str:
    """Where a name counts: anywhere in a normal story, the headline-level fields only in a game recap."""

    if news_signal.is_game_story(item):
        return " ".join(str(item.get(k) or "") for k in ("title", "summary", "description"))
    return news_signal.article_text(item)


def concerns_player(
    item: Mapping[str, Any],
    player: PlayerMatch,
    directory: NamesakeDirectory | None,
) -> bool:
    """Is this article about ``player``? Ids on the item decide first; otherwise the name
    (nicknames and initials included) and, for a shared name, team and position evidence."""

    ids = item_ids(item)
    if ids:
        return player.player_id in ids
    raw = _name_text(item)
    if _canon_phrase(raw, canon_name(player.name)):
        namesakes = directory.namesakes(player) if directory is not None else []
        if not namesakes:
            return True
        chosen = resolve_among(raw, [player, *namesakes])
        return chosen is not None and chosen.player_id == player.player_id
    initial, last = _initial_last(player.name)
    if initial and re.search(rf"(?<![A-Za-z]){initial}\.\s?{re.escape(last)}(?![A-Za-z])", raw, re.IGNORECASE):
        cands = directory.by_initial_last.get((initial, last), []) if directory is not None else []
        cands = [c for c in cands if c.player_id != player.player_id]
        if not cands:
            return True
        chosen = resolve_among(raw, [player, *cands])
        return chosen is not None and chosen.player_id == player.player_id
    return False


def _canon_phrase(raw_text: str, canon: str) -> bool:
    return bool(canon) and f" {canon} " in _canon_text(raw_text)


def resolve_namesake_players(item: Mapping[str, Any], directory: NamesakeDirectory) -> list[PlayerMatch]:
    """Players an article is about among names several active players share: the one
    the text settles, never a guess. Empty when the text cannot tell them apart."""

    raw = _name_text(item)
    canon_text = _canon_text(raw)
    out: dict[str, PlayerMatch] = {}
    for canon, cands in directory.by_canon.items():
        if len(cands) < 2 or f" {canon} " not in canon_text:
            continue
        chosen = resolve_among(raw, cands)
        if chosen is not None:
            out.setdefault(chosen.player_id, _with_method(chosen, METHOD_NAME_PLUS_TEAM))
    return list(out.values())


def match_article_players(
    item: Mapping[str, Any],
    index: IdentityIndex,
    *,
    max_candidates: int = 2,
) -> tuple[list[PlayerMatch], list[str]]:
    """Resolve the players an article is about.

    Returns ``(matches, ambiguous_names)``. ``matches`` is empty (fail
    closed) when nothing resolves or more than ``max_candidates`` distinct
    players are named. ``ambiguous_names`` lists names that exist for
    several players and could not be disambiguated by a team mention.
    """

    explicit: list[PlayerMatch] = []
    for key in ("matched_player_id", "player_id", "sleeper_id"):
        pid = str(item.get(key) or "").strip()
        if pid and pid in index.by_id:
            explicit.append(_with_method(index.by_id[pid], METHOD_EXPLICIT_ID))
            break
    else:
        gsis = str(item.get("gsis_id") or "").strip()
        sid = index.sleeper_id_for_gsis(gsis) if gsis else None
        if sid and sid in index.by_id:
            explicit.append(_with_method(index.by_id[sid], METHOD_EXPLICIT_ID))
    if explicit:
        return explicit, []

    raw_text = news_signal.article_text(item)
    text_lower = raw_text.lower()
    found: dict[str, PlayerMatch] = {}
    ambiguous: list[str] = []
    for norm_name, candidates in index.by_name.items():
        if not norm_name or norm_name not in text_lower:
            continue
        if not news_signal.contains_phrase(raw_text, norm_name):
            continue
        if len(candidates) == 1:
            found.setdefault(candidates[0].player_id, _with_method(candidates[0], METHOD_UNIQUE_NAME))
            continue
        chosen = resolve_among(raw_text, candidates)
        if chosen is not None:
            found.setdefault(chosen.player_id, _with_method(chosen, METHOD_NAME_PLUS_TEAM))
        else:
            ambiguous.append(norm_name)
    matches = list(found.values())
    if not matches or len(matches) > max_candidates:
        return [], ambiguous
    return matches, ambiguous


def article_names_player(
    item: Mapping[str, Any],
    player_id: str,
    player_name: str,
    players_df: pd.DataFrame | None,
) -> bool:
    """Does this article concern ``player_id``? See `concerns_player`: the same matcher
    the alerts, My news and the news pushes use."""

    directory = namesake_directory(players_df) if players_df is not None else None
    team, position = "", ""
    if players_df is not None and not getattr(players_df, "empty", True) and "player_id" in players_df.columns:
        rows = players_df[players_df["player_id"].astype(str) == str(player_id)]
        if len(rows):
            team = str(rows.iloc[0].get("team") or "").strip().upper()
            position = str(rows.iloc[0].get("position") or "").strip().upper()
    return concerns_player(item, PlayerMatch(str(player_id), player_name, team, position, ""), directory)


_INDEX_CACHE: dict[str, Any] = {"key": None, "value": None}


def load_index(db_path: str) -> tuple[pd.DataFrame, IdentityIndex]:
    """(players frame, identity index), rebuilt only when players.db or the
    on-disk Sleeper dump changes. Disk reads only, never a network fetch."""

    import os

    from modules import sleeper

    def _mtime(path: str) -> int:
        try:
            return os.stat(path).st_mtime_ns
        except OSError:
            return 0

    key = (db_path, _mtime(db_path), _mtime(sleeper.PLAYERS_CACHE_PATH))
    if _INDEX_CACHE["key"] == key and _INDEX_CACHE["value"] is not None:
        return _INDEX_CACHE["value"]
    frame = read_players_frame(db_path)
    try:
        dump, _ = sleeper.load_cached_players_disk()
    except Exception:  # noqa: BLE001
        dump = {}
    value = (frame, IdentityIndex(frame, sleeper_dump=dump))
    _INDEX_CACHE.update(key=key, value=value)
    return value
