"""Startup snake draft: the AI pick model and the user's draft commands.

AI pick (per team, per pick):
    score = value x team-specific taste noise + positional need + persona bias
then **sample** from the top few with Gumbel noise seeded by ``(seed, pick)``,
under hard rules (no K before the last rounds, QB/TE caps, never leave a
starter slot unfillable). That yields realistic reaches and falls instead of
everyone taking exact ADP. The user's auto-pick is the same score with no noise
(best value for need), so "best available for my need" is one definition.

Events emitted: ``draft_pick`` {n, round, team, pid, auto}, ``draft_queue`` {pids}.
"""

from __future__ import annotations

import math
from typing import Any, Mapping

import numpy as np

from modules.sim.game_caps import position_cap
from modules.sim.game_eval import Evaluator
from modules.sim.game_setup import draft_order, pick_round
from modules.sim.game_state import Emitter, GameState
from modules.sim.game_types import SINGLETON_POSITIONS, GameError, GameSnapshot, headshot_id
from modules.sim.rng import WorldRng
from modules.sim.types import FLEX_ORDER, FLEX_SLOTS, GAME_POSITIONS, GAME_STRICT_SLOTS

WINDOW = 40  # candidates considered per pick (by ADP)
POSITION_CAP = {"QB": 3, "TE": 3, "K": 1, "DEF": 1, "RB": 9, "WR": 9}
K_LAST_ROUNDS = 3  # kickers and defenses only in the final rounds
QUEUE_MAX = 30

# persona -> (taste sigma, need weight, age preference, top-k, temperature)
# age preference > 0 favors young players, < 0 favors vets.
PERSONA_DRAFT: dict[str, tuple[float, float, float, int, float]] = {
    "contender": (0.10, 1.0, -0.8, 5, 3.0),
    "rebuilder": (0.12, 0.8, 0.7, 5, 3.0),
    "value_shark": (0.06, 0.5, 0.0, 4, 2.0),
    "youth_hoarder": (0.12, 0.8, 1.2, 5, 3.0),
    "specialist": (0.12, 0.9, 0.0, 5, 3.0),
    "passive": (0.05, 0.6, 0.0, 4, 1.5),
    "chaos": (0.30, 0.7, 0.0, 6, 5.0),
}
_DEFAULT_DRAFT = (0.10, 0.8, 0.0, 5, 3.0)


class DraftContext:
    def __init__(self, snapshot: GameSnapshot, state: GameState) -> None:
        self.snap = snapshot
        self.state = state
        self.order = getattr(snapshot, "_draft_order", None)
        if self.order is None:
            self.order = draft_order(snapshot)
            object.__setattr__(snapshot, "_draft_order", self.order)
        if snapshot.settings.dtrade_v:  # the owner of each slot, not the slot's first holder (modules/sim/draft_slots.py)
            from modules.sim import draft_slots

            self.order = draft_slots.effective_order(snapshot, state, self.order)
        self.by_adp = getattr(snapshot, "_by_adp", None)
        if self.by_adp is None:
            self.by_adp = sorted(snapshot.players, key=lambda p: (snapshot.players[p].adp, p))
            object.__setattr__(snapshot, "_by_adp", self.by_adp)
        self.rng = WorldRng(0)
        self._noise: dict[str, np.ndarray] = {}
        self.ev = Evaluator(snapshot, state)

    # persistent per-team "taste": the same team always likes the same players
    def noise(self, tid: str, seed: int) -> np.ndarray:
        if tid not in self._noise:
            idx = [t.tid for t in self.snap.teams].index(tid)
            self._noise[tid] = WorldRng(seed).stream(0, "draft", 1000 + idx).standard_normal(len(self.snap.pids))
        return self._noise[tid]

    @property
    def total(self) -> int:
        return len(self.order)

    def on_clock(self) -> str | None:
        i = self.state.pick_index
        return self.order[i] if i < self.total else None

    def taken(self) -> set[str]:
        return {p["pid"] for p in self.state.picks}

    def counts(self, tid: str) -> dict[str, int]:
        c = {p: 0 for p in GAME_POSITIONS}
        for pid in self.state.rosters[tid]:
            c[self.snap.players[pid].pos] += 1
        return c


