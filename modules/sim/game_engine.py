"""The weekly step engine: resolve ONE week from the current state.

``advance`` runs the user-visible Advance: validate, then ``run_week`` for the
current week (waivers in priority order, AI trades, lineups, scoring, injuries,
standings, playoff seeding/rounds, next week's AI offers), then, if the user is
out of the playoffs, the remaining playoff weeks in the same call. Every step
appends events through the ``Emitter``; the state is only ever changed by the
fold in ``game_state``, so a resumed game and a replayed game agree.

Engine events: ``waiver_result``, ``trade`` (source ``ai_ai``), ``drop``,
``lineup_set`` (AI teams, and the user's auto-fills), ``week_scored``,
``injury``, ``playoff_seeded``, ``inbox_offer``, ``season_complete``,
``week_advanced`` (carries the recap and always closes a week).
"""

from __future__ import annotations

from typing import Any, Callable, Collection, Mapping, Sequence

from modules.sim import depth_incumbency
from modules.sim import game_dynasty as dyn
from modules.sim import game_grades
from modules.sim.game_awards import week_awards
from modules.sim.game_actions import ai_manage_reserves, execute_trade
from modules.sim import game_autosub as autosub
from modules.sim import game_gameday as gameday
from modules.sim import game_block as blockmod
from modules.sim.game_ai import (
    MAX_AI_TRADES_PER_WEEK,
    MAX_OFFERS_PER_WEEK,
    PARTNERS_PER_SEARCH,
    TradeDesk,
    ai_lineup,
    ai_waiver_claim,
    offer_message,
)
from modules.sim.game_ai_depth import ai_waiver_claims, depth_adds, holes
from modules.sim.game_draft import draft_recap
from modules.sim import game_moves
from modules.sim import game_wire as wire
from modules.sim.game_eval import Evaluator, team_params
from modules.sim.game_posture import update_posture
from modules.sim.game_scoring import PlayerWeek, ScoringModel, get_model
from modules.sim.game_state import apply_swaps as autosub_swaps
from modules.sim.game_lineup_plan import auto_sets
from modules.sim.game_state import Emitter, GameState, managed_tids, no_ai_trades, switch_on, untouchable
from modules.sim import game_watch as watch
from modules.sim.game_usage import group_factors
from modules.sim.game_types import GameError, GameSnapshot, headshot_id, slot_positions
from modules.sim.injuries import draw_injury_type
from modules.sim.lineup import pick_lineup
from modules.sim.rng import WorldRng
from modules.sim.types import is_pick_id

INJURY_SEASON_ENDING = 0.06
INJURY_SEASON_ENDING_WEEKS = 9


# ------------------------------------------------------------------ scoring


class ScoringSession:
    """Season profiles and weekly draws for one game, via the scoring adapter.
    Every draw comes from a stream keyed by (seed, week, player), so it never
    depends on call order or on who else was drawn."""

    def __init__(self, snap: GameSnapshot, seed: int, model: ScoringModel) -> None:
        self.snap = snap
        self.seed = seed
        self.model = model
        self.rng = WorldRng(seed)
        self.scoring = snap.settings.scoring_settings
        self._profiles: dict[str, Any] = {}
        self._maps: dict[str, dict[str, Any]] = {}
        self._shocks: dict[tuple[str, int], dict[str, float]] = {}  # (NFL team, week) -> the team's shock (player-model-9+)
        self._slot_shocks: dict[tuple[str, int, str, int], dict[str, float]] = {}  # (NFL team, week, pos, rank) -> that slot's shock (player-model-10+)
        self._ranks: dict[str, int] | None = None  # pid -> 0-based rank by preseason projection among his NFL team's players of his position (player-model-10+)

    def _mapping(self, pid: str) -> dict[str, Any]:
        if pid not in self._maps:
            m = self.snap.players[pid].model_mapping()
            m["bye_week"] = self.snap.bye_of(pid)  # the game's schedule is the truth (0 = none)
            self._maps[pid] = m
        return self._maps[pid]

    def profile(self, pid: str) -> Any:
        if pid not in self._profiles:
            rng = self.rng.stream(0, "gprofile", self.snap.index[pid])
            self._profiles[pid] = self.model.profile(self._mapping(pid), rng)
        return self._profiles[pid]

    def healthy_profile(self, pid: str) -> Any:
        """cover_v 1: a team defense has no injuries (it is a unit, not a person): the profile with the injury weeks and events removed, bye kept."""

        key = ("healthy", pid)
        if key not in self._profiles:
            prof = self.model.healthy_profile(self.profile(pid))
            self._profiles[key] = prof
        return self._profiles[key]

    def week(self, pid: str, week: int, role_mult: float | None = None, no_injury: bool = False) -> PlayerWeek:
        """``role_mult``: the team-level role multiplier for this week (``Evaluator.role_mult``), passed only
        for models that resolve team roles (player-model-3+); older models never see it."""

        rng = self.rng.stream(week, "gscore", self.snap.index[pid])
        profile = self.healthy_profile(pid) if no_injury else self.profile(pid)
        mapping = self._week_mapping(pid, week)
        if role_mult is not None and self.model.team_roles:
            return self.model.week(mapping, profile, week, rng, self.scoring, role_mult=role_mult)
        return self.model.week(mapping, profile, week, rng, self.scoring)

    def _week_mapping(self, pid: str, week: int) -> dict[str, Any]:
        """The player mapping for one week's draw. player-model-9+: it carries ``team_shock``, the standard normal every player of his NFL team
        shares that week (same seed, same team, same week: the same number in every mode). Only the scoring draw gets it: the hidden expected
        points (``expected``), the projections and every AI decision read the plain mapping, so the shock stays a hidden outcome."""

        m = self._mapping(pid)
        if not getattr(self.model, "team_shock", False):
            return m
        team = str(self.snap.players[pid].nfl_team or "")
        if not team:
            return m
        if getattr(self.model, "slot_shock", False):
            pos, rank = self.snap.players[pid].pos, self._rank(pid)
            skey = (team, week, pos, rank)
            shock = self._slot_shocks.get(skey)
            if shock is None:
                shock = self._slot_shocks[skey] = self.model.shock(self.seed, team, week, pos, rank)
            return {**m, **shock} if shock else m
        key = (team, week)
        shock = self._shocks.get(key)
        if shock is None:
            shock = self._shocks[key] = self.model.shock(self.seed, team, week)
        return {**m, **shock}

    def _rank(self, pid: str) -> int:
        """The player's 0-based rank by preseason projection among his NFL team's players of his position (ties by id): the pass-catcher slot he holds."""

        if self._ranks is None:
            groups: dict[tuple[str, str], list[str]] = {}
            for q in self.snap.pids:
                pl = self.snap.players[q]
                if pl.nfl_team:
                    groups.setdefault((str(pl.nfl_team), pl.pos), []).append(q)
            ranks: dict[str, int] = {}
            for members in groups.values():
                members.sort(key=lambda q: (-float(self.snap.players[q].mean or 0.0), q))
                ranks.update({q: i for i, q in enumerate(members)})
            self._ranks = ranks
        return self._ranks.get(pid, 99)

    def game_day(self, pid: str, week: int) -> str:
        """The public game-day label of the week (status_v; player-model-10+), "" when the model has none."""

        if not getattr(self.model, "game_day", False):
            return ""
        return self.model.game_day_label(self.profile(pid), week)

    def truth_out(self, pid: str, week: int) -> bool:
        """HIDDEN (engine only): does the model keep him out of this game? Never reaches a view, an AI decision or a projection."""

        return bool(getattr(self.model, "game_day", False)) and self.model.truth_out(self.profile(pid), week)

    def run_after(self, pid: str, week: int) -> int:
        return int(self.model.run_after(self.profile(pid), week))

    def expected(self, pid: str, week: int, role: Any) -> float:
        """Hidden expected points for the week under ``role`` (world_v usage cap only; adapter models that give it)."""

        fn = getattr(self.model, "expected", None)
        return float(fn(self._mapping(pid), self.profile(pid), week, role)) if fn else 0.0

    def weeks_out(self, pid: str, week: int, res: PlayerWeek) -> int:
        """Injury length: the player model's own decision when it gives one; the legacy
        random draw only for the labelled FallbackModel (replay safety for old saves)."""

        return res.out_weeks if res.out_weeks is not None else self.injury_weeks(pid, week)

    def injury_weeks(self, pid: str, week: int) -> int:
        rng = self.rng.stream(week, "ginjury", self.snap.index[pid])
        weeks = 1 + int(float(rng.random()) * 5)
        if float(rng.random()) < INJURY_SEASON_ENDING:
            weeks = INJURY_SEASON_ENDING_WEEKS
        return weeks


