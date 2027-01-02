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

from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Mapping, Sequence

from modules.sim import real_clock, real_pool
from modules.sim.real_data import PublicInfo, public_from_rows
from modules.sim.game_eval import Evaluator
from modules.sim.game_state import Emitter, GameState, best_lineup_for, managed_tids
from modules.sim.game_store import GameConflict
from modules.sim.game_types import GameError, GamePlayer, GameSnapshot, slot_positions
from modules.sim.league_store import LEAGUES, NFL_GAMES, NFL_ROSTERS, LeagueStore
from modules.sim.store import SimStoreError

WINDOW_MINUTES = 10  # the automatic lineup is looked at again in this long before each kickoff
MAX_RETRIES = 3
SCHEDULE_DOWN = "The NFL schedule is not available right now, so lineups cannot change. Try again in a minute."
NFL_CALENDAR = "A real league follows the NFL calendar, so this tool does not apply."
TOOLS_THAT_APPLY = ("rename", "remove_member", "hand_to_ai", "invite_back", "open_seat", "close_seat", "transfer", "rules")
TOOLS_THAT_DO_NOT = ("pause", "resume", "extend", "week_length", "game_time")


def is_real(league: Mapping[str, Any] | None) -> bool:
    return bool(league) and league.get("real_season") is not None


@dataclass(frozen=True)
class Locks:
    """Which NFL teams are locked at ``now`` and when each kicks off. ``kickoffs`` has an entry (maybe None) for every team with a live game.

    A player who changed teams is locked when EITHER team he is judged by has kicked off: the team he had when the week opened (``opened_team``,
    from the log) or the team he is on now (``now_team``). A player in neither map is judged by the snapshot's team."""

    week: int
    started: frozenset[str]
    kickoffs: Mapping[str, str | None]
    now_team: Mapping[str, str] = field(default_factory=dict)
    opened_team: Mapping[str, str] = field(default_factory=dict)

    @classmethod
    def from_games(cls, games: Sequence[Mapping[str, Any]], week: int, now: datetime, now_team: Mapping[str, str] | None = None,
                   opened_team: Mapping[str, str] | None = None) -> "Locks":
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
        return cls(week, frozenset(started), dict(sorted(kicks.items())), dict(now_team or {}), dict(opened_team or {}))

    def team_locked(self, team: str) -> bool:
        return team in self.started

    def teams_of(self, snap: GameSnapshot, pid: str) -> tuple[str, str]:
        """(team he had when the week opened, team he is on now)."""

        p = snap.players.get(pid)
        base = p.nfl_team if p is not None else ""
        now = self.now_team[pid] if pid in self.now_team else base  # a player the NFL cut has an empty team now: he is not judged by the team he left
        return self.opened_team.get(pid) or base, now

    def player_locked(self, snap: GameSnapshot, pid: str) -> bool:
        return snap.players.get(pid) is not None and any(t in self.started for t in self.teams_of(snap, pid))

    def kickoff_of(self, snap: GameSnapshot, pid: str) -> str | None:
        """The kickoff of the game he is in now (the lock flag also counts the team he had when the week opened)."""

        return self.kickoffs.get(self.teams_of(snap, pid)[1] or "") if snap.players.get(pid) is not None else None


def current_teams(store: LeagueStore, season: int, pids: Sequence[str]) -> dict[str, str] | None:
    """Who is on which team right now, from the newest ``nfl_rosters`` rows: ONE read for the whole list. None when it cannot be read."""

    ids = sorted({p for p in pids if p and not p.startswith("DEF:")})
    if not ids:
        return {}
    out: dict[str, str] = {}
    for i in range(0, len(ids), 150):  # a long list is read in a few pieces, never one read per player
        rows, err = store.b.select(NFL_ROSTERS, filters={"season": str(season), "gsis_id": "in.(" + ",".join(ids[i:i + 150]) + ")"})
        if err:
            return None
        out.update(public_from_rows(rows, []).teams)
    return out


def week_rows(store: LeagueStore, season: int, week: int) -> list[dict[str, Any]]:
    rows, err = store.b.select(NFL_GAMES, filters={"season": str(season), "week": str(week)})
    if err:
        raise SimStoreError(err)
    return rows


