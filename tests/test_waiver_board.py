"""Waiver Board: a strong roster (no needs, Priority Adds nearly empty) still gets real, evidenced moves."""

from __future__ import annotations

import dataclasses

import pandas as pd
import pytest

from modules import nfl_schedule, waiver_board as wb
from modules.trade_grade import SeasonWindow
from modules import roster_value_model as rvm, waivers_logic as wl
from tests.test_drop_candidates import BASE_SETTINGS, _make, _row


def _r(pid, pos, val, ppg, team, **kw):
    return _row(pid, pos, val, ppg=ppg, age=kw.pop("age", 26), team=team, **kw)


def _fixture(wr_ppg=16.5, te_injury="", cuff_injury=""):
    roster = [
        _r("QB1", "QB", 7000, 24, "KC", overall_rating=90), _r("RB1", "RB", 7500, 20, "SF", overall_rating=88),
        _r("RB2", "RB", 6500, 17, "BAL", overall_rating=82), _r("WR1", "WR", 7500, 20, "MIN", overall_rating=89),
        _r("WR2", "WR", 6500, 17, "DET", overall_rating=84), _r("WR3", "WR", 6000, 15, "PHI", overall_rating=80),
        _r("TE1", "TE", 6000, 13, "KC", overall_rating=80), _r("FLX", "WR", 5000, 14, "LAR", overall_rating=75),
        _r("QB2", "QB", 2500, 9, "DAL"), _r("RD1", "RB", 2500, 6, "NYJ"), _r("RD2", "RB", 2400, 5.5, "CHI"),
        _r("WD1", "WR", 2500, 7, "TB"), _r("WD2", "WR", 2400, 6.5, "GB"), _r("TE2", "TE", 2000, 4, "NE"),
    ]
    pool = [
        _r("FA_WR_A", "WR", 3200, wr_ppg, "HOU", age=24, overall_rating=66, workload_trend="Rising", opportunity_label="Backup With Upside"),
        _r("FA_WR_B", "WR", 2800, 11.8, "SEA", age=23, overall_rating=62, workload_trend="Rising"),
        _r("FA_RB_cuff", "RB", 2900, 8.0, "SF", age=24, overall_rating=60, handcuff_of="RB1", opportunity_label="Handcuff", injury=cuff_injury),
        _r("FA_RB_B", "RB", 3100, 10.5, "CIN", age=22, overall_rating=63, workload_trend="Rising"),
        _r("FA_TE_S", "TE", 2300, 12.5, "LV", age=25, overall_rating=58, injury=te_injury),
        _r("FA_QB_A", "QB", 2100, 15, "TEN", age=27, overall_rating=55),
        _r("FA_WR_blocked", "WR", 3000, 0, "ARI", age=22, overall_rating=60, workload_trend="Blocked"),
        _r("FA_WR_noGame", "WR", 3400, None, "JAX", age=21, overall_rating=64),
    ]
    df = pd.DataFrame(pool)
    df["stale_free_agent"] = False
    df["injury_replacement_fit"] = False
    df["acquisition"] = "free_agent_now"
    df["acquisition_can_start_this_week"] = True
    return roster, pool, df


def _needs(rvc):
    table = {str(t): {"QB": [18 + t * .5, 9], "RB": [17, 12], "WR": [16, 13, 11], "TE": [9]} for t in range(2, 13)}
    table["1"] = {"QB": [24, 9], "RB": [20, 17], "WR": [20, 17, 15, 14], "TE": [13]}
    return rvm.assess_needs(rvc, table, "1", dynasty=True)


OPP_NEEDS = {"7": {"positions": [{"position": "WR", "weakest_slot": {"slot": "WR3", "rank": 11, "of": 12},
                                  "wire": [{"player_id": "FA_WR_B", "name": "FA_WR_B", "ppw": 2.2}]}]}}
OPPONENTS = [{"roster_id": "7", "team_name": "Gridiron Gang", "seed": 6, "playoff_probability": 41, "meet_note": "likely opponent"}]
TIERS = {("LV", "TE"): "weak", ("KC", "TE"): "tough"}


