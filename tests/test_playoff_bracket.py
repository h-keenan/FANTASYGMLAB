"""Golden tests for modules.playoff_bracket against real Sleeper bracket payloads (tests/fixtures/sleeper_*_bracket_*.json)."""

from __future__ import annotations

import json
from pathlib import Path

from modules import playoff_bracket as pb

FIX = Path(__file__).parent / "fixtures"


def _load(name: str):
    return json.loads((FIX / name).read_text())


DONE_W, DONE_L = _load("sleeper_winners_bracket_completed.json"), _load("sleeper_losers_bracket_completed.json")
LIVE_W, LIVE_L = _load("sleeper_winners_bracket_underway.json"), _load("sleeper_losers_bracket_underway.json")


def _s(winners, losers, rid):
    return pb.derive_roster_status(winners, losers, rid)


def test_completed_bracket_champion_and_everyone_else_out():
    assert _s(DONE_W, DONE_L, 6) == {"status": "champion", "round": 3, "rounds": 3}
    # Lost the title game, lost the semifinal then played the third place game, lost round one: none has a game left.
    for rid in (4, 5, 2, 3, 12):
        assert _s(DONE_W, DONE_L, rid)["status"] == "eliminated", rid
    assert _s(DONE_W, DONE_L, 4)["round"] == 3
    # Consolation bracket only, and it is finished: nothing left to play.
    assert _s(DONE_W, DONE_L, 9)["status"] == "eliminated"


def test_underway_bracket_alive_bye_consolation():
    assert _s(LIVE_W, LIVE_L, 6) == {"status": "alive", "round": 1, "rounds": 3}
    for rid in (3, 8, 12):
        assert _s(LIVE_W, LIVE_L, rid)["status"] == "alive"
    # Seeds 1 and 2 sit in round two while round one is still undecided.
    assert _s(LIVE_W, LIVE_L, 1) == {"status": "bye", "round": 2, "rounds": 3}
    assert _s(LIVE_W, LIVE_L, 4)["status"] == "bye"
    # Consolation bracket only: out of title contention, never playoff-run urgency.
    assert _s(LIVE_W, LIVE_L, 10)["status"] == "consolation"
    assert _s(LIVE_W, LIVE_L, 7)["status"] == "consolation"


def _round_one_decided():
    """Round one of the underway bracket played: 6 and 8 won, 3 and 12 lost; round two now filled in."""

    w = json.loads(json.dumps(LIVE_W))
    w[0].update(w=6, l=3)
    w[1].update(w=8, l=12)
    w[2].update(t2=6)
    w[3].update(t2=8)
    return w


def test_round_one_loser_is_eliminated_winner_is_alive_and_the_bye_becomes_alive():
    w = _round_one_decided()
    assert _s(w, LIVE_L, 3) == {"status": "eliminated", "round": 1, "rounds": 3}
    assert _s(w, LIVE_L, 12)["status"] == "eliminated"
    assert _s(w, LIVE_L, 6) == {"status": "alive", "round": 2, "rounds": 3}
    # The bye team now has a live game: it is simply alive, no longer "bye".
    assert _s(w, LIVE_L, 1) == {"status": "alive", "round": 2, "rounds": 3}


def test_semifinal_loser_with_an_open_third_place_game_is_consolation_not_alive():
    w = _round_one_decided()
    w[2].update(w=1, l=6)
    w[3].update(w=4, l=8)
    w[4].update(t1=6, t2=8)  # fifth place game would be 3 v 12 in a real league; any open placement game counts
    w[6].update(t1=6, t2=8)
    assert _s(w, LIVE_L, 6)["status"] == "consolation"
    assert _s(w, LIVE_L, 1)["status"] == "alive"


def test_roster_missing_from_a_real_bracket_missed_the_field():
    assert _s(LIVE_W, None, 99) == {"status": "eliminated", "round": None, "rounds": 3}


