"""Scoring with a frozen version. Weights are config, passed in by the caller."""

from __future__ import annotations

from dataclasses import dataclass

from modules.nba.types import GameLog


@dataclass(frozen=True)
class ScoringConfig:
    version: str
    weights: dict  # stat name -> points per unit


# Config table: a pick settles with the version frozen on the squad, so editing
# a weight means adding a new version here, never changing an old one.
SCORING_VERSIONS = {
    "v1": {"pts": 1.0, "reb": 1.2, "ast": 1.5, "stl": 3.0, "blk": 3.0,
           "tov": -1.0, "fg3m": 0.5},
}


def get_config(version: str) -> ScoringConfig:
    if version not in SCORING_VERSIONS:
        raise KeyError(f"unknown scoring version {version!r}")
    return ScoringConfig(version, dict(SCORING_VERSIONS[version]))


def score_log(log: GameLog, config: ScoringConfig) -> float:
    """Points for one player game. Unknown or missing stats count as 0."""
    if log.dnp:
        return 0.0
    stats = log.stats or {}
    total = sum(w * float(stats.get(name, 0) or 0) for name, w in config.weights.items())
    return round(total, 2)


def week_score(picks, include_states=("settled",)) -> float:
    """Sum of points for picks in the given states. Voided picks score 0."""
    return round(sum((p.points or 0.0) for p in picks
                     if p.state in include_states and not p.superseded), 2)
