"""What would YOUR team have done without one move, with everybody else's season exactly as it happened.

No replay. The season already holds everything this needs:

* every player's weekly points (``final.points``; they do not depend on rosters, see test_counterfactual_shares_all_dice),
* every team's real score each week and the real schedule (``final.history``),
* the user's lineup, roster and the pre-week projections as the engine saw them going into each week (``SeasonTape``, read in one cheap
  pass over the event log).

The lineup without a move, from the week it took effect (``alt_lineup``):

1. take the lineup the user really started;
2. take out the players the move brought in;
3. put back the players it sent away or dropped as available (see the note on ``alt_lineup``);
4. fill the open starting spots, and only those, with the best available player by THAT WEEK'S PROJECTION (what was known before the week
   was played, never the actual points), so no hindsight and no other change;
5. a returned player who is projected above the lowest-projected starter he could replace takes that spot.

If the acquired player never started and the returned ones would not have, the lineup is the real one and the impact is exactly zero.

Then the user's results are recomputed against the real opponent scores with the engine's own standings (``rank_teams``), tiebreaks and
playoff round (``play_round``). The playoff outcome is worked out only as far as it can be known: see ``_without_playoffs``.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Mapping, Sequence

from modules.sim.analysis import PLAYOFF_VALUE
from modules.sim.game_engine import bracket_slots, play_round, rank_teams
from modules.sim.game_eval import Evaluator
from modules.sim.game_state import GameState, _record_games, apply_event, effective_lineup
from modules.sim.game_types import GameSnapshot
from modules.sim.lineup import SlotPlan, _eligible, carry_lineup
from modules.sim.types import is_pick_id

# Not a real playoff label: "made the playoffs, how far is not known" (the bracket without the move differs from the real one).
MADE_PLAYOFFS = "made_playoffs"
EPS = 1e-9


@dataclass
class WeekTape:
    """What the engine had going into one week (the moment before it was scored)."""

    lineup: list[tuple[str, str | None]]
    roster: list[str]
    proj: dict[str, float]  # the engine's projection for that week, for the roster and every player a move could give back
    status: dict[str, str]  # "healthy" | "out" | "bye", as known before the week


@dataclass
class SeasonTape:
    weeks: dict[int, WeekTape] = field(default_factory=dict)
    team_scores: dict[int, dict[str, float]] = field(default_factory=dict)  # every team's real score, every week


def _points(final: GameState, pid: str, week: int) -> float:
    hist = final.points.get(pid) or ()
    value = hist[week - 1] if 0 < week <= len(hist) else None
    return float(value) if value is not None else 0.0


def _score(final: GameState, lineup: Sequence[Sequence[Any]], week: int) -> float:
    """A lineup's total, the same sum and rounding the engine uses (``game_engine._team_score``)."""

    return round(sum(_points(final, pid, week) for _, pid in lineup if pid), 2)


def record_tape(snap: GameSnapshot, events: Sequence[Mapping[str, Any]], final: GameState, extra: set[str], first_week: int) -> SeasonTape:
    """Fold the event log once and keep, for each week from ``first_week`` on, the user's lineup, roster and projections as they stood
    just before the week was scored, plus every team's real score for every week. Reads the log only: nothing is simulated."""

    user = snap.user_team.tid
    state = GameState(snap)
    tape = SeasonTape()
    for ev in events:
        if ev["type"] == "week_scored":
            week = state.week
            pts = ev["payload"]["points"]
            tape.team_scores[week] = {
                tid: round(sum(float(pts.get(pid) or 0.0) for _, pid in effective_lineup(state, tid) if pid), 2) for tid in snap.tids
            }
            if week >= first_week:
                view = snap.view_for(state)
                evaluator = Evaluator(view, state)
                roster = list(state.rosters[user])
                names = [*roster, *sorted(extra - set(roster))]
                tape.weeks[week] = WeekTape(
                    lineup=[(slot, pid) for slot, pid in effective_lineup(state, user)], roster=roster,
                    proj={pid: evaluator.proj(pid, week) for pid in names},
                    status={pid: evaluator.status(pid, week) for pid in names},
                )
        apply_event(state, snap, ev)
    return tape