def flex_shortage(slots: tuple[str, ...], counts: Mapping[str, int]) -> tuple[float, frozenset[str]]:
    """How many flex slots the roster cannot yet fill from players beyond the
    strict slots, and which positions could fill them. Narrowest flex first,
    like the lineup does."""

    surplus = {
        pos: max(0, counts.get(pos, 0) - sum(1 for s in slots if s == pos)) for pos in GAME_POSITIONS
    }
    short = 0
    eligible: set[str] = set()
    for slot in sorted((s for s in slots if s in FLEX_SLOTS), key=FLEX_ORDER.index):
        for pos in sorted(FLEX_SLOTS[slot], key=lambda p: -surplus[p]):
            if surplus[pos] > 0:
                surplus[pos] -= 1
                break
        else:
            short += 1
            eligible |= FLEX_SLOTS[slot]
    return float(short), frozenset(eligible)


def starter_shortage(slots: tuple[str, ...], counts: Mapping[str, int]) -> dict[str, float]:
    """How many starters at each position the roster still lacks. Flex slots
    count against the surplus beyond the strict slots."""

    strict = {pos: sum(1 for s in slots if s == pos) for pos in GAME_STRICT_SLOTS}
    short = {pos: float(max(0, strict.get(pos, 0) - counts.get(pos, 0))) for pos in GAME_POSITIONS}
    short["FLEX"] = flex_shortage(slots, counts)[0]
    return short


def _forced_positions(slots, counts, picks_left) -> set[str] | None:
    short = starter_shortage(slots, counts)
    total = sum(v for k, v in short.items())
    if total <= 0 or picks_left > total:
        return None
    forced = {pos for pos in GAME_POSITIONS if short[pos] > 0}
    if short["FLEX"] > 0:
        forced |= flex_shortage(slots, counts)[1]
    return forced


def _need_bonus(slots, counts, pos: str, rnd: int) -> float:
    strict = sum(1 for s in slots if s == pos)
    short = starter_shortage(slots, counts)
    flex_open, flex_pos = flex_shortage(slots, counts)
    if pos in flex_pos and flex_open > 0 and counts.get(pos, 0) >= strict:
        frac = 0.5
    elif strict:
        frac = short[pos] / strict
    else:
        frac = 0.0
    if frac <= 0 and pos in ("RB", "WR") and counts.get(pos, 0) < strict + 2:
        frac = 0.15  # first couple of bench spots
    damp = 0.4 if rnd <= 4 else 1.0  # early rounds: best player available
    return 10.0 * frac * damp


def _candidates(ctx: DraftContext, tid: str, n: int, limit: int = WINDOW) -> list[str]:
    snap, state = ctx.snap, ctx.state
    s = snap.settings
    rnd = pick_round(snap, n)
    counts = ctx.counts(tid)
    roster_n = len(state.rosters[tid])
    picks_left = s.rounds - roster_n
    if s.dtrade_v:  # a team may hold more or fewer picks than rounds: what is left is the slots it owns (this one included)
        from modules.sim import draft_slots

        picks_left = len(draft_slots._picks_held(snap, state, tid))
    forced = _forced_positions(s.slots, counts, picks_left)
    taken = ctx.taken()
    out = []
    for pid in ctx.by_adp:
        if pid in taken:
            continue
        pos = snap.players[pid].pos
        if forced is not None and pos not in forced:
            continue
        if pos in SINGLETON_POSITIONS and (rnd < s.rounds - K_LAST_ROUNDS + 1 or counts[pos] >= 1):
            continue
        if s.cap_v >= 1:  # one shared position limit (game_caps), the same one the AI's waiver planner holds
            cap = position_cap(s, pos)
        else:
            cap = POSITION_CAP.get(pos, 99) + (s.slots.count("SUPER_FLEX") if pos == "QB" else 0)
        if counts[pos] >= cap and (forced is None or pos not in forced):
            continue
        out.append(pid)
        if len(out) >= limit:
            break
    return out


