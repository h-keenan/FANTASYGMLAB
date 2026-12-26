"""How often a manager actually starts a player he owns (the "rarely started" signal).

Per roster and player, over the last few completed weeks: weeks started divided
by weeks the player was rostered and could have started.  A player a manager
keeps benching despite having a real alternative is worth a little less to
THAT manager, which makes him a more realistic trade partner for that player.

Scope is deliberately narrow.  The signal only ever (a) adds a sentence to the
partner reason text, (b) nudges partner ordering and (c) trims, by a capped
share, what the partner is counted as giving up.  It never touches a base
player value, a trade grade or a market value.  Any error or missing data
means no signal, never a broken trade idea.
"""

from __future__ import annotations

import logging
import math
import time
from typing import Any, Iterable, Mapping, Sequence

from modules.weekly_roundup import normalize_position, slot_accepts, starting_slots

logger = logging.getLogger(__name__)

WINDOW_WEEKS = 6
MIN_ELIGIBLE_WEEKS = 4
RARE_START_RATE = 0.25
# Most the partner's given-up value is trimmed for this signal.
MAX_ADJUST = 0.15
_CACHE_TTL_SECONDS = 300.0
_CACHE: dict[str, tuple[float, dict[str, dict[str, dict[str, Any]]]]] = {}


def clear_cache() -> None:
    _CACHE.clear()


def _startable(position: str, slots: Sequence[str]) -> bool:
    return any(slot_accepts(slot, position) for slot in slots)


def _need_at(position: str, slots: Sequence[str]) -> int:
    fixed = sum(1 for slot in slots if slot == position)
    return max(1, fixed)


def _points(row: Mapping[str, Any]) -> Mapping[str, Any]:
    value = row.get("players_points")
    return value if isinstance(value, Mapping) else {}


