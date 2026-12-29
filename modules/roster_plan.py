"""One connected roster plan: a goal, the roster state, and ordered steps that agree with each other.

Why this exists
---------------
Lineup, waiver and trade advice are each computed by their own engine. ``modules.desk_moves`` only sorts what they
return, so nothing held a shared picture of the roster: a waiver add could fill a hole while a trade idea opened the
same hole, or sold the player another step relied on. This module is that shared picture.

What it is (and is not)
-----------------------
Pure assembly and a consistency check. No I/O, no new valuation, no new need / posture / age math. Every number comes
from the module that owns it and is passed in:

* posture        ``trade_posture.resolve_posture`` (the one posture; declared > auto > client)
* needs          ``roster_value_model.assess_needs`` (the one need table), or ``None``
* team profile   ``team_profile`` (age block, cliff / rising ids, pick capital), or ``None``
* lineup slots   ``team_eval.suggest_optimal_lineup`` / ``lineup_open_slots`` (the one lineup engine, run on the
                 simulated roster; league slots, superflex, TE premium leagues and IDP come from it)
* age phase      ``age_profile.phase`` (the one age curve)
* injuries       ``injury_status.is_ruled_out`` (the one injury table)
* waiver adds    ``waivers_logic.shared_waiver_adds`` rows
* trade ideas    ``trade_hub_engine`` idea records (with ``roster_overflow`` when the engine computed one)
* bye cover, playoff odds, trade window: as the existing surfaces build them

How consistency is enforced
---------------------------
Candidates (waiver adds, trade ideas) are put through ONE roster simulation, in the order a manager would act
(waivers, then trades). A candidate becomes a step only if, applied to the roster the earlier steps left behind,
every rule below holds. Otherwise it goes to ``rejected`` with a machine-readable reason. There is no pairwise
special case: the rules are checks on the simulated roster.

1. every player a step gives up is on the roster at that point (a player leaves at most once; no step uses a player
   an earlier step removed)
2. every player a step adds is not already on the roster
3. the active roster stays within the league limit (a drop must be named when the roster is full)
4. the roster can still field a legal lineup: no starting slot opens that was filled before the step
5. a trade is not past the league's trade deadline
6. two steps do not fill the same hole, and a later step does not reopen a hole an earlier step filled
7. the step agrees with the goal (posture): a rebuild does not sell its young core for ageing players, a contender
   does not sell a starter without getting a starter back
8. the step states at least two real facts (``because``); a step that cannot is not emitted

Dependencies are found by leave-one-out on the simulation: step B depends on step A when B is only legal because A
happened first. ``enables`` is the reverse edge.

A missing input is reported in ``model_status`` / ``missing`` and never read as "fine". Signals the plan does not use
yet are listed in ``inputs.not_connected`` (see docs/roster-plan.md).

Kill switch: ``DYNASTYGM_ROSTER_PLAN_V1`` (default OFF) gates the endpoint only; the builder is always available.
"""

from __future__ import annotations

import hashlib
import re
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from typing import Any

import pandas as pd

from modules import age_profile, injury_status, model_status
from modules.app_config import config_bool
from modules.bye_cover import SLOT_POSITIONS
from modules.coerce import float_finite_or_none
from modules.player_names import short_player_name
from modules.team_eval import lineup_open_slots, suggest_optimal_lineup

ROSTER_PLAN_ENV_KEY = "DYNASTYGM_ROSTER_PLAN_V1"
PLAN_VERSION = 1

# Step kinds.
KIND_LINEUP = "lineup"
KIND_WAIVER = "waiver"
KIND_TRADE = "trade"
KIND_HOLD = "hold"
KIND_PICK = "pick"
KIND_IR = "ir_move"
STEP_KINDS: tuple[str, ...] = (KIND_LINEUP, KIND_WAIVER, KIND_TRADE, KIND_HOLD, KIND_PICK, KIND_IR)

# Rejection reasons (machine readable; the audit list keeps them verbatim).
R_PLAYER_ALREADY_MOVED = "player_already_moved"
R_PLAYER_NOT_ON_ROSTER = "player_not_on_roster"
R_PLAYER_ALREADY_ACQUIRED = "player_already_acquired"
R_PICK_ALREADY_MOVED = "pick_already_moved"
R_PICK_NOT_OWNED = "pick_not_owned"
R_ROSTER_FULL_NO_DROP = "roster_full_no_drop"
R_ROSTER_OVER_LIMIT = "roster_over_limit"
R_NO_LEGAL_LINEUP = "no_legal_lineup"
R_DEADLINE_PASSED = "trade_deadline_passed"
R_HOLE_ALREADY_FILLED = "hole_already_filled"
R_REOPENS_HOLE = "reopens_hole"
R_GOAL_MISMATCH = "goal_mismatch"
R_INSUFFICIENT_EVIDENCE = "insufficient_evidence"
R_ORDER_CONFLICT = "order_conflict"
R_NOTHING_TO_DO = "no_player_or_pick_moved"
R_INCOMPLETE = "incomplete_trade_data"
R_WAIVER_LIMIT = "beyond_waiver_limit"

# Timing windows (what the step is waiting on).
WHEN_WAIVER = "before_next_waiver_run"
WHEN_KICKOFF = "kickoff"
WHEN_TRADE_DEADLINE = "before_trade_deadline"
WHEN_BEFORE_PLAYOFFS = "before_playoffs"
WHEN_OFFSEASON = "offseason"
WHEN_ONGOING = "ongoing"

# Hole kinds.
HOLE_NEED = "need"
HOLE_SLOT = "open_slot"
HOLE_BYE = "bye"
HOLE_FUTURE = "future"

# Execution tiers: controllable moves first, then this week's lineup, then trades (need a partner).
_TIER = {KIND_HOLD: 0, KIND_IR: 0, KIND_WAIVER: 1, KIND_LINEUP: 2, KIND_TRADE: 3, KIND_PICK: 3}
_NEED_TIERS = {"primary": 3, "secondary": 2}
MAX_WAIVER_CANDIDATES = 3
# The pool the contest picks from. The shared ranker orders adds by its own rules, so the best add for the most severe hole
# (an empty kicker slot, say) can sit below the top three; the plan reads a wider pool and then keeps the best three steps.
WAIVER_POOL = 8
MAX_TRADE_CANDIDATES = 5
MAX_HOLDS = 3
NO_HOLD_POSITIONS = frozenset({"K", "DEF"})
MIN_FACTS = 2
# Posture vs playoff odds: only a flag for the audit, never a verdict. Percent points.
ODDS_TENSION_LOW = 10.0
ODDS_TENSION_HIGH = 60.0

GOAL_TEXT = {
    "contender": "Win now: keep your lineup strong and spend future value only where it fills a real hole.",
    "retool": "Retool: fix the holes without giving up your core.",
    "rebuild": "Build: keep young players and picks, and sell ageing value.",
}

# Once the playoffs have started the real bracket, not the odds model, says who is still playing for the title.
GOAL_TEXT_OUT = {
    "contender": "Your title run is over. Set your best lineup for any game you have left, then fix the holes below for next season.",
    "retool": "Your title run is over. Fix the holes below for next season without giving up your core.",
}
BRACKET_OUT = frozenset({"eliminated", "consolation"})

NOT_CONNECTED: tuple[str, ...] = ("manager_tendencies", "decision_outcome_history", "usage_roles")

MISSING_MESSAGES: dict[str, str] = {
    "roster_needs_missing": "Your roster needs could not be modeled, so holes come from open lineup slots only.",
    "team_profile_missing": "The league team profile was not available, so age and pick context is limited.",
    "posture_default": "No Team Situation is set and no auto read was available, so the plan uses a default goal.",
    "roster_rows_missing": "Some players on your roster had no data, so they are left out of the lineup check.",
    "current_lineup_missing": "Your current lineup was not available, so no lineup change is suggested.",
    "roster_limit_missing": "The league roster limit was not available, so roster size was not checked.",
    "trade_window_missing": "The trade deadline was not available, so trade steps are not checked against it.",
    "picks_unverified": "Your pick holdings were not available, so picks in trade steps are not verified.",
    "kickoff_time_unknown": "The next kickoff time was not available.",
    "game_lines_unavailable": "Game lines (spread and total) could not be loaded, so no step cites them.",
    "waivers_unavailable": "Waiver adds could not be loaded, so none are in the plan.",
    "trades_unavailable": "Trade ideas could not be loaded, so none are in the plan.",
    "bye_cover_unavailable": "Bye week cover could not be checked.",
    "playoff_odds_unavailable": "Playoff odds were not available.",
    "waiver_drop_not_connected": "A waiver add needs a roster spot and no drop was named, so it was left out.",
    "waiver_drops_unavailable": "Safe drops for waiver adds could not be worked out, so adds on a full roster were left out.",
    "goal_thin": "Fewer than two facts back the goal.",
}
_UNAVAILABLE_CODES = {
    "waiver_drops": "waiver_drops_unavailable",
    "game_lines": "game_lines_unavailable",
    "waivers": "waivers_unavailable",
    "trades": "trades_unavailable",
    "bye_cover": "bye_cover_unavailable",
    "playoff_odds": "playoff_odds_unavailable",
    "team_profile": "team_profile_missing",
    "needs": "roster_needs_missing",
}


def enabled() -> bool:
    return config_bool(ROSTER_PLAN_ENV_KEY, default=False)


# --- small helpers -----------------------------------------------------------------------------------------------


def _text(value: Any) -> str:
    return "" if value is None else str(value).strip()


def _pid(value: Any) -> str:
    text = _text(value)
    return "" if text.lower() in {"", "none", "nan", "0"} else text


def _fact(source: str, key: str, value: Any, text: str) -> dict[str, Any]:
    return {"source": source, "key": key, "value": value, "text": text}


def _short(name: Any) -> str:
    return short_player_name(name) or "a player"


def _same_short_name(a: Any, b: Any) -> bool:
    """True for two players a reader could mix up: the same short name once a Jr. or III is ignored."""

    def base(name: Any) -> str:
        return re.sub(r"\s+(?:Jr\.?|Sr\.?|II|III|IV|V)$", "", _short(name)).lower()

    return base(a) == base(b)


def _names(rows: Iterable[Mapping[str, Any]]) -> str:
    return ", ".join(_short(r.get("name")) for r in rows) or "no one"