def choose_pick(ctx: DraftContext, tid: str, n: int, seed: int, *, human: bool = False) -> str:
    """The pick ``tid`` makes at overall pick ``n`` (0-based). ``human=True`` is
    the user's auto-pick / hint: no taste noise, no sampling."""

    snap = ctx.snap
    team = snap.team(tid)
    sigma, need_w, age_pref, topk, temp = (
        (0.0, 1.0, 0.0, 1, 1.0) if human else PERSONA_DRAFT.get(team.persona_id, _DEFAULT_DRAFT)
    )
    cands = _candidates(ctx, tid, n)
    if not cands:  # nothing passed the rules (tiny pool): best remaining
        taken = ctx.taken()
        cands = [p for p in ctx.by_adp if p not in taken][:1]
        if not cands:
            raise GameError("pool_exhausted", "No players left to draft.")
    rnd = pick_round(snap, n)
    counts = ctx.counts(tid)
    noise = ctx.noise(tid, seed) if sigma > 0 else None
    scored = []
    for pid in cands:
        p = snap.players[pid]
        value = p.value * (math.exp(sigma * float(noise[snap.index[pid]])) if noise is not None else 1.0)
        need = need_w * _need_bonus(snap.settings.slots, counts, p.pos, rnd)
        persona = 28.0 * team.pos_bias.get(p.pos, 0.0) if not human else 0.0
        age = age_pref * snap.settings.policy.draft_age_mult * 5.0 * max(-1.0, min(1.0, (26.0 - p.age) / 4.0)) if not human else 0.0
        scored.append((value + need + persona + age, pid))
    scored.sort(key=lambda t: (-t[0], t[1]))
    if topk <= 1:
        return scored[0][1]
    top = scored[:topk]
    g = WorldRng(seed).stream(0, "draft", n).gumbel(size=len(top))
    best = max(range(len(top)), key=lambda i: (top[i][0] / temp + float(g[i]), -i))
    return top[best][1]


# --------------------------------------------------------------- commands


def _emit_pick(ctx: DraftContext, em: Emitter, tid: str, pid: str, auto: bool) -> dict[str, Any]:
    n = ctx.state.pick_index
    ev = em.emit(0, "user" if tid == ctx.snap.user_team.tid else tid, "draft_pick",
                 n=n, round=pick_round(ctx.snap, n), team=tid, pid=pid, auto=auto)
    return ev["payload"]


def run_ai_picks(ctx: DraftContext, em: Emitter, seed: int) -> list[dict[str, Any]]:
    """Resolve AI picks until the user is on the clock (or the draft ends)."""

    made = []
    user = ctx.snap.user_team.tid
    while ctx.state.pick_index < ctx.total:
        tid = ctx.order[ctx.state.pick_index]
        if tid == user:
            break
        pid = choose_pick(ctx, tid, ctx.state.pick_index, seed)
        made.append(_emit_pick(ctx, em, tid, pid, False))
    if ctx.snap.settings.dtrade_v and ctx.state.pick_index < ctx.total:  # the user is on the clock: an AI team may make an offer (game_draft_trade)
        from modules.sim import game_draft_trade

        game_draft_trade.maybe_offer(em, ctx.snap, ctx.state, seed)
    return made


def user_pick(ctx: DraftContext, em: Emitter, pid: str, seed: int, *, auto: bool = False) -> list[dict[str, Any]]:
    state = ctx.state
    if state.status != "drafting" or state.pick_index >= ctx.total:
        raise GameError("wrong_phase", "The draft is not in progress.", phase=state.status)
    user = ctx.snap.user_team.tid
    if ctx.order[state.pick_index] != user:
        raise GameError("not_your_turn", "An AI team is on the clock.")
    if pid not in ctx.snap.players:
        raise ValueError("Unknown player.")
    if pid in ctx.taken():
        raise GameError("player_taken", "That player has already been drafted.")
    made = [_emit_pick(ctx, em, user, pid, auto)]
    made.extend(run_ai_picks(ctx, em, seed))
    return made


# --- public-information helper (hint_v 1+) ----------------------------------------------------------------------------
# The hint and Auto-pick never read the hidden value. They take the best player by ADP (a public number every player is
# shown with) after three visible adjustments, measured in ADP spots: a position you still need is worth up to
# NEED_SPOTS, a player whose bye week your same-position starters already share is docked BYE_SPOTS each, and the shown
# letter grade breaks ties. The same legality rules as everyone's pick (no early K, position caps) apply.
NEED_SPOTS = 0.8  # ADP spots per unit of the existing need bonus (0..10, damped in the early rounds): at most 8 spots
BYE_SPOTS = 2.0  # ADP spots docked per same-position teammate sharing the candidate's bye week (at most two count)


def _bye_overlap(snap: GameSnapshot, state: GameState, tid: str, pid: str) -> int:
    bye = snap.bye_of(pid)
    if not bye or snap.players[pid].pos in SINGLETON_POSITIONS:
        return 0
    pos = snap.players[pid].pos
    return min(2, sum(1 for r in state.rosters[tid] if snap.players[r].pos == pos and snap.bye_of(r) == bye))


