"""Waiver Board: a strong roster (no needs, Priority Adds nearly empty) still gets real, evidenced moves."""

from __future__ import annotations

import pandas as pd

from modules import nfl_schedule, waiver_board as wb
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
    rvc = _make(roster, pool)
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
    assert "FA_WR_blocked" not in ids and "FA_WR_noGame" not in ids
    tagged = [i for col in board["categories"].values() for i in col["items"] if i["also"]]
    assert tagged, "FA_WR_B qualifies as upgrade-or-stash and for block; the extra categories show as Also tags"


def test_every_item_has_evidence_an_add_drop_pair_and_signals():
    board, *_ = _board()
    for col in board["categories"].values():
        for item in col["items"]:
            assert item["add_drop"]["add"]["player_id"] == item["player_id"]
            assert len(item["signals"]) == 6 and item["signals_total"] == 6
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
