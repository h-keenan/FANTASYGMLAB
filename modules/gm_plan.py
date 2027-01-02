"""GM Plan — a season-phase-aware roadmap layer (Decision Memory v1 follow-up).

Additive aggregation/framing only. This module invents no new valuation
math, loads no player data of its own, and never touches value_score,
composite scoring, or rankings. It takes ALREADY-COMPUTED outputs from the
app's existing engines and arranges them into a season-arc "GM Plan":

  - Season phase is derived from a real week number the caller already has
    (see `derive_season_phase`) — it does not fetch or infer a week itself.
  - Team Outlook (handshake item 7, modules.gm_plan_outlook) reads the shared
    league team profile (age cliffs, needs/surplus, picks, who to call) behind
    its own kill switch; it never rewrites value_score either.
  - Stance conditioning reads the user's declared Team Situation
    (modules.team_stance — Rebuilding/Competing/Balanced), the SAME
    user-facing declaration modules.trade_ideas.apply_team_stance_framing
    already uses for rationale text. This is deliberately NOT the older,
    separate "GM Stance" / team strategy system (modules.team_eval /
    modules.trade_hub_engine.apply_strategy_age_curve) that rewrites
    value_score via an age curve — GM Plan never reads or writes that.
  - Every recommendation item this module surfaces is copied straight off
    an already-built signal the caller passes in (a trade idea record from
    modules.trade_ideas / modules.trade_hub_engine, or a rank row from
    modules.league_rankings). When a category has no real signal, the
    focus area is marked `status="no_signal"` with a generic, honest
    "here's what to watch for" note — never fabricated per-team advice.
    Same discipline as modules.player_projections' honest-uncertainty
    statuses (never a fake number when the data isn't there).

Callers (e.g. services/mobile_api_service.py) are responsible for actually
fetching the inputs from the existing engines; this module is pure and has
no I/O, so it's cheap to unit test without a live league.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

from modules import gm_plan_outlook
from modules import playoff_bracket
from modules import team_stance as team_stance_module
from modules.compact_fantasy_assets import presentation_asset
from modules.rankings import injury_display_label

# --- Season phase detection -------------------------------------------------

PHASE_EARLY_SEASON = "early_season"
PHASE_TRADE_DEADLINE_APPROACH = "trade_deadline_approach"
PHASE_POST_DEADLINE = "post_deadline"
PHASE_PLAYOFF_PUSH = "playoff_push"
PHASE_SEASON_OVER = "season_over"
PHASE_OFFSEASON_ADJACENT = "offseason_adjacent"

SEASON_PHASES: tuple[str, ...] = (
    PHASE_EARLY_SEASON,
    PHASE_TRADE_DEADLINE_APPROACH,
    PHASE_POST_DEADLINE,
    PHASE_PLAYOFF_PUSH,
    PHASE_SEASON_OVER,
    PHASE_OFFSEASON_ADJACENT,
)

PHASE_LABELS: dict[str, str] = {
    PHASE_EARLY_SEASON: "Early Season",
    PHASE_TRADE_DEADLINE_APPROACH: "Trade Deadline Approaching",
    PHASE_POST_DEADLINE: "Past the Trade Deadline",
    PHASE_PLAYOFF_PUSH: "Playoff Push",
    PHASE_SEASON_OVER: "Season Over",
    PHASE_OFFSEASON_ADJACENT: "Offseason-Adjacent",
}

# Matches modules.league_recaps / modules.league_history's own
# `_safe_positive_int(settings.get("playoff_week_start"), 15)` default —
# reused here rather than invented, so GM Plan agrees with the rest of the
# app about when playoffs start absent an explicit league setting.
DEFAULT_PLAYOFF_WEEK_START = 15

# Matches modules.league_maturity.classify_league_maturity's own
# "playoff push" threshold (`games_per_team >= playoff_week_start - 3`).
PLAYOFF_PUSH_LOOKBACK_WEEKS = 3

# Weeks 1-3 read as "early season" — a simple, honest bucket boundary; not
# derived from any league setting because none exists for this.
EARLY_SEASON_WEEK_CEILING = 3

# Last realistic NFL/Sleeper regular-season-or-playoffs week. A week outside
# (0, MAX_LEAGUE_WEEK] reads as "no live week data" (offseason-adjacent)
# rather than a fabricated in-season phase.
MAX_LEAGUE_WEEK = 18


def _safe_week_int(value: Any) -> int:
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return 0
    return parsed


def derive_season_phase(
    current_week: Any,
    playoff_week_start: Any = None,
    trade_deadline_week: Any = None,
    bracket_status: Any = None,
    season_over: bool = False,
) -> str:
    """Season-arc phase; a roster the real playoff bracket has knocked out never reads as "Playoff Push"
    (``bracket_status`` is a ``modules.playoff_bracket`` status, None or "unknown" changes nothing). A finished fantasy season
    (``season_over``, from ``playoff_bracket.roster_standing``) is its own phase, whatever Sleeper's league status still says."""

    phase = _derive_season_phase(current_week, playoff_week_start, trade_deadline_week)
    if season_over and phase != PHASE_OFFSEASON_ADJACENT:
        return PHASE_SEASON_OVER
    if phase == PHASE_PLAYOFF_PUSH and playoff_bracket.is_out(bracket_status):
        return PHASE_POST_DEADLINE
    return phase