def public_scores(ctx: DraftContext, tid: str, n: int) -> list[tuple[tuple[float, int, str], str]]:
    """Legal candidates ranked best first by the public rule: (need/bye-adjusted ADP, shown grade, id)."""

    from modules.sim import game_grades as gg  # grades derive from the hidden value but are the noisy, shown quantity

    snap, state = ctx.snap, ctx.state
    rnd = pick_round(snap, n)
    counts = ctx.counts(tid)
    rows = []
    for pid in _candidates(ctx, tid, n):
        p = snap.players[pid]
        adj = p.adp - NEED_SPOTS * _need_bonus(snap.settings.slots, counts, p.pos, rnd) + BYE_SPOTS * _bye_overlap(snap, state, tid, pid)
        rows.append(((round(adj * 2) / 2, -gg.sort_key(snap, pid, state.view_no), pid), pid))
    rows.sort(key=lambda r: r[0])
    return rows


def choose_public(ctx: DraftContext, tid: str, n: int) -> str:
    rows = public_scores(ctx, tid, n)
    if rows:
        return rows[0][1]
    taken = ctx.taken()  # nothing passed the rules (tiny pool): best remaining by ADP
    left = [p for p in ctx.by_adp if p not in taken][:1]
    if not left:
        raise GameError("pool_exhausted", "No players left to draft.")
    return left[0]


def hint_reason(ctx: DraftContext, pid: str) -> str:
    """Plain words for why the hint is this player. Only public inputs are named."""

    snap, state = ctx.snap, ctx.state
    if pid in state.queue:
        return "Next on your queue"
    user = snap.user_team.tid
    p = snap.players[pid]
    counts = ctx.counts(user)
    if _need_bonus(snap.settings.slots, counts, p.pos, pick_round(snap, state.pick_index)) >= 4.0:
        base = f"Best available at your {p.pos} need, by ADP"
    else:
        base = "Best available by ADP"
    if _bye_overlap(snap, state, user, pid):
        base += f" (shares a bye with your {p.pos}s)"
    return base


# --- multi-factor advice (advice_v 1+) ---------------------------------------------------------------------------------
# One ranking behind the hint, Auto-pick and the "why" line. Everything is in ADP spots (a lower adjusted ADP is better):
#   value      the player's public ADP
#   need       a starting slot the roster still lacks (the same shortage the header's "need RB/TE" names), worth up to
#              ADVICE_NEED_SPOTS; the same position once its starters are filled is docked ADVICE_DEPTH_SPOTS while another
#              starter hole is open
#   scarcity   a run on the position (3+ of the last 8 picks) or a thin tier before your next pick, only for a need
#   bye/injury shared byes (BYE_SPOTS each) and weeks out at the start of the season (INJURY_SPOTS per week, capped)
# A need that is worth more than the value gap wins; a bigger value gap still wins and the "why" says so.
ADVICE_NEED_SPOTS = 1.6  # per unit of the need bonus (0..10): a full starter hole is worth 16 ADP spots late, 6.4 in rounds 1-4
ADVICE_DEPTH_SPOTS = 3.0  # docked for stacking a position whose starters are filled while another hole is open
ADVICE_RUN_WINDOW = 8
ADVICE_RUN_SPOTS = 1.0  # per pick at the position beyond two in the window (capped at 2.5)
ADVICE_THIN_SPOTS = 1.5  # fewer than two of the position will survive until your next pick
INJURY_SPOTS = 1.0  # per week out at the start of the season (capped at 6)


def _strict_short(snap: GameSnapshot, counts: Mapping[str, int]) -> dict[str, float]:
    return {pos: v for pos, v in starter_shortage(snap.settings.slots, counts).items() if pos != "FLEX" and v > 0}


def _picks_until_next(ctx: DraftContext, tid: str, n: int) -> int:
    for i in range(n + 1, len(ctx.order)):
        if ctx.order[i] == tid:
            return i - n
    return 0


