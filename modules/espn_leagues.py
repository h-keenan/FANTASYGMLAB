"""ESPN leagues for the FastAPI service (web-next and mobile).

ESPN import used to exist only in the legacy Streamlit app
(modules/platform_import_ui.py). This module is the API-side version, and it
is deliberately a narrow, honest slice rather than a second platform layer:

* An ESPN league is identified everywhere by one string key,
  ``espn:{league_id}:{season}`` (see ``build_espn_league_key``). That key is
  the ``saved_leagues.league_id`` value, so the platform marker lives in the
  existing column and no schema change is needed. It can never collide with
  a Sleeper league id, which is always purely numeric.
* ``load_league_snapshot`` loads the league from ESPN's public API once and
  translates it into the Sleeper-shaped league / rosters / users payloads the
  valuation, roster and trade engines already consume. ``modules.sleeper``'s
  league getters hand ESPN keys to this module, so those engines run
  unchanged on ESPN rosters.
* Only the features the snapshot can genuinely feed are open to ESPN keys
  (``ESPN_SUPPORTED_LEAGUE_ROUTES``). Everything else that needs Sleeper-only
  data (matchups, transactions, waivers, drafts, traded picks, news-to-roster
  alerts, ...) is refused by the API with ``ESPN_NOT_AVAILABLE_MESSAGE``
  rather than quietly running on empty data.

Private ESPN leagues need the user's ``espn_s2`` and ``SWID`` cookies on every
read. Those are stored encrypted by ``modules.espn_credentials`` and handed to
this module only per request (``bind_request_credentials``); this module never
persists or logs them. A private league loads through ``credentials`` and its
snapshot is cached per user, never in the shared cache, so one user's private
roster can't be served to another. Without saved credentials a private league
still comes back as ``private_league``.
"""

from __future__ import annotations

import contextvars
import re
import threading
import time
from typing import Any, Callable

import pandas as pd
from modules import league_settings_check
from modules.coerce import float_or_default

ESPN_PLATFORM = "espn"
ESPN_LEAGUE_KEY_PREFIX = "espn:"
ESPN_NOT_AVAILABLE_MESSAGE = "Not available for ESPN leagues yet."
ESPN_NOT_AVAILABLE_REASON = "espn_not_supported"

PLAYERS_DB_PATH = "data/players.db"
ESPN_SNAPSHOT_TTL_SECONDS = 5 * 60
ESPN_MIN_SEASON = 2018
ESPN_MAX_SEASON = 2035

# Same thresholds the Streamlit import uses (modules.platform_import_ui):
# below 60% of roster players mapped to FantasyDesk player ids, values and
# trade grades would describe a different roster than the user's real one.
ESPN_MAPPING_BLOCK_THRESHOLD = 0.60

_KEY_PATTERN = re.compile(r"^espn:(\d{1,12}):(\d{4})$")

# League-scoped routes (the part after /v1/leagues/{league_id}) that an ESPN
# league can actually serve. Every other /v1/leagues/{espn key}/... route is
# refused with ESPN_NOT_AVAILABLE_MESSAGE.
ESPN_SUPPORTED_LEAGUE_ROUTES: tuple[str, ...] = (
    "",
    "/users",
    "/rosters",
    "/team-profiles",
    "/team-rankings",
    "/my-roster",
    "/my-team",
    "/my-team-needs",
    "/rankings",
    "/trade-analyzer",
    # Dashboard and Matchup run on the platform's current-week data
    # (modules.external_matchups) and omit what it can't support.
    "/dashboard",
    "/matchup",
    "/matchup/what-if",
    # Answers with an empty list and reason espn_not_supported (ESPN exposes
    # no future-pick ownership), so Trade Analyzer runs players-only.
    "/draft-picks",
    # Player name search and `?ids=` lookup over the league's own valued pool (the same pool as /rankings); `available_only`
    # reads this league's own rosters. A private league is read with the caller's own login, like every route above.
    "/players/search",
    # Removing, archiving and restoring a saved league only write the caller's own saved row, whatever the platform.
    "/save",
    "/archive",
    "/restore",
)
_SUPPORTED_DYNAMIC_ROUTES = (re.compile(r"^/players/[^/]+/rank$"),)