def _derive_season_phase(
    current_week: Any,
    playoff_week_start: Any = None,
    trade_deadline_week: Any = None,
) -> str:
    """Bucket a real week number into a coarse season-arc phase.

    `current_week` should be derived by the caller the same way
    modules.league_standings already does
    (`league_settings.get("leg") or league_settings.get("week")`) — this
    function does not fetch or infer a week on its own, only buckets one.

    `trade_deadline_week` is the league's real last trade week
    (modules.league_calendar.trade_deadline_week). When known, the deadline
    phase runs up to and including that week, and weeks after it read as
    PHASE_POST_DEADLINE (or PHASE_PLAYOFF_PUSH once playoffs are close).
    When unknown, the original week-only buckets apply.

    Returns one of PHASE_EARLY_SEASON, PHASE_TRADE_DEADLINE_APPROACH,
    PHASE_POST_DEADLINE, PHASE_PLAYOFF_PUSH, or PHASE_OFFSEASON_ADJACENT
    (the honest fallback
    when there's no usable week — before week 1, past a realistic season
    length, or simply missing).
    """

    week = _safe_week_int(current_week)
    if week <= 0 or week > MAX_LEAGUE_WEEK:
        return PHASE_OFFSEASON_ADJACENT

    pws = _safe_week_int(playoff_week_start)
    if pws <= 0:
        pws = DEFAULT_PLAYOFF_WEEK_START

    playoff_push_start = max(1, pws - PLAYOFF_PUSH_LOOKBACK_WEEKS)

    deadline = _safe_week_int(trade_deadline_week)
    if 0 < deadline < MAX_LEAGUE_WEEK:
        # The league's real deadline (Sleeper settings.trade_deadline — the
        # last week trades are allowed, see modules.league_calendar) drives
        # the deadline phase instead of the old hardcoded weeks 4-11.
        if week > deadline:
            return PHASE_PLAYOFF_PUSH if week >= playoff_push_start else PHASE_POST_DEADLINE
        if week <= EARLY_SEASON_WEEK_CEILING and deadline > EARLY_SEASON_WEEK_CEILING:
            return PHASE_EARLY_SEASON
        return PHASE_TRADE_DEADLINE_APPROACH

    # No deadline known (or none set): the original week-only buckets.
    if week >= playoff_push_start:
        return PHASE_PLAYOFF_PUSH
    if week <= EARLY_SEASON_WEEK_CEILING:
        return PHASE_EARLY_SEASON
    return PHASE_TRADE_DEADLINE_APPROACH


def phase_label(phase: str) -> str:
    return PHASE_LABELS.get(phase, PHASE_LABELS[PHASE_OFFSEASON_ADJACENT])


# --- Framing copy (fixed templates, conditioned on stance x phase) ---------
#
# These are generic framing sentences, not per-team advice — the actual
# "recommendations" are the real signal items assembled below. Keeping
# these as small composable clauses (phase clause + stance clause) instead
# of one string per (stance, phase) pair avoids a 16-entry copy matrix.