def advice_rows(ctx: DraftContext, tid: str, n: int) -> list[dict[str, Any]]:
    """Legal candidates ranked best first, each with its adjusted ADP and the factors that moved it."""

    from modules.sim import game_grades as gg

    snap, state = ctx.snap, ctx.state
    rnd = pick_round(snap, n)
    counts = ctx.counts(tid)
    short = _strict_short(snap, counts)
    strict = {pos: sum(1 for s in snap.settings.slots if s == pos) for pos in GAME_POSITIONS}
    gap = _picks_until_next(ctx, tid, n)
    taken = ctx.taken()
    recent = [snap.players[p["pid"]].pos for p in state.picks[-ADVICE_RUN_WINDOW:]]
    avail_by_pos: dict[str, list[float]] = {}
    for pid in ctx.by_adp:
        if pid not in taken:
            avail_by_pos.setdefault(snap.players[pid].pos, []).append(snap.players[pid].adp)
    rows = []
    for pid in _candidates(ctx, tid, n):
        p = snap.players[pid]
        pos = p.pos
        f: dict[str, float] = {}
        bonus = _need_bonus(snap.settings.slots, counts, pos, rnd)
        is_need = short.get(pos, 0) > 0
        if is_need:
            f["need"] = -ADVICE_NEED_SPOTS * bonus
            run = max(0, recent.count(pos) - 2)
            if run:
                f["run"] = -min(2.5, ADVICE_RUN_SPOTS * run)
            horizon = n + 1 + gap
            if gap and sum(1 for a in avail_by_pos.get(pos, []) if a <= horizon) < 2 and "run" not in f:
                f["thin"] = -ADVICE_THIN_SPOTS
        elif short and strict.get(pos, 0) and counts.get(pos, 0) >= strict[pos] + 1:
            f["depth"] = ADVICE_DEPTH_SPOTS
        bye = _bye_overlap(snap, state, tid, pid)
        if bye:
            f["bye"] = BYE_SPOTS * bye
        if p.injury_weeks > 0:
            f["injury"] = min(6.0, INJURY_SPOTS * p.injury_weeks)
        adj = p.adp + sum(f.values())
        rows.append({"pid": pid, "adj": adj, "factors": f, "need": is_need,
                     "key": (round(adj * 2) / 2, -gg.sort_key(snap, pid, state.view_no), pid)})
    rows.sort(key=lambda r: r["key"])
    return rows


def advice_pick(ctx: DraftContext, tid: str, n: int) -> str | None:
    rows = advice_rows(ctx, tid, n)
    return rows[0]["pid"] if rows else None


def advice_reason(ctx: DraftContext, pid: str) -> str:
    """The hint's "why": names the factors that decided it, and when value overrides a need (or need beats value) says so."""

    snap, state = ctx.snap, ctx.state
    if pid in state.queue:
        return "Next on your queue"
    user = snap.user_team.tid
    rows = advice_rows(ctx, user, state.pick_index)
    top = next((r for r in rows if r["pid"] == pid), None)
    if top is None:
        return "Best available by ADP"
    p = snap.players[pid]
    short = _strict_short(snap, ctx.counts(user))
    need_list = "/".join(sorted(short, key=lambda k: -short[k]))
    by_value = min(rows, key=lambda r: (snap.players[r["pid"]].adp, r["pid"]))
    f = top["factors"]
    notes = []
    if "run" in f:
        notes.append(f"{p.pos} run under way")
    elif "thin" in f:
        notes.append(f"few {p.pos}s will last to your next pick")
    if "bye" in f:
        notes.append(f"shares a bye with your {p.pos}s")
    tail = f" ({'; '.join(notes)})" if notes else ""
    if top["need"]:
        if by_value["pid"] == pid:
            return f"Best value and fills your {p.pos} need{tail}"
        best = snap.players[by_value["pid"]]
        spots = max(1, round(p.adp - best.adp))
        return f"Takes your {p.pos} need over {best.name} ({best.pos}), who is only {spots} ADP spot{'s' if spots != 1 else ''} better{tail}"
    if short:
        near = next((r for r in rows if r["need"]), None)
        if near is not None:
            spots = max(1, round(snap.players[near["pid"]].adp - p.adp))
            return f"Value override: {spots} ADP spots clear of the best {snap.players[near['pid']].pos}, worth passing on your {need_list} need{tail}"
        return f"Best value; your {need_list} need has no good option here{tail}"
    return f"Best available by ADP{tail}"


AUTO_MODES = ("team", "value")