def _board(**kw):
    roster, pool, df = _fixture(kw.pop("wr_ppg", 16.5), kw.pop("te_injury", ""), kw.pop("cuff_injury", ""))
    extra_pool = kw.pop("extra_pool", [])
    pool = pool + extra_pool
    if extra_pool:
        df = pd.concat([df, pd.DataFrame(extra_pool).assign(stale_free_agent=False, injury_replacement_fit=False, acquisition="free_agent_now", acquisition_can_start_this_week=True)], ignore_index=True)
    window = kw.pop("window", None)
    rvc = _make(roster, pool, strategy=kw.pop("strategy", "retool"), limit=kw.pop("limit", None))
    if window is not None:
        rvc = dataclasses.replace(rvc, window=window)
    needs = _needs(rvc)
    played = set(df.player_id) - {"FA_WR_noGame"}
    args = dict(
        rvc=rvc, free_agents=df, score_field="dynasty_score", needs_model=needs, played_ids=played, dynasty=True,
        project=lambda row: {"player_id": row["player_id"], "name": row["name"], "position": row["position"], "score": row["dynasty_score"]},
        tier_for=lambda team, pos: TIERS.get((str(team), pos)), opponents=OPPONENTS, opponent_needs=OPP_NEEDS,
        needed_positions=needs["needed_positions"],
    )
    args.update(kw)
    return wb.build_waiver_board(**args), needs, df, rvc


def test_strong_roster_gets_items_in_at_least_three_categories_while_priority_adds_stay_unchanged():
    board, needs, df, rvc = _board()
    assert needs["no_need"] and needs["needed_positions"] == []
    filled = [c for c, col in board["categories"].items() if col["items"]]
    assert len(filled) >= 3, board["counts"]
    # Priority Adds (no gate loosened): only the insurance branch survives, never the board's upgrades.
    played = set(df.player_id) - {"FA_WR_noGame"}
    adds = wl.rank_priority_add_candidates(
        df, score_field="dynasty_score", needed_positions=[], league_settings={}, roster_df=rvc.frame, needs_model=needs, played_ids=played
    )
    assert list(adds["player_id"]) == ["FA_RB_cuff"]
    assert board["best_move"] is not None


def test_no_player_is_duplicated_and_also_tags_are_carried():
    board, *_ = _board()
    ids = [i["player_id"] for col in board["categories"].values() for i in col["items"]]
    assert len(ids) == len(set(ids))
    assert "FA_WR_blocked" not in ids
    # A player with no game yet is never a weekly pick; he can only appear as a dynasty-upside stash (item 5).
    homes = {i["player_id"]: c for c, col in board["categories"].items() for i in col["items"]}
    assert homes.get("FA_WR_noGame", "dynasty_upside") == "dynasty_upside"
    tagged = [i for col in board["categories"].values() for i in col["items"] if i["also"]]
    assert tagged, "FA_WR_B qualifies as upgrade-or-stash and for block; the extra categories show as Also tags"


def test_every_item_has_evidence_an_add_drop_pair_and_signals():
    board, *_ = _board()
    for col in board["categories"].values():
        for item in col["items"]:
            assert item["add_drop"]["add"]["player_id"] == item["player_id"]
            assert len(item["signals"]) == 4 and item["signals_total"] == 4
            assert [x["key"] for x in item["signals"]] == ["role", "volume", "output", "outlook"]
            assert "evidence" in item and item["evidence"]["roster_pct"] is None
            assert item["add_drop"]["drop"] or item["add_drop"]["open_spot"] or item["add_drop"]["no_good_drop"]


def test_usage_numbers_are_free_on_the_board():
    board, *_ = _board(usage_for=lambda row: {"snap_pct": 70.0, "snap_delta": 5.0, "direction": "up", "volume": {"per_game": 6.0, "unit": "opps", "good": 5.0}})
    item = board["best_move"]
    assert item["evidence"]["usage"]["snap_pct"] == 70.0
    assert {s["key"]: s["agree"] for s in item["signals"]}["role"] is True
    assert not any(s.get("locked") for s in item["signals"]) and "usage_locked" not in board


