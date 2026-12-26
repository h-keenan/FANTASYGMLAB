"""Basketball core: periods, scoring, pick lifecycle, auto-pick, provider."""

from datetime import datetime, timedelta, timezone

import pytest

from modules.nba import autopick as ap
from modules.nba import picks as pk
from modules.nba.periods import build_periods, games_per_team
from modules.nba.provider import FixtureProvider
from modules.nba.scoring import ScoringConfig, get_config, score_log, week_score
from modules.nba.types import Game, GameLog, Pick

UTC = timezone.utc
MON = datetime(2027, 1, 4, 12, tzinfo=UTC)  # a Monday


def league(n_teams, games_per_week, weeks=2, skip_week=None, start=MON):
    """Synthetic schedule: every count comes from the arguments."""
    teams = [f"T{i}" for i in range(n_teams)]
    games = []
    for w in range(weeks):
        if w == skip_week:
            continue
        for r in range(games_per_week):
            rot = teams[r:] + teams[:r]
            for m in range(0, n_teams - 1, 2):
                tip = start + timedelta(days=7 * w + 1 + r, hours=m % 5)
                games.append(Game(f"g{w}-{r}-{m}", rot[m], rot[m + 1], tip))
    return teams, games


def g(gid, tip, status="scheduled", home="A", away="B"):
    return Game(gid, home, away, tip, status)


def pick(game_id="g1", state="open", **kw):
    return Pick("u", "p", "pl", game_id, "auto", state=state, **kw)


T0 = datetime(2027, 1, 6, 0, tzinfo=UTC)


# provider -------------------------------------------------------------------

def test_fixture_provider_round_trip(tmp_path):
    import json
    p = tmp_path / "f.json"
    p.write_text(json.dumps({
        "teams": [{"team_id": "a", "abbr": "A", "name": "Alpha"}],
        "players": [{"player_id": "p1", "team_id": "a", "name": "P One"}],
        "games": [{"game_id": "g", "home_team_id": "a", "away_team_id": "b",
                   "tip_utc": "2027-01-05T00:30:00Z"}],
        "game_logs": [{"game_id": "g", "player_id": "p1", "minutes": 30,
                       "stats": {"pts": 10}, "final": True}],
        "availability": {"p1": "questionable"}}))
    prov = FixtureProvider.from_file(p)
    assert [t.team_id for t in prov.teams()] == ["a"]
    assert prov.games()[0].tip_utc.tzinfo is not None
    assert prov.game_logs()[0].final and prov.availability() == {"p1": "questionable"}


def test_recorded_fixture_file_loads():
    prov = FixtureProvider.from_file("tests/fixtures/nba/week_sample.json")
    assert len(prov.teams()) == 3 and len(prov.games()) == 4


# periods: counts come from data ---------------------------------------------

@pytest.mark.parametrize("n_teams", [24, 30, 32])
@pytest.mark.parametrize("gpw", [1, 3, 4])
def test_periods_and_games_per_team_follow_data(n_teams, gpw):
    teams, games = league(n_teams, gpw)
    periods = build_periods(games, "2026-27")
    assert [p.kind for p in periods] == ["week", "week"]
    by_id = {x.game_id: x for x in games}
    counts = games_per_team(periods[0], by_id)
    assert set(counts) == set(teams)
    assert set(counts.values()) == {gpw}


def test_skip_week_is_data_not_a_literal():
    _, games = league(24, 3, weeks=3, skip_week=1)
    periods = build_periods(games, "s")
    assert [p.kind for p in periods] == ["week", "skip", "week"]
    assert periods[1].game_ids == ()


def test_cancelled_only_week_is_skip_and_empty_schedule():
    cancelled = [g("x", MON + timedelta(days=1), "cancelled")]
    assert build_periods(cancelled, "s")[0].kind == "skip"
    assert build_periods([], "s") == []


def test_postponed_game_counts_in_new_week():
    moved = g("m", MON + timedelta(days=9), "postponed")
    periods = build_periods([g("a", MON + timedelta(days=1)), moved], "s")
    assert periods[1].game_ids == ("m",)


# scoring --------------------------------------------------------------------