PHASE_HEADLINES: dict[str, str] = {
    PHASE_EARLY_SEASON: "Early season — the picture is still forming.",
    PHASE_TRADE_DEADLINE_APPROACH: "The trade market is most active right now.",
    PHASE_POST_DEADLINE: "The trade deadline has passed — lineups and waivers decide the rest of your season.",
    PHASE_PLAYOFF_PUSH: "Playoff push — decisions carry more weight from here.",
    PHASE_SEASON_OVER: "Your fantasy season is over.",
    PHASE_OFFSEASON_ADJACENT: "No live week detected — this reads as an offseason-adjacent plan.",
}

STANCE_PLAN_CLAUSES: dict[str, str] = {
    team_stance_module.STANCE_REBUILDING: (
        "Your declared rebuild means this plan leans toward youth and future draft capital."
    ),
    team_stance_module.STANCE_COMPETING: (
        "Your declared win-now stance means this plan leans toward immediate roster impact."
    ),
    team_stance_module.STANCE_BALANCED: (
        "Your declared balanced stance means this plan weighs both immediate value and future flexibility."
    ),
}
# One-season leagues (redraft): no youth, picks or future flexibility to trade toward, so the same stances talk about this season only.
ONE_SEASON_STANCE_PLAN_CLAUSES: dict[str, str] = {
    team_stance_module.STANCE_REBUILDING: (
        "Your declared rebuild means this plan leans toward selling players who will not help you this season."
    ),
    team_stance_module.STANCE_COMPETING: STANCE_PLAN_CLAUSES[team_stance_module.STANCE_COMPETING],
    team_stance_module.STANCE_BALANCED: (
        "Your declared balanced stance means this plan weighs this week's lineup and the rest of the season."
    ),
}
NO_STANCE_PLAN_CLAUSE = (
    "Declare a Team Situation stance (Rebuilding, Competing, or Balanced) to sharpen this plan."
)

TRADE_STANCE_EMPHASIS: dict[str, str] = {
    team_stance_module.STANCE_REBUILDING: "Prioritize offers that add youth and future draft capital.",
    team_stance_module.STANCE_COMPETING: "Prioritize offers that upgrade immediate starting production.",
    team_stance_module.STANCE_BALANCED: "Weigh offers on both immediate impact and future flexibility.",
}
ONE_SEASON_TRADE_STANCE_EMPHASIS: dict[str, str] = {
    team_stance_module.STANCE_REBUILDING: "Prioritize offers that sell players who will not help you this season.",
    team_stance_module.STANCE_COMPETING: TRADE_STANCE_EMPHASIS[team_stance_module.STANCE_COMPETING],
    team_stance_module.STANCE_BALANCED: "Weigh offers on both this week's lineup and the rest of the season.",
}
NO_TRADE_STANCE_EMPHASIS = "Declare a Team Situation stance to sharpen how these are framed."

TRADE_NO_SIGNAL_WATCH_FOR = (
    "No specific trade opportunities surfaced this week — here's what to watch for: a "
    "partner with surplus at one of your weaker spots, or a market shift once waivers "
    "process or injury news lands."
)

# Shown in place of trade ideas once the league's trade deadline has passed
# (modules.league_calendar.trade_deadline_passed) — GM Plan stops pushing
# in-season trades rather than listing ideas that can't be executed.
TRADE_DEADLINE_PASSED_WATCH_FOR = "Trade deadline has passed; trades reopen after the season."

STANDING_NO_SIGNAL_WATCH_FOR = "No power rank data is available for this league yet."

# Framing line of the Team Outlook area (handshake item 7).
OUTLOOK_FRAMING = "Your ages, needs, picks and the league's trade partners, read together."
ONE_SEASON_OUTLOOK_FRAMING = "Your needs, byes and the league's trade partners, read together."

ROSTER_NO_SIGNAL_WATCH_FOR = "No roster construction ranking is available for this league yet."

# Label for the injury-exposure fact in Roster Construction — a dedicated
# constant (rather than an inline literal) so the mobile item-discrimination
# contract (see GmPlanInjuryItem on the client) has one canonical string to
# point back to.
INJURY_EXPOSURE_LABEL = "Injury Exposure"


SEASON_OVER_LOOK_AHEAD = "Your fantasy season is over. Use this time to look ahead to next season."


