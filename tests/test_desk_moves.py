"""modules.desk_moves: ranking tiers, ids, Free/Pro, partial leagues and the checked-off state."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from modules import desk_moves as dm

NOW = datetime(2026, 11, 8, 14, 0, tzinfo=timezone.utc)  # a Sunday
NOW_MS = int(NOW.timestamp() * 1000)


def _lineup_row(problems=("out",), name="J. Smith", pid="p1", headline=None):
    return {
        "key": "lineup",
        "tone": "risk",
        "headline": headline or f"Check Matchup: {name} is out",
        "why": "A starter who can't play scores zero. You have a healthy WR on your bench who can step in.",
        "route": "matchup",
        "player_id": pid,
        "player_name": name,
        "problems": list(problems),
    }


def _matchup(kickoff=NOW + timedelta(hours=3), status="pregame", week=9, mine=100.0, theirs=130.0):
    return {
        "week": week,
        "status": status,
        "next_kickoff_at": kickoff.isoformat(timespec="seconds") if kickoff else None,
        "projected_points": mine,
        "opponent_projected_points": theirs,
    }


def _glance(waiver=True, trade=True, status="", injuries=0, confidence="Medium confidence"):
    return {
        "record": {"standings_available": bool(status), "playoff_status": status},
        "waiver": {"player_id": "w1", "name": "Wade Waiver", "position": "WR", "team": "KC", "reason": "Fills your WR3 hole."}
        if waiver
        else None,
        "trade": {"headline": "Get Star Back", "partner_team_name": "Rivals", "reason": "Rivals are deep at RB.", "confidence": confidence}
        if trade
        else None,
        "news": {"news_count": 1, "injury_count": injuries},
        "need": None,
    }


def _league(lid, *, lineup=None, matchup=None, **glance_kw):
    desk = {}
    if matchup is not None:
        desk["matchup"] = matchup
    if lineup is not None:
        desk["lineup_row"] = lineup
    return {"status": "ok", "league_id": lid, "league_name": f"League {lid}", "glance": _glance(**glance_kw), "desk": desk}


def _build(results, **kw):
    kw.setdefault("now", NOW)
    kw.setdefault("is_premium", True)
    kw.setdefault("in_season", True)
    return dm.build_moves(results, **kw)


def _order(out):
    return [(m["league_id"], m["kind"]) for m in out["moves"]]


# --- ranking ---------------------------------------------------------------------------------------------------------
def test_sure_lineup_fix_beats_waiver_beats_trade_across_leagues():
    out = _build(
        [
            _league("A", matchup=_matchup(), waiver=False),  # trade only
            _league("B", matchup=_matchup(), trade=False),  # waiver only
            _league("C", lineup=_lineup_row(), matchup=_matchup(), waiver=False, trade=False),
        ]
    )
    assert _order(out) == [("C", "lineup"), ("B", "waiver"), ("A", "trade")]
    assert [m["rank"] for m in out["moves"]] == [1, 2, 3]
    assert out["moves"][0]["priority"] == "lineup_sure" and out["moves"][0]["certainty"] == "certain"


def test_a_ruled_out_or_empty_starter_outranks_any_trade_even_with_low_stakes():
    low = _league("L", lineup=_lineup_row(("empty_slot",)), matchup=_matchup(), status="Outside playoff line", waiver=False, trade=False)
    bubble_trade = _league("T", matchup=_matchup(), status="On the bubble", waiver=False, confidence="High confidence")
    assert _order(_build([bubble_trade, low]))[0] == ("L", "lineup")


def test_a_doubtful_starter_is_below_a_sure_fix_but_above_waivers_and_trades():
    doubtful = _league("D", lineup=_lineup_row(("doubtful",), headline="Check Matchup: J. Smith is doubtful"), matchup=_matchup())
    sure = _league("S", lineup=_lineup_row(("bye",)), matchup=_matchup(), waiver=False, trade=False)
    out = _build([doubtful, sure])
    assert _order(out) == [("S", "lineup"), ("D", "lineup"), ("D", "waiver"), ("D", "trade")]
    assert out["moves"][1]["priority"] == "lineup_likely" and out["moves"][1]["certainty"] == "likely"


def test_an_uncertain_trade_never_outranks_a_sure_lineup_fix_whatever_its_confidence():
    out = _build(
        [
            _league("T", matchup=_matchup(), status="On the bubble", waiver=False, confidence="High confidence"),
            _league("S", lineup=_lineup_row(), matchup=_matchup(), status="Outside playoff line", waiver=False, trade=False),
        ]
    )
    assert _order(out) == [("S", "lineup"), ("T", "trade")]


def test_within_a_tier_the_soonest_kickoff_goes_first_and_a_known_deadline_beats_none():
    early = _league("E", lineup=_lineup_row(), matchup=_matchup(NOW + timedelta(hours=1)), waiver=False, trade=False)
    late = _league("L", lineup=_lineup_row(), matchup=_matchup(NOW + timedelta(days=2)), status="On the bubble", waiver=False, trade=False)
    none = _league("N", lineup=_lineup_row(), matchup=_matchup(None), status="On the bubble", waiver=False, trade=False)
    out = _build([none, late, early])
    assert _order(out) == [("E", "lineup"), ("L", "lineup"), ("N", "lineup")]
    assert out["moves"][0]["deadline"] == {"at": "2026-11-08T15:00:00+00:00", "kind": "kickoff"}
    assert out["moves"][2]["deadline"] is None


def test_equal_deadlines_are_broken_by_season_stakes_then_close_matchup_then_injuries():
    kick = NOW + timedelta(hours=2)

    def lg(lid, status, mine=100.0, theirs=140.0, inj=0):
        return _league(lid, lineup=_lineup_row(), matchup=_matchup(kick, mine=mine, theirs=theirs), status=status, injuries=inj, waiver=False, trade=False)

    out = _build(
        [
            lg("outside", "Outside playoff line"),
            lg("seed", "Playoff seed #2"),
            lg("bubble", "On the bubble"),
            lg("unknown", ""),
        ]
    )
    assert [m["league_id"] for m in out["moves"]] == ["bubble", "seed", "unknown", "outside"]
    assert "playoff bubble" in out["moves"][0]["rank_reason"]
    close = _build([lg("far", "", 100, 140), lg("near", "", 100, 105)])
    assert [m["league_id"] for m in close["moves"]] == ["near", "far"]
    assert "projects close" in close["moves"][0]["rank_reason"]
    hurt = _build([lg("fine", "", 100, 140, 0), lg("hurt", "", 100, 140, 3)])
    assert [m["league_id"] for m in hurt["moves"]] == ["hurt", "fine"]


def test_trades_are_ordered_by_the_engines_own_confidence_label():
    out = _build(
        [
            _league("low", matchup=_matchup(), waiver=False, confidence="Low confidence (injury)"),
            _league("high", matchup=_matchup(), waiver=False, confidence="High confidence"),
            _league("none", matchup=_matchup(), waiver=False, confidence=""),
        ]
    )
    assert [m["league_id"] for m in out["moves"]] == ["high", "none", "low"]


def test_full_ties_are_stable_whatever_order_the_leagues_arrive_in():
    leagues = [_league(x, matchup=_matchup(), waiver=False) for x in "CAB"]
    forward = _order(_build(leagues))
    assert forward == _order(_build(list(reversed(leagues)))) == [("A", "trade"), ("B", "trade"), ("C", "trade")]


def test_no_made_up_numbers_or_fair_claims_in_a_move():
    move = _build([_league("A", lineup=_lineup_row(), matchup=_matchup())])["moves"][0]
    assert set(move) == {
        "id", "league_id", "league_name", "kind", "action", "headline", "reason", "players", "deadline", "route",
        "priority", "certainty", "rank_reason", "done", "done_at", "rank",
    }
    trade = next(m for m in _build([_league("A", matchup=_matchup(), waiver=False)])["moves"])
    assert "fair" not in (trade["reason"] + trade["rank_reason"]).casefold()
    assert trade["deadline"] is None  # no trade deadline in the data, so none is invented


def test_trade_without_an_engine_reason_says_only_what_is_true():
    row = _league("A", matchup=_matchup(), waiver=False)
    row["glance"]["trade"].pop("reason")
    assert _build([row])["moves"][0]["reason"] == "The trade finder's top idea is with Rivals."


def test_move_carries_players_route_and_short_names():
    out = _build([_league("A", lineup=_lineup_row(name="Josh Allen"), matchup=_matchup())])
    by_kind = {m["kind"]: m for m in out["moves"]}
    assert by_kind["lineup"]["players"] == [{"player_id": "p1", "name": "J. Allen"}]
    assert by_kind["lineup"]["route"] == "matchup" and by_kind["waiver"]["route"] == "waivers" and by_kind["trade"]["route"] == "trade_hub"
    assert by_kind["waiver"]["players"] == [{"player_id": "w1", "name": "W. Waiver", "team": "KC", "position": "WR"}]
    assert all(m["reason"] for m in out["moves"])


def test_a_lineup_whose_games_are_all_over_or_a_bye_week_is_not_a_move():
    for status in ("final", "bye"):
        out = _build([_league("A", lineup=_lineup_row(), matchup=_matchup(None, status=status), waiver=False, trade=False)])
        assert out["moves"] == []


def test_a_stale_kickoff_in_the_past_is_not_shown_as_a_deadline():
    out = _build([_league("A", lineup=_lineup_row(), matchup=_matchup(NOW - timedelta(hours=1)), waiver=False, trade=False)])
    assert out["moves"][0]["deadline"] is None


# --- ids -------------------------------------------------------------------------------------------------------------
def test_ids_are_stable_across_refreshes_and_change_when_the_advice_changes():
    def ids(**kw):
        return {m["kind"]: m["id"] for m in _build([_league("A", lineup=kw.get("lineup", _lineup_row()), matchup=kw.get("matchup", _matchup()))])["moves"]}

    base = ids()
    assert base == ids()  # refresh
    assert base == ids(matchup=_matchup(NOW + timedelta(hours=1)))  # a kickoff time shift is not new advice
    assert ids(lineup=_lineup_row(name="K. Jones", pid="p2"))["lineup"] != base["lineup"]
    assert ids(matchup=_matchup(week=10))["lineup"] != base["lineup"]
    assert ids(lineup=_lineup_row(("out", "doubtful"), headline="Check Matchup: J. Smith is out (+1 more)"))["lineup"] != base["lineup"]
    assert dm.move_id("A", "waiver", "w1") != dm.move_id("B", "waiver", "w1")
    assert all(dm._ID_RE.match(i) for i in base.values())


# --- Free and Pro ----------------------------------------------------------------------------------------------------
def test_free_gets_lineup_moves_only_and_is_told_what_is_locked():
    row = _league("A", lineup=_lineup_row(), matchup=_matchup())  # even if waiver/trade slipped into the data
    out = _build([row], is_premium=False)
    assert [m["kind"] for m in out["moves"]] == ["lineup"]
    assert out["locked_kinds"] == ["trade", "waiver"]
    assert _build([row], is_premium=True)["locked_kinds"] == []


def test_the_free_pro_rule_lives_in_one_place():
    assert dm.allowed_kinds(False) == dm.FREE_MOVE_KINDS == {"lineup"}
    assert dm.allowed_kinds(True) == dm.PRO_MOVE_KINDS == {"lineup", "waiver", "trade"}


def test_free_all_clear_says_waivers_and_trades_are_pro():
    out = _build([_league("A", lineup=None, matchup=_matchup(), waiver=False, trade=False)], is_premium=False)
    assert out["state"] == "all_clear" and "Pro" in out["message"]


# --- empty and partial states ---------------------------------------------------------------------------------------
def test_no_leagues_is_an_honest_empty_state():
    out = _build([])
    assert out["state"] == "no_leagues" and out["moves"] == [] and out["message"]
    assert _build([{"status": "skip"}])["state"] == "no_leagues"


def test_all_clear_when_there_is_nothing_to_do():
    out = _build([_league("A", matchup=_matchup(), waiver=False, trade=False)])
    assert out["state"] == "all_clear" and out["moves"] == [] and out["open_count"] == 0
    assert "Nothing needs you" in out["message"]


def test_off_season_state_when_nothing_is_open():
    out = _build([_league("A", waiver=False, trade=False)], in_season=False)
    assert out["state"] == "off_season" and out["missing_leagues"] == []


def test_off_season_still_lists_real_waiver_and_trade_moves_without_lineup_problems():
    out = _build([_league("A")], in_season=False)
    assert out["state"] == "moves" and [m["kind"] for m in out["moves"]] == ["waiver", "trade"]


def test_one_failing_league_is_reported_not_hidden_and_the_rest_still_rank():
    out = _build(
        [
            {"status": "failed", "league_id": "X", "league_name": "Broken", "reason": "timed_out"},
            _league("A", lineup=_lineup_row(), matchup=_matchup(), waiver=False, trade=False),
        ]
    )
    assert out["state"] == "moves" and _order(out) == [("A", "lineup")]
    assert out["missing_leagues"] == [
        {"league_id": "X", "league_name": "Broken", "reason": "timed_out", "detail": "This league took too long to load."}
    ]


def test_every_league_failing_is_unavailable_not_all_clear():
    out = _build([{"status": "failed", "league_id": "X", "league_name": "Broken", "reason": "weird"}])
    assert out["state"] == "unavailable" and out["moves"] == []
    assert out["missing_leagues"][0]["detail"] == "This league could not be read right now."


def test_imported_leagues_with_partial_data_are_named_not_hidden_and_give_no_moves():
    espn = {
        "status": "ok", "league_id": "espn:1", "league_name": "ESPN League", "external": True,
        "glance": {"record": {}, "waiver": None, "trade": None, "news": None, "need": None},
        "desk": {"matchup": {"week": 9, "status": "live"}},
    }
    out = _build([espn, _league("A", lineup=_lineup_row(), matchup=_matchup(), waiver=False, trade=False)])
    assert _order(out) == [("A", "lineup")]
    assert [(m["league_id"], m["reason"]) for m in out["missing_leagues"]] == [("espn:1", "imported_league")]
    only = _build([espn])
    assert only["state"] == "all_clear" and "in the leagues we could read" in only["message"]


def test_in_season_sleeper_league_without_lineup_data_is_reported_as_missing_lineup():
    out = _build([_league("A", waiver=False, trade=False)], in_season=True)
    assert [m["reason"] for m in out["missing_leagues"]] == ["lineup_unavailable"]
    assert _build([_league("A", waiver=False, trade=False)], in_season=None)["missing_leagues"] == []


def test_junk_rows_do_not_crash():
    out = _build([{"status": "ok", "league_id": "A", "league_name": None, "glance": "x", "desk": [1]}, "nope", None])
    assert out["state"] == "all_clear"


# --- done and expiry --------------------------------------------------------------------------------------------------
def test_done_moves_are_flagged_unranked_and_listed_after_open_ones():
    rows = [_league("A", lineup=_lineup_row(), matchup=_matchup(), waiver=False, trade=False), _league("B", matchup=_matchup(), waiver=False)]
    first = _build(rows)
    lineup_id = first["moves"][0]["id"]
    out = _build(rows, done={lineup_id: NOW_MS - 1000})
    assert [(m["league_id"], m["done"]) for m in out["moves"]] == [("B", False), ("A", True)]
    assert out["moves"][1]["rank"] is None and out["moves"][1]["done_at"] == NOW_MS - 1000
    assert (out["open_count"], out["done_count"]) == (1, 1)


def test_everything_checked_off_is_all_done():
    rows = [_league("A", matchup=_matchup(), waiver=False)]
    mid = _build(rows)["moves"][0]["id"]
    assert _build(rows, done={mid: NOW_MS})["state"] == "all_done"


def test_a_done_move_returns_when_the_advice_really_changes():
    old = _build([_league("A", lineup=_lineup_row(), matchup=_matchup(), waiver=False, trade=False)])["moves"][0]["id"]
    new_row = _league("A", lineup=_lineup_row(name="K. Jones", pid="p2"), matchup=_matchup(), waiver=False, trade=False)
    out = _build([new_row], done={old: NOW_MS})
    assert out["moves"][0]["done"] is False and out["open_count"] == 1


def test_mark_done_and_undo_are_idempotent_and_keep_other_moves():
    a, b = "m_" + "a" * 12, "m_" + "b" * 12
    stored = dm.mark_done(None, a, now_ms=NOW_MS)
    stored = dm.mark_done(stored, b, now_ms=NOW_MS + 5)
    again = dm.mark_done(stored, a, now_ms=NOW_MS + 999)
    assert again["items"] == {a: NOW_MS, b: NOW_MS + 5}  # the first check time is kept
    undone = dm.mark_done(again, a, done=False, now_ms=NOW_MS + 10)
    assert dm.done_ids(undone, now_ms=NOW_MS + 10) == {b: NOW_MS + 5}
    assert dm.mark_done(undone, a, done=False, now_ms=NOW_MS + 10) == undone


def test_two_devices_checking_different_moves_both_survive():
    a, b = "m_" + "a" * 12, "m_" + "b" * 12
    seen_by_both = dm.mark_done(None, a, now_ms=NOW_MS)
    device_two = dm.mark_done(seen_by_both, b, now_ms=NOW_MS + 1)  # reads the row the first device just wrote
    assert set(dm.done_ids(device_two, now_ms=NOW_MS + 2)) == {a, b}


def test_a_check_off_expires_after_the_week_rolls_over():
    a = "m_" + "a" * 12
    sunday = NOW_MS
    stored = dm.mark_done(None, a, now_ms=sunday)
    assert dm.week_end_ms(sunday) == int(datetime(2026, 11, 10, 11, tzinfo=timezone.utc).timestamp() * 1000)
    assert a in dm.done_ids(stored, now_ms=dm.week_end_ms(sunday) - 1)
    assert a not in dm.done_ids(stored, now_ms=dm.week_end_ms(sunday))
    # Marked on a Tuesday after the rollover: lasts to the NEXT Tuesday, never zero-length.
    tue = int(datetime(2026, 11, 10, 18, tzinfo=timezone.utc).timestamp() * 1000)
    assert dm.week_end_ms(tue) == int(datetime(2026, 11, 17, 11, tzinfo=timezone.utc).timestamp() * 1000)


def test_bad_stored_input_is_ignored_and_bad_ids_are_refused():
    good = "m_" + "c" * 12
    junk = {
        "items": {
            good: NOW_MS, "bad": NOW_MS, "m_ZZZ": NOW_MS, "m_" + "d" * 12: "soon", "m_" + "e" * 12: True,
            "m_" + "f" * 12: -5, "m_" + "1" * 12: float("nan"), "m_" + "2" * 12: NOW_MS + 10**12, 7: 1,
        }
    }
    assert dm.done_ids(junk, now_ms=NOW_MS) == {good: NOW_MS}
    for stored in (None, "x", 5, [], {"items": "x"}, {"items": []}):
        assert dm.done_ids(stored, now_ms=NOW_MS) == {}
    for bad in (None, 5, "", "nope", "m_short", "m_" + "g" * 12, "m_" + "a" * 13):
        with pytest.raises(ValueError):
            dm.mark_done(None, bad, now_ms=NOW_MS)


def test_the_done_map_is_capped_keeping_the_newest():
    stored = None
    for i in range(dm.MAX_DONE + 25):
        stored = dm.mark_done(stored, f"m_{i:012x}", now_ms=NOW_MS + i)
    items = stored["items"]
    assert len(items) == dm.MAX_DONE
    assert f"m_{dm.MAX_DONE + 24:012x}" in items and f"m_{0:012x}" not in items


def test_a_removed_league_leaves_a_harmless_entry_that_never_matches_and_expires():
    gone = dm.move_id("removed-league", "waiver", "w1")
    stored = dm.mark_done(None, gone, now_ms=NOW_MS)
    out = _build([_league("A", matchup=_matchup(), waiver=False)], done=dm.done_ids(stored, now_ms=NOW_MS))
    assert out["done_count"] == 0 and out["open_count"] == 1
    assert dm.done_ids(stored, now_ms=dm.week_end_ms(NOW_MS)) == {}
