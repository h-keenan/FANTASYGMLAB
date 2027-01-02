"""The user's commands: lineup, waiver claims, cuts, trades, inbox.

Each command validates against the current state, then emits events through an
``Emitter`` (which also applies them). A command that raises emitted nothing the
caller should keep: the API persists ``em.events`` only after success.
Illegal input raises ``ValueError`` (HTTP 422); a rule violation raises
``GameError`` (HTTP 200 with a ``reason``).

Events: ``lineup_set`` {team, slots, auto}, ``waiver_claim`` {id, team, add,
drop, start_slot}, ``waiver_cancel`` {id}, ``cut`` {team, pid}, ``trade``
{team_a, team_b, give, get, key, source}, ``trade_reject`` / ``trade_counter``
{key, ...}, ``inbox_response`` {id, action}.
"""

from __future__ import annotations

from typing import Any, Mapping, Sequence

from modules.sim import draft_slots
from modules.sim.game_ai import (
    AI_SEASON_TRADE_CAP,
    TradeDesk,
    Verdict,
    offer_key,
    surplus_singletons,
    trade_window,
    validate_offer,
)
from modules.sim.game_ai_depth import cut_order
from modules.sim import game_wire as wire
from modules.sim.game_eval import Evaluator, team_params
from modules.sim.game_state import Emitter, GameState, ai_runs, switch_on, untouchable
from modules.sim.types import is_pick_id
from modules.sim.game_types import NON_TRADABLE, GameError, GameSnapshot, slot_positions


def over_by(snap: GameSnapshot, state: GameState, tid: str) -> int:
    """How many active players ``tid`` carries beyond the roster limit (IR and taxi never count)."""

    return max(0, len(state.rosters[tid]) - snap.settings.roster_limit)


def over_limit_message(over: int) -> str:
    return f"Over the limit by {over}: cut or trade to add players."


def check_roster_room(snap: GameSnapshot, state: GameState, tid: str, give: Sequence[str], get: Sequence[str]) -> None:
    """limit_v 1+: a trade may not take the user past the limit while adding to the active roster. An exchange that ends within
    the limit, or leaves the roster no fuller than it is (picks never count), is always fine. Older saves are not checked."""

    S = snap.settings
    if not S.soft_limit:
        return
    give_set = set(give)
    kept = sum(1 for p in state.rosters[tid] if p not in give_set)
    after = kept + sum(1 for p in get if not is_pick_id(p))
    if after > S.roster_limit and after > len(state.rosters[tid]):
        over = over_by(snap, state, tid)
        raise GameError("roster_full", over_limit_message(over) if over else "That trade would add players to a full roster: cut or trade someone first.",
                        over_by=over)


def _require_season(state: GameState, *, offseason_ok: bool = False) -> None:
    if state.status == "drafting":
        raise GameError("wrong_phase", "Finish the draft first.", phase="draft")
    if state.status == "complete":
        raise GameError("wrong_phase", "The season is over.", phase="complete")
    if state.status == "offseason" and not offseason_ok:
        raise GameError("wrong_phase", "That is not available in the offseason.", phase="offseason")


# ------------------------------------------------------------------ lineup


def validate_lineup(snap: GameSnapshot, state: GameState, slots: Sequence[Sequence[Any]]) -> list[list]:
    expected = list(snap.settings.slots)
    if len(slots) != len(expected):
        raise ValueError(f"lineup must have exactly {len(expected)} slots: {', '.join(expected)}")
    roster = set(state.rosters[snap.user_team.tid])
    seen: set[str] = set()
    out: list[list] = []
    for want, row in zip(expected, slots):
        slot, pid = row[0], row[1]
        if slot != want:
            raise ValueError(f"slots must be in league order: {', '.join(expected)}")
        if pid is None or pid == "":
            out.append([slot, None])
            continue
        pid = str(pid)
        if pid not in roster:
            raise ValueError("A lineup player is not on your roster.")
        if pid in seen:
            raise ValueError("A player is in the lineup twice.")
        if snap.players[pid].pos not in slot_positions(slot):
            raise ValueError(f"{snap.players[pid].name} cannot play {slot}.")
        seen.add(pid)
        out.append([slot, pid])
    return out


def set_lineup(em: Emitter, slots: Sequence[Sequence[Any]]) -> None:
    state, snap = em.state, em.snap
    _require_season(state)
    clean = validate_lineup(snap, state, slots)
    em.emit(state.week, "user", "lineup_set", team=snap.user_team.tid, slots=clean, auto=False)


