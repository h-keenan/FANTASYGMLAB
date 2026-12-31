"""A real NFL week in the shared league: score it from final stats, freeze it, then open the next one.

A real league is an ordinary shared league (seats, event log, standings, bracket, recaps) whose weeks are the NFL's, on the NFL's
calendar (``real_clock``) and scored from real stat lines instead of drawn points. Only the scoring step differs, so the games, the
bracket, the awards and the ``week_scored`` event come from the same helper the nightly sim week uses (``game_engine._close_week``).

* ``settle_real_week`` scores every pool player from ONE frozen ``WeekSnapshot`` with ``fantasy_scoring_engine`` and the league's own
  scoring settings, never clips a negative score to 0, and writes one ``week_scored`` event. The event carries the stats source, its
  retrieval time and fingerprint, and per rostered player whether he played, was on a bye, had no stat line or his game was cancelled.
  A settled week is the log: a later stat correction can never change it.
* ``open_real_week`` then opens week W+1: waivers, AI moves and lineups, with the same functions the sim week uses.
* The AI GMs here read only public numbers: the frozen pool (last season's production), the standings, the real scores of weeks that
  have already settled and the real byes. Nothing in this module draws random points or touches the sim's player model.
* ``run_real_tick`` is what the worker calls for a due real league. It is the only caller that reads a week's stats, and only when the
  clock says the week can settle; a week that cannot settle waits and records why. ``REAL_LEAGUES_ENABLED`` (default off) gates it.
"""

from __future__ import annotations

import dataclasses
import os
from datetime import datetime, timedelta
from typing import Any, Mapping

from modules.fantasy_scoring_engine import HALF_PPR, KICKER_AND_DEFENSE, PPR, STANDARD, TE_PREMIUM_KEY, score_stats
from modules.fantasy_stats_source import WeekSnapshot
from modules.sim import game_engine as eng
from modules.sim import league_core as core
from modules.sim import real_clock
from modules.sim.game_eval import Evaluator
from modules.sim.game_scoring import PlayerWeek
from modules.sim.game_setup import build_snapshot
from modules.sim.game_state import Emitter, GameState, managed_tids
from modules.sim.game_store import GameConflict
from modules.sim.game_types import GameSettings, GameSnapshot
from modules.sim.league_store import EPOCH, LeagueStore, iso, parse_time

ENV_FLAG = "REAL_LEAGUES_ENABLED"
MAX_RETRIES = 3
SCHEDULE_RETRY_HOURS = 6  # a week the schedule does not know yet is looked at again this often
PRESETS = {"ppr": PPR, "half": HALF_PPR, "std": STANDARD}
PLAYED, BYE, NO_LINE, CANCELLED = "played", "bye", "no_line", "cancelled"


def real_enabled(environ: Mapping[str, str] | None = None) -> bool:
    value = (environ if environ is not None else os.environ).get(ENV_FLAG, "")
    return str(value).strip().lower() in {"1", "true", "yes", "on"}


class RealWeekNotReady(Exception):
    """The week cannot settle yet (``reasons`` says why). Nobody can override this: it is raised by the same check the clock uses."""

    def __init__(self, ready: real_clock.Readiness) -> None:
        super().__init__(ready.say() or "The week is not complete.")
        self.reasons = ready.reasons


def real_scoring(settings: GameSettings) -> dict[str, Any]:
    """The league's scoring in the scoring engine's own key names: its custom blob, or the preset it chose with the kicker and
    defense table and its tight end premium."""

    if settings.custom_scoring:
        return {str(k): v for k, v in settings.custom_scoring.items()}
    out: dict[str, Any] = {**PRESETS[settings.scoring], **KICKER_AND_DEFENSE}
    if settings.te_premium:
        out[TE_PREMIUM_KEY] = settings.te_premium
    return out


def real_league_snapshot(league: Mapping[str, Any], members: list[dict[str, Any]], pool_loader: core.PoolLoader) -> GameSnapshot:
    """The frozen players, schedule and teams of a real league. The pool is real players keyed by their gsis id; every simulated model
    (defense strength, injuries, depth charts, usage caps) is off, so nothing hidden can reach an AI GM."""

    settings = GameSettings.parse({**(league.get("settings") or {}), "teams": int(league["teams"]), "user_slot": 1, "auto_lineup": False,
                                   "include_def": True})
    settings = dataclasses.replace(settings, defense_v=0, world_v=0, incumbent_v=0, injury_v=0, watch_v=0)
    pool = pool_loader(settings)
    snap = build_snapshot(pool.rows, pool.bye_weeks, settings, int(league["seed"]), user_team_name=str(members[0]["team_name"]),
                          scoring_model="", notes=pool.notes)
    teams = list(snap.teams)
    for i, m in enumerate(members):
        teams[i] = dataclasses.replace(teams[i], name=str(m["team_name"])[:core.TEAM_NAME_MAX], owner="Manager")
    return dataclasses.replace(snap, teams=tuple(teams))


