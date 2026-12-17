"""Sport registry. Football ("nfl") is the default and reproduces today's constants.

NFL values are read from the modules that own them, never copied, so this file
cannot drift from live behavior. NBA entries are data only: nothing in the app
resolves them yet and no code path selects a sport other than the default.
No network calls, no I/O.
"""

from __future__ import annotations

from dataclasses import dataclass
from types import MappingProxyType
from typing import Any, Mapping

from modules import league_value_settings, nfl_teams, roster_needs, season_clock, trade_lineup_model

SPORT_NFL = "nfl"
SPORT_NBA = "nba"
DEFAULT_SPORT = SPORT_NFL


@dataclass(frozen=True)
class SportDefinition:
    sport_id: str
    label: str
    positions: tuple[str, ...]
    # Flex slot name -> positions that may fill it.
    flex_slots: Mapping[str, tuple[str, ...]]
    # Typical roster presets: name -> slot name -> count.
    roster_presets: Mapping[str, Mapping[str, int]]
    # Scoring presets: name -> description dict (kind, stat weights or category list).
    scoring_presets: Mapping[str, Mapping[str, Any]]
    # None when the sport has no fixed week count (NBA: format undecided).
    regular_season_weeks: int | None
    # Scoring period units a league may use. A period is any span of scheduled
    # game units (game night, week, series game); the head-to-head format is not fixed here.
    scoring_period_units: tuple[str, ...]
    # Finest grain at which the schedule is stored.
    schedule_granularity: str
    calendar: Mapping[str, Any]
    team_codes: frozenset[str] = frozenset()
    enabled: bool = False  # NBA stays False until a later phase wires it in


@dataclass(frozen=True)
class GameNight:
    """One NBA schedule row: a calendar date and the teams playing that night."""

    day: str  # ISO date, YYYY-MM-DD
    teams_playing: frozenset[str]


@dataclass(frozen=True)
class ScoringPeriod:
    """Generic span of game nights that one fantasy score covers.

    ``unit`` names what a period is (game_night, week, series_game); the
    containing league format decides how periods pair up or accumulate.
    """

    unit: str
    nights: tuple[str, ...]  # ISO dates covered, in order


@dataclass(frozen=True)
class PlayerGamePick:
    """Data definition only: the one counted game for a player in a scoring period.

    Under the "one game per player per week" option each lineup player has
    exactly one counted game per period. ``locked`` flips at that game's tip-off.
    """

    player_id: str
    period: ScoringPeriod
    game_day: str  # ISO date of the chosen game night
    game_id: str
    locked: bool
    reason: str  # one-line explanation of the auto-selected default


def _freeze(d: Mapping[str, Any]) -> Mapping[str, Any]:
    return MappingProxyType(dict(d))


_NFL_DEFAULTS = league_value_settings.DEFAULT_LEAGUE_VALUE_SETTINGS

NFL = SportDefinition(
    sport_id=SPORT_NFL,
    label="Football",
    positions=tuple(trade_lineup_model.SCORED_POSITIONS),
    flex_slots=_freeze({"FLEX": ("RB", "WR", "TE"), "SUPER_FLEX": ("QB", "RB", "WR", "TE")}),
    roster_presets=_freeze(
        {
            "default": _freeze(
                {
                    "QB": _NFL_DEFAULTS["qb_count"],
                    "RB": _NFL_DEFAULTS["rb_count"],
                    "WR": _NFL_DEFAULTS["wr_count"],
                    "TE": _NFL_DEFAULTS["te_count"],
                    "FLEX": _NFL_DEFAULTS["flex_count"],
                }
            )
        }
    ),
    scoring_presets=_freeze({"default": _freeze({"kind": "points", "scoring_format": _NFL_DEFAULTS["scoring_format"]})}),
    regular_season_weeks=season_clock.REGULAR_SEASON_WEEKS,
    scoring_period_units=("week",),
    schedule_granularity="week",
    calendar=_freeze(
        {
            "week_rollover_weekday": season_clock.WEEK_ROLLOVER_WEEKDAY,
            "week_rollover_hour_et": season_clock.WEEK_ROLLOVER_HOUR_ET,
            "preseason_start_month": season_clock.PRESEASON_START_MONTH,
            "post_season_end": season_clock.POST_SEASON_END,
            "draft_complete_month": season_clock.DRAFT_COMPLETE_MONTH,
            "sleeper_state_url": season_clock.SLEEPER_STATE_URL,
        }
    ),
    team_codes=nfl_teams.NFL_TEAM_CODES,
    enabled=True,
)

# NBA: typical values, unverified against any provider. Phase 2 must confirm.
NBA = SportDefinition(
    sport_id=SPORT_NBA,
    label="Basketball",
    positions=("PG", "SG", "SF", "PF", "C"),
    flex_slots=_freeze(
        {
            "G": ("PG", "SG"),
            "F": ("SF", "PF"),
            "UTIL": ("PG", "SG", "SF", "PF", "C"),
        }
    ),
    roster_presets=_freeze(
        {
            "positional_9cat": _freeze({"PG": 1, "SG": 1, "SF": 1, "PF": 1, "C": 1, "G": 1, "F": 1, "UTIL": 2, "BN": 3}),
            "utility_only": _freeze({"UTIL": 10, "BN": 3}),
        }
    ),
    scoring_presets=_freeze(
        {
            "points_default": _freeze(
                {
                    "kind": "points",
                    "weights": _freeze({"pts": 1.0, "reb": 1.2, "ast": 1.5, "stl": 3.0, "blk": 3.0, "to": -1.0}),
                }
            ),
            "categories_9": _freeze(
                {
                    "kind": "categories",
                    "categories": ("pts", "reb", "ast", "stl", "blk", "fg3m", "fg_pct", "ft_pct", "to"),
                    "lower_is_better": ("to",),
                }
            ),
        }
    ),
    regular_season_weeks=None,  # format undecided: do not assume weekly totals
    scoring_period_units=("game_night", "week", "series_game"),
    schedule_granularity="game_night",  # rows of (date, teams playing)
    calendar=_freeze(
        {
            "regular_season_start": "late October",
            "regular_season_end": "mid April",
            "games_per_team": 82,
            "sleeper_state_url": "https://api.sleeper.app/v1/state/nba",  # unverified
        }
    ),
    enabled=False,
)

_REGISTRY: Mapping[str, SportDefinition] = MappingProxyType({SPORT_NFL: NFL, SPORT_NBA: NBA})


def sport_ids() -> tuple[str, ...]:
    return tuple(_REGISTRY)


def get_sport(sport_id: Any = None) -> SportDefinition:
    """Resolve a sport id. None/blank means the default (nfl); unknown ids raise."""
    key = str(sport_id or "").strip().lower() or DEFAULT_SPORT
    try:
        return _REGISTRY[key]
    except KeyError:
        raise ValueError(f"unknown sport: {sport_id!r}") from None


def enabled_sport_ids() -> tuple[str, ...]:
    return tuple(k for k, v in _REGISTRY.items() if v.enabled)