def _row(raw: Mapping[str, Any] | None, *, score_field: str) -> dict[str, Any] | None:
    """A plain player row from a valued-frame row or a trade asset; None without an id."""

    raw = raw or {}
    pid = _pid(raw.get("player_id"))
    if not pid:
        return None
    score = float_finite_or_none(raw.get(score_field))
    if score is None:
        score = float_finite_or_none(raw.get("score"))
    return {
        "player_id": pid,
        "name": _text(raw.get("name") or raw.get("label")),
        "position": _text(raw.get("position")).upper(),
        "age": float_finite_or_none(raw.get("age")),
        "team": _text(raw.get("team")).upper(),
        "status": _text(raw.get("status")),
        "injury_status": _text(raw.get("injury_status")),
        "plan_score": score if score is not None else 0.0,
    }


def _ruled_out(row: Mapping[str, Any]) -> bool:
    return injury_status.is_ruled_out(row.get("status"), row.get("injury_status"))


def _phase(row: Mapping[str, Any]) -> str:
    return age_profile.phase(row.get("position"), row.get("age"))


def _pick_key(asset: Mapping[str, Any]) -> tuple[str, str, str]:
    return (_text(asset.get("season")), _text(asset.get("round")), _text(asset.get("original_roster_id")))


def _pick_label(asset: Mapping[str, Any]) -> str:
    return _text(asset.get("label")) or f"{_text(asset.get('season'))} round {_text(asset.get('round'))} pick".strip()


def step_id(kind: str, in_ids: Iterable[str], out_ids: Iterable[str], picks: Iterable[str] = ()) -> str:
    """Stable id: the same advice hashes to the same id on every refresh."""

    raw = "|".join([kind, ",".join(sorted(in_ids)), ",".join(sorted(out_ids)), ",".join(sorted(picks))])
    return f"rp_{kind}_{hashlib.sha1(raw.encode('utf-8')).hexdigest()[:10]}"


# --- the simulated roster ----------------------------------------------------------------------------------------


class _State:
    """The roster after the steps applied so far. Copy-on-step; never mutated in place by callers."""

    def __init__(
        self,
        active: Mapping[str, dict[str, Any]],
        picks: Mapping[tuple[str, str, str], dict[str, Any]],
        pick_known: bool,
        ir_open: int | None = None,
    ):
        self.ir_open = ir_open  # open IR spots left; None when the caller did not say
        self.active: dict[str, dict[str, Any]] = dict(active)
        self.picks: dict[tuple[str, str, str], dict[str, Any]] = dict(picks)
        self.pick_known = pick_known
        self.moved_out: dict[str, str] = {}
        self.moved_picks: dict[tuple[str, str, str], str] = {}
        self.served: dict[str, str] = {}
        self.guards: dict[str, tuple[int, str]] = {}

    def copy(self) -> "_State":
        other = _State(self.active, self.picks, self.pick_known, self.ir_open)
        other.moved_out = dict(self.moved_out)
        other.moved_picks = dict(self.moved_picks)
        other.served = dict(self.served)
        other.guards = dict(self.guards)
        return other


def _lineup(rows: Sequence[Mapping[str, Any]], settings: Mapping[str, Any]) -> tuple[pd.DataFrame, list[str]]:
    if not rows:
        return pd.DataFrame(), lineup_open_slots(pd.DataFrame(), dict(settings))
    frame = pd.DataFrame([dict(r) for r in rows])
    out = suggest_optimal_lineup(frame, dict(settings), score_field="plan_score", bye_player_ids=())
    return out, lineup_open_slots(out, dict(settings))


def _starter_ids(lineup: pd.DataFrame) -> set[str]:
    if lineup is None or lineup.empty or "suggested_starter" not in lineup.columns:
        return set()
    return {str(p) for p in lineup[lineup["suggested_starter"].astype(bool)]["player_id"].tolist()}


def _slot_by_id(lineup: pd.DataFrame) -> dict[str, str]:
    if lineup is None or lineup.empty or "slot" not in lineup.columns:
        return {}
    return {str(p): str(s) for p, s in zip(lineup["player_id"], lineup["slot"])}


def _extra_slots(after: Sequence[str], before: Sequence[str]) -> list[str]:
    extra = Counter(after) - Counter(before)
    return sorted(extra.elements())


def _healthy_count(state: _State, position: str) -> int:
    return sum(1 for r in state.active.values() if r["position"] == position and not _ruled_out(r))


# --- candidates --------------------------------------------------------------------------------------------------


class _Cand:
    def __init__(self, kind: str, rank: int, source: Mapping[str, Any]):
        self.kind = kind
        self.rank = rank
        self.source = source
        self.ins: list[dict[str, Any]] = []
        self.outs: list[dict[str, Any]] = []
        self.drop_ids: set[str] = set()
        self.picks_in: list[dict[str, Any]] = []
        self.picks_out: list[dict[str, Any]] = []
        self.partner = ""
        self.facts: list[dict[str, Any]] = []
        self.serves: list[str] = []
        self.overflow_unsatisfied = False
        # Drops the engine named for this add, best first. The plan picks the first one an earlier step has not already used.
        self.drop_options: list[dict[str, Any]] = []
        self.drop_action = "drop"
        self.drop_known = False  # the caller computed a drop answer for this add (even when it is "none is safe")
        self.no_good_drop = False
        self.drop_why = ""
        self.drop_detail: dict[str, Any] = {}
        self._id: str | None = None

    def freeze_id(self) -> None:
        self._id = None
        self._id = self.id

    @property
    def id(self) -> str:
        if self._id is not None:
            return self._id
        return step_id(
            self.kind,
            [r["player_id"] for r in self.ins],
            [r["player_id"] for r in self.outs],
            [f"{'+'.join(_pick_key(p))}:{'in' if p in self.picks_in else 'out'}" for p in [*self.picks_in, *self.picks_out]],
        )

    def action(self) -> str:
        if self.kind == KIND_WAIVER:
            add = _names(self.ins)
            drop = [r for r in self.outs if r["player_id"] in self.drop_ids]
            verb = "move" if self.drop_action == "move_to_ir" else "drop"
            tail = " to IR" if self.drop_action == "move_to_ir" else ""
            if drop and _same_short_name(self.ins[0].get("name"), drop[0].get("name")):
                # Two different players, one short name (B. Robinson and B. Robinson Jr.): say which is which.
                add = f"{add} ({self.ins[0].get('team')})"
                return f"Claim {add} and {verb} {_names(drop)} ({drop[0].get('team')}){tail}"
            return f"Claim {add}" + (f" and {verb} {_names(drop)}{tail}" if drop else "")
        give = [*(_short(r.get("name")) for r in self.outs), *(_pick_label(p) for p in self.picks_out)]
        get = [*(_short(r.get("name")) for r in self.ins), *(_pick_label(p) for p in self.picks_in)]
        who = f" with {self.partner}" if self.partner else ""
        return f"Trade {', '.join(give) or 'nothing'} for {', '.join(get) or 'nothing'}{who}"

    def public(self) -> dict[str, Any]:
        return {
            "kind": self.kind,
            "action": self.action(),
            "players_in": [_public_player(r) for r in self.ins],
            "players_out": [_public_player(r) for r in self.outs],
            "picks_in": [_public_pick(p) for p in self.picks_in],
            "picks_out": [_public_pick(p) for p in self.picks_out],
        }


def _public_player(row: Mapping[str, Any]) -> dict[str, Any]:
    return {
        "player_id": row["player_id"],
        "name": row.get("name") or "",
        "position": row.get("position") or "",
        "team": row.get("team") or "",
        "age": row.get("age"),
    }


def _public_pick(pick: Mapping[str, Any]) -> dict[str, Any]:
    return {"season": pick.get("season"), "round": pick.get("round"), "label": _pick_label(pick)}


def idea_from_card(card: Mapping[str, Any], *, max_side_assets: int) -> dict[str, Any]:
    """A Trade Hub idea card (``trade_hub_engine.TradeIdeaCard.to_dict``) as the idea shape the plan reads.

    The card's package lists at most ``max_side_assets`` assets per side. A full side whose shown scores do not add up
    to the card's own side total was cut short, and is flagged ``assets_truncated`` so the plan rejects it instead of
    simulating a trade with assets missing."""

    package = card.get("package") or {}
    send = [dict(a) for a in package.get("send") or ()]
    receive = [dict(a) for a in package.get("receive") or ()]

    def cut(assets: list[dict[str, Any]], total: Any) -> bool:
        shown = sum(float_finite_or_none(a.get("score")) or 0.0 for a in assets)
        return len(assets) >= max_side_assets and abs(shown - (float_finite_or_none(total) or 0.0)) > 1.0

    posture = card.get("posture") or {}
    return {
        "partner_team_name": card.get("partner_team_name"),
        "send_assets": send,
        "receive_assets": receive,
        "trade_gain": card.get("trade_gain"),
        "my_score": card.get("send_score"),
        "their_score": card.get("receive_score"),
        "my_strategy": posture.get("label") or card.get("posture_label"),
        "partner_fit_reason": card.get("partner_fit_reason"),
        "roster_overflow": card.get("roster_overflow"),
        "assets_truncated": cut(send, card.get("send_score")) or cut(receive, card.get("receive_score")),
    }


# --- the plan ----------------------------------------------------------------------------------------------------


