from modules import weekly_roundup as wr

SLOTS = wr.starting_slots(["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "SUPER_FLEX", "K", "DEF", "BN", "BN", "IR"])


def _meta(spec):
    return {pid: {"name": f"P{pid}", "position": pos, "team": "XX"} for pid, pos in spec.items()}


def test_starting_slots_drop_bench_ir_taxi():
    assert SLOTS == ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "SUPER_FLEX", "K", "DEF"]


def test_slot_accepts_flex_rules_and_aliases():
    assert wr.slot_accepts("FLEX", "TE") and not wr.slot_accepts("FLEX", "QB")
    assert wr.slot_accepts("SUPER_FLEX", "QB")
    assert wr.slot_accepts("REC_FLEX", "WR") and not wr.slot_accepts("REC_FLEX", "RB")
    assert wr.slot_accepts("DL", "DE") and wr.slot_accepts("IDP_FLEX", "CB")
    assert not wr.slot_accepts("RB", "WR")


def test_optimal_lineup_handles_overlapping_flex_exactly():
    slots = ["WRRB_FLEX", "REC_FLEX", "FLEX"]
    positions = {"1": "WR", "2": "WR", "3": "RB", "4": "TE"}
    points = {"1": 20.0, "2": 18.0, "3": 10.0, "4": 9.0}
    best = wr.optimal_lineup(slots, points, positions)
    assert sum(points[p] for _, p in best if p) == 48.0  # WR, WR, RB (TE sits)
    assert all(p is not None for _, p in best)


def test_optimal_lineup_leaves_unfillable_slot_empty():
    best = wr.optimal_lineup(["QB", "K"], {"1": 12.0}, {"1": "QB"})
    assert best == [("QB", "1"), ("K", None)]


def _week(starters, points, spec, projections=None, excluded=()):
    return wr.build_week_roundup(
        week=5,
        slots=SLOTS,
        starters=starters,
        players_points=points,
        meta=_meta(spec),
        projections=projections,
        excluded_ids=excluded,
    )


SPEC = {"q": "QB", "r1": "RB", "r2": "RB", "r3": "RB", "w1": "WR", "w2": "WR", "w3": "WR", "t": "TE", "k": "K", "d": "DEF", "q2": "QB"}
STARTERS = ["q", "r1", "r2", "w1", "w2", "t", "w3", "q2", "k", "d"]


def test_week_finds_swap_and_total_gap():
    pts = {"q": 20, "q2": 15, "r1": 12, "r2": 3, "r3": 18, "w1": 10, "w2": 9, "w3": 8, "t": 7, "k": 5, "d": 6}
    out = _week(STARTERS, pts, SPEC)
    assert out["actual_points"] == 95.0
    # r3 (18) replaces r2 (3) in RB; flex stays w3(8)? r3 takes RB, r2 leaves: gain 15
    assert out["left_on_bench"] == 15.0
    assert len(out["swaps"]) == 1
    swap = out["swaps"][0]
    assert (swap["started"]["player_id"], swap["benched"]["player_id"], swap["gain"]) == ("r2", "r3", 15.0)
    assert out["unattributed_points"] == 0.0
    assert len(out["lineup"]) == len(SLOTS)


def test_perfect_lineup_is_clean_week():
    pts = {"q": 20, "q2": 15, "r1": 12, "r2": 11, "r3": 1, "w1": 10, "w2": 9, "w3": 8, "t": 7, "k": 5, "d": 6}
    out = _week(STARTERS, pts, SPEC)
    assert out["left_on_bench"] == 0.0 and out["swaps"] == []
    assert out["takeaway"].startswith("Clean week")
    assert "clean lineup week" in wr.push_headline(out)


def test_empty_slot_counts_as_miss():
    pts = {"q": 20, "q2": 15, "r1": 12, "r2": 11, "r3": 9, "w1": 10, "w2": 9, "w3": 8, "t": 7, "k": 5, "d": 6}
    starters = ["q", "r1", "r2", "w1", "w2", "t", "0", "q2", "k", "d"]
    out = _week(starters, pts, SPEC)
    assert out["left_on_bench"] == 9.0
    assert out["swaps"][0]["benched"]["player_id"] == "r3"


def test_ir_player_not_slotted_in_hindsight():
    pts = {"q": 20, "q2": 15, "r1": 12, "r2": 3, "r3": 50, "w1": 10, "w2": 9, "w3": 8, "t": 7, "k": 5, "d": 6}
    out = _week(STARTERS, pts, SPEC, excluded=["r3"])
    assert out["left_on_bench"] == 0.0


def test_predictability_foreseeable_coin_flip_unforeseeable():
    fav = {"points": 14.0, "sd": 4.0}
    low = {"points": 8.0, "sd": 4.0}
    # Projection clearly favoured the benched player.
    a = wr.swap_predictability(started_actual=3, benched_actual=18, started_proj=low, benched_proj=fav)
    assert a["predictability"] == wr.FORESEEABLE
    # Projection favoured the starter and benched player spiked far above range.
    b = wr.swap_predictability(started_actual=9, benched_actual=30, started_proj=fav, benched_proj=low)
    assert b["predictability"] == wr.UNFORESEEABLE
    # Nearly equal projections.
    c = wr.swap_predictability(
        started_actual=5, benched_actual=12, started_proj={"points": 10, "sd": 4}, benched_proj={"points": 10.5, "sd": 4}
    )
    assert c["predictability"] == wr.COIN_FLIP
    # In-range result when starter was favoured is just noise.
    d = wr.swap_predictability(started_actual=11, benched_actual=12, started_proj=fav, benched_proj=low)
    assert d["predictability"] == wr.COIN_FLIP
    # Missing projection never fabricates a tag.
    e = wr.swap_predictability(started_actual=1, benched_actual=9, started_proj=None, benched_proj=fav)
    assert e["predictability"] == wr.COIN_FLIP and e["edge"] is None


def test_foreseeable_points_and_takeaway_and_headline():
    pts = {"q": 20, "q2": 15, "r1": 12, "r2": 3, "r3": 18, "w1": 10, "w2": 9, "w3": 8, "t": 7, "k": 5, "d": 6}
    proj = {"r2": {"points": 7.0, "sd": 3.0}, "r3": {"points": 13.0, "sd": 3.0}}
    out = _week(STARTERS, pts, SPEC, projections=proj)
    assert out["swaps"][0]["predictability"] == wr.FORESEEABLE
    assert out["foreseeable_points"] == 15.0
    assert "visible before kickoff" in out["takeaway"]
    headline = wr.push_headline(out)
    assert "left 15.0 pts on the bench" in headline and "Pr2 (3.0) over Pr3 (18.0)" in headline
    assert "week 5" in headline


def test_season_tally():
    weeks = [
        {"week": 2, "actual_points": 90, "optimal_points": 100, "left_on_bench": 10, "foreseeable_points": 4},
        {"week": 1, "actual_points": 80, "optimal_points": 90, "left_on_bench": 10, "foreseeable_points": 6},
    ]
    tally = wr.season_tally(weeks)
    assert tally["weeks_reviewed"] == 2 and tally["total_left_on_bench"] == 20.0
    assert tally["avg_left_on_bench"] == 10.0 and tally["foreseeable_share"] == 0.5
    assert [w["week"] for w in tally["weeks"]] == [1, 2]
    assert "50%" in tally["summary"]
    assert wr.season_tally([])["summary"] == ""


def test_league_scoring_conversion():
    std = wr.league_scoring_profile({"scoring_settings": {"rec": 0}})
    assert wr.to_league_points(15.0, position="WR", receptions=5, scoring=std) == 10.0
    tep = wr.league_scoring_profile({"scoring_settings": {"rec": 1, "bonus_rec_te": 0.5}})
    assert wr.to_league_points(10.0, position="TE", receptions=4, scoring=tep) == 12.0
    assert wr.to_league_points(10.0, position="QB", receptions=0, scoring=std) == 10.0


def test_build_roundup_end_to_end_is_point_in_time():
    seen = {}

    def baseline(rows, *, weekly_by_player, as_of_week):
        seen["as_of"] = as_of_week
        return {r["player_id"]: {"ppg": 7.0 if r["player_id"] == "r2" else 13.0, "sd": 3.0} for r in rows if r["position"] == "RB"}

    pts = {"q": 20, "q2": 15, "r1": 12, "r2": 3, "r3": 18, "w1": 10, "w2": 9, "w3": 8, "t": 7, "k": 5, "d": 6}
    league = {"roster_positions": ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "SUPER_FLEX", "K", "DEF", "BN"], "scoring_settings": {"rec": 1}}
    roster = {"roster_id": 3, "reserve": [], "taxi": []}
    row = {"roster_id": 3, "starters": STARTERS, "players_points": pts}
    out = wr.build_roundup(
        league=league,
        roster=roster,
        matchups_by_week={4: [row], 5: [row, {"roster_id": 9, "starters": [], "players_points": {}}], 6: [row]},
        week=5,
        meta=_meta(SPEC),
        weekly_by_player={},
        baseline_fn=baseline,
    )
    assert out["roundup"]["week"] == 5 and out["season"]["weeks_reviewed"] == 2  # week 6 excluded
    assert seen["as_of"] in (4, 5)
    assert out["method"] == wr.METHOD_NOTE
    assert out["roundup"]["swaps"][0]["predictability"] == wr.FORESEEABLE


