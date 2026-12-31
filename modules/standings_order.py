"""The one rule that orders a league's teams into playoff seeds.

Everything that says "seed", "playoff line", "in" or "out" reads its order from
here: the standings page (modules.league_standings), the playoff odds simulation
(modules.playoff_simulator, one simulated season per row) and so everything built
on those (power, glance, desk moves, the GM plan).

The rule is the one the platform applies (Sleeper, the platform whose league
fields we hold): most wins first, then points for. Sleeper sends no tie-break
setting, so there is nothing to read beyond that; points against and the team
name only keep the order stable. Median games need nothing special: Sleeper
already counts a median win or loss in the team's record, and the simulation adds
the simulated ones to the same win total before calling `seed_order`.

Divisions: when a league has them the best team of each division is a division
winner and is seeded above every wildcard (verified against Sleeper's live
brackets); the wildcards then follow by the same rule.

Byes: when the playoff field is not a power of two the top seeds skip round one.

A finished league shows what really happened: `seed_order` takes the set of
teams that were really in the bracket and seeds them above the rest.
"""

from __future__ import annotations

from typing import Any, Mapping, Sequence

import numpy as np


def tiebreak_rank(
    *,
    points_for: np.ndarray,
    points_against: np.ndarray,
    team_names: Sequence[str],
) -> np.ndarray:
    """Static order among equal win totals (best = 0): points for (more is better),
    then points against (fewer), then team name."""

    n = points_for.shape[0]
    # lexsort sorts by the LAST key primary: name is weakest, points for strongest.
    order = np.lexsort((list(team_names), points_against, -points_for))
    rank = np.empty(n, dtype=int)
    rank[order] = np.arange(n)
    return rank


def divisions_active(settings: Mapping[str, Any] | None, division_ids: Sequence[Any]) -> bool:
    """True when the league really has divisions: a team carries a division id and
    the league's own division count has not been set to zero."""

    if not any(_pos(d) for d in division_ids):
        return False
    raw = (settings or {}).get("divisions") if isinstance(settings, Mapping) else None
    try:
        if raw is not None and int(raw) <= 0:
            return False
    except (TypeError, ValueError):
        pass
    return True


def seed_order(
    wins: np.ndarray,
    tiebreak: np.ndarray,
    divisions: Sequence[int | None] | None = None,
    *,
    in_field: Sequence[bool] | None = None,
) -> np.ndarray:
    """Team indices from seed 1 down, for one season (wins shape (n,)) or many
    simulated seasons (wins shape (trials, n)); the result has the same shape.

    `tiebreak` is `tiebreak_rank` (shape (n,)). `divisions` is a division id per
    team (None or 0 for none): division winners are seeded above all others.
    `in_field` marks the teams that really made the playoffs (a finished
    league's bracket): they come first, in the same order."""

    squeeze = wins.ndim == 1
    grid = np.atleast_2d(np.asarray(wins, dtype=float))
    trials, n = grid.shape
    key = -(grid * (n + 1)) + np.asarray(tiebreak, dtype=float)[None, :]
    big = float((grid.max() + 2) * (n + 1) + n) if n else 0.0
    if divisions is not None:
        ids = list(divisions)
        bonus = np.zeros((trials, n), dtype=float)
        for division in {d for d in ids if _pos(d)}:
            members = [i for i, d in enumerate(ids) if d == division]
            best = np.argmin(key[:, members], axis=1)
            bonus[np.arange(trials), np.asarray(members)[best]] = big
        key = key - bonus
    if in_field is not None:
        flags = np.asarray(list(in_field), dtype=bool)
        key = key - np.where(flags, big * 4.0, 0.0)[None, :]
    order = np.argsort(key, axis=1, kind="stable")
    return order[0] if squeeze else order


def byes_for(playoff_teams: int | None) -> int:
    """Top seeds that skip round one of a single-elimination bracket."""

    if not playoff_teams or playoff_teams < 2:
        return 0
    size = 1
    while size < playoff_teams:
        size *= 2
    return size - playoff_teams


def seed_rows(
    rows: Sequence[Mapping[str, Any]],
    *,
    settings: Mapping[str, Any] | None = None,
    playoff_teams: int | None = None,
    playoff_field: set[str] | None = None,
) -> list[dict[str, Any]]:
    """Rows (roster_id, wins, points_for, points_against, team_name, division_id)
    in seed order, each with `seed`, `division_winner` and `division_rank`."""

    if not rows:
        return []
    wins = np.array([float(r.get("wins") or 0) for r in rows])
    tiebreak = tiebreak_rank(
        points_for=np.array([float(r.get("points_for") or 0.0) for r in rows]),
        points_against=np.array([float(r.get("points_against") or 0.0) for r in rows]),
        team_names=[str(r.get("team_name") or "") for r in rows],
    )
    division_ids = [_pos(r.get("division_id")) or None for r in rows]
    use_divisions = divisions_active(settings, division_ids)
    divisions = division_ids if use_divisions else None
    flags = None
    if playoff_field is not None:
        flags = [str(r.get("roster_id")) in playoff_field for r in rows]
        if not any(flags):
            flags = None
    order = seed_order(wins, tiebreak, divisions, in_field=flags)

    # Rank inside each division by the same rule (no division bonus, no bracket).
    division_rank: dict[int, int] = {}
    if use_divisions:
        seen: dict[int, int] = {}
        for idx in seed_order(wins, tiebreak):
            d = division_ids[int(idx)]
            if d:
                seen[d] = seen.get(d, 0) + 1
                division_rank[int(idx)] = seen[d]

    out: list[dict[str, Any]] = []
    for seed, idx in enumerate(order, start=1):
        row = dict(rows[int(idx)])
        row["seed"] = seed
        row["division_rank"] = division_rank.get(int(idx))
        row["division_winner"] = bool(use_divisions and division_rank.get(int(idx)) == 1)
        out.append(row)
    return out


def playoff_bracket_format(
    settings: Mapping[str, Any] | None, playoff_teams: int, *, playoffs_started: bool = False
) -> dict[str, Any]:
    """Whether this league's playoff format is known well enough to simulate a
    title run, from the real Sleeper settings only.

    Supported: single-elimination, one week per round, fixed or re-seeded
    bracket (``playoff_seed_type`` 0/1), top seeds getting byes when
    ``playoff_teams`` is not a power of two. Anything else (two-week rounds, a
    non-standard ``playoff_type``) is reported unavailable with a reason code
    rather than approximated. Returns ``{"available", "reason", "reseed"}``.
    """

    settings = settings or {}

    def unavailable(reason: str) -> dict[str, Any]:
        return {"available": False, "reason": reason, "reseed": False}

    if playoff_teams < 2:
        return unavailable("no_playoff_format")
    if playoffs_started:
        return unavailable("playoffs_underway")
    if _safe_int(settings.get("playoff_type")) != 0 or _safe_int(settings.get("playoff_round_type")) != 0:
        return unavailable("unsupported_playoff_format")
    seed_type = _safe_int(settings.get("playoff_seed_type"))
    if seed_type not in (0, 1):
        return unavailable("unsupported_playoff_format")
    return {"available": True, "reason": "", "reseed": seed_type == 1}


def _safe_int(value: object, default: int = 0) -> int:
    try:
        return int(value)  # type: ignore[call-overload]
    except (TypeError, ValueError):
        return default


def _pos(value: Any) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError):
        return 0
    return number if number > 0 else 0
