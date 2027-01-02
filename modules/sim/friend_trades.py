"""Trades between two people in a private Sim friend league (``/v1/sim/leagues/{id}/trades*``). Behind SIM_FRIEND_SHARED_ENABLED and
``docs/supabase_sim_trades.sql`` (never run anywhere yet: until it is, every trade route answers ``not_available`` and the league plays as before).

Where the pieces live, and why
------------------------------
* A TRADE THAT HAPPENED is an event in the league log (the ``trade`` event the engine already folds, plus one ``cut`` event per named drop),
  written with the same seq-gated append and retry as every other command. So replay gives the same digest, a week that is being played at
  the same moment sees the trade fully or not at all (the loser of the seq gate reads the log again), and the fold's own rules (a player
  leaves one roster and joins the other, lineups lose the players who left) mean nobody can be on two teams.
* A PROPOSAL (an open offer, a declined or cancelled one, an accepted one waiting for the commissioner) lives in ONE TABLE, ``sim_league_trades``,
  not in the log. Reasons: (1) privacy by construction: the log is replayed into state that every member's page is built from, a table
  that only the service role reads can show an open offer to exactly its two people and nobody else; (2) an offer that was never accepted is
  not a fact about the league, so it must not be in the digest or in the checkpoint, and a cancelled offer must not cost log growth;
  (3) an offer needs fields that change (status, review times) and the log is insert-only; (4) account deletion is one set-null on two
  columns. The price is that the table and the log are two stores, so a trade is two phases: a conditional update of the row from ``open`` (or
  ``review``) to ``applying`` (the claim: two accepts, a decline and an accept, an approve and a veto cannot both win), then the log append,
  then ``applying`` to ``accepted``. A crash between the steps is healed by reading the log (the trade event carries the row's id as its key),
  never by guessing: ``settle`` finishes a claim whose trade is in the log and gives a stale claim whose trade is not back to where it was.
* The two parties and their seats are re-read at every step. An offer is only alive while BOTH seats are still held by the same two people
  (leave, removed, handed to an AI GM, the commissioner passing on and a deleted account all end it), so no seat change needs a hook:
  ``settle`` closes what stopped being true, and every route and the timer call it first.

Lifecycle: ``open`` -> ``accepted`` | ``declined`` (a counter is a decline that points at a new offer) | ``cancelled`` | ``expired`` | ``void``
(the deal stopped being possible); with the commissioner's review on: ``open`` -> ``review`` -> ``accepted`` | ``vetoed`` | ``void``.

Time is games, never the wall clock, except one thing: an offer expires when the second game after it has been played (``state.week`` has
moved two weeks on), at the trade deadline, or when the season ends. A paused league plays no game, so nothing expires while it is paused.
A trade waiting for review goes through by itself 24 hours after both agreed (a pause stops that clock: the pause time is added back), or
when the next game is played (the timer approves it in the same write as the week), whichever comes first.

Roster rules are checked again at accept time against the log as it is then: both seats, every player still on that roster, the game
cutoff, the deadline, roster limits and one kicker / defense per team, players locked in another waiting trade. A side that would end with
too many players, or two kickers or defenses, must NAME who it drops (the offerer when offering, the recipient when accepting); nobody is
ever dropped silently, so ``enforce_roster_cap`` is deliberately not used here.
"""

from __future__ import annotations

import logging
import uuid
import weakref
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Mapping, Sequence

from modules.sim import draft_slots
from modules.sim import friend_clock as clock
from modules.sim import friend_league as fl
from modules.sim import friend_rules
from modules.sim import league_core as core
from modules.sim import real_clock, real_locks
from modules.sim.game_eval import USER_PARAMS, Evaluator
from modules.sim.game_ai import check_untouchable
from modules.sim.game_state import Emitter, GameState, untouchable
from modules.sim.game_store import GameConflict
from modules.sim.game_types import SINGLETON_POSITIONS, GameError, GameSnapshot
from modules.sim.league_store import CHANGES, EPOCH, EVENT_PAGE, GONE, TRADES, LeagueStore, iso, parse_time
from modules.sim.lobby import reply
from modules.sim.store import CONFLICT, SimStoreError
from modules.sim.types import is_pick_id

EVENT_TRIES = 6
OPEN, REVIEW, APPLYING = "open", "review", "applying"
LIVE = (OPEN, REVIEW, APPLYING)
DONE = ("accepted", "declined", "cancelled", "expired", "vetoed", "void")

MAX_OPEN_PER_PERSON = 6  # open offers one person has out at once
MAX_OPEN_PER_PAIR = 2  # open offers between the same two teams (either direction)
MAX_OFFERS_PER_WEEK = 10  # offers one person may make in one game week, whatever happened to them (nobody probes the fairness read by spamming)
MAX_ASSETS = 4  # players on one side of an offer
MAX_DROPS = 4
EXPIRES_AFTER_GAMES = 2  # an offer dies when the second game after it has been played
REVIEW_HOURS = 24
STALE_CLAIM_SECONDS = 120
TRIES = 4
FAIR_EVEN = 0.12  # share of the bigger side's market value: below it a deal reads "about even"
FAIR_LEAN = 0.30  # below it "leans toward", above it "clearly favors"

MESSAGES = {
    "league_not_found": "That league was not found.",
    "friend_leagues_unavailable": "Friends leagues are not available.",
    "not_available": "Trades between people are not open yet.",
    "people_trades_not_available": "Trades between people are only in friend leagues.",
    "league_not_playing": "Trades open once the season has started.",
    "league_complete": "The season is over.",
    "week_mismatch": "The week changed since you looked. Check the new week and try again.",
    "week_locked": "The next game is about to run. Trades are closed until it has been played.",
    "wrong_phase": "Finish the draft first.",
    "trades_closed": "Trading is closed.",
    "trade_deadline_passed": "The trade deadline has passed.",
    "same_team": "Pick another team to trade with.",
    "partner_not_a_person": "That team is run by an AI GM. Offer it a deal from the trade desk instead.",
    "partner_not_found": "That team is not in this league.",
    "players_moved": "Those players have moved, so the offer is off.",
    "untouchable": "A player in this offer was marked Untouchable, so the offer is off.",
    "already_in_trade": "One of those players is already in a trade that is waiting for the commissioner.",
    "singleton_limit": "A team keeps one kicker and one defense. This trade would leave a team with two.",
    "roster_full": "That trade would put a roster over the limit. Name who is dropped.",
    "too_many_drops": "That names more drops than the trade needs.",
    "drops_invalid": "Pick players to drop from that roster, each one once.",
    "too_many_assets": f"A trade can have at most {MAX_ASSETS} players on a side.",
    "offer_cap_person": f"You can have at most {MAX_OPEN_PER_PERSON} open offers at once. Cancel one first.",
    "offer_cap_pair": f"You and that team can have at most {MAX_OPEN_PER_PAIR} open offers between you.",
    "offers_per_week": f"You can make at most {MAX_OFFERS_PER_WEEK} offers in one game week.",
    "offer_not_found": "That offer was not found.",
    "offer_closed": "That offer is no longer open.",
    "not_recipient": "Only the team the offer was made to can answer it.",
    "not_offerer": "Only the team that made the offer can cancel it.",
    "not_host": "Only the commissioner can do that.",
    "own_trade": "A commissioner's own trade is not reviewed, so there is nothing to approve or veto.",
    "seat_changed": "One of the managers left or changed, so the offer is off.",
    "expired": "That offer ran out.",
    "busy": "A game is being played right now. Try again in a minute.",
    "player_locked": "A player in that trade has a game that already started this week, so he cannot be traded until the week settles.",
    "not_in_review": "That trade is not waiting for the commissioner. It goes through when the week settles.",
    "trade_held": "A player in that trade has a game that already started this week. The trade waits and goes through when the next week opens.",
    "schedule_unavailable": real_locks.SCHEDULE_DOWN,
    "commissioner_unavailable": "Commissioner tools are not set up yet.",
    "ai_trades_not_available": "Trades with AI teams are not open in real NFL leagues yet.",
    "partner_trade_limit": "That team has made all the trades it will this season.",
    "duplicate_offer": "You already made that offer this week.",
    "draft_not_started": "Trades open when the draft starts.",
    "pick_on_clock": draft_slots.ON_CLOCK,
    "picks_locked": draft_slots.USED,
    "draft_roster": "That trade would leave a team unable to fill its roster.",
}


def closed(row: Mapping[str, Any]) -> dict[str, Any]:
    """The answer for an offer that is not open any more: what it is now and why, in words."""

    why = str(row.get("closed_reason") or "")
    return say("offer_closed", status=row["status"], closed_reason=why or None, message=MESSAGES.get(why) or MESSAGES["offer_closed"])


def say(reason: str = "", **extra: Any) -> dict[str, Any]:
    return reply(reason, **{**({"message": MESSAGES[reason]} if reason in MESSAGES else {}), **extra})


# ------------------------------------------------------------------ availability


_READY_AT: set[str] = set()  # databases (by address) where the table was seen to exist: a table that exists keeps existing
_READY_HERE: "weakref.WeakSet[Any]" = weakref.WeakSet()  # the same for a backend with no address (a test one)


def _known_ready(backend: Any) -> bool:
    base = getattr(backend, "base", None)
    return base in _READY_AT if isinstance(base, str) else backend in _READY_HERE


def _remember_ready(backend: Any) -> None:
    base = getattr(backend, "base", None)
    if isinstance(base, str):
        _READY_AT.add(base)
        return
    try:
        _READY_HERE.add(backend)
    except TypeError:  # a backend that cannot be weakly held is simply asked each time
        pass


