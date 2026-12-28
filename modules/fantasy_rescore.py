"""Score a week from a snapshot, and say exactly what changed when it is scored again.

``score_week`` is a pure function of (settings, snapshot): same inputs, same
output, byte for byte. When a provider issues a stat correction, fetch the week
again and call ``rescore_week`` with the earlier ``WeekScores``; the report lists
every player whose points moved, the categories that moved, players added or
removed, and whether the snapshot fingerprint changed at all. Nothing is stored
or mutated here; persistence is a later step.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from typing import Any, Dict, List, Mapping

from modules.fantasy_scoring_engine import ZERO, ScoreResult, score_stats
from modules.fantasy_stats_source import WeekSnapshot


@dataclass(frozen=True)
class WeekScores:
    season: int
    week: int
    source: str
    fingerprint: str
    scores: Mapping[str, ScoreResult]  # player_id -> result


@dataclass(frozen=True)
class ScoreChange:
    player_id: str
    name: str
    before: Decimal | None  # None = player was not in the earlier scores
    after: Decimal | None  # None = player is gone from the new data
    delta: Decimal
    category_deltas: Mapping[str, Decimal]


@dataclass(frozen=True)
class RescoreReport:
    season: int
    week: int
    unchanged_data: bool  # fingerprints equal: nothing to review
    changes: List[ScoreChange]
    new_scores: WeekScores


def score_week(settings: Mapping[str, Any], snapshot: WeekSnapshot) -> WeekScores:
    scores = {
        pid: score_stats(ln.stats, settings, position=ln.position, points_allowed=ln.points_allowed)
        for pid, ln in sorted(snapshot.lines.items())
    }
    return WeekScores(snapshot.season, snapshot.week, snapshot.source, snapshot.fingerprint, scores)


def rescore_week(settings: Mapping[str, Any], previous: WeekScores, snapshot: WeekSnapshot) -> RescoreReport:
    if (previous.season, previous.week) != (snapshot.season, snapshot.week):
        raise ValueError("snapshot is for a different week than the earlier scores")
    new = score_week(settings, snapshot)
    names = {pid: ln.name for pid, ln in snapshot.lines.items()}
    changes: List[ScoreChange] = []
    for pid in sorted(set(previous.scores) | set(new.scores)):
        old, cur = previous.scores.get(pid), new.scores.get(pid)
        old_total = old.total if old else None
        new_total = cur.total if cur else None
        old_cats = {k: c.points for k, c in old.categories.items()} if old else {}
        new_cats = {k: c.points for k, c in cur.categories.items()} if cur else {}
        deltas: Dict[str, Decimal] = {
            k: new_cats.get(k, ZERO) - old_cats.get(k, ZERO)
            for k in sorted(set(old_cats) | set(new_cats))
            if new_cats.get(k, ZERO) != old_cats.get(k, ZERO)
        }
        if old_total == new_total and not deltas and (old is None) == (cur is None):
            continue
        changes.append(ScoreChange(pid, names.get(pid, pid), old_total, new_total,
                                   (new_total or ZERO) - (old_total or ZERO), deltas))
    return RescoreReport(snapshot.season, snapshot.week, previous.fingerprint == new.fingerprint, changes, new)
