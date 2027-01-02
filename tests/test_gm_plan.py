"""modules.gm_plan — season-phase detection + stance-conditioned aggregation.

GM Plan is an additive roadmap layer: it reads the user's declared Team
Situation stance (modules.team_stance) and already-computed signals
(trade ideas, league rankings) and arranges them into a season-arc plan.
It never computes new valuation math, and it must degrade honestly (never
fabricate advice) when a signal is missing.
"""

from __future__ import annotations

from modules import gm_plan
from modules import team_stance as team_stance_module


# --- derive_season_phase -----------------------------------------------------


def test_no_week_reads_as_offseason_adjacent():
    assert gm_plan.derive_season_phase(0) == gm_plan.PHASE_OFFSEASON_ADJACENT
    assert gm_plan.derive_season_phase(None) == gm_plan.PHASE_OFFSEASON_ADJACENT
    assert gm_plan.derive_season_phase("") == gm_plan.PHASE_OFFSEASON_ADJACENT
    assert gm_plan.derive_season_phase(-1) == gm_plan.PHASE_OFFSEASON_ADJACENT


def test_week_past_realistic_season_length_reads_as_offseason_adjacent():
    assert gm_plan.derive_season_phase(19) == gm_plan.PHASE_OFFSEASON_ADJACENT
    assert gm_plan.derive_season_phase(52) == gm_plan.PHASE_OFFSEASON_ADJACENT


def test_early_weeks_are_early_season():
    for week in (1, 2, 3):
        assert gm_plan.derive_season_phase(week) == gm_plan.PHASE_EARLY_SEASON


def test_mid_season_weeks_are_trade_deadline_approach_with_default_playoff_start():
    # Default playoff_week_start is 15 (matches modules.league_recaps /
    # modules.league_history's own default), so the playoff-push lookback
    # window (playoff_week_start - 3 = 12) starts at week 12.
    for week in (4, 8, 11):
        assert gm_plan.derive_season_phase(week) == gm_plan.PHASE_TRADE_DEADLINE_APPROACH


def test_weeks_within_lookback_of_playoffs_are_playoff_push():
    for week in (12, 13, 14, 15, 17):
        assert gm_plan.derive_season_phase(week) == gm_plan.PHASE_PLAYOFF_PUSH


def test_explicit_playoff_week_start_overrides_default():
    # A league with an early (week 12) playoff start pushes the "playoff
    # push" window back to start at week 9.
    assert gm_plan.derive_season_phase(9, playoff_week_start=12) == gm_plan.PHASE_PLAYOFF_PUSH
    assert gm_plan.derive_season_phase(8, playoff_week_start=12) == gm_plan.PHASE_TRADE_DEADLINE_APPROACH


def test_invalid_playoff_week_start_falls_back_to_default():
    assert gm_plan.derive_season_phase(11, playoff_week_start="not-a-number") == gm_plan.PHASE_TRADE_DEADLINE_APPROACH
    assert gm_plan.derive_season_phase(12, playoff_week_start=0) == gm_plan.PHASE_PLAYOFF_PUSH


def test_non_numeric_week_is_treated_as_no_week():
    assert gm_plan.derive_season_phase("not-a-week") == gm_plan.PHASE_OFFSEASON_ADJACENT


def test_phase_label_covers_every_phase_and_has_an_honest_fallback():
    for phase in gm_plan.SEASON_PHASES:
        assert gm_plan.phase_label(phase)
    assert gm_plan.phase_label("not-a-real-phase") == gm_plan.PHASE_LABELS[gm_plan.PHASE_OFFSEASON_ADJACENT]


# --- build_gm_plan: stance conditioning -------------------------------------


def _rankings_row(**overrides) -> dict:
    row = {
        "power_rank": 3,
        "power_rank_tied": False,
        "draft_capital_rank": 9,
        "draft_capital_rank_tied": True,
        "starter_rank": 2,
        "starter_rank_tied": False,
        "bench_rank": 11,
        "bench_rank_tied": False,
        "age_rank": 6,
        "age_rank_tied": False,
    }
    row.update(overrides)
    return row


def test_build_gm_plan_reports_normalized_stance_and_label():
    plan = gm_plan.build_gm_plan(
        team_stance="Rebuilding",
        season_phase=gm_plan.PHASE_TRADE_DEADLINE_APPROACH,
    )
    assert plan["team_stance"] == team_stance_module.STANCE_REBUILDING
    assert plan["team_stance_label"] == "Rebuilding"