def alt_lineup(snap: GameSnapshot, rec: WeekTape, gone: set[str], back: set[str]) -> list[tuple[str, str | None]]:
    """The user's starting lineup for one week without the move that brought in ``gone`` and sent away ``back``.

    A returned player ("back") is treated as the user's even when another team picked him up afterwards: the question is what the
    user's own team would have done, not whether the player could have stayed.
    """

    plan = SlotPlan(snap.settings.slots)
    previous: list[tuple[str, str | None]] = [(slot, None if pid in gone else pid) for slot, pid in rec.lineup]
    started = {pid for _, pid in previous if pid}
    pool = (set(rec.roster) - gone) | {pid for pid in back if pid in rec.proj}
    pos = {pid: snap.players[pid].pos for pid in pool}
    entries = [
        (rec.proj[pid], pid, pos[pid]) for pid in sorted(pool)
        if pid in rec.proj and (pid in started or rec.status.get(pid) == "healthy")
    ]
    lineup = [list(row) for row in carry_lineup(plan, previous, entries)]
    # A returned player who would have started (projected above the weakest starter whose spot he can take) takes that spot.
    taken = {row[1] for row in lineup if row[1]}
    for pid in sorted((p for p in back if p in rec.proj and p not in taken and rec.status.get(p) == "healthy"), key=lambda p: (-rec.proj[p], p)):
        if pid not in pos:
            continue
        spots = [i for i, (slot, held) in enumerate(lineup) if _eligible(slot, pos[pid]) and held not in back]
        if not spots:
            continue
        low = min(spots, key=lambda i: (rec.proj.get(lineup[i][1], -1.0) if lineup[i][1] else -1.0, lineup[i][1] or ""))
        held = lineup[low][1]
        if held is None or rec.proj[pid] > rec.proj.get(held, 0.0):
            lineup[low][1] = pid
    return [(slot, pid) for slot, pid in lineup]


def _real_last_round(label: str, total_rounds: int) -> int:
    """The last playoff round the user was really alive for (a bye round counts), from his final label."""

    if label in ("champion", "runner_up"):
        return total_rounds
    if label == "semifinal":
        return max(1, total_rounds - 1)
    if label.startswith("lost_round_"):
        return int(label.rsplit("_", 1)[1])
    return 0


def _without_playoffs(
    snap: GameSnapshot, final: GameState, tape: SeasonTape, alt: GameState, alt_scores: Mapping[int, float], real_label: str,
) -> tuple[str, int | None]:
    """The user's playoff label without the move, and his seed, as far as it can be known.

    * the recomputed standings (the engine's ``rank_teams``, tiebreaks included) say whether he makes the playoffs: not in the seeds
      is a certain "missed";
    * in the seeds with the same seed list as the real bracket: the bracket is replayed round by round with every team's real score
      (the user's replaced) through the engine's ``play_round``, as long as the user's lineup for each round is a real one (he was
      really alive in that round). Past that his lineup is unknown and only "made the playoffs" can be said;
    * in the seeds with a different seed list: the bracket is not the real one, so only "made the playoffs" is known.
    """

    user = snap.user_team.tid
    S = snap.settings
    seeds = rank_teams(snap, alt)[: S.playoff_teams]
    seat = seeds.index(user) + 1 if user in seeds else None
    if final.playoff is None or user not in seeds:
        return "missed", seat
    if list(final.playoff["seeds"]) != seeds:
        return MADE_PLAYOFFS, seat
    return bracket_label(snap, tape, seeds, user, alt_scores, _real_last_round(real_label, S.playoff_weeks)), seat


def bracket_label(
    snap: GameSnapshot, tape: SeasonTape, seeds: Sequence[str], user: str, user_scores: Mapping[int, float], last_round: int,
) -> str:
    """Play the bracket for ``seeds`` round by round (the engine's ``play_round``) with every team's real score except ``user``'s,
    which comes from ``user_scores`` (a week without an entry keeps his real score). ``last_round`` is the last round his lineup is a
    real one; if he has to play a game after it his lineup is unknown and the answer is only ``MADE_PLAYOFFS``."""

    S = snap.settings
    total = S.playoff_weeks
    alive: list[str | None] = bracket_slots(seeds)
    results = {tid: "lost_round_1" for tid in seeds}
    for rnd in range(1, total + 1):
        week = S.regular_weeks + rnd
        scores = dict(tape.team_scores[week])
        if user in alive and alive[alive.index(user) ^ 1] is not None:
            if rnd > last_round:
                return MADE_PLAYOFFS
            scores[user] = user_scores.get(week, scores[user])
        _, alive, eliminated = play_round(alive, scores, seeds, rnd, total)
        results.update(eliminated)
    if len(alive) == 1 and alive[0]:
        results[alive[0]] = "champion"
    return results[user]