def build_roster_plan(
    *,
    league_id: str,
    roster_id: Any,
    score_field: str,
    lineup_settings: Mapping[str, Any],
    active_ids: Sequence[Any],
    ir_ids: Sequence[Any] = (),
    taxi_ids: Sequence[Any] = (),
    active_limit: int | None = None,
    ir_open_slots: int | None = None,
    ir_eligible_ids: Sequence[Any] = (),
    players: Mapping[str, Mapping[str, Any]],
    current_starter_ids: Sequence[Any] | None = None,
    posture: Mapping[str, Any] | None = None,
    team_profile: Mapping[str, Any] | None = None,
    needs_model: Mapping[str, Any] | None = None,
    waiver_adds: Sequence[Mapping[str, Any]] = (),
    trade_ideas: Sequence[Mapping[str, Any]] = (),
    bye_cover: Mapping[str, Any] | None = None,
    playoff_odds: Mapping[str, Any] | None = None,
    bracket: Mapping[str, Any] | None = None,
    trade_window: Mapping[str, Any] | None = None,
    season_phase: str = "",
    current_week: int | None = None,
    week_context: Mapping[str, Any] | None = None,
    game_lines: Mapping[str, Mapping[str, Any]] | None = None,
    next_kickoff_at: str | None = None,
    unavailable: Iterable[str] = (),
) -> dict[str, Any]:
    """The roster plan. Deterministic: the same inputs give the same plan, ids and order.

    ``game_lines`` maps an NFL team code to its next game that has not started: ``week``, ``opponent``, ``is_home``,
    ``spread_line`` (the team's own side in the usual betting form, negative = this team is favored) and ``total_line``, as ``modules.nfl_schedule`` publishes them.
    They are cited as one fact on a lineup start and a waiver add, never as a score or a reason to pick one player over
    another.

    ``ir_eligible_ids`` are active-roster players the league lets the manager move to IR (ruled out and an allowed
    designation); with an open IR spot each gets a step of his own.

    ``next_kickoff_at`` is a plain fallback kickoff time for callers with no per-player times.

    ``week_context`` is this week's lineup inputs, the same ones My Team uses (see ``modules.team_eval`` weekly mode):
    ``weekly_points`` (player id to projected points), ``bye_ids``, ``started_ids`` (own game kicked off: locked in or
    out) and ``kickoff_by_player`` (player id to the UTC kickoff of his next game that has not started). Without it
    the lineup step falls back to season value and says the kickoff time is unknown.

    ``players`` maps player id to a valued-frame row (name, position, age, team, status, injury_status and
    ``score_field``). ``unavailable`` names inputs the caller tried and failed to load (``waivers``, ``trades``,
    ``bye_cover``, ``playoff_odds``, ``team_profile``, ``needs``) so a failure is never read as "nothing to do"."""

    status = model_status.ok()
    missing: list[str] = []

    def note(code: str) -> None:
        if code not in missing:
            missing.append(code)
            model_status.add(status, code, MISSING_MESSAGES.get(code, code))

    for name in sorted({str(u) for u in unavailable}):
        note(_UNAVAILABLE_CODES.get(name, f"{name}_unavailable"))

    posture = dict(posture or {})
    profile = dict(team_profile or {})
    if team_profile is None:
        note("team_profile_missing")
    if needs_model is None:
        note("roster_needs_missing")

    # --- roster rows --------------------------------------------------------------------------------------------
    active_rows: dict[str, dict[str, Any]] = {}
    unknown_rows = 0
    for raw_id in active_ids:
        pid = _pid(raw_id)
        row = _row({**(players.get(pid) or {}), "player_id": pid}, score_field=score_field) if pid and pid in players else None
        if row is None:
            unknown_rows += 1
            continue
        active_rows[pid] = row
    if unknown_rows:
        note("roster_rows_missing")
    if active_limit is None:
        note("roster_limit_missing")
    ir_set = {_pid(p) for p in ir_ids if _pid(p)}
    taxi_set = {_pid(p) for p in taxi_ids if _pid(p)}

    pick_assets = (profile.get("picks") or {}).get("assets") if profile else None
    pick_known = pick_assets is not None
    picks = {_pick_key(a): dict(a) for a in (pick_assets or ())}

    base = _State(active_rows, picks, pick_known, ir_open_slots)
    base_lineup, base_open = _lineup(list(base.active.values()), lineup_settings)

    # --- goal -----------------------------------------------------------------------------------------------------
    goal = _build_goal(posture, profile, playoff_odds, bracket, note)
    out_of_title = bool(goal["out_of_title"])
    group = goal["posture"]["group"]

    # --- holes ----------------------------------------------------------------------------------------------------
    holes = _build_holes(needs_model, base_open, bye_cover, base, current_week)
    holes_by_id = {h["id"]: h for h in holes}

    # --- roster state ---------------------------------------------------------------------------------------------
    groups_state = _roster_groups(needs_model, profile, base, holes)

    # --- trade window -------------------------------------------------------------------------------------------
    if trade_window is None:
        note("trade_window_missing")
    deadline_passed = bool((trade_window or {}).get("trade_deadline_passed"))

    # --- candidates -----------------------------------------------------------------------------------------------
    rejected: list[dict[str, Any]] = []
    need_by_pos = {str(e.get("position")): e for e in ((needs_model or {}).get("positions") or ())}
    cands: list[_Cand] = []
    ir_eligible_set = [_pid(x) for x in ir_eligible_ids if _pid(x)]
    for i, add in enumerate(list(waiver_adds)[:WAIVER_POOL]):
        cand = _waiver_cand(i, add, score_field, base, profile, need_by_pos, posture, bye_cover, ir_eligible_set)
        if cand is not None:
            cands.append(cand)
    for i, idea in enumerate(list(trade_ideas)[:MAX_TRADE_CANDIDATES]):
        cand = _trade_cand(i, idea, score_field, base, profile, need_by_pos, posture, players)
        if cand is None:
            continue
        if idea.get("assets_truncated"):
            # A side with more assets than the card carries cannot be simulated honestly.
            rejected.append(_reject(cand, R_INCOMPLETE, "The idea lists more assets than the card carries, so it cannot be checked."))
            continue
        cands.append(cand)
    bye_ids = {_pid(x.get("player_id")) for x in ((bye_cover or {}).get("suggestions") or ())}
    for cand in cands:
        cand.serves = _serves(cand, holes, bye_ids)

    # --- holds (the goal's protected core) --------------------------------------------------------------------
    holds = _build_holds(group, base_lineup, base, profile, goal, out_of_title)
    protected = {h["players_out_blocked"][0]["player_id"]: h for h in holds}
    # A hold is shown only where there is a real decision: something on the table would send him out.
    shown_holds = _tempted_holds(holds, cands, deadline_passed)

    ctx = _Ctx(
        settings=lineup_settings,
        active_limit=active_limit,
        deadline_passed=deadline_passed,
        group=group,
        out_of_title=out_of_title,
        protected=protected,
        holes_by_id=holes_by_id,
        note=note,
    )

    # --- contest for holes, then simulate: one loop ----------------------------------------------------------------
    # A candidate that wins a hole but then fails the roster simulation (no drop for a full roster, an illegal lineup)
    # must not keep blocking the next-best candidate for that hole. So the contest is re-run, without the failures,
    # until every winner survives the simulation.
    pool = list(cands)
    failed_rejections: list[dict[str, Any]] = []
    for _ in range(len(cands) + 1):
        hole_rejections: list[dict[str, Any]] = []
        accepted_pre, alternatives = _contest(pool, holes, need_by_pos, hole_rejections)
        accepted_pre, trimmed = _cap_waivers(accepted_pre, holes_by_id)
        ordered = sorted(accepted_pre, key=lambda c: (_TIER[c.kind], -_severity(c, holes_by_id), c.rank))
        sim_rejections: list[dict[str, Any]] = []
        kept = _simulate(ordered, base, ctx, sim_rejections)
        failed = [c for c in ordered if c not in kept]
        if not failed:
            break
        failed_rejections.extend(sim_rejections)
        pool = [c for c in pool if c not in failed]
    rejected.extend(hole_rejections)
    rejected.extend(
        _reject(c, R_WAIVER_LIMIT, f"Only the {MAX_WAIVER_CANDIDATES} best waiver steps are kept; this one ranked lower.") for c in trimmed
    )
    rejected.extend(failed_rejections)

    # --- a final clean pass: re-verify the sequence; whatever now fails is an order conflict --------------------
    for _ in range(len(kept) + 1):
        trial, failures = _run(kept, base, ctx)
        if not failures:
            break
        bad_cand, code, detail, conflict = failures[0]
        rejected.append(_reject(bad_cand, R_ORDER_CONFLICT, f"{code}: {detail}", conflict))
        kept = [c for c in kept if c is not bad_cand]

    # --- facts and evidence ---------------------------------------------------------------------------------------
    steps: list[dict[str, Any]] = []
    dep = _dependencies(kept, base, ctx)
    _run(kept, base, ctx)  # leave-one-out runs may have re-pointed a drop; settle every candidate on the real sequence
    for c in kept:
        _add_facts(c, holes_by_id, need_by_pos, posture, profile, playoff_odds, bye_cover, game_lines, current_week)
        if len(c.facts) < MIN_FACTS:
            rejected.append(_reject(c, R_INSUFFICIENT_EVIDENCE, f"only {len(c.facts)} fact(s) available"))
            continue
        steps.append(
            _step_dict(c, dep.get(c.id, []), alternatives.get(c.id), trade_window, season_phase, current_week, holes_by_id, base.pick_known)
        )
    kept_ids = {s["id"] for s in steps}
    for s in steps:
        s["depends_on"] = [d for d in s["depends_on"] if d in kept_ids]
    kept = [c for c in kept if c.id in kept_ids]
    final_state, _ = _run(kept, base, ctx)

    # --- lineup step (this week), after waivers ------------------------------------------------------------------
    waiver_state = base.copy()
    waiver_steps = [c for c in kept if c.kind == KIND_WAIVER and c.id in kept_ids]
    for c in waiver_steps:
        nxt, _code, _d, _x = _apply(waiver_state, c, ctx)
        waiver_state = nxt if nxt is not None else waiver_state
    week_state = _week_state(week_context, base, current_week)
    lineup_step = _lineup_step(
        current_starter_ids, waiver_state, lineup_settings, waiver_steps, bye_cover, week_context, week_state, current_week, note,
        next_kickoff_at=next_kickoff_at, game_lines=game_lines,
    )
    if lineup_step is not None:
        steps.append(lineup_step)

    # --- hold steps ----------------------------------------------------------------------------------------------
    for h in shown_holds:
        steps.append(_hold_step(h))

    # --- IR moves: an injured player who can go to an open IR spot -------------------------------------------------
    steps.extend(_ir_steps(base, kept, ir_eligible_ids, ir_open_slots, active_limit))

    steps = _order_steps(steps)
    _link_enables(steps, kept, base)
    for i, s in enumerate(steps, start=1):
        s["order"] = i

    # --- which hole each step serves ----------------------------------------------------------------------------
    for h in holes:
        h["served_by"] = next((s["id"] for s in steps if h["id"] in s["serves"]), None)

    final_lineup, final_open = _lineup(list(final_state.active.values()), lineup_settings)
    inputs_used = sorted(
        name
        for name, present in {
            "posture": bool(posture),
            "needs": needs_model is not None,
            "team_profile": team_profile is not None,
            "lineup_slots": True,
            "waivers": bool(waiver_adds),
            "trades": bool(trade_ideas),
            "bye_cover": bye_cover is not None,
            "playoff_odds": playoff_odds is not None,
            "bracket": bool(bracket),
            "week_inputs": week_context is not None,
            "game_lines": bool(game_lines),
            "trade_window": trade_window is not None,
            "injuries": True,
            "age_curve": True,
            "pick_capital": pick_known,
        }.items()
        if present
    )
    return {
        "version": PLAN_VERSION,
        "league_id": str(league_id),
        "roster_id": str(roster_id),
        "season_phase": season_phase,
        "week": current_week,
        "week_state": week_state,
        "trade_state": _trade_state(trade_window),
        "status": "partial" if status["degraded"] else ("ok" if steps else "empty"),
        "goal": goal,
        "roster": {
            "size": {
                "active_count": len(base.active),
                "active_limit": active_limit,
                "open_spots": None if active_limit is None else max(0, active_limit - len(base.active)),
                "ir_count": len(ir_set),
                "taxi_count": len(taxi_set),
            },
            "lineup": {"open_slots": base_open, "open_slots_after_plan": final_open},
            "groups": groups_state,
        },
        "holes": holes,
        "steps": steps,
        "rejected": rejected,
        "inputs": {"used": inputs_used, "not_connected": list(NOT_CONNECTED)},
        "missing": missing,
        "model_status": status,
    }