def test_build_gm_plan_unknown_stance_normalizes_to_empty_and_uses_no_stance_copy():
    plan = gm_plan.build_gm_plan(team_stance="tanking", season_phase=gm_plan.PHASE_EARLY_SEASON)
    assert plan["team_stance"] == ""
    assert plan["team_stance_label"] == ""
    assert "Declare a Team Situation stance" in plan["headline"]


def test_build_gm_plan_invalid_phase_falls_back_to_offseason_adjacent():
    plan = gm_plan.build_gm_plan(team_stance="", season_phase="not-a-real-phase")
    assert plan["season_phase"] == gm_plan.PHASE_OFFSEASON_ADJACENT


def test_stance_changes_trade_focus_area_framing_text():
    rebuild_plan = gm_plan.build_gm_plan(
        team_stance="rebuilding", season_phase=gm_plan.PHASE_TRADE_DEADLINE_APPROACH
    )
    compete_plan = gm_plan.build_gm_plan(
        team_stance="competing", season_phase=gm_plan.PHASE_TRADE_DEADLINE_APPROACH
    )
    rebuild_trade = next(fa for fa in rebuild_plan["focus_areas"] if fa["key"] == gm_plan.FOCUS_TRADE)
    compete_trade = next(fa for fa in compete_plan["focus_areas"] if fa["key"] == gm_plan.FOCUS_TRADE)
    assert rebuild_trade["framing"] != compete_trade["framing"]
    assert "youth" in rebuild_trade["framing"].lower()
    assert "immediate" in compete_trade["framing"].lower()


# --- build_gm_plan: signal traceability + honest no-signal behavior --------


def test_trade_focus_area_carries_real_idea_fields_and_a_traceable_source():
    ideas = [
        {
            "partner_team_name": "Team Foo",
            "my_player": "Player A",
            "their_player": "Player B",
            "my_player_id": "my-1",
            "their_player_id": "their-1",
            "rationale": "This fits your declared rebuild.",
            "trade_confidence_label": "Strong",
            "priority": 1,
            "receive_assets": [
                {"asset_type": "player", "player_id": "their-1", "status": "Active", "injury_status": ""}
            ],
        }
    ]
    plan = gm_plan.build_gm_plan(
        team_stance="rebuilding", season_phase=gm_plan.PHASE_EARLY_SEASON, trade_ideas=ideas
    )
    trade_area = next(fa for fa in plan["focus_areas"] if fa["key"] == gm_plan.FOCUS_TRADE)
    assert trade_area["status"] == gm_plan.STATUS_SIGNAL_FOUND
    assert trade_area["watch_for"] == ""
    assert len(trade_area["items"]) == 1
    item = trade_area["items"][0]
    assert item["partner_team_name"] == "Team Foo"
    assert item["my_player"] == "Player A"
    assert item["their_player"] == "Player B"
    assert item["my_player_id"] == "my-1"
    assert item["their_player_id"] == "their-1"
    assert item["their_player_injury_display"] == ""
    assert item["rationale"] == "This fits your declared rebuild."
    assert item["trade_confidence_label"] == "Strong"
    assert "trade_ideas" in item["source"] or "trade_hub_engine" in item["source"]


def test_trade_focus_area_surfaces_receive_side_injury_display():
    """The data-contract fix: GM Plan's trade-opportunity items previously
    discarded player_id/injury data even though modules.trade_ideas already
    computes it on every idea's receive_assets — this is real signal, not an
    invented one (same modules.rankings.injury_display_label vocabulary
    modules.gm_targets already uses)."""

    ideas = [
        {
            "partner_team_name": "Team Foo",
            "my_player": "Player A",
            "their_player": "Injured Player B",
            "their_player_id": "their-2",
            "receive_assets": [
                {
                    "asset_type": "player",
                    "player_id": "their-2",
                    "status": "Injured Reserve",
                    "injury_status": "Torn ACL",
                }
            ],
        }
    ]
    plan = gm_plan.build_gm_plan(team_stance="", season_phase=gm_plan.PHASE_EARLY_SEASON, trade_ideas=ideas)
    trade_area = next(fa for fa in plan["focus_areas"] if fa["key"] == gm_plan.FOCUS_TRADE)
    item = trade_area["items"][0]
    assert item["their_player_id"] == "their-2"
    assert item["their_player_injury_display"] == "Torn ACL"