# What the import step tells the user, before they save the league. Kept in
# one place so the API, web and mobile all show the same list.
ESPN_FEATURE_SUPPORT: tuple[dict[str, str], ...] = (
    {"feature": "My Team", "status": "available", "note": "Your roster, suggested lineup and team needs."},
    {"feature": "Trade Analyzer", "status": "available", "note": "Player-for-player trades. Draft picks aren't included."},
    {"feature": "Players", "status": "available", "note": "Player values for your league's scoring and lineup."},
    {
        "feature": "League Rankings",
        "status": "available",
        "note": (
            "Team power and roster rankings. Draft capital assumes each team holds its own future picks; "
            "playoff odds aren't included."
        ),
    },
    {"feature": "Today", "status": "available", "note": "Your lineup, this week's matchup and the standings. Waiver adds, trade ideas and news aren't included."},
    {"feature": "Matchup", "status": "available", "note": "This week's opponent, both lineups and what-if swaps."},
    {"feature": "Waivers", "status": "not_available", "note": ESPN_NOT_AVAILABLE_MESSAGE},
    {"feature": "Trade Hub and Trade Finder", "status": "not_available", "note": ESPN_NOT_AVAILABLE_MESSAGE},
    {"feature": "Alerts", "status": "not_available", "note": ESPN_NOT_AVAILABLE_MESSAGE},
    {"feature": "GM Plan", "status": "not_available", "note": ESPN_NOT_AVAILABLE_MESSAGE},
    {"feature": "Draft Center and Live Draft", "status": "not_available", "note": ESPN_NOT_AVAILABLE_MESSAGE},
    {"feature": "League Recaps", "status": "not_available", "note": ESPN_NOT_AVAILABLE_MESSAGE},
    {"feature": "Portfolio", "status": "not_available", "note": ESPN_NOT_AVAILABLE_MESSAGE},
)

# ESPN lineup slot name -> the Sleeper roster_positions token that
# modules.league_value_settings.detect_league_value_settings_from_payload
# already understands. Slots with no fantasy value here (head coach, punter,
# the unused "TQB"/"ER" slots) are dropped.
_SLOT_TO_SLEEPER_POSITION = {
    "QB": "QB",
    "RB": "RB",
    "WR": "WR",
    "TE": "TE",
    "K": "K",
    "D/ST": "DEF",
    "RB/WR/TE": "FLEX",
    "RB/WR": "WRRB_FLEX",
    "WR/TE": "REC_FLEX",
    "OP": "SUPER_FLEX",
    "DT": "DL",
    "DE": "DL",
    "DL": "DL",
    "LB": "LB",
    "CB": "DB",
    "S": "DB",
    "DB": "DB",
    "DP": "IDP_FLEX",
    "BE": "BN",
    "IR": "IR",
}
_STARTER_SLOT_ORDER = (
    "QB", "RB", "WR", "TE", "RB/WR", "WR/TE", "RB/WR/TE", "OP", "K", "D/ST",
    "DT", "DE", "DL", "LB", "CB", "S", "DB", "DP",
)
_BENCH_LINEUP_SLOTS = {"BE", "IR"}

# ESPN scoring item abbreviation -> Sleeper scoring_settings key.
_SCORING_ABBR_TO_SLEEPER = {
    "REC": "rec",
    "PTD": "pass_td",
    "INTT": "pass_int",
    "FUML": "fum_lost",
    "PY": "pass_yd",
    "RY": "rush_yd",
    "REY": "rec_yd",
    "RTD": "rush_td",
    "RETD": "rec_td",
}
_ESPN_RECEPTION_STAT_ID = 53
_ESPN_TE_SLOT_ID = "6"


class ESPNLeagueError(RuntimeError):
    """A league could not be loaded. ``reason`` is a stable, client-facing code."""

    def __init__(self, reason: str, message: str):
        super().__init__(message)
        self.reason = reason
        self.message = message


ERROR_MESSAGES = {
    "invalid_input": "Enter an ESPN league ID (numbers only) and a season.",
    "private_league": (
        "This ESPN league is private. Connect your ESPN login so FantasyDesk can read it, or ask "
        "your league manager to make it viewable to the public (League Settings > Make League "
        "Viewable to Public)."
    ),
    "espn_login_rejected": (
        "ESPN didn't accept your saved login, or that account can't see this league. Reconnect "
        "ESPN with fresh values and check you're using the account that's in the league."
    ),
    "league_not_found": "We couldn't find that ESPN league for that season. Check the league ID and season.",
    "espn_rate_limited": "ESPN is limiting requests right now. Please try again in a minute.",
    "no_teams": "That ESPN league loaded, but it has no teams or rosters yet.",
    "espn_unavailable": "ESPN didn't respond. Please try again in a moment.",
    "mapping_too_low": (
        "That ESPN league loaded, but too few of its players matched FantasyDesk's player list "
        "to value the rosters accurately."
    ),
}