def _headline(stance: str, phase: str, one_season: bool = False) -> str:
    if phase == PHASE_SEASON_OVER:  # nothing left to win: no "win-now" or "this week's lineup" clause
        return PHASE_HEADLINES[PHASE_SEASON_OVER] if one_season else SEASON_OVER_LOOK_AHEAD
    phase_text = PHASE_HEADLINES.get(phase, PHASE_HEADLINES[PHASE_OFFSEASON_ADJACENT])
    stance_text = (ONE_SEASON_STANCE_PLAN_CLAUSES if one_season else STANCE_PLAN_CLAUSES).get(stance, NO_STANCE_PLAN_CLAUSE)
    return f"{phase_text} {stance_text}"


# --- Focus areas -------------------------------------------------------------

FOCUS_STANDING = "standing"
FOCUS_TRADE = "trade_opportunities"
FOCUS_ROSTER = "roster_construction"

STATUS_SIGNAL_FOUND = "signal_found"
STATUS_NO_SIGNAL = "no_signal"

# (rank field, tie field, display label) on a modules.league_rankings row —
# see build_league_rankings_frame / add_league_detail_ranks / PR #799's
# modules.rank_tie_metadata.add_rank_tie_metadata for exactly these fields.
ROSTER_RANK_FIELDS: tuple[tuple[str, str, str], ...] = (
    ("starter_rank", "starter_rank_tied", "Starter Strength"),
    ("bench_rank", "bench_rank_tied", "Bench Depth"),
    ("age_rank", "age_rank_tied", "Roster Age"),
)


def _rank_fact(
    rankings_row: Mapping[str, Any] | None,
    rank_key: str,
    tie_key: str,
    total_teams: int | None,
    label: str,
) -> dict[str, Any] | None:
    if not rankings_row:
        return None
    rank = rankings_row.get(rank_key)
    if rank is None:
        return None
    try:
        rank_int = int(rank)
    except (TypeError, ValueError):
        return None
    return {
        "label": label,
        "rank": rank_int,
        "total_teams": int(total_teams) if total_teams else None,
        "tied": bool(rankings_row.get(tie_key)),
    }


def _playoff_odds_fact(playoff_odds: Mapping[str, Any] | None) -> dict[str, Any] | None:
    """Turn one team's row from
    modules.playoff_simulator.build_league_playoff_odds_cached's `teams`
    list into a "Where You Stand" fact.

    `playoff_odds` is expected to be exactly that already-computed row
    (same dict the standalone Playoff Odds screen renders) looked up for
    the caller's own roster_id, or None when the simulation isn't ready
    yet for this league (offseason / no playoff format configured / no
    rankings data — see that function's `reason` contract) or the caller's
    roster didn't resolve in it. Either way this returns None rather than
    a fabricated fact, same honest-degradation discipline as every other
    fact in this module.
    """

    if not playoff_odds:
        return None
    probability = playoff_odds.get("playoff_probability")
    if probability is None:
        return None
    return {
        "label": "Playoff Odds",
        "playoff_probability": probability,
        "median_seed": playoff_odds.get("median_seed"),
        "clinched": bool(playoff_odds.get("clinched")),
        "eliminated": bool(playoff_odds.get("eliminated")),
        "source": "modules.playoff_simulator.build_league_playoff_odds_cached",
    }


def _standing_focus_area(
    rankings_row: Mapping[str, Any] | None,
    total_teams: int | None,
    record: Mapping[str, Any] | None,
    playoff_odds: Mapping[str, Any] | None = None,
    one_season: bool = False,
) -> dict[str, Any]:
    items: list[dict[str, Any]] = []

    power_fact = _rank_fact(rankings_row, "power_rank", "power_rank_tied", total_teams, "Roster Power")
    if power_fact:
        power_fact["source"] = "modules.league_rankings.build_league_rankings_frame"
        items.append(power_fact)

    capital_fact = None if one_season else _rank_fact(
        rankings_row, "draft_capital_rank", "draft_capital_rank_tied", total_teams, "Draft Capital Rank"
    )
    if capital_fact:
        capital_fact["source"] = "modules.league_rankings.build_draft_capital_summary"
        items.append(capital_fact)

    odds_fact = _playoff_odds_fact(playoff_odds)
    if odds_fact:
        items.append(odds_fact)

    if record:
        wins = record.get("wins")
        losses = record.get("losses")
        if wins is not None or losses is not None:
            items.append(
                {
                    "label": "Record",
                    "wins": wins,
                    "losses": losses,
                    "ties": record.get("ties"),
                    "source": "sleeper roster settings",
                }
            )

    status = STATUS_SIGNAL_FOUND if items else STATUS_NO_SIGNAL
    return {
        "key": FOCUS_STANDING,
        "title": "Where You Stand",
        "status": status,
        "items": items,
        "watch_for": "" if items else STANDING_NO_SIGNAL_WATCH_FOR,
    }