# --- goal --------------------------------------------------------------------------------------------------------


def _build_goal(
    posture: Mapping[str, Any],
    profile: Mapping[str, Any],
    odds: Mapping[str, Any] | None,
    bracket: Mapping[str, Any] | None,
    note: Any,
) -> dict[str, Any]:
    key = _text(posture.get("key")) or "retool"
    group = _text(posture.get("group")) or "retool"
    source = _text(posture.get("source")) or "client"
    if not posture or source == "client":
        note("posture_default")
    facts: list[dict[str, Any]] = []
    if posture:
        facts.append(
            _fact("trade_posture.resolve_posture", "posture.key", key, f"{_text(posture.get('label')) or key} ({source}): {_text(posture.get('why'))}".strip())
        )
        if posture.get("rank") and posture.get("league_size"):
            facts.append(
                _fact(
                    "trade_posture.resolve_posture",
                    "posture.rank",
                    {"rank": posture.get("rank"), "of": posture.get("league_size"), "record": posture.get("record")},
                    f"Ranked {posture.get('rank')} of {posture.get('league_size')}" + (f", record {posture.get('record')}" if posture.get("record") else ""),
                )
            )
    age = (profile.get("age") or {}) if profile else {}
    if age.get("core_avg") is not None:
        rank = age.get("league_rank")
        facts.append(
            _fact(
                "team_profile.age",
                "age.core_avg",
                {"core_avg": age.get("core_avg"), "league_rank": rank, "cliff": len(age.get("cliff_ids") or []), "rising": len(age.get("rising_ids") or [])},
                f"Core age {age.get('core_avg')}"
                + (f", {rank} youngest in the league" if rank else "")
                + f"; {len(age.get('cliff_ids') or [])} past the cliff, {len(age.get('rising_ids') or [])} rising",
            )
        )
    picks = (profile.get("picks") or {}) if profile else {}
    if picks.get("count") is not None:
        facts.append(
            _fact(
                "team_profile.picks",
                "picks.capital",
                {"capital": picks.get("capital"), "firsts": picks.get("firsts"), "tier": picks.get("tier")},
                f"{picks.get('firsts')} first-round pick(s), pick capital {picks.get('tier')} for the league",
            )
        )
    tension: list[dict[str, Any]] = []
    bracket_status = _text((bracket or {}).get("status")).lower()
    bracket_known = bracket_status in {"alive", "bye", "champion", "eliminated", "consolation"}
    eliminated_by_odds = bool(odds and odds.get("eliminated"))
    out_of_title = bracket_status in BRACKET_OUT or (not bracket_known and eliminated_by_odds)
    if bracket_known:
        rnd, rounds = (bracket or {}).get("round"), (bracket or {}).get("rounds")
        where = f", round {rnd} of {rounds}" if rnd and rounds else ""
        text = {
            "alive": f"Still alive in the playoff bracket{where}",
            "bye": f"Seeded past the first round of the playoff bracket{where}",
            "champion": "League champion",
            "consolation": "Out of the title race; only a placement game is left",
            "eliminated": "Out of the playoffs",
        }[bracket_status]
        facts.append(_fact("playoff_bracket.roster_bracket_status", "bracket.status", {"status": bracket_status, "round": rnd, "rounds": rounds}, text))
        if bracket_status in BRACKET_OUT and group == "contender":
            tension.append(_fact("playoff_bracket.roster_bracket_status", "tension.out_of_title", True, f"Contender goal but {text[0].lower() + text[1:]}"))
    elif odds:
        # Before the bracket exists, the odds model is the only read on the playoffs.
        prob = float_finite_or_none(odds.get("playoff_probability"))
        if prob is not None:
            facts.append(_fact("playoff_simulator.team_odds_row", "odds.playoff_probability", prob, f"{prob:g}% playoff odds"))
            if group == "contender" and prob < ODDS_TENSION_LOW:
                tension.append(_fact("playoff_simulator.team_odds_row", "tension.contender_low_odds", prob, f"Contender goal but only {prob:g}% playoff odds"))
            if group == "rebuild" and prob > ODDS_TENSION_HIGH:
                tension.append(_fact("playoff_simulator.team_odds_row", "tension.rebuild_high_odds", prob, f"Rebuild goal but {prob:g}% playoff odds"))
        if eliminated_by_odds:
            tension.append(_fact("playoff_simulator.team_odds_row", "tension.eliminated", True, "Eliminated from the playoffs"))
    if len(facts) < MIN_FACTS:
        note("goal_thin")
    return {
        "posture": {
            "key": key,
            "group": group,
            "label": _text(posture.get("label")) or key,
            "source": source,
            "confidence": posture.get("confidence"),
        },
        "summary": (GOAL_TEXT_OUT.get(group) if out_of_title else None) or GOAL_TEXT.get(group, GOAL_TEXT["retool"]),
        "evidence": facts,
        "tension": tension,
        "out_of_title": out_of_title,
    }


# --- holes -------------------------------------------------------------------------------------------------------


def _build_holes(
    needs_model: Mapping[str, Any] | None,
    open_slots: Sequence[str],
    bye_cover: Mapping[str, Any] | None,
    base: _State,
    current_week: int | None,
) -> list[dict[str, Any]]:
    holes: list[dict[str, Any]] = []
    for slot, n in sorted(Counter(open_slots).items()):
        holes.append(
            {
                "id": f"slot:{slot}",
                "kind": HOLE_SLOT,
                "position": slot,
                "severity": 4,
                "text": f"{n} open {slot} starting slot{'s' if n != 1 else ''}",
                "facts": [_fact("team_eval.lineup_open_slots", f"lineup.open.{slot}", n, f"{n} {slot} slot(s) cannot be filled by a healthy player")],
                "served_by": None,
            }
        )
    for entry in (needs_model or {}).get("positions") or ():
        pos = _text(entry.get("position")).upper()
        tier = _text(entry.get("tier"))
        if tier in _NEED_TIERS:
            ws = entry.get("weakest_slot") or {}
            holes.append(
                {
                    "id": f"need:{pos}",
                    "kind": HOLE_NEED,
                    "position": pos,
                    "severity": _NEED_TIERS[tier],
                    "text": f"{pos} is a {tier} need",
                    "facts": [
                        _fact(
                            "roster_value_model.assess_needs",
                            f"needs.{pos}.tier",
                            {"tier": tier, "weakest_slot": ws.get("slot"), "rank": ws.get("rank"), "of": ws.get("of")},
                            f"{pos} need is {tier}: {ws.get('slot')} ranks {ws.get('rank')} of {ws.get('of')}"
                            if ws
                            else f"{pos} need is {tier}",
                        )
                    ],
                    "served_by": None,
                }
            )
        if entry.get("future_gap"):
            aging = ", ".join(_short(n) for n in entry.get("aging_starters") or ())
            holes.append(
                {
                    "id": f"future:{pos}",
                    "kind": HOLE_FUTURE,
                    "position": pos,
                    "severity": 1,
                    "text": f"{pos} starters are ageing with no young cover",
                    "facts": [_fact("roster_value_model.assess_needs", f"needs.{pos}.future_gap", True, f"Ageing {pos} starters ({aging}) with no young cover")],
                    "served_by": None,
                }
            )
    if bye_cover:
        pos = _text(bye_cover.get("position")).upper()
        wk = bye_cover.get("week")
        if pos and wk is not None:
            holes.append(
                {
                    "id": f"bye:{pos}:wk{wk}",
                    "kind": HOLE_BYE,
                    "position": pos,
                    "severity": 3 if (bye_cover.get("weeks_away") or 0) <= 1 else 2,
                    "text": f"{pos} bye in week {wk} with {bye_cover.get('depth')} healthy {pos} behind",
                    "facts": [
                        _fact("bye_cover.build_bye_cover_tile", "bye.week", {"week": wk, "depth": bye_cover.get("depth"), "weeks_away": bye_cover.get("weeks_away")}, f"{pos} on bye in week {wk}; {bye_cover.get('depth')} other healthy {pos}")
                    ],
                    "served_by": None,
                }
            )
    holes.sort(key=lambda h: (-h["severity"], h["id"]))
    return holes


def _roster_groups(
    needs_model: Mapping[str, Any] | None, profile: Mapping[str, Any], base: _State, holes: Sequence[Mapping[str, Any]]
) -> list[dict[str, Any]]:
    age = (profile.get("age") or {}) if profile else {}
    cliff = {str(i) for i in age.get("cliff_ids") or ()}
    rising = {str(i) for i in age.get("rising_ids") or ()}
    surplus = ((profile.get("needs") or {}).get("surplus_ids") or {}) if profile else {}
    entries = {str(e.get("position")): e for e in (needs_model or {}).get("positions") or ()}
    positions = sorted({r["position"] for r in base.active.values() if r["position"]} | set(entries))
    out: list[dict[str, Any]] = []
    for pos in positions:
        rows = sorted((r for r in base.active.values() if r["position"] == pos), key=lambda r: (-r["plan_score"], r["player_id"]))
        entry = entries.get(pos)
        out.append(
            {
                "position": pos,
                "player_ids": [r["player_id"] for r in rows],
                "count": len(rows),
                "healthy": sum(1 for r in rows if not _ruled_out(r)),
                "state": _text(entry.get("tier")) if entry else "unknown",
                "need_type": _text(entry.get("need_type")) if entry else None,
                "starters": entry.get("starters") if entry else None,
                "weakest_slot": entry.get("weakest_slot") if entry else None,
                "injured": [_short(n) for n in (entry.get("injured_starters") or ())] if entry else [],
                "cliff_ids": [r["player_id"] for r in rows if r["player_id"] in cliff],
                "rising_ids": [r["player_id"] for r in rows if r["player_id"] in rising],
                "surplus_ids": [str(i) for i in surplus.get(pos) or ()],
                "holes": [h["id"] for h in holes if h["position"] == pos],
                "sources": ["roster_value_model.assess_needs", "team_profile.age"] if entry else ["team_profile.age"],
            }
        )
    return out


