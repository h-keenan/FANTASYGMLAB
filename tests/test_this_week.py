from modules import this_week

IN_SEASON = {"status": "in_season", "settings": {"leg": 7, "trade_deadline": 12}}


def _rows():
    return {
        "1": {"name": "Starter QB", "position": "QB", "status": "Active", "injury_status": ""},
        "2": {"name": "Starter RB", "position": "RB", "status": "Active", "injury_status": ""},
        "3": {"name": "Bench RB", "position": "RB", "status": "Active", "injury_status": ""},
    }


def _build(**overrides):
    kwargs = dict(
        league=IN_SEASON,
        roster={"starters": ["1", "2"]},
        roster_rows=_rows(),
        bye_player_ids=[],
        items=[],
        trade_records=None,
        stance="",
    )
    kwargs.update(overrides)
    return this_week.build_this_week(**kwargs)


def _by_key(result):
    return {row["key"]: row for row in result["rows"]}


def test_lineup_set_when_no_starter_is_out_or_on_bye():
    row = _by_key(_build())["lineup"]
    assert row["status"] == "Set"
    assert row["route"] == "matchup"
    assert "Week 7" in row["why"]


def test_lineup_flags_ruled_out_starter_and_bench_cover():
    rows = _rows()
    rows["2"]["injury_status"] = "Out"
    row = _by_key(_build(roster_rows=rows))["lineup"]
    assert row["status"] == "Check"
    assert row["headline"] == "Check Matchup: S. RB is out"
    assert row["cta_label"] == "Review lineup"
    assert "healthy RB on your bench" in row["why"]


def test_lineup_flags_bye_with_no_bench_cover():
    rows = _rows()
    del rows["3"]
    row = _by_key(_build(roster_rows=rows, bye_player_ids=["1"]))["lineup"]
    assert row["headline"] == "Check Matchup: S. QB is on a bye"
    assert "no healthy QB on your bench" in row["why"]


def test_lineup_flags_empty_slot():
    row = _by_key(_build(roster={"starters": ["1", "0"]}))["lineup"]
    assert row["headline"] == "Check Matchup: 1 empty starting slot"


def test_lineup_omitted_without_starters_data():
    assert "lineup" not in _by_key(_build(roster={"starters": []}, items=[{"destination": "waivers", "route_player_name": "A", "reason": "r"}]))


def test_best_ball_lineup_has_no_action():
    league = {"status": "in_season", "settings": {"leg": 3, "best_ball": 1}}
    row = _by_key(_build(league=league))["lineup"]
    assert row["cta_label"] is None


def test_waiver_row_only_when_engine_made_one():
    assert "waiver" not in _by_key(_build())
    item = {
        "destination": "waivers",
        "route_player_name": "Free Agent",
        "route_player_id": "99",
        "reason": "Fills your RB2 hole.",
    }
    row = _by_key(_build(items=[item]))["waiver"]
    assert row["headline"] == "Top add: F. Agent"  # "J. Surname" rule (was the full name)
    assert row["cta_label"] == "Claim a waiver"
    assert row["player_id"] == "99"


def test_trade_row_uses_engine_idea():
    item = {
        "destination": "trade_hub",
        "headline": "Buy Player X",
        "reason": "Upgrades RB2.",
        "presentation": {"trade_package": {}},
    }
    row = _by_key(_build(items=[item], trade_records=[{"x": 1}]))["trade"]
    assert row["cta_label"] == "See the trade"
    assert row["status"] == "Idea"


def test_hold_only_when_engine_returned_no_ideas():
    assert "trade" not in _by_key(_build(trade_records=None))
    row = _by_key(_build(trade_records=[], stance="rebuilding"))["trade"]
    assert row["status"] == "Hold"
    assert "rebuilding" in row["why"]
    assert row["cta_label"] is None


def test_idea_hidden_by_free_cap_is_not_reported_as_hold():
    assert "trade" not in _by_key(_build(trade_records=[{"x": 1}]))


def test_hold_after_trade_deadline():
    league = {"status": "in_season", "settings": {"leg": 13, "trade_deadline": 12}}
    assert _by_key(_build(league=league, trade_records=[]))["trade"]["headline"].startswith("Hold: the trade deadline")


def test_offseason_states_give_one_next_action():
    for status, route in (("pre_draft", "draft_center"), ("drafting", "live_draft"), ("complete", "trade_hub")):
        result = _build(league={"status": status})
        assert result["mode"] == "next_action"
        assert result["rows"] == []
        assert result["next_action"]["route"] == route


def test_not_ready_reasons():
    assert this_week.not_ready_this_week("no_sleeper_username_linked")["next_action"]["route"] == "connect_league"
    assert this_week.not_ready_this_week("empty_roster")["next_action"]["route"] == "draft_center"
    assert this_week.not_ready_this_week("no_player_data") is None