def _trade_focus_area(
    stance: str,
    trade_ideas: Sequence[Mapping[str, Any]],
    max_ideas: int,
    trade_deadline_passed: bool = False,
    one_season: bool = False,
) -> dict[str, Any]:
    emphasis = TRADE_STANCE_EMPHASIS if not one_season else ONE_SEASON_TRADE_STANCE_EMPHASIS
    if trade_deadline_passed:
        return {
            "key": FOCUS_TRADE,
            "title": "Trade Opportunities",
            "framing": emphasis.get(stance, NO_TRADE_STANCE_EMPHASIS),
            "status": STATUS_NO_SIGNAL,
            "items": [],
            "watch_for": TRADE_DEADLINE_PASSED_WATCH_FOR,
            "trade_deadline_passed": True,
        }
    items: list[dict[str, Any]] = []
    for idea in list(trade_ideas)[: max(0, max_ideas)]:
        if not isinstance(idea, Mapping):
            continue
        # The receive-side ("their_player") asset dict — modules.trade_ideas'
        # _player_asset already carries real status/injury_status on every
        # idea it builds; GM Plan previously discarded it here, leaving this
        # item type with zero player identity/injury signal (the gap flagged
        # by the injury-awareness audit). Reuse that same asset dict rather
        # than re-deriving anything.
        receive_assets = [
            asset for asset in (idea.get("receive_assets") or []) if isinstance(asset, Mapping)
        ]
        send_assets = [
            asset for asset in (idea.get("send_assets") or []) if isinstance(asset, Mapping)
        ]
        their_player_asset = next(
            (asset for asset in receive_assets if asset.get("asset_type") == "player"), None
        )
        # modules.rankings.injury_display_label() is the app's one injury
        # vocabulary (same helper modules.gm_targets uses for its own
        # `injury_display` field) — "" means healthy/no data, never fabricated.
        their_player_injury_display = (
            injury_display_label(
                their_player_asset.get("status"), their_player_asset.get("injury_status")
            )
            if their_player_asset
            else ""
        )
        items.append(
            {
                "partner_team_name": idea.get("partner_team_name") or "",
                "my_player": idea.get("my_player") or "",
                "their_player": idea.get("their_player") or "",
                "my_player_id": str(idea.get("my_player_id") or ""),
                "their_player_id": str(idea.get("their_player_id") or ""),
                "their_player_injury_display": their_player_injury_display,
                "rationale": idea.get("rationale") or "",
                "trade_confidence_label": idea.get("trade_confidence_label") or "",
                "priority": idea.get("priority"),
                # Same raw asset dicts Trade Hub's own cards and Dashboard's
                # Top Priority card already render via
                # modules.compact_fantasy_assets (give/get player identity —
                # photo, tier, position) — reused here rather than
                # re-derived, so this page's Trade Opportunities list stops
                # being pure reasoning text with zero player identity.
                # Raw trade-idea assets carry the display name under `label`
                # only (no `name`), so the clients rendered the literal
                # "Player" fallback. presentation_asset is the same
                # normalizer Trade Hub's cards use (name/tier/projected_range).
                "send_assets": [presentation_asset(asset) for asset in send_assets],
                "receive_assets": [presentation_asset(asset) for asset in receive_assets],
                "trade_gain": idea.get("trade_gain"),
                "source": "modules.trade_ideas / modules.trade_hub_engine.generate_trade_idea_records_cached",
            }
        )

    status = STATUS_SIGNAL_FOUND if items else STATUS_NO_SIGNAL
    return {
        "key": FOCUS_TRADE,
        "title": "Trade Opportunities",
        "framing": emphasis.get(stance, NO_TRADE_STANCE_EMPHASIS),
        "status": status,
        "items": items,
        "watch_for": "" if items else TRADE_NO_SIGNAL_WATCH_FOR,
    }