def test_unknown_when_the_bracket_is_empty_unreadable_or_the_id_is_junk():
    assert _s(None, None, 1)["status"] == "unknown"
    assert _s([], [], 1)["status"] == "unknown"
    assert _s({"error": "x"}, None, 1)["status"] == "unknown"
    assert _s([{"r": 1, "t1": None, "t2": None, "w": None}], None, 1)["status"] == "unknown"
    assert _s(LIVE_W, LIVE_L, "not-a-number")["status"] == "unknown"
    assert pb.unknown() == {"status": "unknown", "round": None, "rounds": None}


def test_nested_slot_objects_are_ignored_not_misread():
    w = [{"r": 1, "m": 1, "t1": {"w": 1}, "t2": 2, "w": None, "l": None}]
    assert _s(w, None, 2)["status"] == "alive"
    assert _s(w, None, 1)["status"] == "eliminated"


def test_out_statuses():
    assert pb.is_out("eliminated") and pb.is_out("consolation")
    assert not any(pb.is_out(s) for s in ("alive", "bye", "champion", "unknown", None, ""))


LEAGUE = {"status": "post_season", "settings": {"leg": 16, "playoff_week_start": 15}}


def test_live_status_reads_the_cached_bracket_and_falls_back_to_unknown(monkeypatch):
    from modules import sleeper

    monkeypatch.setattr(sleeper, "get_winners_bracket", lambda lid: LIVE_W)
    monkeypatch.setattr(sleeper, "get_losers_bracket", lambda lid: LIVE_L)
    assert pb.roster_bracket_status("123", 1, LEAGUE)["status"] == "bye"
    many = pb.league_bracket_statuses("123", [6, 10], LEAGUE)
    assert many["6"]["status"] == "alive" and many["10"]["status"] == "consolation"
    # Before the playoffs start, a pre-seeded bracket must not be read as live standing.
    early = {"status": "in_season", "settings": {"leg": 12, "playoff_week_start": 15}}
    assert pb.roster_bracket_status("123", 1, early)["status"] == "unknown"
    # No playoff_week_start, a non-Sleeper key, or an offseason league: unknown.
    assert pb.roster_bracket_status("123", 1, {"status": "in_season", "settings": {"leg": 16}})["status"] == "unknown"
    assert pb.roster_bracket_status("ext:abc", 1, LEAGUE)["status"] == "unknown"
    assert pb.roster_bracket_status("123", 1, {"status": "pre_draft", "settings": {"leg": 16, "playoff_week_start": 15}})["status"] == "unknown"
    assert pb.roster_bracket_status("123", 1, None)["status"] == "unknown"

    monkeypatch.setattr(sleeper, "get_winners_bracket", lambda lid: None)
    assert pb.roster_bracket_status("123", 1, LEAGUE)["status"] == "unknown"

    def boom(lid):
        raise RuntimeError("sleeper down")

    monkeypatch.setattr(sleeper, "get_winners_bracket", boom)
    assert pb.roster_bracket_status("123", 1, LEAGUE)["status"] == "unknown"
    assert pb.league_bracket_statuses("123", [1], LEAGUE)["1"]["status"] == "unknown"


def test_sleeper_bracket_reader_uses_the_shared_cache_and_never_guesses(monkeypatch):
    from modules import sleeper

    seen = {}

    def fake_shared(url, *, ttl, fetch):
        seen["url"], seen["ttl"] = url, ttl
        return LIVE_W

    monkeypatch.setattr(sleeper.sleeper_cache, "shared_json", fake_shared)
    assert sleeper.get_winners_bracket("55") == LIVE_W
    assert seen["url"].endswith("/league/55/winners_bracket") and 0 < seen["ttl"] <= 600
    monkeypatch.setattr(sleeper.sleeper_cache, "shared_json", lambda *a, **k: None)
    assert sleeper.get_losers_bracket("55") is None
    monkeypatch.setattr(sleeper.sleeper_cache, "shared_json", lambda *a, **k: {"x": 1})
    assert sleeper.get_losers_bracket("55") is None
    assert sleeper.get_winners_bracket("") is None


# --- consumers: every one keeps today's behavior for alive / bye / unknown and drops playoff-run framing for out teams ---