def test_trade_focus_area_carries_send_and_receive_assets_and_trade_gain():
    # The visual-identity fix: Trade Opportunities previously discarded the
    # SAME raw send_assets/receive_assets dicts Trade Hub's own cards and
    # Dashboard's Top Priority card already render player avatars from
    # (modules.compact_fantasy_assets) — reused verbatim here, not re-derived.
    ideas = [
        {
            "partner_team_name": "Epstein's List",
            "my_player": "Cade Otton",
            "their_player": "Tony Pollard",
            "trade_gain": 237,
            "send_assets": [
                {"asset_type": "player", "player_id": "my-1", "name": "Cade Otton", "position": "TE"}
            ],
            "receive_assets": [
                {"asset_type": "player", "player_id": "their-1", "name": "Tony Pollard", "position": "RB"}
            ],
        }
    ]
    plan = gm_plan.build_gm_plan(
        team_stance="rebuilding", season_phase=gm_plan.PHASE_EARLY_SEASON, trade_ideas=ideas
    )
    trade_area = next(fa for fa in plan["focus_areas"] if fa["key"] == gm_plan.FOCUS_TRADE)
    item = trade_area["items"][0]
    assert item["send_assets"][0]["name"] == "Cade Otton"
    assert item["receive_assets"][0]["name"] == "Tony Pollard"
    assert item["trade_gain"] == 237


def test_trade_focus_area_defaults_to_empty_assets_when_idea_has_none():
    ideas = [{"partner_team_name": "Team Foo"}]
    plan = gm_plan.build_gm_plan(team_stance="", season_phase=gm_plan.PHASE_EARLY_SEASON, trade_ideas=ideas)
    trade_area = next(fa for fa in plan["focus_areas"] if fa["key"] == gm_plan.FOCUS_TRADE)
    item = trade_area["items"][0]
    assert item["send_assets"] == []
    assert item["receive_assets"] == []
    assert item["trade_gain"] is None


def test_trade_focus_area_respects_max_trade_ideas_cap():
    ideas = [{"partner_team_name": f"Team {i}"} for i in range(10)]
    plan = gm_plan.build_gm_plan(
        team_stance="", season_phase=gm_plan.PHASE_EARLY_SEASON, trade_ideas=ideas, max_trade_ideas=2
    )
    trade_area = next(fa for fa in plan["focus_areas"] if fa["key"] == gm_plan.FOCUS_TRADE)
    assert len(trade_area["items"]) == 2


def test_trade_focus_area_ignores_non_mapping_entries():
    ideas = ["not-a-dict", {"partner_team_name": "Team Foo"}, 42]
    plan = gm_plan.build_gm_plan(team_stance="", season_phase=gm_plan.PHASE_EARLY_SEASON, trade_ideas=ideas)
    trade_area = next(fa for fa in plan["focus_areas"] if fa["key"] == gm_plan.FOCUS_TRADE)
    assert len(trade_area["items"]) == 1


def test_no_trade_ideas_produces_honest_no_signal_status_not_fabricated_advice():
    plan = gm_plan.build_gm_plan(team_stance="competing", season_phase=gm_plan.PHASE_PLAYOFF_PUSH, trade_ideas=[])
    trade_area = next(fa for fa in plan["focus_areas"] if fa["key"] == gm_plan.FOCUS_TRADE)
    assert trade_area["status"] == gm_plan.STATUS_NO_SIGNAL
    assert trade_area["items"] == []
    assert trade_area["watch_for"] == gm_plan.TRADE_NO_SIGNAL_WATCH_FOR


def test_standing_focus_area_surfaces_power_and_draft_capital_rank_with_ties():
    plan = gm_plan.build_gm_plan(
        team_stance="balanced",
        season_phase=gm_plan.PHASE_EARLY_SEASON,
        rankings_row=_rankings_row(),
        total_teams=12,
        record={"wins": 3, "losses": 1, "ties": 0},
    )
    standing = next(fa for fa in plan["focus_areas"] if fa["key"] == gm_plan.FOCUS_STANDING)
    assert standing["status"] == gm_plan.STATUS_SIGNAL_FOUND
    labels = {item["label"] for item in standing["items"]}
    assert "Roster Power" in labels
    assert "Draft Capital Rank" in labels
    assert "Record" in labels
    power_item = next(item for item in standing["items"] if item["label"] == "Roster Power")
    assert power_item["rank"] == 3
    assert power_item["total_teams"] == 12
    assert power_item["tied"] is False
    capital_item = next(item for item in standing["items"] if item["label"] == "Draft Capital Rank")
    assert capital_item["tied"] is True