def _safe_text(value: Any) -> str:
    return "" if value is None else str(value).strip()


def _safe_int(value: Any, default: int = 0) -> int:
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return default


def normalize_espn_league_id(value: Any) -> str:
    text = _safe_text(value)
    return text if text.isdigit() and len(text) <= 12 else ""


def normalize_espn_season(value: Any) -> int:
    season = _safe_int(value, 0)
    return season if ESPN_MIN_SEASON <= season <= ESPN_MAX_SEASON else 0


def build_espn_league_key(league_id: Any, season: Any) -> str:
    clean_id = normalize_espn_league_id(league_id)
    clean_season = normalize_espn_season(season)
    if not clean_id or not clean_season:
        return ""
    return f"{ESPN_LEAGUE_KEY_PREFIX}{int(clean_id)}:{clean_season}"


def parse_espn_league_key(value: Any) -> tuple[str, int] | None:
    match = _KEY_PATTERN.match(_safe_text(value))
    if not match:
        return None
    season = normalize_espn_season(match.group(2))
    if not season:
        return None
    return str(int(match.group(1))), season


def is_espn_league_key(value: Any) -> bool:
    """Cheap prefix check (no parsing) used on hot Sleeper code paths."""

    return isinstance(value, str) and value.startswith(ESPN_LEAGUE_KEY_PREFIX)


def league_platform(value: Any) -> str:
    return ESPN_PLATFORM if is_espn_league_key(value) else "sleeper"


def is_supported_league_route(suffix: str) -> bool:
    """`suffix` is the path after /v1/leagues/{league_id}, e.g. "/my-team"."""

    clean = suffix.rstrip("/") if suffix not in ("", "/") else ""
    if clean in ESPN_SUPPORTED_LEAGUE_ROUTES:
        return True
    return any(pattern.match(clean) for pattern in _SUPPORTED_DYNAMIC_ROUTES)


_LEAGUE_PATH_PATTERN = re.compile(r"^/v1/(?:leagues|portfolio/leagues)/(espn:[^/]*)(/.*)?$")


def gated_league_path(path: str) -> bool:
    """True when `path` asks an ESPN league for a feature it can't serve.

    Covers every /v1/leagues/{espn key}/... route outside
    ESPN_SUPPORTED_LEAGUE_ROUTES. Portfolio's per-league row is answered by
    the Portfolio code itself (a failed row with a reason), not here.
    """

    match = _LEAGUE_PATH_PATTERN.match(path or "")
    if not match or path.startswith("/v1/portfolio/"):
        return False
    return not is_supported_league_route(match.group(2) or "")


def not_available_payload() -> dict[str, Any]:
    return {
        "ok": False,
        "error": ESPN_NOT_AVAILABLE_MESSAGE,
        "detail": ESPN_NOT_AVAILABLE_MESSAGE,
        "reason": ESPN_NOT_AVAILABLE_REASON,
        "platform": ESPN_PLATFORM,
    }


# ---------------------------------------------------------------------------
# Translation from espn_api objects to Sleeper-shaped payloads
# ---------------------------------------------------------------------------


def _owner_display_name(team: Any) -> str:
    owners = getattr(team, "owners", None) or []
    names: list[str] = []
    for owner in owners if isinstance(owners, list) else [owners]:
        if isinstance(owner, dict):
            name = _safe_text(owner.get("displayName")) or " ".join(
                part for part in (_safe_text(owner.get("firstName")), _safe_text(owner.get("lastName"))) if part
            )
        else:
            name = _safe_text(owner)
        if name:
            names.append(name)
    return ", ".join(names)


def _roster_positions(slot_counts: dict[str, Any]) -> list[str]:
    positions: list[str] = []
    for slot in _STARTER_SLOT_ORDER:
        token = _SLOT_TO_SLEEPER_POSITION.get(slot)
        positions.extend([token] * max(0, _safe_int(slot_counts.get(slot), 0)))
    positions.extend(["BN"] * max(0, _safe_int(slot_counts.get("BE"), 0)))
    positions.extend(["IR"] * max(0, _safe_int(slot_counts.get("IR"), 0)))
    return positions


