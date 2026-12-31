"""Shared helpers for the real-week tests: the 2025 nflverse fixture, a fake clock, a league of 12 teams and a source that refuses early reads."""

from __future__ import annotations

import csv
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

from modules.sim import league_core as core
from modules.sim import real_clock
from modules.sim.inputs import PlayerPool
from modules.sim.league_store import EPOCH, InMemoryLeagueBackend, LeagueStore, iso

FIXTURES = Path(__file__).resolve().parent / "fixtures" / "real_week"
STATS = FIXTURES / "stats_player_2025_trim.csv.gz"
GAMES = FIXTURES / "games_2024_2025_reg.csv"
POOL = FIXTURES / "pool_2025_preseason.csv"
RETRIEVED = "2026-01-10T00:00:00Z"
SEASON = 2025
SEED = 90210
START = datetime(2025, 8, 20, 0, 0, tzinfo=timezone.utc)
PEOPLE = (("ann", "Ann FC"), ("ben", "Ben FC"))


def pool_rows() -> list[dict]:
    out = []
    with open(POOL, newline="") as fh:
        for r in csv.DictReader(fh):
            mean = float(r["mean"])
            out.append({"pid": r["pid"], "name": r["name"], "pos": r["pos"], "nfl_team": r["team"], "age": 26.0, "market": float(r["market"]),
                        "mean": mean, "sd": round(max(2.0, mean * 0.42), 2), "injury_weeks": 0, "extra": {}})
    return out


def make_loader(source):
    byes = real_clock.bye_weeks(source.games(SEASON), SEASON, 14)

    def loader(settings):
        return PlayerPool(pool_rows(), byes)

    return loader


class Clock:
    def __init__(self, now: datetime) -> None:
        self.now = now


class GuardedSource:
    """Wraps a data source: reading a week's stats before that week's settle moment raises, and so does reading a week nobody should look at."""

    def __init__(self, inner, clock: Clock, *, rule: real_clock.SettleRule = real_clock.DEFAULT_RULE) -> None:
        self.inner = inner
        self.clock = clock
        self.reads: list[tuple[int, int]] = []
        self.rule = rule

    def games(self, season):
        return self.inner.games(season)

    def __getattr__(self, name):
        if name == "public_info" and hasattr(self.inner, "public_info"):  # today's teams and injuries: public, never a result
            return self.inner.public_info
        raise AttributeError(name)

    def week_snapshot(self, season, week):
        cal = real_clock.week_calendar(self.inner.games(season), season, week, self.rule)
        if cal is None or cal.settle_at is None or self.clock.now < cal.settle_at:
            raise AssertionError(f"week {week} stats were read at {self.clock.now} before the week settled")
        self.reads.append((season, week))
        return self.inner.week_snapshot(season, week)


def real_league_row(seed: int = SEED, *, league_id: str | None = None, teams: int = 12, rules: dict | None = None) -> dict:
    return {
        "id": league_id or str(uuid.uuid4()), "slot_key": "real-test-" + str(seed), "name": "Real 2025", "variant": "public", "ranked": False,
        "status": "open", "cadence_hours": 24, "teams": teams, "season_days": 17, "opens_at": iso(START - timedelta(days=6)),
        "starts_at": iso(START), "next_due_at": iso(START), "locked_until": EPOCH, "tick_no": 0, "current_week": 0, "seed": seed,
        "created_at": iso(START - timedelta(days=6)), "real_season": SEASON, "real_phase": "open",
        **({"rules": rules} if rules else {}),
    }


def new_real_league(source, *, people=PEOPLE, seed: int = SEED, backend=None, teams: int = 12, rules: dict | None = None):
    """A store holding one real league with these people signed up, not started."""

    store = LeagueStore(backend or InMemoryLeagueBackend())
    row = real_league_row(seed, teams=teams, rules=rules)
    assert store.create_league(row)
    for i, (user, name) in enumerate(people):
        assert store.add_member({"league_id": row["id"], "user_id": user, "team_name": name, "tid": None, "status": "active", "draft_queue": [],
                                 "name_review": "none", "joined_at": iso(START - timedelta(days=5, minutes=-i))})
    return store, row["id"]


def settle_at(source, week: int) -> datetime:
    cal = real_clock.week_calendar(source.games(SEASON), SEASON, week)
    return cal.settle_at


def start(store, lid, source):
    core.clear_caches()
    out = core.run_pass(store, START, make_loader(source), real_on=True, real_source=source)
    assert out["started"] == [{"league": lid, "result": "started"}], out
    return out


def replay(source_factory=None, *, weeks=range(1, 18), people=PEOPLE, seed: int = SEED, after_week=None, teams: int = 12, rules: dict | None = None):
    """Replay 2025 with a fake clock: the league starts in August and each pass runs exactly at its week's settle moment."""

    from modules.sim.real_data import FileSource

    inner = FileSource(str(STATS), str(GAMES), retrieved_at=RETRIEVED)
    clock = Clock(START)
    source = GuardedSource(source_factory(inner) if source_factory else inner, clock)
    store, lid = new_real_league(inner, people=people, seed=seed, teams=teams, rules=rules)
    start(store, lid, inner)
    results = []
    for week in weeks:
        clock.now = settle_at(inner, week)
        out = core.run_pass(store, clock.now, make_loader(inner), real_on=True, real_source=source)
        assert out["errors"] == [], out
        results.append(out["ticked"])
        if after_week:
            after_week(store, lid, week, clock)
    return store, lid, source, clock, results
