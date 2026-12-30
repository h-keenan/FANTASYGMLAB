"""The Gauntlet: the rules only (no storage, no clock reads, no network). Everything here is a pure function, so a draw, a ladder or a cut
can be redone at any time and always comes out the same.

One Gauntlet per rank season (``league_ranks.season_of``). Sign-up opens with the season's first Monday and closes two hours before the
start. The people are drawn into pools of 10 by a stored seed (people spread as evenly as possible; AI GMs fill the empty seats). Each
pool is a shared league that plays 14 regular nights. The top 2 of every pool go on, and then three knockout nights are played across ALL
pools: a surviving team plays with its own pool roster and its score that night is its points.

The ladder (``ladder_steps``), with P pools and F0 = 2 * P teams after the pools:

    night 1 keeps the top quarter of F0         ceil(F0 / 4)   but at least 3 and at most F0 - 1
    night 2 keeps the top fifth of those        ceil(K1 / 5)   but at least 2 and at most K1 - 1
    night 3 keeps the single best               1               the champion

so 1,000 people in 100 pools go 200 -> 50 -> 10 -> 1, and a small field of 4 pools goes 8 -> 3 -> 2 -> 1. The floors mean a night never
ends the Gauntlet early and never leaves nobody; the caps mean every night cuts at least one team.

Ties (``order_key``), most important first, all fixed: the higher night score; the better finish in the pool (1st before 2nd); more points
for across the pool nights; then a fixed hash of the Gauntlet's seed, the night, the pool and the team. Nothing is a coin flip that a re-run
could change. Scores are rounded to 2 decimals before they are compared.
"""

from __future__ import annotations

import hashlib
import os
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Mapping, Sequence

from modules.sim import league_ranks as ranks
from modules.sim.league_core import GAME_HOUR_UTC

ENV_FLAG = "SIM_GAUNTLET_ENABLED"
NAME = "The Gauntlet"
POOL_SIZE = 10  # teams in a pool
POOL_NIGHTS = 14  # regular nights in a pool
ADVANCE_PER_POOL = 2
KNOCKOUT_NIGHTS = 3
LAST_NIGHT = POOL_NIGHTS + KNOCKOUT_NIGHTS  # pool tick numbers run 1 to 17: 15, 16 and 17 are the knockout nights
MIN_ENTRANTS = 20  # people; fewer and the Gauntlet is put off (two full pools is the smallest field worth a knockout)
SIGNUP_DAYS = 3  # sign-up opens Monday 00:00 UTC; the pools start Thursday 01:00 UTC, the last night is 17 days later (Sunday of the third week)
DRAW_LEAD_HOURS = 2  # the pools are drawn this long before the start, so people can see their pool and set a draft queue
ENTRY_CUTOFF_MINUTES = 1  # no sign-up change in the last minute before the draw
STARTS_PER_MINUTE = 20  # pool drafts are spread over minutes so one timer pass is not 100 drafts
TEAM_NAME_MAX = 40
PAGE_MAX = 50
REPORT_NOTE = "A name that breaks the rules can be reported from the pool's league page."

FINISHES = ("champion", "final", "night_2", "night_1", "pool")
FINISH_RANK = {f: i for i, f in enumerate(FINISHES)}


def enabled(environ: Mapping[str, str] | None = None) -> bool:
    value = (environ if environ is not None else os.environ).get(ENV_FLAG, "")
    return str(value).strip().lower() in {"1", "true", "yes", "on"}


# ------------------------------------------------------------------ the ladder