def auto_lineup(em: Emitter) -> None:
    state, snap = em.state, em.snap
    _require_season(state)
    user = snap.user_team.tid
    slots, _ = Evaluator(snap, state).best_lineup(state.rosters[user], state.week)
    em.emit(state.week, "user", "lineup_set", team=user, slots=slots, auto=True)


def set_auto_manage(em: Emitter, on: bool) -> None:
    """Switch "Auto-manage my lineup" on or off for the rest of the game (an event, so replay and undo see it)."""

    em.emit(em.state.week, "user", "auto_manage_set", on=bool(on))


def lineup_warnings(ev: Evaluator, lineup: Sequence[Sequence[Any]], week: int) -> list[dict[str, Any]]:
    out = []
    for slot, pid in lineup:
        if not pid:
            out.append({"code": "empty_slot", "slot": slot, "player_id": None})
            continue
        status = ev.status(pid, week)
        if status != "healthy":
            out.append({"code": status, "slot": slot, "player_id": pid})
    return out


# ----------------------------------------------------------- claims and cuts


def _claim_bid(snap, state, tid: str, bid: Any) -> int | None:
    """The bid a claim carries: None in a league that does not bid (and a bid sent anyway is refused), else a whole number from 0 to the money left."""

    if snap.settings.waiver_mode != "bidding":
        if bid is not None:
            raise GameError("no_bidding", "This league does not take bids.")
        return None
    if bid is None or isinstance(bid, bool) or not isinstance(bid, int):
        raise GameError("bid_invalid", "Put in a bid as a whole number. 0 is allowed.")
    have = wire.left(snap, state, tid)
    if bid < 0:
        raise GameError("bid_invalid", "A bid cannot be below 0.")
    if bid > have:
        raise GameError("bid_too_high", f"You have {have} left, so a bid can be {have} at most.", left=have)
    return bid


def same_claim(claim: Mapping[str, Any], add: str, drop: str | None, start_slot: str | None, bid: Any) -> bool:
    """Is ``claim`` exactly the claim these arguments ask for? A bid that was not sent matches whatever bid the saved claim holds."""

    return (claim["add"] == add and (claim.get("drop") or None) == (drop or None) and (claim.get("start_slot") or None) == (start_slot or None)
            and (bid is None or claim.get("bid") == bid))


def queue_claim(em: Emitter, add: str, drop: str | None, start_slot: str | None, bid: Any = None) -> dict[str, Any]:
    """Queue a waiver claim. The same claim asked again (a double tap, or a retry after the answer was lost) is the claim that is already saved: it is
    answered as that claim and nothing is written, so a person never sees an error for something that worked."""

    state, snap = em.state, em.snap
    _require_season(state)
    user = snap.user_team.tid
    saved = next((c for c in state.claims if c.get("team", user) == user and same_claim(c, add, drop, start_slot, bid)), None)
    if saved is not None:
        return saved
    if add not in snap.players:
        raise ValueError("Unknown player.")
    if add in state.owner_map():
        raise ValueError("That player is not a free agent.")
    if state.no_team(add):  # a real league: the NFL cut him, so there is nothing to sign
        raise ValueError("That player is not on an NFL team right now, so he cannot be claimed.")
    if drop is not None and drop not in state.rosters[user]:
        raise ValueError("You can only drop players on your roster.")
    if drop is not None and untouchable(state, user, drop):
        raise GameError("untouchable_own", UNTOUCHABLE_OWN, player=drop)
    if start_slot is not None and snap.players[add].pos not in slot_positions(start_slot):
        raise ValueError(f"{snap.players[add].name} cannot play {start_slot}.")
    if start_slot is not None and start_slot not in snap.settings.slots:
        raise ValueError("Unknown lineup slot.")
    if any(c["add"] == add and c.get("team", user) == user for c in state.claims):  # shared leagues: several people may claim one player, the wire order settles it
        raise ValueError("You already have a claim on that player. Cancel it first to change the player you drop or your bid.")
    if drop is not None and any(c.get("drop") == drop and c.get("team", user) == user for c in state.claims):
        raise ValueError("That player is already being dropped by another claim. Cancel that claim first to use him in this one.")
    if snap.settings.soft_limit and drop is None and over_by(snap, state, user) > 0:
        raise GameError("roster_full", over_limit_message(over_by(snap, state, user)), over_by=over_by(snap, state, user))
    offer = _claim_bid(snap, state, user, bid)
    cid = f"c{state.seq}"
    em.emit(state.week, "user", "waiver_claim", id=cid, team=user, add=add, drop=drop, start_slot=start_slot, **({} if offer is None else {"bid": offer}))
    return next(c for c in state.claims if c["id"] == cid)