def choose_value(ctx: DraftContext, tid: str, n: int) -> str:
    """Best value left, ignoring roster need: the highest value (lowest public ADP once ``hint_v`` is on, the shown number)
    among the same legal candidates every pick uses (no early K, position caps)."""

    snap = ctx.snap
    cands = _candidates(ctx, tid, n)
    if not cands:  # nothing passed the rules (tiny pool): best remaining by ADP
        taken = ctx.taken()
        cands = [p for p in ctx.by_adp if p not in taken][:1]
        if not cands:
            raise GameError("pool_exhausted", "No players left to draft.")
    if snap.settings.hint_v:
        return min(cands, key=lambda pid: (snap.players[pid].adp, pid))
    return min(cands, key=lambda pid: (-snap.players[pid].value, pid))


def best_for_user(ctx: DraftContext, seed: int, mode: str = "team") -> str:
    """Queue first, else the chosen auto-draft mode: ``team`` (default) is the biggest roster need first, then best value
    (hint_v 1+: best ADP for need, public information only); ``value`` is the best value left, ignoring need."""

    if mode not in AUTO_MODES:
        raise ValueError("mode must be team or value.")
    taken = ctx.taken()
    for pid in ctx.state.queue:
        if pid in ctx.snap.players and pid not in taken:
            return pid
    user = ctx.snap.user_team.tid
    if mode == "value":
        return choose_value(ctx, user, ctx.state.pick_index)
    if ctx.snap.settings.advice:
        pid = advice_pick(ctx, user, ctx.state.pick_index)
        if pid is not None:
            return pid
    if ctx.snap.settings.hint_v:
        return choose_public(ctx, user, ctx.state.pick_index)
    return choose_pick(ctx, user, ctx.state.pick_index, seed, human=True)


def auto_for_user(ctx: DraftContext, em: Emitter, seed: int, mode: str = "team", once: bool = False) -> list[dict[str, Any]]:
    """Auto-pick for the user: until the draft ends, or (``once``) just the pick on the clock, which is what AUTO DRAFT
    and an expired pick clock use so the user can switch back to hand picks at any time."""

    if ctx.state.status != "drafting" or ctx.state.pick_index >= ctx.total:
        raise GameError("wrong_phase", "The draft is not in progress.", phase=ctx.state.status)
    made: list[dict[str, Any]] = []
    made.extend(run_ai_picks(ctx, em, seed))
    while ctx.state.pick_index < ctx.total:
        made.extend(user_pick(ctx, em, best_for_user(ctx, seed, mode), seed, auto=True))
        if once:
            break
    return made


PICK_CLOCK_SECONDS = 90  # the same 90 seconds the clients count down (lib/autoDraft.ts SIM_PICK_CLOCK_SECONDS)


def stamp_clock(ctx: DraftContext, em: Emitter, now: float) -> None:
    """Record, with the game, the moment the user's pick went on the clock. Called by the API after every command that can change
    whose turn it is (create, a pick, auto picks), never by a read, and a no-op when it is not the user's turn or already stamped."""

    state = ctx.state
    if state.status != "drafting" or ctx.on_clock() != ctx.snap.user_team.tid:
        return
    if state.draft_clock and state.draft_clock.get("n") == state.pick_index:
        return
    em.emit(0, "user", "draft_clock", n=state.pick_index, at=float(now))


def clock_view(ctx: DraftContext, now: float) -> dict[str, Any] | None:
    """The user's pick clock for the payload, as seconds (safe against a wrong device clock; only the server clock is compared).
    None when it is not the user's turn or the save predates the stamp (the client then runs its own clock, as before).

    Away rule: this is a solo draft with nobody waiting. A clock that ran out while the person was away is not honoured, and
    opening the page never drafts for them: they get a fresh full clock (``away`` true). Reading does not re-stamp, so the
    same full clock is offered on every reopen until they pick. The client keeps its own rule while the page is open: at zero it
    makes one auto pick (queue first, then the chosen mode)."""

    state = ctx.state
    clock = state.draft_clock
    if state.status != "drafting" or ctx.on_clock() != ctx.snap.user_team.tid or not clock or clock.get("n") != state.pick_index:
        return None
    elapsed = now - float(clock["at"])
    if elapsed < 0 or elapsed >= PICK_CLOCK_SECONDS:  # a server clock step back, or time ran out while away
        return {"seconds_left": PICK_CLOCK_SECONDS, "total": PICK_CLOCK_SECONDS, "away": elapsed >= PICK_CLOCK_SECONDS}
    return {"seconds_left": max(1, PICK_CLOCK_SECONDS - int(elapsed)), "total": PICK_CLOCK_SECONDS, "away": False}