# ---------------------------------------------------------------- settle


def week_outcomes(snap: GameSnapshot, state: GameState, cal: real_clock.WeekCalendar, week: WeekSnapshot) -> dict[str, str]:
    """For every rostered player: ``played`` (he has a stat line, whatever it holds), ``cancelled`` (his team's game was cancelled),
    ``bye`` (his team has no game) or ``no_line`` (his team played and he has no line: he did not play)."""

    called_off = cal.cancelled_teams
    out: dict[str, str] = {}
    for pid in sorted(state.owner_map()):
        team = snap.players[pid].nfl_team
        if pid in week.lines:
            out[pid] = PLAYED
        elif team in called_off:
            out[pid] = CANCELLED
        elif team in cal.byes:
            out[pid] = BYE
        else:
            out[pid] = NO_LINE
    return out


def settle_real_week(em: Emitter, snap: GameSnapshot, state: GameState, seed: int, week_snapshot: WeekSnapshot,
                     calendar: real_clock.WeekCalendar, now: datetime) -> dict[str, Any]:
    """Score ``state.week`` from ``week_snapshot`` and open the next week. Raises ``RealWeekNotReady`` unless the clock says the week
    can settle at ``now`` (every game that was not cancelled final, the stats loaded, the settle moment reached). Returns the recap."""

    W = state.week
    if state.status not in ("in_season", "playoffs"):
        raise ValueError("this league has no week to settle")
    if (week_snapshot.week, calendar.week) != (W, W) or week_snapshot.season != calendar.season:
        raise ValueError("the stats or the calendar are for another week")
    ready = real_clock.readiness(calendar, now, week_snapshot)
    if not ready.ready:
        raise RealWeekNotReady(ready)
    carried = [dict(c) for c in state.claims]  # a week's end clears the queue: the claims of a person who is still here are asked again below
    core.lock_in(em, state)
    ev = Evaluator(snap, state)
    for tid in sorted(managed_tids(snap, state)):
        if state.seats[tid]["manual_week"] == W:  # a lineup set by hand keeps its choices; a slot left empty (a cut, a trade) is filled
            eng.fill_empty_slots(em, ev, tid, W)
    ev = Evaluator(snap, state)
    scoring = real_scoring(snap.settings)
    played: dict[str, PlayerWeek] = {}
    for pid in snap.pids:
        line = week_snapshot.lines.get(pid)
        if line is None:
            continue
        result = score_stats(line.stats, scoring, position=snap.players[pid].pos, points_allowed=line.points_allowed)
        played[pid] = PlayerWeek(float(result.total), {k: v for k, v in sorted(line.stats.items()) if v}, True, False)  # never clipped: a bad week is negative
    real = {
        "season": week_snapshot.season, "source": week_snapshot.source, "retrieved_at": week_snapshot.retrieved_at,
        "fingerprint": week_snapshot.fingerprint, "settled_at": iso(now), "settle_at": iso(calendar.settle_at) if calendar.settle_at else None,
        "players": week_outcomes(snap, state, calendar, week_snapshot), "byes": list(calendar.byes),
        "cancelled": [{"game_id": g["game_id"], "reason": str(g.get("reason") or "cancelled")} for g in calendar.cancelled],
        "unsupported_settings": list(score_stats({}, scoring).unsupported_settings),
    }
    recap = eng._close_week(em, snap, state, seed, ev, played, [], {}, [], [], [], extra_payload={"real": real})
    if state.status not in ("complete", "offseason"):
        for claim in carried:
            em.emit(state.week, "user", "waiver_claim", **claim)
        open_real_week(em, snap, state, seed)
    return recap


def open_real_week(em: Emitter, snap: GameSnapshot, state: GameState, seed: int) -> dict[str, Any]:
    """Open ``state.week``: waivers (worst record first), AI trades and cover, then every AI GM's lineup and the people's. The same
    steps, in the same order, as the start of a sim week (``game_engine._week_moves``)."""

    W = state.week
    waivers, trades, _, _ = eng._week_moves(em, snap, state, seed, W, managed_tids(snap, state), bool(state.seats))
    return {"week": W, "waivers": waivers, "transactions": trades}


