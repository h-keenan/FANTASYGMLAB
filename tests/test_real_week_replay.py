"""Real NFL weeks in the shared league, proven by replaying the 2025 season: 12 teams, weeks 1 to 17, a fake clock, no network.

Every team score is checked against the scoring engine's own sum over that team's starters, worked out here from the raw nflverse file
(not from anything the league stored), and every offensive player is also checked against a plain hand formula.
"""

from __future__ import annotations

import csv
import gzip
from collections import Counter
from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal

import pytest

from modules.fantasy_scoring_engine import HALF_PPR, KICKER_AND_DEFENSE, score_stats
from modules.fantasy_stats_source import NflverseSource
from modules.sim import game_engine, real_clock
from modules.sim import league_core as core
from modules.sim.game_state import GameState, apply_event
from modules.sim.real_week import CANCELLED, BYE, NO_LINE, PLAYED
from tests.real_week_support import (GAMES, POOL, SEASON, START, STATS, Clock, GuardedSource, make_loader, new_real_league, replay, settle_at,
                                     start)

SCORING = {**HALF_PPR, **KICKER_AND_DEFENSE}
CENT = Decimal("0.01")


@pytest.fixture(autouse=True)
def _fresh():
    core.clear_caches()
    yield
    core.clear_caches()


def _raw():
    with gzip.open(STATS, "rt", newline="") as fh:
        stats = list(csv.DictReader(fh))
    with open(GAMES, newline="") as fh:
        games = list(csv.DictReader(fh))
    return stats, games


def _pool_positions():
    with open(POOL, newline="") as fh:
        return {r["pid"]: r["pos"] for r in csv.DictReader(fh)}


@pytest.fixture(scope="module")
def played_season():
    """One full replay, shared by the read-only checks below."""

    store, lid, source, clock, results = replay()
    snap = core.get_snapshot(store, lid)
    return store, lid, snap, source, results


def _scored_weeks(store, lid, snap):
    """Walk the log once. For each ``week_scored`` event yield the lineups in force just before it, the event and the state after it."""

    state = GameState(snap)
    out = []
    for ev in store.load_events(lid, 0):
        if ev["type"] == "week_scored":
            out.append((ev["week"], {t: [row[1] for row in lu if row[1]] for t, lu in state.lineups.items()}, ev["payload"], state.seats.copy()))
        apply_event(state, snap, ev)
    return out


def test_every_team_score_equals_the_engine_sum_over_its_starters(played_season):
    store, lid, snap, _, _ = played_season
    stats_rows, game_rows = _raw()
    truth = NflverseSource(stats_rows, game_rows)  # a second, independent reader of the raw file
    positions = _pool_positions()
    checked = 0
    for week, starters, payload, _ in _scored_weeks(store, lid, snap):
        lines = truth.fetch_week(SEASON, week).lines
        for g in payload["games"]:
            for side, pts_key in (("home", "home_pts"), ("away", "away_pts")):
                total = Decimal(0)
                for pid in starters[g[side]]:
                    line = lines.get(pid)
                    if line is not None:
                        total += score_stats(line.stats, SCORING, position=positions[pid], points_allowed=line.points_allowed).total
                assert g[pts_key] == float(total), (week, g[side], g[pts_key], total)
                checked += 1
    assert checked == 14 * 12 + 4 + 4 + 2  # 14 regular weeks of 12 teams, then the bracket: two byes, so 4 + 4 + 2 teams play