def pickup_player(em: Emitter, add: str, drop: str | None, start_slot: str | None) -> dict[str, Any]:
    """A real NFL league's free pickup (the commissioner's "Free pickups after waivers" switch): the player nobody owns joins the roster NOW, first come
    first served. It is the ``waiver_result`` of a claim that settles on the spot (``why`` = "pickup"), so the fold, the transactions and the recap
    read it like every other add. The log's next number decides two people who add the same player at the same instant: the second write is refused
    and finds the player taken. Nothing is paid, whatever the league's waiver rule. A player released since the last weekly run is still on waivers
    and can only be claimed, and the caller has already refused a player whose game started."""

    state, snap = em.state, em.snap
    _require_season(state)
    user = snap.user_team.tid
    if not switch_on(state, "free_pickups"):
        raise GameError("pickups_off", "This league has free pickups turned off. Put in a claim instead.")
    if add not in snap.players:
        raise ValueError("Unknown player.")
    name = snap.players[add].name
    if add in state.owner_map():
        raise GameError("player_taken", f"{name} is on a team now, so he cannot be added.")
    if add in state.waived:
        raise GameError("on_waivers", f"{name} was dropped since the last waiver run, so he stays on waivers until the next run and can only be claimed.")
    if state.no_team(add):
        raise GameError("no_team", f"{name} is not on an NFL team right now, so he cannot be signed.")
    if drop is not None and drop not in state.rosters[user]:
        raise ValueError("You can only drop players on your roster.")
    if drop is not None and untouchable(state, user, drop):
        raise GameError("untouchable_own", UNTOUCHABLE_OWN, player=drop)
    if start_slot is not None and (start_slot not in snap.settings.slots or snap.players[add].pos not in slot_positions(start_slot)):
        raise ValueError(f"{name} cannot play {start_slot}.")
    roster, limit = state.rosters[user], snap.settings.roster_limit
    if len(roster) - (1 if drop else 0) + 1 > limit and not (snap.settings.soft_limit and len(roster) - (1 if drop else 0) + 1 <= len(roster)):
        raise GameError("roster_full", f"Your roster is full, so {name} cannot be added. Name a player to drop.")
    em.emit(state.week, "user", "waiver_result", team=user, add=add, drop=drop, ok=True, reason="", start_slot=start_slot, claim_id=None, why="pickup")
    return {"added": add, "dropped": drop}


def upgrade_realism(em: Emitter) -> dict[str, int]:
    """The Realism update: switch on every newer rule this game was made before (``game_rules.UPGRADABLE_FLAGS``), each from its
    own boundary. Appends one ``realism_upgrade`` event and returns the flags it turned on; nothing is emitted (and ``{}``
    returned) when the game is already current. Past results never change."""

    from modules.sim import game_rules as rules  # lazy: game_rules imports game_types

    state, snap = em.state, em.snap
    if state.status == "complete":
        raise GameError("wrong_phase", "This game is finished: there is nothing left to update.", phase=state.status)
    flags = rules.pending_flags(snap.unruled.settings, state.rules)
    if not flags:
        return {}
    em.emit(state.week, "user", "realism_upgrade", flags=flags, bounds={f: rules.UPGRADABLE_FLAGS[f][1] for f in flags})
    return flags


def cancel_claim(em: Emitter, claim_id: str) -> None:
    state = em.state
    _require_season(state)
    if not any(c["id"] == claim_id for c in state.claims):
        raise ValueError("That claim is not waiting any more: it was cancelled, or the waiver run already handled it. Check your roster for the result.")
    em.emit(state.week, "user", "waiver_cancel", id=claim_id)


def cut_player(em: Emitter, pid: str) -> None:
    state, snap = em.state, em.snap
    _require_season(state, offseason_ok=True)
    user = snap.user_team.tid
    if state.where(user, pid) is None:
        if pid in snap.players and pid not in state.owner_map():
            return  # already released (a double tap, or a retry after a lost response): the cut is done
        raise ValueError("You can only cut players on your roster.")
    if untouchable(state, user, pid):
        raise GameError("untouchable_own", UNTOUCHABLE_OWN, player=pid)
    em.emit(state.week, "user", "cut", team=user, pid=pid, reason="cut")