# --- candidates --------------------------------------------------------------------------------------------------


def _waiver_cand(
    rank: int,
    add: Mapping[str, Any],
    score_field: str,
    base: _State,
    profile: Mapping[str, Any],
    need_by_pos: Mapping[str, Mapping[str, Any]],
    posture: Mapping[str, Any],
    bye_cover: Mapping[str, Any] | None,
    ir_eligible: Sequence[str] = (),
) -> _Cand | None:
    row = _row(add, score_field=score_field)
    if row is None or not row["name"]:
        return None
    cand = _Cand(KIND_WAIVER, rank, add)
    cand.ins = [row]
    suggestion = add.get("drop_suggestion") if isinstance(add, Mapping) else None
    options: list[Mapping[str, Any]] = []
    if isinstance(suggestion, Mapping):
        cand.drop_known = True
        cand.no_good_drop = bool(suggestion.get("no_good_drop"))
        cand.drop_why = _text(suggestion.get("why"))
        options = [d for d in [suggestion.get("drop"), *(suggestion.get("alternatives") or ())] if isinstance(d, Mapping)]
    elif isinstance(add, Mapping) and isinstance(add.get("drop"), Mapping):
        options = [add["drop"]]
    for opt in options:
        pid = _pid(opt.get("player_id"))
        out_row = (base.active.get(pid) or _row(opt, score_field=score_field)) if pid else None
        if out_row is not None and pid not in {o["player_id"] for o in cand.drop_options}:
            cand.drop_options.append({**out_row, "_action": _text(opt.get("action")) or "drop", "_detail": dict(opt)})
    if cand.drop_options and base.ir_open and base.ir_open > 0:
        # A drop is needed, and an injured player the league lets go to IR can make the room without losing anyone: offer him
        # ahead of any plain drop, so an add and an IR move never cost a roster spot twice.
        have = {o["player_id"] for o in cand.drop_options}
        extra = sorted(
            (base.active[p] for p in ir_eligible if p in base.active and p not in have), key=lambda r: (-r["plan_score"], r["player_id"])
        )
        first_plain = next((i for i, o in enumerate(cand.drop_options) if o["_action"] != "move_to_ir"), len(cand.drop_options))
        cand.drop_options[first_plain:first_plain] = [
            {**r, "_action": "move_to_ir", "_detail": {"player_id": r["player_id"], "action": "move_to_ir"}} for r in extra
        ]
    _choose_drop(cand, base)
    cand.freeze_id()
    return cand


def _choose_drop(cand: _Cand, state: _State) -> None:
    """Point the candidate at the first drop option still on the roster, not used by an earlier step, and (for a move to
    IR) with an IR spot still open. A pure function of the roster state, so the same sequence always gives the same drop."""

    def usable(o: Mapping[str, Any]) -> bool:
        if o["player_id"] not in state.active or o["player_id"] in state.moved_out:
            return False
        return not (o["_action"] == "move_to_ir" and state.ir_open is not None and state.ir_open <= 0)

    chosen = next((o for o in cand.drop_options if usable(o)), None)
    if chosen is None:
        if cand.drop_options:
            # Every option is gone: keep the first so the simulation reports why (a used player, or no IR spot).
            chosen = cand.drop_options[0]
        else:
            cand.outs, cand.drop_ids = [], set()
            return
    row = {k: v for k, v in chosen.items() if not k.startswith("_")}
    cand.outs = [row]
    cand.drop_ids = {row["player_id"]}
    cand.drop_action = chosen["_action"] if chosen["_action"] in ("drop", "move_to_ir") else "drop"
    cand.drop_detail = chosen["_detail"]


def _trade_cand(
    rank: int,
    idea: Mapping[str, Any],
    score_field: str,
    base: _State,
    profile: Mapping[str, Any],
    need_by_pos: Mapping[str, Mapping[str, Any]],
    posture: Mapping[str, Any],
    players: Mapping[str, Mapping[str, Any]],
) -> _Cand | None:
    send = list(idea.get("send_assets") or ())
    receive = list(idea.get("receive_assets") or ())
    if not send and not receive:
        return None
    only_picks = all(_text(a.get("asset_type")) == "pick" for a in [*send, *receive])
    cand = _Cand(KIND_PICK if only_picks else KIND_TRADE, rank, idea)
    cand.partner = _text(idea.get("partner_team_name"))
    for a in send:
        if _text(a.get("asset_type")) == "pick":
            cand.picks_out.append(dict(a))
        else:
            row = base.active.get(_pid(a.get("player_id"))) or _row(a, score_field=score_field)
            if row is not None:
                cand.outs.append(row)
    for a in receive:
        if _text(a.get("asset_type")) == "pick":
            cand.picks_in.append(dict(a))
        else:
            pid = _pid(a.get("player_id"))
            row = _row({**(players.get(pid) or {}), **a, "player_id": pid}, score_field=score_field) if pid else None
            if row is not None:
                cand.ins.append(row)
    overflow = idea.get("roster_overflow") if isinstance(idea.get("roster_overflow"), Mapping) else None
    if overflow:
        for d in overflow.get("drops") or ():
            did = _pid(d.get("player_id"))
            if did and did not in {r["player_id"] for r in cand.outs}:
                row = base.active.get(did) or _row(d, score_field=score_field)
                if row is not None:
                    cand.outs.append(row)
                    cand.drop_ids.add(did)
        cand.overflow_unsatisfied = not bool(overflow.get("satisfied"))
    cand.freeze_id()
    return cand


def _serves(cand: _Cand, holes: Sequence[Mapping[str, Any]], bye_ids: set[str]) -> list[str]:
    """Which holes a candidate fills: the one static definition used by the contest and the simulation."""

    served: list[str] = []
    for h in holes:
        for row in cand.ins:
            pos = row["position"]
            if h["kind"] == HOLE_NEED and pos == h["position"]:
                served.append(h["id"])
            elif h["kind"] == HOLE_FUTURE and pos == h["position"] and _phase(row) in ("rising", "prime"):
                served.append(h["id"])
            elif h["kind"] == HOLE_SLOT and pos in SLOT_POSITIONS.get(h["position"], ()):
                served.append(h["id"])
            elif h["kind"] == HOLE_BYE and pos == h["position"] and row["player_id"] in bye_ids:
                served.append(h["id"])
    return sorted(set(served))


def _severity(cand: _Cand, holes_by_id: Mapping[str, Mapping[str, Any]]) -> int:
    return max((holes_by_id[h]["severity"] for h in cand.serves if h in holes_by_id), default=0)


def _contest(
    cands: Sequence[_Cand],
    holes: Sequence[Mapping[str, Any]],
    need_by_pos: Mapping[str, Mapping[str, Any]],
    rejected: list[dict[str, Any]],
) -> tuple[list[_Cand], dict[str, dict[str, Any]]]:
    """One candidate per hole. A waiver wins a hole when the need model says the wire holds a real upgrade there
    (``wire_verdict == "upgrade"``); otherwise a trade that fills it goes first. The loser is not lost: it becomes the
    winner's ``alternative``."""

    def pref(c: _Cand) -> tuple:
        wire_good = c.kind == KIND_WAIVER and any(
            (need_by_pos.get(r["position"]) or {}).get("wire_verdict") == "upgrade" for r in c.ins
        )
        fills = bool(c.serves)
        if wire_good:
            tier = 0
        elif c.kind in (KIND_TRADE, KIND_PICK) and fills:
            tier = 1
        elif c.kind == KIND_WAIVER:
            tier = 2
        else:
            tier = 3
        return (tier, -_severity(c, {h["id"]: h for h in holes}), c.rank)

    claimed: dict[str, _Cand] = {}
    accepted: list[_Cand] = []
    alternatives: dict[str, dict[str, Any]] = {}
    for c in sorted(cands, key=pref):
        clash = next((claimed[h] for h in c.serves if h in claimed), None)
        if clash is not None:
            rejected.append(_reject(c, R_HOLE_ALREADY_FILLED, f"{', '.join(h for h in c.serves if h in claimed)} is already filled by {clash.action()}", clash.id))
            alternatives.setdefault(clash.id, {**c.public(), "why_not_first": "Another step already fills the same hole."})
            continue
        for h in c.serves:
            claimed[h] = c
        accepted.append(c)
    return accepted, alternatives


def _cap_waivers(accepted: Sequence[_Cand], holes_by_id: Mapping[str, Mapping[str, Any]]) -> tuple[list[_Cand], list[_Cand]]:
    """Keep the best ``MAX_WAIVER_CANDIDATES`` waiver steps: the ones that fill the most severe holes first, then the
    shared ranker's own order. Trades and picks are not capped here."""

    waivers = sorted((c for c in accepted if c.kind == KIND_WAIVER), key=lambda c: (-_severity(c, holes_by_id), c.rank))
    drop = set(id(c) for c in waivers[MAX_WAIVER_CANDIDATES:])
    return [c for c in accepted if id(c) not in drop], [c for c in waivers[MAX_WAIVER_CANDIDATES:]]


# --- the simulation ----------------------------------------------------------------------------------------------


class _Ctx:
    def __init__(self, *, settings, active_limit, deadline_passed, group, out_of_title, protected, holes_by_id, note):
        self.settings = settings
        self.out_of_title = out_of_title
        self.active_limit = active_limit
        self.deadline_passed = deadline_passed
        self.group = group
        self.protected = protected
        self.holes_by_id = holes_by_id
        self.note = note