def test_every_offensive_player_matches_a_plain_hand_formula(played_season):
    store, lid, snap, _, _ = played_season
    stats_rows, _ = _raw()
    raw = {(r["player_id"], int(r["week"])): r for r in stats_rows}
    positions = _pool_positions()

    def num(row, *cols):
        return sum((Decimal(str(row[c] or 0)) for c in cols), Decimal(0))

    seen = 0
    for week, _, payload, _ in _scored_weeks(store, lid, snap):
        for pid, got in payload["points"].items():
            if positions.get(pid) not in ("QB", "RB", "WR", "TE"):
                continue
            r = raw[(pid, week)]
            hand = (num(r, "passing_yards") * Decimal("0.04") + num(r, "passing_tds") * 4 - num(r, "passing_interceptions") * 2
                    + num(r, "passing_2pt_conversions") * 2 + num(r, "rushing_yards") * Decimal("0.1") + num(r, "rushing_tds") * 6
                    + num(r, "rushing_2pt_conversions") * 2 + num(r, "receiving_yards") * Decimal("0.1") + num(r, "receiving_tds") * 6
                    + num(r, "receiving_2pt_conversions") * 2 + num(r, "receptions") * Decimal("0.5")
                    - num(r, "rushing_fumbles_lost", "receiving_fumbles_lost", "sack_fumbles_lost") * 2
                    + num(r, "special_teams_tds") * 6 + num(r, "fumble_recovery_tds") * 6)
            assert got == float(hand.quantize(CENT, rounding=ROUND_HALF_UP)), (pid, week, got, hand)
            seen += 1
    assert seen > 2000


def test_a_rerun_gives_the_same_digest_event_for_event(played_season):
    store, lid, snap, _, _ = played_season
    first = ([t["digest"] for t in store.ticks(lid)], core.get_snapshot(store, lid) and store.load_state(lid, snap).digest(),
             [(e["type"], e["week"], e["payload"]) for e in store.load_events(lid, 0)])
    core.clear_caches()
    store2, lid2, _, _, _ = replay()
    snap2 = core.get_snapshot(store2, lid2)
    second = ([t["digest"] for t in store2.ticks(lid2)], store2.load_state(lid2, snap2).digest(), [(e["type"], e["week"], e["payload"]) for e in store2.load_events(lid2, 0)])
    assert first[0] == second[0] and len(first[0]) == 17
    assert first[1] == second[1]
    assert first[2] == second[2]


def test_the_season_plays_out_to_a_champion_on_the_nfl_calendar(played_season):
    store, lid, snap, _, results = played_season
    league = store.get(lid)
    state = store.load_state(lid, snap)
    assert [r[0]["result"] for r in results] == ["settled"] * 17
    assert league["status"] == "complete" and league["tick_no"] == 17 and league["next_due_at"] is None and league["real_phase"] == "complete"
    assert state.status == "complete" and state.champion and sum(int(r["w"] + r["l"] + r["t"]) for r in state.stand.values()) == 14 * 12
    assert state.week == 18 and len(state.recaps) == 17 and len(state.playoff["rounds"]) == 3
    ticks = store.ticks(lid)
    assert [t["tick_no"] for t in ticks] == list(range(1, 18))


def test_byes_missing_lines_and_negative_scores_are_kept_as_they_were(played_season):
    store, lid, snap, _, _ = played_season
    stats_rows, game_rows = _raw()
    games = real_clock.games_from_nflverse(game_rows)
    seen = Counter()
    negatives = starters_negative = 0
    for week, starters, payload, _ in _scored_weeks(store, lid, snap):
        real = payload["real"]
        cal = real_clock.week_calendar(games, SEASON, week)
        assert tuple(real["byes"]) == cal.byes
        for pid, status in real["players"].items():
            seen[status] += 1
            team = snap.players[pid].nfl_team
            if status == BYE:
                assert team in cal.byes and pid not in payload["points"]
            elif status == NO_LINE:
                assert team not in cal.byes and pid not in payload["points"]  # his team played; he has no stat line and scores nothing
            elif status == PLAYED:
                assert pid in payload["points"]
        negatives += sum(1 for v in payload["points"].values() if v < 0)
        starters_negative += sum(1 for t in starters.values() for pid in t if payload["points"].get(pid, 0) < 0)
    assert seen[BYE] > 100 and seen[NO_LINE] > 100 and seen[PLAYED] > 2000 and seen[CANCELLED] == 0
    assert negatives >= 50 and starters_negative >= 1  # a bad week is a negative number, never clipped to zero


def test_the_week_records_where_its_numbers_came_from(played_season):
    store, lid, snap, source, _ = played_season
    stats_rows, game_rows = _raw()
    truth = NflverseSource(stats_rows, game_rows, retrieved_at="2026-01-10T00:00:00Z")
    for week, _, payload, _ in _scored_weeks(store, lid, snap):
        real = payload["real"]
        assert real["source"] == "nflverse" and real["retrieved_at"] == "2026-01-10T00:00:00Z"
        assert real["fingerprint"] == truth.fetch_week(SEASON, week).fingerprint
        assert real["unsupported_settings"] == [] and real["settled_at"] == real["settle_at"]


