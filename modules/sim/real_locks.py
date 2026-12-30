"""Per-player locks in a real league: a player is locked from his own NFL team's kickoff, judged on the server from the schedule rows.

* A lineup change is refused when a player leaving OR entering a slot is locked. A player whose game has not started stays movable until
  his own kickoff, all the way through Monday night. Dropping or trading a locked player is refused until the week settles.
* The schedule row is the only truth: a moved game moves its lock, a cancelled game unlocks its players, a game with no kickoff time is
  "not started" (never guessed). Only the kickoff time decides: a row's status is never read as "started".
* The automatic lineup (AI GMs, people who are away, empty slots) is decided when the week opens and looked at again only in the
  ``WINDOW_MINUTES`` before a kickoff, from public numbers (the pool, byes), moving only players who are not locked. Nothing at settle
  time puts a player in: a slot that is empty at the lock stays empty. No code here reads a stat line.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Mapping, Sequence

from modules.sim import real_clock
from modules.sim.game_eval import Evaluator
from modules.sim.game_state import Emitter, GameState
from modules.sim.game_store import GameConflict
from modules.sim.game_types import GameError, GameSnapshot, slot_positions
from modules.sim.league_store import LEAGUES, NFL_GAMES, LeagueStore
from modules.sim.store import SimStoreError

WINDOW_MINUTES = 10  # the automatic lineup is looked at again in this long before each kickoff
MAX_RETRIES = 3
SCHEDULE_DOWN = "The NFL schedule is not available right now, so lineups cannot change. Try again in a minute."
NFL_CALENDAR = "A real league follows the NFL calendar, so this tool does not apply."
TOOLS_THAT_APPLY = ("rename", "remove_member", "hand_to_ai", "invite_back", "open_seat", "close_seat", "transfer")
TOOLS_THAT_DO_NOT = ("pause", "resume", "extend", "week_length", "game_time")


def is_real(league: Mapping[str, Any] | None) -> bool:
    return bool(league) and league.get("real_season") is not None


@dataclass(frozen=True)
class Locks:
    """Which NFL teams are locked at ``now`` and when each kicks off. ``kickoffs`` has an entry (maybe None) for every team with a live game."""

    week: int
    started: frozenset[str]
    kickoffs: Mapping[str, str | None]

    @classmethod
    def from_games(cls, games: Sequence[Mapping[str, Any]], week: int, now: datetime) -> "Locks":
        started: set[str] = set()
        kicks: dict[str, str | None] = {}
        for g in games:
            if int(g["week"]) != week or g.get("status") == "cancelled":
                continue  # a cancelled game: its players are not in any game, so nothing locks them
            at = real_clock.parse_utc(g.get("kickoff_at"))
            began = at is not None and now >= at  # at the instant of kickoff the game has started; no kickoff time means it has not
            for team in (str(g["home_team"]), str(g["away_team"])):
                kicks[team] = g.get("kickoff_at") or None
                if began:
                    started.add(team)
        return cls(week, frozenset(started), dict(sorted(kicks.items())))

    def team_locked(self, team: str) -> bool:
        return team in self.started

    def player_locked(self, snap: GameSnapshot, pid: str) -> bool:
        p = snap.players.get(pid)
        return p is not None and p.nfl_team in self.started

    def kickoff_of(self, snap: GameSnapshot, pid: str) -> str | None:
        p = snap.players.get(pid)
        return self.kickoffs.get(p.nfl_team) if p is not None else None


def week_rows(store: LeagueStore, season: int, week: int) -> list[dict[str, Any]]:
    rows, err = store.b.select(NFL_GAMES, filters={"season": str(season), "week": str(week)})
    if err:
        raise SimStoreError(err)
    return rows


def load(store: LeagueStore, league: Mapping[str, Any], week: int, now: datetime) -> Locks:
    """The locks at ``now`` from the schedule table (one read, however many players are asked about)."""

    return Locks.from_games(week_rows(store, int(league["real_season"]), week), week, now)


# ------------------------------------------------------------------ commands


def _names(snap: GameSnapshot, pids: Sequence[str]) -> str:
    return ", ".join(f"{snap.players[p].name} ({snap.players[p].nfl_team})" for p in pids)


def locked_error(snap: GameSnapshot, pids: Sequence[str], what: str) -> GameError:
    many = len(pids) > 1
    return GameError("player_locked", f"{what} {_names(snap, pids)} {'have' if many else 'has'} a game that already started this week. "
                     f"Players lock when their own game kicks off, and stay locked until the week settles.", players=list(pids))


def lineup_moves(state: GameState, tid: str, slots: Any) -> list[str]:
    """Every player who leaves or enters a slot if ``slots`` replaced the current lineup (malformed input is left for the real check to refuse)."""

    if not isinstance(slots, list) or len(slots) != len(state.lineups[tid]):
        return []
    moved: list[str] = []
    for have, row in zip(state.lineups[tid], slots):  # slot names repeat (two RB slots), so rows are matched by position
        if not isinstance(row, (list, tuple)) or len(row) != 2:
            return []
        old, new = have[1], (str(row[1]) if row[1] else None)
        if old != new:
            moved += [p for p in (old, new) if p]
    return list(dict.fromkeys(moved))


def check_command(kind: str, locks: Locks, snap: GameSnapshot, state: GameState, tid: str, body: Mapping[str, Any]) -> None:
    """Raise ``GameError('player_locked')`` when this member command would move a player whose game has started."""

    if kind == "lineup":
        pids = lineup_moves(state, tid, body.get("slots"))
        what = "Your lineup was not changed:"
    elif kind == "cut":
        pids = [str(body.get("player") or "")]
        what = "You cannot drop a player whose game has started:"
    elif kind == "trade_offer":
        pids = [str(p) for p in (body.get("give") or []) if isinstance(p, str)] + [str(p) for p in (body.get("get") or []) if isinstance(p, str)]
        what = "That trade cannot go through:"
    else:
        return
    bad = [p for p in pids if locks.player_locked(snap, p)]
    if bad:
        raise locked_error(snap, bad, what)


def trade_locked(store: LeagueStore, league: Mapping[str, Any], snap: GameSnapshot, state: GameState, pids: Sequence[str], now: datetime) -> list[str]:
    """The players among ``pids`` whose game has started this week (empty for a league that is not real)."""

    if not is_real(league) or not pids:
        return []
    locks = load(store, league, state.week, now)
    return [p for p in dict.fromkeys(pids) if locks.player_locked(snap, p)]


# --------------------------------------------------------------- the league answer


def annotate(out: dict[str, Any], locks: Locks, snap: GameSnapshot) -> dict[str, Any]:
    """Add ``kickoff_at`` and ``locked`` to every player in a lineup answer (slots, bench, claims and drop candidates), from one set of locks."""

    def mark(p: Any) -> None:
        if isinstance(p, dict) and p.get("id") in snap.players:
            p["kickoff_at"] = locks.kickoff_of(snap, p["id"])
            p["locked"] = locks.player_locked(snap, p["id"])

    for s in out.get("slots") or []:
        mark(s.get("player"))
    for p in out.get("bench") or []:
        mark(p)
    for c in out.get("claims") or []:
        mark(c.get("add"))
        mark(c.get("drop"))
    for p in out.get("drop_candidates") or []:
        mark(p)
    out["lock_rule"] = "Each player locks when his own NFL game kicks off and stays locked until the week settles."
    return out


# --------------------------------------------------------- the automatic lineup


def refresh_lineups(em: Emitter, snap: GameSnapshot, state: GameState, locks: Locks, week: int) -> list[str]:
    """Fill what is empty, and swap out a starter who cannot play (bye, out), using only players who are not locked, with the public numbers
    the AI already uses. A lineup a person set by hand keeps every player in it: only an empty slot is filled. Returns the teams changed."""

    ev = Evaluator(snap, state)
    changed: list[str] = []
    for tid in sorted(snap.tids):
        seat = state.seats.get(tid)
        by_hand = bool(seat and seat["mode"] == "human" and seat["manual_week"] == week)
        lineup = [list(r) for r in state.lineups[tid]]
        used = {pid for _, pid in lineup if pid}
        edited = False
        for row in lineup:
            slot, pid = row
            if pid is not None and (by_hand or locks.player_locked(snap, pid) or ev.status(pid, week) == "healthy"):
                continue
            cands = sorted((p for p in state.rosters[tid]
                            if p not in used and snap.players[p].pos in slot_positions(slot) and ev.status(p, week) == "healthy"
                            and not locks.player_locked(snap, p)), key=lambda p: (-ev.ros_mean(p), p))
            if cands:
                if pid is not None:
                    used.discard(pid)
                row[1] = cands[0]
                used.add(cands[0])
                edited = True
        if edited:
            em.emit(week, "engine", "lineup_set", team=tid, slots=lineup, auto=True)
            changed.append(tid)
    return changed


def in_window(games: Sequence[Mapping[str, Any]], week: int, now: datetime) -> bool:
    """True in the ``WINDOW_MINUTES`` before any kickoff of the week."""

    for g in games:
        at = real_clock.parse_utc(g.get("kickoff_at"))
        if int(g["week"]) == week and g.get("status") != "cancelled" and at is not None and at - timedelta(minutes=WINDOW_MINUTES) <= now < at:
            return True
    return False


def recheck_league(store: LeagueStore, league: Mapping[str, Any], now: datetime, source: Any) -> list[str]:
    """Look at one real league's automatic lineups if ``now`` is right before a kickoff. Returns the teams changed."""

    from modules.sim import league_core as core  # late: it reads this module

    season, week = int(league["real_season"]), int(league.get("current_week") or 0)
    games = [g for g in source.games(season) if int(g["week"]) == week]
    if not games or not in_window(games, week, now):
        return []
    lid = str(league["id"])
    snap = core.get_snapshot(store, lid)
    locks = Locks.from_games(games, week, now)
    for _ in range(MAX_RETRIES):
        state = store.load_state(lid, snap)
        if state.week != week or state.status not in ("in_season", "playoffs"):
            return []
        em = Emitter(state, snap)
        changed = refresh_lineups(em, snap, state, locks, week)
        if not em.events:
            return []
        try:
            store.append_events(lid, em.events)
        except GameConflict:  # a command landed first: look again from the fresh log
            continue
        return changed
    return []


def recheck_pass(store: LeagueStore, now: datetime, source: Any) -> dict[str, Any]:
    """The timer's step: every playing real league gets its pre-kickoff look. A failure in one never stops the others."""

    rows, err = store.b.select(LEAGUES, filters={"status": "playing"})
    if err:
        raise SimStoreError(err)
    out: dict[str, Any] = {"changed": {}, "errors": []}
    for league in rows:
        if not is_real(league):
            continue
        try:
            done = recheck_league(store, league, now, source)
        except Exception as exc:  # noqa: BLE001 - the next minute looks again
            out["errors"].append({"league": str(league["id"]), "error": type(exc).__name__})
            continue
        if done:
            out["changed"][str(league["id"])] = done
    return out


__all__ = ["WINDOW_MINUTES", "NFL_CALENDAR", "TOOLS_THAT_APPLY", "TOOLS_THAT_DO_NOT", "Locks", "is_real", "load", "week_rows", "check_command", "trade_locked",
           "locked_error", "lineup_moves", "annotate", "refresh_lineups", "in_window", "recheck_league", "recheck_pass"]