def test_empty_categories_say_why_with_numbers():
    board, *_ = _board(wr_ppg=12.5, opponents=[], opponents_reason="", opponent_needs={}, dynasty=False, in_season=False)
    cats = board["categories"]
    assert cats["upgrades"]["items"] == [] and "bar is 0.25" in cats["upgrades"]["empty_reason"]
    assert "Dynasty" in cats["next_year"]["empty_reason"]
    assert "not underway" in cats["streamers"]["empty_reason"]
    assert "Playoff odds are not ready" in cats["block"]["empty_reason"]
    assert {n["category"] for n in board["not_shown"]} >= {"upgrades", "next_year", "streamers", "block"}
    for n in board["not_shown"]:
        assert n["reason"]


def test_streamers_need_a_real_projection_gain_and_say_defense_is_not_projected():
    board, *_ = _board()
    streamers = board["categories"]["streamers"]["items"]
    assert [i["player_id"] for i in streamers] == ["FA_TE_S"]
    assert streamers[0]["lineup"]["week_gain"] >= wb.STREAMER_MIN_GAIN
    none, *_ = _board(wr_ppg=12.5, tier_for=lambda team, pos: None)
    assert none["categories"]["streamers"]["items"] == []
    assert "D/ST" in none["categories"]["streamers"]["empty_reason"]


def test_a_streamer_must_be_able_to_play_this_week(monkeypatch):
    """Replay finding (docs/audits/2026-12-waiver-board-replay.md): streamers who were out or on a bye scored 0 and made up a large
    share of the category. The week projection is weighted by the lineup model's own availability."""
    assert [i["player_id"] for i in _board()[0]["categories"]["streamers"]["items"]] == ["FA_TE_S"]
    out, *_ = _board(te_injury="Out")
    assert out["categories"]["streamers"]["items"] == []
    monkeypatch.setattr(nfl_schedule, "team_bye_week", lambda team, season, **kw: 8 if team == "LV" else 99)
    bye, *_ = _board()
    assert bye["categories"]["streamers"]["items"] == []


def test_a_handcuff_who_is_ruled_out_is_not_insurance():
    """Replay finding: handcuffs who were themselves hurt started 10-20% of the time vs 53% for healthy ones."""
    def stash_ids(**kw):
        board, *_ = _board(**kw)
        return {i["player_id"] for col in board["categories"].values() for i in col["items"] if i.get("stash_kind") == "handcuff"}

    assert "FA_RB_cuff" in stash_ids()
    assert "FA_RB_cuff" not in stash_ids(cuff_injury="IR")


def test_availability_covers_every_free_agent_row_not_only_the_model_waiver_shortlist():
    """``model_ctx.waiver`` keeps only the few who could crack a lineup (and drops ruled-out players), so a lookup there
    would read a hurt free agent as fully available. Every row is profiled."""
    from modules.frame_records import frame_records

    _board_, _needs, df, rvc = _board(cuff_injury="IR")
    rows = frame_records(df)
    avail = wb._availability(rvc, rows, wb.STASH_HORIZON_WEEKS)
    assert set(avail) == set(df.player_id)
    assert avail["FA_RB_cuff"] < wb.STASH_MIN_AVAILABILITY and avail["FA_WR_A"] == 1.0
    assert wb._availability(rvc, [], 4) == {}


def test_likely_opponents_are_labelled_as_probabilities_and_offseason_is_honest():
    odds = {"reason": "", "teams": [
        {"roster_id": "1", "team_name": "Me", "median_seed": 2, "playoff_probability": 90},
        {"roster_id": "7", "team_name": "Gridiron Gang", "median_seed": 3, "playoff_probability": 41.4},
        {"roster_id": "8", "team_name": "Out", "median_seed": 11, "playoff_probability": 2},
    ]}
    opps, reason = wb.likely_opponents(odds, "1")
    assert [o["roster_id"] for o in opps] == ["7"] and "likely opponent" in opps[0]["meet_note"] and reason == ""
    assert wb.likely_opponents({"reason": "offseason", "teams": []}, "1")[0] == []