def table_ready(leagues: LeagueStore) -> bool:
    """True when the trades table exists. Without it every trade route answers ``not_available`` and nothing else changes. A table seen to exist
    is remembered for the process; a missing one is asked again every time, so creating it needs no restart."""

    if _known_ready(leagues.b):
        return True
    try:
        leagues._rows(TRADES, limit=1)
    except SimStoreError:
        return False
    _remember_ready(leagues.b)
    return True


def rules_of(league: Mapping[str, Any]) -> dict[str, Any]:
    return friend_rules.stored(league)


def phase_closed(snap: GameSnapshot, state: GameState, rules: Mapping[str, Any]) -> str | None:
    """Why trades between people are closed right now, or None. Open from the first week through the deadline week, or through the last
    regular season week when the commissioner chose no deadline; never in the playoffs."""

    if state.status == "drafting":
        if not snap.settings.dtrade_v or state.room is None:
            return "wrong_phase"
        return None if state.room["state"] in ("live", "paused") else "draft_not_started" if state.room["state"] == "scheduled" else "wrong_phase"
    if state.status != "in_season":
        return "trades_closed"
    deadline = rules["trade_deadline"]
    if deadline != friend_rules.NO_DEADLINE and state.week > int(deadline):
        return "trade_deadline_passed"
    return None


def draft_trades(league: Mapping[str, Any]) -> bool:
    """A league whose live draft lets people trade (a new random league: ``dtrade_v``) and that is still drafting. Its ``next_due_at`` is the draft timer's wake-up,
    not a game, so the five-minute cutoff does not apply to it."""

    return league.get("status") == "open" and bool((league.get("settings") or {}).get("dtrade_v"))


def in_cutoff(league: Mapping[str, Any], now: datetime) -> bool:
    """The five minutes before a game. A paused league has no next game, so it is never in one."""

    if draft_trades(league):
        return False
    return bool(league.get("next_due_at")) and now >= parse_time(league["next_due_at"]) - clock.core_cutoff()


# ---------------------------------------------------------------------- context


@dataclass
class Ctx:
    leagues: LeagueStore
    league: Mapping[str, Any]
    members: list[dict[str, Any]]
    snap: GameSnapshot
    rules: dict[str, Any]
    by_user: dict[str, dict[str, Any]] = field(default_factory=dict)
    by_tid: dict[str, dict[str, Any]] = field(default_factory=dict)

    @property
    def lid(self) -> str:
        return str(self.league["id"])

    @property
    def host(self) -> str:
        return str(self.league.get("host_user_id") or "")

    def name(self, tid: str) -> str:
        return str(self.snap.team(tid).name)

    def held_by(self, tid: str) -> dict[str, Any] | None:
        return self.by_tid.get(str(tid))


def load_ctx(leagues: LeagueStore, league: Mapping[str, Any]) -> Ctx:
    lid = str(league["id"])
    members = leagues.members([lid])[lid]
    active = [m for m in members if m.get("status", "active") not in GONE]
    return Ctx(leagues, league, members, core.get_snapshot(leagues, lid), rules_of(league),
               {str(m["user_id"]): m for m in active}, {str(m["tid"]): m for m in active if m.get("tid")})


def gate(leagues: LeagueStore, league_id: str, user_id: str, *, playing: bool = True) -> tuple[Ctx | None, dict[str, Any] | None, dict[str, Any] | None]:
    """(context, my seat, None) for an active member of a friend league whose trades are on, or (None, None, the reply). A stranger and a person
    who left get ``league_not_found``, the same as for an id that does not exist."""

    league = leagues.get(league_id)
    me = leagues.member(league_id, user_id) if league is not None else None
    if league is None or me is None:
        return None, None, say("league_not_found")
    if league.get("variant") != "private":
        return None, None, say("people_trades_not_available")
    if not table_ready(leagues) or not clock.available(league):
        return None, None, say("not_available")
    if playing:
        if league["status"] == "complete":
            return None, None, say("league_complete")
        if (league["status"] != "playing" and not draft_trades(league)) or not me.get("tid"):
            return None, None, say("league_not_playing")
    return load_ctx(leagues, league), me, None


# --------------------------------------------------------------------- the table


def rows_of(leagues: LeagueStore, lid: str, *, statuses: Sequence[str] | None = None, user: str = "", to_user: str = "", newest: int = 0) -> list[dict[str, Any]]:
    """Rows of one league, oldest first (``user`` made the offer, ``to_user`` got it). ``newest`` reads that many from the end, newest first:
    finished offers pile up all season, so a page asks for the ones it shows and never for the whole history."""

    filters: dict[str, str] = {"league_id": lid}
    if statuses:
        filters["status"] = f"in.({','.join(statuses)})"
    if user:
        filters["from_user"] = user
    if to_user:
        filters["to_user"] = to_user
    return leagues._rows(TRADES, filters=filters, order="created_at.desc,id.desc" if newest else "created_at.asc", limit=newest or EVENT_PAGE)


def row_of(leagues: LeagueStore, lid: str, trade_id: str) -> dict[str, Any] | None:
    try:
        if str(uuid.UUID(trade_id)) != trade_id.lower():
            return None
    except ValueError:
        return None
    found = leagues._rows(TRADES, filters={"id": trade_id.lower(), "league_id": lid}, limit=1)
    return found[0] if found else None


def _set(leagues: LeagueStore, trade_id: str, where: Mapping[str, str], values: Mapping[str, Any]) -> bool:
    """One conditional update. True when this call changed the row (the caller won), False when the row no longer looked like ``where``."""

    rows, err = leagues.b.update(TRADES, filters={"id": trade_id, **where}, values=dict(values))
    if err:
        raise SimStoreError(err)
    return bool(rows)


def _others_locked(rows: Sequence[Mapping[str, Any]], skip: str) -> set[str]:
    """Players in an accepted trade that waits for the commissioner (or is being written to the log right now): they cannot be in another trade."""

    return {str(p) for r in rows if r["status"] in (REVIEW, APPLYING) and r["id"] != skip for p in [*r["give"], *r["get"]]}


# ----------------------------------------------------------------- the rules (pure)


AI_MARK = "ai:"  # a row with an AI team on one side says so in ``created_command`` (a person's command id never starts with it: ids are letters, digits, - and _)


def ai_side(row: Mapping[str, Any]) -> str | None:
    """``"to"`` for an offer a person made to an AI team, ``"from"`` for an offer (or a counter) an AI team made to a person, else None. A person's
    side with no account (a deleted one) is NOT an AI team: only the mark says so, so such a row still ends as ``seat_changed``."""

    if not str(row.get("created_command") or "").startswith(AI_MARK):
        return None
    out, back = row.get("from_user"), row.get("to_user")
    return "to" if out and not back else "from" if back and not out else None


def seats_ok(ctx: Ctx, row: Mapping[str, Any]) -> bool:
    ai = ai_side(row)
    a, b = ctx.by_user.get(str(row.get("from_user") or "")), ctx.by_user.get(str(row.get("to_user") or ""))
    a_ok = ctx.held_by(str(row["from_tid"])) is None if ai == "from" else bool(a and str(a.get("tid")) == str(row["from_tid"]))
    b_ok = ctx.held_by(str(row["to_tid"])) is None if ai == "to" else bool(b and str(b.get("tid")) == str(row["to_tid"]))  # an AI team is a seat nobody holds
    return a_ok and b_ok


def _holds(state: GameState, tid: str, pids: Sequence[Any]) -> bool:
    """Every asset is the team's now: a player on its squads, a pick in ``pick_owner`` (a pick that was used is gone from it)."""

    held = set(state.holdings(tid))
    return all((state.pick_owner.get(str(p)) == tid) if is_pick_id(str(p)) else str(p) in held for p in pids)


def players_ok(state: GameState, row: Mapping[str, Any]) -> bool:
    held_a, held_b = set(state.holdings(str(row["from_tid"]))), set(state.holdings(str(row["to_tid"])))
    return (_holds(state, str(row["from_tid"]), row["give"]) and _holds(state, str(row["to_tid"]), row["get"])
            and all(p in held_a or p in row["get"] for p in (row.get("from_drops") or []))  # a drop may be a player who arrives in the same trade
            and all(p in held_b or p in row["give"] for p in (row.get("to_drops") or [])))


def invalid_reason(ctx: Ctx, row: Mapping[str, Any], state: GameState, *, expiry: bool) -> tuple[str, str] | None:
    """(final status, reason) when the row can never be applied any more, else None. ``expiry`` is for an open offer: the clock of games, the
    deadline and the end of the season; an accepted trade that waits for review is not expired by them (the deal was struck in time)."""

    if not seats_ok(ctx, row):
        return "void", "seat_changed"
    if not players_ok(state, row):
        return "void", "players_moved"
    if state.status == "drafting" and any(draft_slots.refusal(ctx.snap, state, str(p)) for p in (*row["give"], *row["get"])):
        return "void", "players_moved"  # a pick that is on the clock cannot be in a deal (it is about to be used), so the offer ends with it
    if expiry and any(untouchable(state, str(row["from_tid"]), str(p)) for p in row["give"]) or expiry and any(untouchable(state, str(row["to_tid"]), str(p)) for p in row["get"]):
        return "void", "untouchable"  # marked after the offer was made (a deal already accepted and waiting for review is not stopped by it)
    if expiry:
        if state.status == "complete" or state.week >= int(row["expires_week"]):
            return "expired", "expired"
        closed = phase_closed(ctx.snap, state, ctx.rules)
        if closed:
            return "expired", closed
    return None