def test_build_roundup_without_matchup_row_degrades():
    out = wr.build_roundup(league={"roster_positions": ["QB"]}, roster={"roster_id": 1}, matchups_by_week={5: []}, week=5, meta={}, weekly_by_player={}, baseline_fn=lambda *a, **k: {})
    assert out["roundup"] is None and out["season"]["weeks_reviewed"] == 0


# --- bench cards ---------------------------------------------------------------

BENCH_SLOTS = ["QB", "RB", "WR", "FLEX", "K"]


def _league_rows(extra=None):
    """Twelve teams' worth of WR/QB/K scorers (other rosters) so each position has a real sample."""
    pts, spec = {}, {}
    for i in range(12):
        pts[f"oq{i}"], spec[f"oq{i}"] = 10.0 + i, "QB"  # 10..21
        pts[f"ow{i}"], spec[f"ow{i}"] = 4.0 + i, "WR"  # 4..15
        pts[f"ok{i}"], spec[f"ok{i}"] = 3.0 + i * 0.5, "K"
    for k, (p, pos) in (extra or {}).items():
        pts[k], spec[k] = p, pos
    return {"roster_id": 99, "players_points": pts}, spec


def _bench_case(mine_points, mine_spec, starters):
    other, spec = _league_rows()
    spec.update(mine_spec)
    row = {"roster_id": 1, "matchup_id": 1, "starters": starters, "players_points": mine_points}
    meta = _meta(spec)
    dist = wr.position_week_distribution([row, other], meta)
    return row, meta, dist