def _apply(state: _State, cand: _Cand, ctx: _Ctx, *, lineup_before: tuple | None = None):
    """Apply one candidate. Returns (new_state, None, None, None) or (None, reason, detail, conflicts_with_id)."""

    if cand.kind in (KIND_TRADE, KIND_PICK) and ctx.deadline_passed:
        return None, R_DEADLINE_PASSED, "The league's trade deadline has passed.", None
    if cand.kind == KIND_WAIVER and cand.drop_options:
        _choose_drop(cand, state)
    new = state.copy()
    if cand.kind == KIND_WAIVER and cand.drop_ids and cand.drop_action == "move_to_ir" and new.ir_open is not None:
        if new.ir_open <= 0:
            return None, R_ROSTER_FULL_NO_DROP, "Every IR spot is already used by an earlier step.", None
        new.ir_open -= 1
    out_ids = [r["player_id"] for r in cand.outs]
    in_ids = [r["player_id"] for r in cand.ins]
    for pid in out_ids:
        if pid in new.moved_out:
            return None, R_PLAYER_ALREADY_MOVED, f"{pid} was already moved by an earlier step.", new.moved_out[pid]
        if pid not in new.active:
            return None, R_PLAYER_NOT_ON_ROSTER, f"{pid} is not on your active roster.", None
    for pid in in_ids:
        if pid in new.active:
            return None, R_PLAYER_ALREADY_ACQUIRED, f"{pid} is already on your roster.", None
    if cand.overflow_unsatisfied:
        return None, R_ROSTER_FULL_NO_DROP, "The roster would be over the limit and no good drop was found.", None
    for pick in cand.picks_out:
        key = _pick_key(pick)
        if key in new.moved_picks:
            return None, R_PICK_ALREADY_MOVED, f"{_pick_label(pick)} was already moved by an earlier step.", new.moved_picks[key]
        if new.pick_known and key not in new.picks:
            return None, R_PICK_NOT_OWNED, f"{_pick_label(pick)} is not one of your picks.", None
    if cand.picks_out and not new.pick_known:
        ctx.note("picks_unverified")

    before = {pos: _healthy_count(new, pos) for pos in {r["position"] for r in [*cand.ins, *cand.outs]}}
    _, open_before = _lineup(list(new.active.values()), ctx.settings)
    for pid in out_ids:
        new.moved_out[pid] = cand.id
        del new.active[pid]
    for row in cand.ins:
        new.active[row["player_id"]] = row
    for pick in cand.picks_out:
        new.moved_picks[_pick_key(pick)] = cand.id
        new.picks.pop(_pick_key(pick), None)

    if ctx.active_limit is not None and len(new.active) > ctx.active_limit:
        code = R_ROSTER_OVER_LIMIT if cand.drop_ids else R_ROSTER_FULL_NO_DROP
        if cand.kind == KIND_WAIVER and not cand.drop_ids and not cand.drop_known:
            ctx.note("waiver_drop_not_connected")
        detail = f"Roster would be {len(new.active)} of {ctx.active_limit}."
        if cand.kind == KIND_WAIVER and cand.drop_known and cand.no_good_drop and cand.drop_why:
            detail += f" {cand.drop_why}"
        return None, code, detail, None

    lineup_after, open_after = _lineup(list(new.active.values()), ctx.settings)
    extra = _extra_slots(open_after, open_before)
    if extra:
        return None, R_NO_LEGAL_LINEUP, f"Leaves {', '.join(extra)} open with no healthy player to start.", None

    for pos, count in before.items():
        guard = new.guards.get(pos)
        if guard is not None and _healthy_count(new, pos) < guard[0]:
            return None, R_REOPENS_HOLE, f"Takes a healthy {pos} away from a hole an earlier step filled.", guard[1]

    aged_add = _ageing_depth_add(cand, ctx)
    if aged_add is not None:
        return None, R_GOAL_MISMATCH, aged_add, None

    goal_failure = _goal_check(cand, state, new, lineup_after, ctx)
    if goal_failure is not None:
        return None, R_GOAL_MISMATCH, goal_failure[0], goal_failure[1]

    for hid in cand.serves:
        new.served[hid] = cand.id
        pos = ctx.holes_by_id[hid]["position"] if hid in ctx.holes_by_id else ""
        if pos and pos in before:
            new.guards[pos] = (_healthy_count(new, pos), cand.id)
    return new, None, None, None


def _ageing_depth_add(cand: _Cand, ctx: _Ctx) -> str | None:
    """A waiver add must agree with the goal. A rebuild never adds an ageing player, even for a need: the hole is better
    filled by a young player or by a trade. A team already out of the title race does not spend a roster spot on an ageing
    player for depth, but may still use one to fill a real hole."""

    if cand.kind != KIND_WAIVER:
        return None
    rebuild = ctx.group == "rebuild"
    if not (rebuild or (ctx.out_of_title and not cand.serves)):
        return None
    aged = [r for r in cand.ins if _phase(r) in ("declining", "cliff")]
    if not aged:
        return None
    if rebuild:
        return f"A rebuild plan does not add ageing {_names(aged)} ({_phase(aged[0])}); a young player or a trade fills the hole."
    return f"A plan for a team out of the title race does not add ageing {_names(aged)} ({_phase(aged[0])}) for depth when no hole needs him."


def _goal_check(cand: _Cand, before: _State, after: _State, lineup_after: pd.DataFrame, ctx: _Ctx) -> tuple[str, str | None] | None:
    sold_protected = [r for r in cand.outs if r["player_id"] in ctx.protected and r["player_id"] not in cand.drop_ids]
    if not sold_protected:
        return None
    hold = ctx.protected[sold_protected[0]["player_id"]]
    if ctx.group == "rebuild":
        aged = [r for r in cand.ins if _phase(r) in ("declining", "cliff")]
        young_back = [r for r in cand.ins if _phase(r) == "rising"]
        if aged and not young_back:
            return (
                f"A rebuild plan sells {_names(sold_protected)} ({_phase(sold_protected[0])}) for ageing {_names(aged)} ({_phase(aged[0])}).",
                hold["id"],
            )
        if not cand.ins and not cand.picks_in:
            return (f"A rebuild plan sells {_names(sold_protected)} and gets nothing back.", hold["id"])
    if ctx.group == "contender":
        starts = _starter_ids(lineup_after)
        if not any(r["player_id"] in starts for r in cand.ins):
            return (f"A contender plan sells starter {_names(sold_protected)} without getting a starter back.", hold["id"])
    return None


def _run(cands: Sequence[_Cand], base: _State, ctx: _Ctx):
    """Apply candidates in order from the baseline. Returns (final_state, failures)."""

    state = base
    failures: list[tuple[_Cand, str, str, str | None]] = []
    for c in cands:
        nxt, code, detail, conflict = _apply(state, c, ctx)
        if nxt is None:
            failures.append((c, code or "", detail or "", conflict))
        else:
            state = nxt
    return state, failures


def _simulate(ordered: Sequence[_Cand], base: _State, ctx: _Ctx, rejected: list[dict[str, Any]]) -> list[_Cand]:
    state = base
    kept: list[_Cand] = []
    for c in ordered:
        nxt, code, detail, conflict = _apply(state, c, ctx)
        if nxt is None:
            rejected.append(_reject(c, code or R_ORDER_CONFLICT, detail or "", conflict))
            continue
        state = nxt
        kept.append(c)
    return kept


def _dependencies(kept: Sequence[_Cand], base: _State, ctx: _Ctx) -> dict[str, list[str]]:
    """Leave-one-out: B depends on A when B is legal with A and not without it."""

    deps: dict[str, list[str]] = {}
    for k, step in enumerate(kept):
        for j in range(k):
            others = [c for i, c in enumerate(kept[: k + 1]) if i != j]
            _, failures = _run(others, base, ctx)
            if any(f[0] is step for f in failures):
                deps.setdefault(step.id, []).append(kept[j].id)
    return deps


def _reject(cand: _Cand, code: str, detail: str, conflicts_with: str | None = None) -> dict[str, Any]:
    out = {"id": cand.id, **cand.public(), "reason": code, "detail": detail, "conflicts_with": conflicts_with}
    out["serves"] = list(cand.serves)
    return out


# --- holds -------------------------------------------------------------------------------------------------------


def _build_holds(
    group: str, base_lineup: pd.DataFrame, base: _State, profile: Mapping[str, Any], goal: Mapping[str, Any], out_of_title: bool = False
) -> list[dict[str, Any]]:
    """The goal's protected core: who the plan keeps unless a trade is consistent with the goal."""

    holds: list[dict[str, Any]] = []
    # A kicker or a team defense is a weekly pick-up, never a long-term asset to protect.
    rows = sorted((r for r in base.active.values() if r["position"] not in NO_HOLD_POSITIONS), key=lambda r: (-r["plan_score"], r["player_id"]))
    if group == "rebuild":
        core = [r for r in rows if _phase(r) == "rising"][:MAX_HOLDS]
        why = "rebuild goal: young player on the rise"
    elif group == "contender":
        starters = _starter_ids(base_lineup)
        core = [r for r in rows if r["player_id"] in starters and _phase(r) in ("prime", "rising") and not _ruled_out(r)][:MAX_HOLDS]
        why = "next season: top starter in his prime" if out_of_title else "win-now goal: top starter in his prime"
    else:
        return holds
    for r in core:
        phase = _phase(r)
        facts = [
            _fact("age_profile.phase", f"age.{r['player_id']}.phase", {"age": r["age"], "phase": phase}, f"{_short(r['name'])} is {r['age']:g} and {phase} for {r['position']}"),
            _fact("valued_frame.score", f"score.{r['player_id']}", r["plan_score"], f"Value score {r['plan_score']:g}"),
            _fact("trade_posture.resolve_posture", "posture.group", group, f"Goal is {group}"),
        ]
        holds.append(
            {
                "id": step_id(KIND_HOLD, [], [r["player_id"]]),
                "kind": KIND_HOLD,
                "row": r,
                "why": why,
                "facts": facts,
                "players_out_blocked": [_public_player(r)],
            }
        )
    return holds


def _trade_state(trade_window: Mapping[str, Any] | None) -> dict[str, Any] | None:
    """One plain line when trades are closed; None otherwise. The league's settings give a deadline week but no reopening
    date, so none is stated."""

    if not (trade_window or {}).get("trade_deadline_passed"):
        return None
    week = (trade_window or {}).get("trade_deadline_week")
    label = f"Trades are closed: the league's deadline was week {week}." if week else "Trades are closed: the league's deadline has passed."
    return {"open": False, "deadline_week": week, "label": label}