def test_standing_focus_area_with_no_rankings_row_is_honest_no_signal():
    plan = gm_plan.build_gm_plan(team_stance="", season_phase=gm_plan.PHASE_EARLY_SEASON)
    standing = next(fa for fa in plan["focus_areas"] if fa["key"] == gm_plan.FOCUS_STANDING)
    assert standing["status"] == gm_plan.STATUS_NO_SIGNAL
    assert standing["items"] == []
    assert standing["watch_for"] == gm_plan.STANDING_NO_SIGNAL_WATCH_FOR


def test_standing_focus_area_surfaces_playoff_odds_when_available():
    # modules.playoff_simulator.build_league_playoff_odds_cached's own
    # `teams` row shape for the caller's roster — already-cached, so GM
    # Plan just reads it, never recomputes it.
    plan = gm_plan.build_gm_plan(
        team_stance="balanced",
        season_phase=gm_plan.PHASE_PLAYOFF_PUSH,
        rankings_row=_rankings_row(),
        total_teams=12,
        record={"wins": 8, "losses": 4, "ties": 0},
        playoff_odds={
            "roster_id": "1",
            "playoff_probability": 67.3,
            "median_seed": 4,
            "clinched": False,
            "eliminated": False,
        },
    )
    standing = next(fa for fa in plan["focus_areas"] if fa["key"] == gm_plan.FOCUS_STANDING)
    odds_item = next(item for item in standing["items"] if item["label"] == "Playoff Odds")
    assert odds_item["playoff_probability"] == 67.3
    assert odds_item["median_seed"] == 4
    assert odds_item["clinched"] is False
    assert odds_item["eliminated"] is False
    assert odds_item["source"] == "modules.playoff_simulator.build_league_playoff_odds_cached"


def test_standing_focus_area_omits_playoff_odds_when_not_ready_or_missing():
    # No fabricated fact when the simulation isn't ready yet for this
    # league (offseason / no playoff format / no rankings data) or the
    # caller's roster didn't resolve in it — same honest-degradation
    # contract as every other fact here.
    for not_ready in (None, {}, {"roster_id": "1", "playoff_probability": None}):
        plan = gm_plan.build_gm_plan(
            team_stance="",
            season_phase=gm_plan.PHASE_EARLY_SEASON,
            rankings_row=_rankings_row(),
            total_teams=12,
            playoff_odds=not_ready,
        )
        standing = next(fa for fa in plan["focus_areas"] if fa["key"] == gm_plan.FOCUS_STANDING)
        labels = {item["label"] for item in standing["items"]}
        assert "Playoff Odds" not in labels


def test_roster_focus_area_flags_bottom_third_ranks_as_relative_weak_spots():
    plan = gm_plan.build_gm_plan(
        team_stance="",
        season_phase=gm_plan.PHASE_EARLY_SEASON,
        rankings_row=_rankings_row(bench_rank=11, starter_rank=2),
        total_teams=12,
    )
    roster = next(fa for fa in plan["focus_areas"] if fa["key"] == gm_plan.FOCUS_ROSTER)
    assert roster["status"] == gm_plan.STATUS_SIGNAL_FOUND
    bench_item = next(item for item in roster["items"] if item["label"] == "Bench Depth")
    starter_item = next(item for item in roster["items"] if item["label"] == "Starter Strength")
    assert bench_item["relative_weak_spot"] is True
    assert starter_item["relative_weak_spot"] is False


def test_roster_focus_area_without_rankings_row_is_honest_no_signal():
    plan = gm_plan.build_gm_plan(team_stance="", season_phase=gm_plan.PHASE_EARLY_SEASON)
    roster = next(fa for fa in plan["focus_areas"] if fa["key"] == gm_plan.FOCUS_ROSTER)
    assert roster["status"] == gm_plan.STATUS_NO_SIGNAL
    assert roster["items"] == []
    assert roster["watch_for"] == gm_plan.ROSTER_NO_SIGNAL_WATCH_FOR