@dataclass
class Plan:
    from_drops: list[str]
    to_drops: list[str]


def needs(snap: GameSnapshot, state: GameState, tid: str, leaving: Sequence[str], arriving: Sequence[str]) -> dict[str, Any]:
    """What a side must name as drops: the active roster after the trade (everything that arrives lands on it) against the limit (a roster
    already over a soft limit may not grow, nor shrink below what it is), and one kicker / defense per team."""

    S = snap.settings
    leaving = [p for p in leaving if not is_pick_id(p)]  # a pick never takes a roster spot
    arriving = [p for p in arriving if not is_pick_id(p)]
    gone = set(leaving)
    kept = [p for p in state.rosters[tid] if p not in gone]
    after = kept + list(arriving)
    now = len(state.rosters[tid])
    allowed = max(S.roster_limit, now) if S.soft_limit else S.roster_limit
    over = max(0, len(after) - allowed)
    surplus: dict[str, int] = {}
    for pos in SINGLETON_POSITIONS:  # a roster that already holds a second one (the wire gave it) is not blocked by a deal that does not add to it
        before = sum(1 for p in state.rosters[tid] if snap.players[p].pos == pos)
        count = sum(1 for p in after if snap.players[p].pos == pos)
        if count > max(1, before):
            surplus[pos] = count - max(1, before)
    return {"after": after, "over": over, "surplus": surplus, "required": max(over, sum(surplus.values()))}


def _noun(pos: str) -> str:
    return {"K": "kicker", "DEF": "defense"}.get(pos, pos)


def check_drops(ctx: Ctx, state: GameState, tid: str, leaving: Sequence[str], arriving: Sequence[str], drops: Sequence[str]) -> None:
    """Raises ``GameError`` unless ``drops`` is exactly what this side must drop for the trade to fit its roster."""

    snap = ctx.snap
    arriving = [p for p in arriving if not is_pick_id(p)]
    need = needs(snap, state, tid, leaving, arriving)
    team = ctx.name(tid)
    if not snap.settings.pos_rules and need["surplus"] and any(snap.players[p].pos in need["surplus"] for p in arriving):
        raise GameError("singleton_limit", f"{team} would end up with two {_noun(next(iter(need['surplus'])))}s and a team keeps one.", team_id=tid)
    pool = set(need["after"])
    if any(untouchable(state, tid, d) for d in drops):
        raise GameError("untouchable_own", "Take Untouchable off first.", team_id=tid)
    if len(set(drops)) != len(drops) or any(d not in pool for d in drops):
        raise GameError("drops_invalid", "Pick players to drop from that roster, each one once.", team_id=tid)
    short = need["required"] - len(drops)
    missing_pos = [pos for pos, n in need["surplus"].items() if sum(1 for d in drops if snap.players[d].pos == pos) < n]
    if short > 0 or missing_pos:
        why = (f"{team} would have two {_noun(missing_pos[0])}s, and a team keeps one." if missing_pos else
               f"{team} would be over the roster limit by {need['over']}.")
        raise GameError("roster_full", f"{why} Name {need['required']} {'player' if need['required'] == 1 else 'players'} to drop.", team_id=tid,
                        need_drops=need["required"], over_by=need["over"], must_drop_positions=sorted(need["surplus"]))
    if len(drops) > need["required"]:
        raise GameError("too_many_drops", f"{team} only needs to drop {need['required']}.", team_id=tid, need_drops=need["required"])


def make_plan(ctx: Ctx, state: GameState, row: Mapping[str, Any], to_drops: Sequence[str], others_locked: set[str]) -> Plan:
    """Everything the log can say no to, against the state as it is NOW. Raises ``GameError`` with a reason a page can show."""

    give, get = [str(p) for p in row["give"]], [str(p) for p in row["get"]]
    if any(p in others_locked for p in (*give, *get)):
        raise GameError("already_in_trade", MESSAGES["already_in_trade"])
    a, b = str(row["from_tid"]), str(row["to_tid"])
    from_drops = [str(p) for p in row.get("from_drops") or []]
    to_drops = [str(p) for p in to_drops]
    ai = ai_side(row)
    if ai:  # an AI team names its own drops from the roster as it is NOW (the lowest value it would cut), so a deal never fails on a stale choice
        from modules.sim import friend_ai_trades as fai  # late: it reads this module

        if ai == "from":
            from_drops = fai.ai_drops(ctx.snap, state, a, give, get)
        else:
            to_drops = fai.ai_drops(ctx.snap, state, b, get, give)
    bad = draft_slots.offer_problem(ctx.snap, state, a, b, give, get)  # a draft under way: both sides must still fill a legal roster
    if bad:
        raise GameError(bad[1], MESSAGES["draft_roster"] + " " + bad[2].replace("a team", ctx.name(bad[0])), team_id=bad[0])
    check_drops(ctx, state, a, give, get, from_drops)
    check_drops(ctx, state, b, get, give, to_drops)
    return Plan(from_drops, to_drops)


def fair_read(snap: GameSnapshot, state: GameState, row: Mapping[str, Any]) -> dict[str, Any]:
    """A neutral, factual read of the deal in the league's own market values (``USER_PARAMS``, the same neutral lens the AI GMs hold their
    trades to). Only a direction in three coarse steps is ever stored or shown, never a number, and never a person's name: the sim already
    shows the direction of a trade (``counter_delta.user_net_change``) and its letter grades, but no rating. It is a read, not a rule."""

    ev = Evaluator(snap, state)
    sent = sum(ev.worth(USER_PARAMS, str(p)) for p in row["give"])
    got = sum(ev.worth(USER_PARAMS, str(p)) for p in row["get"])
    top = max(sent, got, 1e-6)
    gap = (got - sent) / top  # positive: the offering team receives more
    size = abs(gap)
    if size < FAIR_EVEN:
        return {"read": "even", "favors_tid": None}
    return {"read": "leans" if size < FAIR_LEAN else "lopsided", "favors_tid": str(row["from_tid"] if gap > 0 else row["to_tid"])}


def fair_text(read: Mapping[str, Any], name: Mapping[str, str]) -> str:
    """The read in plain words; ``name`` maps a team id to what this reader sees it called."""

    if not read or read.get("read") == "even":
        return "By the league's market values this trade looks about even."
    team = name.get(str(read.get("favors_tid")), "one team")
    return (f"By the league's market values this trade leans toward {team}." if read["read"] == "leans"
            else f"By the league's market values this trade clearly favors {team}.")


# ------------------------------------------------------------------ the change log


def _plist(snap: GameSnapshot, pids: Sequence[str]) -> str:
    def one(p: str) -> str:
        if is_pick_id(p):
            _, _, rnd, orig = p.split(":", 3)
            return f"the round {rnd} pick of {snap.team(orig).name}"
        return f"{snap.players[p].name} ({snap.players[p].pos}, {snap.players[p].nfl_team})"

    parts = [one(p) for p in pids]
    return parts[0] if len(parts) == 1 else ", ".join(parts[:-1]) + " and " + parts[-1]


def _read_words(read: Mapping[str, Any], row: Mapping[str, Any]) -> str:
    if not read or read.get("read") == "even":
        return " Market read: about even."
    slot = "a" if str(read.get("favors_tid")) == str(row["from_tid"]) else "b"
    return f" Market read: {'leans toward' if read['read'] == 'leans' else 'clearly favors'} {{team_{slot}}}."


def _deal(ctx: Ctx, row: Mapping[str, Any]) -> str:
    drops = ""
    for slot, key in (("a", "from_drops"), ("b", "to_drops")):
        if row.get(key):
            drops += f" {{team_{slot}}} dropped {_plist(ctx.snap, row[key])}."
    return f"{{team_a}} sent {_plist(ctx.snap, row['give'])} and {{team_b}} sent {_plist(ctx.snap, row['get'])}.{drops}"


def log_once(ctx: Ctx, kind: str, row: Mapping[str, Any], actor: str | None, summary: str, now: datetime) -> None:
    """One change-log line per (kind, trade): a retry after a crash finds the line it already wrote. A table that is missing never stops a trade."""

    try:
        seen = ctx.leagues._rows(CHANGES, filters={"league_id": ctx.lid}, order="seq.desc", limit=200)
        if any(r["kind"] == kind and (r.get("payload") or {}).get("trade_id") == str(row["id"]) for r in seen):
            return
        fl.append_change(ctx.leagues, ctx.lid, kind, actor, {
            "summary": summary, "trade_id": str(row["id"]), "tid_a": str(row["from_tid"]), "tid_b": str(row["to_tid"]),
            "team_name_a": ctx.name(str(row["from_tid"])), "team_name_b": ctx.name(str(row["to_tid"]))}, now)
    except SimStoreError:
        pass


HOW_TEXT = {
    "draft": " The draft was under way, so the commissioner did not review this trade.",
    "commissioner_own": " The commissioner is one of the two managers, so nobody reviewed this trade.",
    "none": "",
}


def _line_done(ctx: Ctx, row: Mapping[str, Any], how: str, read: Mapping[str, Any]) -> tuple[str, str]:
    deal = _deal(ctx, row) + _read_words(read, row)
    if how == "approved":
        return "trade_approved", "The commissioner approved the trade between {team_a} and {team_b}. " + deal
    if how == "auto":
        return "trade_auto_approved", "The trade between {team_a} and {team_b} went through on its own, because the commissioner did not answer in time. " + deal
    return "trade_accepted", "{team_a} and {team_b} made a trade. " + deal + HOW_TEXT.get(how, "")


# ------------------------------------------------------------- applying a trade