# --- best move: posture + calendar weighted choice --------------------------------------------------------------------
RACE = SeasonWindow(current_week=14, remaining_weeks=4, in_season=True, source="league", last_week=17, playoff_start_week=15, playoff_reach=0.8)
OFFSEASON = SeasonWindow(current_week=0, remaining_weeks=0, in_season=False, source="calendar", last_week=17, playoff_start_week=15)
NEAL = _r("FA_RB_neal", "RB", 4500, None, "WAS", age=22, overall_rating=61, depth_chart_order=2, depth_chart_position="RB", years_exp=1)


def test_now_weight_follows_posture_and_calendar():
    contender, code, line = wb.now_weight("contender", RACE, 0.8)
    assert contender >= 0.9 and code == "race" and line == "You're in a playoff race: this week's points come first."
    rebuild, rcode, _ = wb.now_weight("rebuild", RACE, 0.1)
    assert rebuild <= 0.3 and rcode == "future"
    early = SeasonWindow(current_week=3, remaining_weeks=15, in_season=True, source="league", last_week=17, playoff_start_week=15)
    assert wb.now_weight("retool", early, 0.5)[0] < wb.now_weight("retool", RACE, 0.8)[0]
    off, ocode, oline = wb.now_weight("contender", OFFSEASON, 0.9)
    assert off == 0.0 and ocode == "offseason" and "future value" in oline
    out_of_it = SeasonWindow(current_week=16, remaining_weeks=2, in_season=True, source="league", last_week=17, playoff_start_week=15)
    assert wb.now_weight("retool", out_of_it, 0.0)[0] == 0.5  # eliminated: only the posture is left


def test_a_contender_in_a_playoff_race_takes_this_weeks_points_over_the_future():
    board, *_ = _board(strategy="contender", window=RACE, playoff_odds=0.8, limit=14, extra_pool=[NEAL])
    best = board["best_move"]
    assert best["kind"] == "now" and best["category"] in ("upgrades", "streamers")
    assert best["best_move_reason"] == "You're in a playoff race: this week's points come first."
    assert board["priorities"]["code"] == "race"
    future = [i for c in ("next_year", "dynasty_upside") for i in board["categories"][c]["items"]]
    assert all(best["priority"] > i["priority"] for i in future)


def test_a_rebuilder_in_the_offseason_takes_future_value():
    board, *_ = _board(strategy="rebuild", window=OFFSEASON, in_season=False, limit=40, extra_pool=[NEAL])
    best = board["best_move"]
    assert best["kind"] == "future" and best["category"] in ("next_year", "dynasty_upside")
    assert "future value" in best["best_move_reason"]


def test_stashes_rank_below_upgrades_and_streamers_even_when_they_would_score_higher():
    board, *_ = _board(strategy="rebuild", window=RACE, playoff_odds=0.1, limit=40)
    now_best = max(i["priority"] for c in ("upgrades", "streamers") for i in board["categories"][c]["items"])
    assert all(i["priority"] < now_best for i in board["categories"]["stashes"]["items"])
    # Only a handcuff to one of YOUR starters is a stash; the old "upside" stash kind is gone.
    for i in board["categories"]["stashes"]["items"]:
        assert i["stash_kind"] == "handcuff" and i["stash_for"]["player_id"] in {"RB1", "RB2", "WR1", "WR2", "WR3", "QB1", "TE1"}


# --- drop safety ------------------------------------------------------------------------------------------------------
def test_a_future_add_never_cuts_a_player_worth_more_or_in_your_startable_group():
    # Full roster. Every bench player is worth more than the stash or is a bye/injury fill-in: nobody is a legal cut.
    board, _n, _df, rvc = _board(strategy="rebuild", window=OFFSEASON, in_season=False, limit=14, extra_pool=[NEAL])
    for cat in ("stashes", "next_year", "dynasty_upside"):
        for item in board["categories"][cat]["items"]:
            cut = item["add_drop"]["drop"]
            if cut:
                assert rvc.healthy_value[cut["player_id"]] < item["value"]
                assert rvc.start_share.get(cut["player_id"], 0.0) <= 0.0
            else:
                assert item["add_drop"]["open_spot"] or item["add_drop"]["hold"]