def session_for(snap: GameSnapshot, seed: int) -> ScoringSession:
    """One session per (snapshot, seed): profiles are cached on the snapshot."""

    session = getattr(snap, "_session", None)
    if session is None or session.seed != seed:
        session = ScoringSession(snap, seed, get_model(snap.scoring_model))
        object.__setattr__(snap, "_session", session)
    return session


# ----------------------------------------------------------------- standings


def _pct(rec: dict[str, float]) -> float:
    games = rec["w"] + rec["l"] + rec["t"]
    return (rec["w"] + 0.5 * rec["t"]) / games if games else 0.0


def rank_teams(snap: GameSnapshot, state: GameState) -> list[str]:
    """Standings order (and playoff seeding): win pct first, then the game's
    ``tiebreaker``.

    ``points_for`` (default, like Sleeper): points for, then head-to-head among
    the tied group, then fewer points against, then the fixed coin.
    ``head_to_head`` (what saves from before the setting use): head-to-head
    among the tied group, then points for, then the coin."""

    pct = {t: round(_pct(state.stand[t]), 9) for t in snap.tids}
    groups: dict[float, list[str]] = {}
    for t in snap.tids:
        groups.setdefault(pct[t], []).append(t)

    def h2h(t: str, group: list[str]) -> float:
        if len(group) < 2:
            return 0.0
        wins = games = 0.0
        for opp in group:
            if opp == t:
                continue
            w, l, ties = state.h2h[t].get(opp, [0, 0, 0])
            wins += w + 0.5 * ties
            games += w + l + ties
        return wins / games if games else 0.0

    legacy = snap.settings.tiebreaker == "head_to_head"
    key = {}
    for group in groups.values():
        for t in group:
            rec = state.stand[t]
            if legacy:
                key[t] = (-pct[t], -h2h(t, group), -rec["pf"], snap.team(t).coin)
            else:
                key[t] = (-pct[t], -round(rec["pf"], 6), -h2h(t, group), round(rec["pa"], 6), snap.team(t).coin)
    return sorted(snap.tids, key=lambda t: key[t])


def waiver_order(snap: GameSnapshot, state: GameState) -> list[str]:
    """Worst record first (ties: fewer points, then the coin reversed)."""

    return sorted(
        snap.tids,
        key=lambda t: (_pct(state.stand[t]), state.stand[t]["pf"], -snap.team(t).coin),
    )


def bracket_slots(seeds: Sequence[str]) -> list[str | None]:
    size = 1
    while size < len(seeds):
        size *= 2
    order = [1]
    while len(order) < size:
        total = len(order) * 2 + 1
        order = [x for s in order for x in (s, total - s)]
    return [seeds[s - 1] if s <= len(seeds) else None for s in order]


def play_round(
    alive_before: Sequence[str | None], scores: Mapping[str, float], seeds: Sequence[str], rnd: int, total_rounds: int,
) -> tuple[list[dict[str, Any]], list[str | None], dict[str, str]]:
    """One playoff round: ``(games, alive_next, eliminated)``. A team paired with None has a bye; a tie goes to the better seed.
    The one rule for a bracket round, used by the weekly run and by the season's what-if answers (game_counterfactual)."""

    games: list[dict[str, Any]] = []
    alive_next: list[str | None] = []
    eliminated: dict[str, str] = {}
    for i in range(0, len(alive_before), 2):
        a, b = alive_before[i], alive_before[i + 1]
        if a is None or b is None:
            alive_next.append(a or b)
            continue
        sa, sb = scores[a], scores[b]
        winner = a if (sa > sb or (sa == sb and seeds.index(a) < seeds.index(b))) else b
        loser = b if winner == a else a
        games.append({"home": a, "away": b, "home_pts": sa, "away_pts": sb, "winner": winner})
        alive_next.append(winner)
        eliminated[loser] = (
            "runner_up" if rnd == total_rounds else
            "semifinal" if rnd == total_rounds - 1 and total_rounds >= 2 else f"lost_round_{rnd}"
        )
    return games, alive_next, eliminated


def standing_rows(snap: GameSnapshot, state: GameState) -> list[dict[str, Any]]:
    order = rank_teams(snap, state)
    s = snap.settings
    seeded = state.playoff["seeds"] if state.playoff else []
    rows = []
    for i, tid in enumerate(order):
        rec = state.stand[tid]
        team = snap.team(tid)
        label = None
        if state.playoff:
            label = state.playoff["results"].get(tid, "missed")
        rows.append({
            "rank": i + 1, "team_id": tid, "name": team.name, "owner": team.owner, "is_you": team.is_user,
            "persona_id": team.persona_id, "wins": int(rec["w"]), "losses": int(rec["l"]), "ties": int(rec["t"]),
            "pf": round(rec["pf"], 1), "pa": round(rec["pa"], 1), "streak": state.streak[tid],
            "seed": (seeded.index(tid) + 1) if tid in seeded else None,
            "playoff_status": _playoff_status(state, tid, i + 1, s.playoff_teams, label),
        })
    return rows


def annotate_rank_movement(standings: list[dict[str, Any]], prev: Sequence[dict[str, Any]] | None) -> list[dict[str, Any]]:
    """Presentation only: add ``rank_prev`` / ``rank_delta`` to each standings row (delta > 0 = moved UP that many places).

    ``prev`` is the previous week's standings rows. With no previous table (week 1, a real-league week, a team
    missing from it) the row carries ``rank_prev``/``rank_delta`` = None: no movement is ever invented. Ranks are the
    tie-broken table order, so two teams never share one; "no change" is a delta of 0."""
    before = {r["team_id"]: r.get("rank") for r in (prev or ()) if r.get("team_id")}
    for r in standings:
        old = before.get(r.get("team_id"))
        r["rank_prev"] = old if isinstance(old, int) else None
        r["rank_delta"] = (old - r["rank"]) if isinstance(old, int) and isinstance(r.get("rank"), int) else None
    return standings


def ensure_rank_movement(recap: dict[str, Any] | None, state: GameState) -> dict[str, Any] | None:
    """Old saves: a stored regular-season recap without movement gets it derived from the previous week's stored
    standings (the same rule ``run_week`` uses for new weeks). Idempotent; returns a shallow copy when it changes."""
    if not recap or recap.get("kind") != "regular":
        return recap
    rows = recap.get("standings") or []
    if not rows or any("rank_delta" in r for r in rows):
        return recap
    prev = (state.recaps.get(str(int(recap["week"]) - 1)) or {}).get("standings")
    return {**recap, "standings": annotate_rank_movement([dict(r) for r in rows], prev)}