def _away(state: GameState, tid: str) -> bool:
    """True while the log has not seen this person do anything this week (or an AI GM runs the team)."""

    seat = state.seats.get(tid)
    return seat is not None and (seat["mode"] == "autopilot" or seat["active_week"] != state.week)


def mark_here(ctx: Ctx, tid: str, now: datetime) -> None:
    """The person on this seat just used a trade command: they are here, so the AI GM gives the team back, exactly as for every other command
    (``league_core.run_command``). Without it an AI GM could drop or trade the very player the person had just offered. Gated on the log's next
    number like every write. Not in the cutoff before a game, when the log is closed to people. Safe to repeat."""

    if in_cutoff(ctx.league, now):
        return
    for _ in range(EVENT_TRIES):
        state = ctx.leagues.load_state(ctx.lid, ctx.snap)
        if state.status in ("complete", "offseason") or not _away(state, tid):
            return
        em = Emitter(state, ctx.snap)
        em.emit(state.week, tid, "seat_set", tid=tid, mode="human")
        try:
            ctx.leagues.append_events(ctx.lid, em.events)
            return
        except GameConflict:
            continue


def emit_trade(em: Emitter, state: GameState, row: Mapping[str, Any], plan: Plan, actor: str, *, seat: str | None = None) -> None:
    """The events of an accepted trade, in one batch: (the accepting person is here), the swap, then every named drop. The swap is the
    engine's own ``trade`` event, keyed by the row's id so the log can say which row it was."""

    if seat is not None and _away(state, seat):
        em.emit(state.week, seat, "seat_set", tid=seat, mode="human")  # any command counts as being here, as in league_core.run_command
    em.emit(state.week, actor, "trade", team_a=str(row["from_tid"]), team_b=str(row["to_tid"]), give=[str(p) for p in row["give"]],
            get=[str(p) for p in row["get"]], key=f"p:{row['id']}", source="people")
    for tid, drops in ((str(row["from_tid"]), plan.from_drops), (str(row["to_tid"]), plan.to_drops)):
        for pid in drops:
            em.emit(state.week, actor, "cut", team=tid, pid=pid, reason="trade_drop")


def applied_in_log(ctx: Ctx, row: Mapping[str, Any]) -> bool:
    """True when the trade of this row is in the league log (checked from the log position the deal was struck at)."""

    key = f"p:{row['id']}"
    return any(e["type"] == "trade" and (e["payload"] or {}).get("key") == key for e in ctx.leagues.load_events(ctx.lid, int(row.get("accept_seq") or 0)))


def _finish(ctx: Ctx, row: Mapping[str, Any], how: str, state: GameState, now: datetime, actor: str | None) -> None:
    """The trade is in the log: close the row (once) and write the line (once). Safe to call again after a crash."""

    ctx.leagues.b.update(TRADES, filters={"id": str(row["id"]), "status": APPLYING},
                         values={"status": "accepted", "closed_at": iso(now), "review_result": how, "applying_at": None, "applying_by": None})
    fresh = row_of(ctx.leagues, ctx.lid, str(row["id"])) or row
    kind, text = _line_done(ctx, fresh, how, fresh.get("fair") or {})
    log_once(ctx, kind, fresh, actor, text, now)


def _close(ctx: Ctx, row: Mapping[str, Any], from_status: str, status: str, reason: str, now: datetime, *, command: str = "", line: bool = False) -> bool:
    won = _set(ctx.leagues, str(row["id"]), {"status": from_status},
               {"status": status, "closed_reason": reason, "closed_at": iso(now), "applying_at": None, "applying_by": None,
                **({"closed_command": command} if command else {})})
    if won and line:
        text = MESSAGES.get(reason, "the deal was no longer possible").rstrip(".").lower()
        log_once(ctx, "trade_fell_through", row, None, f"The trade between {{team_a}} and {{team_b}} did not happen: {text}.", now)
    return won


def apply_row(ctx: Ctx, row: dict[str, Any], *, from_status: str, how: str, now: datetime, actor_tid: str | None, actor_user: str | None,
              to_drops: Sequence[str] | None = None, command: str = "", seat: str | None = None, week: int | None = None) -> dict[str, Any]:
    """Write one trade to the log. ``from_status`` is the row's status to claim it from (``open`` for an accept, ``review`` for an approval).
    The whole thing retries on a lost seq gate against the log as it then is. Returns a reply."""

    lid, trade_id = ctx.lid, str(row["id"])
    claimed = False
    drops = [str(p) for p in (to_drops if to_drops is not None else row.get("to_drops") or [])]
    for _ in range(core.MAX_RETRIES):
        state = ctx.leagues.load_state(lid, ctx.snap)
        if week is not None and state.week != week:
            if claimed:
                _set(ctx.leagues, trade_id, {"status": APPLYING}, {"status": from_status, "applying_at": None, "applying_by": None})
            return say("week_mismatch", week=state.week)
        locked = lock_refusal(ctx, state, row, drops, now, hold=from_status != OPEN)  # real league: nobody who already played this week moves
        if locked is not None:
            if claimed:
                _set(ctx.leagues, trade_id, {"status": APPLYING}, {"status": from_status, "applying_at": None, "applying_by": None})
            if from_status != OPEN:
                log_once(ctx, "trade_held", row, None, "The trade between {team_a} and {team_b} is held until the next week opens. " + locked["message"], now)
            return locked
        live = rows_of(ctx.leagues, lid, statuses=LIVE)
        if from_status == OPEN:
            closed = phase_closed(ctx.snap, state, ctx.rules)
            if closed:
                if claimed:
                    _set(ctx.leagues, trade_id, {"status": APPLYING}, {"status": from_status, "applying_at": None, "applying_by": None})
                return say(closed)
        bad = invalid_reason(ctx, row, state, expiry=from_status == OPEN)
        if bad:
            _close(ctx, row, APPLYING if claimed else from_status, bad[0], bad[1], now, line=from_status == REVIEW)
            return say(bad[1] if bad[1] != "expired" else "offer_closed")
        try:
            plan = make_plan(ctx, state, row, drops, _others_locked(live, trade_id))
        except GameError as err:
            if claimed:
                _set(ctx.leagues, trade_id, {"status": APPLYING}, {"status": from_status, "applying_at": None, "applying_by": None})
            return reply(err.code, message=str(err), **err.detail)
        if not claimed:
            claim = {"status": APPLYING, "applying_from": from_status, "applying_at": iso(now), "applying_by": "request", "applying_how": how, "to_drops": drops,
                     "accept_seq": state.seq if from_status == OPEN else int(row.get("accept_seq") or state.seq)}
            if from_status == OPEN:
                claim |= {"accepted_at": iso(now), "closed_command": command}
            if not _set(ctx.leagues, trade_id, {"status": from_status}, claim):
                return _lost_claim(ctx, trade_id, command, how, now)
            claimed = True
            row = {**row, **claim}
        em = Emitter(state, ctx.snap)
        read = fair_read(ctx.snap, state, row)
        emit_trade(em, state, row, plan, actor_tid or "engine", seat=seat)
        if actor_tid:
            for ev in em.events:
                ev["actor"] = actor_tid
        try:
            ctx.leagues.append_events(lid, em.events, command_id=f"trade:{trade_id}")
        except GameConflict:
            if applied_in_log(ctx, row):  # an earlier try of this very trade (a crash, a double send) already wrote it
                break
            continue  # the log moved first (a command, a waiver, the weekly tick): check everything again against it
        row = {**row, "fair": read}
        _set(ctx.leagues, trade_id, {"status": APPLYING}, {"fair": read})
        break
    else:
        if claimed:
            _set(ctx.leagues, trade_id, {"status": APPLYING}, {"status": from_status, "applying_at": None, "applying_by": None})
        return say("busy")
    fresh_state = ctx.leagues.load_state(lid, ctx.snap)
    _finish(ctx, row, how, fresh_state, now, actor_user)
    return reply(week=fresh_state.week, trade_id=trade_id, status="accepted", duplicate=False)


def _lost_claim(ctx: Ctx, trade_id: str, command: str, how: str, now: datetime) -> dict[str, Any]:
    """Somebody else changed the row between our read and our claim. Our own earlier tap of the same command is a repeat; anything else is closed."""

    fresh = row_of(ctx.leagues, ctx.lid, trade_id)
    if fresh is not None and command and fresh.get("closed_command") == command and fresh["status"] in (REVIEW, APPLYING, "accepted"):
        return reply(trade_id=trade_id, status=fresh["status"], duplicate=True)
    return say("offer_closed", status=fresh["status"] if fresh else None)


# ----------------------------------------------------------------------- settle