def test_no_good_drop_is_a_hold_never_the_cheapest_fallback():
    # A cheap handcuff to WR1 on a full roster: every player you could cut is worth more than he is, so nobody is a legal
    # cut. The engine's "cheapest" fallback exists for diagnostics only and is never shown as the pick.
    cuff = _r("FA_WR_cuff", "WR", 1500, 6.0, "MIN", age=25, handcuff_of="WR1", opportunity_label="Handcuff")
    board, _n, _df, rvc = _board(strategy="contender", window=RACE, playoff_odds=0.8, limit=14, extra_pool=[cuff])
    item = next(i for i in board["categories"]["stashes"]["items"] if i["player_id"] == "FA_WR_cuff")
    ad = item["add_drop"]
    assert ad["drop"] is None and ad["drop_cost"] is None and ad["hold"] is True and ad["no_good_drop"] is True
    assert ad["why"].startswith("No good drop: hold your spot.")
    assert dc_suggestion_has_diagnostic_fallback(rvc, cuff)
    assert board["best_move"] is None or not board["best_move"]["add_drop"]["hold"]


def dc_suggestion_has_diagnostic_fallback(rvc, row):
    from modules import drop_candidates as dc

    raw = dc.suggest_drop_for_add(rvc, row, untouchable=set(), usage={}, outside_startable=True, max_drop_value=1500.0)
    return raw["no_good_drop"] is True and raw["drop"] is None


def test_every_suggested_drop_shows_what_you_lose_and_the_delta_against_the_add():
    board, _n, _df, rvc = _board(strategy="contender", window=RACE, playoff_odds=0.8, limit=14)
    shown = [i for col in board["categories"].values() for i in col["items"] if i["add_drop"]["drop"]]
    assert shown
    for i in shown:
        cost = i["add_drop"]["drop_cost"]
        assert cost["player_id"] == i["add_drop"]["drop"]["player_id"]
        assert cost["value"] == round(rvc.healthy_value[cost["player_id"]]) and cost["ppg"] is not None
        assert cost["value_delta"] == round(i["value"] - rvc.healthy_value[cost["player_id"]])
        assert cost["position_rank"] is not None
        assert cost["text"].startswith("You lose ") and "value" in cost["text"] and "ppg" in cost["text"]


# --- dynasty upside ---------------------------------------------------------------------------------------------------
def test_dynasty_upside_lists_young_valuable_low_production_players_with_reasons_from_the_data():
    board, *_ = _board(strategy="rebuild", window=OFFSEASON, in_season=False, limit=40, extra_pool=[NEAL])
    col = board["categories"]["dynasty_upside"]
    assert col["label"] == "Dynasty upside"
    item = next(i for i in col["items"] if i["player_id"] == "FA_RB_neal")
    text = item["why"]
    assert "Age 22" in text and "Season 2 in the league" in text and "RB2 on WAS" in text
    assert "Value 4,500" in text and "No game stats on record yet" in text
    assert "A rebuild buys this kind of asset" in text
    # Facts the data does not hold are never claimed: no draft capital, no contract.
    assert "Drafted" not in text and "contract" not in text.lower()
    assert item["add_drop"]["add"]["player_id"] == "FA_RB_neal"


def test_dynasty_upside_flags_zero_game_players_so_clients_can_label_them():
    played = _r("FA_RB_played", "RB", 4500, None, "WAS", age=22, overall_rating=61, depth_chart_order=2, depth_chart_position="RB", years_exp=1)
    played["prior_games_played"] = 9
    board, *_ = _board(strategy="rebuild", window=OFFSEASON, in_season=False, limit=40, extra_pool=[NEAL, played])
    items = {i["player_id"]: i for i in board["categories"]["dynasty_upside"]["items"]}
    assert items["FA_RB_neal"].get("never_played") is True
    if "FA_RB_played" in items:
        assert "never_played" not in items["FA_RB_played"]
    others = [i for c in board["categories"].values() for i in c["items"] if i["category"] != "dynasty_upside"]
    assert all("never_played" not in i for i in others)


