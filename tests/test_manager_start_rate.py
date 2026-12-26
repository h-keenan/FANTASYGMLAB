"""Rarely-started signal: pure, fake data, no network."""

from modules import manager_start_rate as msr
from modules import trade_ideas

SLOTS = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "BN", "BN", "BN"]
POS = {"q1": "QB", "r1": "RB", "r2": "RB", "r3": "RB", "r4": "RB", "w1": "WR", "w2": "WR", "w3": "WR", "t1": "TE", "t2": "TE"}


def _week(starters, extra=None, points=None, roster_id=1):
    players = set(starters) | set(extra or ())
    pts = {p: 10.0 for p in players}
    pts.update(points or {})
    return [{"roster_id": roster_id, "starters": list(starters), "players": sorted(players), "players_points": pts}]


def _run(by_week, completed, **kw):
    return msr.rates_for_rosters(by_week, completed_week=completed, roster_positions=SLOTS, positions=POS, **kw)


BASE_START = ["q1", "r1", "r2", "w1", "w2", "t1", "w3"]


def _season(n, bench="r3", bench_starts=(), extra=("r4",), points=None):
    by_week = {}
    for w in range(1, n + 1):
        starters = list(BASE_START)
        if w in bench_starts:
            starters[1] = bench
        by_week[w] = _week(starters, [bench, *extra], points=points)
    return by_week


def test_unknown_on_short_history():
    assert "r3" not in _run(_season(3), 3).get("1", {})


def test_rarely_started_with_alternative():
    out = _run(_season(8, bench_starts=(8,)), 8)
    assert out["1"]["r3"]["started"] == 1 and out["1"]["r3"]["eligible"] == 6


def test_regular_starter_not_flagged():
    assert "r1" not in _run(_season(8), 8).get("1", {})


def test_bye_weeks_excluded():
    by_week = _season(8)
    for w in (3, 4, 5):
        by_week[w][0]["players_points"]["r3"] = 0.0  # bye / out: benched, no points
    assert "r3" not in _run(by_week, 8).get("1", {})  # only 3 eligible weeks left in the window


def test_injury_out_weeks_excluded():
    assert "r3" not in _run(_season(8), 8, inactive_weeks={"r3": {3, 4, 5}}).get("1", {})


def test_flex_slot_counts_as_start():
    by_week = _season(8)
    for w in range(3, 9):
        by_week[w][0]["starters"][6] = "r3"  # r3 in the FLEX slot
    assert "r3" not in _run(by_week, 8).get("1", {})


def test_mid_season_add_counts_only_rostered_weeks():
    by_week = _season(8)
    for w in (1, 2, 3, 4, 5):
        row = by_week[w][0]
        row["players"] = [p for p in row["players"] if p != "r3"]
    assert "r3" not in _run(by_week, 8).get("1", {})  # only weeks 6-8 rostered: under 4 eligible


def test_dynasty_stash_excluded():
    assert "r3" not in _run(_season(8), 8, stash_ids={"1": {"r3"}}).get("1", {})


def test_starter_outscoring_benched_player_counts_as_alternative():
    single = {w: _week(["q1", "r1", "w1", "w2", "t1", "w3"], ["r2"], points={"r2": 2.0, "r1": 20.0}) for w in range(1, 9)}
    assert "r2" in _run(single, 8)["1"]


def test_no_alternative_when_benched_player_outscores_and_no_depth():
    by_week = {w: _week(["q1", "r1", "w1", "w2", "t1", "w3"], ["r2"]) for w in range(1, 9)}
    for w in by_week:
        by_week[w][0]["players_points"]["r2"] = 30.0
        by_week[w][0]["players_points"]["r1"] = 5.0
    # r1 is the lone other RB: not higher scoring and depth (1) < need (2)
    assert "r2" not in _run(by_week, 8).get("1", {})


def test_discount_is_capped():
    assert msr.discount_for({"started": 0, "eligible": 6}) == msr.MAX_ADJUST
    assert msr.discount_for({"started": 1, "eligible": 6}) < msr.MAX_ADJUST
    assert msr.discount_for({"started": 2, "eligible": 6}) == 0.0
    assert msr.discount_for({"started": 0, "eligible": 3}) == 0.0
    assert msr.discount_for(None) == 0.0


def _asset(pid, pos, score):
    return {"asset_type": "player", "player_id": pid, "label": f"Player {pid}", "position": pos, "score": score}


def _ctx(shape, receive_score=1000):
    return trade_ideas.partner_acceptance_context(
        send_assets=[_asset("s1", "WR", 800)],
        receive_assets=[_asset("r3", "RB", receive_score), _asset("x", "WR", 1000)],
        partner_shape=shape,
        send_score=800,
        receive_score=receive_score + 1000,
    )


def test_adjustment_capped_and_note_in_reason_and_base_values_unchanged():
    plain = _ctx({"strategy": "contender", "needs": ["WR"]})
    shape = {
        "strategy": "contender",
        "needs": ["WR"],
        "manager_team_name": "Team A",
        "manager_start_rates": {"r3": {"started": 1, "eligible": 8, "position": "RB"}, "x": {"started": 0, "eligible": 6}},
    }
    assets_before = [_asset("r3", "RB", 1000), _asset("x", "WR", 1000)]
    adj = trade_ideas.partner_acceptance_context(
        send_assets=[_asset("s1", "WR", 800)], receive_assets=assets_before,
        partner_shape=shape, send_score=800, receive_score=2000,
    )
    assert assets_before[0]["score"] == 1000 and assets_before[1]["score"] == 1000
    assert adj["user_edge"] < plain["user_edge"]
    assert plain["user_edge"] - adj["user_edge"] <= 0.15 * 2000
    assert "rarely starts for Team A" in trade_ideas.partner_reason_text(adj)
    assert "rarely" not in trade_ideas.partner_reason_text(plain)


def test_malformed_signal_is_silent():
    shape = {"strategy": "contender", "needs": [], "manager_start_rates": {"r3": "garbage"}}
    out = _ctx(shape)
    assert not out.get("rarely_started_note")


def test_complement_score_boost_is_one_point():
    base = trade_ideas._partner_complement_score(2, ["RB"], [], None)
    boosted = trade_ideas._partner_complement_score(2, ["RB"], [], None, {"2": {"r3": {"position": "RB"}}})
    assert boosted == base + 1
    assert trade_ideas._partner_complement_score(2, ["QB"], [], None, {"2": {"r3": {"position": "RB"}}}) == base


def test_league_rates_never_raises(monkeypatch):
    from modules import sleeper

    msr.clear_cache()
    monkeypatch.setattr(sleeper, "get_league", lambda *_: (_ for _ in ()).throw(RuntimeError("boom")))
    assert msr.league_rates("123", None) == {}