def settle(ctx: Ctx, now: datetime, *, apply: bool) -> list[dict[str, Any]] | None:
    """Close what stopped being true and finish what a crash left half done. With ``apply`` also release the trades that wait for review and are
    due (24 hours, with the pause time added back), or whose party is the commissioner. Every route calls this first; the timer calls it too.

    Answers the live rows it read when it looked at every one and changed nothing (so a caller may use them instead of reading again), else None."""

    live = rows_of(ctx.leagues, ctx.lid, statuses=LIVE)
    if not live:
        return live
    untouched = True  # turns False on every path that can write
    state = ctx.leagues.load_state(ctx.lid, ctx.snap)
    for row in live:
        status = row["status"]
        if status == APPLYING:
            untouched = False
            row = _heal(ctx, row, state, now)
            if row is None:
                continue
            status = row["status"]  # a claim the timer lost is a waiting trade again, and due now
        if status == OPEN:
            bad = invalid_reason(ctx, row, state, expiry=True)
            if bad:
                untouched = False
                _close(ctx, row, OPEN, bad[0], bad[1], now)
            elif ai_side(row) == "to":
                untouched = False  # an offer to an AI team whose answer is due: the AI answers now (modules/sim/friend_ai_trades.py)
                try:
                    from modules.sim import friend_ai_trades as fai  # late: it reads this module

                    if fai.answer(ctx, row, now):
                        state = ctx.leagues.load_state(ctx.lid, ctx.snap)
                except (SimStoreError, GameConflict):
                    pass
                except Exception:  # noqa: BLE001 - a trade page must open even when one answer cannot be worked out; the next pass tries again
                    logging.getLogger(__name__).exception("AI trade answer failed league=%s trade=%s", ctx.lid, row.get("id"))
        elif status == REVIEW:
            bad = invalid_reason(ctx, row, state, expiry=False)
            if bad:
                untouched = False
                _close(ctx, row, REVIEW, bad[0], bad[1], now, line=True)
            elif apply:
                how = review_release(ctx, row, now)
                if how:
                    untouched = False
                    apply_row(ctx, row, from_status=REVIEW, how=how, now=now, actor_tid=None, actor_user=None)
    return live if untouched else None


def _heal(ctx: Ctx, row: dict[str, Any], state: GameState, now: datetime) -> dict[str, Any] | None:
    """Finish or give back a claim that nobody is working on. Returns the row as it is now when it is a waiting trade again (so the caller can
    release it), else None.

    A request's claim (an accept or an approval) is given back after a short while. The timer's claim is given back only when it is certain no
    timer owns it: the league's lease is free and is held here while the row changes, and the claim is older than a lease. That is a timer that lost
    the race for the week, or died: the week was written without this trade, and left alone it would be applied by the next week's timer, a full week
    after the screens said it would go through. It is made due now (its review time is this moment), so the same pass that gives it back releases it
    through the ordinary path: the commissioner can still veto it first, and it is checked against the log as it is."""

    if applied_in_log(ctx, row):
        _finish(ctx, row, str(row.get("applying_how") or ("auto" if row.get("applying_from") == REVIEW else "none")), state, now, None)
        return None
    claimed_at = parse_time(row["applying_at"]) if row.get("applying_at") else None
    if claimed_at is None:
        return None
    back = {"status": row.get("applying_from") or OPEN, "applying_at": None, "applying_by": None}
    if row.get("applying_by") == "request":
        if now - claimed_at > timedelta(seconds=STALE_CLAIM_SECONDS):
            _set(ctx.leagues, str(row["id"]), {"status": APPLYING}, back)
        return None
    if row.get("applying_by") != "tick" or row.get("applying_from") != REVIEW or now - claimed_at <= timedelta(seconds=2 * core.LEASE_SECONDS):
        return None
    held = str(ctx.league.get("locked_until") or EPOCH)
    mine = now + timedelta(seconds=core.LEASE_SECONDS)
    if parse_time(held) > now or not ctx.leagues.renew_lease(ctx.lid, held, mine):  # a timer holds the league, or took it first: it is theirs
        return None
    added_back = max(0, clock.pause_used(ctx.league) - int(row.get("pause_used_at_accept") or 0))  # so review_due holds from this moment
    try:
        if not _set(ctx.leagues, str(row["id"]), {"status": APPLYING, "applying_by": "tick"}, {**back, "review_until": iso(now - timedelta(seconds=added_back))}):
            return None
    finally:
        ctx.leagues.renew_lease(ctx.lid, iso(mine), parse_time(held))
    return row_of(ctx.leagues, ctx.lid, str(row["id"]))


def review_release(ctx: Ctx, row: Mapping[str, Any], now: datetime) -> str | None:
    """Why a waiting trade goes through now: ``commissioner_own`` (the commissioner is one of the two, so nobody else may review it and they may
    not review it themself) or ``auto`` (the commissioner did not answer in time). None while it keeps waiting."""

    host = ctx.host
    if host and host in (str(row.get("from_user") or ""), str(row.get("to_user") or "")):
        return "commissioner_own"
    return "auto" if review_due(ctx.league, row, now) else None


def review_due(league: Mapping[str, Any], row: Mapping[str, Any], now: datetime) -> bool:
    if league.get("paused_at") or not row.get("review_until"):
        return False  # a paused league stops this clock too
    added_back = max(0, clock.pause_used(league) - int(row.get("pause_used_at_accept") or 0))
    return now >= parse_time(row["review_until"]) + timedelta(seconds=added_back)


def auto_at(league: Mapping[str, Any], row: Mapping[str, Any]) -> str | None:
    """When a waiting trade goes through by itself if the commissioner stays silent (the next game may come first). None while paused."""

    if league.get("paused_at") or not row.get("review_until"):
        return None
    added_back = max(0, clock.pause_used(league) - int(row.get("pause_used_at_accept") or 0))
    due = parse_time(row["review_until"]) + timedelta(seconds=added_back)
    return iso(min(due, parse_time(league["next_due_at"])) if league.get("next_due_at") else due)


# ------------------------------------------------------------------ the timer's side


def before_week(leagues: LeagueStore, league: Mapping[str, Any], em: Emitter, state: GameState, now: datetime, *, locked: set[str] | None = None,
                held: set[str] | None = None) -> list[dict[str, Any]]:
    """Called by the league timer right before it plays a week (``league_core.run_tick``): every trade waiting for review goes through now,
    as events in the same write as the week, so the week sees each trade fully or not at all. Returns the rows to finish after the write.
    Anything that is not possible any more (a player moved, a manager left) is closed instead and says so in the change log.

    A real league calls this right after a week settles, with ``locked`` (the players whose game of the new week has already started): a trade that
    has one of them in it waits for the next settle, and every player in a trade that keeps waiting is added to ``held`` (a claim cannot drop him)."""

    try:
        if not table_ready(leagues) or not clock.available(league):
            return []
        ctx = load_ctx(leagues, league)
        waiting = [r for r in rows_of(leagues, ctx.lid, statuses=(REVIEW, APPLYING)) if r["status"] == REVIEW or r.get("applying_by") == "tick"]
    except SimStoreError:
        return []
    out: list[dict[str, Any]] = []
    locked_here: set[str] = set()
    for row in waiting:
        if row["status"] == APPLYING and applied_in_log(ctx, row):  # an earlier try of this tick wrote it, then died before closing the row
            _finish(ctx, row, str(row.get("applying_how") or "auto"), state, now, None)
            continue
        bad = invalid_reason(ctx, row, state, expiry=False)
        if bad:
            _close(ctx, row, row["status"], bad[0], bad[1], now, line=True)
            continue
        involved = {str(p) for p in (*row["give"], *row["get"], *(row.get("from_drops") or []), *(row.get("to_drops") or []))}
        if locked and involved & locked:  # a real league that settled after a kickoff: the trade waits for the next settle, once, with a line that says so
            if held is not None:
                held.update(involved)
            log_once(ctx, "trade_held", row, None, "The trade between {team_a} and {team_b} is held until the next week opens. "
                     + real_locks._names(ctx.snap, sorted(involved & locked)) + " already played this week.", now)
            continue
        try:
            plan = make_plan(ctx, state, row, [str(p) for p in row.get("to_drops") or []], locked_here)
        except GameError as err:
            _close(ctx, row, row["status"], "void", err.code, now, line=True)
            continue
        how = "commissioner_own" if ctx.host and ctx.host in (str(row.get("from_user") or ""), str(row.get("to_user") or "")) else "auto"
        if row["status"] == REVIEW and not _set(leagues, str(row["id"]), {"status": REVIEW},
                                                {"status": APPLYING, "applying_from": REVIEW, "applying_at": iso(now), "applying_by": "tick", "applying_how": how}):
            continue  # the commissioner answered first
        locked_here.update(str(p) for p in (*row["give"], *row["get"]))
        fair = fair_read(ctx.snap, state, row)
        emit_trade(em, state, row, plan, "engine")
        out.append({**row, "_how": how, "_fair": fair})
    return out


def after_week(leagues: LeagueStore, league: Mapping[str, Any], done: Sequence[dict[str, Any]], state: GameState, now: datetime) -> None:
    """The week and its trades are in the log: close the rows and write their lines. A failure here is healed by ``settle`` (it reads the log)."""

    if not done:
        return
    try:
        ctx = load_ctx(leagues, league)
        for row in done:
            _set(leagues, str(row["id"]), {"status": APPLYING}, {"fair": row["_fair"]})
            _finish(ctx, {**row, "fair": row["_fair"]}, row["_how"], state, now, None)
    except SimStoreError:
        pass


def sweep(leagues: LeagueStore, now: datetime) -> int:
    """Timer step: settle every playing friend league that has trade rows still alive (expiry, seat changes, due reviews), several side by side like
    the weeks themselves (it is mostly waiting for the database). One league failing never stops the others. Returns the leagues done."""

    try:
        # Trades with a clock of their own (a review that is due, a claim to finish) are read apart, so many open offers never crowd them out.
        live = [r for statuses in ("review,applying", "open")
                for r in leagues._rows(TRADES, filters={"status": f"in.({statuses})"}, order="created_at.asc", limit=EVENT_PAGE)]
    except SimStoreError:
        return 0

    def one(lid: str) -> int:
        try:
            league = leagues.get(lid)
            if league is None or league.get("variant") != "private" or (league["status"] != "playing" and not draft_trades(league)) or not clock.available(league):
                return 0
            settle(load_ctx(leagues, league), now, apply=True)
            return 1
        except Exception:  # noqa: BLE001 - the next pass, a minute later, tries this league again
            logging.getLogger(__name__).exception("trade sweep failed league=%s", lid)
            return 0

    return sum(core._side_by_side(one, sorted({str(r["league_id"]) for r in live}), core.PASS_WORKERS))