def _playoff_status(state: GameState, tid: str, rank: int, spots: int, label: str | None) -> str:
    if state.playoff is not None:
        if label == "champion":
            return "champion"
        if label == "missed":
            return "out"
        return "alive" if tid in state.playoff["alive"] else "eliminated"
    return "in" if rank <= spots else "out"


def user_alive(snap: GameSnapshot, state: GameState) -> bool:
    return bool(state.playoff) and snap.user_team.tid in state.playoff["alive"]


# --------------------------------------------------------------------- weeks


def _brief(snap: GameSnapshot, pid: str | None, season: int | None = None) -> dict[str, Any] | None:
    if not pid:
        return None
    if is_pick_id(pid):
        _, season, rnd, orig = pid.split(":", 3)
        name = f"round {rnd} pick of this draft" if snap.settings.dtrade_v and int(season) == int(snap.settings.start_year) else f"{season} round {rnd} pick"
        return {"id": pid, "kind": "pick", "headshot_id": None, "name": name, "pos": "PICK",
                "team": snap.team(orig).name}
    p = snap.players[pid]
    out = {"id": pid, "headshot_id": headshot_id(pid), "name": p.name, "pos": p.pos, "team": p.nfl_team}
    if season is not None:  # the shown letter grade (presentation only): recap rows render it, so they must carry it
        out.update(game_grades.grade_fields(snap, pid, season))
    return out


def check_can_advance(snap: GameSnapshot, state: GameState) -> None:
    if state.status == "drafting":
        raise GameError("wrong_phase", "Finish the draft first.", phase="draft")
    if state.status == "complete":
        raise GameError("season_complete", "The season is over.")
    if state.status == "offseason":
        raise GameError("wrong_phase", "The season is over: finish the offseason first.", phase="offseason")
    over = len(state.rosters[snap.user_team.tid]) - snap.settings.roster_limit
    if over > 0 and not snap.settings.soft_limit:  # limit_v 1+: over the limit only blocks adding players (game_actions.roster_room)
        raise GameError("roster_over_limit", f"Cut {over} player(s) before advancing.", cuts_needed=over)


def fill_empty_slots(em: Emitter, ev: Evaluator, tid: str, week: int) -> list[str]:
    """Slots left empty (a starter was cut/dropped/traded) get the best eligible
    healthy bench player. Returns the slots filled."""

    state, snap = em.state, em.snap
    lineup = [list(r) for r in state.lineups[tid]]
    used = {pid for _, pid in lineup if pid}
    filled = []
    for row in lineup:
        if row[1] is not None:
            continue
        cands = sorted(
            (p for p in state.rosters[tid]
             if p not in used and snap.players[p].pos in slot_positions(row[0]) and ev.status(p, week) == "healthy"),
            key=lambda p: (-ev.ros_mean(p), p),
        )
        if cands:
            row[1] = cands[0]
            used.add(cands[0])
            filled.append(row[0])
    if filled:
        em.emit(week, "engine", "lineup_set", team=tid, slots=lineup, auto=True)
    return filled


def _claim_reason(snap: GameSnapshot, state: GameState, tid: str, c: dict[str, Any]) -> str:
    """Why a claim cannot go through right now ("" when it can)."""

    roster = state.rosters[tid]
    add, drop = c["add"], c.get("drop")
    limit = snap.settings.roster_limit
    if add in state.owner_map():
        return "taken"
    if state.no_team(add):
        return "no_team"  # a real league: he was cut after the claim was put in
    if drop is not None and drop not in roster:
        return "drop_not_owned"
    if drop is not None and untouchable(state, tid, drop):
        return "untouchable"  # marked after the claim was put in: it does not run
    if len(roster) - (1 if drop else 0) + 1 > limit and not (
            snap.settings.soft_limit and len(roster) - (1 if drop else 0) + 1 <= len(roster)):
        return "roster_full"  # limit_v 1+: an add that does not grow an over-full roster (a swap) is fine
    return ""


def _settle_claim(em: Emitter, snap: GameSnapshot, state: GameState, week: int, people: set[str], tid: str, c: dict[str, Any],
                  reason: str, extra: dict[str, Any] | None = None) -> dict[str, Any]:
    """Write one claim's result and return its row for the week's recap. ``extra`` is the part only a league with its own waiver rule adds
    (``bid`` / ``paid`` / ``rolled``); the default rule passes none, so its events are exactly what they always were."""

    add, drop = c["add"], c.get("drop")
    start = c.get("start_slot")
    if start and snap.players[add].pos not in slot_positions(start):
        start = None
    em.emit(week, "user" if tid in people else "engine", "waiver_result",
            team=tid, add=add, drop=drop, ok=not reason, reason=reason,
            start_slot=start if not reason else None, claim_id=c.get("id"),
            **({"why": c["why"]} if c.get("why") and not reason else {}), **(extra or {}))
    return {
        "team_id": tid, "name": snap.team(tid).name, "is_you": snap.team(tid).is_user,
        "add": _brief(snap, add), "drop": _brief(snap, drop), "ok": not reason, "reason": reason,
        **({"bid": extra["bid"]} if extra and "bid" in extra else {}),
    }


def _resolve_waivers(em: Emitter, snap: GameSnapshot, state: GameState, seed: int, week: int, ai: bool = True) -> list[dict[str, Any]]:
    ev = Evaluator(snap, state)
    claims: dict[str, list[dict[str, Any]]] = {t: [] for t in snap.tids}
    for c in state.claims:
        claims[c["team"]].append(dict(c))
    # wire_v 1: the AI wants the free agents it wants whether or not the user queued them, and the claims below settle in waiver order.
    # Before it, the AI stepped around the user's targets, so the user won every contest whatever the priority.
    claimed = set() if snap.settings.wire_v >= 1 else {c["add"] for cs in claims.values() for c in cs}
    people = managed_tids(snap, state)
    rule = snap.settings.waiver_mode
    for tid in waiver_order(snap, state):
        if tid in people or not ai:  # ai=False: a real league that opened after a kickoff (real_week.py) lets the AI GMs claim nobody
            continue
        if snap.settings.ai_depth:  # ai_v 1: plan around byes and injuries, several claims when several holes open
            for c in ai_waiver_claims(ev, tid, week, seed, claimed):
                claims[tid].append(c)
                claimed.add(c["add"])
            continue
        c = ai_waiver_claim(ev, tid, week, seed, claimed)
        if c is not None:
            claims[tid].append(c)
            claimed.add(c["add"])
    if rule == "rolling":
        return _settle_rolling(em, snap, state, week, people, claims)
    if rule == "bidding":
        for tid in snap.tids:  # an AI GM's bid comes from its own claim and its own money, before anything about anybody else is looked at
            for c in claims[tid]:
                c["bid"] = int(c["bid"]) if "bid" in c else wire.ai_bid(snap, state, tid, c, week, seed)
        return _settle_bidding(em, snap, state, week, people, claims)
    out = []
    for tid in waiver_order(snap, state):
        for c in claims[tid]:
            out.append(_settle_claim(em, snap, state, week, people, tid, c, _claim_reason(snap, state, tid, c)))
    return out


def _settle_rolling(em: Emitter, snap: GameSnapshot, state: GameState, week: int, people: set[str], claims: dict[str, list[dict[str, Any]]]) -> list[dict[str, Any]]:
    """Rolling order: the first team in line that still has a claim waiting settles its next one; a claim that goes through sends the team
    to the back and the order is read again."""

    out = []
    while any(claims.values()):
        tid = next(t for t in wire.order(snap, state) if claims.get(t))
        c = claims[tid].pop(0)
        reason = _claim_reason(snap, state, tid, c)
        out.append(_settle_claim(em, snap, state, week, people, tid, c, reason, {} if reason else {"rolled": True}))
    return out


