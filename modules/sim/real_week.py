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
from typing import Any, Callable, Mapping, Sequence

from modules.fantasy_scoring_engine import HALF_PPR, KICKER_AND_DEFENSE, PPR, STANDARD, TE_PREMIUM_KEY, score_stats
from modules.fantasy_stats_source import WeekSnapshot
from modules.sim import friend_rules
from modules.sim import game_engine as eng
from modules.sim import league_core as core
from modules.sim import league_final
from modules.sim import real_clock, real_locks
from modules.sim.game_eval import Evaluator
from modules.sim.game_scoring import PlayerWeek
from modules.sim.game_setup import build_snapshot
from modules.sim.game_state import Emitter, GameState, best_lineup_for, managed_tids, switch_on, team_of
from modules.sim.game_store import GameConflict
from modules.sim.game_types import NO_PHOTO, GameSettings, GameSnapshot, slot_positions
from modules.sim.league_store import EPOCH, LeagueStore, iso, parse_time
from modules.sim.store import SimStoreError

ENV_FLAG = "REAL_LEAGUES_ENABLED"
MAX_RETRIES = 3
SCHEDULE_RETRY_HOURS = 6  # a week the schedule does not know yet is looked at again this often
PRESETS = {"ppr": PPR, "half": HALF_PPR, "std": STANDARD}
PLAYED, BYE, NO_LINE, CANCELLED, POSTPONED = "played", "bye", "no_line", "cancelled", "postponed"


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


def unsupported_scoring(settings: GameSettings) -> list[str]:
    """The scoring keys of this league that the scoring engine does not score (empty for every preset), so a league is never made with a rule that is silently ignored."""

    return list(score_stats({}, real_scoring(settings)).unsupported_settings)


def real_league_snapshot(league: Mapping[str, Any], members: list[dict[str, Any]], pool_loader: core.PoolLoader) -> GameSnapshot:
    """The frozen players, schedule and teams of a real league. The pool is real players keyed by their gsis id; every simulated model
    (defense strength, injuries, depth charts, usage caps) is off, so nothing hidden can reach an AI GM."""

    settings = GameSettings.parse({**(league.get("settings") or {}), "teams": int(league["teams"]), "user_slot": 1, "auto_lineup": False,
                                   "include_def": True})
    settings = dataclasses.replace(settings, defense_v=0, world_v=0, incumbent_v=0, injury_v=0, watch_v=0)
    waiver = friend_rules.waiver_of(league) if league.get("variant") == "private" else {"mode": "worst", "budget": None}
    if waiver["mode"] != "worst":  # the commissioner's waiver rule (rolling order or a budget with bids), frozen with the snapshot as in every friend league
        settings = dataclasses.replace(settings, waiver_mode=waiver["mode"], waiver_budget=int(waiver["budget"] or 0))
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
    moved = cal.postponed_teams
    out: dict[str, str] = {}
    for pid in sorted(state.owner_map()):
        team = team_of(state, snap, pid)  # the team he is on now (the log's), not the one he had at the draft
        if team in moved:
            out[pid] = POSTPONED  # his game was moved out of the week: no line counts, whatever the stats file holds
        elif pid in week.lines:
            out[pid] = PLAYED
        elif team in called_off:
            out[pid] = CANCELLED
        elif team in cal.byes:
            out[pid] = BYE
        else:
            out[pid] = NO_LINE
    return out


def settle_real_week(em: Emitter, snap: GameSnapshot, state: GameState, seed: int, week_snapshot: WeekSnapshot,
                     calendar: real_clock.WeekCalendar, now: datetime, *, public: real_locks.PublicInfo | None = None,
                     next_games: Sequence[Mapping[str, Any]] | None = None, between: Callable[[set[str]], set[str]] | None = None) -> dict[str, Any]:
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
    if W > snap.settings.regular_weeks:  # the playoffs: nobody is handed to an AI GM for being away (the rules text says so); the count is not moved
        em.emit(W, "engine", "lock_in", week=W, kept=[], missed=[])
    else:
        core.lock_in(em, state)
    # Nothing here sets a lineup: every game of the week is over, so a slot that is empty now stays empty. Automatic lineups were decided when
    # the week opened and looked at again only before each kickoff (real_locks.recheck_pass), from public numbers.
    ev = Evaluator(snap, state)
    scoring = real_scoring(snap.settings)
    played: dict[str, PlayerWeek] = {}
    moved = calendar.postponed_teams
    for pid in snap.pids:
        line = week_snapshot.lines.get(pid)
        if line is None or team_of(state, snap, pid) in moved or line.team in moved:
            continue
        result = score_stats(line.stats, scoring, position=snap.players[pid].pos, points_allowed=line.points_allowed)
        played[pid] = PlayerWeek(float(result.total), {k: v for k, v in sorted(line.stats.items()) if v}, True, False)  # never clipped: a bad week is negative
    real = {
        "season": week_snapshot.season, "source": week_snapshot.source, "retrieved_at": week_snapshot.retrieved_at,
        "fingerprint": week_snapshot.fingerprint, "settled_at": iso(now), "settle_at": iso(calendar.settle_at) if calendar.settle_at else None,
        "players": week_outcomes(snap, state, calendar, week_snapshot), "byes": list(calendar.byes),
        "cancelled": [{"game_id": g["game_id"], "reason": str(g.get("reason") or "cancelled")} for g in calendar.cancelled],
        **({"postponed": [{"game_id": g["game_id"], "moved_to": g.get("kickoff_at"), "text": moved[str(g["home_team"])]} for g in calendar.postponed]} if calendar.postponed else {}),
        "unsupported_settings": list(score_stats({}, scoring).unsupported_settings),
        # a player who changed teams: the team he had when the week opened and the team the week judged him by
        "teams": {pid: {"opened": state.real_opened.get(pid) or state.real_teams[pid], "now": state.real_teams[pid]} for pid in sorted(state.owner_map()) if pid in state.real_teams},
    }
    recap = eng._close_week(em, snap, state, seed, ev, played, [], {}, [], [], [], extra_payload={"real": real})
    ties = tie_notes(snap, state, recap)
    notes = [f"{g['away_team']} at {g['home_team']} was moved to {real_clock.eastern_text(real_clock.parse_utc(g.get('kickoff_at')))} and was not played this week, so its players scored 0."
             for g in calendar.postponed if real_clock.parse_utc(g.get("kickoff_at")) is not None]
    extra = {**({"ties": ties} if ties else {}), **({"notes": notes} if notes else {})}
    if state.status not in ("complete", "offseason"):
        for claim in carried:
            em.emit(state.week, "user", "waiver_claim", **claim)
        run = open_real_week(em, snap, state, seed, public=public, next_games=next_games, now=now, between=between)
        em.emit(state.week, "engine", "real_recap", week=W, waivers=run["waivers"], transactions=run["transactions"], **extra)  # the claim results ride with the week they followed
        recap = {**recap, "waivers": run["waivers"], "transactions": run["transactions"], **extra}
    elif extra:
        em.emit(state.week, "engine", "real_recap", week=W, waivers=[], transactions=[], **extra)
        recap = {**recap, **extra}
    return recap