# ---------------------------------------------------------------------- commands


def _command_id(body: Mapping[str, Any]) -> str:
    cid = body.get("command_id")
    if not isinstance(cid, str) or not core.COMMAND_ID.fullmatch(cid):
        raise ValueError("command_id is required (8 to 64 letters, digits, - or _).")
    return cid


def _week(body: Mapping[str, Any]) -> int:
    week = body.get("expected_week")
    if isinstance(week, bool) or not isinstance(week, int):
        raise ValueError("expected_week is required.")
    return week


def _pids(body: Mapping[str, Any], key: str, *, low: int, high: int) -> list[str]:
    raw = body.get(key, [])
    if not isinstance(raw, list) or not all(isinstance(p, str) and 0 < len(p) <= 40 for p in raw):
        raise ValueError(f"{key} must be a list of player ids.")
    if len(set(raw)) != len(raw):
        raise ValueError(f"{key} has duplicates.")
    if not low <= len(raw) <= high:
        raise ValueError(f"{key} must list {low} to {high} players." if low else f"{key} can list at most {high} players.")
    return list(raw)


def _check_players(snap: GameSnapshot, pids: Sequence[str]) -> None:
    for p in pids:
        if is_pick_id(p):
            if draft_slots.is_slot_id(snap, p):
                continue  # a pick of the draft being run (dtrade_v); whether it is still there and may move is checked against the log
            raise ValueError("Only players can be traded here.")
        if p not in snap.players:
            raise ValueError("Unknown player.")
        if snap.players[p].pos in snap.settings.non_tradable:
            raise ValueError("Kickers and defenses cannot be traded.")


def lock_refusal(ctx: Ctx, state: GameState, row: Mapping[str, Any], extra: Sequence[str], now: datetime, *, hold: bool = False) -> dict[str, Any] | None:
    """In a real league: the refusal when a player in this trade (or dropped by it) has a game that already started this week, else None.
    ``hold`` is for a trade that was agreed in time but is being processed late: it waits for the next opening instead of being refused."""

    if not real_locks.is_real(ctx.league):
        return None
    pids = [*row["give"], *row["get"], *(row.get("from_drops") or []), *(row.get("to_drops") or []), *extra]
    try:
        bad = real_locks.trade_locked(ctx.leagues, ctx.league, ctx.snap, state, [str(p) for p in pids], now)
    except SimStoreError:
        return say("schedule_unavailable")
    if not bad:
        return None
    names = real_locks._names(ctx.snap, bad)
    if hold:
        return say("trade_held", message=f"{names} already played this week, so this trade waits and goes through when the next week opens.", players=bad)
    return say("player_locked", message=f"{names} can not be traded: the game started, and the player is locked until the week settles.", players=bad)


def _common(ctx: Ctx, me: Mapping[str, Any], now: datetime, week: int | None) -> tuple[GameState | None, dict[str, Any] | None]:
    if in_cutoff(ctx.league, now):
        return None, say("week_locked", next_due_at=ctx.league["next_due_at"])
    state = ctx.leagues.load_state(ctx.lid, ctx.snap)
    if week is not None and state.week != week:
        return None, say("week_mismatch", week=state.week)
    seat = state.seats.get(str(me["tid"]))
    if seat is None:
        return None, say("league_not_playing")
    return state, None


def prepare_offer(leagues: LeagueStore, league_id: str, user_id: str, body: Mapping[str, Any], now: datetime,
                  counter_of: Mapping[str, Any] | None = None) -> tuple[Ctx, dict[str, Any]] | dict[str, Any]:
    """Check an offer completely and return (context, the row to store), or the refusal. Nothing is written. A counter is made by the answering
    side, through ``counter``; ``counter_of`` is the offer it answers."""

    command = _command_id(body)
    week = _week(body)
    partner = body.get("partner") if counter_of is None else str(counter_of["from_tid"])
    if not isinstance(partner, str) or not partner or len(partner) > 6:
        raise ValueError("partner must be a team id.")
    give, get = _pids(body, "give", low=1, high=99), _pids(body, "get", low=1, high=99)
    drops = _pids(body, "drops", low=0, high=MAX_DROPS)
    ctx, me, err = gate(leagues, league_id, user_id)
    if err:
        return err
    settle(ctx, now, apply=False)
    mine = str(me["tid"])
    state, err = _common(ctx, me, now, week)
    if err:
        return err
    if len(give) > MAX_ASSETS or len(get) > MAX_ASSETS:
        return say("too_many_assets")
    _check_players(ctx.snap, [*give, *get, *drops])
    if partner == mine:
        return say("same_team")
    if partner not in ctx.snap.tids:
        return say("partner_not_found")
    other = ctx.held_by(partner)
    if other is None and real_locks.is_real(ctx.league):
        return say("ai_trades_not_available")  # a real NFL league keeps to people (the AI's valuation is a simulated one)
    closed = phase_closed(ctx.snap, state, ctx.rules)
    if closed:
        return say(closed)
    live = rows_of(leagues, ctx.lid, statuses=LIVE)
    if counter_of is None and (same := _same_open_offer(live, row_deal(mine, partner, give, get, drops))) is not None:
        # the same offer to the same person is the one already made (a second device, a retry whose first try got through): unless its players
        # have since moved or been tied up in another deal, which is refused exactly as a new offer would be
        if not players_ok(state, {**same, "from_drops": []}):
            return say("players_moved")
        if (held := lock_refusal(ctx, state, dict(same), (), now)) is not None:
            return held
        if any(p in _others_locked([r for r in live if r["id"] != same["id"]], "") for p in (*give, *get)):
            return say("already_in_trade")
        return _answer_existing(ctx, same)
    if other is None:  # an AI team: the solo rules, the season cap and "one offer per week", before anything is stored
        from modules.sim import friend_ai_trades as fai  # late: it reads this module

        refused = fai.refuse(ctx, state, mine, partner, give, get, user_id)
        if refused:
            return refused
    row = {"id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"{ctx.lid}:{mine}:{command}")), "league_id": ctx.lid, "from_tid": mine, "to_tid": partner,
           "from_user": user_id, "to_user": str(other["user_id"]) if other else None, "give": give, "get": get, "from_drops": drops, "to_drops": [],
           "status": OPEN, "week": state.week, "expires_week": state.week + EXPIRES_AFTER_GAMES, "counter_of": str(counter_of["id"]) if counter_of else None,
           "created_at": iso(now), "created_command": command if other else AI_MARK + command,
           **({} if other else {"pause_used_at_accept": clock.pause_used(ctx.league)})}  # (an offer to an AI team keeps the pause time so far: its answer clock stops while paused)
    if not players_ok(state, {**row, "from_drops": []}):  # (the drops are checked with the roster rules below)
        return say("players_moved")
    if state.status == "drafting":  # a live draft: the pick on the clock (and one already used) is in no deal, said now and not by an offer that ends as soon as it is read
        for p in (*give, *get):
            if (no := draft_slots.refusal(ctx.snap, state, str(p))) is not None:
                return reply(no[0], message=no[1])
    try:
        check_untouchable(ctx.snap, state, mine, partner, give, get)
    except GameError as exc:
        return reply(exc.code, message=str(exc), **exc.detail)
    if (held := lock_refusal(ctx, state, row, (), now)) is not None:
        return held
    if any(p in _others_locked(live, "") for p in (*give, *get)):
        return say("already_in_trade")
    opens = [r for r in live if r["status"] == OPEN and r["id"] != (str(counter_of["id"]) if counter_of else "")]
    if sum(1 for r in opens if r["from_user"] == user_id) >= MAX_OPEN_PER_PERSON:
        return say("offer_cap_person")
    if sum(1 for r in opens if {r["from_tid"], r["to_tid"]} == {mine, partner}) >= MAX_OPEN_PER_PAIR:
        return say("offer_cap_pair")
    if sum(1 for r in rows_of(leagues, ctx.lid, user=user_id) if int(r["week"]) == state.week) >= MAX_OFFERS_PER_WEEK:
        return say("offers_per_week")
    try:
        check_drops(ctx, state, mine, give, get, drops)
    except GameError as exc:
        return reply(exc.code, message=str(exc), **exc.detail)
    row["fair"] = fair_read(ctx.snap, state, row)
    return ctx, row


def _alert_offer(ctx: Ctx, row: Mapping[str, Any]) -> None:
    """Tell the person the offer is for (SIM_ALERTS_ENABLED; after the write, never raises)."""

    from modules.sim import league_alerts  # late: it reads this module

    league_alerts.after_offer(ctx.leagues, ctx.league, ctx.snap, ctx.members, row, datetime.now(timezone.utc))


def row_deal(from_tid: str, to_tid: str, give: Sequence[str], get: Sequence[str], drops: Sequence[str]) -> tuple[Any, ...]:
    """What makes two offers the same offer: the same team to the same team, the same players each way and the same drops, in any order."""

    return (from_tid, to_tid, frozenset(give), frozenset(get), frozenset(drops))


def _same_open_offer(rows: Sequence[Mapping[str, Any]], deal: tuple[Any, ...]) -> dict[str, Any] | None:
    """The oldest open offer that is exactly ``deal`` (the earliest wins, so two copies that landed together settle on one)."""

    twins = [dict(r) for r in rows if r["status"] == OPEN and row_deal(str(r["from_tid"]), str(r["to_tid"]), r["give"], r["get"], r.get("from_drops") or []) == deal]
    return min(twins, key=lambda r: (str(r["created_at"]), str(r["id"]))) if twins else None