def load(store: LeagueStore, league: Mapping[str, Any], week: int, now: datetime, *, state: GameState | None = None, pids: Sequence[str] = ()) -> Locks:
    """The locks at ``now``: one read of the schedule and, for ``pids``, one read of today's teams. With the league's ``state`` a player is judged by the
    team he had when the week opened and the team he is on now; if the roster cannot be read, by the last team the log knows."""

    rows = week_rows(store, int(league["real_season"]), week)
    if state is None:
        return Locks.from_games(rows, week, now)
    fresh = current_teams(store, int(league["real_season"]), pids) or {}  # unreadable: fall back to the last known team (the log's)
    return Locks.from_games(rows, week, now, {**state.real_teams, **fresh}, state.real_opened)


# ------------------------------------------------------------------ commands


def _names(snap: GameSnapshot, pids: Sequence[str], locks: "Locks | None" = None) -> str:
    """The players by name, with the NFL team each is on now when ``locks`` knows it (the snapshot's team can be an old one, so it is never shown)."""

    return ", ".join(snap.players[p].name + (f" ({locks.teams_of(snap, p)[1]})" if locks is not None else "") for p in pids)


def locked_error(snap: GameSnapshot, pids: Sequence[str], what: str, locks: "Locks | None" = None) -> GameError:
    many = len(pids) > 1
    return GameError("player_locked", f"{what} {_names(snap, pids, locks)} {'have' if many else 'has'} a game that already started this week. "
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


def command_pids(kind: str, state: GameState, tid: str, body: Mapping[str, Any]) -> list[str]:
    """The players a member command would touch (what ``check_command`` judges)."""

    if kind == "lineup":
        return lineup_moves(state, tid, body.get("slots"))
    if kind == "cut":
        return [str(body.get("player") or "")]
    if kind == "trade_offer":
        return [str(p) for p in [*(body.get("give") or []), *(body.get("get") or [])] if isinstance(p, str)]
    if kind == "pickup":
        return [str(p) for p in (body.get("add"), body.get("drop")) if p]
    return []


def check_command(kind: str, locks: Locks, snap: GameSnapshot, state: GameState, tid: str, body: Mapping[str, Any]) -> None:
    """Raise ``GameError('player_locked')`` when this member command would move a player whose game has started."""

    if kind == "lineup":
        pids = lineup_moves(state, tid, body.get("slots"))
        what = "Your lineup was not changed:"
    elif kind == "cut":
        pids = [str(body.get("player") or "")]
        what = "You cannot drop a player whose game has started:"
    elif kind == "pickup":
        added = [str(body["add"])] if body.get("add") else []
        if any(locks.player_locked(snap, p) for p in added):  # his game started: he is on waivers until the next weekly run, whoever dropped him or not
            raise GameError("on_waivers", f"{_names(snap, added, locks)} already played this week, so he is on waivers until the next run and can only be claimed.", players=added)
        pids = [str(body["drop"])] if body.get("drop") else []
        what = "You cannot drop a player whose game has started:"
    elif kind == "trade_offer":
        pids = [str(p) for p in (body.get("give") or []) if isinstance(p, str)] + [str(p) for p in (body.get("get") or []) if isinstance(p, str)]
        what = "That trade cannot go through:"
    else:
        return
    bad = [p for p in pids if locks.player_locked(snap, p)]
    if bad:
        raise locked_error(snap, bad, what, locks)


def trade_locked(store: LeagueStore, league: Mapping[str, Any], snap: GameSnapshot, state: GameState, pids: Sequence[str], now: datetime) -> list[str]:
    """The players among ``pids`` whose game has started this week (empty for a league that is not real)."""

    if not is_real(league) or not pids:
        return []
    locks = load(store, league, state.week, now, state=state, pids=list(pids))
    return [p for p in dict.fromkeys(pids) if locks.player_locked(snap, p)]


REPLACEMENT_SHARE = 0.2  # a player who signed after the pool froze is ranked like the 20th percentile of his position in the pool until he has a record here


def outside_pool(snap: GameSnapshot, public: PublicInfo) -> list[str]:
    """The pool-eligible players on an NFL roster whom the frozen pool does not hold (the pool is capped per position, so many are there on day one)."""

    return sorted(pid for pid, r in public.rows.items() if pid not in snap.players and str(r.get("position") or "") in real_pool.POSITIONS)


def new_players(snap: GameSnapshot, state: GameState, public: PublicInfo | None, season: int) -> dict[str, dict[str, Any]]:
    """Players who entered an NFL roster (active, reserve or inactive) after the first roster the league read, and whom the pool does not have: the
    rows they enter the league with. Nothing about them is known but the roster row, so they are valued at the replacement level of their position
    (never by hype, a draft slot or a result). The first roster read is the baseline: everybody on it is the league's starting universe, not a signing."""

    if public is None or not public.ok or season < 1:
        return {}
    seen = set(state.real_seen or ())
    by_pos: dict[str, list[GamePlayer]] = {}
    for p in snap.players.values():
        by_pos.setdefault(p.pos, []).append(p)
    out: dict[str, dict[str, Any]] = {}
    for pid, r in sorted(public.rows.items()):
        pos = str(r.get("position") or "")
        if pid in snap.players or pid in seen or pos not in real_pool.POSITIONS or not str(r.get("name") or "").strip() or pos not in by_pos:
            continue
        pool = sorted(by_pos[pos], key=lambda p: (p.mean, p.pid))
        base = pool[min(len(pool) - 1, int(len(pool) * REPLACEMENT_SHARE))]
        out[pid] = {"name": str(r["name"]), "pos": pos, "nfl_team": str(r["team"]), "age": real_pool._age(str(r.get("birth_date") or ""), season),
                    "market": base.market, "mean": base.mean, "sd": base.sd, "injury_weeks": 0,
                    "extra": {"years_exp": 0, "is_rookie": False, "expected": base.mean, "signed": 1}}  # numbers only, as every pool row keeps them
    return out


def announce(em: Emitter, snap: GameSnapshot, state: GameState, public: PublicInfo | None, games: Sequence[Mapping[str, Any]] | None, now: datetime | None,
             week: int) -> set[str]:
    """Write what is public at a week opening into the log (``real_teams``) and return the players whose game of ``week`` had already started.

    The log carries every fact an engine decision uses (today's teams, the injury list, who was locked), so a replay never looks anything up.
    Unreadable rosters (``public.ok`` False): the teams the log already has stay."""

    teams = {**state.real_teams, **{p: t for p, t in (public.teams if public is not None and public.ok else {}).items() if p in snap.players}}
    teams = {p: t for p, t in teams.items() if p in state.real_teams or t != snap.players[p].nfl_team}  # only the players whose team moved
    locks = Locks.from_games(list(games or ()), week, now, teams, teams) if games and now is not None else None
    locked = {p for p in snap.players if locks is not None and locks.player_locked(snap, p)}
    baseline = public is not None and public.ok and bool(public.rows) and state.real_seen is None  # an empty roster file says nothing: it is not the first read
    outside = outside_pool(snap, public) if baseline and public is not None else []
    # the first roster read with players outside the pool: they are the starting universe, nobody on it is a signing
    signed = {} if baseline else new_players(snap, state, public, int(games[0]["season"]) if games else 0)
    locked |= {p for p, r in signed.items() if locks is not None and r["nfl_team"] in locks.started}
    payload: dict[str, Any] = {"now": teams, "opened": True, "locked": sorted(locked), **({"signed": signed} if signed else {}),
                                **({"seen": outside} if baseline else {})}
    if public is not None and public.ok and (public.out or state.real_out):  # an empty list changes nothing, so it is not written (a file source and a table source then write the same log)
        payload["out"] = {p: v for p, v in public.out.items() if p in snap.players}
    em.emit(week, "engine", "real_teams", **payload)
    return locked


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
    the AI already uses. A lineup a person set by hand keeps every player in it; with "Best lineup every week" on, an empty slot is filled, with it off nothing is touched. Returns the teams changed."""

    ev = Evaluator(snap, state)
    changed: list[str] = []
    people = managed_tids(snap, state)
    for tid in sorted(snap.tids):
        seat = state.seats.get(tid)
        # a lineup a person set for the week keeps every player in it; so does the last lineup of a person who set none when "Best lineup every week" is off
        by_hand = bool(seat and seat["mode"] == "human" and seat["manual_week"] == week) or (tid in people and not best_lineup_for(state, tid))
        lineup = [list(r) for r in state.lineups[tid]]
        used = {pid for _, pid in lineup if pid}
        edited = False
        for row in lineup:
            slot, pid = row
            if by_hand and tid in people and not best_lineup_for(state, tid):  # nothing is done for a person unless the commissioner turned "Best lineup every week" on: an empty slot stays empty
                continue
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


def recheck_league(store: LeagueStore, league: Mapping[str, Any], now: datetime, games: Sequence[Mapping[str, Any]], public: PublicInfo | None) -> list[str]:
    """Look at one real league's automatic lineups; ``games`` is this week's schedule (read once for the pass) and the caller has checked that
    ``now`` is right before a kickoff. ``public`` is today's teams and injury list (read once for the pass). Returns the teams changed."""

    from modules.sim import league_core as core  # late: it reads this module

    week = int(league.get("current_week") or 0)
    lid = str(league["id"])
    snap = core.get_snapshot(store, lid)
    for _ in range(MAX_RETRIES):
        state = store.load_state(lid, snap)
        if state.week != week or state.status not in ("in_season", "playoffs"):
            return []
        em = Emitter(state, snap)
        if public is not None and public.ok:  # what is public now goes into the log first, so the decision below replays
            teams = {p: t for p, t in public.teams.items() if p in snap.players and t != (state.real_teams.get(p) or snap.players[p].nfl_team)}
            out = {p: v for p, v in public.out.items() if p in snap.players}
            if teams or out != state.real_out:
                em.emit(week, "engine", "real_teams", now=teams, out=out)
        locks = Locks.from_games(games, week, now, state.real_teams, state.real_opened)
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
    """The timer's step: every playing real league gets its pre-kickoff look, but only in the ``WINDOW_MINUTES`` before a kickoff. The season's
    schedule is read once per pass (per season), the rosters and injury list once and only when some league is in its window; outside the windows a
    league costs no read at all. A failure in one never stops the others."""

    rows, err = store.b.select(LEAGUES, filters={"status": "playing"})
    if err:
        raise SimStoreError(err)
    out: dict[str, Any] = {"changed": {}, "errors": []}
    schedule: dict[int, list[Mapping[str, Any]]] = {}
    public: dict[tuple[int, int], PublicInfo | None] = {}  # one injury list per NFL week: a league that settles late can be a week behind
    for league in rows:
        if not is_real(league):
            continue
        try:
            season, week = int(league["real_season"]), int(league.get("current_week") or 0)
            if season not in schedule:
                schedule[season] = source.games(season)
            games = [g for g in schedule[season] if int(g["week"]) == week]
            if not games or not in_window(games, week, now):
                continue
            if (season, week) not in public:
                try:
                    info = getattr(source, "public_info", None)
                    public[season, week] = info(season, week) if info else None
                except Exception:  # noqa: BLE001 - unreadable: the log's last known teams stay
                    public[season, week] = PublicInfo({}, {}, ok=False)
            done = recheck_league(store, league, now, games, public[season, week])
        except Exception as exc:  # noqa: BLE001 - the next minute looks again
            out["errors"].append({"league": str(league["id"]), "error": type(exc).__name__})
            continue
        if done:
            out["changed"][str(league["id"])] = done
    return out


__all__ = ["WINDOW_MINUTES", "NFL_CALENDAR", "TOOLS_THAT_APPLY", "TOOLS_THAT_DO_NOT", "Locks", "is_real", "load", "week_rows", "check_command", "trade_locked",
           "locked_error", "lineup_moves", "annotate", "refresh_lineups", "in_window", "recheck_league", "recheck_pass", "announce", "command_pids", "current_teams", "PublicInfo"]