def test_scoring_uses_config_weights():
    log = GameLog("g", "p", 30, {"pts": 20, "reb": 10, "ast": 5, "stl": 2, "blk": 1,
                                 "tov": 3, "fg3m": 4}, final=True)
    assert score_log(log, get_config("v1")) == 20 + 12 + 7.5 + 6 + 3 - 3 + 2
    custom = ScoringConfig("t", {"pts": 2.0})
    assert score_log(log, custom) == 40.0
    assert score_log(GameLog("g", "p", stats={"pts": 9}), ScoringConfig("t", {"reb": 1})) == 0.0


def test_dnp_scores_zero_and_unknown_version():
    assert score_log(GameLog("g", "p", 0, {"pts": 5}, dnp=True), get_config("v1")) == 0.0
    with pytest.raises(KeyError):
        get_config("nope")


def test_week_score_counts_settled_only():
    ps = [pick(state="settled", points=30.5), pick(state="voided", points=0.0),
          pick(state="locked"), pick(state="settled", points=10, superseded=True)]
    assert week_score(ps) == 30.5


# state machine --------------------------------------------------------------

def test_lock_at_tip_off_boundary():
    game = g("g1", T0)
    before = pk.reconcile(pick(), game, T0 - timedelta(seconds=1))
    at = pk.reconcile(pick(), game, T0)
    assert before.state == "open" and at.state == "locked" and at.locked_at == T0


def test_late_scratch_voids_before_tip_and_scores_zero():
    game = g("g1", T0)
    p = pk.reconcile(pick(), game, T0 - timedelta(hours=1), availability="out")
    assert p.state == "voided" and p.void_reason == "late_scratch" and p.points == 0.0
    assert pk.needs_repick(p, game)
    assert pk.eligible_games([game], "A", T0 + timedelta(hours=1)) == []
    assert pk.week_complete([p])  # no games left: voided, scores 0


def test_out_after_tip_does_not_void():
    assert pk.reconcile(pick(), g("g1", T0), T0 + timedelta(minutes=1), "out").state == "locked"


def test_dnp_after_final_voids_then_repick_allowed():
    game = g("g1", T0, "final")
    log = GameLog("g1", "pl", 0, {}, dnp=True, final=True)
    p = pk.reconcile(pick(state="locked"), game, T0 + timedelta(hours=4), log=log)
    assert p.state == "voided" and p.void_reason == "dnp"
    later = g("g2", T0 + timedelta(days=2))
    old, new = pk.replace_pick(p, later, T0 + timedelta(hours=5), "auto", "best_setup", "x")
    assert old.superseded and new.state == "open" and new.reopened and new.game_id == "g2"


def test_settle_needs_final_log_and_config():
    game = g("g1", T0, "final")
    cfg = get_config("v1")
    locked = pk.reconcile(pick(state="locked"), game, T0 + timedelta(hours=4),
                          log=GameLog("g1", "pl", 30, {"pts": 10}, final=False), config=cfg)
    assert locked.state == "locked"
    done = pk.reconcile(pick(state="locked"), game, T0 + timedelta(hours=4),
                        log=GameLog("g1", "pl", 30, {"pts": 10}, final=True), config=cfg)
    assert done.state == "settled" and done.points == 10.0
    with pytest.raises(pk.PickError):
        pk.reconcile(pick(state="locked"), game, T0, log=GameLog("g1", "pl", 1, {}, final=True))
    assert pk.reconcile(done, game, T0, availability="out") is done  # settled is final


def test_postponement_reopens_and_can_change_until_new_tip():
    old_game = g("g1", T0, "postponed")
    reopened = pk.reconcile(pick(state="locked"), old_game, T0 + timedelta(hours=1))
    assert reopened.state == "open" and reopened.reopened and reopened.locked_at is None
    assert pk.needs_repick(reopened, old_game)
    new_tip = T0 + timedelta(days=2)
    replay = g("g1", new_tip)
    still_open = pk.reconcile(reopened, replay, new_tip - timedelta(hours=1))
    assert still_open.state == "open"
    other = g("g2", new_tip + timedelta(days=1))
    old, new = pk.change_pick(still_open, replay, other, new_tip - timedelta(hours=1))
    assert old.superseded and new.source == "user"
    assert pk.reconcile(still_open, replay, new_tip).state == "locked"
    with pytest.raises(pk.PickError):
        pk.change_pick(still_open, replay, other, new_tip)


def test_tip_moved_later_reopens_locked_pick():
    p = pk.reconcile(pick(state="locked"), g("g1", T0 + timedelta(days=1)), T0)
    assert p.state == "open" and p.reopened