def _runs_out(league: Mapping[str, Any], row: Mapping[str, Any]) -> dict[str, Any]:
    """When an open offer runs out, for the reply. An offer made while a draft is on has no week to show: it ends when a pick or player in it is gone."""

    return {} if draft_trades(league) else {"expires_after_week": int(row["expires_week"]) - 1}


def _answer_existing(ctx: Ctx, made: Mapping[str, Any]) -> dict[str, Any]:
    """The answer to an offer that was already made: the same success a double tap gets, with the existing offer's id."""

    extra: dict[str, Any] = {}
    if ai_side(made) == "to":
        from modules.sim import friend_ai_trades as fai  # late: it reads this module

        extra = fai.reply_extras(ctx.league, made)
    return reply(trade_id=made["id"], status=OPEN, duplicate=True, week=int(made["week"]), **_runs_out(ctx.league, made), **extra)


def _store_offer(ctx: Ctx, row: dict[str, Any]) -> dict[str, Any]:
    """Insert the prepared row. The id is a fixed function of (league, team, command id), so a double tap is the same row."""

    ok, err = ctx.leagues.b.insert(TRADES, row)
    extra: dict[str, Any] = {}
    if ai_side(row) == "to":  # when the answer is due, in words
        from modules.sim import friend_ai_trades as fai  # late: it reads this module

        extra = fai.reply_extras(ctx.league, row)
    if ok:
        _alert_offer(ctx, row)
        return reply(trade_id=row["id"], status=OPEN, duplicate=False, week=int(row["week"]), **_runs_out(ctx.league, row), **extra)
    if err != CONFLICT:
        raise SimStoreError(err)
    made = row_of(ctx.leagues, ctx.lid, str(row["id"]))
    return reply(trade_id=row["id"], status=made["status"] if made else OPEN, duplicate=True, **extra)


def _settle_twins(ctx: Ctx, row: Mapping[str, Any], answer: dict[str, Any]) -> dict[str, Any]:
    """Two requests with the same deal that arrived together both passed the check before either was stored. Once both are stored the
    earlier one stays and the later one removes itself and answers with the earlier one's id, so the pair is never used up twice. (Only
    narrowly missed when the later one was stored and counted before the earlier one was written: the next send says it is already made.)"""

    if answer.get("duplicate") or row.get("counter_of"):
        return answer
    deal = row_deal(str(row["from_tid"]), str(row["to_tid"]), row["give"], row["get"], row.get("from_drops") or [])
    first = _same_open_offer(rows_of(ctx.leagues, ctx.lid, statuses=LIVE), deal)
    if first is None or first["id"] == row["id"]:
        return answer
    ctx.leagues.b.delete(TRADES, filters={"id": str(row["id"]), "status": OPEN})
    return _answer_existing(ctx, first)


def _repeat(leagues: LeagueStore, league_id: str, user_id: str, body: Mapping[str, Any]) -> dict[str, Any] | None:
    """The answer to a command id this person already used to make an offer, before anything is checked again (a double tap)."""

    league = leagues.get(league_id)
    me = leagues.member(league_id, user_id) if league is not None else None
    if league is None or me is None or not me.get("tid"):
        return None
    made = row_of(leagues, league_id, str(uuid.uuid5(uuid.NAMESPACE_URL, f"{league_id}:{me['tid']}:{body.get('command_id')}")))
    return reply(trade_id=made["id"], status=made["status"], duplicate=True) if made is not None else None


