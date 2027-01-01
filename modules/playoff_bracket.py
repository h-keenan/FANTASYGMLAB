"""Where a roster stands in the league's real playoff bracket.

Sleeper publishes ``winners_bracket`` and ``losers_bracket`` per league: a flat list of matches
``{"r": round, "m": match, "t1": roster_id|None, "t2": roster_id|None, "w": winner|None, "l": loser|None,
"p": placement|None}``. A later-round slot stays ``None`` until the feeding match is decided. ``p`` marks a
placement game (1 = championship, 3 = third place, 5 = fifth place).

This module reads those two lists and says, per roster: ``alive`` (still playing for the title), ``bye``
(seeded straight into a later round that has not started), ``champion``, ``eliminated`` (out of title
contention with nothing left to play, including teams that missed the field), ``consolation`` (out of title
contention but still has a placement or consolation game), or ``unknown``. Unknown is the honest answer when
the playoffs have not started, the bracket could not be read, or it is empty: callers then keep their
existing behavior and never guess.
"""

from __future__ import annotations

import logging
from typing import Any, Mapping

from modules import league_calendar, playoff_weeks

logger = logging.getLogger(__name__)

ALIVE = "alive"
BYE = "bye"
CHAMPION = "champion"
ELIMINATED = "eliminated"
CONSOLATION = "consolation"
UNKNOWN = "unknown"

STATUSES = (ALIVE, BYE, CHAMPION, ELIMINATED, CONSOLATION, UNKNOWN)
# Out of title contention: playoff-run urgency and "enjoy the bye" copy never apply to these.
OUT_STATUSES = frozenset({ELIMINATED, CONSOLATION})

BRACKET_TTL_SECONDS = 300


def unknown() -> dict[str, Any]:
    return {"status": UNKNOWN, "round": None, "rounds": None}


def is_out(status: Any) -> bool:
    return str(status or "") in OUT_STATUSES


def _rid(value: Any) -> int | None:
    # Sleeper sometimes nests an unresolved slot as a dict; only a plain roster id counts.
    if isinstance(value, bool) or not isinstance(value, int):
        return None
    return value


def _matches(raw: Any) -> list[dict[str, Any]]:
    if not isinstance(raw, list):
        return []
    return [m for m in raw if isinstance(m, dict) and _rid(m.get("r")) is not None]


def _has(match: Mapping[str, Any], rid: int) -> bool:
    return rid in (_rid(match.get("t1")), _rid(match.get("t2")))


def _decided(match: Mapping[str, Any]) -> bool:
    return _rid(match.get("w")) is not None


def derive_roster_status(winners: Any, losers: Any, roster_id: Any) -> dict[str, Any]:
    """Pure: ``{"status", "round", "rounds"}`` for one roster from the two raw bracket lists."""

    try:
        rid = int(roster_id)
    except (TypeError, ValueError):
        return unknown()
    wins = _matches(winners)
    if not any(_rid(m.get("t1")) is not None or _rid(m.get("t2")) is not None for m in wins):
        return unknown()
    rounds = max(int(m["r"]) for m in wins)
    mine = [m for m in wins if _has(m, rid)]

    def result(status: str, rnd: int | None) -> dict[str, Any]:
        return {"status": status, "round": rnd, "rounds": rounds}

    if any(m.get("p") == 1 and _rid(m.get("w")) == rid for m in mine):
        return result(CHAMPION, rounds)

    if not mine:
        lost = [m for m in _matches(losers) if _has(m, rid)]
        if lost:
            pending = [int(m["r"]) for m in lost if not _decided(m)]
            return result(CONSOLATION, min(pending)) if pending else result(ELIMINATED, None)
        # A bracket exists and this roster is not in it: it missed the field.
        return result(ELIMINATED, None)

    title_losses = [m for m in mine if _decided(m) and _rid(m.get("l")) == rid and m.get("p") in (None, 1)]
    if title_losses:
        placement_open = [int(m["r"]) for m in mine if not _decided(m) and (m.get("p") or 0) > 1]
        if placement_open:
            return result(CONSOLATION, min(placement_open))
        return result(ELIMINATED, max(int(m["r"]) for m in title_losses))

    open_rounds = [int(m["r"]) for m in mine if not _decided(m)]
    first_round = min(int(m["r"]) for m in mine)
    current_round = min((int(m["r"]) for m in wins if not _decided(m)), default=None)
    if current_round is not None and first_round > current_round and not any(_decided(m) for m in mine):
        return result(BYE, first_round)
    if open_rounds:
        return result(ALIVE, min(open_rounds))
    # Won everything on the board so far; the next slot is not filled in yet.
    return result(ALIVE, min(max(int(m["r"]) for m in mine) + 1, rounds))


def playoffs_started(league: Mapping[str, Any] | None) -> bool:
    if not isinstance(league, Mapping):
        return False
    if not (league_calendar.is_in_season(league) or str(league.get("status") or "").lower() == "complete"):
        return False
    settings = league.get("settings") if isinstance(league.get("settings"), Mapping) else {}
    week = league_calendar.current_league_week(league)
    try:
        start = int(settings.get("playoff_week_start") or 0)
    except (TypeError, ValueError):
        start = 0
    return bool(week and start > 0 and week >= start)