def _value(label: str, real_label: str) -> float:
    """The season value of a playoff label. "Made the playoffs" without a known depth is worth what the real run was worth when he
    also made it (no depth is credited either way), else the first round."""

    if label == MADE_PLAYOFFS:
        return PLAYOFF_VALUE.get(real_label, 0.0) if real_label != "missed" else PLAYOFF_VALUE["lost_round_1"]
    return PLAYOFF_VALUE.get(label, 0.0)


def without_move(
    snap: GameSnapshot, final: GameState, tape: SeasonTape, first_week: int, gone: set[str], back: set[str],
) -> dict[str, Any] | None:
    """The user's season with ``gone`` never brought in and ``back`` kept, from ``first_week``; None when nothing about it changes.

    Returns the change as ``{"wins", "ties", "pf", "season_value", "label", "seed", ...}``, each number the real season minus the
    season without the move; ``flips`` lists the weeks a game result changed (``delta`` +1: the move won you that game, -1: it cost
    you one)."""

    user = snap.user_team.tid
    S = snap.settings
    delta: dict[int, float] = {}
    for week, rec in sorted(tape.weeks.items()):
        if week < first_week:
            continue
        change = _score(final, alt_lineup(snap, rec, gone, back), week) - _score(final, rec.lineup, week)
        if abs(change) > EPS:
            delta[week] = change
    if not delta:
        return None
    alt = GameState(snap)
    flips: list[dict[str, Any]] = []
    for entry in final.history:
        week = int(entry["week"])
        if entry["kind"] != "regular":
            continue
        games = []
        for g in entry["games"]:
            if user in (g["home"], g["away"]) and week in delta:
                side, other = ("home_pts", "away_pts") if g["home"] == user else ("away_pts", "home_pts")
                new = {**g, side: round(float(g[side]) + delta[week], 2)}
                was, now = _sign(g[side] - g[other]), _sign(new[side] - new[other])
                if was != now:
                    flips.append({"week": week, "delta": 1 if was > now else -1})
                g = new
            games.append(g)
        _record_games(alt, games)
    real_label = (final.playoff or {}).get("results", {}).get(user, "missed")
    playoff_scores = {week: tape.team_scores[week][user] + d for week, d in delta.items() if week > S.regular_weeks}
    label, seat = _without_playoffs(snap, final, tape, alt, playoff_scores, real_label)
    real, now = final.stand[user], alt.stand[user]
    seeds = list((final.playoff or {}).get("seeds") or [])
    real_value = real["w"] + 0.5 * real["t"] + PLAYOFF_VALUE.get(real_label, 0.0)
    alt_value = now["w"] + 0.5 * now["t"] + _value(label, real_label)
    return {
        "wins": real["w"] - now["w"], "ties": real["t"] - now["t"], "pf": real["pf"] - now["pf"],
        "season_value": real_value - alt_value, "label": label, "real_label": real_label,
        "seed": seat, "real_seed": seeds.index(user) + 1 if user in seeds else None, "flips": flips,
    }


def _sign(x: float) -> int:
    return 0 if abs(x) < EPS else 1 if x > 0 else -1


def gone_and_back(snap: GameSnapshot, kind: str, cmd: Mapping[str, Any], res: Mapping[str, Any]) -> tuple[set[str], set[str]]:
    """The players a move brought in and the players it sent away or dropped (picks are not players: they never play)."""

    user = snap.user_team.tid
    if kind == "trade":
        p = cmd["payload"]
        sent, got = (p["give"], p["get"]) if p["team_a"] == user else (p["get"], p["give"])
        return {x for x in got if not is_pick_id(x)}, {x for x in sent if not is_pick_id(x)}
    p = res["payload"]
    return {p["add"]}, ({p["drop"]} if p.get("drop") else set())