def tie_notes(snap: GameSnapshot, state: GameState, recap: Mapping[str, Any]) -> list[dict[str, Any]]:
    """A tied playoff game goes to the better seed (the rule the engine plays; the league's rules text says so before it matters). One plain row for
    each game it decided. A tie in the regular season is just a tie in the standings, so it has no row."""

    if recap.get("kind") != "playoff":
        return []
    seeds = list((state.playoff or {}).get("seeds") or ())
    out: list[dict[str, Any]] = []
    for g in recap.get("scores") or ():
        if g.get("winner") and abs(g["home_pts"] - g["away_pts"]) < 1e-9 and g["home"] in seeds and g["away"] in seeds:
            won, lost = g["winner"], g["home"] if g["winner"] == g["away"] else g["away"]
            out.append({"home": g["home"], "away": g["away"], "winner": won, "pts": g["home_pts"],
                        "text": f"Tied at {g['home_pts']:.2f}: {snap.team(won).name} (seed {seeds.index(won) + 1}) goes through over {snap.team(lost).name} "
                                f"(seed {seeds.index(lost) + 1}) because a tied playoff game goes to the better seed."})
    return out


def open_real_week(em: Emitter, snap: GameSnapshot, state: GameState, seed: int, *, public: real_locks.PublicInfo | None = None,
                   next_games: Sequence[Mapping[str, Any]] | None = None, now: datetime | None = None,
                   between: Callable[[set[str]], set[str]] | None = None) -> dict[str, Any]:
    """Open ``state.week``: waivers (in the commissioner's mode), AI trades and cover, then every AI GM's lineup and the people's. The same
    steps, in the same order, as the start of a sim week (``game_engine._week_moves``).

    ``public`` (today's teams and the injury list) and ``next_games`` (the new week's schedule) are written into the log first (``real_teams``), so a
    replay reads nothing. ``between`` runs right after that and before any claim: it receives the players whose game has already started and
    puts in the trades that were waiting for the settle (returning the players still in a trade that is waiting, who cannot be dropped by a claim).
    If a game of the new week has already started (late stats slid the settle past a kickoff) nobody whose game started moves: AI GMs make no claims or
    trades, a claim that would move one is held for the next opening with a plain reason, and lineups only change in unlocked slots.

    Returns ``waivers`` (one row for every claim, with ``ok``, ``reason`` and a plain ``text``) and ``transactions``."""

    W = state.week
    locked = real_locks.announce(em, snap, state, public, next_games, now, W) if (public is not None or next_games) else set()
    in_trade = between(locked) if between is not None else set()
    first = len(em.events)
    rows = _precheck(em, snap, state, W, in_trade)
    if locked:
        moved = _late_moves(em, snap, state, seed, W, locked)
        rows += moved["waivers"]
        trades: list[dict[str, Any]] = moved["transactions"]
    else:
        waivers, trades, _, _ = eng._week_moves(em, snap, state, seed, W, managed_tids(snap, state), bool(state.seats), fill_holes=False)
        rows += waivers
    ran = {e["payload"].get("claim_id") for e in em.events[first:] if e["type"] == "waiver_result"}
    for c in [dict(c) for c in state.claims if c["id"] in ran]:
        em.emit(W, "engine", "waiver_cancel", id=c["id"])  # a claim that has its result leaves the queue: the next settle never runs it again
    return {"week": W, "waivers": explain(snap, rows, em.events[first:]), "transactions": trades}