def test_cancelled_voids_and_change_rules():
    assert pk.reconcile(pick(), g("g1", T0, "cancelled"), T0).void_reason == "cancelled"
    started = g("g2", T0)
    with pytest.raises(pk.PickError):
        pk.change_pick(pick(), g("g1", T0 + timedelta(days=1)), started, T0 + timedelta(hours=1))
    with pytest.raises(pk.PickError):
        pk.change_pick(pick(state="locked"), g("g1", T0), g("g3", T0 + timedelta(days=1)), T0)


# auto-pick ------------------------------------------------------------------

def team_games(rests):
    """Team A games separated by the given number of rest days."""
    out, tip = [], datetime(2027, 1, 4, 1, tzinfo=UTC)
    for i, r in enumerate(rests):
        tip = tip + timedelta(days=r + 1)
        out.append(Game(f"a{i}", "A" if i % 2 == 0 else "X", "X" if i % 2 == 0 else "A", tip))
    return out


def test_prefers_rest_and_names_it():
    games = team_games([0, 2, 0])  # game 1 follows a 0-day gap, game 2 follows 2 days
    ctx = ap.build_contexts("A", games, games[1:])
    choice = ap.auto_pick(ctx, total_games=3)
    assert choice.game_id == "a1" and choice.reason_code in ("rested", "home_rested")
    assert "2 days" in choice.reason_text


def test_only_game_and_few_games_copy_comes_from_data():
    games = team_games([3])
    one = ap.auto_pick(ap.build_contexts("A", games, games), total_games=1)
    assert one.reason_code == "only_game"
    two = ap.auto_pick(ap.build_contexts("A", games, games), total_games=2)
    assert two.reason_code == "few_games" and "2 games" in two.reason_text


def test_out_or_no_games_returns_none_and_questionable_is_penalised():
    games = team_games([2, 2])
    ctx = ap.build_contexts("A", games, games)
    assert ap.auto_pick(ctx, "out") is None and ap.auto_pick([], "available") is None
    assert ap.auto_pick(ctx, "questionable") is not None


def test_ties_pick_earliest_and_form_does_not_change_choice():
    games = [Game("e1", "A", "X", T0), Game("e2", "A", "Y", T0 + timedelta(days=3))]
    ctx = ap.build_contexts("A", games, games)
    cfg = ap.AutoPickConfig(rest_bonus_per_day=0, home_bonus=0, back_to_back_penalty=0)
    low = ap.auto_pick(ctx, cfg=cfg, form=1.0)
    high = ap.auto_pick(ctx, cfg=cfg, form=99.0)
    assert low.game_id == high.game_id == "e1"
    assert "projection" not in low.reason_text.lower()


def test_back_to_back_avoided_when_alternative_exists():
    games = team_games([2, 0, 2])  # a1 is a back-to-back, a2 is rested
    ctx = ap.build_contexts("A", games[1:], games[1:])
    assert ap.auto_pick(ctx, total_games=2).game_id == "a2"


def test_recent_production_uses_last_n_played_finals():
    cfg = ScoringConfig("t", {"pts": 1.0})
    logs = [GameLog(f"g{i}", "p", 30, {"pts": 10 * i}, final=True) for i in range(1, 5)]
    logs.append(GameLog("g9", "p", 0, {"pts": 99}, dnp=True, final=True))
    logs.append(GameLog("g10", "p", 30, {"pts": 99}, final=False))
    assert ap.recent_production(logs, cfg, n=2) == 35.0
    assert ap.recent_production([], cfg) == 0.0


# whole-week flow on different league shapes ---------------------------------

@pytest.mark.parametrize("n_teams,gpw", [(24, 2), (30, 4), (32, 3)])
def test_full_flow_any_shape(n_teams, gpw):
    teams, games = league(n_teams, gpw)
    period = build_periods(games, "s")[0]
    in_period = [x for x in games if x.game_id in period.game_ids]
    now = period.start_utc
    team = teams[0]
    mine = pk.eligible_games(in_period, team, now)
    assert len(mine) == gpw
    ctx = ap.build_contexts(team, [x for x in games if team in (x.home_team_id, x.away_team_id)], mine)
    choice = ap.auto_pick(ctx, total_games=gpw)
    assert choice and choice.game_id in {x.game_id for x in mine}
    assert pk.eligible_games(in_period, team, period.end_utc) == []