def make_offer(leagues: LeagueStore, league_id: str, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """Offer players for players to the manager of another team. ``drops`` names who the OFFERING side drops if the trade would overfill its
    roster (decided now, and checked again when the deal is accepted)."""

    _command_id(body)
    if table_ready(leagues) and (again := _repeat(leagues, league_id, user_id, body)) is not None:
        return again
    prepared = prepare_offer(leagues, league_id, user_id, body, now)
    if isinstance(prepared, dict):
        return prepared
    mark_here(prepared[0], prepared[1]["from_tid"], now)  # before the row: an offer never stands on a team an AI GM still runs
    return _settle_twins(prepared[0], prepared[1], _store_offer(*prepared))


def counter(leagues: LeagueStore, league_id: str, user_id: str, trade_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """The answering side declines the offer and makes a new one back, linked to it (``counter_of``). ``give`` is from the answering side's
    roster, ``get`` from the offering side's. The new offer is checked completely BEFORE the old one is declined, and repeating the same
    command finishes the pair (the decline and the new offer are two writes)."""

    command = _command_id(body)
    _week(body)
    ctx, me, err = gate(leagues, league_id, user_id)
    if err:
        return err
    settle(ctx, now, apply=False)
    old = row_of(leagues, ctx.lid, trade_id)
    if old is None or user_id not in (str(old["from_user"] or ""), str(old["to_user"] or "")):
        return say("offer_not_found")
    if str(old["to_user"]) != user_id:
        return say("not_recipient")
    resumed = old["status"] == "declined" and old.get("closed_command") == command
    if old["status"] != OPEN and not resumed:
        return closed(old)
    made = row_of(leagues, ctx.lid, str(uuid.uuid5(uuid.NAMESPACE_URL, f"{ctx.lid}:{me['tid']}:{command}")))
    if made is not None:
        return reply(trade_id=made["id"], status=made["status"], duplicate=True, countered=trade_id)
    # (the old offer, still open or declined by this command, is not counted against the caps: a counter replaces it)
    prepared = prepare_offer(leagues, league_id, user_id, body, now, counter_of=old)
    if isinstance(prepared, dict):
        return prepared
    if not resumed and not _set(leagues, trade_id, {"status": OPEN}, {"status": "declined", "closed_reason": "countered", "closed_at": iso(now),
                                                                      "closed_command": command}):
        return say("offer_closed")
    mark_here(prepared[0], prepared[1]["from_tid"], now)
    out = _store_offer(*prepared)
    _set(leagues, trade_id, {"status": "declined"}, {"countered_by": out["trade_id"]})
    return {**out, "countered": trade_id}


def _answer_gate(leagues: LeagueStore, league_id: str, user_id: str, trade_id: str, now: datetime, *, playing: bool = True, public: bool = False):
    """(context, my seat, the row, None) or a refusal. An open offer is shown to its two people only: anybody else gets ``offer_not_found``.
    ``public`` (the commissioner's review routes) also shows the trades that were agreed, whose people the whole league may see."""

    ctx, me, err = gate(leagues, league_id, user_id, playing=playing)
    if err:
        return None, None, None, err
    settle(ctx, now, apply=False)
    row = row_of(leagues, ctx.lid, trade_id)
    party = row is not None and user_id in (str(row["from_user"] or ""), str(row["to_user"] or ""))
    agreed = row is not None and bool(row.get("accepted_at"))  # both managers agreed to it: the whole league may see that trade
    if row is None or not (party or (public and agreed)):
        return None, None, None, say("offer_not_found")
    return ctx, me, row, None


def accept(leagues: LeagueStore, league_id: str, user_id: str, trade_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """The recipient accepts. ``drops`` names who the RECIPIENT drops if the trade overfills their roster. Without review the trade is written
    to the log now; with the commissioner's review (and neither manager is the commissioner) it waits."""

    command = _command_id(body)
    week = _week(body)
    drops = _pids(body, "drops", low=0, high=MAX_DROPS)
    ctx, me, row, err = _answer_gate(leagues, league_id, user_id, trade_id, now)
    if err:
        return err
    _check_players(ctx.snap, drops)
    if str(row["to_user"] or "") != user_id:
        return say("not_recipient") if user_id == str(row["from_user"] or "") else say("offer_not_found")
    if row["status"] != OPEN:
        if row.get("closed_command") == command and row["status"] in (REVIEW, APPLYING, "accepted"):
            return reply(trade_id=trade_id, status=row["status"], duplicate=True)
        return closed(row)
    state, err = _common(ctx, me, now, week)
    if err:
        return err
    if (held := lock_refusal(ctx, state, row, drops, now)) is not None:
        if held.get("reason") != "player_locked":
            return held
        return _agree_held(ctx, row, state, drops, command, now, user_id, [str(p) for p in held["players"]])  # a real league: agreed now, moves after the settle
    in_draft = state.status == "drafting"  # a review takes up to a day and a draft pick is used in a minute: a trade made in the draft is not reviewed
    if ctx.rules["trade_review"] == "commissioner" and not in_draft and ctx.host not in (str(row["from_user"]), str(row["to_user"])):
        return _agree_for_review(ctx, row, state, drops, command, now, user_id)
    how = "draft" if in_draft and ctx.rules["trade_review"] == "commissioner" else "commissioner_own" if ctx.rules["trade_review"] == "commissioner" else "none"
    return apply_row(ctx, row, from_status=OPEN, how=how, now=now, actor_tid=str(me["tid"]), actor_user=user_id, to_drops=drops, command=command,
                     seat=str(me["tid"]), week=week)


def _agree_for_review(ctx: Ctx, row: dict[str, Any], state: GameState, drops: list[str], command: str, now: datetime, user_id: str) -> dict[str, Any]:
    """Both agreed, the commissioner reviews: everything is checked now (so an impossible deal is refused to the person who can fix it), the
    players are locked, and the row waits. Nothing is written to the league log until the trade is approved or goes through by itself."""

    live = rows_of(ctx.leagues, ctx.lid, statuses=LIVE)
    bad = invalid_reason(ctx, row, state, expiry=True)
    if bad:
        _close(ctx, row, OPEN, bad[0], bad[1], now)
        return say(bad[1] if bad[1] != "expired" else "offer_closed")
    closed = phase_closed(ctx.snap, state, ctx.rules)
    if closed:
        return say(closed)
    try:
        make_plan(ctx, state, row, drops, _others_locked(live, str(row["id"])))
    except GameError as err:
        return say(err.code, message=str(err), **err.detail)
    mark_here(ctx, str(row["to_tid"]), now)
    until = parse_time(iso(now)) + timedelta(hours=REVIEW_HOURS)
    values = {"status": REVIEW, "to_drops": drops, "accepted_at": iso(now), "review_until": iso(until), "closed_command": command,
              "pause_used_at_accept": clock.pause_used(ctx.league), "accept_seq": state.seq, "fair": fair_read(ctx.snap, state, row)}
    if not _set(ctx.leagues, str(row["id"]), {"status": OPEN}, values):
        return _lost_claim(ctx, str(row["id"]), command, "none", now)
    row = {**row, **values}
    log_once(ctx, "trade_agreed", row, user_id,
             "{team_a} and {team_b} agreed to a trade and it now waits for the commissioner. " + _deal(ctx, row) + _read_words(row["fair"], row)
             + f" The commissioner can approve or veto it. If nobody answers it goes through by itself {REVIEW_HOURS} hours from now, or when the next game is played.", now)
    return reply(week=state.week, trade_id=str(row["id"]), status=REVIEW, duplicate=False, auto_at=auto_at(ctx.league, row))


def waiting_players(leagues: LeagueStore, lid: str) -> set[str]:
    """Every player in a trade two people agreed that has not gone through yet (empty when trades are not set up). A claim cannot drop one of them."""

    try:
        if not table_ready(leagues):
            return set()
        rows = rows_of(leagues, lid, statuses=(REVIEW, APPLYING))
    except SimStoreError:
        return set()
    return {str(p) for r in rows for p in (*r["give"], *r["get"], *(r.get("from_drops") or []), *(r.get("to_drops") or []))}


def held_text(ctx: Ctx, state: GameState, pids: Sequence[str]) -> tuple[str | None, str]:
    """(when the week settles as an ISO time, the sentence) for a trade that was agreed in time but has a player who already played this week.
    Without names (a view that does not know who) the sentence says "a player in it"."""

    due = ctx.league.get("next_due_at")
    who = f"{real_locks._names(ctx.snap, list(pids))} already played this week" if pids else "A player in it already played this week"
    when = f" on {real_clock.eastern_text(parse_time(due))}" if due else ""
    return (iso(parse_time(due)) if due else None), f"{who}, so this trade goes through when week {state.week} settles{when}."


def _agree_held(ctx: Ctx, row: dict[str, Any], state: GameState, drops: list[str], command: str, now: datetime, user_id: str, pids: list[str]) -> dict[str, Any]:
    """Real leagues: both people agreed in time (before the deadline), but a player in the trade already played this week. Everything else is checked
    now, the deal is struck, and it waits in the review state for the week to settle: the settle puts it in the log (``before_week``) after the week
    is scored, so the points of the week never move with him. With the commissioner's review on it is also reviewed as usual; without it the
    commissioner has nothing to answer (``review_result`` says ``held``)."""

    live = rows_of(ctx.leagues, ctx.lid, statuses=LIVE)
    bad = invalid_reason(ctx, row, state, expiry=True)
    if bad:
        _close(ctx, row, OPEN, bad[0], bad[1], now)
        return say(bad[1] if bad[1] != "expired" else "offer_closed")
    closed = phase_closed(ctx.snap, state, ctx.rules)
    if closed:
        return say(closed)
    try:
        make_plan(ctx, state, row, drops, _others_locked(live, str(row["id"])))
    except GameError as err:
        return say(err.code, message=str(err), **err.detail)
    until, text = held_text(ctx, state, pids)
    reviewed = ctx.rules["trade_review"] == "commissioner" and ctx.host not in (str(row["from_user"]), str(row["to_user"]))
    values = {"status": REVIEW, "to_drops": drops, "accepted_at": iso(now), "review_until": until or iso(now + timedelta(hours=REVIEW_HOURS)), "closed_command": command,
              "pause_used_at_accept": clock.pause_used(ctx.league), "accept_seq": state.seq, "fair": fair_read(ctx.snap, state, row),
              **({} if reviewed else {"review_result": "held"})}
    if not _set(ctx.leagues, str(row["id"]), {"status": OPEN}, values):
        return _lost_claim(ctx, str(row["id"]), command, "none", now)
    row = {**row, **values}
    log_once(ctx, "trade_agreed", row, user_id, "{team_a} and {team_b} agreed to a trade. " + _deal(ctx, row) + _read_words(row["fair"], row) + " " + text
             + (" The commissioner can approve or veto it before then." if reviewed else ""), now)
    return reply(week=state.week, trade_id=str(row["id"]), status="held", duplicate=False, held_until=until, held_text=text, players=pids)


def decline(leagues: LeagueStore, league_id: str, user_id: str, trade_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    return _close_own(leagues, league_id, user_id, trade_id, body, now, who="to_user", status="declined", wrong="not_recipient")


def cancel(leagues: LeagueStore, league_id: str, user_id: str, trade_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    return _close_own(leagues, league_id, user_id, trade_id, body, now, who="from_user", status="cancelled", wrong="not_offerer")


def _close_own(leagues, league_id, user_id, trade_id, body, now, *, who: str, status: str, wrong: str) -> dict[str, Any]:
    """Decline (the recipient) or cancel (the offerer): one conditional update from ``open``. Allowed at any time, in the game cutoff and while
    the league is paused too, because the answer never waits for the league log (outside the cutoff the person is also marked as here). A repeat of the same command answers ``duplicate``."""

    command = _command_id(body)
    ctx, me, row, err = _answer_gate(leagues, league_id, user_id, trade_id, now, playing=False)
    if err:
        return err
    if str(row[who] or "") != user_id:
        return say(wrong)
    if row["status"] == status and row.get("closed_command") == command:
        return reply(trade_id=trade_id, status=status, duplicate=True)
    if row["status"] == OPEN:
        mark_here(ctx, str(me["tid"] or ""), now)
    if not _set(leagues, trade_id, {"status": OPEN}, {"status": status, "closed_at": iso(now), "closed_reason": status, "closed_command": command}):
        fresh = row_of(leagues, ctx.lid, trade_id)
        if fresh is not None and fresh["status"] == status and fresh.get("closed_command") == command:
            return reply(trade_id=trade_id, status=status, duplicate=True)
        return closed(fresh) if fresh else say("offer_closed")
    return reply(trade_id=trade_id, status=status, duplicate=False)


def _review_gate(leagues, league_id, user_id, trade_id, body, now):
    command = _command_id(body)
    ctx, me, row, err = _answer_gate(leagues, league_id, user_id, trade_id, now, public=True)
    if err:
        return None, None, None, "", err
    if ctx.host != user_id:
        return None, None, None, "", say("not_host")
    if user_id in (str(row["from_user"] or ""), str(row["to_user"] or "")):
        return None, None, None, "", say("own_trade")
    return ctx, me, row, command, None


def approve(leagues: LeagueStore, league_id: str, user_id: str, trade_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """The commissioner approves a trade that waits for review: it is written to the log now (re-checked against the log as it is)."""

    week = _week(body)
    ctx, me, row, command, err = _review_gate(leagues, league_id, user_id, trade_id, body, now)
    if err:
        return err
    if row["status"] != REVIEW:
        if row["status"] in ("accepted",) and row.get("review_result") == "approved":
            return reply(trade_id=trade_id, status="accepted", duplicate=True)
        return closed(row)
    if row.get("review_result") == "held":
        return say("not_in_review")
    state, err = _common(ctx, me, now, week)
    if err:
        return err
    return apply_row(ctx, row, from_status=REVIEW, how="approved", now=now, actor_tid=str(me["tid"]), actor_user=user_id, command=command, week=week)


def veto(leagues: LeagueStore, league_id: str, user_id: str, trade_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """The commissioner vetoes a trade that waits for review. One conditional update from ``review``: it cannot also be approved."""

    ctx, me, row, command, err = _review_gate(leagues, league_id, user_id, trade_id, body, now)
    if err:
        return err
    if row["status"] == "vetoed" and row.get("closed_command") == command:
        return reply(trade_id=trade_id, status="vetoed", duplicate=True)
    if row["status"] != REVIEW:
        return closed(row)
    if row.get("review_result") == "held":
        return say("not_in_review")
    if not _set(leagues, trade_id, {"status": REVIEW}, {"status": "vetoed", "closed_at": iso(now), "closed_reason": "vetoed", "closed_command": command}):
        return say("offer_closed")
    log_once(ctx, "trade_vetoed", row, user_id, "The commissioner vetoed the trade between {team_a} and {team_b}. Nothing moved. " + _deal(ctx, row), now)
    return reply(trade_id=trade_id, status="vetoed", duplicate=False)


__all__ = ["table_ready", "make_offer", "counter", "accept", "decline", "cancel", "approve", "veto", "settle", "sweep", "before_week", "after_week",
           "gate", "load_ctx", "say", "fair_read", "fair_text", "phase_closed", "auto_at", "needs", "MAX_ASSETS", "MAX_OPEN_PER_PERSON",
           "MAX_OPEN_PER_PAIR", "MAX_OFFERS_PER_WEEK", "MAX_DROPS", "EXPIRES_AFTER_GAMES", "REVIEW_HOURS"]