def test_roster_focus_area_flags_an_uncovered_starter_injury():
    # Connectivity-audit fix: shaped like a real
    # modules.trade_analyzer_fit.roster_injury_context (summarize_team_injuries)
    # return value — injury_need_positions is already restricted to
    # active/starting positions with no healthy bench cover, so its mere
    # presence is the signal.
    injury_context = {
        "injury_impact_flag": "Major Starter Absence",
        "injured_starters": 1,
        "injury_need_positions": {"te"},
        "top_injury_impact_summary": "My Player 7 (TE, KC) - Out, value 2000, impact 50",
        "key_injuries": ["My Player 7 (TE)"],
    }
    plan = gm_plan.build_gm_plan(
        team_stance="",
        season_phase=gm_plan.PHASE_EARLY_SEASON,
        rankings_row=_rankings_row(),
        total_teams=12,
        injury_context=injury_context,
    )
    roster = next(fa for fa in plan["focus_areas"] if fa["key"] == gm_plan.FOCUS_ROSTER)
    injury_item = next(item for item in roster["items"] if item["label"] == gm_plan.INJURY_EXPOSURE_LABEL)
    assert injury_item["health_flag"] == "Major Starter Absence"
    assert injury_item["injured_starters"] == 1
    assert injury_item["injury_need_positions"] == ["TE"]
    assert "My Player 7" in injury_item["summary"]
    assert injury_item["source"] == "modules.trade_analyzer_fit.roster_injury_context"


def test_roster_focus_area_injury_fact_carries_real_player_identity():
    # Same visual-identity fix as Trade Opportunities: the injury-exposure
    # fact previously named players only inside a prose `summary` sentence
    # with zero player identity for an avatar. summarize_team_injuries
    # already attaches player_id/name/position/team to every entry in
    # top_injury_impact_players — reused verbatim, capped to the positions
    # actually driving injury_need_positions.
    injury_context = {
        "injury_impact_flag": "Major Starter Absence",
        "injured_starters": 1,
        "injury_need_positions": {"te"},
        "top_injury_impact_summary": "My Player 7 (TE, KC) - Out, value 2000, impact 50",
        "key_injuries": ["My Player 7 (TE)"],
        "top_injury_impact_players": [
            {
                "player_id": "7",
                "name": "My Player 7",
                "position": "TE",
                "team": "KC",
                "injury_status": "Out",
                "player_tier": "Core",
            },
            {
                # A different position's injury not in injury_need_positions
                # must not be pulled in as a false "uncovered" player.
                "player_id": "9",
                "name": "Other Player",
                "position": "RB",
                "team": "KC",
                "injury_status": "Questionable",
            },
        ],
    }
    plan = gm_plan.build_gm_plan(
        team_stance="",
        season_phase=gm_plan.PHASE_EARLY_SEASON,
        rankings_row=_rankings_row(),
        total_teams=12,
        injury_context=injury_context,
    )
    roster = next(fa for fa in plan["focus_areas"] if fa["key"] == gm_plan.FOCUS_ROSTER)
    injury_item = next(item for item in roster["items"] if item["label"] == gm_plan.INJURY_EXPOSURE_LABEL)
    assert len(injury_item["injured_players"]) == 1
    player = injury_item["injured_players"][0]
    assert player["asset_type"] == "player"
    assert player["player_id"] == "7"
    assert player["name"] == "My Player 7"
    assert player["position"] == "TE"


def test_roster_focus_area_injury_fact_without_player_detail_has_empty_player_list():
    injury_context = {
        "injury_impact_flag": "Health Watch",
        "injured_starters": 1,
        "injury_need_positions": {"rb"},
    }
    plan = gm_plan.build_gm_plan(
        team_stance="",
        season_phase=gm_plan.PHASE_EARLY_SEASON,
        rankings_row=_rankings_row(),
        total_teams=12,
        injury_context=injury_context,
    )
    roster = next(fa for fa in plan["focus_areas"] if fa["key"] == gm_plan.FOCUS_ROSTER)
    injury_item = next(item for item in roster["items"] if item["label"] == gm_plan.INJURY_EXPOSURE_LABEL)
    assert injury_item["injured_players"] == []


def test_roster_focus_area_with_no_injury_need_positions_adds_no_injury_item():
    # A healthy roster (or one where every injury has healthy cover) must
    # never fabricate a risk flag.
    injury_context = {
        "injury_impact_flag": "Stable",
        "injured_starters": 0,
        "injury_need_positions": set(),
    }
    plan = gm_plan.build_gm_plan(
        team_stance="",
        season_phase=gm_plan.PHASE_EARLY_SEASON,
        rankings_row=_rankings_row(),
        total_teams=12,
        injury_context=injury_context,
    )
    roster = next(fa for fa in plan["focus_areas"] if fa["key"] == gm_plan.FOCUS_ROSTER)
    assert all(item["label"] != gm_plan.INJURY_EXPOSURE_LABEL for item in roster["items"])