def _num(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def rates_for_rosters(
    by_week: Mapping[int, Sequence[Mapping[str, Any]]],
    *,
    completed_week: int,
    roster_positions: Sequence[Any] | None,
    positions: Mapping[str, str],
    stash_ids: Mapping[Any, Iterable[str]] | None = None,
    inactive_weeks: Mapping[str, Iterable[int]] | None = None,
    window: int = WINDOW_WEEKS,
) -> dict[str, dict[str, dict[str, Any]]]:
    """``{roster_id: {player_id: {"started", "eligible", "position"}}}`` for the
    players who are rarely started despite a real alternative.  Unknown or
    unremarkable players are simply absent."""

    slots = starting_slots(roster_positions)
    if not slots or completed_week < MIN_ELIGIBLE_WEEKS:
        return {}
    weeks = [w for w in range(max(1, completed_week - window + 1), completed_week + 1) if by_week.get(w)]
    stash = {str(k): {str(p) for p in v} for k, v in (stash_ids or {}).items()}
    inactive = {str(k): {int(w) for w in v} for k, v in (inactive_weeks or {}).items()}

    # tally[roster][pid] = [eligible, started, weeks_with_alternative_while_benched, benched_weeks]
    tally: dict[str, dict[str, list[int]]] = {}
    for week in weeks:
        for row in by_week.get(week) or ():
            rid = str(row.get("roster_id"))
            owned = [str(p) for p in (row.get("players") or ()) if p and str(p) != "0"]
            started = {str(p) for p in (row.get("starters") or ()) if p and str(p) != "0"}
            pts = _points(row)
            healthy_by_pos: dict[str, list[tuple[str, float, bool]]] = {}
            eligible_now: list[str] = []
            for pid in owned:
                if pid in stash.get(rid, ()):
                    continue
                pos = normalize_position(positions.get(pid))
                if not pos or not _startable(pos, slots):
                    continue
                if week in inactive.get(pid, ()):
                    continue
                score = _num(pts.get(pid))
                is_started = pid in started
                # A benched player with no points was on a bye, out or inactive.
                if not is_started and not score:
                    continue
                eligible_now.append(pid)
                healthy_by_pos.setdefault(pos, []).append((pid, score or 0.0, is_started))
            for pid in eligible_now:
                pos = normalize_position(positions.get(pid))
                cell = tally.setdefault(rid, {}).setdefault(pid, [0, 0, 0, 0])
                cell[0] += 1
                if pid in started:
                    cell[1] += 1
                    continue
                cell[3] += 1
                mine = _num(pts.get(pid)) or 0.0
                others = [o for o in healthy_by_pos.get(pos, ()) if o[0] != pid]
                better_starter = any(o[2] and o[1] > mine for o in others)
                depth = len(others) >= _need_at(pos, slots)
                if better_starter or depth:
                    cell[2] += 1

    out: dict[str, dict[str, dict[str, Any]]] = {}
    for rid, players in tally.items():
        for pid, (eligible, started_n, alt_weeks, benched) in players.items():
            if eligible < MIN_ELIGIBLE_WEEKS:
                continue
            if started_n / eligible >= RARE_START_RATE:
                continue
            # A thin or flawed lineup is not a value signal: the manager must
            # have had a real alternative in most of the weeks he sat him.
            if benched <= 0 or alt_weeks * 2 < benched:
                continue
            out.setdefault(rid, {})[pid] = {
                "started": started_n,
                "eligible": eligible,
                "position": normalize_position(positions.get(pid)),
            }
    return out


def discount_for(entry: Mapping[str, Any] | None) -> float:
    """Share of a player's value the partner is counted as giving up less,
    from 0 (starts at the rare-start line) to MAX_ADJUST (never starts)."""

    try:
        eligible = int((entry or {}).get("eligible") or 0)
        started = int((entry or {}).get("started") or 0)
        if eligible < MIN_ELIGIBLE_WEEKS:
            return 0.0
        rate = started / eligible
        if rate >= RARE_START_RATE:
            return 0.0
        return max(0.0, min(MAX_ADJUST, MAX_ADJUST * (1.0 - rate / RARE_START_RATE)))
    except Exception:
        return 0.0


def note_for(name: str, entry: Mapping[str, Any], team: str = "") -> str:
    team_text = str(team or "").strip() or "them"
    return (
        f"{name} rarely starts for {team_text}, "
        f"{int(entry.get('started') or 0)} of {int(entry.get('eligible') or 0)} weeks"
    )


def league_rates(league_id: str, df_players: Any) -> dict[str, dict[str, dict[str, Any]]]:
    """Cached per-league rates from Sleeper.  Never raises; ``{}`` means no signal."""

    key = str(league_id or "")
    now = time.monotonic()
    hit = _CACHE.get(key)
    if hit and now - hit[0] < _CACHE_TTL_SECONDS:
        return hit[1]
    result: dict[str, dict[str, dict[str, Any]]] = {}
    try:
        from modules import sleeper, weekly_roundup

        if key and not sleeper._is_espn_league(key):
            league = sleeper.get_league(key) or {}
            week, by_week = weekly_roundup.completed_week(league, key)
            if week >= MIN_ELIGIBLE_WEEKS and by_week:
                positions = {
                    str(pid): str(pos)
                    for pid, pos in zip(df_players["player_id"], df_players["position"])
                }
                stash: dict[str, set[str]] = {}
                for roster in sleeper.get_rosters(key) or []:
                    stash[str(roster.get("roster_id"))] = {
                        str(p) for p in list(roster.get("taxi") or []) + list(roster.get("reserve") or [])
                    }
                result = rates_for_rosters(
                    by_week,
                    completed_week=week,
                    roster_positions=league.get("roster_positions"),
                    positions=positions,
                    stash_ids=stash,
                )
    except Exception:
        logger.debug("manager start rate unavailable for %s", key, exc_info=True)
        result = {}
    _CACHE[key] = (now, result)
    return result