def league_bracket_statuses(
    league_id: str, roster_ids: Any, league: Mapping[str, Any] | None
) -> dict[str, dict[str, Any]]:
    """``{roster_id: status}`` for many rosters off one (cached) bracket read. Unknown for all on any gap."""

    ids = [str(r) for r in roster_ids]
    try:
        if not league_id or not str(league_id).isdigit() or not playoffs_started(league):
            return {rid: unknown() for rid in ids}
        from modules import sleeper

        winners = sleeper.get_winners_bracket(str(league_id))
        if not winners:
            return {rid: unknown() for rid in ids}
        losers = sleeper.get_losers_bracket(str(league_id))
        return {rid: derive_roster_status(winners, losers, rid) for rid in ids}
    except Exception:
        logger.warning("playoff bracket statuses unavailable (league=%s)", league_id, exc_info=True)
        return {rid: unknown() for rid in ids}


def roster_bracket_status(league_id: str, roster_id: Any, league: Mapping[str, Any] | None) -> dict[str, Any]:
    """Live: fetch (cached) both brackets and derive the roster's status. Never raises; unknown on any gap."""

    try:
        if not league_id or not str(league_id).isdigit() or not playoffs_started(league):
            return unknown()
        from modules import sleeper

        winners = sleeper.get_winners_bracket(str(league_id))
        if not winners:
            return unknown()
        return derive_roster_status(winners, sleeper.get_losers_bracket(str(league_id)), roster_id)
    except Exception:
        logger.warning("playoff bracket status unavailable (league=%s)", league_id, exc_info=True)
        return unknown()


def field_roster_ids(winners: Any) -> set[str]:
    """Roster ids that appear in the winners bracket: the teams that really made the playoffs."""

    ids: set[str] = set()
    for match in _matches(winners):
        for slot in ("t1", "t2"):
            rid = _rid(match.get(slot))
            if rid is not None:
                ids.add(str(rid))
    return ids


def league_playoff_field(league_id: str, league: Mapping[str, Any] | None) -> set[str] | None:
    """The real playoff field of a FINISHED league (None while it is live, when the bracket cannot be
    read, or when it is empty): the standings then show who was really in, not a re-derived guess."""

    try:
        if not isinstance(league, Mapping) or str(league.get("status") or "").lower() != "complete":
            return None
        if not league_id or not str(league_id).isdigit():
            return None
        from modules import sleeper

        field = field_roster_ids(sleeper.get_winners_bracket(str(league_id)))
        return field or None
    except Exception:
        logger.warning("playoff field unavailable (league=%s)", league_id, exc_info=True)
        return None


# ---------------------------------------------------------------- "the fantasy season is over"
#
# One rule, never waiting for Sleeper to flip its league status: the season is over when the bracket's final has a winner, or the league's
# week is past the last playoff week (``modules.playoff_weeks``: two-week rounds counted). A roster that is still in a live consolation game or
# a two-week final is NOT over: both of those run inside the bracket's weeks and leave the final undecided.


def final_decided(winners: Any) -> bool:
    """The championship match (``p`` = 1) has a winner."""

    return any(m.get("p") == 1 and _decided(m) for m in _matches(winners))


def week_past_bracket(league: Mapping[str, Any] | None) -> bool:
    """Pure: the league's current week is after the last week its bracket can run (no Sleeper call)."""

    if not isinstance(league, Mapping) or not playoffs_started(league):
        return False
    settings = league.get("settings") if isinstance(league.get("settings"), Mapping) else {}
    try:
        start = int(settings.get("playoff_week_start") or 0)
    except (TypeError, ValueError):
        return False
    week = league_calendar.current_league_week(league)
    return bool(start > 0 and week and week > playoff_weeks.playoff_last_week(settings, start))


def roster_standing(league_id: str, roster_id: Any, league: Mapping[str, Any] | None) -> dict[str, Any]:
    """``roster_bracket_status`` plus ``season_over`` (see above). The same two cached bracket reads, and none before the playoffs start.
    Never raises; on a read gap the week rule alone decides."""

    over = week_past_bracket(league)
    status = unknown()
    try:
        if league_id and str(league_id).isdigit() and playoffs_started(league):
            from modules import sleeper

            winners = sleeper.get_winners_bracket(str(league_id))
            if winners:
                status = derive_roster_status(winners, sleeper.get_losers_bracket(str(league_id)), roster_id)
                over = over or final_decided(winners)
    except Exception:
        logger.warning("playoff standing unavailable (league=%s)", league_id, exc_info=True)
    return {**status, "season_over": over or status["status"] == CHAMPION}


def waiver_push_quiet(league: Mapping[str, Any] | None, standing: Mapping[str, Any] | None) -> bool:
    """Waiver reminders and steals stay silent for a redraft team that is out of the bracket, or whose season is over: nothing carries to next
    season, so a pickup is worth nothing. Dynasty and keeper leagues keep them (pickups hold value). No standing (unknown) changes nothing."""

    if not standing or not (standing.get("season_over") or is_out(standing.get("status"))):
        return False
    from modules import league_format_context, league_value_settings

    try:
        return league_format_context.one_season_for_settings(league_value_settings.detect_league_value_settings_from_payload(league))
    except Exception:
        return False