def _injury_exposure_fact(injury_context: Mapping[str, Any] | None) -> dict[str, Any] | None:
    """The injury-awareness-audit fix's one new fact: a significant injury at
    an active/starting roster spot with no healthy bench cover.

    `injury_context` is expected to be the already-computed output of
    modules.trade_analyzer_fit.roster_injury_context (a thin wrapper over
    modules.rankings.summarize_team_injuries) — the SAME call
    get_league_dashboard and get_league_waivers already make for this same
    roster. `injury_need_positions` there is already restricted to active
    weekly players (starters, or bench players with a real weekly role)
    whose injury leaves that position with no healthy cover, so its mere
    non-emptiness IS the "roadmap-relevant" bar — no new threshold is
    invented here. Returns None (no fact, never a fabricated "all clear")
    when there's nothing uncovered.
    """

    if not injury_context:
        return None
    need_positions = sorted(
        str(position).strip().upper()
        for position in (injury_context.get("injury_need_positions") or ())
        if str(position).strip()
    )
    if not need_positions:
        return None

    try:
        injured_starters = int(injury_context.get("injured_starters") or 0)
    except (TypeError, ValueError):
        injured_starters = 0

    health_flag = str(
        injury_context.get("injury_impact_flag") or injury_context.get("health_flag") or ""
    ).strip()
    summary = str(
        injury_context.get("top_injury_impact_summary")
        or ", ".join(
            str(entry).strip() for entry in (injury_context.get("key_injuries") or []) if str(entry).strip()
        )
    ).strip()

    # modules.rankings.summarize_team_injuries already attaches real player
    # identity (player_id/name/position/team/injury_status) to every entry
    # in top_injury_impact_players — the same list `summary` above is text-
    # rendered from. Reused verbatim (capped to the players actually driving
    # the uncovered-position bar above) so this fact can show real player
    # photos instead of only naming players inside a prose sentence.
    need_position_set = set(need_positions)
    injured_players: list[dict[str, Any]] = []
    for player in injury_context.get("top_injury_impact_players") or ():
        if not isinstance(player, Mapping):
            continue
        player_id = str(player.get("player_id") or "").strip()
        name = str(player.get("name") or "").strip()
        if not player_id or not name:
            continue
        position = str(player.get("position") or "").strip().upper()
        if need_position_set and position not in need_position_set:
            continue
        injured_players.append(
            {
                "asset_type": "player",
                "player_id": player_id,
                "name": name,
                "position": position,
                "team": str(player.get("team") or "").strip().upper(),
                "injury_status": str(player.get("injury_status") or "").strip(),
                "player_tier": str(player.get("player_tier") or "").strip(),
            }
        )
        if len(injured_players) >= 3:
            break

    return {
        "label": INJURY_EXPOSURE_LABEL,
        "health_flag": health_flag,
        "injured_starters": injured_starters,
        "injury_need_positions": need_positions,
        "injured_players": injured_players,
        "summary": summary,
        "source": "modules.trade_analyzer_fit.roster_injury_context",
    }