def test_position_week_distribution_is_per_position_and_skips_zero_and_unknown():
    meta = _meta({"a": "QB", "b": "QB", "c": "K", "d": "DE", "z": "QB"})
    rows = [{"players_points": {"a": 10, "b": 0.0, "c": 5, "d": 2, "x": 9, "z": None}}, {"players_points": {"a": 7}}]
    dist = wr.position_week_distribution(rows, meta)
    assert dist == {"QB": [10.0, 7.0], "K": [5.0], "DL": [2.0]}  # 0.0/None dropped, unknown id x dropped, DE -> DL
    assert wr.position_week_distribution([{"players_points": None}, {}], meta) == {}
    summary = wr.distribution_summary({"QB": [9.0, 8.0, 7.0, 6.0, 5.0, 4.0]})
    assert summary["QB"] == {"count": 6, "median": 6.5, "top_third_cutoff": 8.0}
    assert wr.distribution_summary({"K": [3.0, 2.0]})["K"]["top_third_cutoff"] is None


def test_decent_card_uses_top_third_of_position_never_a_fixed_number():
    # 12 other QBs (10..21) + my starter (30) + two bench QBs: n=15 -> top 5. A 19.5 QB ranks 4th; a 12.5 QB (points
    # that would be elite for a K) is nowhere near. The 14.5 WR is 2nd of 13 receivers.
    mine = {"s1": 30.0, "bq1": 19.5, "bq2": 12.5, "bw1": 14.5, "bk1": 6.0, "bk2": 1.0}
    spec = {"s1": "QB", "bq1": "QB", "bq2": "QB", "bw1": "WR", "bk1": "K", "bk2": "K"}
    row, meta, dist = _bench_case(mine, spec, ["s1", "0", "0", "0", "0"])
    out = wr.bench_highlights(slots=BENCH_SLOTS, starters=row["starters"], players_points=mine, meta=meta, distribution=dist)
    ids = [i["player_id"] for i in out["decent"]]
    assert "bq2" not in ids and "bk2" not in ids  # below the third
    assert ids[0] == "bq1" and out["decent"][0]["rank"] == 4 and out["decent"][0]["rank_phrase"] == "4th among quarterbacks"
    wr_item = next(i for i in out["decent"] if i["player_id"] == "bw1")
    assert wr_item["rank_phrase"] == "Top 2 of 13 receivers"
    assert [i["points"] for i in out["decent"]] == sorted((i["points"] for i in out["decent"]), reverse=True)
    assert out["decent"][0]["name"] == "Pbq1"  # one-word fake names stay whole (short_player_name)