# ------------------------------------------------------------ IR and taxi

DESTINATIONS = ("roster", "ir", "taxi")
LONG_INJURY_WEEKS = 4  # an AI manager stashes anyone out at least this long on IR


def taxi_eligible(snap: GameSnapshot, pid: str) -> bool:
    """Sleeper's usual taxi rule: a rookie, or a player whose years of NFL
    experience are below the league's ``taxi_years`` (2 = rookies and second-years)."""

    p = snap.players[pid]
    years = p.extra.get("years_exp")
    if years is None:
        return bool(p.extra.get("is_rookie")) and snap.settings.taxi_years >= 1
    return years < snap.settings.taxi_years


def check_move(snap: GameSnapshot, state: GameState, tid: str, pid: str, dst: str) -> str:
    """Validate moving ``pid`` to ``dst`` for ``tid``; returns where it is now.
    ValueError for a malformed request (422), GameError for a rule (200 + reason)."""

    S = snap.settings
    if dst not in DESTINATIONS:
        raise ValueError("dst must be one of: " + ", ".join(DESTINATIONS))
    if not S.reserves:
        raise GameError("reserves_unavailable", "This game has no IR or taxi squad.")
    src = state.where(tid, pid)
    if src is None:
        raise ValueError("That player is not on your team.")
    if src == dst:
        raise ValueError(f"That player is already on your {dst}.")
    if dst == "ir":
        if S.ir_slots <= 0 or len(state.ir[tid]) >= S.ir_slots:
            raise GameError("ir_full", "Your IR is full.")
        if src != "roster":
            raise GameError("ir_ineligible", "Only an active player can go on IR.")
        if state.out.get(pid, 0) <= 0:
            raise GameError("ir_ineligible", "Only an injured player (out) can go on IR.")
    elif dst == "taxi":
        if S.taxi_slots <= 0 or len(state.taxi[tid]) >= S.taxi_slots:
            raise GameError("taxi_full", "Your taxi squad is full.")
        if src != "roster":
            raise GameError("taxi_ineligible", "Only an active player can go on the taxi squad.")
        if not taxi_eligible(snap, pid):
            raise GameError("taxi_ineligible", "Only rookies and second-year players can go on the taxi squad.")
        if snap.players[pid].pos in NON_TRADABLE:
            raise GameError("taxi_ineligible", "Kickers and defenses cannot go on the taxi squad.")
    else:  # activate / promote: always allowed (hurt or not); a full roster is handled by make_room in move_player
        pass
    return src


UNTOUCHABLE_OWN = "Take Untouchable off first."
MAKE_ROOM_ACTIONS = ("cut", "ir", "taxi")


def _make_room(em: Emitter, user: str, make_room: str, make_room_to: str, *, exclude: str | Sequence[str] = ()) -> dict[str, str]:
    """Validate, then cut or move one active player to open a roster spot (nothing is written when it is refused)."""

    state, snap = em.state, em.snap
    if make_room_to not in MAKE_ROOM_ACTIONS:
        raise ValueError("make_room_to must be one of: " + ", ".join(MAKE_ROOM_ACTIONS))
    banned = {exclude} if isinstance(exclude, str) else set(exclude)
    if make_room in banned or state.where(user, make_room) != "roster":
        raise ValueError("Pick a player on your active roster to make room.")
    if make_room_to == "cut" and untouchable(state, user, make_room):
        raise GameError("untouchable_own", UNTOUCHABLE_OWN, player=make_room)
    if make_room_to == "cut":
        em.emit(state.week, "user", "cut", team=user, pid=make_room, reason="cut")
    else:
        check_move(snap, state, user, make_room, make_room_to)  # validated before anything is written
        em.emit(state.week, "user", "slot_move", team=user, pid=make_room, src="roster", dst=make_room_to)
    return {"pid": make_room, "to": make_room_to}