def _precheck(em: Emitter, snap: GameSnapshot, state: GameState, W: int, in_trade: set[str]) -> list[dict[str, Any]]:
    """A claim whose dropped player is in a trade somebody accepted that is still waiting cannot run: the trade decides first. It gets its result now
    (and leaves the queue), so no claim in the run below can drop a player a trade is about to move."""

    people = managed_tids(snap, state)
    rows: list[dict[str, Any]] = []
    for c in [dict(c) for c in state.claims if c.get("drop") in in_trade]:
        em.emit(W, "engine", "waiver_cancel", id=c["id"])
        rows.append(eng._settle_claim(em, snap, state, W, people, c["team"], c, "drop_in_trade", {"bid": c["bid"]} if "bid" in c else None))
    return rows


def _late_moves(em: Emitter, snap: GameSnapshot, state: GameState, seed: int, W: int, locked: set[str]) -> dict[str, Any]:
    eng.update_posture(em, snap, state, W)
    held = [dict(c) for c in state.claims if c["add"] in locked or c.get("drop") in locked]
    rows: list[dict[str, Any]] = []
    for c in held:  # taken off the queue for this run, put back after it, with the reason in the log
        names = ", ".join(snap.players[p].name for p in (c["add"], c.get("drop")) if p in locked)
        why = f"{names} already played this week, so this claim waits for the next waiver run."
        em.emit(W, "engine", "waiver_cancel", id=c["id"])
        em.emit(W, "engine", "real_hold", kind="claim", id=c["id"], team=c["team"], players=[p for p in (c["add"], c.get("drop")) if p in locked], reason=why)
        rows.append({"team_id": c["team"], "name": snap.team(c["team"]).name, "is_you": snap.team(c["team"]).is_user, "add": eng._brief(snap, c["add"]),
                     "drop": eng._brief(snap, c.get("drop")), "ok": False, "reason": "held", "text": why, **({"bid": c["bid"]} if "bid" in c else {})})
    waivers = eng._resolve_waivers(em, snap, state, seed, W, ai=False)
    for c in held:
        em.emit(W, "engine", "waiver_claim", **c)
    ev = Evaluator(snap, state)
    people = managed_tids(snap, state)
    for tid in sorted(snap.tids):
        if tid in people and not (best_lineup_for(state, tid) and (state.seats.get(tid) or {}).get("manual_week") != W):  # "Best lineup every week" is off, or the person set this week's by hand: their lineup stays as it was
            continue
        lineup = [list(r) for r in state.lineups[tid]]
        used = {pid for _, pid in lineup if pid and pid in locked}
        for row in lineup:
            if row[1] is not None and row[1] in locked:
                continue
            cands = sorted((p for p in state.rosters[tid] if p not in used and p not in locked and snap.players[p].pos in slot_positions(row[0])
                            and ev.status(p, W) == "healthy"), key=lambda p: (-ev.ros_mean(p), p))
            row[1] = cands[0] if cands else None
            if cands:
                used.add(cands[0])
        if lineup != [list(r) for r in state.lineups[tid]]:
            em.emit(W, "engine", "lineup_set", team=tid, slots=lineup, auto=True)
    return {"week": W, "waivers": [*rows, *waivers], "transactions": []}


# ------------------------------------------------------------ claim results in plain words

REASON_TEXT = {
    "drop_not_owned": "{drop} was no longer on your roster, so the claim did not run.",
    "roster_full": "Your roster was full, so {add} could not be added. Name a player to drop.",
    "over_budget": "Your bid was more than the budget you had left.",
    "no_team": "{add} is not on an NFL team right now, so he cannot be signed.",
    "untouchable": "{drop} was marked Untouchable, so the claim did not run. Take Untouchable off first.",
    "drop_in_trade": "{drop} is in a trade you accepted that goes through when the week settles, so the claim did not run.",
}