def _bid_reason(snap: GameSnapshot, state: GameState, tid: str, c: dict[str, Any]) -> str:
    return _claim_reason(snap, state, tid, c) or ("over_budget" if wire.left(snap, state, tid) < c["bid"] else "")


def _best_bid(heads: list[tuple[str, dict[str, Any]]], rank: dict[str, int]) -> tuple[str, dict[str, Any]]:
    """The claim to settle next: the highest bid, equal bids to the team that is worse in the standings."""

    tid, c = min(heads, key=lambda h: (-h[1]["bid"], rank[h[0]]))
    return tid, c


def _settle_bidding(em: Emitter, snap: GameSnapshot, state: GameState, week: int, people: set[str], claims: dict[str, list[dict[str, Any]]]) -> list[dict[str, Any]]:
    """Bidding: see modules/sim/game_wire.py. Each team's claims settle in its own order; among the claims every team has next, a claim that
    cannot go through (the money, the roster or the player is gone) is written off first, then the highest bid wins, equal bids to the worse team."""

    rank = {t: i for i, t in enumerate(waiver_order(snap, state))}
    out = []
    while any(claims.values()):
        heads = [(t, cs[0]) for t, cs in claims.items() if cs]
        failing = sorted(((rank[t], t, c, why) for t, c in heads if (why := _bid_reason(snap, state, t, c))), key=lambda r: r[:2])
        if failing:
            _, tid, c, why = failing[0]
            claims[tid].pop(0)
            out.append(_settle_claim(em, snap, state, week, people, tid, c, why, {"bid": c["bid"]}))
            continue
        tid, c = _best_bid(heads, rank)
        claims[tid].pop(0)
        out.append(_settle_claim(em, snap, state, week, people, tid, c, "", {"bid": c["bid"], "paid": c["bid"]}))
    return out


def _post_trade_cover(em: Emitter, snap: GameSnapshot, state: GameState, seed: int, week: int) -> None:
    """ai_v 1: after the week's AI trades, any AI team with a hole this week or next picks up cover (waiver order, one
    emergency pass; the wire is shared, so a free agent another team just took is gone)."""

    limit = snap.settings.roster_limit
    people = managed_tids(snap, state)
    for tid in waiver_order(snap, state):
        if tid in people:
            continue
        ev = Evaluator(snap, state)
        for c in ai_waiver_claims(ev, tid, week, seed, (), emergency_only=True):
            roster = state.rosters[tid]
            add, drop = c["add"], c.get("drop")
            if add in state.owner_map() or (drop is not None and drop not in roster) or len(roster) - (1 if drop else 0) + 1 > limit:
                continue
            em.emit(week, "engine", "waiver_result", team=tid, add=add, drop=drop, ok=True, reason="", start_slot=None,
                    claim_id=None, why=c.get("why", "injury"))
            ev = Evaluator(snap, state)


def _cover_user_holes(em: Emitter, snap: GameSnapshot, state: GameState, seed: int, W: int) -> list[dict[str, Any]]:
    """fill_v 1: Auto-manage fills a starting slot it cannot fill from your own roster (a lone kicker on his bye, a hurt TE with no backup) with the best free
    agent, by the rule the AI teams use (``ai_waiver_claims``, emergency only), so a passive player's lineup never goes out with an empty spot the league would
    have covered. Only when the game sets the lineup this week (``auto_sets``), only for a hole in THIS week, and only for a position where one of your own players is away that week (on a bye or out): a hole you made on purpose, like cutting every player of a position, stays yours. A player who could start in the coming
    weeks is never the one dropped, and a player marked untouchable never is. Returns the recap rows (each says in plain words what was done and why)."""

    user = snap.user_team.tid
    ev = Evaluator(snap, state)
    if not any(w == W for w, _slot in holes(ev, state.rosters[user], W)):
        return []
    rows: list[dict[str, Any]] = []
    limit = snap.settings.roster_limit
    for c in ai_waiver_claims(ev, user, W, seed, (), emergency_only=True):
        roster = state.rosters[user]
        add, drop = c["add"], c.get("drop")
        if not any(snap.players[x].pos == snap.players[add].pos and ev.status(x, W) != "healthy" for x in roster):
            continue  # only a position where one of YOUR players is away this week (bye or out); a shape you chose, like cutting every player of a position, stays yours
        if add in state.owner_map() or (drop is not None and drop not in roster) or len(roster) - (1 if drop else 0) + 1 > limit:
            continue
        if drop is not None:
            soon = {pid for w in range(W, W + 3) for _slot, pid in ev.best_lineup(roster, w)[0] if pid}
            if drop in soon or untouchable(state, user, drop):
                continue  # never a player who starts in the next weeks, never one you marked
        why = c.get("why", "injury")
        em.emit(W, "engine", "waiver_result", team=user, add=add, drop=drop, ok=True, reason="", start_slot=None, claim_id=None, why=why, auto=True)
        ev = Evaluator(snap, state)
        p = snap.players[add]
        cause = {"bye": "a starter is on his bye", "injury": "a starter is out"}.get(why, "a starting spot was empty")
        rows.append({
            "team_id": user, "name": snap.team(user).name, "is_you": True, "add": _brief(snap, add), "drop": _brief(snap, drop), "ok": True, "reason": "",
            "auto": True, "note": f"Auto-manage added {p.name} ({p.pos}) because {cause} and nobody on your roster could fill the spot.",
        })
    return rows


def _ai_trade_phase(em: Emitter, snap: GameSnapshot, state: GameState, seed: int, week: int) -> list[dict[str, Any]]:
    if week > snap.settings.trade_deadline_week or state.status != "in_season":
        return []
    if not switch_on(state, "ai_team_trades"):  # the commissioner's "AI GMs trade with each other" is off: no AI team to AI team deal (a deal with a person is not made here)
        return []
    rng = WorldRng(seed)
    n = len(snap.tids)
    order = rng.stream(week, "gtrade", 0).permutation(n)
    people = managed_tids(snap, state) | no_ai_trades(state)  # a seat whose person kept AI trades off takes no part, on either side
    done: set[str] = set()
    made: list[dict[str, Any]] = []
    for ti in order:
        if len(made) >= MAX_AI_TRADES_PER_WEEK:
            break
        tid = snap.tids[int(ti)]
        if tid in people or tid in done:
            continue
        params = team_params(snap, tid, state)
        if params.activity <= 0 or state.trades_made[tid] >= params.max_trades:
            continue
        r = rng.stream(week, "gtrade", 1 + int(ti))
        if r.random() > params.activity:
            continue
        partners = [
            snap.tids[int(j)] for j in r.permutation(n)
            if int(j) != int(ti) and snap.tids[int(j)] not in done and snap.tids[int(j)] not in people
        ][:PARTNERS_PER_SEARCH]
        desk = TradeDesk(Evaluator(snap, state), seed, week)
        found = desk.find_deal(tid, partners)
        if found is None:
            continue
        partner, give, get, _, _ = found
        execute_trade(em, tid, partner, give, get, key="", source="ai_ai")
        done.update((tid, partner))
        made.append({
            "team_a": tid, "team_b": partner, "give": [_brief(snap, p) for p in give],
            "get": [_brief(snap, p) for p in get],
        })
    return made


