"""Auto-pick: choose one game per player per week, with a reason code and line.

Deterministic and pure. It uses only schedule, rest, availability and recent
production from past box scores. It does not use or show projections.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Optional

from modules.nba.scoring import ScoringConfig, score_log
from modules.nba.types import OUT, QUESTIONABLE, Game, GameLog


@dataclass(frozen=True)
class AutoPickConfig:
    """Tunable weights. Passed in, never read from module globals."""
    rest_bonus_per_day: float = 2.0
    max_rest_days_counted: int = 3
    back_to_back_penalty: float = 4.0
    home_bonus: float = 1.0
    questionable_penalty: float = 6.0
    last_game_bonus: float = 0.5  # a later game keeps more information
    rested_reason_days: int = 2
    recent_games: int = 5


@dataclass(frozen=True)
class GameContext:
    game: Game
    opponent_id: str
    is_home: bool
    rest_days: Optional[int]  # None when the team has no earlier game on record
    back_to_back: bool
    games_left: int  # eligible games for this player, including this one
    next_is_back_to_back: bool = False


@dataclass(frozen=True)
class AutoChoice:
    game_id: str
    reason_code: str
    reason_text: str
    form: float = 0.0  # recent production, informational only (never shown as a projection)


REASON_TEXT = {
    "only_game": "Only game left this week",
    "few_games": "His team plays only {n} games this week",
    "rested": "Rested {d} days before this game",
    "home_rested": "Home game after {d} days of rest",
    "avoids_back_to_back": "Healthy game before a back-to-back he may sit",
    "best_setup": "Best setup of his remaining games",
}


def recent_production(logs, config: ScoringConfig, n: int = 5) -> float:
    """Mean points over the last n final, played box scores (0 when none)."""
    played = [g for g in logs if g.final and not g.dnp]
    played = played[-n:]
    return round(sum(score_log(g, config) for g in played) / len(played), 2) if played else 0.0


def build_contexts(team_id: str, team_games, candidates) -> list:
    """GameContext for each candidate, using the team's full schedule for rest."""
    sched = sorted((g for g in team_games if g.status != "cancelled"),
                   key=lambda g: (g.tip_utc, g.game_id))
    idx = {g.game_id: i for i, g in enumerate(sched)}
    out = []
    for g in candidates:
        i = idx[g.game_id]
        prev = sched[i - 1] if i > 0 else None
        nxt = sched[i + 1] if i + 1 < len(sched) else None
        rest = (g.tip_utc.date() - prev.tip_utc.date()).days - 1 if prev else None
        b2b = rest == 0
        next_b2b = bool(nxt and (nxt.tip_utc.date() - g.tip_utc.date()).days == 1)
        home = g.home_team_id == team_id
        out.append(GameContext(g, g.away_team_id if home else g.home_team_id, home,
                               rest, b2b, len(candidates), next_b2b))
    return out


def _score(c: GameContext, availability: str, cfg: AutoPickConfig) -> float:
    s = 0.0
    if c.rest_days is not None:
        s += cfg.rest_bonus_per_day * min(c.rest_days, cfg.max_rest_days_counted)
    if c.back_to_back:
        s -= cfg.back_to_back_penalty
    if c.next_is_back_to_back:
        s += cfg.back_to_back_penalty / 4  # healthy game before a possible rest night
    if c.is_home:
        s += cfg.home_bonus
    if availability == QUESTIONABLE:
        s -= cfg.questionable_penalty
    return s


def _reason(best: GameContext, total_games: int, cfg: AutoPickConfig) -> tuple:
    if best.games_left == 1:
        code = "only_game" if total_games <= 1 else "few_games"
        text = REASON_TEXT[code].format(n=total_games)
    elif best.rest_days is not None and best.rest_days >= cfg.rested_reason_days:
        code = "home_rested" if best.is_home else "rested"
        text = REASON_TEXT[code].format(d=best.rest_days)
    elif best.next_is_back_to_back:
        code, text = "avoids_back_to_back", REASON_TEXT["avoids_back_to_back"]
    else:
        code, text = "best_setup", REASON_TEXT["best_setup"]
    return code, text


def auto_pick(contexts, availability: str = "available", total_games: Optional[int] = None,
              cfg: Optional[AutoPickConfig] = None, form: float = 0.0) -> Optional[AutoChoice]:
    """Best game among `contexts`, or None (player out, or no games left).

    Ties go to the earliest tip-off, which keeps changes open the longest.
    `total_games` is how many games his team plays in the period (for copy).
    `form` is recent_production(); it is carried on the result so callers can
    order players, and it never changes which game is chosen.
    """
    cfg = cfg or AutoPickConfig()
    if availability == OUT or not contexts:
        return None
    ranked = sorted(contexts, key=lambda c: (-_score(c, availability, cfg),
                                             c.game.tip_utc, c.game.game_id))
    best = ranked[0]
    code, text = _reason(best, total_games if total_games is not None else len(contexts), cfg)
    return AutoChoice(best.game.game_id, code, text, form)