def test_dynasty_upside_is_dynasty_only_and_skips_producers_and_old_players():
    redraft, *_ = _board(strategy="rebuild", window=OFFSEASON, in_season=False, limit=40, extra_pool=[NEAL], dynasty=False)
    assert redraft["categories"]["dynasty_upside"]["items"] == []
    assert "Dynasty" in redraft["categories"]["dynasty_upside"]["empty_reason"]
    producer = _r("FA_RB_prod", "RB", 4500, 9.0, "WAS", age=22, depth_chart_order=2)
    veteran = _r("FA_RB_old", "RB", 4500, None, "WAS", age=29, depth_chart_order=2)
    board, *_ = _board(strategy="rebuild", window=OFFSEASON, in_season=False, limit=40, extra_pool=[producer, veteran])
    ids = {i["player_id"] for i in board["categories"]["dynasty_upside"]["items"]}
    assert "FA_RB_prod" not in ids and "FA_RB_old" not in ids


def test_a_rebuilder_ranks_dynasty_upside_above_a_contender_in_season():
    reb, *_ = _board(strategy="rebuild", window=OFFSEASON, in_season=False, limit=40, extra_pool=[NEAL])
    con, *_ = _board(strategy="contender", window=RACE, playoff_odds=0.8, limit=40, extra_pool=[NEAL])
    pick = lambda b: next(i for i in b["categories"]["dynasty_upside"]["items"] if i["player_id"] == "FA_RB_neal")["priority"]
    assert pick(reb) > pick(con)


def test_a_this_week_pick_can_outweigh_the_value_of_a_non_startable_cut_and_says_so(monkeypatch):
    """Owner case: a +4.1 streamer for a team in a playoff race. The drop engine says "no good drop" because every cut gives
    up value; the board weighs this week's points against that value at the posture/calendar weight, uses only a cut
    outside the startable group, and shows what it costs."""
    real = wb.dc.suggest_drop_for_add

    def fake(rvc, row, **kw):
        base = real(rvc, row, **{**kw, "outside_startable": False, "max_drop_value": None})
        legal = {"player_id": "RD2", "name": "RD2", "position": "RB", "effect": {"lineup_points_ros": 0.0, "value_delta": -900}}
        if kw.get("outside_startable") and not kw.get("max_drop_value"):
            return {**base, "drop": None, "no_good_drop": True, "cheapest": legal}
        return {**base, "drop": None, "no_good_drop": True, "cheapest": legal} if row["player_id"] == "FA_TE_S" else base

    monkeypatch.setattr(wb.dc, "suggest_drop_for_add", fake)
    board, *_ = _board(strategy="contender", window=RACE, playoff_odds=0.8, limit=14)
    streamer = next(i for i in board["categories"]["streamers"]["items"] if i["player_id"] == "FA_TE_S")
    ad = streamer["add_drop"]
    assert ad["drop"]["player_id"] == "RD2" and ad["weighted"] is True and ad["hold"] is False
    assert "outweigh" in ad["why"] and ad["drop_cost"]["name"] == "RD2"
    assert streamer["priority"] > 0.5


# --- the headline needs a real role --------------------------------------------------------------------------------------


def _players_db_row(player_id):
    """One real player from data/players.db, opened read-only (the file is never written)."""
    import sqlite3
    from pathlib import Path

    path = Path(__file__).resolve().parents[1] / "data" / "players.db"
    if not path.exists():
        pytest.skip("data/players.db is not available")
    con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    try:
        found = con.execute("select * from players where player_id = ?", (player_id,)).fetchone()
    finally:
        con.close()
    if found is None:
        pytest.skip(f"player {player_id} is not in data/players.db")
    row = dict(found)
    clean = lambda v: None if isinstance(v, float) and v != v else v  # noqa: E731
    return {
        "player_id": player_id, "name": row["name"], "position": row["position"], "team": row["team"], "age": row["age"],
        "years_exp": row["years_exp"], "status": row["status"] or "Active", "injury_status": row["injury_status"] or "",
        "value_score": row["value"], "dynasty_score": row["value"], "score": row["value"], "ppg": clean(row["ppg"]),
        "games_played": clean(row["games_played"]), "snap_share": clean(row["snap_share"]),
    }


def _snap_usage(row):
    snap = row.get("snap_share")
    if not snap or snap != snap:
        return None
    return {"snap_pct": round(snap * 100), "target_share_pct": None, "snap_delta": None, "direction": "unknown", "volume": None, "flag": None}