def move_player(em: Emitter, pid: str, dst: str, make_room: str | None = None, make_room_to: str = "cut") -> dict[str, Any]:
    """The user moves one of their players between roster, IR and taxi.

    Activating (or promoting) onto a full roster is never refused outright: the call must name a ``make_room`` player
    (an active player to cut, or move to IR / taxi via ``make_room_to``) and both happen together, so the active roster
    never ends above where it started and is within the limit when it started at it. With no ``make_room`` a full roster
    answers ``roster_full`` so the client can ask which player to move."""

    state, snap = em.state, em.snap
    _require_season(state, offseason_ok=True)
    user = snap.user_team.tid
    src = check_move(snap, state, user, pid, dst)
    out: dict[str, Any] = {"pid": pid, "src": src, "dst": dst}
    full = dst == "roster" and len(state.rosters[user]) >= snap.settings.roster_limit
    if full and make_room is None:
        over = over_by(snap, state, user)
        raise GameError("roster_full", over_limit_message(over) if over else "Your roster is full: pick a player to cut or move to make room.", over_by=over)
    if full:
        out["made_room"] = _make_room(em, user, make_room, make_room_to, exclude=pid)
    em.emit(state.week, "user", "slot_move", team=user, pid=pid, src=src, dst=dst)
    return out


def ai_manage_reserves(em: Emitter, ev: Evaluator, tid: str) -> list[dict[str, Any]]:
    """What a sensible AI manager does with IR and the taxi squad: activate
    anyone back to health when there is a spot (or make one), stash long-term
    injured players on IR, and (dynasty) hold eligible young bench players on
    the taxi squad, promoting one who would start."""

    snap, state = em.snap, em.state
    S = snap.settings
    if not S.reserves:
        return []
    if snap.team(tid).is_user and not (S.seat_reserve_v and ai_runs(state, tid)):  # the first seat is a person's, unless an AI GM covers it in a league made with seat_reserve_v
        return []
    moves: list[dict[str, Any]] = []
    params = team_params(snap, tid)

    def go(pid: str, dst: str) -> None:
        src = state.where(tid, pid)
        em.emit(state.week, tid, "slot_move", team=tid, pid=pid, src=src, dst=dst)
        moves.append({"team": tid, "pid": pid, "src": src, "dst": dst})

    # 1. healthy players off IR (cut the worst bench player if the roster is full)
    for pid in sorted(state.ir[tid]):
        if state.out.get(pid, 0) > 0:
            continue
        if len(state.rosters[tid]) >= S.roster_limit:
            best, _ = ev.best_lineup(state.rosters[tid], state.week)
            starters = {p for _, p in best if p}
            bench = sorted((p for p in state.rosters[tid] if p not in starters and not untouchable(state, tid, p)), key=lambda p: (ev.worth(params, p), p))
            if not bench or ev.worth(params, bench[0]) >= ev.worth(params, pid):
                continue
            em.emit(state.week, tid, "drop", team=tid, pid=bench[0], reason="make_room")
        go(pid, "roster")
    # 2. long-term injured onto IR
    if S.ir_slots:
        hurt = sorted(
            (p for p in state.rosters[tid] if state.out.get(p, 0) >= LONG_INJURY_WEEKS),
            key=lambda p: (-state.out.get(p, 0), p),
        )
        for pid in hurt:
            if len(state.ir[tid]) >= S.ir_slots:
                break
            go(pid, "ir")
    # 3. taxi squad (dynasty): promote anyone who would start, then fill with eligible bench youth
    if S.taxi_slots and S.dynasty:
        best, _ = ev.best_lineup([*state.rosters[tid], *state.taxi[tid]], state.week)
        starters = {p for _, p in best if p}
        for pid in sorted(state.taxi[tid]):
            if pid in starters and len(state.rosters[tid]) < S.roster_limit:
                go(pid, "roster")
        best, _ = ev.best_lineup(state.rosters[tid], state.week)
        starters = {p for _, p in best if p}
        stash = sorted(
            (p for p in state.rosters[tid] if p not in starters and snap.players[p].pos not in NON_TRADABLE and taxi_eligible(snap, p)),
            key=lambda p: (snap.players[p].age, -snap.players[p].market, p),
        )
        for pid in stash:
            if len(state.taxi[tid]) >= S.taxi_slots:
                break
            go(pid, "taxi")
    return moves


# ------------------------------------------------------------------ trades


def _is_the_user(snap: GameSnapshot, state: GameState, tid: str) -> bool:
    """The team a person plays. A shared league's stored snapshot marks its first seat as "the user" for the engine, but while an AI GM covers
    that seat it is an AI team like any other. A single-player game has no seats, so its user is always the user."""

    return snap.team(tid).is_user and not ai_runs(state, tid)