def test_position_with_small_sample_is_skipped_and_zero_points_filtered():
    mine = {"s1": 5.0, "bk1": 9.0, "bq0": 0.0}
    spec = {"s1": "QB", "bk1": "K", "bq0": "QB"}
    meta = _meta(spec)
    row = {"starters": ["s1", "0", "0", "0", "0"], "players_points": mine}
    dist = wr.position_week_distribution([row], meta)  # only 1 kicker scored: sample too small
    out = wr.bench_highlights(slots=BENCH_SLOTS, starters=row["starters"], players_points=mine, meta=meta, distribution=dist)
    assert out == {"decent": [], "beat_starter": []}


def test_beat_starter_respects_slot_eligibility_and_picks_biggest_margin():
    # QB starts in QB, RB in RB, WR in WR, a TE in FLEX, K in K.
    mine = {"q": 20.0, "r": 4.0, "w": 12.0, "te": 3.0, "k": 8.0, "bq": 25.0, "bw": 9.0, "bk": 9.5}
    spec = {"q": "QB", "r": "RB", "w": "WR", "te": "TE", "k": "K", "bq": "QB", "bw": "WR", "bk": "K"}
    row, meta, dist = _bench_case(mine, spec, ["q", "r", "w", "te", "k"])
    out = wr.bench_highlights(slots=BENCH_SLOTS, starters=row["starters"], players_points=mine, meta=meta, distribution=dist)
    by_id = {i["player_id"]: i for i in out["beat_starter"]}
    # bq (QB) cannot take RB/FLEX, so he only beat the starting QB (25 vs 20); bq is not "eligible" for the 3-pt TE.
    assert by_id["bq"]["margin"] == 5.0 and by_id["bq"]["beat"]["player_id"] == "q"
    # bw (WR 9) can take the RB slot? No: RB slot is fixed. FLEX (TE 3.0) accepts WR: margin 6.0, and beats w? 9 < 12 no.
    assert by_id["bw"]["beat"]["player_id"] == "te" and by_id["bw"]["beat"]["slot_label"] == "Flex" and by_id["bw"]["margin"] == 6.0
    assert by_id["bk"]["beat"]["player_id"] == "k" and by_id["bk"]["margin"] == 1.5
    assert [i["margin"] for i in out["beat_starter"]] == [6.0, 5.0, 1.5]


def test_beat_starter_ignores_ineligible_slot_and_tiny_margins():
    mine = {"w": 5.0, "bq": 30.0, "bw": 5.2}
    spec = {"w": "WR", "bq": "QB", "bw": "WR"}
    meta = _meta(spec)
    out = wr.bench_highlights(slots=["WR"], starters=["w"], players_points=mine, meta=meta, distribution={})
    assert out["beat_starter"] == []  # QB cannot fill WR; 0.2 pts is noise
    sf = wr.bench_highlights(slots=["SUPER_FLEX"], starters=["w"], players_points=mine, meta=meta, distribution={})
    assert [i["player_id"] for i in sf["beat_starter"]] == ["bq"]  # but a SUPER_FLEX takes a QB


def test_player_appears_once_across_cards_and_both_cards_cap_at_three():
    mine = {"s1": 1.0, "s2": 1.0, "s3": 1.0, "s4": 1.0, "s5": 1.0}
    spec = {"s1": "QB", "s2": "RB", "s3": "WR", "s4": "WR", "s5": "K"}
    for i in range(5):
        mine[f"bq{i}"], spec[f"bq{i}"] = 21.0 - i * 0.1, "QB"  # all top-third QBs AND beat the starting QB
    row, meta, dist = _bench_case(mine, spec, ["s1", "s2", "s3", "s4", "s5"])
    out = wr.bench_highlights(slots=BENCH_SLOTS, starters=row["starters"], players_points=mine, meta=meta, distribution=dist)
    assert len(out["beat_starter"]) == 3
    shown = {i["player_id"] for i in out["beat_starter"]}
    assert len(out["decent"]) <= 3 and not shown & {i["player_id"] for i in out["decent"]}
    assert {i["player_id"] for i in out["decent"]} <= {"bq3", "bq4"}
    assert len(shown | {i["player_id"] for i in out["decent"]}) == len(out["beat_starter"]) + len(out["decent"])