TRIGG, JSN = "13401", "9488"  # Michael Trigg (rookie TE, DAL, no usage); Jaxon Smith-Njigba (WR, SEA, 13 games, 82% snaps)


def test_real_trigg_with_no_usage_is_never_the_headline_but_is_a_labelled_stash_candidate():
    trigg = _players_db_row(TRIGG)
    assert trigg["ppg"] is None and not trigg["snap_share"]  # the real record: no usage at all
    for strategy, window, in_season in (("retool", None, True), ("rebuild", OFFSEASON, False), ("contend", RACE, True)):
        kw = dict(strategy=strategy, limit=40, extra_pool=[trigg], usage_for=_snap_usage, in_season=in_season)
        if window is not None:
            kw["window"] = window
        board, *_ = _board(**kw)
        assert (board["best_move"] or {}).get("player_id") != TRIGG
        items = {i["player_id"]: i for col in board["categories"].values() for i in col["items"]}
        if TRIGG in items:
            assert items[TRIGG]["has_role"] is False and items[TRIGG]["category"] == "dynasty_upside"
        # Whoever the headline is has a role; a no-role player only ever shows as the labelled stash.
        if board["best_move"]:
            assert board["best_move"]["has_role"] is True
        if board["stash_pick"]:
            assert board["stash_pick"]["has_role"] is False and board["stash_pick"]["stash_label"] == "Stash, no role yet"


def test_real_player_with_real_usage_is_the_headline():
    jsn = _players_db_row(JSN)
    assert jsn["ppg"] > 15 and jsn["snap_share"] > 0.6  # the real record: a full-time producer
    board, *_ = _board(strategy="retool", limit=40, wr_ppg=9.0, extra_pool=[_players_db_row(TRIGG), jsn], usage_for=_snap_usage)
    assert board["best_move"]["player_id"] == JSN and board["best_move"]["has_role"] is True


def test_a_player_with_no_game_stats_is_not_the_headline_in_a_rebuild_offseason():
    # Before the role gate the unplayed dynasty stash (FA_WR_noGame) was this board's headline.
    board, *_ = _board(strategy="rebuild", window=OFFSEASON, in_season=False, limit=40)
    assert board["best_move"] is None or board["best_move"]["player_id"] != "FA_WR_noGame"
    assert board["stash_pick"]["player_id"] == "FA_WR_noGame" and board["stash_pick"]["stash_label"] == wb.STASH_NO_ROLE_LABEL


def test_has_real_role_rules():
    ok = {"category": "upgrades", "evidence": {"usage": {"snap_pct": 55.0, "volume": None}}}
    assert wb.has_real_role(ok, {}) is True
    assert wb.has_real_role({**ok, "category": "dynasty_upside"}, {}) is False
    assert wb.has_real_role(ok, {"workload_trend": "Blocked"}) is False
    assert wb.has_real_role(ok, {"status": "Injured Reserve"}) is False
    assert wb.has_real_role({"category": "upgrades", "evidence": {"usage": {"snap_pct": 5.0, "volume": None}}}, {"ppg": 9.0}) is False
    assert wb.has_real_role({"category": "upgrades", "evidence": {"usage": None}}, {"ppg": 9.0}) is True
    assert wb.has_real_role({"category": "upgrades", "evidence": {"usage": None}}, {}) is False


def test_a_move_to_ir_says_he_stays_on_the_roster_and_never_you_lose():
    cost = {"name": "Hurt RB", "position": "RB", "position_rank": 9, "ppg": 12.5, "value": 2500, "value_delta": -1200, "ppg_delta": -3.0}
    ir = wb.drop_cost_line(cost, "Add WR", "move_to_ir")
    assert ir == "Hurt RB (RB9, 12.5 ppg, value 2,500) moves to IR and stays on your roster."
    assert "lose" not in ir.lower()
    assert wb.drop_cost_line(cost, "Add WR", "drop").startswith("You lose Hurt RB")
    assert wb.drop_cost_line(cost, "Add WR").startswith("You lose Hurt RB")