def test_now_weight_never_calls_an_eliminated_team_a_playoff_team():
    from modules import waiver_board as wb
    from modules.trade_grade import SeasonWindow

    week16 = SeasonWindow(current_week=16, remaining_weeks=2, in_season=True, source="league", last_week=17, playoff_start_week=15)
    alive = wb.now_weight("contender", week16, 0.6)
    assert alive[1] == "playoffs" and alive[2] == "It's the playoffs: this week's points come first."
    out = wb.now_weight("contender", week16, 0.0)
    assert out[1] == "eliminated" and "out of the playoffs" in out[2] and "this week's points come first" not in out[2]
    unknown_odds = wb.now_weight("contender", week16, None)
    assert unknown_odds[1] != "eliminated"


def test_schedule_facts_drops_the_playoff_run_framing_for_a_team_out_of_the_bracket():
    from modules import waiver_context

    rows = [{"week": w, "bye": w == 6, "opponent": None if w == 6 else "SOFT"} for w in range(1, 19)]
    tiers = {"SOFT": {"RB": {"tier": "weak"}}}
    kw = dict(week=15, playoff_start=15, position="RB", defense_strength=tiers)
    assert waiver_context.schedule_facts(rows, **kw)["late_season"] is True
    out = waiver_context.schedule_facts(rows, bracket_out=True, **kw)
    assert out["late_season"] is False and out["playoff_edge"] == 0 and out["schedule_note"] == ""


def test_annotate_schedule_threads_bracket_out_into_the_late_season_flag():
    import pandas as pd

    from modules import waiver_context

    frame = pd.DataFrame([{"team": "HOU", "position": "RB"}])
    league = {"status": "in_season", "settings": {"leg": 16, "playoff_week_start": 15}}
    games = pd.DataFrame()
    kept = waiver_context.annotate_schedule(frame, league, season=2026, games=games)
    gone = waiver_context.annotate_schedule(frame, league, season=2026, games=games, bracket_out=True)
    assert bool(kept.iloc[0]["late_season"]) is True
    assert bool(gone.iloc[0]["late_season"]) is False


def test_handcuff_verdict_drops_the_playoff_run_line_when_not_late():
    from tests.test_waiver_insurance_schedule import _fa, _mine, _rank, _verdict

    roster = [_mine("stud", "RB", "HOU", 9000)]
    late = _rank([_fa("cuff", "RB", "HOU", 2500, opportunity_label="Handcuff", late_season=True)], roster, fmt="Redraft", posture="contender")
    out = _rank([_fa("cuff", "RB", "HOU", 2500, opportunity_label="Handcuff", late_season=False)], roster, fmt="Redraft", posture="contender")
    assert "insurance for the playoff run" in _verdict(late, "cuff")[3]
    assert "insurance for the playoff run" not in _verdict(out, "cuff")[3]
    assert "insurance if he goes down" in _verdict(out, "cuff")[3]


def test_gm_plan_phase_is_not_playoff_push_for_an_eliminated_roster():
    from modules import gm_plan

    push = gm_plan.PHASE_PLAYOFF_PUSH
    assert gm_plan.derive_season_phase(16, 15, None) == push
    for status in ("alive", "bye", "champion", "unknown", None):
        assert gm_plan.derive_season_phase(16, 15, None, status) == push, status
    for status in ("eliminated", "consolation"):
        assert gm_plan.derive_season_phase(16, 15, None, status) == gm_plan.PHASE_POST_DEADLINE
    # An out status never invents a phase when there is no live week.
    assert gm_plan.derive_season_phase(0, 15, None, "eliminated") == gm_plan.PHASE_OFFSEASON_ADJACENT


def test_lineup_lock_push_is_skipped_only_for_an_eliminated_roster():
    from tests.test_push_triggers import _lineup_items, _league

    base = _lineup_items(["p1", "p2", "p3"])
    assert base
    assert _lineup_items_with(["p1", "p2", "p3"], "alive") == base
    assert _lineup_items_with(["p1", "p2", "p3"], "unknown") == base
    assert _lineup_items_with(["p1", "p2", "p3"], "consolation") == base
    assert _lineup_items_with(["p1", "p2", "p3"], "eliminated") == []