def explain(snap: GameSnapshot, rows: Sequence[Mapping[str, Any]], events: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """Give every claim row of one waiver run a plain ``text``. ``events`` are the run's events: who won a player is read from them, and the
    winning bid is only named in a league that bids (the paid bid of a winner is public there already, the loser's own bid is never repeated)."""

    won: dict[str, tuple[str, int | None]] = {}
    for e in events:
        p = e.get("payload") or {}
        if e.get("type") == "waiver_result" and p.get("ok"):
            won.setdefault(p["add"], (p["team"], p.get("paid")))
    mode = snap.settings.waiver_mode
    out: list[dict[str, Any]] = []
    for r in rows:
        row = dict(r)
        add = (row.get("add") or {}).get("name") or "the player"
        drop = (row.get("drop") or {}).get("name") or "the player"
        reason = row.get("reason") or ""
        if row.get("text"):
            pass
        elif row.get("ok"):
            paid = f" for a bid of {row['bid']}" if mode == "bidding" and row.get("bid") is not None else ""
            row["text"] = f"Signed {add}{paid}" + (f" and dropped {drop}." if row.get("drop") else ".")
        elif reason == "taken":
            winner = won.get((row.get("add") or {}).get("id"))
            if winner is None:
                row["text"] = f"{add} is on another team now, so the claim did not run."
            elif mode == "bidding" and winner[1] is not None:
                same = row.get("bid") is not None and int(row["bid"]) == int(winner[1])
                row["text"] = (f"Tied at {winner[1]}: the team lower in the standings got {add}." if same
                               else f"Outbid: another team got {add} with a bid of {winner[1]}.")
            elif mode == "rolling":
                row["text"] = f"Another team was ahead of you in the claim order and got {add}."
            else:
                row["text"] = f"Another team with a worse record got {add} first."
        else:
            row["text"] = REASON_TEXT.get(reason, "The claim did not go through.").format(add=add, drop=drop)
        out.append(row)
    return out


def bye_warnings(snap: GameSnapshot, state: GameState, tid: str) -> list[dict[str, Any]]:
    """One plain warning for every starter of ``tid`` whose NFL team has a bye this week. Nothing is changed for the person: the warning is the whole answer
    (an automatic lineup is a different thing, and never starts a player on a bye when another can start)."""

    ev = Evaluator(snap, state)
    out = []
    for slot, pid in state.lineups.get(tid, ()):
        if pid and ev.on_bye(pid, state.week):
            name = snap.players[pid].name
            out.append({"slot": slot, "player_id": pid, "name": name,
                        "text": f"{name} is on a bye in week {state.week}, so he scores 0 unless you move him out of your lineup."})
    return out


def claims_note(store: LeagueStore, league: Mapping[str, Any], state: GameState) -> dict[str, Any]:
    """When claims run next, from the server, in the league's own words: ``claims_run_at`` (ISO, UTC) and ``claims_run_text``, and whether free pickups
    are on (``free_pickups``, from the league's log). The moment is the week's settle moment from the schedule rows (the league row's own due time
    when the schedule cannot be read). Empty once the season is over."""

    if state.status not in ("in_season", "playoffs"):
        return {}
    due = None
    try:
        cal = real_clock.week_calendar(real_locks.week_rows(store, int(league["real_season"]), state.week), int(league["real_season"]), state.week)
        due = cal.settle_at if cal is not None else None
    except SimStoreError:
        pass
    if due is None and league.get("next_due_at"):
        due = parse_time(league["next_due_at"])
    if due is None:
        return {}
    pickups = switch_on(state, "free_pickups")
    after = ("Players nobody owns can be added until their own game kicks off. A player who was just dropped, or whose game has started, stays on waivers until the next run."
             if pickups else "This league has no free pickups: players are added by claim only.")
    return {"claims_run_at": iso(due), "claims_run_text": f"Claims run on {real_clock.eastern_text(due)}, right after week {state.week} settles. {after}",
            "free_pickups": pickups}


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
    if done:
        values.update(league_final.completion_values(league, core.get_snapshot(store, lid), state))  # how it ended, in the same write that ends it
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
            store.set_league(lid, {"status": "complete", "next_due_at": None, "locked_until": EPOCH, **league_final.completion_values(league, snap, state)})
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
        info = getattr(source, "public_info", None)
        try:
            public = info(season, state.week + 1) if info else None  # today's teams and injury list, read once for the week that is about to open
        except Exception:  # noqa: BLE001 - an unreadable roster never stops a settle: the log keeps the last teams it knew
            public = real_locks.PublicInfo({}, {}, ok=False)
        released: list[dict[str, Any]] = []
        settle_real_week(em, snap, state, int(league["seed"]), week, cal, now, public=public,
                         next_games=[g for g in source.games(season) if int(g["week"]) == state.week + 1] or None,
                         between=_release_trades(store, league, em, state, now, released))
        try:
            store.append_events(lid, em.events)
        except GameConflict:  # another worker settled it first (or a member's command landed): look again from the fresh log
            continue
        if released:
            from modules.sim import friend_trades  # late: it reads this module's neighbours

            friend_trades.after_week(store, league, released, state, now)  # the trade rows close once their events are in the log (a crash here is healed by the next sweep)
        _bookkeep(store, league, state, scheduled, now, tick_no + 1, start_seq, _next_due(source, season, state, now), "open")
        return {"result": "settled", "week": state.week - 1}
    return {"result": "busy"}


def _release_trades(store: LeagueStore, league: Mapping[str, Any], em: Emitter, state: GameState, now: datetime,
                    released: list[dict[str, Any]]) -> Callable[[set[str]], set[str]] | None:
    """The settle's step for trades two people agreed that were waiting for it (a player in them had played, or the commissioner had not answered yet).
    They go into the log after the week is scored and before any claim, so the claims below see the rosters as the trades left them. Only a friend
    league has such trades."""

    if league.get("variant") != "private":
        return None

    def run(locked: set[str]) -> set[str]:
        from modules.sim import friend_trades  # late: it reads this module's neighbours

        held: set[str] = set()
        released.extend(friend_trades.before_week(store, league, em, state, now, locked=locked, held=held))
        return held

    return run


def _next_due(source: Any, season: int, state: GameState, now: datetime) -> datetime | None:
    """When the league is next looked at: the settle moment of the week now open, or a few hours on when the schedule lacks it."""

    if state.status == "complete":
        return None
    cal = real_clock.week_calendar(source.games(season), season, state.week)
    if cal is None or cal.settle_at is None:
        return now + timedelta(hours=SCHEDULE_RETRY_HOURS)
    return cal.settle_at


# ------------------------------------------------------------ the solo screens, for a real league
#
# ``league_game_view`` answers the solo game's shapes for one member. In a real league the builders still run on the frozen pool, so what they
# would show from the simulated model is taken out here, what is real (kickoff, lock, bye, NFL status, points once a game is final) is put in,
# and AI teams are labelled "AI GM". Everything below is a pure function of what the caller already read: nothing here writes.

POINTS_NOTE = ("There is no live play-by-play. Points appear after games finish, usually a few hours later or the next morning, "
               "and stay provisional until the week settles.")
ATTRIBUTION = "Player stats and schedules: nflverse (https://www.nflverse.com/), CC BY 4.0."
AI_LABEL = "AI GM"
AI_BLURB = "Runs this team from public numbers: last seasons' production, the standings and real byes."
NOT_PLAYED, PROVISIONAL, FINAL = "not_played", "provisional", "final"
SCORE_NUMBERS = ("projection", "next_projection", "ros_mean", "floor", "ceiling", "adp", "role", "projection_note", "projection_week")
MODEL_NUMBERS = ("you_projection", "opp_projection", "your_projection", "opponent_projection", "projection", "win_prob", "projected_total", "odds", "odds_note",
                 "power_rank", "strength", "ratio",
                 # the same model in the recap, the wrapped cards and the season review: expected points, win totals, grades, the draft's market value
                 "proj", "expected", "expected_wins", "over_proj", "projected", "gain_now", "gain_ros", "value_over_adp", "grade", "grade_letter", "grade_points",
                 "floor", "ceiling", "adp")  # on a team, matchup or arc row: numbers of the simulated model (a real league has none)
WRAPPED_MODEL_CARDS = frozenset({"bust", "steal", "luck", "grade", "consistency"})  # consistency counts weeks over the projection
WRAPPED_MODEL_SUBS = ("Points above projection",)  # the one card kept (the MVP) that said so in its sub line
REVIEW_MODEL_AWARDS = frozenset({"best_pick", "worst_pick", "boom", "bust"})  # steal / reach by ADP, and a week over or under the projection
MODEL_LISTS = ("strengths", "waiver_suggestions")  # lists built from those numbers: a real league has none
_STATS_CACHE: dict[tuple[int, int], tuple[float, Any]] = {}
STATS_TTL_SECONDS = 60.0


@dataclasses.dataclass(frozen=True)
class RealCtx:
    """What one answer needs to know about the NFL week now open: the clock (``cal``), the locks, and the provisional points of finished games."""

    week: int
    now: datetime
    cal: real_clock.WeekCalendar | None
    locks: real_locks.Locks
    points: Mapping[str, float]  # pid -> provisional points (only players whose game is final and whose stats are loaded)
    state_text: Mapping[str, Any]
    phase: str  # the league row's real_phase
    open: bool  # a week is open (the league is in season)
    season: int = 0  # the NFL season of the league


def _stats_snapshot(store: LeagueStore, season: int, week: int, now: datetime) -> WeekSnapshot | None:
    """The newest stored stats of the week, final or not (an hour-old copy is fine: it is only shown as provisional, never scored or written)."""

    from modules.sim import real_data
    from modules.sim.league_store import NFL_WEEK_STATS

    hit = _STATS_CACHE.get((season, week))
    if hit is not None and now.timestamp() - hit[0] < STATS_TTL_SECONDS and hit[2] is store.b:
        return hit[1]
    rows, err = store.b.select(NFL_WEEK_STATS, filters={"season": str(season), "week": str(week)}, order="retrieved_at.desc,fingerprint.asc", limit=1)
    snap = real_data.row_to_snapshot(rows[0]) if rows and not err else None
    if not err:
        _STATS_CACHE[(season, week)] = (now.timestamp(), snap, store.b)
    return snap


def provisional_points(snap: GameSnapshot, state: GameState, cal: real_clock.WeekCalendar | None, week: WeekSnapshot | None) -> dict[str, float]:
    """Points for every player whose NFL game is final and whose team's stats are loaded, under the league's scoring. A player of such a team with no
    line did not play: 0. Nothing is written anywhere, and the settle reads the stats again for itself."""

    if cal is None or week is None:
        return {}
    done = {str(t) for g in cal.games if g.get("status") == "final" for t in (g["home_team"], g["away_team"])} - set(cal.postponed_teams)
    loaded = {t for t in done if real_clock.team_has_lines(week, t)}
    scoring = real_scoring(snap.settings)
    out: dict[str, float] = {}
    for pid in snap.pids:
        team = team_of(state, snap, pid)
        line = week.lines.get(pid)
        if line is not None and (team in loaded or line.team in loaded):
            out[pid] = round(float(score_stats(line.stats, scoring, position=snap.players[pid].pos, points_allowed=line.points_allowed).total), 2)
        elif team in loaded:
            out[pid] = 0.0
    return out


def week_state(snap: GameSnapshot, state: GameState, league: Mapping[str, Any], cal: real_clock.WeekCalendar | None, now: datetime,
               claims: Mapping[str, Any] | None = None) -> dict[str, Any]:
    """The open week in plain words: where it is, when claims run and the week settles, and why it is still waiting if it is."""

    W = state.week
    out: dict[str, Any] = {"week": W, "attribution": ATTRIBUTION, "points_note": POINTS_NOTE, "live_scores": False, "season": int(league["real_season"])}
    if cal is None or cal.first_kickoff is None:
        return {**out, "phase": "schedule_pending", "text": f"The schedule for week {W} is not loaded yet.", "short": f"Week {W} schedule is not out yet.", "waiting": [real_clock.explain("no_schedule")]}
    games = [g for g in cal.games if g not in cal.postponed and g.get("status") != "cancelled"]
    unfinished = [g for g in games if g.get("status") != "final"]
    if now < cal.first_kickoff:
        phase, short = "before_kickoff", f"Week {W} starts {real_clock.eastern_text(cal.first_kickoff)}. Players lock at their own kickoff."
        text = f"Week {W} starts on {real_clock.eastern_text(cal.first_kickoff)}. Each player locks when his own game kicks off."
    elif cal.last_kickoff is not None and (now < cal.last_kickoff or (unfinished and now < cal.last_kickoff + timedelta(hours=4))):
        phase, short = "games", f"Week {W} games are on. Points show after each game."
        text = f"Week {W} games are being played. Points appear after each game is final, not during it."
    elif cal.settle_at is not None and now < cal.settle_at:
        phase, short = "waiting_for_settle", f"Week {W} games are done. Points are not final yet."
        text = f"All of week {W}'s games are over. Points are provisional until it settles on {real_clock.eastern_text(cal.settle_at)}."
    else:
        phase, short = "settling", f"Week {W} is closing."
        text = f"Week {W} is settling. It closes as soon as every game and every stat line is in."
    waiting: list[str] = []
    reason = str(league.get("real_phase") or "")
    if reason.startswith("waiting:") and cal.settle_at is not None and now >= cal.settle_at:
        what = reason.split(":", 1)[1]
        if what:
            waiting.append(real_clock.explain(what))
    return {**out, "phase": phase, "text": text, "short": short, "first_kickoff_at": iso(cal.first_kickoff), "last_kickoff_at": iso(cal.last_kickoff) if cal.last_kickoff else None,
            "settles_at": iso(cal.settle_at) if cal.settle_at else None, "waiting": waiting, **{k: v for k, v in (claims or {}).items() if k.startswith("claims_run")},
            "free_pickups": bool((claims or {}).get("free_pickups")), "byes": list(cal.byes)}


def context(store: LeagueStore, league: Mapping[str, Any], snap: GameSnapshot, state: GameState, tid: str, now: datetime) -> RealCtx:
    """Everything one member's real-league answers read, in three reads of the league database (the week's games, today's teams for the member's own
    players, and the stored stats). A read that fails leaves its part out: the answer is then "not known yet", never a guess."""

    W = max(state.week, 1)
    live = state.status in ("in_season", "playoffs")
    season = int(league["real_season"])
    cal = None
    try:
        rows = real_locks.week_rows(store, season, W) if live else []
        cal = real_clock.week_calendar(rows, season, W) if rows else None
        locks = real_locks.load(store, league, W, now, state=state, pids=list(state.rosters.get(tid, ()))) if live else real_locks.Locks(W, frozenset(), {})
    except SimStoreError:
        locks = real_locks.Locks(W, frozenset(), {})
    try:
        stats = _stats_snapshot(store, season, W, now) if live and cal is not None else None
    except SimStoreError:
        stats = None
    points = provisional_points(snap, state, cal, stats) if live else {}
    claims = claims_note(store, league, state) if live else {}
    return RealCtx(W, now, cal, locks, points, week_state(snap, state, league, cal, now, claims) if live else {}, str(league.get("real_phase") or ""), live, season)


def _is_player(d: Mapping[str, Any], snap: GameSnapshot, loose: bool = False) -> bool:
    """A player row of the solo shapes (``kind: "player"``), or, for the trade centre's shorter rows, any dict with a pool id, a name and a position."""

    return (loose or d.get("kind") == "player") and d.get("id") in snap.players and "pos" in d and "name" in d


def _nfl_status(state: GameState, pid: str) -> str:
    if state.real_teams.get(pid) == "":
        return "Cut"
    return {"Out": "Out", "Doubtful": "Doubtful", "Reserve": "Injured reserve"}.get(state.real_out.get(pid, ""), "Active")


def mark_player(row: dict[str, Any], snap: GameSnapshot, state: GameState, ctx: RealCtx) -> None:
    """Take the simulated numbers off one player row and put his real week on it."""

    for key in SCORE_NUMBERS:
        row.pop(key, None)
    for key in ("grade", "grade_range", "grade_uncertain", "attributes"):
        row.pop(key, None)
    row.update(NO_PHOTO)  # initials and our own helmets only: no photo of a player from another provider
    if row.get("pos") == "DEF":
        row["age"] = None  # a team defense has no age (the pool gives it a placeholder)
    pid = row["id"]
    row["nfl_status"] = _nfl_status(state, pid)
    if not ctx.open:
        return
    row["kickoff_at"] = ctx.locks.kickoff_of(snap, pid)
    row["locked"] = ctx.locks.player_locked(snap, pid)
    team = team_of(state, snap, pid)
    row["bye"] = bool(ctx.cal is not None and team in ctx.cal.byes)
    row["on_waivers"] = pid in state.waived  # released since the last weekly run: claims only, a free pickup is refused (``on_waivers``)
    row["points_state"] = PROVISIONAL if pid in ctx.points else NOT_PLAYED
    row["points"] = ctx.points.get(pid)


def _label_teams(node: Any, ai: Callable[[str], bool]) -> None:
    """Every team row under the names this member may see, with AI teams labelled "AI GM" (no invented manager names or personalities)."""

    if isinstance(node, dict):
        tid = node.get("team_id")
        if isinstance(tid, str) and ("persona" in node or "persona_id" in node or "owner" in node and isinstance(node["owner"], str)):
            robot = ai(tid)
            if isinstance(node.get("owner"), str):
                node["owner"] = AI_LABEL if robot else "Manager"
            if "persona" in node:
                node["persona"] = {"id": "ai_gm" if robot else "manager", "label": AI_LABEL if robot else "Manager", "blurb": AI_BLURB if robot else ""}
            if "persona_id" in node:
                node["persona_id"] = "ai_gm" if robot else "manager"
            node["ai"] = robot
        for v in node.values():
            _label_teams(v, ai)
    elif isinstance(node, list):
        for v in node:
            _label_teams(v, ai)


def _walk(node: Any, snap: GameSnapshot, state: GameState, ctx: RealCtx, loose: bool = False) -> None:
    if isinstance(node, dict):
        if _is_player(node, snap, loose):
            mark_player(node, snap, state, ctx)
        for k in MODEL_NUMBERS:
            if k in node:
                node[k] = None
        for k in MODEL_LISTS:
            if k in node:
                node[k] = []
        for v in node.values():
            _walk(v, snap, state, ctx, loose)
    elif isinstance(node, list):
        for v in node:
            _walk(v, snap, state, ctx, loose)


HOT_DELTA = 4.0  # points over (or under) his own season average to call last week hot (or cold)
INJURY_NOTE = {"Out": "Listed out this week.", "Doubtful": "Listed doubtful this week.", "Injured reserve": "On injured reserve."}


def season_trends(hot_cold: Mapping[str, Any], raw: GameState, mine: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """Hot and cold in a real league: last week against the player's OWN season average before that week (there is no projection to compare with).
    ``mine`` is a row for each player on the viewer's roster. A player with one game has no average yet, so he is left out. ``avg`` is that earlier
    average and ``basis`` says what the swing is measured from. The wire rows the simulated list kept are re-measured the same way."""

    def trend(row: Mapping[str, Any]) -> dict[str, Any] | None:
        pid = row["player"]["id"] if "player" in row else row["id"]
        games = raw.games_played(pid)
        last = raw.last_points(pid)
        if len(games) < 2 or last is None:
            return None
        prior = (sum(games) - last) / (len(games) - 1)
        return {"player": row.get("player", row), "last_week": round(last, 1), "delta": round(last - prior, 1), "avg": round(prior, 1), "basis": "season_average"}

    rows = [t for t in (trend(r) for r in mine) if t]
    hot = sorted((t for t in rows if t["delta"] >= HOT_DELTA), key=lambda t: (-t["delta"], t["player"]["id"]))[:3]
    cold = sorted((t for t in rows if t["delta"] <= -HOT_DELTA), key=lambda t: (t["delta"], t["player"]["id"]))[:3]
    wire = [t for t in (trend(r) for r in hot_cold.get("wire") or []) if t and t["last_week"] >= 10.0 and t["delta"] > 0]
    wire.sort(key=lambda t: (-t["delta"], t["player"]["id"]))
    return {"hot": hot, "cold": cold, "wire": wire[:3]}


def real_capabilities(caps: Mapping[str, Any], state: GameState) -> dict[str, Any]:
    """What a screen reads to know this is a real league: no projections or grades, no live scores, people-only trades, no chat or AI trades, the NFL calendar."""

    out = dict(caps)
    out.update({"kind": "league", "real": True, "calendar": "nfl", "projections": False, "grades": False, "live_scores": False, "ai_trades": False,
                "chat": None, "week_hours": None, "next_game_at": None, "commands_close_at": None, "closed": state.status not in ("in_season", "playoffs"),
                "lineup_locks": "player", "pickups": switch_on(state, "free_pickups"), "attribution": ATTRIBUTION, "ai_label": AI_LABEL})
    return out


def decorate(out: dict[str, Any], *, kind: str, seen: Any, ctx: RealCtx) -> dict[str, Any]:
    """A copy of one solo-shaped answer for a real league (``kind`` is the route: home, lineup, players, player, team, league, rosters, recap, result,
    wrapped, game). The input is never changed: answers are shared between requests."""

    import copy

    from modules.sim import game_view as gv

    snap, state = seen.snap, seen.state
    body = copy.deepcopy(out)
    seats = state.seats

    def ai(t: str) -> bool:
        return (seats.get(t) or {}).get("mode") != "human"

    _walk(body, snap, state, ctx, loose=kind == "trades")
    _label_teams(body, ai)
    if kind == "game" and isinstance(body.get("capabilities"), dict) and ctx.open:
        body["capabilities"]["real_week"] = dict(ctx.state_text)  # the week banner reads the week from the capabilities it already has
    if isinstance(body.get("game"), dict):
        body["game"]["seed"] = None  # the simulation seed: a real league has none (every route that carries the game)
    if kind in ("rosters", "team"):  # roster strength by position, needs and surpluses are ranked by the model's values: a real league shows the roster itself
        for t in (body.get("teams") or []) if kind == "rosters" else [body]:
            if isinstance(t, dict):
                for k in ("positions", "strengths", "needs", "surplus"):
                    if k in t:
                        t[k] = []
    if kind == "trades" and ctx.open:  # another person's roster on the trade page: who starts is his secret until each player's game has started
        for side in [body.get("partner")] + list(body.get("partners") or []):
            if isinstance(side, dict) and side.get("team_id") not in (None, seen.tid):
                for row in (side.get("roster") or {}).get("players", []) if isinstance(side.get("roster"), dict) else side.get("roster") or []:
                    if isinstance(row, dict) and row.get("starting"):
                        row["starting"] = bool(row.get("locked"))
    if kind == "wrapped" and isinstance(body.get("wrapped"), dict):
        deck = body["wrapped"]
        # cards that compare a player or the season with the simulated model (projection, draft position, expected wins, grades) do not exist here
        deck["cards"] = [c for c in deck.get("cards") or [] if not (isinstance(c, dict) and c.get("id") in WRAPPED_MODEL_CARDS)]
        for c in deck["cards"]:
            if isinstance(c, dict) and c.get("sub") in WRAPPED_MODEL_SUBS:
                c["sub"] = None
        deck["season_label"] = f"{ctx.season} season"
    if kind == "result" and isinstance(body.get("result"), dict):
        res = body["result"]
        if isinstance(res.get("review"), dict):
            res["review"]["awards"] = [a for a in res["review"].get("awards") or [] if not (isinstance(a, dict) and a.get("key") in REVIEW_MODEL_AWARDS)]
        if isinstance(res.get("draft"), dict):
            res["draft"] = {k: v for k, v in res["draft"].items() if k not in ("best_pick", "worst_pick")}
    if kind == "player":
        body["ros"] = None  # the rest-of-season outlook is the model's projection
    if kind == "home" and isinstance(body.get("checklist"), list):
        body["checklist"] = [c for c in body["checklist"] if not (isinstance(c, dict) and c.get("id") == "waivers")]  # that item ranks free agents by the model
    if kind == "home" and isinstance(body.get("hot_cold"), dict):
        ev = Evaluator(snap, seen.raw)
        owners = seen.raw.owner_map()
        mine = []
        for pid in seen.raw.rosters[seen.tid]:
            if len(seen.raw.games_played(pid)) >= 2:
                row = gv.player_row(snap, seen.raw, ev, pid, owners, week=ctx.week)
                _walk(row, snap, state, ctx)
                mine.append({"player": row})
        body["hot_cold"] = season_trends(body["hot_cold"], seen.raw, mine)
    if kind == "home" and ctx.open:
        # the injury report is the lineup's own source: the NFL's public list (state.real_out), never the simulated injuries
        ev = Evaluator(snap, seen.raw)
        owners = seen.raw.owner_map()
        started = {pid for _, pid in seen.raw.lineups[seen.tid] if pid}
        hurt = []
        for pid in seen.raw.rosters[seen.tid]:
            label = _nfl_status(seen.raw, pid)
            if label in INJURY_NOTE:
                row = gv.player_row(snap, seen.raw, ev, pid, owners, week=ctx.week)
                _walk(row, snap, state, ctx)
                hurt.append({"player": row, "out_weeks": 0, "starting": pid in started, "note": INJURY_NOTE[label]})
        hurt.sort(key=lambda r: (not r["starting"], r["player"]["id"]))
        body["injuries"] = hurt
    if kind in ("game", "result") and isinstance(body.get("game"), dict):
        if isinstance(body["game"].get("rules"), dict):
            body["game"]["rules"] = {**body["game"]["rules"], "eligible": False, "pending": [], "scheduled": []}
    if kind == "home" and isinstance(body.get("matchup"), dict) and ctx.open:
        m = body["matchup"]
        opp = (m.get("opponent") or {}).get("team_id")
        if opp and opp in seen.raw.lineups and not m.get("bye"):
            ev = Evaluator(snap, seen.raw)
            owners = seen.raw.owner_map()
            theirs = seen.raw.lineups[opp]
            for i, row in enumerate(m.get("rows") or []):
                pid = theirs[i][1] if i < len(theirs) and theirs[i][0] == row.get("slot") else None
                shown = bool(pid) and pid in snap.players and ctx.locks.player_locked(snap, pid)
                row["opp"] = None
                row["opp_hidden"] = bool(pid) and not shown
                if shown:
                    row["opp"] = gv.player_row(snap, seen.raw, ev, pid, owners, week=ctx.week)
                    _walk(row["opp"], snap, state, ctx)
    if kind == "team" and ctx.open and isinstance(body.get("team"), dict):
        other = body["team"].get("team_id")
        if other != seen.tid and other in seen.raw.lineups:
            ev = Evaluator(snap, seen.raw)
            owners = seen.raw.owner_map()
            rows = []
            for slot, pid in seen.raw.lineups[other]:
                shown = bool(pid) and pid in snap.players and ctx.locks.player_locked(snap, pid)
                row = gv.player_row(snap, seen.raw, ev, pid, owners, week=ctx.week) if shown else None
                if row is not None:
                    _walk(row, snap, state, ctx)
                rows.append({"slot": slot, "player": row, "hidden": bool(pid) and not shown})
            body["lineup"] = rows
    if ctx.open:
        body["real_week"] = dict(ctx.state_text)
        body["bye_warnings"] = bye_warnings(snap, state, seen.tid) if kind in ("home", "lineup") else body.get("bye_warnings")
    body["attribution"] = ATTRIBUTION
    return body


__all__ = ["ENV_FLAG", "RealCtx", "context", "decorate", "week_state", "provisional_points", "real_enabled", "real_scoring", "unsupported_scoring", "real_league_snapshot", "week_outcomes", "settle_real_week", "open_real_week", "explain", "claims_note", "bye_warnings",
           "run_real_tick", "RealWeekNotReady", "PLAYED", "BYE", "NO_LINE", "CANCELLED", "POSTPONED"]