def generate_offers(em: Emitter, snap: GameSnapshot, state: GameState, seed: int, week: int, skip: Collection[str] = ()) -> int:
    """AI managers' offers to the user for ``week``: at most one per team and
    three league-wide, each one a deal the AI wants and the user is not robbed
    in. Unanswered offers expire at the next Advance.

    With a trade block (block_v 1+) and assets on it, a team first looks for a deal that asks for something blocked (and sends
    the position the user said they are looking for when it can), under the same rules as every offer; at most
    ``MAX_BLOCK_OFFERS`` of the week's offers come from the block, and with nothing blocked this is exactly the original search.
    ``skip`` names teams that make no offer (a shared league's teams that people run); empty in every single-player game."""

    s = snap.settings
    if week > s.regular_weeks or week > s.trade_deadline_week or state.seats:  # a shared league has no single user to offer to
        return 0
    rng = WorldRng(seed)
    user = snap.user_team.tid
    n = len(snap.tids)
    order = rng.stream(week, "goffer", 0).permutation(n)
    desk = TradeDesk(Evaluator(snap, state), seed, week)
    blocked = blockmod.user_block(snap, state)
    found: list[tuple[float, str, list[str], list[str], list[str], str | None]] = []
    for ti in order:
        tid = snap.tids[int(ti)]
        if tid == user or tid in skip:
            continue
        params = team_params(snap, tid, state)
        if params.activity <= 0 or state.trades_made[tid] >= params.max_trades:
            continue
        if rng.stream(week, "goffer", 1 + int(ti)).random() > 0.8 * params.activity:
            continue
        deal = None
        via: list[str] = []
        hint: str | None = None
        if blocked:
            best = None
            for h in sorted({v.get("looking_for") for v in blocked.values()}, key=lambda x: (x is None, x or "")):
                want = [p for p, v in blocked.items() if v.get("looking_for") == h]
                cand = desk.find_deal(tid, [user], to_user=True, want=want, give_pos=h)
                if cand is not None and (best is None or cand[3] + cand[4] > best[0][3] + best[0][4]):
                    best = (cand, want, h)
            if best is not None:
                deal, want, hint = best
                via = [p for p in deal[2] if p in blocked]
        if deal is None:
            deal = desk.find_deal(tid, [user], to_user=True)
        if deal is not None:
            _, give, get, ui, uj = deal
            found.append((ui + uj + (blockmod.BLOCK_OFFER_BONUS if via else 0.0), tid, give, get, via, hint))
    found.sort(key=lambda f: (-f[0], f[1]))
    picked: list[tuple[float, str, list[str], list[str], list[str], str | None]] = []
    from_block = 0
    for f in found:
        if len(picked) >= MAX_OFFERS_PER_WEEK:
            break
        if f[4]:
            if from_block >= blockmod.MAX_BLOCK_OFFERS:
                continue
            from_block += 1
        picked.append(f)
    for _, tid, give, get, via, hint in picked:
        message = offer_message(snap, tid)
        extra: dict[str, Any] = {}
        if via:
            message = blockmod.block_message(snap, tid, via, give, hint)
            extra["via_block"] = via
        em.emit(week, "engine", "inbox_offer", id=f"o{state.seq}", team=tid, give=give, get=get,
                expires_week=week, message=message, **extra)
    return len(picked)


def _fill_holes(em: Emitter, ev: Evaluator, tid: str) -> list[str]:
    """Before a new dynasty season: give an AI team a free agent for every starting
    slot nobody on its roster can fill (retirements can leave holes)."""

    from modules.sim.game_state import GameState  # noqa: F401 - typing only

    snap, state = em.snap, em.state
    added: list[str] = []
    if snap.settings.ai_depth:  # ai_v 1: also a healthy backup at every core position
        owned = state.owner_map()
        free = [p for p in snap.pids if p not in owned]
        for pid in depth_adds(ev, tid, 1, free):
            em.emit(1, "engine", "waiver_result", team=tid, add=pid, drop=None, ok=True, reason="", start_slot=None,
                    claim_id=None, why="depth")
            added.append(pid)
        return added
    for _ in range(len(snap.settings.slots)):
        best, _total = ev.best_lineup(state.rosters[tid], 1)
        vacant = sorted({pos for slot, pid in best if not pid for pos in slot_positions(slot)})
        if not vacant or len(state.rosters[tid]) >= snap.settings.roster_limit:
            break
        owned = state.owner_map()
        cands = sorted(
            (p for p in snap.pids if p not in owned and snap.players[p].pos in vacant),
            key=lambda p: (-ev.ros_mean(p), p),
        )
        if not cands:
            break
        em.emit(1, "engine", "waiver_result", team=tid, add=cands[0], drop=None, ok=True, reason="",
                start_slot=None, claim_id=None)
        added.append(cands[0])
    return added


def finish_draft(
    em: Emitter, snap: GameSnapshot, state: GameState, seed: int, *, closing: str = "draft_complete"
) -> dict[str, Any]:
    """Draft over: set every lineup, queue week-1 offers, start the season.
    (``closing`` is the event that starts week 1: a league import closes with
    ``league_start`` instead of ``draft_complete``; the fold treats both alike.)"""

    if snap.settings.status_v:  # status_v 1: who is listed for week 1 (a real league never has it and never touches the simulated model)
        session = session_for(snap, seed)
        if gameday.enabled(snap, session) and (labels := gameday.open_week(snap, state, session, 1)):
            em.emit(1, "engine", "game_day", labels=labels)
    ev = Evaluator(snap, state)
    for tid in snap.tids:
        slots, _ = ev.best_lineup(state.rosters[tid], 1)
        em.emit(1, "engine", "lineup_set", team=tid, slots=slots, auto=True)
    recap = draft_recap(snap, state)
    generate_offers(em, snap, state, seed, 1)
    em.emit(1, "engine", closing, recap=recap)
    return recap


def start_from_league(em: Emitter, snap: GameSnapshot, state: GameState, seed: int) -> dict[str, Any]:
    """Begin a game imported from a real league: load the frozen rosters, then
    the same week-1 setup a finished draft gets."""

    em.emit(0, "engine", "league_rosters")
    if snap.settings.mid_season and snap.mid_start:
        return start_midseason(em, snap, state, seed)
    return finish_draft(em, snap, state, seed, closing="league_start")


def start_midseason(em: Emitter, snap: GameSnapshot, state: GameState, seed: int) -> dict[str, Any]:
    """Pick up from the real league's current week: the played weeks and real standings first, then each team's real lineup
    (auto-set when the real one does not fit), the first week's offers, and the season opens at that week."""

    ms = snap.mid_start
    week = int(ms["week"])
    em.emit(0, "engine", "league_midseason", week=week, weeks=ms.get("weeks", []), stand=ms.get("stand"))
    ev = Evaluator(snap, state)
    real = ms.get("lineups") or {}
    for tid in snap.tids:
        slots = real.get(tid) or ev.best_lineup(state.rosters[tid], week)[0]
        em.emit(week, "engine", "lineup_set", team=tid, slots=slots, auto=tid not in real)
    recap = draft_recap(snap, state)
    generate_offers(em, snap, state, seed, week)
    em.emit(week, "engine", "midseason_start", week=week, recap=recap)
    return recap


def _team_score(lineup: Sequence[Sequence[Any]], pts: dict[str, float]) -> float:
    return round(sum(pts.get(pid, 0.0) for _, pid in lineup if pid), 2)