def _lineup_items_with(starters, status):
    from modules import push_triggers
    from tests.test_push_triggers import _NOW, _games_frame, _league, _lineup_players

    return push_triggers.lineup_lock_push_items(
        league_id="L1", league_name="Secret League", league=_league(),
        my_roster={"players": ["p1", "p2", "p3"], "starters": starters},
        players_df=_lineup_players(), games=_games_frame(), now=_NOW, bracket_status=status,
    )


# ---- "the fantasy season is over": built on playoff_weeks and the bracket, never on Sleeper's status

def _still_in_season(week, **settings):
    return {"status": "in_season", "settings": {"leg": week, "playoff_week_start": 14, "playoff_teams": 6, **settings}}


def test_the_week_rule_counts_a_two_week_final():
    assert not pb.week_past_bracket(_still_in_season(16))  # 14, 15, 16 for six teams
    assert pb.week_past_bracket(_still_in_season(17))
    assert not pb.week_past_bracket(_still_in_season(17, playoff_round_type=1))  # the two-week final runs 16-17
    assert pb.week_past_bracket(_still_in_season(18, playoff_round_type=1))
    assert not pb.week_past_bracket(_still_in_season(12)) and not pb.week_past_bracket({"status": "pre_draft", "settings": {"leg": 17}})


def test_final_decided_and_standing(monkeypatch):
    from modules import sleeper

    assert pb.final_decided(DONE_W) and not pb.final_decided(LIVE_W) and not pb.final_decided(None)
    monkeypatch.setattr(sleeper, "get_winners_bracket", lambda lid: DONE_W)
    monkeypatch.setattr(sleeper, "get_losers_bracket", lambda lid: DONE_L)
    league = _still_in_season(16)
    champ = pb.roster_standing("123", 6, league)
    assert champ["status"] == "champion" and champ["season_over"] is True
    other = pb.roster_standing("123", 4, league)  # out, and the final is decided: over for everyone, with Sleeper still saying in_season
    assert other["status"] == "eliminated" and other["season_over"] is True


def test_a_live_consolation_or_final_is_not_over(monkeypatch):
    from modules import sleeper

    monkeypatch.setattr(sleeper, "get_winners_bracket", lambda lid: LIVE_W)
    monkeypatch.setattr(sleeper, "get_losers_bracket", lambda lid: LIVE_L)
    league = _still_in_season(15)
    assert pb.roster_standing("123", 10, league) == {"status": "consolation", "round": 1, "rounds": 3, "season_over": False}
    assert pb.roster_standing("123", 6, league)["season_over"] is False


def test_the_week_alone_ends_the_season_when_the_bracket_cannot_be_read(monkeypatch):
    from modules import sleeper

    def boom(lid):
        raise RuntimeError("down")

    monkeypatch.setattr(sleeper, "get_winners_bracket", boom)
    assert pb.roster_standing("123", 6, _still_in_season(17))["season_over"] is True
    assert pb.roster_standing("123", 6, _still_in_season(15))["season_over"] is False
    assert pb.roster_standing("123", 6, _still_in_season(8)) == {**pb.unknown(), "season_over": False}  # before the playoffs: no read at all


def test_waiver_pushes_are_quiet_only_for_redraft_teams_that_are_out_or_done(monkeypatch):
    from modules import league_value_settings

    out = {"status": "eliminated", "season_over": False}
    done = {"status": "alive", "season_over": True}
    live = {"status": "alive", "season_over": False}
    for fmt, expect_quiet in (("redraft", True), ("dynasty", False), ("keeper", False)):
        monkeypatch.setattr(league_value_settings, "detect_league_value_settings_from_payload", lambda lg, fmt=fmt: {"league_format": fmt})
        assert pb.waiver_push_quiet({}, out) is expect_quiet and pb.waiver_push_quiet({}, done) is expect_quiet, fmt
        assert pb.waiver_push_quiet({}, live) is False and pb.waiver_push_quiet({}, None) is False and pb.waiver_push_quiet({}, pb.unknown()) is False