def test_ir_and_taxi_players_are_never_bench_highlights_and_empty_hides():
    mine = {"s": 5.0, "ir": 40.0}
    meta = _meta({"s": "QB", "ir": "QB"})
    out = wr.bench_highlights(slots=["QB"], starters=["s"], players_points=mine, meta=meta, distribution={"QB": [40.0]}, excluded_ids=["ir"])
    assert out == {"decent": [], "beat_starter": []}
    assert wr.bench_highlights(slots=[], starters=[], players_points={}, meta={}, distribution={}) == {"decent": [], "beat_starter": []}


def test_rank_phrases():
    assert wr.position_rank_phrase(1, 12, "QB") == "Best of 12 quarterbacks"
    assert wr.position_rank_phrase(2, 12, "QB") == "Top 2 of 12 quarterbacks"
    assert wr.position_rank_phrase(5, 30, "WR") == "5th among receivers"
    assert wr.position_rank_phrase(12, 30, "WR") == "12th among receivers"
    assert wr.position_rank_phrase(22, 30, "TE") == "22nd among tight ends"


def test_slot_labels_number_repeated_slots():
    assert wr._slot_labels(["QB", "RB", "RB", "FLEX", "SUPER_FLEX"]) == ["QB", "RB1", "RB2", "Flex", "Superflex"]


def test_callout_boundaries():
    swaps = [
        {"gain": 6.0, "benched": {"player_id": "a", "name": "Alpha Back", "position": "RB", "points": 15.0}},
        {"gain": 4.0, "benched": {"player_id": "b", "name": "Beta Wide", "position": "WR", "points": 12.0}},
    ]

    def call(mine, theirs, left=10.0):
        return wr.bench_callout(my_points=mine, opponent_points=theirs, left_on_bench=left, week=9, swaps=swaps)

    c = call(100.0, 104.0)
    assert c and c["lost_by"] == 4.0 and c["left_on_bench"] == 10.0 and (c["your_score"], c["opponent_score"]) == (100.0, 104.0)
    assert [p["player_id"] for p in c["flip_players"]] == ["a"]
    assert [p["player_id"] for p in call(100.0, 108.0)["flip_players"]] == ["a", "b"]
    assert call(100.0, 110.0) is None  # lost_by == left_on_bench
    assert call(100.0, 115.0) is None  # lost by more than the bench held
    assert call(100.0, 100.0) is None  # tie
    assert call(104.0, 100.0) is None  # won
    assert call(None, 100.0) is None and call(100.0, None) is None and call("x", 100.0) is None


def test_build_roundup_adds_bench_fields_and_degrades_without_opponent():
    other, spec = _league_rows()
    pts = {"q": 5.0, "r": 4.0, "w": 6.0, "te": 3.0, "k": 2.0, "bq": 20.5, "bw": 9.0}
    spec.update({"q": "QB", "r": "RB", "w": "WR", "te": "TE", "k": "K", "bq": "QB", "bw": "WR"})
    league = {"roster_positions": ["QB", "RB", "WR", "FLEX", "K", "BN", "BN"], "scoring_settings": {}}
    mine = {"roster_id": 1, "matchup_id": 7, "points": 20.0, "starters": ["q", "r", "w", "te", "k"], "players_points": pts}
    opp = {**other, "roster_id": 99, "matchup_id": 7, "points": 30.0, "starters": []}
    kwargs = dict(league=league, roster={"roster_id": 1}, week=4, meta=_meta(spec), weekly_by_player={}, baseline_fn=lambda *a, **k: {})
    out = wr.build_roundup(matchups_by_week={4: [mine, opp]}, **kwargs)["roundup"]
    assert out["bench_highlights"]["beat_starter"] and out["position_week_distribution"]["QB"]["count"] == 14
    assert out["bench_callout"]["lost_by"] == 10.0 and out["bench_callout"]["flip_players"]
    assert out["swaps"] and out["lineup"]  # existing payload untouched
    solo = wr.build_roundup(matchups_by_week={4: [{**mine, "matchup_id": None}]}, **kwargs)["roundup"]
    assert solo["bench_callout"] is None and solo["bench_highlights"]["beat_starter"]
    bad = wr.build_roundup(matchups_by_week={4: [{**mine, "players_points": {"q": 5.0}}]}, **kwargs)["roundup"]
    assert bad["bench_highlights"] == {"decent": [], "beat_starter": []}
