"""The real fantasy playoff weeks from a Sleeper league's settings.

One place for the rule, so no page counts playoff rounds on its own:

* rounds come from ``playoff_teams`` (2: 1 round, 3-4: 2, 5-8: 3, 9-16: 4);
* ``playoff_round_type`` is Sleeper's length of a round: 0 = one week per
  round, 1 = a two-week championship only, 2 = two weeks for every round.
  The repo only tells us that 0 is the standard format (standings_order
  reports every other value as unsupported); the 1 and 2 meanings are
  Sleeper's own league settings. An unknown value is read as 0.
"""

from __future__ import annotations

from typing import Any, Mapping

DEFAULT_PLAYOFF_ROUNDS = 3


def _positive_int(value: Any) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError):
        return 0
    return number if number > 0 else 0


def playoff_round_count(settings: Mapping[str, Any] | None) -> int:
    """Bracket rounds (not weeks) from ``playoff_teams``; 3 when the league does not say."""

    teams = _positive_int((settings or {}).get("playoff_teams"))
    if teams <= 0:
        return DEFAULT_PLAYOFF_ROUNDS
    size, rounds = 2, 1
    while size < teams:
        size *= 2
        rounds += 1
    return rounds


def playoff_week_count(settings: Mapping[str, Any] | None, *, default_rounds: int = DEFAULT_PLAYOFF_ROUNDS) -> int:
    """How many NFL weeks the bracket takes, counting two-week rounds."""

    settings = settings if isinstance(settings, Mapping) else {}
    if _positive_int(settings.get("playoff_teams")) <= 0:
        rounds = default_rounds
    else:
        rounds = playoff_round_count(settings)
    try:
        round_type = int(settings.get("playoff_round_type") or 0)
    except (TypeError, ValueError):
        round_type = 0
    if round_type == 1:
        return rounds + 1
    if round_type == 2:
        return rounds * 2
    return rounds


def playoff_last_week(settings: Mapping[str, Any] | None, start: int, *, default_rounds: int = DEFAULT_PLAYOFF_ROUNDS) -> int:
    """The last week of the bracket for a bracket that begins in ``start``."""

    return start + playoff_week_count(settings, default_rounds=default_rounds) - 1