def enforce_roster_cap(em: Emitter, ev: Evaluator, tid: str) -> list[str]:
    """AI teams over the limit cut their lowest-value bench players. The user is
    never cut for: they must do it themselves before advancing."""

    snap, state = em.snap, em.state
    if _is_the_user(snap, state, tid) or (snap.settings.dtrade_v and state.status == "drafting"):
        return []  # (a draft under way is kept legal by draft_slots.roster_problem, so nobody is cut in the middle of it)
    params = team_params(snap, tid)
    cut: list[str] = []
    ev = Evaluator(snap, state)
    if snap.settings.pos_rules:  # pos_v 1: a team keeps one kicker / defense; a trade that gave it a second cuts the one it values less (the rule the deal was priced by)
        for pid in surplus_singletons(snap, ev, params, state.rosters[tid]):
            if untouchable(state, tid, pid):
                continue
            em.emit(state.week, tid, "drop", team=tid, pid=pid, reason="one_per_roster")
            cut.append(pid)
        ev = Evaluator(snap, state)
    if len(state.rosters[tid]) > snap.settings.roster_limit:
        ai_manage_reserves(em, ev, tid)  # IR and taxi first: they free spots without losing anyone
    while len(state.rosters[tid]) > snap.settings.roster_limit and snap.settings.ai_depth:
        ordered = [p for p in cut_order(Evaluator(snap, state), tid, state.rosters[tid], max(state.week, 1)) if not untouchable(state, tid, p)]
        if not ordered:
            break
        em.emit(state.week, tid, "drop", team=tid, pid=ordered[0], reason="roster_limit")
        cut.append(ordered[0])
    while len(state.rosters[tid]) > snap.settings.roster_limit:
        roster = state.rosters[tid]
        best, _ = ev.best_lineup(roster, state.week)
        starters = {pid for _, pid in best if pid}
        bench = sorted((p for p in roster if p not in starters and not untouchable(state, tid, p)), key=lambda p: (ev.worth(params, p), p))
        if not bench:
            break
        em.emit(state.week, tid, "drop", team=tid, pid=bench[0], reason="roster_limit")
        cut.append(bench[0])
    return cut


def execute_trade(
    em: Emitter, a: str, b: str, give: Sequence[str], get: Sequence[str], *, key: str, source: str
) -> dict[str, Any]:
    state, snap = em.state, em.snap
    em.emit(state.week, "user" if snap.team(a).is_user or snap.team(b).is_user else "engine", "trade",
            team_a=a, team_b=b, give=list(give), get=list(get), key=key, source=source)
    ev = Evaluator(snap, state)
    for tid in (a, b):
        enforce_roster_cap(em, ev, tid)
    return {"team_a": a, "team_b": b, "give": list(give), "get": list(get), "source": source}


def _draft_fit(snap: GameSnapshot, state: GameState, a: str, b: str, give: Sequence[str], get: Sequence[str]) -> None:
    """dtrade_v 1, a draft under way: neither team may end with a roster it cannot fill or hold. Raises ``GameError`` with the reason in plain words."""

    bad = draft_slots.offer_problem(snap, state, a, b, give, get)
    if bad:
        who = "You" if snap.team(bad[0]).is_user else snap.team(bad[0]).name
        raise GameError(bad[1], bad[2].replace("a team", "you" if who == "You" else who), team=bad[0])


def _gate_trade(snap: GameSnapshot, state: GameState, partner: str) -> None:
    closed = trade_window(snap, state)
    if closed == "wrong_phase":
        raise GameError("wrong_phase", "Finish the draft first.", phase="draft")
    if closed:
        raise GameError(closed, "Trading is closed.")
    if state.trades_made[partner] >= AI_SEASON_TRADE_CAP:
        raise GameError("partner_trade_limit", "That team has made all the trades it will this season.")


def preview_trade(desk: TradeDesk, partner: str, give: Sequence[str], get: Sequence[str]) -> Verdict:
    """Read-only. Same function the real send uses, so the answers agree."""

    snap, state = desk.snap, desk.state
    validate_offer(snap, state, partner, give, get)
    _gate_trade(snap, state, partner)
    check_roster_room(snap, state, snap.user_team.tid, give, get)
    _draft_fit(snap, state, snap.user_team.tid, partner, give, get)
    return desk.verdict(partner, give, get)