def test_roster_focus_area_without_injury_context_adds_no_injury_item():
    plan = gm_plan.build_gm_plan(
        team_stance="",
        season_phase=gm_plan.PHASE_EARLY_SEASON,
        rankings_row=_rankings_row(),
        total_teams=12,
    )
    roster = next(fa for fa in plan["focus_areas"] if fa["key"] == gm_plan.FOCUS_ROSTER)
    assert all(item["label"] != gm_plan.INJURY_EXPOSURE_LABEL for item in roster["items"])


def test_build_gm_plan_never_touches_value_score_or_similar_valuation_fields():
    # Guard against scope creep: GM Plan's output must never carry a
    # value_score/dynasty_score/rebuild_score-shaped key anywhere.
    ideas = [{"partner_team_name": "Team Foo", "value_score": 999}]
    plan = gm_plan.build_gm_plan(
        team_stance="rebuilding",
        season_phase=gm_plan.PHASE_EARLY_SEASON,
        rankings_row=_rankings_row(),
        total_teams=12,
        trade_ideas=ideas,
    )

    def _walk(node):
        if isinstance(node, dict):
            for key, value in node.items():
                assert "value_score" not in str(key)
                assert "dynasty_score" not in str(key)
                _walk(value)
        elif isinstance(node, (list, tuple)):
            for value in node:
                _walk(value)

    _walk(plan)


def test_trade_focus_area_assets_from_real_trade_ideas_carry_player_name():
    # Regression: modules.trade_ideas._player_asset only sets `label` (no
    # `name`), and GM Plan passed those raw dicts through, so web/mobile
    # rendered the literal "Player" for every player row.
    from modules import trade_ideas

    mine = trade_ideas._player_asset(
        {"name": "Jaylen Wright", "player_id": "11", "position": "RB", "team": "MIA", "age": 23,
         "player_tier": "Elite", "value_score": 3293}
    )
    theirs = trade_ideas._player_asset(
        {"name": "Tetairoa McMillan", "player_id": "22", "position": "WR", "team": "NO", "age": 22,
         "value_score": 3529}
    )
    pick = trade_ideas._pick_asset({"label": "2027 Round 3", "season": "2027", "round": 3, "score": 100})
    assert "name" not in mine  # the raw shape this bug depends on
    ideas = [{"partner_team_name": "Team", "send_assets": [mine, pick], "receive_assets": [theirs]}]
    plan = gm_plan.build_gm_plan(team_stance="", season_phase=gm_plan.PHASE_EARLY_SEASON, trade_ideas=ideas)
    item = next(fa for fa in plan["focus_areas"] if fa["key"] == gm_plan.FOCUS_TRADE)["items"][0]
    assert item["send_assets"][0]["name"] == "Jaylen Wright"
    assert item["send_assets"][0]["tier"] == "Elite"
    assert item["receive_assets"][0]["name"] == "Tetairoa McMillan"
    assert item["send_assets"][1]["label"] == "2027 Round 3"


def test_a_finished_fantasy_season_is_its_own_phase_whatever_sleeper_still_says():
    assert gm_plan.derive_season_phase(17, 14, 11, "champion", season_over=True) == gm_plan.PHASE_SEASON_OVER
    assert gm_plan.derive_season_phase(17, 14, 11, "eliminated", season_over=True) == gm_plan.PHASE_SEASON_OVER
    assert gm_plan.derive_season_phase(17, 14, 11, "consolation", season_over=False) == gm_plan.PHASE_POST_DEADLINE
    assert gm_plan.derive_season_phase(17, 14, 11, "alive") == gm_plan.PHASE_PLAYOFF_PUSH  # the default is unchanged
    assert gm_plan.derive_season_phase(0, 14, 11, None, season_over=True) == gm_plan.PHASE_OFFSEASON_ADJACENT  # no live week: never "over"
    assert gm_plan.phase_label(gm_plan.PHASE_SEASON_OVER) == "Season Over" and gm_plan.PHASE_SEASON_OVER in gm_plan.SEASON_PHASES


def test_the_season_over_headline_is_honest_for_dynasty_and_redraft():
    dynasty = gm_plan._headline("competing", gm_plan.PHASE_SEASON_OVER)
    redraft = gm_plan._headline("competing", gm_plan.PHASE_SEASON_OVER, one_season=True)
    assert "look ahead to next season" in dynasty and "win-now" not in dynasty and "playoff" not in dynasty.lower()
    assert redraft == "Your fantasy season is over."