def _roster_focus_area(
    rankings_row: Mapping[str, Any] | None,
    total_teams: int | None,
    injury_context: Mapping[str, Any] | None = None,
    one_season: bool = False,
) -> dict[str, Any]:
    items: list[dict[str, Any]] = []
    if rankings_row and total_teams:
        for rank_key, tie_key, label in ROSTER_RANK_FIELDS:
            if one_season and rank_key == "age_rank":
                continue  # roster age is a franchise-building number, not a weekly one
            fact = _rank_fact(rankings_row, rank_key, tie_key, total_teams, label)
            if not fact:
                continue
            fact["source"] = "modules.league_rankings.add_league_detail_ranks"
            # Bottom third of the league on this axis reads as a relative
            # weak spot — a plain arithmetic bucketing of a real rank, not
            # an invented judgment.
            fact["relative_weak_spot"] = fact["rank"] > max(1, (2 * int(total_teams)) // 3)
            items.append(fact)

    injury_fact = _injury_exposure_fact(injury_context)
    if injury_fact:
        items.append(injury_fact)

    status = STATUS_SIGNAL_FOUND if items else STATUS_NO_SIGNAL
    return {
        "key": FOCUS_ROSTER,
        "title": "Roster Construction",
        "status": status,
        "items": items,
        "watch_for": "" if items else ROSTER_NO_SIGNAL_WATCH_FOR,
    }


def build_gm_plan(
    *,
    team_stance: str = "",
    season_phase: str,
    rankings_row: Mapping[str, Any] | None = None,
    total_teams: int | None = None,
    record: Mapping[str, Any] | None = None,
    trade_ideas: Sequence[Mapping[str, Any]] | None = None,
    max_trade_ideas: int = 3,
    playoff_odds: Mapping[str, Any] | None = None,
    injury_context: Mapping[str, Any] | None = None,
    trade_deadline_passed: bool = False,
    outlook_items: Sequence[Mapping[str, Any]] | None = None,
    one_season: bool = False,
) -> dict[str, Any]:
    """Assemble a GM Plan from already-computed signals.

    Pure aggregation/framing: no I/O, no new scoring. `rankings_row` is
    expected to be one row (as a mapping) from
    modules.league_rankings.build_league_rankings_frame /
    build_league_rankings_frame_cached (already includes PR #799's tie
    metadata columns); `trade_ideas` is expected to be the (already
    Team-Situation-framed) output of
    modules.trade_hub_engine.generate_trade_idea_records_cached or
    modules.trade_ideas.build_trade_ideas. `playoff_odds` is expected to be
    the caller's own roster_id's row from
    modules.playoff_simulator.build_league_playoff_odds_cached's `teams`
    list (or None when that simulation isn't ready yet for this league).
    `injury_context` is expected to be the already-computed output of
    modules.trade_analyzer_fit.roster_injury_context for the caller's own
    roster — the same roster-awareness signal get_league_dashboard and
    get_league_waivers already surface elsewhere; GM Plan previously built
    its roadmap with no awareness of it at all (connectivity-audit finding).
    `trade_deadline_passed` (modules.league_calendar.trade_deadline_passed)
    replaces the Trade Opportunities items with a "deadline has passed"
    state, so the plan stops pushing trades that can't be made in season.
    `outlook_items` (modules.gm_plan_outlook.build_outlook, handshake item 7)
    add a "Team Outlook" focus area read from the shared team profile; None or
    empty (or the kill switch off) leaves the plan exactly as before.
    `one_season` (the league is redraft: ``not league_format_context.lead_with_franchise_construction``)
    drops the youth / draft-capital / roster-age framing; False leaves every line exactly as before.
    """

    stance = team_stance_module.normalize_stance(team_stance)
    phase = season_phase if season_phase in SEASON_PHASES else PHASE_OFFSEASON_ADJACENT

    focus_areas = [
        _standing_focus_area(rankings_row, total_teams, record, playoff_odds, one_season=one_season),
        _trade_focus_area(
            stance, trade_ideas or [], max_trade_ideas, trade_deadline_passed=trade_deadline_passed,
            one_season=one_season,
        ),
        _roster_focus_area(rankings_row, total_teams, injury_context, one_season=one_season),
    ]
    if outlook_items and gm_plan_outlook.enabled():
        focus_areas.append(
            {
                "key": gm_plan_outlook.FOCUS_OUTLOOK,
                "title": gm_plan_outlook.OUTLOOK_TITLE,
                "framing": ONE_SEASON_OUTLOOK_FRAMING if one_season else OUTLOOK_FRAMING,
                "status": STATUS_SIGNAL_FOUND,
                "items": [dict(item) for item in outlook_items],
                "watch_for": "",
            }
        )

    return {
        "season_phase": phase,
        "season_phase_label": phase_label(phase),
        "team_stance": stance,
        "team_stance_label": team_stance_module.STANCE_LABELS.get(stance, ""),
        "headline": _headline(stance, phase, one_season),
        "focus_areas": focus_areas,
    }