def test_no_week_is_read_before_it_settles_and_each_is_read_once(played_season):
    _, _, _, source, _ = played_season
    assert source.reads == [(SEASON, w) for w in range(1, 18)]  # the guard raises on any read before a week's settle moment


def test_the_guard_itself_refuses_an_early_read():
    from modules.sim.real_data import FileSource

    inner = FileSource(str(STATS), str(GAMES))
    clock = Clock(settle_at(inner, 4) - timedelta(seconds=1))
    guarded = GuardedSource(inner, clock)
    with pytest.raises(AssertionError):
        guarded.week_snapshot(SEASON, 4)
    with pytest.raises(AssertionError):
        guarded.week_snapshot(SEASON, 5)
    clock.now = settle_at(inner, 4)
    assert guarded.week_snapshot(SEASON, 4) is not None


def test_ai_gms_never_touch_the_sim_models_or_hidden_values(monkeypatch):
    def boom(*a, **k):
        raise AssertionError("a real league must never draw from the simulated player model")

    monkeypatch.setattr(game_engine, "session_for", boom)
    monkeypatch.setattr("modules.sim.game_scoring.PlayerModelAdapter.week", boom, raising=False)
    store, lid, _, _, _ = replay(weeks=range(1, 18))
    snap = core.get_snapshot(store, lid)
    s = snap.settings
    assert snap.scoring_model == "" and (s.defense_v, s.world_v, s.incumbent_v, s.injury_v) == (0, 0, 0, 0)
    assert all(pid.startswith(("00-", "DEF:")) for pid in snap.pids)  # nflverse gsis ids, and team defenses as DEF:<TEAM>
    assert snap.bye_weeks == real_clock.bye_weeks(_games(), SEASON, 14)  # the real byes, not synthetic ones
    assert not snap.notes


def _games():
    return real_clock.games_from_nflverse(_raw()[1])


def test_a_human_claim_queued_in_the_week_is_asked_again_when_the_next_week_opens():
    from modules.sim.real_data import FileSource

    source = FileSource(str(STATS), str(GAMES), retrieved_at="2026-01-10T00:00:00Z")
    clock = Clock(settle_at(source, 1))
    guarded = GuardedSource(source, clock)
    store, lid = new_real_league(source)
    start(store, lid, source)
    waiting = core.run_pass(store, START_PLUS_A_DAY, make_loader(source), real_on=True, real_source=guarded)  # before week 1 settles: it waits
    assert waiting["ticked"][0]["result"] == "waiting" and waiting["ticked"][0]["why"][0].startswith("before_settle_time:")
    assert store.get(lid)["next_due_at"] == "2025-09-10T14:00:00Z" and store.get(lid)["real_phase"].startswith("waiting:before_settle_time")
    snap = core.get_snapshot(store, lid)
    state = store.load_state(lid, snap)
    free = min((p for p in snap.pids if p not in state.owner_map() and snap.players[p].pos == "WR"), key=lambda p: (snap.players[p].mean, p))
    drop = state.rosters["1"][-1]
    before = clock.now - timedelta(days=3)
    out = core.run_command(store, lid, "ann", {"kind": "claim", "command_id": "claim-ann-0001", "expected_week": 1, "add": free, "drop": drop}, before)
    assert out["ok"], out
    got = core.run_pass(store, clock.now, make_loader(source), real_on=True, real_source=guarded)
    assert got["ticked"][0]["result"] == "settled"
    after = store.load_state(lid, snap)
    assert after.week == 2
    results = [e["payload"] for e in store.load_events(lid, 0) if e["type"] == "waiver_result" and e["payload"]["team"] == "1" and e["payload"]["add"] == free]
    assert len(results) == 1  # asked again exactly once, as week 2 opened
    assert results[0]["ok"] and free in after.rosters["1"] and drop not in after.rosters["1"]
    assert after.seats["1"]["mode"] == "human" and after.seats["1"]["active_week"] == 1
    assert after.seats["2"]["missed"] == 1  # ben did nothing in week 1


START_PLUS_A_DAY = START + timedelta(hours=25)
