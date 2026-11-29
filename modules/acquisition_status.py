"""How can THIS unrostered player be acquired right now?

Sleeper rules this encodes (sources, fetched 2026-11-28):

* https://support.sleeper.com/en/articles/3978868-waivers-for-regular-season-playoffs
  Players are free agents (instant add, no claim) until their game starts. A
  player whose game has kicked off "will lock at kickoff and remain on
  waivers until your selected waiver clear day". A dropped player waits the
  league's "Time Players Are On Waivers After Drop" (its example: 2 days is
  47 hours). A player added via free agency and dropped inside 24 hours goes
  straight back to free agency, not to waivers.
* https://support.sleeper.com/en/articles/3242468-after-game-waivers-custom-daily-waivers
  After-game waivers: once a player has played he cannot be added until the
  league's clear day (claims may still be submitted). Daily/custom waivers put
  players on waivers until a processing time of day.

Sleeper's league settings carry ``waiver_day_of_week``, ``waiver_clear_days``,
``daily_waivers`` and ``waiver_type`` but NOT the processing time of day, and
the weekday numbering is not documented. So a locked player's "until" is never
turned into a timestamp: the reason names the league's waiver day instead.
Anything the data cannot settle is ``unknown`` with the reason, never a guess.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Mapping

import pandas as pd

from modules import nfl_schedule

FREE_AGENT_NOW = "free_agent_now"
ON_WAIVERS = "on_waivers"
LOCKED_UNTIL_WAIVERS = "locked_until_waivers"
UNKNOWN = "unknown"
STATUSES = (FREE_AGENT_NOW, ON_WAIVERS, LOCKED_UNTIL_WAIVERS, UNKNOWN)

# Sleeper: a free-agent add dropped inside this window skips waivers.
FREE_AGENT_HOLD = timedelta(hours=24)
# With no ``waiver_clear_days`` setting, a drop this recent is unresolvable.
_UNRESOLVABLE_DROP_WINDOW = timedelta(days=3)
_DROP_TYPES = frozenset({"free_agent", "waiver"})


def _iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat()


def _result(status: str, reason: str, until: datetime | None = None) -> dict[str, Any]:
    return {"acquisition": status, "acquisition_reason": reason, "acquisition_until": _iso(until) if until else None}


def _settings(league: Mapping[str, Any] | None) -> Mapping[str, Any]:
    settings = (league or {}).get("settings")
    return settings if isinstance(settings, Mapping) else {}


def _ms_to_dt(value: Any) -> datetime | None:
    try:
        return datetime.fromtimestamp(float(value) / 1000.0, tz=timezone.utc)
    except (TypeError, ValueError, OverflowError, OSError):
        return None


def recent_moves(transactions: list[Mapping[str, Any]] | None) -> tuple[dict[str, datetime], dict[str, datetime]]:
    """``(drops, fa_adds)``: player_id -> latest completed drop / free-agent add time."""

    drops: dict[str, datetime] = {}
    fa_adds: dict[str, datetime] = {}
    for tx in transactions or ():
        if not isinstance(tx, Mapping) or str(tx.get("status") or "") != "complete":
            continue
        kind = str(tx.get("type") or "")
        if kind not in _DROP_TYPES:
            continue
        when = _ms_to_dt(tx.get("status_updated") or tx.get("created"))
        if when is None:
            continue
        for pid in (tx.get("drops") or {}):
            key = str(pid)
            if key not in drops or when > drops[key]:
                drops[key] = when
        if kind == "free_agent":
            for pid in (tx.get("adds") or {}):
                key = str(pid)
                if key not in fa_adds or when > fa_adds[key]:
                    fa_adds[key] = when
    return drops, fa_adds


def classify_player(
    player_id: str,
    team: str,
    *,
    league: Mapping[str, Any] | None,
    week: int,
    offseason: bool,
    matchup: Mapping[str, Any] | None,
    team_known: bool,
    drops: Mapping[str, datetime],
    fa_adds: Mapping[str, datetime],
    now: datetime,
) -> dict[str, Any]:
    settings = _settings(league)
    if offseason or week <= 0:
        return _result(UNKNOWN, "Offseason: Sleeper uses its separate offseason waiver rules, which the league data does not expose.")
    if settings.get("daily_waivers"):
        return _result(UNKNOWN, "Daily waivers: players sit on waivers until a processing time that Sleeper does not publish.")

    dropped_at = drops.get(player_id)
    if dropped_at is not None:
        added_at = fa_adds.get(player_id)
        straight_back = added_at is not None and timedelta(0) <= dropped_at - added_at < FREE_AGENT_HOLD
        if not straight_back:
            raw = settings.get("waiver_clear_days")
            try:
                clear_days = int(raw)
            except (TypeError, ValueError):
                clear_days = None
            if clear_days is None:
                if now - dropped_at < _UNRESOLVABLE_DROP_WINDOW:
                    return _result(UNKNOWN, "Recently dropped, but the league does not report how long dropped players stay on waivers.")
            elif clear_days > 0:
                latest = dropped_at + timedelta(days=clear_days)
                if now < latest:
                    return _result(
                        ON_WAIVERS,
                        f"Dropped by a manager; the league holds drops on waivers for {clear_days} day(s). "
                        "Sleeper releases them slightly before this time.",
                        latest,
                    )

    if not team_known:
        return _result(UNKNOWN, "No NFL team on record, so the game lock cannot be checked.")
    if matchup is None:
        return _result(UNKNOWN, "His team's schedule for this week is not loaded, so the game lock cannot be checked.")
    if matchup.get("bye"):
        return _result(FREE_AGENT_NOW, "His team is on bye, so no game locks him and he is an instant add (he scores nothing this week).")
    started = nfl_schedule.game_has_started(dict(matchup), now=now)
    if started is None:
        return _result(UNKNOWN, "The kickoff time for his game this week is not available, so the game lock cannot be checked.")
    if started:
        return _result(
            LOCKED_UNTIL_WAIVERS,
            "His game has kicked off. Sleeper locks him until the league's next waiver clear day; "
            "claims can be placed but he cannot be added now.",
        )
    return _result(FREE_AGENT_NOW, "Not on waivers and his game has not kicked off, so he can be added instantly with no claim.")


def annotate_acquisition(
    candidates: pd.DataFrame,
    league: Mapping[str, Any] | None,
    transactions: list[Mapping[str, Any]] | None,
    *,
    matchup_by_team: Mapping[str, Mapping[str, Any]],
    week: int,
    offseason: bool,
    now: datetime | None = None,
    transactions_ok: bool = True,
) -> pd.DataFrame:
    """Add ``acquisition`` / ``acquisition_reason`` / ``acquisition_until``.

    ``transactions_ok`` False (the transaction feed could not be read) makes
    every player ``unknown``: a drop we could not see would otherwise read as
    a free agent."""

    out = candidates.copy()
    moment = now or datetime.now(timezone.utc)
    drops, fa_adds = recent_moves(transactions)
    teams = out["team"].fillna("").astype(str) if "team" in out.columns else pd.Series("", index=out.index)
    pids = out["player_id"].astype(str) if "player_id" in out.columns else pd.Series("", index=out.index)
    rows = []
    for pid, team in zip(pids, teams):
        if not transactions_ok and not offseason:
            rows.append(_result(UNKNOWN, "The league's recent transactions could not be read, so a recent drop cannot be ruled out."))
            continue
        rows.append(
            classify_player(
                pid,
                team,
                league=league,
                week=week,
                offseason=offseason,
                matchup=matchup_by_team.get(team),
                team_known=bool(team) and team.upper() not in {"FA", "FREE AGENT"},
                drops=drops,
                fa_adds=fa_adds,
                now=moment,
            )
        )
    if rows:
        for row, team in zip(rows, teams):
            m = matchup_by_team.get(team)
            # A real game still ahead of him this week (not bye, not kicked off): he can start.
            row["acquisition_can_start_this_week"] = bool(
                row["acquisition"] == FREE_AGENT_NOW and m is not None and not m.get("bye")
                and nfl_schedule.game_has_started(dict(m), now=moment) is False
            )
        facts = pd.DataFrame(rows, index=out.index)
        for col in facts.columns:
            out[col] = facts[col]
    else:
        out["acquisition"] = pd.Series(dtype="object")
        out["acquisition_reason"] = pd.Series(dtype="object")
        out["acquisition_until"] = pd.Series(dtype="object")
        out["acquisition_can_start_this_week"] = pd.Series(dtype="bool")
    return out


def annotate_league_wire(
    free_agents: pd.DataFrame, league_id: str, league: Mapping[str, Any] | None, *, current_week: int, season: int,
    now: datetime | None = None,
) -> pd.DataFrame:
    """``annotate_acquisition`` with this league's real inputs (schedule + recent Sleeper transactions).

    Fails closed: any input that cannot be read yields ``unknown`` with a reason, never a guess."""

    from modules import sleeper

    offseason = current_week <= 0
    matchups: dict[str, dict[str, Any]] = {}
    transactions: list[dict[str, Any]] = []
    transactions_ok = True
    if not offseason:
        try:
            games_df = nfl_schedule.load_games()
            for team_code in {str(t) for t in free_agents["team"].dropna().unique() if str(t)}:
                row = nfl_schedule.team_matchup_for_week(team_code, current_week, season, games=games_df)
                if row:
                    matchups[team_code] = row
        except Exception:
            matchups = {}
        for week_no in (current_week, current_week - 1):
            if week_no <= 0:
                continue
            batch = sleeper.get_transactions_or_none(league_id, week_no)
            if batch is None:
                transactions_ok = False
                break
            transactions.extend(batch)
    return annotate_acquisition(
        free_agents, league, transactions, matchup_by_team=matchups, week=current_week,
        offseason=offseason, now=now, transactions_ok=transactions_ok,
    )