# ------------------------------------------------------------------ tick


def _bookkeep(store: LeagueStore, league: Mapping[str, Any], state: GameState, scheduled: datetime, now: datetime, tick_no: int,
              events_from: int, next_due: datetime | None, phase: str) -> None:
    lid = str(league["id"])
    store.save_checkpoint(lid, state, state.week)
    store.add_tick({"league_id": lid, "tick_no": tick_no, "scheduled_for": iso(scheduled), "ran_at": iso(now), "week": tick_no,
                    "digest": state.digest(), "events_from": events_from, "events_to": state.seq, "late_minutes": 0})
    done = state.status == "complete"
    values: dict[str, Any] = {"tick_no": tick_no, "current_week": state.week, "status": "complete" if done else "playing", "locked_until": EPOCH,
                              "next_due_at": None if done or next_due is None else iso(next_due)}
    if "real_phase" in league:
        values["real_phase"] = "complete" if done else phase
    store.set_league(lid, values)


def _wait(store: LeagueStore, league: Mapping[str, Any], when: datetime, reasons: tuple[str, ...]) -> None:
    values: dict[str, Any] = {"next_due_at": iso(when), "locked_until": EPOCH}
    if "real_phase" in league:
        values["real_phase"] = "waiting:" + (reasons[0] if reasons else "")
    store.set_league(str(league["id"]), values)


def run_real_tick(store: LeagueStore, league: Mapping[str, Any], now: datetime, source: Any) -> dict[str, Any]:
    """One step for a real league that is due (the caller holds its lease): settle the week when it is complete and its settle moment
    has come, otherwise wait and say why. At most one week per call. ``result`` is ``settled``, ``waiting``, ``reconciled`` (a crashed
    pass had already written its log: only the bookkeeping is finished), ``complete`` or ``busy``. Two workers racing cannot settle a
    week twice: the log's one-event-one-seq rule lets exactly one write win and the other finds the week already settled."""

    lid = str(league["id"])
    snap = core.get_snapshot(store, lid)
    season = int(league["real_season"])
    scheduled = parse_time(league["next_due_at"])
    for _ in range(MAX_RETRIES):
        state = store.load_state(lid, snap)
        played = state.week - 1
        tick_no = int(league["tick_no"])
        if state.status == "complete" and played <= tick_no:
            store.set_league(lid, {"status": "complete", "next_due_at": None, "locked_until": EPOCH})
            return {"result": "complete"}
        if played > tick_no:
            _bookkeep(store, league, state, scheduled, now, played, state.seq, _next_due(source, season, state, now), "open")
            return {"result": "reconciled"}
        cal = real_clock.week_calendar(source.games(season), season, state.week)
        # The week's stats are read only once the clock allows the week to settle: nothing reads a result before its week is over.
        week = source.week_snapshot(season, state.week) if cal is not None and cal.settle_at is not None and now >= cal.settle_at else None
        ready = real_clock.readiness(cal, now, week)
        if not ready.ready:
            _wait(store, league, ready.retry_at or now + timedelta(hours=SCHEDULE_RETRY_HOURS), ready.reasons)
            return {"result": "waiting", "why": list(ready.reasons)}
        em = Emitter(state, snap)
        start_seq = state.seq
        settle_real_week(em, snap, state, int(league["seed"]), week, cal, now)
        try:
            store.append_events(lid, em.events)
        except GameConflict:  # another worker settled it first (or a member's command landed): look again from the fresh log
            continue
        _bookkeep(store, league, state, scheduled, now, tick_no + 1, start_seq, _next_due(source, season, state, now), "open")
        return {"result": "settled", "week": state.week - 1}
    return {"result": "busy"}


def _next_due(source: Any, season: int, state: GameState, now: datetime) -> datetime | None:
    """When the league is next looked at: the settle moment of the week now open, or a few hours on when the schedule lacks it."""

    if state.status == "complete":
        return None
    cal = real_clock.week_calendar(source.games(season), season, state.week)
    if cal is None or cal.settle_at is None:
        return now + timedelta(hours=SCHEDULE_RETRY_HOURS)
    return cal.settle_at


__all__ = ["ENV_FLAG", "real_enabled", "real_scoring", "real_league_snapshot", "week_outcomes", "settle_real_week", "open_real_week",
           "run_real_tick", "RealWeekNotReady", "PLAYED", "BYE", "NO_LINE", "CANCELLED"]