def auto_draft_view(state: GameState) -> dict[str, Any]:
    return dict(state.auto_draft) if state.auto_draft else {"on": False, "mode": "team"}


def set_auto_draft(ctx: DraftContext, em: Emitter, on: bool, mode: str) -> None:
    """Save the Auto draft switch with the game. Validates the mode; a repeat of the saved value emits nothing (safe on a double tap)."""

    if mode not in AUTO_MODES:
        raise ValueError("mode must be team or value.")
    if ctx.state.status != "drafting":
        raise GameError("wrong_phase", "The draft is over.", phase=ctx.state.status)
    if auto_draft_view(ctx.state) == {"on": bool(on), "mode": mode}:
        return
    em.emit(0, "user", "draft_auto_set", on=bool(on), mode=mode)


def set_queue(ctx: DraftContext, em: Emitter, pids: list[str]) -> None:
    if len(pids) > QUEUE_MAX:
        raise ValueError(f"queue holds at most {QUEUE_MAX} players")
    seen: list[str] = []
    for pid in pids:
        pid = str(pid)
        if pid not in ctx.snap.players:
            raise ValueError("Unknown player in queue.")
        if pid not in seen:
            seen.append(pid)
    em.emit(0, "user", "draft_queue", pids=seen)


# ----------------------------------------------------------------- recap

_LETTERS = ("A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-", "F")


def _letter(rank: int, n: int) -> str:
    frac = rank / max(1, n - 1)
    return _LETTERS[min(len(_LETTERS) - 1, int(frac * (len(_LETTERS) - 1) + 0.5))]


def draft_recap(snap: GameSnapshot, state: GameState) -> dict[str, Any]:
    ev = Evaluator(snap, state)
    picks = []
    for p in state.picks:
        player = snap.players[p["pid"]]
        picks.append({
            "pick_no": p["n"] + 1, "round": p["round"], "team_id": p["team"], "player_id": p["pid"],
            "headshot_id": headshot_id(p["pid"]), "name": player.name, "pos": player.pos, "adp": player.adp,
            "value_over_adp": round((p["n"] + 1) - player.adp, 1), "auto": p["auto"],
        })
    totals = {t.tid: ev.lineup_total(state.rosters[t.tid]) for t in snap.teams}
    # hint_v 1+: the tiebreak depth is the public projection, not the hidden value (a team grade must not reveal it)
    depth = {t.tid: sum((snap.players[p].mean * 5.0 if snap.settings.hint_v else snap.players[p].value) for p in state.rosters[t.tid]) for t in snap.teams}
    ranked = sorted(snap.tids, key=lambda t: (-(totals[t] + 0.02 * depth[t]), t))
    def with_player(pick: dict[str, Any] | None) -> dict[str, Any] | None:
        # The UI reads ``pick.player`` (same brief shape as the recap's other player mentions).
        if pick is None:
            return None
        p = snap.players[pick["player_id"]]
        return {**pick, "player": {"id": pick["player_id"], "headshot_id": headshot_id(pick["player_id"]),
                                   "name": p.name, "pos": p.pos, "team": p.nfl_team}}

    teams = []
    for rank, tid in enumerate(ranked):
        mine = [p for p in picks if p["team_id"] == tid]
        teams.append({
            "team_id": tid, "name": snap.team(tid).name, "is_you": snap.team(tid).is_user,
            "grade": _letter(rank, len(ranked)), "rank": rank + 1,
            "starter_projection": round(totals[tid], 1),
            "best_pick": with_player(max(mine, key=lambda x: (x["value_over_adp"], -x["pick_no"]), default=None)),
            "worst_pick": with_player(min(mine, key=lambda x: (x["value_over_adp"], x["pick_no"]), default=None)),
        })
    you = snap.user_team.tid
    return {
        "picks_value": picks, "teams": teams,
        "your_team": next(t for t in teams if t["team_id"] == you),
    }


__all__ = [
    "DraftContext", "choose_pick", "run_ai_picks", "user_pick", "auto_for_user", "best_for_user",
    "set_queue", "draft_recap", "choose_public", "public_scores", "hint_reason", "advice_reason", "advice_rows", "advice_pick", "starter_shortage",
]