LONG_REASON = (
    "Direct backup to your injured C. Loveland, so he inherits the work; listed Questionable, so he may not play this week; "
    "helps you now, which fits a contending team; worth about +4.2 pts/wk in your lineup; age 24 with room to grow."
)


def test_waiver_reason_is_one_complete_sentence_never_cut():
    item = {"destination": "waivers", "route_player_name": "Qadir Ismail", "route_player_id": "7", "reason": LONG_REASON}
    row = _by_key(_build(items=[item]))["waiver"]
    assert row["headline"] == "Top add: Q. Ismail"
    why = row["why"]
    assert why.endswith(".") and "\u2026" not in why and ".." not in why
    assert why.count(".") == 2  # the "C." initial and the final period: one sentence
    assert why.startswith("Direct backup to your injured C. Loveland, so he inherits the work")
    # Every kept clause is a whole clause of the source, in order.
    for clause in why.rstrip(".").split("; "):
        assert clause in LONG_REASON


def test_waiver_reason_already_cut_upstream_loses_the_unfinished_tail():
    item = {"destination": "waivers", "route_player_name": "Jo Add", "reason": "Fills a real TE need; listed Question\u2026"}
    assert _by_key(_build(items=[item]))["waiver"]["why"] == "Fills a real TE need."


def test_a_lone_long_lead_clause_is_kept_whole():
    lead = "Bigger lineup upgrade than the best fix at your biggest need " * 4
    item = {"destination": "waivers", "route_player_name": "Jo Add", "reason": lead.strip() + "; second clause."}
    assert _by_key(_build(items=[item]))["waiver"]["why"] == lead.strip() + "."


def test_lineup_problem_names_the_player_as_initial_and_surname():
    rows = _rows()
    rows["1"] = {"name": "Josh Allen", "position": "QB", "status": "Out", "injury_status": "Out"}
    row = _by_key(_build(roster_rows=rows))["lineup"]
    assert "J. Allen" in row["headline"] and "Josh Allen" not in row["headline"]


def test_availability_golden_one_rule_for_every_status():
    import pandas as pd
    from modules import waivers_logic

    # (injury designation, flagged as unable to start / fill a hole)
    golden = [("", False), ("Probable", False), ("Questionable", False), ("Doubtful", True), ("Out", True), ("IR", True)]
    for designation, flagged in golden:
        rows = _rows()
        rows["2"]["injury_status"] = designation
        row = _by_key(_build(roster_rows=rows))["lineup"]
        assert (row["status"] == "Check") is flagged, designation
        out_now, _p, _label = waivers_logic.candidate_availability(pd.Series({"status": "Active", "injury_status": designation}))
        assert out_now is flagged, designation


def test_doubtful_starter_is_named_as_doubtful_not_out():
    rows = _rows()
    rows["2"]["injury_status"] = "Doubtful"
    assert _by_key(_build(roster_rows=rows))["lineup"]["headline"] == "Check Matchup: S. RB is doubtful"


def test_desk_lineup_row_never_flags_a_starter_whose_game_has_started():
    # Audit 9 #10: the row the Desk ranks as a Move is built with the started games locked, so a starter who is out but whose
    # game already kicked off is not a "Fix your lineup" move. Only a starter who can still be swapped is.
    rows = _rows()
    rows["2"]["injury_status"] = "Out"
    locked = this_week._lineup_row(IN_SEASON, {"starters": ["1", "2"]}, rows, [], 7, ["2"])
    assert locked["tone"] == "positive"
    assert "problems" not in locked
    open_ = this_week._lineup_row(IN_SEASON, {"starters": ["1", "2"]}, rows, [], 7, [])
    assert open_["tone"] == "risk"


def test_an_empty_roster_in_a_league_past_its_draft_never_points_at_the_draft():
    for status in ("in_season", "complete"):
        assert this_week.not_ready_this_week("empty_roster", status) is None
    for status in ("", "pre_draft", "drafting", "something_new"):
        assert this_week.not_ready_this_week("empty_roster", status)["next_action"]["route"] == "draft_center"
    assert this_week.not_ready_this_week("no_sleeper_username_linked", "in_season")["next_action"]["route"] == "connect_league"


def test_a_finished_season_replaces_the_rows_in_a_league_sleeper_still_calls_in_season():
    league = {"status": "in_season", "settings": {"leg": 17, "playoff_week_start": 14}}
    kw = dict(league=league, roster={}, roster_rows={}, bye_player_ids=[], items=[], trade_records=[])
    dynasty = this_week.build_this_week(season_over=True, one_season=False, **kw)
    assert dynasty["mode"] == "next_action" and dynasty["rows"] == [] and "next season" in dynasty["next_action"]["headline"]
    assert "playoff" not in str(dynasty).lower() and chr(0x2014) not in str(dynasty)
    assert this_week.build_this_week(season_over=True, one_season=True, **kw) is None  # redraft: nothing to point at
    assert (this_week.build_this_week(**kw) or {}).get("mode") != "next_action"  # the default is unchanged