def _scoring_settings(settings: Any) -> dict[str, float]:
    scoring: dict[str, float] = {}
    base_reception = None
    for item in getattr(settings, "scoring_format", None) or []:
        if not isinstance(item, dict):
            continue
        key = _SCORING_ABBR_TO_SLEEPER.get(_safe_text(item.get("abbr")).upper())
        if key:
            scoring[key] = float_or_default(item.get("points"))
            if key == "rec":
                base_reception = scoring[key]
    raw = getattr(settings, "_raw_scoring_settings", None)
    raw_items = raw.get("scoringItems") if isinstance(raw, dict) else None
    for item in raw_items or []:
        if not isinstance(item, dict) or _safe_int(item.get("statId"), -1) != _ESPN_RECEPTION_STAT_ID:
            continue
        overrides = item.get("pointsOverrides") if isinstance(item.get("pointsOverrides"), dict) else {}
        te_points = overrides.get(_ESPN_TE_SLOT_ID, overrides.get(int(_ESPN_TE_SLOT_ID)))
        if te_points is not None:
            bonus = float_or_default(te_points) - float_or_default(base_reception if base_reception is not None else item.get("points"))
            if bonus > 0:
                scoring["bonus_rec_te"] = round(bonus, 3)
    return scoring


def _league_type(settings: Any, roster_size: int) -> int:
    """Sleeper's settings.type (0 redraft, 1 keeper, 2 dynasty).

    ESPN has no dynasty flag. A league that keeps (nearly) the whole roster
    is a dynasty league in practice; any other keeper count is a keeper
    league; zero keepers is redraft."""

    keepers = _safe_int(getattr(settings, "keeper_count", 0), 0)
    if keepers <= 0:
        return 0
    if roster_size and keepers >= max(1, roster_size - 2):
        return 2
    return 1