def send_trade(
    em: Emitter, desk: TradeDesk, partner: str, give: Sequence[str], get: Sequence[str]
) -> tuple[Verdict, dict[str, Any] | None]:
    snap, state = desk.snap, desk.state
    validate_offer(snap, state, partner, give, get)
    _gate_trade(snap, state, partner)
    check_roster_room(snap, state, snap.user_team.tid, give, get)
    _draft_fit(snap, state, snap.user_team.tid, partner, give, get)
    key = offer_key(partner, give, get)
    if key in state.offer_keys:
        raise GameError("duplicate_offer", "You already made that offer this week.")
    verdict = desk.verdict(partner, give, get)
    user = snap.user_team.tid
    if verdict.decision == "accept":
        trade = execute_trade(em, user, partner, give, get, key=key, source="user_offer")
        return verdict, trade
    kind = "trade_counter" if verdict.decision == "counter" else "trade_reject"
    em.emit(state.week, "user", kind, key=key, team=partner, give=list(give), get=list(get),
            reason=verdict.reason_code)
    return verdict, None


# -------------------------------------------------------------------- inbox


def respond_offer(
    em: Emitter, desk: TradeDesk, offer_id: str, action: str, make_room: str | None = None, make_room_to: str = "cut"
) -> dict[str, Any] | None:
    """Answer an AI offer. Accepting one that would push the roster past the limit is not a dead end: name a ``make_room``
    player (cut, or IR / taxi via ``make_room_to``, as in ``move_player``) and the room is made and the trade done together;
    with no ``make_room`` it still answers ``roster_full``. A ``make_room`` that is not needed is ignored."""

    state, snap = em.state, em.snap
    if action not in ("accept", "decline"):
        raise ValueError("action must be 'accept' or 'decline'.")
    offer = next((o for o in state.offers if o["id"] == offer_id), None)
    if offer is None:
        raise GameError("offer_invalid", "That offer is already settled: you answered it, or it ran out. Check your roster and trades for the result.")
    if action == "decline":
        em.emit(state.week, "user", "inbox_response", id=offer_id, action="decline")
        return None
    user, ai = snap.user_team.tid, offer["team"]
    closed = trade_window(snap, state)
    if closed:
        raise GameError(closed, "Trading is closed.")
    if state.trades_made[ai] >= AI_SEASON_TRADE_CAP:
        raise GameError("partner_trade_limit", "That team has made all the trades it will this season.")
    ai_gives, ai_gets = offer["give"], offer["get"]  # from the AI's side
    def owns(tid: str, pid: str) -> bool:
        return state.pick_owner.get(pid) == tid if is_pick_id(pid) else state.where(tid, pid) is not None

    if not all(owns(ai, p) for p in ai_gives) or not all(owns(user, p) for p in ai_gets):
        raise GameError("offer_invalid", "Those players have moved, so the offer is off.")
    for pid in [*ai_gives, *ai_gets]:  # a draft: the pick on the clock is in no deal, even one that was made before it got there
        refused = draft_slots.refusal(snap, state, pid)
        if refused:
            raise GameError("offer_invalid", "That pick is on the clock now, so the offer is off.")
    _draft_fit(snap, state, user, ai, ai_gets, ai_gives)
    try:
        check_roster_room(snap, state, user, ai_gets, ai_gives)
        room = None
    except GameError as err:
        if make_room is None or err.code != "roster_full":
            raise
        # One extra spot is enough: the player made room must stay on the roster side of the check, so re-run it as if he had left.
        if make_room in ai_gets or state.where(user, make_room) != "roster":
            raise ValueError("Pick a player on your active roster to make room.") from err
        check_roster_room(snap, state, user, [*ai_gets, make_room], ai_gives)
        room = _make_room(em, user, make_room, make_room_to, exclude=ai_gets)
    em.emit(state.week, "user", "inbox_response", id=offer_id, action="accept")
    trade = execute_trade(em, ai, user, ai_gives, ai_gets, key="", source="ai_offer")
    if room:
        trade = {**trade, "made_room": room}
    return trade


__all__ = [
    "validate_lineup", "set_lineup", "auto_lineup", "set_auto_manage", "lineup_warnings", "queue_claim", "cancel_claim",
    "cut_player", "over_by", "check_roster_room", "preview_trade", "send_trade", "respond_offer", "execute_trade", "enforce_roster_cap",
]