def _tempted_holds(holds: Sequence[dict[str, Any]], cands: Sequence["_Cand"], deadline_passed: bool) -> list[dict[str, Any]]:
    """The holds with a real decision behind them, each with the evidence added. A protected player nobody is proposing to move
    is not a step: "Keep X" with nothing to decide is noise. The temptations are a trade idea that sends him out (not once
    trades are closed) and a waiver add whose drop options include him."""

    shown: list[dict[str, Any]] = []
    for h in holds:
        pid = h["row"]["player_id"]
        evidence: list[dict[str, Any]] = []
        for c in cands:
            if c.kind in (KIND_TRADE, KIND_PICK) and not deadline_passed and any(r["player_id"] == pid for r in c.outs):
                evidence.append(
                    _fact("trade_ideas", f"temptation.trade.{pid}", c.id, f"A trade idea would send him out: {c.action()}")
                )
            elif c.kind == KIND_WAIVER and any(o.get("player_id") == pid for o in c.drop_options):
                evidence.append(
                    _fact("waiver_drops", f"temptation.drop.{pid}", c.id, f"A waiver add for {_names(c.ins)} lists him as a possible drop")
                )
        if evidence:
            shown.append({**h, "facts": [*h["facts"], *evidence[:2]]})
    return shown


def _ir_steps(
    base: "_State",
    kept: Sequence["_Cand"],
    ir_eligible_ids: Sequence[Any],
    ir_open_slots: int | None,
    active_limit: int | None,
) -> list[dict[str, Any]]:
    """One step per injured active player the league lets go to IR while an IR spot is open (spots an earlier waiver step
    already uses are not counted). It does not wait for a waiver add to need the spot: it is roster room and a clean lineup."""

    if not ir_open_slots or ir_open_slots <= 0:
        return []
    moved = {r["player_id"] for c in kept for r in c.outs}
    used = sum(1 for c in kept if c.kind == KIND_WAIVER and c.drop_ids and c.drop_action == "move_to_ir")
    room = ir_open_slots - used
    if room <= 0:
        return []
    eligible = [base.active[p] for p in (_pid(x) for x in ir_eligible_ids) if p in base.active and p not in moved]
    eligible.sort(key=lambda r: (-r["plan_score"], r["player_id"]))
    out: list[dict[str, Any]] = []
    for r in eligible[:room]:
        pid = r["player_id"]
        label = _text(r.get("injury_status")) or _text(r.get("status")) or "out"
        facts = [
            _fact("injury_status", f"injury.{pid}", {"status": r.get("status"), "injury_status": r.get("injury_status")}, f"{_short(r['name'])} is listed {label}"),
            _fact("roster_limits", "ir.open_slots", ir_open_slots, f"{ir_open_slots} IR spot{'s' if ir_open_slots != 1 else ''} open"),
        ]
        if active_limit is not None:
            facts.append(_fact("roster_limits", "roster.active", len(base.active), f"{len(base.active)} of {active_limit} active spots used"))
        out.append(
            {
                "id": step_id(KIND_IR, [], [pid]),
                "kind": KIND_IR,
                "action": f"Move {_short(r['name'])} to IR",
                "players_in": [],
                "players_out": [_public_player(r)],
                "picks_in": [],
                "picks_out": [],
                "serves": [],
                "goal": "Free a roster spot: he cannot play and an IR spot is open",
                "because": facts,
                "depends_on": [],
                "enables": [],
                "timing": {"when": WHEN_ONGOING, "label": "Any time", "deadline_week": None},
                "alternative": None,
                "requires_partner": False,
                "unverified": [],
            }
        )
    return out


def _hold_step(h: Mapping[str, Any]) -> dict[str, Any]:
    row = h["row"]
    return {
        "id": h["id"],
        "kind": KIND_HOLD,
        "action": f"Keep {_short(row['name'])}",
        "players_in": [],
        "players_out": [],
        "players_held": [_public_player(row)],
        "picks_in": [],
        "picks_out": [],
        "serves": [],
        "goal": h["why"],
        "because": h["facts"],
        "depends_on": [],
        "enables": [],
        "timing": {"when": WHEN_ONGOING, "label": "Through this plan", "deadline_week": None},
        "alternative": None,
        "requires_partner": False,
    }


# --- facts, steps ------------------------------------------------------------------------------------------------


def _add_facts(
    c: _Cand,
    holes_by_id: Mapping[str, Mapping[str, Any]],
    need_by_pos: Mapping[str, Mapping[str, Any]],
    posture: Mapping[str, Any],
    profile: Mapping[str, Any],
    odds: Mapping[str, Any] | None,
    bye_cover: Mapping[str, Any] | None,
    game_lines: Mapping[str, Mapping[str, Any]] | None = None,
    week: int | None = None,
) -> None:
    facts = c.facts
    for hid in c.serves:
        facts.extend(holes_by_id[hid]["facts"][:1])
    for row in c.ins:
        phase = _phase(row)
        if phase != "unknown" and row["age"] is not None:
            facts.append(_fact("age_profile.phase", f"age.{row['player_id']}.phase", {"age": row["age"], "phase": phase}, f"{_short(row['name'])} is {row['age']:g}: {phase} for {row['position']}"))
        entry = need_by_pos.get(row["position"])
        if entry and c.kind == KIND_WAIVER:
            up = entry.get("upgrade") or {}
            if _text(up.get("player_id")) == row["player_id"] and (float_finite_or_none(up.get("ppw")) or 0) > 0:
                facts.append(
                    _fact("roster_value_model.assess_needs", f"needs.{row['position']}.upgrade", {"ppw": up.get("ppw"), "ros": up.get("ros")}, f"Adds about {float_finite_or_none(up.get('ppw')):.1f} points a week at {row['position']}")
                )
    if c.kind == KIND_WAIVER:
        for row in c.ins:
            line = _line_fact(row, game_lines, None)
            if line is not None:
                facts.append(line)
            drop = next((r for r in c.outs if r["player_id"] in c.drop_ids), None)
            if drop is not None and c.drop_detail:
                facts.append(_drop_fact(row, drop, c))
            facts.append(_fact("waivers_logic.shared_waiver_adds", f"waiver.{row['player_id']}.score", row["plan_score"], f"{_short(row['name'])} value score {row['plan_score']:g}; top shared waiver add for your roster"))
    else:
        idea = c.source
        gain = float_finite_or_none(idea.get("trade_gain"))
        if gain is not None:
            facts.append(_fact("trade_ideas", "trade.gain", {"gain": gain, "send": idea.get("my_score"), "receive": idea.get("their_score")}, f"Trade value moves {gain:+,.0f} in your favour (you send {idea.get('my_score')}, you get {idea.get('their_score')})"))
        if idea.get("partner_mode") or idea.get("my_mode"):
            facts.append(_fact("trade_ideas", "trade.modes", {"you": idea.get("my_strategy"), "partner": idea.get("partner_strategy")}, f"You are {idea.get('my_strategy') or 'unset'}; {c.partner or 'the partner'} is {idea.get('partner_strategy') or 'unset'}"))
        for row in c.outs:
            if row["player_id"] not in c.drop_ids and _phase(row) != "unknown":
                facts.append(_fact("age_profile.phase", f"age.{row['player_id']}.phase", {"age": row["age"], "phase": _phase(row)}, f"You give {_short(row['name'])}, {_phase(row)} for {row['position']}"))
                break
        picks = (profile.get("picks") or {}) if profile else {}
        if (c.picks_out or c.picks_in) and picks.get("count") is not None:
            facts.append(_fact("team_profile.picks", "picks.capital", {"capital": picks.get("capital"), "firsts": picks.get("firsts")}, f"You hold {picks.get('firsts')} first-round pick(s), capital {picks.get('tier')}"))
    if posture and _text(posture.get("key")):
        facts.append(_fact("trade_posture.resolve_posture", "posture.key", _text(posture.get("key")), f"Your goal: {_text(posture.get('label')) or _text(posture.get('key'))}"))
    # De-duplicate by key, keep order.
    seen: set[str] = set()
    unique = []
    for f in facts:
        if f["key"] in seen:
            continue
        seen.add(f["key"])
        unique.append(f)
    c.facts = unique


def _drop_fact(add: Mapping[str, Any], drop: Mapping[str, Any], cand: _Cand) -> dict[str, Any]:
    """Why this player is the one to give up for this add: the drop engine's own reason and lineup effect."""

    detail = cand.drop_detail
    effect = detail.get("effect") or {}
    reasons = [str(r) for r in detail.get("reasons") or () if r]
    pts = float_finite_or_none(effect.get("lineup_points_ros"))
    weeks = effect.get("weeks")
    verb = "Moves to IR" if cand.drop_action == "move_to_ir" else "Goes"
    parts = [f"{_short(drop['name'])}: {reasons[0]}" if reasons else f"{verb} for {_short(add['name'])}"]
    if pts is not None and weeks:
        parts.append(f"net {pts:+.0f} lineup points over the next {weeks} weeks" if abs(pts) >= 0.5 else "no change to your lineup points")
    return _fact(
        "drop_candidates.suggest_drop_for_add",
        f"drop.{drop['player_id']}",
        {"action": cand.drop_action, "lineup_points_ros": pts, "weeks": weeks, "reasons": reasons[:2]},
        "; ".join(parts),
    )


def _line_fact(row: Mapping[str, Any], game_lines: Mapping[str, Mapping[str, Any]] | None, week: int | None) -> dict[str, Any] | None:
    """The published spread and total for this player's next game, as one plain fact. ``week`` limits it to a game in that
    week (a lineup start cares about this week's game only); None takes his next game whenever it is. Missing lines give
    no fact, never a guess."""

    game = (game_lines or {}).get(row["team"]) if row.get("team") else None
    if not game or (week is not None and game.get("week") != week):
        return None
    spread, total = float_finite_or_none(game.get("spread_line")), float_finite_or_none(game.get("total_line"))
    if spread is None or total is None or not game.get("opponent"):
        return None
    team, opp = row["team"], _text(game.get("opponent")).upper()
    where = "vs" if game.get("is_home") else "at"
    implied = (total - spread) / 2
    side = f"{team} is favored by {abs(spread):g}" if spread < 0 else (f"{team} is an underdog by {spread:g}" if spread > 0 else f"{team} is a pick'em")
    when = "" if week is not None or game.get("week") is None else f"Week {game.get('week')}: "
    return _fact(
        "nfl_schedule.team_matchup_for_week",
        f"line.{row['player_id']}",
        {"week": game.get("week"), "opponent": opp, "is_home": bool(game.get("is_home")), "spread": spread, "total": total, "implied_total": implied},
        f"{when}{side} {where} {opp}; game total {total:g}, about {implied:.1f} points for {team}",
    )