def pools_for(people: int) -> int:
    """Pools needed for this many people: 10 seats each, the last pool part AI GMs."""

    return max(1, -(-int(people) // POOL_SIZE))


def ladder_steps(pools: int) -> list[int]:
    """Teams playing each stage after the pools: ``[F0, K1, K2, 1]`` is who plays night 1, night 2, night 3 and who is champion."""

    if pools < 2:
        raise ValueError("The Gauntlet needs at least 2 pools.")
    f0 = ADVANCE_PER_POOL * pools
    k1 = min(f0 - 1, max(3, -(-f0 // 4)))
    k2 = min(k1 - 1, max(2, -(-k1 // 5)))
    return [f0, k1, k2, 1]


def finish_label(finish: str, steps: Sequence[int]) -> str:
    return {"champion": "Champion", "final": f"Final {steps[2]}", "night_2": "Knockout night 2", "night_1": "Knockout night 1", "pool": "Pool stage"}[finish]


def finish_after(night: int) -> str:
    """The finish of a team that went out at this cut (0 = the pools)."""

    return ("pool", "night_1", "night_2", "final")[night]


# ------------------------------------------------------------------ the calendar


def calendar(season: int) -> dict[str, datetime]:
    """Every instant of one season's Gauntlet, fixed by the season alone. ``night(n)`` is when pool tick n runs (n 1..17)."""

    first, _ = ranks.season_window(season)
    opens = datetime(first.year, first.month, first.day, tzinfo=timezone.utc)
    starts = opens + timedelta(days=SIGNUP_DAYS, hours=GAME_HOUR_UTC)
    return {"opens_at": opens, "closes_at": starts - timedelta(hours=DRAW_LEAD_HOURS), "starts_at": starts}


def night_at(starts_at: datetime, tick: int) -> datetime:
    return starts_at + timedelta(days=tick)


def cut_night_at(starts_at: datetime, night: int) -> datetime:
    """When the cut of ``night`` can first happen: after pool night 14 (night 0) or after knockout night 1, 2 or 3."""

    return night_at(starts_at, POOL_NIGHTS + night)


# ------------------------------------------------------------------- the draw


def digest(seed: int | str, *parts: Any) -> int:
    return int(hashlib.sha256(":".join([str(seed), *map(str, parts)]).encode()).hexdigest()[:16], 16)


def pool_league_id(gauntlet_id: str, pool_no: int) -> str:
    """A pool's league id is a fixed function of the Gauntlet and the pool number, so a draw that stopped halfway finds what it made."""

    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"gauntlet:{gauntlet_id}:{int(pool_no)}"))


def slot_key(gauntlet_id: str, pool_no: int) -> str:
    return f"gauntlet:{gauntlet_id}:{int(pool_no)}"


def parse_slot(key: Any) -> tuple[str, int] | None:
    parts = str(key or "").split(":")
    if len(parts) != 3 or parts[0] != "gauntlet" or not parts[2].isdigit():
        return None
    return parts[1], int(parts[2])


def pool_seed(seed: int, pool_no: int) -> int:
    return digest(seed, "pool", pool_no) % (2 ** 62)


def plan_pools(user_ids: Sequence[str], seed: int) -> list[dict[str, Any]]:
    """Who sits in which pool and in which seat: the people in a seeded shuffle, dealt one at a time round the pools, so the pools differ by at
    most one person. Pool numbers start at 1; ``seat`` is the order the pool deals its teams (0 first)."""

    pools = pools_for(len(user_ids))
    shuffled = sorted(user_ids, key=lambda u: (digest(seed, "draw", u), str(u)))
    return [{"user_id": u, "pool_no": i % pools + 1, "seat": i // pools} for i, u in enumerate(shuffled)]


def start_due_offset_minutes(pool_no: int) -> int:
    return (int(pool_no) - 1) // STARTS_PER_MINUTE


# -------------------------------------------------------------------- the cut


def order_key(seed: int | str, night: int, entry: Sequence[Any]) -> tuple[Any, ...]:
    """Sort key for one knockout entry ``[pool_no, tid, score, pool_rank, pf]``: best first."""

    pool_no, tid, score, pool_rank, pf = entry[0], str(entry[1]), entry[2], entry[3], entry[4]
    return (-round(float(score), 2), int(pool_rank), -round(float(pf), 2), digest(seed, night, pool_no, tid), int(pool_no), tid)


def rank_field(seed: int | str, night: int, entries: Sequence[Sequence[Any]]) -> list[list[Any]]:
    return [list(e) for e in sorted(entries, key=lambda e: order_key(seed, night, e))]


def pool_order_key(seed: int | str, entry: Sequence[Any]) -> tuple[Any, ...]:
    """Sort key for the teams that go on from the pools (night 0): by pool, then by finish in the pool."""

    return (int(entry[0]), int(entry[3]), str(entry[1]))


def team_score(lineup: Sequence[Sequence[Any]], points: Mapping[str, Sequence[Any]], week: int) -> float:
    """What a team scored in one game week: its lineup's players' points that week (the same sum the engine uses for a game)."""

    total = 0.0
    for _, pid in lineup:
        if pid:
            hist = points.get(pid) or []
            value = hist[week - 1] if 0 < week <= len(hist) else None
            total += float(value) if value is not None else 0.0
    return round(total, 2)