def build_snapshot(
    raw_league: Any,
    *,
    league_key: str,
    df_players: pd.DataFrame | None,
    adapter_factory: Callable[..., Any] | None = None,
    sleeper_players: dict[str, Any] | None = None,
    espn_crosswalk: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Translate a loaded espn_api League into the payloads the API serves.

    ``espn_crosswalk`` (ESPN id -> Sleeper id) and ``sleeper_players``
    (Sleeper's players/nfl dump) let the adapter map players by exact id and
    match names against every Sleeper player, not only the valued table."""

    from modules.platforms.espn import get_espn_adapter

    adapter = (adapter_factory or get_espn_adapter)(
        df_players=df_players,
        sleeper_players=sleeper_players,
        espn_crosswalk=espn_crosswalk,
    )
    settings = getattr(raw_league, "settings", None)
    slot_counts = getattr(settings, "position_slot_counts", None) or {}
    roster_positions = _roster_positions(slot_counts if isinstance(slot_counts, dict) else {})
    teams = list(getattr(raw_league, "teams", None) or [])
    parsed = parse_espn_league_key(league_key) or ("", 0)

    rosters: list[dict[str, Any]] = []
    users: list[dict[str, Any]] = []
    team_summaries: list[dict[str, Any]] = []
    lineups: dict[str, dict[str, Any]] = {}
    pairings: dict[str, dict[str, Any]] = {}
    current_week = _safe_int(getattr(raw_league, "current_week", 0), 0)
    for team in teams:
        roster_id = _safe_int(getattr(team, "team_id", 0), 0)
        owner_id = f"espn-team-{roster_id}"
        team_name = _safe_text(getattr(team, "team_name", "")) or f"Team {roster_id}"
        owner_name = _owner_display_name(team) or team_name
        roster_players = list(getattr(team, "roster", None) or [])
        players: list[str] = []
        starters: list[str] = []
        reserve: list[str] = []
        starter_slots: list[str] = []
        unmapped_starters: list[dict[str, str]] = []
        for player in roster_players:
            canonical, _method = adapter._canonicalize_player(player)
            slot = _safe_text(getattr(player, "lineupSlot", "")).upper()
            if not canonical:
                if slot and slot not in _BENCH_LINEUP_SLOTS:
                    unmapped_starters.append(
                        {
                            "name": _safe_text(getattr(player, "name", "")),
                            "position": _safe_text(getattr(player, "position", "")),
                            "team": _safe_text(getattr(player, "proTeam", "")),
                            "slot": _SLOT_TO_SLEEPER_POSITION.get(slot, slot),
                        }
                    )
                continue
            if canonical in players:
                continue
            players.append(canonical)
            if slot == "IR":
                reserve.append(canonical)
            elif slot and slot not in _BENCH_LINEUP_SLOTS:
                starters.append(canonical)
                starter_slots.append(_SLOT_TO_SLEEPER_POSITION.get(slot, slot))
        lineups[str(roster_id)] = {"starters": list(starters), "slots": starter_slots, "unmapped": unmapped_starters}
        # Current-week pairing: espn_api keeps each team's opponents and scores per
        # week (a bye week lists the team itself as the opponent).
        week_index = current_week - 1
        schedule = list(getattr(team, "schedule", None) or [])
        scores = list(getattr(team, "scores", None) or [])
        if 0 <= week_index < len(schedule):
            opponent = schedule[week_index]
            opponent_id = _safe_int(getattr(opponent, "team_id", opponent), 0)
            score = scores[week_index] if week_index < len(scores) else None
            pairings[str(roster_id)] = {
                "opponent": str(opponent_id) if opponent_id and opponent_id != roster_id else "",
                "points": float_or_default(score) if isinstance(score, (int, float)) and score > 0 else None,
            }
        rosters.append(
            {
                "platform": ESPN_PLATFORM,
                "roster_id": roster_id,
                "owner_id": owner_id,
                "players": players,
                "starters": starters,
                "reserve": reserve,
                "taxi": [],
                "settings": {
                    "wins": _safe_int(getattr(team, "wins", 0)),
                    "losses": _safe_int(getattr(team, "losses", 0)),
                    "ties": _safe_int(getattr(team, "ties", 0)),
                    "fpts": int(float_or_default(getattr(team, "points_for", 0.0))),
                    "fpts_decimal": int(round((float_or_default(getattr(team, "points_for", 0.0)) % 1) * 100)),
                    "fpts_against": int(float_or_default(getattr(team, "points_against", 0.0))),
                    "fpts_against_decimal": int(
                        round((float_or_default(getattr(team, "points_against", 0.0)) % 1) * 100)
                    ),
                },
                "metadata": {"team_name": team_name},
            }
        )
        users.append(
            {
                "user_id": owner_id,
                "username": "",
                "display_name": owner_name,
                "avatar": "",
                "metadata": {"team_name": team_name},
            }
        )
        team_summaries.append(
            {
                "roster_id": str(roster_id),
                "team_name": team_name,
                "owner_name": owner_name,
                "player_count": len(roster_players),
                "matched_player_count": len(players),
            }
        )

    diagnostics = adapter.mapping_diagnostics()
    total = _safe_int(diagnostics.get("total_espn_players_seen"), 0)
    matched = _safe_int(diagnostics.get("canonical_matched_count"), 0)
    team_count = _safe_int(getattr(settings, "team_count", 0), 0) or len(teams)
    roster_size = sum(1 for pos in roster_positions if pos != "IR")
    league = {
        "platform": ESPN_PLATFORM,
        "league_id": league_key,
        "espn_league_id": parsed[0],
        "name": _safe_text(getattr(settings, "name", "")) or "ESPN league",
        "season": str(parsed[1] or _safe_text(getattr(raw_league, "year", ""))),
        "sport": "nfl",
        # Not "complete": FantasyDesk's Sleeper rollover check keys off that
        # status, and ESPN league ids do not change between seasons.
        "status": "in_season",
        "total_rosters": team_count,
        "settings": {
            "type": _league_type(settings, roster_size),
            "num_teams": team_count,
            "playoff_teams": _safe_int(getattr(settings, "playoff_team_count", 0), 0),
            "reserve_slots": _safe_int(slot_counts.get("IR"), 0) if isinstance(slot_counts, dict) else 0,
            "leg": _safe_int(getattr(raw_league, "current_week", 0), 0),
        },
        "scoring_settings": _scoring_settings(settings),
        "roster_positions": roster_positions,
        # ESPN has no league type setting: it is inferred from the keeper count, so it is a guess.
        "settings_provenance": {"league_type": "guess"},
    }
    unmatched_examples = [
        {key: _safe_text(item.get(key)) for key in ("name", "position", "team")}
        for item in (diagnostics.get("unmatched_examples") or [])
        if isinstance(item, dict)
    ]
    return {
        "league_key": league_key,
        "league": league,
        "rosters": rosters,
        "users": users,
        "teams": team_summaries,
        # This week's lineups (starters in slot order, unmapped starters named)
        # and pairings, read from the same single load: ESPN needs no extra call.
        "lineups": lineups,
        "week_state": {"week": current_week, "pairings": pairings},
        "diagnostics": {
            "teams_found": len(teams),
            "total_espn_players_seen": total,
            "canonical_matched_count": matched,
            "unmatched_count": _safe_int(diagnostics.get("unmatched_count"), 0),
            "ambiguous_count": _safe_int(diagnostics.get("ambiguous_count"), 0),
            "matched_rate": round(matched / total, 4) if total else 0.0,
            "unmatched_examples": unmatched_examples,
        },
        "loaded_at": time.time(),
    }


# ---------------------------------------------------------------------------
# Loading (network) and the in-process snapshot cache
# ---------------------------------------------------------------------------


def _default_league_factory() -> Callable[..., Any]:
    from espn_api.football import League

    return League


def _default_players_frame() -> pd.DataFrame:
    from modules import rankings

    return rankings.load_players(PLAYERS_DB_PATH)


def _default_sleeper_players() -> dict[str, Any]:
    from modules import sleeper

    players = sleeper.get_players()
    return players if isinstance(players, dict) else {}


def _default_espn_crosswalk(sleeper_players: dict[str, Any]) -> dict[str, str]:
    from modules import espn_player_crosswalk

    return espn_player_crosswalk.load_espn_crosswalk(sleeper_players)


# Indirection points for tests: the real factory hits ESPN's API, the real
# frame reads data/players.db, the Sleeper dump reads data/sleeper_players.json
# and the crosswalk reads our own data/player_id_map.csv.
league_factory_provider: Callable[[], Callable[..., Any]] = _default_league_factory
players_frame_provider: Callable[[], pd.DataFrame] = _default_players_frame
sleeper_players_provider: Callable[[], dict[str, Any]] = _default_sleeper_players
espn_crosswalk_provider: Callable[[dict[str, Any]], dict[str, str]] = _default_espn_crosswalk


def _classify_load_error(exc: Exception, *, used_credentials: bool = False) -> ESPNLeagueError:
    name = type(exc).__name__
    # ESPN answers a private league with HTTP 401 (espn_api: ESPNAccessDenied)
    # and a nonexistent league/season with 404 (ESPNInvalidLeague). Anything
    # else -- timeouts, 5xx, connection errors -- is an outage, never "private".
    status = getattr(exc, "status_code", None)
    if status is None:
        status = getattr(getattr(exc, "response", None), "status_code", None)
    if name == "ESPNAccessDenied" or status in (401, 403):
        if used_credentials:
            return ESPNLeagueError("espn_login_rejected", ERROR_MESSAGES["espn_login_rejected"])
        return ESPNLeagueError("private_league", ERROR_MESSAGES["private_league"])
    if name == "ESPNInvalidLeague" or status == 404:
        return ESPNLeagueError("league_not_found", ERROR_MESSAGES["league_not_found"])
    if status == 429:
        return ESPNLeagueError("espn_rate_limited", ERROR_MESSAGES["espn_rate_limited"])
    return ESPNLeagueError("espn_unavailable", ERROR_MESSAGES["espn_unavailable"])


class RequestLogin:
    """The caller's ESPN login for this request, resolved lazily.

    The API binds one per request without any network call; ``resolve`` runs
    the (cached) user + credential lookup only if a league turns out to be
    private. Returns ``(user_id, credentials)`` or None."""

    def __init__(self, resolver: Callable[[], tuple[str, Any] | None], forget: Callable[[], Any] | None = None):
        self._resolver = resolver
        self._forget = forget
        self._done = False
        self._value: tuple[str, Any] | None = None
        # Per league key, a login problem seen while reading it in this request only (never shared across users).
        self.failures: dict[str, str] = {}

    def resolve(self) -> tuple[str, Any] | None:
        if not self._done:
            try:
                self._value = self._resolver()
            except Exception:
                self._value = None
            self._done = True
        return self._value

    def note_refused(self, league_key: str, reason: str) -> None:
        """ESPN refused the saved login. Drop the remembered one too, so a new login works on the very next request."""

        self.failures[league_key] = reason
        if self._forget:
            self._forget()


_REQUEST_LOGIN: contextvars.ContextVar[RequestLogin | None] = contextvars.ContextVar(
    "espn_request_login", default=None
)
# League keys that answered "private" recently, so a signed-in user's request
# goes straight to the login path instead of failing a public load first.
_KNOWN_PRIVATE: dict[str, float] = {}


def login_failure(league_key: str) -> tuple[str, str] | None:
    """``(reason, message)`` when this request's read of a private ``league_key`` failed for want of a working ESPN login
    (none saved, or ESPN refused it). No network."""

    login = _REQUEST_LOGIN.get()
    reason = login.failures.get(league_key) if login else None
    return (reason, ERROR_MESSAGES[reason]) if reason else None


def bind_request_login(login: RequestLogin) -> contextvars.Token:
    return _REQUEST_LOGIN.set(login)


def bind_request_credentials(user_id: str, credentials: Any) -> contextvars.Token:
    """Bind an already-known login (preview/save, which just resolved it)."""

    return _REQUEST_LOGIN.set(RequestLogin(lambda: (str(user_id), credentials)))


def reset_request_login(token: contextvars.Token) -> None:
    _REQUEST_LOGIN.reset(token)


def load_league_snapshot(league_key: str, credentials: Any = None) -> dict[str, Any]:
    """Load an ESPN league live and translate it. Raises ESPNLeagueError.

    ``credentials`` (an ``espn_credentials.EspnCredentials``) is passed only to
    read a private league; without it only public leagues load."""

    parsed = parse_espn_league_key(league_key)
    if not parsed:
        raise ESPNLeagueError("invalid_input", ERROR_MESSAGES["invalid_input"])
    espn_league_id, season = parsed
    try:
        factory = league_factory_provider()
        if credentials is not None:
            raw_league = factory(
                league_id=int(espn_league_id),
                year=season,
                espn_s2=credentials.espn_s2,
                swid=credentials.swid,
            )
        else:
            raw_league = factory(league_id=int(espn_league_id), year=season)
    except Exception as exc:
        raise _classify_load_error(exc, used_credentials=credentials is not None) from None
    try:
        df_players = players_frame_provider()
    except Exception:
        df_players = pd.DataFrame()
    try:
        sleeper_players = sleeper_players_provider() or {}
    except Exception:
        sleeper_players = {}
    try:
        espn_crosswalk = espn_crosswalk_provider(sleeper_players) or {}
    except Exception:
        espn_crosswalk = {}
    snapshot = build_snapshot(
        raw_league,
        league_key=league_key,
        df_players=df_players,
        sleeper_players=sleeper_players,
        espn_crosswalk=espn_crosswalk,
    )
    if not snapshot["rosters"]:
        raise ESPNLeagueError("no_teams", ERROR_MESSAGES["no_teams"])
    # A snapshot read with a login is private data: it is cached per user only.
    snapshot["private"] = credentials is not None
    return snapshot


_SNAPSHOT_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_SNAPSHOT_LOCKS: dict[str, threading.Lock] = {}
_SNAPSHOT_GUARD = threading.Lock()


def _private_cache_key(league_key: str, user_id: str) -> str:
    return f"{league_key}\x00{user_id}"


def _stale_espn_or_none(key: str, entry: Any, exc: Exception) -> dict[str, Any] | None:
    """A failed ESPN refresh serves the last good snapshot (labelled with its age) when the failure is transient."""

    from modules.external_league_common import note_stale_snapshot, serve_stale_on_failure

    if entry and serve_stale_on_failure(exc):
        note_stale_snapshot(key, entry[0])
        return entry[1]
    return None


def get_league_snapshot(league_key: str, *, refresh: bool = False) -> dict[str, Any] | None:
    """Cached snapshot, or None when the league can't be loaded.

    One load per key per ESPN_SNAPSHOT_TTL_SECONDS per process, single-flight
    so a page firing several league requests at once pays one ESPN call.

    Public leagues share one cache entry. A league that only loads with the
    caller's ESPN login is cached under (league key, user id) and is served to
    that user alone."""

    if not parse_espn_league_key(league_key):
        return None
    login = _REQUEST_LOGIN.get()

    def fresh(entry):
        return bool(entry) and not refresh and time.time() - entry[0] < ESPN_SNAPSHOT_TTL_SECONDS

    def private_load() -> dict[str, Any] | None:
        resolved = login.resolve() if login else None
        if not resolved:
            if login:
                login.failures[league_key] = "private_league"  # private, and this caller has no saved login
            return None
        user_id, credentials = resolved
        key = _private_cache_key(league_key, user_id)
        with _SNAPSHOT_GUARD:
            lock = _SNAPSHOT_LOCKS.setdefault(key, threading.Lock())
        with lock:
            entry = _SNAPSHOT_CACHE.get(key)
            if fresh(entry):
                return entry[1]
            try:
                snapshot = load_league_snapshot(league_key, credentials)
            except ESPNLeagueError as exc:
                if exc.reason == "espn_login_rejected" and login:
                    login.note_refused(league_key, "espn_login_rejected")
                return _stale_espn_or_none(key, entry, exc)
            _SNAPSHOT_CACHE[key] = (time.time(), snapshot)
            return snapshot

    entry = _SNAPSHOT_CACHE.get(league_key)
    if fresh(entry):
        return entry[1]
    private_seen = _KNOWN_PRIVATE.get(league_key)
    if private_seen and time.time() - private_seen < ESPN_SNAPSHOT_TTL_SECONDS * 6:
        return private_load()
    with _SNAPSHOT_GUARD:
        lock = _SNAPSHOT_LOCKS.setdefault(league_key, threading.Lock())
    with lock:
        entry = _SNAPSHOT_CACHE.get(league_key)
        if fresh(entry):
            return entry[1]
        try:
            snapshot = load_league_snapshot(league_key)
            _SNAPSHOT_CACHE[league_key] = (time.time(), snapshot)
            return snapshot
        except ESPNLeagueError as exc:
            if exc.reason != "private_league":
                return _stale_espn_or_none(league_key, entry, exc)
            _KNOWN_PRIVATE[league_key] = time.time()
    return private_load()


def store_snapshot(league_key: str, snapshot: dict[str, Any]) -> None:
    """Seed the cache with a snapshot the caller just loaded (preview/save)."""

    if snapshot.get("private"):
        login = _REQUEST_LOGIN.get()
        resolved = login.resolve() if login else None
        if not resolved:
            return  # never put private data in the shared cache
        _KNOWN_PRIVATE[league_key] = time.time()
        _SNAPSHOT_CACHE[_private_cache_key(league_key, resolved[0])] = (time.time(), snapshot)
        return
    _SNAPSHOT_CACHE[league_key] = (time.time(), snapshot)


def clear_snapshot_cache() -> None:
    _SNAPSHOT_CACHE.clear()
    _KNOWN_PRIVATE.clear()


def league_payload(league_key: str) -> dict[str, Any]:
    snapshot = get_league_snapshot(league_key)
    return dict(snapshot["league"]) if snapshot else {}


def rosters_payload(league_key: str) -> list[dict[str, Any]]:
    snapshot = get_league_snapshot(league_key)
    return [dict(roster) for roster in snapshot["rosters"]] if snapshot else []


def users_payload(league_key: str) -> list[dict[str, Any]]:
    snapshot = get_league_snapshot(league_key)
    return [dict(user) for user in snapshot["users"]] if snapshot else []


def mapping_blocks_import(snapshot: dict[str, Any]) -> bool:
    diagnostics = snapshot.get("diagnostics") or {}
    return float_or_default(diagnostics.get("matched_rate")) < ESPN_MAPPING_BLOCK_THRESHOLD


def preview_payload(snapshot: dict[str, Any]) -> dict[str, Any]:
    league = snapshot["league"]
    blocked = mapping_blocks_import(snapshot)
    return {
        "ok": not blocked,
        "reason": "mapping_too_low" if blocked else "",
        "message": ERROR_MESSAGES["mapping_too_low"] if blocked else "",
        "league": {
            "league_key": snapshot["league_key"],
            "espn_league_id": league.get("espn_league_id") or "",
            "season": league.get("season") or "",
            "name": league.get("name") or "",
            "team_count": league.get("total_rosters") or len(snapshot["rosters"]),
        },
        "teams": list(snapshot["teams"]),
        "diagnostics": dict(snapshot["diagnostics"]),
        "features": [dict(item) for item in ESPN_FEATURE_SUPPORT],
        "settings_check": league_settings_check.build_check(league, include_league_id=False, label="ESPN"),
    }