def _timing(kind: str, trade_window: Mapping[str, Any] | None, season_phase: str, week: int | None) -> dict[str, Any]:
    if kind == KIND_WAIVER:
        if season_phase == "offseason_adjacent":
            return {"when": WHEN_OFFSEASON, "label": "Offseason", "deadline_week": None}
        return {"when": WHEN_WAIVER, "label": "Before the next waiver run", "deadline_week": None}
    if kind == KIND_LINEUP:
        return {"when": WHEN_KICKOFF, "label": "Before kickoff", "deadline_week": week}
    if season_phase == "offseason_adjacent":
        return {"when": WHEN_OFFSEASON, "label": "Offseason", "deadline_week": None}
    deadline = (trade_window or {}).get("trade_deadline_week")
    if season_phase == "playoff_push":
        return {"when": WHEN_BEFORE_PLAYOFFS, "label": "Before the playoffs", "deadline_week": deadline}
    left = (trade_window or {}).get("weeks_to_deadline")
    label = "Before the trade deadline" + (f" (week {deadline})" if deadline else "")
    return {"when": WHEN_TRADE_DEADLINE, "label": label, "deadline_week": deadline, "weeks_left": left}


def _goal_line(c: _Cand, holes_by_id: Mapping[str, Mapping[str, Any]]) -> str:
    if c.serves:
        return "; ".join(holes_by_id[h]["text"] for h in c.serves if h in holes_by_id)
    return "Depth and upgrade; no open hole"


def _step_dict(
    c: _Cand,
    depends: list[str],
    alternative: Mapping[str, Any] | None,
    trade_window: Mapping[str, Any] | None,
    season_phase: str,
    week: int | None,
    holes_by_id: Mapping[str, Mapping[str, Any]],
    pick_known: bool,
) -> dict[str, Any]:
    pub = c.public()
    return {
        "id": c.id,
        **pub,
        "serves": list(c.serves),
        "goal": _goal_line(c, holes_by_id),
        "because": c.facts,
        "depends_on": depends,
        "enables": [],
        "timing": _timing(c.kind, trade_window, season_phase, week),
        "alternative": dict(alternative) if alternative else None,
        "requires_partner": c.kind in (KIND_TRADE, KIND_PICK),
        "unverified": ["picks"] if c.picks_out and not pick_known else [],
    }


def _week_state(week_context: Mapping[str, Any] | None, base: _State, week: int | None) -> dict[str, Any] | None:
    """Where this week stands for the roster: how many players are locked in a started game, whether anyone can still
    be moved, and the next kickoff among those who can."""

    if week_context is None:
        return None
    started = {_pid(p) for p in week_context.get("started_ids") or ()}
    byes = {_pid(p) for p in week_context.get("bye_ids") or ()}
    ids = set(base.active)
    open_ids = sorted(ids - started - byes)
    kickoffs = week_context.get("kickoff_by_player") or {}
    upcoming = sorted(str(kickoffs[p]) for p in open_ids if kickoffs.get(p))
    week_over = bool(ids) and not open_ids
    if week_over:
        label = f"Week {week} games are done for your players. Your next lineup opens when the week rolls over." if week else "This week's games are done for your players."
    else:
        locked = len(started & ids)
        label = f"{locked} of your players are locked in games that already started." if locked else "No game has started for your players yet."
    return {"week": week, "week_over": week_over, "locked_count": len(started & ids), "bye_count": len(byes & ids), "next_kickoff_at": upcoming[0] if upcoming else None, "label": label}


def _week_lineup(rows: Sequence[Mapping[str, Any]], settings: Mapping[str, Any], current: set[str], week_context: Mapping[str, Any] | None) -> pd.DataFrame:
    """The lineup for THIS week: byes and ruled-out players never start, projected points rank the rest, and a player whose
    game has started stays where he is. With no week inputs it is the season-value lineup."""

    if not rows:
        return pd.DataFrame()
    frame = pd.DataFrame([dict(r) for r in rows])
    if week_context is None:
        return suggest_optimal_lineup(frame, dict(settings), score_field="plan_score", bye_player_ids=())
    started = {_pid(p) for p in week_context.get("started_ids") or ()}
    return suggest_optimal_lineup(
        frame,
        dict(settings),
        score_field="plan_score",
        weekly_points={str(k): v for k, v in (week_context.get("weekly_points") or {}).items()},
        bye_player_ids={_pid(p) for p in week_context.get("bye_ids") or ()},
        started_player_ids=started,
        locked_starter_ids=started & current,
    )


def _points(week_context: Mapping[str, Any] | None, pid: str) -> float | None:
    value = ((week_context or {}).get("weekly_points") or {}).get(pid)
    return float_finite_or_none(value)


def _lineup_step(
    current_starter_ids: Sequence[Any] | None,
    state: _State,
    settings: Mapping[str, Any],
    waiver_steps: Sequence[_Cand],
    bye_cover: Mapping[str, Any] | None,
    week_context: Mapping[str, Any] | None,
    week_state: Mapping[str, Any] | None,
    week: int | None,
    note: Any,
    *,
    next_kickoff_at: str | None = None,
    game_lines: Mapping[str, Mapping[str, Any]] | None = None,
) -> dict[str, Any] | None:
    if current_starter_ids is None:
        note("current_lineup_missing")
        return None
    current = {_pid(p) for p in current_starter_ids if _pid(p)}
    if week_state is not None and week_state["week_over"]:
        return None  # every player's game is done: there is no lineup left to set this week
    lineup = _week_lineup(list(state.active.values()), settings, current, week_context)
    suggested = _starter_ids(lineup)
    slots = _slot_by_id(lineup)
    ins = sorted(suggested - current)
    outs = sorted(current - suggested)
    if not ins and not outs:
        return None
    rows = {**state.active}
    in_rows = [rows[i] for i in ins if i in rows]
    out_rows = [rows[i] for i in outs if i in rows]
    # An out player who left the roster (traded) cannot be benched here; only roster players are listed.
    if not in_rows and not out_rows:
        return None
    byes = {_pid(p) for p in (week_context or {}).get("bye_ids") or ()}
    facts: list[dict[str, Any]] = []
    for r in in_rows[:2]:
        slot = slots.get(r["player_id"])
        pts = _points(week_context, r["player_id"])
        fit = f"{_short(r['name'])} is the best fit for your {slot} slot"
        facts.append(_fact("team_eval.suggest_optimal_lineup", f"lineup.slot.{r['player_id']}", {"slot": slot, "projected_points": pts}, fit + (f", projected for {pts:.1f} points" if pts is not None else "")))
        facts.append(_fact("valued_frame.score", f"score.{r['player_id']}", r["plan_score"], f"{_short(r['name'])} value score {r['plan_score']:g}"))
        line = _line_fact(r, game_lines, week)
        if line is not None:
            facts.append(line)
    for r in out_rows[:2]:
        pts = _points(week_context, r["player_id"])
        if r["player_id"] in byes:
            why = "on a bye this week"
        elif _ruled_out(r):
            why = "ruled out"
        elif pts is not None:
            why = f"projected for {pts:.1f} points, fewer than the player replacing him"
        else:
            why = f"lower score than the player replacing him (score {r['plan_score']:g})"
        facts.append(_fact("team_eval.suggest_optimal_lineup", f"lineup.bench.{r['player_id']}", {"score": r["plan_score"], "projected_points": pts, "ruled_out": _ruled_out(r), "on_bye": r["player_id"] in byes, "injury_status": r["injury_status"]}, f"{_short(r['name'])} comes out: {why}"))
    if bye_cover and bye_cover.get("week") == week:
        facts.append(_fact("bye_cover.build_bye_cover_tile", "bye.week", {"week": week}, f"A {bye_cover.get('position')} is on bye this week"))
    if len(facts) < MIN_FACTS:
        return None
    waiver_ids = {r["player_id"]: c.id for c in waiver_steps for r in c.ins}
    depends = sorted({waiver_ids[r["player_id"]] for r in in_rows if r["player_id"] in waiver_ids})
    kickoffs = (week_context or {}).get("kickoff_by_player") or {}
    started = {_pid(p) for p in (week_context or {}).get("started_ids") or ()}
    moving = [r["player_id"] for r in [*in_rows, *out_rows] if r["player_id"] not in started]
    first = sorted(str(kickoffs[p]) for p in moving if kickoffs.get(p))
    kickoff_at = first[0] if first else next_kickoff_at
    if kickoff_at is None:
        note("kickoff_time_unknown")
    sid = step_id(KIND_LINEUP, ins, outs)
    return {
        "id": sid,
        "kind": KIND_LINEUP,
        "action": "Set your lineup: start " + _names(in_rows) + (f", bench {_names(out_rows)}" if out_rows else ""),
        "players_in": [_public_player(r) for r in in_rows],
        "players_out": [_public_player(r) for r in out_rows],
        "picks_in": [],
        "picks_out": [],
        "serves": [],
        "goal": "Start the best legal lineup this week",
        "because": facts,
        "depends_on": depends,
        "enables": [],
        "timing": {"when": WHEN_KICKOFF, "label": "Before kickoff", "deadline_week": week, "kickoff_at": kickoff_at},
        "alternative": None,
        "requires_partner": False,
    }


def _order_steps(steps: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Holds, waivers, lineup, then trades; stable inside a tier; a step never precedes one it depends on."""

    by_id = {s["id"]: s for s in steps}
    # Stable sort: inside a tier the input order (holds by value, then the simulation's execution order) is kept.
    base = sorted(steps, key=lambda s: _TIER[s["kind"]])
    out: list[dict[str, Any]] = []
    placed: set[str] = set()

    def place(s: dict[str, Any]) -> None:
        if s["id"] in placed:
            return
        for d in s["depends_on"]:
            if d in by_id:
                place(by_id[d])
        placed.add(s["id"])
        out.append(s)

    for s in base:
        place(s)
    return out


def _link_enables(steps: list[dict[str, Any]], kept: Sequence[_Cand], base: _State) -> None:
    by_id = {s["id"]: s for s in steps}
    for s in steps:
        for d in s["depends_on"]:
            if d in by_id and s["id"] not in by_id[d]["enables"]:
                by_id[d]["enables"].append(s["id"])
    # A player a lineup step starts must not leave before it runs: a later step that sends him depends on the lineup step.
    for s in steps:
        if s["kind"] != KIND_LINEUP:
            continue
        started = {p["player_id"] for p in s["players_in"]}
        for t in steps:
            if t["kind"] in (KIND_TRADE, KIND_PICK) and started & {p["player_id"] for p in t["players_out"]}:
                if s["id"] not in t["depends_on"]:
                    t["depends_on"].append(s["id"])
                if t["id"] not in s["enables"]:
                    s["enables"].append(t["id"])
    for s in steps:
        s["depends_on"] = sorted(set(s["depends_on"]))
        s["enables"] = sorted(set(s["enables"]))