def _lineup_rows(
    snap: GameSnapshot, status_of: dict[str, str], lineup: Sequence[Sequence[Any]], roster: Sequence[str],
    played: dict[str, PlayerWeek], with_bench: bool, proj_of: Callable[[str], float] | None = None, season: int | None = None,
    marks: autosub.SubMarks | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    def row(slot: str | None, pid: str) -> dict[str, Any]:
        pw = played.get(pid)
        status = status_of[pid]
        out = {
            "slot": slot, "player": _brief(snap, pid, season), "pts": round(pw.points, 2) if pw else 0.0,
            # the projection the game showed for this week (what the lineup was set against), so a recap row never has to guess
            "proj": round(proj_of(pid), 2) if proj_of else None,
            "stats": dict(pw.stats) if pw and pw.stats else None,
            "flag": status if status != "healthy" else (None if pw else "inactive"),
        }
        if marks is not None and slot is not None:  # autosub (display only): the sub says whom he replaced, a starter nobody could replace says so
            if pid in marks.subs:
                was, reason = marks.subs[pid]
                out["sub_for"] = _brief(snap, was, season)
                out["sub_reason"] = reason
                out["sub_note"] = marks.note(was, reason)
            elif pid in marks.none:
                out["no_sub"] = True
        return out

    starters = [row(slot, pid) if pid else {"slot": slot, "player": None, "pts": 0.0, "stats": None, "flag": "empty", **({"no_sub": True} if marks is not None else {})}
                for slot, pid in lineup]
    started = {pid for _, pid in lineup if pid}
    bench = [row(None, pid) for pid in roster if pid not in started] if with_bench else []
    bench.sort(key=lambda r: (-r["pts"], r["player"]["id"]))
    return starters, bench


def _your_game(snap, ev, state, user, games, lineups, played, pts, status_of, ros_before, alive_before, kind, auto_filled, marks=None):
    mine = next((g for g in games if user in (g["home"], g["away"])), None)
    proj_of = lambda pid: ev.proj(pid, state.week)  # noqa: E731  (ev is the pre-week evaluator: the number shown going into the week)
    starters, bench = _lineup_rows(snap, status_of, lineups[user], state.rosters[user], played, True, proj_of, state.view_no, (marks or {}).get(user))
    if mine is None:
        if kind == "playoff" and user in alive_before:
            return {"result": "bye", "starters": starters, "bench": bench[:10]}
        return None
    optimal = pick_lineup(ev.plan, [(pts.get(p, 0.0), p, snap.players[p].pos) for p in state.rosters[user]])[1]
    opp = mine["away"] if mine["home"] == user else mine["home"]
    you_pts = mine["home_pts"] if mine["home"] == user else mine["away_pts"]
    opp_pts = mine["away_pts"] if mine["home"] == user else mine["home_pts"]
    if mine["winner"] is not None:
        result = "win" if mine["winner"] == user else "loss"
    else:
        result = "win" if you_pts > opp_pts + 1e-9 else "loss" if you_pts < opp_pts - 1e-9 else "tie"
    o_starters, _ = _lineup_rows(snap, status_of, lineups[opp], state.rosters[opp], played, False, proj_of, state.view_no, (marks or {}).get(opp))
    out = {
        "opponent_id": opp, "opponent_name": snap.team(opp).name, "your_pts": you_pts,
        "opp_pts": opp_pts, "result": result, "starters": starters, "bench": bench[:10],
        "opp_starters": o_starters, "optimal_pts": round(optimal, 2),
        "efficiency": round(you_pts / optimal, 4) if optimal > 0 else 1.0,
        "auto_filled_slots": auto_filled,
    }
    if snap.settings.wrapped_v:  # wrapped_v 1+: the points the user's bench scored (the recap lists only the top ten)
        out["bench_pts"] = round(sum(pw.points for pid, pw in played.items() if pid in state.rosters[user] and pid not in {p for _, p in lineups[user] if p}), 2)
    out["win_prob"] = _pre_week_win_prob(snap, ev, state, user, opp, lineups)
    rows = [r for r in starters if r["player"]]
    if rows:
        top = max(rows, key=lambda r: (r["pts"], r["player"]["id"]))
        out["mvp"] = {"player": top["player"], "pts": top["pts"]}
        gaps = [(ros_before[r["player"]["id"]] - r["pts"], r) for r in rows if r["flag"] is None]
        if gaps:
            gap, worst = max(gaps, key=lambda g: (g[0], g[1]["player"]["id"]))
            out["bust"] = {"player": worst["player"], "pts": worst["pts"], "expected": round(gap + worst["pts"], 1)}
    return out


def _pre_week_win_prob(snap, ev, state, user, opp, lineups) -> float | None:
    """The user's win chance going into the week, from the same projections the Home matchup card showed (display only)."""

    from modules.sim.game_home import _lineup_sd, _win_prob  # lazy: game_home imports this module

    try:
        W = state.week
        mine, theirs = lineups[user], lineups[opp]
        return round(_win_prob(ev.lineup_projection(mine, W), _lineup_sd(snap, ev, mine, W), ev.lineup_projection(theirs, W), _lineup_sd(snap, ev, theirs, W)), 3)
    except Exception:  # noqa: BLE001 - a display number must never stop a week from being played
        return None


def _covering(ev: Evaluator, key: tuple[str, str], pid: str, week: int) -> str | None:
    """The player filling in for ``pid`` in ``week`` (a vacated starter's role goes to one fill-in), or None."""

    for m in ev.book.groups[key]:
        r = ev.role(m.pid, week)
        if r is not None and r.kind == "fill_in" and r.covering == pid:
            return m.pid
    return None


def _starter_slot(ev: Evaluator, pid: str) -> tuple[tuple[str, str], int] | None:
    """``(group key, 1-based slot)`` when ``pid`` holds a starting slot of his NFL depth chart, else None."""

    key = ev.book.key(pid) if ev.book is not None else None
    if key is None:
        return None
    n = depth_incumbency.STARTER_SLOTS.get(key[1], 0)
    order = [m.pid for m in ev.book.groups[key]]
    return (key, order.index(pid) + 1) if pid in order[:n] else None


def _starter_returns(ev: Evaluator, state: GameState, W: int) -> list[dict[str, Any]]:
    """Before a week is folded: the starters whose injury ends with it, and who covered for them (``incumbent_v``)."""

    out = []
    for pid, left in sorted(state.out.items()):
        if left != 1:
            continue
        hit = _starter_slot(ev, pid)
        if hit is None:
            continue
        (team, pos), slot = hit
        cover = _covering(ev, (team, pos), pid, W)
        if cover:
            out.append({"nfl_team": team, "pos": pos, "slot": slot, "pid": pid, "replaced_pid": cover, "reason": "returned_from_injury"})
    return out


def _starter_injuries(ev: Evaluator, hurt: Sequence[Sequence], W: int) -> list[dict[str, Any]]:
    """After an injury event is folded: the starters just hurt and the player who takes the job for now (``incumbent_v``)."""

    out = []
    for pid, weeks in hurt:
        hit = _starter_slot(ev, pid)
        if hit is None:
            continue
        (team, pos), slot = hit
        cover = _covering(ev, (team, pos), pid, W + 1)
        if cover:
            out.append({"nfl_team": team, "pos": pos, "slot": slot, "pid": cover, "replaced_pid": pid, "reason": "injury", "weeks": int(weeks)})
    return out


def _week_moves(em: Emitter, snap: GameSnapshot, state: GameState, seed: int, W: int, people: set[str], shared: bool, fill_holes: bool = True):
    """Steps shared by a nightly sim week and a real NFL week: posture, waivers, AI trades, then the lineups (AI sets its own, the people's are filled).
    Returns ``(waiver rows, AI trades, the evaluator after those moves, the user's auto-filled slots)``.
    ``fill_holes`` False (a real NFL league): a person's empty slot stays empty unless "Best lineup every week" is on for them; nothing else is done for a person."""

    S = snap.settings
    user = snap.user_team.tid
    # 1b. posture_v 1: every AI team re-reads its standing and playoff odds (buy / sell / hold, with hysteresis) before it shops
    update_posture(em, snap, state, W)

    # 2. waivers, worst record first
    waiver_rows = _resolve_waivers(em, snap, state, seed, W)

    # 3. AI-to-AI trades (before the deadline)
    ai_trades = _ai_trade_phase(em, snap, state, seed, W)
    if S.ai_depth:  # a trade can open a hole: cover it before lineups lock
        _post_trade_cover(em, snap, state, seed, W)

    # 3b. fill_v 1: Auto-manage covers a hole the roster cannot fill with the best free agent (after the AI teams' own claims, so the wire is what is left)
    if S.fill_v and not shared and auto_sets(snap, state, user, W):
        waiver_rows = [*waiver_rows, *_cover_user_holes(em, snap, state, seed, W)]

    # 4. lineups: AI sets its own, the user's empty slots are auto-filled
    ev = Evaluator(snap, state)
    for tid in snap.tids:
        if tid in people:
            continue
        if S.reserves:
            ai_manage_reserves(em, ev, tid)
        em.emit(W, tid, "lineup_set", team=tid, slots=ai_lineup(ev, tid, W, seed), auto=True)
    if S.watch_v and not shared and auto_sets(snap, state, user, W):  # the week's trades and adds are in: set the best lineup now
        slots, _ = ev.best_lineup(state.rosters[user], W)
        em.emit(W, "engine", "lineup_set", team=user, slots=slots, auto=True)
    if shared:  # after waivers and trades, so a claimed player can start and a dropped starter never leaves a hole
        for tid in sorted(people):
            if auto_sets(snap, state, tid, W):
                em.emit(W, "engine", "lineup_set", team=tid, slots=ev.best_lineup(state.rosters[tid], W)[0], auto=True)
            elif fill_holes:  # what a person set for the week wins; with "Best lineup" off the last lineup stays
                fill_empty_slots(em, ev, tid, W)
        auto_filled: list[str] = []
    else:
        auto_filled = fill_empty_slots(em, ev, user, W)

    return waiver_rows, ai_trades, ev, auto_filled


def _close_week(em: Emitter, snap: GameSnapshot, state: GameState, seed: int, ev: Evaluator, played: dict[str, PlayerWeek],
                hurt: list[list], kinds: dict[str, str], auto_filled: list[str], waiver_rows: list[dict[str, Any]], ai_trades: list[dict[str, Any]],
                extra_payload: Mapping[str, Any] | None = None, swaps: Mapping[str, Sequence[Sequence[Any]]] | None = None,
                roles: Mapping[str, Sequence[float]] | None = None) -> dict[str, Any]:
    """Everything after the points are known, shared by a nightly sim week and a real NFL week: the games or the bracket, the box score, the
    ``week_scored`` event (``extra_payload`` rides on it), injuries, the playoff seeding, the champion, the recap, awards and ``week_advanced``.
    ``swaps`` is the autosub step's answer, {tid: [[slot, out, in, reason], ...]} for each team it ran for; the default (None) is no swaps, and a real week
    (``extra_payload`` has ``real``) never takes any."""

    S = snap.settings
    W = state.week
    user = snap.user_team.tid
    kind = "regular" if W <= S.regular_weeks else "playoff"
    rnd = None if kind == "regular" else W - S.regular_weeks

    gd_labels: dict[str, str] = {}
    if not (extra_payload and "real" in extra_payload):
        session = session_for(snap, seed)
        if gameday.enabled(snap, session):  # status_v 1: a listed absence is not announced until the game is played; the injuries are the ones nobody listed
            announce, gd_labels = gameday.close_week(snap, state, session, W)
            hurt = [*announce, *[row for row in hurt if snap.players[row[0]].pos == "DEF"]]
            if S.injury_v:
                kinds = {pid: draw_injury_type(snap.players[pid].pos, weeks, float(session.rng.stream(W, "ginjtype", snap.index[pid]).random())) for pid, weeks in hurt}
            else:
                kinds = {}
    pts = {pid: pw.points for pid, pw in played.items()}
    status_of = {pid: ev.status(pid, W) for pid in snap.pids}
    ros_before = {pid: ev.ros_mean(pid) for pid in state.rosters[user]}
    owners = state.owner_map()
    if extra_payload and "real" in extra_payload:  # a real NFL week: the real games decide who played, so nobody is ever swapped in
        swaps = None
    lineups = {tid: autosub_swaps(state.lineups[tid], (swaps or {}).get(tid)) for tid in snap.tids}
    scores = {tid: _team_score(lineups[tid], pts) for tid in snap.tids}
    marks = autosub.recap_marks(state, swaps, played, W) if swaps is not None else None

    # 6. games and the user's box score (all from pre-fold data)
    games: list[dict[str, Any]] = []
    alive_next: list[str | None] = []
    eliminated: dict[str, str] = {}
    alive_before: list[str | None] = list(state.playoff["alive"]) if kind == "playoff" else []
    if kind == "regular":
        for home, away in snap.schedule[W - 1]:
            games.append({"home": home, "away": away, "home_pts": scores[home], "away_pts": scores[away], "winner": None})
    else:
        games, alive_next, eliminated = play_round(alive_before, scores, state.playoff["seeds"], rnd, S.playoff_weeks)
    your_game = _your_game(snap, ev, state, user, games, lineups, played, pts, status_of, ros_before, alive_before, kind, auto_filled, marks)
    injuries = [
        {"player": _brief(snap, pid, state.view_no), "weeks": weeks, "team_id": owners.get(pid), "is_yours": owners.get(pid) == user, **({"injury": kinds[pid]} if pid in kinds else {})}
        for pid, weeks in hurt if pid in owners
    ]

    extra: dict[str, Any] = {}
    if roles is not None:  # status_v 1: the roles the week was really scored under (a late scratch's backup played in his place), read while they were in force
        if roles:
            extra["roles"] = {pid: list(ra) for pid, ra in roles.items()}
    elif ev.roles_on and ev.additive:  # the role behind each score, so his level can be read without it
        roles = {}
        for pid in played:
            scale, add = ev.role_param(pid, W)
            if abs(scale - 1.0) > 1e-9 or add > 1e-9:
                roles[pid] = [round(scale, 4), round(add, 4)]
        if roles:
            extra["roles"] = roles
    if S.wrapped_v and kind == "regular":  # wrapped_v 1+: the projection the game showed going into the week, for every owned player
        extra["proj"] = {pid: round(ev.proj(pid, W), 1) for pid in owners}
    depth: list[dict[str, Any]] = []
    if S.incumbent_v and ev.roles_on and kind == "regular":  # incumbent_v 1+: starters hurt / back are depth chart changes in the story
        depth = _starter_returns(ev, state, W)
    if extra_payload:
        extra.update(extra_payload)
    em.emit(W, "engine", "week_scored", kind=kind, round=rnd, games=games,
            points={pid: v for pid, v in pts.items()}, alive_next=alive_next, eliminated=eliminated, **extra)
    if hurt:
        em.emit(W, "engine", "injury", items=hurt, **({"kinds": kinds} if kinds else {}))
        if S.incumbent_v and ev.roles_on and kind == "regular":
            depth += _starter_injuries(ev, hurt, W)
    if gd_labels and W + 1 <= S.regular_weeks + S.playoff_weeks:  # status_v 1: who is listed for the next game (the public half only)
        em.emit(W, "engine", "game_day", labels=gd_labels)
    if depth:
        em.emit(W, "engine", "depth_chart", season_no=state.season_no, year=S.start_year + state.season_no - 1, phase="in_season", changes=depth)

    # 7. regular season over: seed the playoffs
    seeding = None
    if kind == "regular" and W == S.regular_weeks:
        seeds = rank_teams(snap, state)[: S.playoff_teams]
        slots = bracket_slots(seeds)
        em.emit(W, "engine", "playoff_seeded", seeds=seeds, slots=slots)
        seeding = {"seeds": seeds, "bracket": slots}
    champion = ""
    if kind == "playoff" and len(alive_next) == 1 and alive_next[0]:
        champion = alive_next[0]
        if S.dynasty:
            more = S.multi_season and state.season_no < S.seasons
            archive = dyn.season_archive(snap, state, champion)
            if more:
                nxt = snap.season_view(state.season_no + 1)
                gone = dyn.retirees(snap, nxt)
            else:
                gone = []
            em.emit(W, "engine", "season_complete", champion=champion, archive=archive, offseason=more,
                    retired=gone, retired_owners={p: owners[p] for p in gone if p in owners},
                    year=S.start_year + state.season_no)
        else:
            em.emit(W, "engine", "season_complete", champion=champion)

    recap = {
        "week": W, "kind": kind, "round": rnd, "your_game": your_game,
        "scores": [
            {"home": g["home"], "away": g["away"], "home_name": snap.team(g["home"]).name,
             "away_name": snap.team(g["away"]).name, "home_pts": g["home_pts"], "away_pts": g["away_pts"],
             "winner": g["winner"]} for g in games
        ],
        "standings": (annotate_rank_movement(standing_rows(snap, state), (state.recaps.get(str(W - 1)) or {}).get("standings"))
                      if kind == "regular" else standing_rows(snap, state)),
        "waivers": waiver_rows, "transactions": ai_trades,
        "injuries": injuries, "playoffs": seeding, "season_complete": state.status in ("complete", "offseason"),
        **({"offseason": True} if state.status == "offseason" else {}),
        "champion": champion or None, "next_week": W + 1,
    }
    # 9. next week's AI offers, then the boundary
    if state.status not in ("complete", "offseason"):
        generate_offers(em, snap, state, seed, W + 1)
    awards: list[dict[str, Any]] = []
    if kind == "regular":
        prior = state.recaps.get(str(W - 1))
        ranks_before = {r["team_id"]: r["rank"] for r in (prior or {}).get("standings") or ()} or None
        optimal: dict[str, float] = {}

        def optimal_of(tid: str) -> float:
            if tid not in optimal:
                optimal[tid] = pick_lineup(ev.plan, [(pts.get(p, 0.0), p, snap.players[p].pos) for p in state.rosters[tid]])[1]
            return optimal[tid]

        awards = week_awards(games=games, scores=scores, lineups=lineups, pts=pts, ranks_before=ranks_before, optimal_of=optimal_of,
                             brief=lambda pid: _brief(snap, pid, state.view_no), name_of=lambda tid: snap.team(tid).name)
    if kind in ("regular", "playoff"):  # display only (out of the digest): the user's own moves paying off, and the rival when he is the opponent
        moves = game_moves.your_moves(snap, state, W, pts, your_game)
        if moves:
            recap["moves"] = moves
        rival = game_moves.rival_line(game_moves.rival_of(snap, state), your_game)
        if rival:
            recap["rival"] = rival
    if awards:
        recap["awards"] = awards  # the week's awards ride with its recap (and, below, into the state's accumulating history)
    em.emit(W, "engine", "week_advanced", week=W, next_week=W + 1, recap=recap, **({"awards": awards} if awards else {}))
    return recap


def run_week(em: Emitter, snap: GameSnapshot, state: GameState, seed: int) -> dict[str, Any]:
    """Resolve the week ``state.week`` and return its recap. Always ends with a
    ``week_advanced`` event."""

    S = snap.settings
    W = state.week
    user = snap.user_team.tid
    people = managed_tids(snap, state)
    shared = bool(state.seats)  # a shared league: who is away was settled before this call (league_core.lock_in)

    # 1. the user's optional autopilot lineup
    # Auto-manage keeps the best healthy lineup each week, but a lineup the user set by hand THIS week is theirs.
    if not shared and auto_sets(snap, state, user, W):
        ev0 = Evaluator(snap, state)
        slots, _ = ev0.best_lineup(state.rosters[user], W)
        em.emit(W, "engine", "lineup_set", team=user, slots=slots, auto=True)

    # 1a. watch_v 1 (Draft & Watch): the user's waiver claims and trade acceptances, played from the sliders chosen before the season
    if S.watch_v and state.status == "in_season" and not shared:
        watch.manage(em, snap, state, seed, W)

    waiver_rows, ai_trades, ev, auto_filled = _week_moves(em, snap, state, seed, W, people, shared)

    # 5. scoring
    session = session_for(snap, seed)
    played: dict[str, PlayerWeek] = {}
    hurt: list[list] = []
    kinds: dict[str, str] = {}  # injury_v 1+: what each new injury is
    world = bool(S.world_v and ev.roles_on and ev.additive)  # world_v 1+: bench QBs sit, a team's RB/WR/TE group cannot run far past its baseline
    hidden = gameday.hidden_out(snap, state, session, W) if gameday.enabled(snap, session) else []  # status_v 1: the late scratches; only this step knows
    if hidden:
        ev.conceal(hidden)
    cut: dict[str, float] = {}
    if world:
        cut = group_factors(
            ev.book, snap.players, lambda p: ev.status(p, W) == "healthy", lambda p: ev.role_param(p, W, matchup=False), lambda p, role: session.expected(p, W, role),
        )
    for pid in snap.pids:
        if ev.status(pid, W) != "healthy":
            continue
        role = ev.role_param(pid, W) if ev.roles_on else None
        if world:
            if ev.sits_behind(pid, W):  # a healthy quarterback behind the one who plays does not play
                continue
            f = cut.get(pid)
            if f is not None and role is not None:
                role = (role[0] * f, role[1] * f)
        res = session.week(pid, W, role, no_injury=True) if S.cover_v and snap.players[pid].pos == "DEF" else session.week(pid, W, role)
        if not res.active:
            continue
        played[pid] = PlayerWeek(round(max(0.0, res.points), 2), res.stats, True, res.newly_injured)
        if res.newly_injured:
            weeks_out = session.weeks_out(pid, W, res)
            if weeks_out > 0:  # hurt in the last game of the season: nothing left to miss
                hurt.append([pid, weeks_out])
                if S.injury_v:
                    kinds[pid] = draw_injury_type(snap.players[pid].pos, weeks_out, float(session.rng.stream(W, "ginjtype", snap.index[pid]).random()))
    roles_real: dict[str, list[float]] | None = None
    if hidden:  # a late scratch changes who fills in: keep the roles the week was scored under, then put the public view back
        roles_real = {}
        if ev.roles_on and ev.additive:
            for pid in played:
                scale, add = ev.role_param(pid, W)
                if abs(scale - 1.0) > 1e-9 or add > 1e-9:
                    roles_real[pid] = [round(scale, 4), round(add, 4)]
        ev.conceal(())
    ran = autosub.apply_autosubs(em, snap, state, ev, played)  # autosub: a starter who did not play is replaced by a bench player who did (before anything is scored)
    return _close_week(em, snap, state, seed, ev, played, hurt, kinds, auto_filled, waiver_rows, ai_trades, swaps=ran if ran else None, roles=roles_real)


def advance(em: Emitter, snap: GameSnapshot, state: GameState, seed: int) -> list[dict[str, Any]]:
    """One user-visible Advance. Returns the recaps played: the requested week,
    then (once the user is out of the playoffs) the remaining playoff weeks."""

    check_can_advance(snap, state)
    em.emit(state.week, "user", "advance", week=state.week)
    recaps = [run_week(em, snap, state, seed)]
    while state.status == "playoffs" and not user_alive(snap, state):
        recaps.append(run_week(em, snap, state, seed))
    return recaps


__all__ = [
    "advance", "run_week", "finish_draft", "start_from_league", "start_midseason", "check_can_advance", "rank_teams", "standing_rows",
    "bracket_slots", "waiver_order", "user_alive", "session_for", "ScoringSession", "generate_offers",
    "fill_empty_slots",
]
