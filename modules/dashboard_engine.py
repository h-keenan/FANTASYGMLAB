"""Stateless "Next Move" briefing tiles for a single roster.

This is a from-scratch, session-independent sibling to the web app's
render_home_dashboard (app.py) — it calls the exact same underlying engines
(modules.team_eval, modules.trade_analyzer_fit, modules.injury_ui,
modules.waivers_logic, modules.sleeper) so the mobile app's "Next Move" briefing
agrees with the web app's Dashboard, without importing from app.py (modules/
never imports app.py — app.py imports modules/). `select_need_headline` is
imported from modules.roster_needs, the single source of truth this module
and app.py's `team_need_display` both call — pure presentation selection
over an already-computed TeamNeedsAssessment.

Composition (organize_dashboard_items -> compose_daily_gm_briefing) reuses
modules.dashboard_workflow and modules.daily_gm_briefing exactly as the web
app does — those two modules were already pure and session-independent.

`build_trade_tile`'s Top Trade Opportunity is composed the same way app.py
builds its own `trade_item`: every reason/label/verdict piece is a real
modules/ function app.py itself calls (modules.trade_hub_presentation.trade_target_reason
et al., modules.trade_analyzer_fit.trade_value_verdict,
modules.canonical_recommendation_narrative.build_trade_narrative) — app.py's
`_trade_target_reason` etc. are themselves just thin aliases to these same
functions (see app.py lines ~1658-1683), so nothing here is a duplicate or a
port. The one simplification: `route_player_id` links to the headline idea's
own first "receive" asset rather than replicating app.py's separate
`franchise_trade_summary` buy-low derivation across the full idea list —
equally correct for a single headline idea, and much simpler. Tile ordering
(roster pressure, trade, waiver, need, injury) matches app.py's default
dashboard-phase branch; the startup/playoff/early-season phase variants
aren't replicated here.
"""

from __future__ import annotations

import os
from functools import partial
from typing import Any, Mapping

import pandas as pd

from modules import (
    canonical_recommendation_narrative,
    daily_gm_briefing,
    dashboard_workflow,
    injury_ui,
    league_rankings,
    league_settings_check,
    league_value_settings,
    news as news_cache,
    news_intelligence,
    rankings,
    record_signal,
    redis_cache,
    swr_cache,
    sleeper,
    sleeper_leagues,
    team_stance,
    trade_hub_presentation,
    trade_hub_engine,
)
from modules.canonical_recommendation_narrative import build_waiver_narrative, complete_sentence_text
from modules import bye_cover, derived_cache, league_calendar, model_status, roster_ownership, roster_value_model
from modules.compact_fantasy_assets import compact_package
from modules.league_value_settings import DEFAULT_LEAGUE_VALUE_SETTINGS
from modules.league_display import _format_score
from modules.player_cards import recommendation_reason_text
from modules.rankings import injury_display_label, injury_level
from modules.player_state_authority import NFL_NON_ACTIONABLE_STATUSES
from modules.roster_needs import NEED_TIER_LABELS, TeamNeedsAssessment, select_need_headline, team_need_headline
from modules.team_eval import refine_team_directions, suggest_optimal_lineup
from modules.trade_analyzer_fit import (
    build_team_needs_assessment,
    get_needed_positions,
    roster_injury_context,
    trade_value_verdict,
)
from modules.waivers_logic import select_top_waiver_opportunity, waiver_recommendation


def _text(value: object, default: str = "") -> str:
    if value is None:
        return default
    text = str(value).strip()
    return text if text else default


def build_roster_pressure_tile(
    *,
    league_id: str,
    roster_id: str,
    roster_df: pd.DataFrame,
    league_settings: Mapping[str, Any] | None,
) -> dict[str, Any]:
    """Roster size vs. league limit — mirrors app.py's roster_limit_status
    slot-counting formula exactly, without its much larger drop/trade/keep
    candidate-building tail (not needed for a single summary tile).

    Uses the same cross-worker-shared Sleeper read wrappers
    build_league_summary itself uses (see that function's module-level
    comment) rather than calling modules.sleeper directly: this tile is
    reached from build_league_summary's own compose_next_move_briefing
    call, so a plain `sleeper.get_league`/`get_rosters` call here would
    have been served from the SAME process's now-warm local lru_cache on
    the request that populated it, but come back stone cold (and pay a
    real duplicate Sleeper round trip) on a request that instead warmed
    only the Redis-shared cache via the wrappers above — exactly the kind
    of local/Redis split that made this function's own direct calls look
    "already cached" in-process while still being a real cross-worker gap.
    """

    league = _get_league_for_league_summary(league_id) or {}
    settings = league.get("settings") if isinstance(league.get("settings"), dict) else {}
    positions = tuple(str(pos or "").upper() for pos in (league.get("roster_positions") or []))
    bench_positions = {"BN", "BE", "BENCH"}

    starter_slots = len([pos for pos in positions if pos and pos not in {"IR", "TAXI", *bench_positions}])
    bench_slots = sum(1 for pos in positions if pos in bench_positions)
    taxi_slots = max(sum(1 for pos in positions if pos == "TAXI"), int(settings.get("taxi_slots") or 0))
    ir_slots = max(sum(1 for pos in positions if pos == "IR"), int(settings.get("reserve_slots") or 0))
    max_roster_size = starter_slots + bench_slots
    if max_roster_size <= 0:
        resolved_settings = dict(DEFAULT_LEAGUE_VALUE_SETTINGS)
        resolved_settings.update(league_settings or {})
        starter_slots = int(resolved_settings.get("starter_count") or 9)
        bench_slots = int(resolved_settings.get("bench_count") or 0)
        taxi_slots = int(resolved_settings.get("taxi_count") or 0)
        ir_slots = int(resolved_settings.get("ir_count") or 0)
        max_roster_size = starter_slots + bench_slots

    roster_payload = next(
        (
            r
            for r in (_get_rosters_for_league_summary(league_id) or [])
            if str(r.get("roster_id")) == str(roster_id)
        ),
        {},
    )
    live_player_ids = {str(pid) for pid in (roster_payload.get("players") or []) if pid is not None}
    taxi_ids = {str(pid) for pid in (roster_payload.get("taxi") or []) if pid is not None}
    reserve_ids = {str(pid) for pid in (roster_payload.get("reserve") or []) if pid is not None}
    total_rostered = len(live_player_ids) or len(roster_df)
    taxi_count = len(live_player_ids & taxi_ids)
    reserve_count = len(live_player_ids & reserve_ids)
    exempt = min(taxi_count, taxi_slots) + min(reserve_count, ir_slots)
    active_roster_size = max(0, total_rostered - exempt)
    over_by = max(0, active_roster_size - max_roster_size)

    return {
        "label": "Roster Pressure",
        "value": f"{over_by} Over" if over_by > 0 else "Within Limit",
        "note": (
            f"{active_roster_size} active vs {max_roster_size} limit"
            if max_roster_size
            else "Sleeper roster limit unavailable."
        ),
        "tone": "risk" if over_by > 0 else "draft",
        "route_key": "my_team",
        "over_limit": over_by > 0,
    }


def build_injury_tile(injury_display_context: Mapping[str, Any]) -> dict[str, Any]:
    alert = injury_ui.my_team_injury_alert(injury_display_context)
    return {
        "label": "Injury Alert",
        "value": alert.get("value"),
        "note": alert.get("note"),
        "tone": "risk",
        "route_key": "my_team",
        "route_player_id": alert.get("route_player_id") or "",
        "route_player_name": alert.get("route_player_name") or "",
        "route_player_position": alert.get("route_player_position") or "",
        "route_player_team": alert.get("route_player_team") or "",
        "route_player_tier": alert.get("route_player_tier") or "",
        "route_player_score": alert.get("route_player_score"),
        "route_player_injury_status": alert.get("route_player_injury_status") or "",
        "mentioned_players": alert.get("mentioned_players") or [],
    }


def build_waiver_tile(
    top_waiver: pd.Series,
    *,
    league_id: str,
    roster_id: str,
    score_field: str,
) -> dict[str, Any] | None:
    if top_waiver is None or getattr(top_waiver, "empty", True):
        return None
    action, _tone, _confidence, why = waiver_recommendation(
        top_waiver, int(top_waiver.get("position_rank") or 99) or 99
    )
    waiver_note = _text(
        top_waiver.get("injury_replacement_note"),
        why or _text(top_waiver.get("opportunity_label"), "Open Waivers for the best live add."),
    )
    narrative = build_waiver_narrative(
        top_waiver,
        action=action,
        reason=waiver_note,
        league_id=league_id,
        roster_id=roster_id,
        valuation_lens=score_field,
        source_surface="dashboard",
    )
    return {
        "label": "Top Waiver Opportunity",
        "value": _text(top_waiver.get("name"), "Open Waivers"),
        "note": complete_sentence_text(narrative.reason, 150) if narrative else waiver_note,
        "tone": "waiver",
        "route_key": "waivers",
        "route_player_id": _text(top_waiver.get("player_id")),
        # Same row already backing every other field on this tile — not a
        # second valuation source.
        "route_player_name": _text(top_waiver.get("name")),
        "route_player_position": _text(top_waiver.get("position")),
        "route_player_team": _text(top_waiver.get("team")),
        "route_player_tier": _text(top_waiver.get("player_tier")),
        "route_player_score": top_waiver.get(score_field),
        "route_player_injury_status": _text(top_waiver.get("injury_status")),
        "recommendation_narrative": narrative.to_dict() if narrative else None,
        "recommendation_id": narrative.recommendation_id if narrative else "",
    }


def build_value_trend_tile(roster_df: pd.DataFrame, score_field: str) -> dict[str, Any] | None:
    """The single highest-value roster asset whose usage is trending down
    enough to narrate — the exact same gated read Live Draft/Player Compare
    already surface per player (``rankings.recency_trend_display``, see its
    docstring for the confidence/sample-size gate), just picking the one
    roster player it is most worth flagging at a glance instead of narrating
    whichever player a user already has open. No new valuation: the
    ``recency_trend``/``recency_confidence`` columns this reads are already
    on the same valued ``roster_df`` every other tile here reads from.

    Returns ``None`` when no roster player clears the display gate with a
    downward read — never fabricates a decline that isn't there.
    """

    if roster_df is None or roster_df.empty or score_field not in roster_df.columns:
        return None
    ordered = roster_df.sort_values(score_field, ascending=False)
    for _, row in ordered.iterrows():
        trend = rankings.recency_trend_display(row)
        if not trend or trend.get("direction") != "down":
            continue
        name = _text(row.get("name"), "A roster player")
        magnitude = trend.get("magnitude_pct")
        confidence_label = _text(trend.get("confidence_label"))
        note = (
            f"Usage down {magnitude}%"
            + (f" ({confidence_label})" if confidence_label else "")
            + " vs its earlier-season baseline."
            if magnitude is not None
            else "Usage trending down vs its earlier-season baseline."
        )
        return {
            "label": "Value Trend",
            "value": f"{name} trending down",
            "note": note,
            "tone": "risk",
            "route_key": "my_team",
            "route_player_id": _text(row.get("player_id")),
            "route_player_name": name,
            "route_player_position": _text(row.get("position")),
            "route_player_team": _text(row.get("team")),
            "route_player_tier": _text(row.get("player_tier")),
            "route_player_score": row.get(score_field),
            "route_player_injury_status": _text(row.get("injury_status")),
        }
    return None


# coridian_, 2026-10-18: "you might need to change your decision-making
# going through the rest of the season" — a team-level nudge when a user's
# own declared Team Situation stance meaningfully disagrees with the real,
# record-aware auto-computed posture modules.team_eval._classify_team_
# strategy already produces. Only the genuinely conflicting pairs are
# flagged — declared "competing" vs. auto "fringe_contender"/"retool" is
# close enough to not be worth a popup; this is for real divergence.
_STRATEGY_CHECK_CONFLICTS: dict[str, frozenset[str]] = {
    team_stance.STANCE_COMPETING: frozenset({"rebuild", "tank"}),
    team_stance.STANCE_REBUILDING: frozenset({"contender"}),
}

# Never flag this off a single early-season result — same noisy-sample-size
# reasoning modules.record_signal's own weight floor already applies to the
# auto-strategy math itself. "It's been six games" is coridian_'s own
# example phrasing, and six real results is also naturally at or past the
# halfway point of a normal dynasty regular season.
STRATEGY_CHECK_MIN_GAMES_PLAYED = 6
# Past this point in the season there's little left to meaningfully pivot
# on — stop nagging once the regular season is basically over.
STRATEGY_CHECK_MAX_SEASON_PROGRESS = 0.92


def build_strategy_check_tile(
    *,
    declared_team_stance: str,
    auto_strategy: str,
    auto_strategy_label: str,
    roster_record: Mapping[str, Any] | None,
    season_progress: float | None,
) -> dict[str, Any] | None:
    """A real season-record-vs-declared-stance mismatch tile, or None when
    there isn't one worth surfacing. Never fires without a declared stance
    (nothing to compare against), without enough real games played, or
    once the season's basically over — see the module-level constants
    above for the exact gates.
    """

    stance = str(declared_team_stance or "").strip().lower()
    conflicting_strategies = _STRATEGY_CHECK_CONFLICTS.get(stance)
    if not conflicting_strategies or str(auto_strategy or "") not in conflicting_strategies:
        return None
    if not isinstance(roster_record, Mapping):
        return None
    wins = record_signal.safe_int(roster_record.get("wins"), 0)
    losses = record_signal.safe_int(roster_record.get("losses"), 0)
    ties = record_signal.safe_int(roster_record.get("ties"), 0)
    games_played = wins + losses + ties
    if games_played < STRATEGY_CHECK_MIN_GAMES_PLAYED:
        return None
    progress = season_progress if season_progress is not None else 0.0
    if progress >= STRATEGY_CHECK_MAX_SEASON_PROGRESS:
        return None

    declared_label = team_stance.STANCE_LABELS.get(stance, stance.title())
    auto_label = _text(auto_strategy_label) or str(auto_strategy or "").replace("_", " ").title()
    record_text = f"{wins}-{losses}" + (f"-{ties}" if ties else "")
    advice = (
        "Worth reconsidering before the trade deadline."
        if stance == team_stance.STANCE_COMPETING
        else "This might be the year to push in instead of holding back."
    )
    note = (
        f"You're {record_text} through {games_played} games: your roster profile says "
        f"{auto_label}, not {declared_label}. {advice}"
    )
    return {
        "label": "Strategy Check",
        "value": f"{auto_label} outlook",
        "note": note,
        "tone": "risk",
        "route_key": "team_situation",
    }


def build_news_tiles(
    *,
    league_id: str,
    league_settings: Mapping[str, Any] | None,
    roster_df: pd.DataFrame,
    lineup_df: pd.DataFrame,
    free_agents_df: pd.DataFrame,
    players_df: pd.DataFrame,
    max_tiles: int = 1,
) -> list[dict[str, Any]]:
    """Up to ``max_tiles`` "News Alert" tiles for players on THIS roster —
    the exact same roster-aware article matching/severity gate app.py's
    single-league Dashboard already runs
    (``news_intelligence.build_roster_news_alert_tiles``), reading only the
    disk-cached article pool (``modules.news.load_cached_news_pool`` — no
    live RSS fetch) so a many-league Portfolio fan-out never blocks on a
    network call. A plain throwaway ``session`` dict (never Streamlit's
    session state, which this session-independent module never touches) is
    enough for the dedupe/escalation bookkeeping that function expects — a
    quick-glance read of "is there a live story on one of my players right
    now" has no need for across-rerun escalation memory the way the
    single-league Dashboard's persistent session does.
    """

    try:
        articles = news_cache.load_cached_news_pool()
    except Exception:
        return []
    return news_intelligence.build_roster_news_alert_tiles(
        articles,
        session={},
        league_id=league_id,
        league_settings=league_settings or {},
        my_team_df=roster_df,
        starters_df=lineup_df,
        free_agents_df=free_agents_df,
        players_df=players_df,
        max_tiles=max_tiles,
        presentation=True,
    )


_trade_asset_injury_context = partial(trade_hub_presentation.trade_asset_injury_context, injury_level=injury_level)
_trade_idea_injury_display_context = partial(
    trade_hub_presentation.trade_idea_injury_display_context, asset_injury_context=_trade_asset_injury_context
)


def build_trade_tile(
    headline_idea: Mapping[str, Any] | None,
    *,
    league_id: str,
    roster_id: str,
    score_field: str,
) -> dict[str, Any] | None:
    """The Top Trade Opportunity tile — see module docstring."""

    if not headline_idea:
        return None

    target_reason = trade_hub_presentation.trade_target_reason(
        headline_idea, recommendation_reason_text=recommendation_reason_text
    )
    partner_reason = trade_hub_presentation.trade_partner_reason(
        headline_idea, recommendation_reason_text=recommendation_reason_text
    )
    confidence_reason = trade_hub_presentation.trade_confidence_reason(
        headline_idea,
        recommendation_reason_text=recommendation_reason_text,
        injury_display_context=_trade_idea_injury_display_context,
    )
    confidence_label = trade_hub_presentation.trade_display_confidence_label(
        headline_idea, injury_display_context=_trade_idea_injury_display_context
    )
    gain = int(headline_idea.get("trade_gain") or 0)
    value_delta = (
        f"+{_format_score(gain)}"
        if gain > 0
        else (f"-{_format_score(abs(gain))}" if gain < 0 else "Even")
    )
    narrative = canonical_recommendation_narrative.build_trade_narrative(
        headline_idea,
        league_id=league_id,
        roster_id=roster_id,
        valuation_lens=score_field,
        source_surface="dashboard",
        target_reason=target_reason,
        partner_reason=partner_reason,
        confidence_reason=confidence_reason,
        confidence_label=confidence_label,
        value_verdict=trade_value_verdict(
            gain, max(int(headline_idea.get("my_score") or 0), int(headline_idea.get("their_score") or 0))
        ),
        value_delta=value_delta,
        health_context=_trade_idea_injury_display_context(headline_idea),
    )
    receive_assets = [
        asset for asset in (headline_idea.get("receive_assets") or []) if isinstance(asset, Mapping)
    ]
    send_assets = [
        asset for asset in (headline_idea.get("send_assets") or []) if isinstance(asset, Mapping)
    ]
    # The headline ("value"/target_label below) already names whichever
    # receive-side PLAYER asset trade_ideas._first_player_asset picked for
    # `their_player`/`their_player_id` — this needs the same pick, not a
    # blind receive_assets[0] (a receive package with a pick listed first,
    # e.g. "2027 2nd + Tony Pollard", would otherwise point route_player at
    # the pick, which has no player_id, so the card silently showed no
    # identity at all for the player the headline actually names;
    # coridian_, 2026-10-17: "all players mentioned need to have the
    # player pfp").
    headline_player_asset = next(
        (asset for asset in receive_assets if _text(asset.get("player_id"))), None
    )
    route_player_id = _text(headline_player_asset.get("player_id")) if headline_player_asset else ""
    # Same raw asset dict compact_package/presentation_asset already reads
    # position/team/player_tier/score from (modules.trade_ideas._player_asset)
    # — not a second valuation source.
    # Raw trade-idea assets carry the name under `label` only.
    route_player_name = (
        _text(headline_player_asset.get("name") or headline_player_asset.get("label"))
        if headline_player_asset
        else ""
    )
    route_player_position = _text(headline_player_asset.get("position")) if headline_player_asset else ""
    route_player_team = _text(headline_player_asset.get("team")) if headline_player_asset else ""
    route_player_tier = _text(headline_player_asset.get("player_tier")) if headline_player_asset else ""
    route_player_score = headline_player_asset.get("score") if headline_player_asset else None
    package = compact_package(
        send_assets, receive_assets, value_edge=value_delta, confidence=confidence_label
    )
    # This tile's "value" is what the push-notification sweep sends verbatim
    # as the notification body (modules.push_triggers.run_push_trigger_sweep
    # uses item.headline, which traces straight back to this field — the
    # fuller injury-aware "note"/reason text is never included in the push).
    # A rebuild/tank buy-low trade idea is a legitimate recommendation (see
    # modules.trade_ideas' injury-discount scoring), so this never suppresses
    # the push — it just makes sure the headline-side player's non-actionable
    # status (the same canonical check waivers already gate on, see
    # modules.player_state_authority.NFL_NON_ACTIONABLE_STATUSES) is named
    # right in the short text a user actually sees, instead of reading as a
    # clean opportunity.
    # Never fall back to the partner's team/manager name: this value is the
    # push headline (push-safety rule: no league/team/manager names in push text).
    trade_value = _text(narrative.target_label, "Open Trade Hub")
    if receive_assets:
        headline_status = str(receive_assets[0].get("status") or "").strip().casefold()
        if headline_status in NFL_NON_ACTIONABLE_STATUSES:
            injury_tag = injury_display_label(
                receive_assets[0].get("status"), receive_assets[0].get("injury_status")
            )
            if injury_tag:
                trade_value = f"{trade_value} ({injury_tag})"
    return {
        "label": "Top Trade Opportunity",
        "value": trade_value,
        "note": complete_sentence_text(narrative.reason, 150),
        "tone": "trade",
        "route_key": "trade_hub",
        "route_player_id": route_player_id,
        "route_player_name": route_player_name,
        "route_player_position": route_player_position,
        "route_player_team": route_player_team,
        "route_player_tier": route_player_tier,
        "route_player_score": route_player_score,
        "route_focus_mode": "target_player",
        "recommendation_narrative": narrative.to_dict(),
        "recommendation_id": narrative.recommendation_id,
        # Mobile's rich "Top Priority" trade card renders this directly
        # rather than re-deriving it from narrative prose — same shape
        # Trade Hub's own cards already use (modules.compact_fantasy_assets).
        # Nested under "presentation" — daily_gm_briefing._presentation_from_tile
        # is the one field that survives tile -> DailyBriefingItem projection
        # verbatim; anything else here would be silently dropped.
        "presentation": {
            "trade_package": package,
            "trade_gain": gain,
            "trade_confidence_label": confidence_label,
            "trade_market_realism_label": _text(headline_idea.get("market_realism_label"), "Thin"),
            "partner_team_name": _text(headline_idea.get("partner_team_name"), "Trade partner"),
            # Team posture the idea was graded under (modules.trade_posture),
            # same fields Trade Hub's cards carry.
            "posture": dict(headline_idea["posture"]) if isinstance(headline_idea.get("posture"), Mapping) else None,
            "posture_label": _text(headline_idea.get("posture_label")),
            "posture_note": _text(headline_idea.get("posture_note")),
            "posture_alignment": _text(headline_idea.get("posture_alignment")),
            "lineup_points": headline_idea.get("posture_lineup_points"),
        },
    }


# The Dashboard is requested twice per open (a first paint without trade
# ideas, then the full call), and everything below except the trade tile is
# a pure function of the same inputs. This shares those tiles between the
# two calls (and across workers) for a short TTL (the key is a content digest
# of every input, plus the valued frame's own versioned cache key, so only the
# background-refreshed news cache is unkeyed), so the second call only pays for the trade
# search. The key covers every input of the tile computation; when the
# valued frame is not one handed out by build_valued_players_frame_cached
# (so its version is unknown) nothing is shared.
TRADE_INDEPENDENT_TILES_TTL_SECONDS = 90
TRADE_INDEPENDENT_TILES_STALE_TTL_SECONDS = 900
_TRADE_INDEPENDENT_TILES_LOCK_TIMEOUT_SECONDS = 20.0


def _shared_trade_independent_tiles(
    compute,
    *,
    players_df: pd.DataFrame,
    league_id: str,
    roster_id: Any,
    roster_player_ids: set[str],
    all_rostered_player_ids: set[str],
    league_settings: Mapping[str, Any] | None,
    score_field: str,
    injury_display_context: Mapping[str, Any],
    rosters: list[dict] | None = None,
    waiver_posture: str = "",
) -> dict[str, Any]:
    frame_key = league_value_settings.valued_players_frame_cache_key(players_df)
    if not frame_key or os.environ.get("DASHBOARD_SHARED_TILES", "1") == "0":  # kill switch / A-B harness
        return compute()
    try:
        digest_parts = (
            frame_key,
            str(league_id),
            str(roster_id),
            str(score_field),
            tuple(sorted(str(pid) for pid in roster_player_ids)),
            tuple(sorted(str(pid) for pid in all_rostered_player_ids)),
            repr(sorted((league_settings or {}).items(), key=lambda kv: str(kv[0]))),
            repr(sorted(injury_display_context.items(), key=lambda kv: str(kv[0]))),
            # Needs rank this roster against every other roster in the league.
            repr(roster_value_model._rosters_signature(rosters or ())),
            # The waiver tile weighs the team's stance.
            str(waiver_posture or ""),
        )
    except Exception:
        return compute()
    return swr_cache.redis_swr_cache(
        cache_key=redis_cache.build_cache_key("dashboard_trade_independent_tiles", *digest_parts),
        fresh_ttl_seconds=TRADE_INDEPENDENT_TILES_TTL_SECONDS,
        stale_ttl_seconds=TRADE_INDEPENDENT_TILES_STALE_TTL_SECONDS,
        compute=compute,
        lock_timeout_seconds=_TRADE_INDEPENDENT_TILES_LOCK_TIMEOUT_SECONDS,
    )


def compose_next_move_briefing(
    *,
    league_id: str,
    roster_id: str,
    players_df: pd.DataFrame,
    roster_player_ids: set[str],
    all_rostered_player_ids: set[str],
    league_settings: Mapping[str, Any] | None,
    score_field: str,
    entitlement: str = "free",
    rosters: list[dict] | None = None,
    league: Mapping[str, Any] | None = None,
    team_strategy: str = "retool",
    trade_idea_records: list[dict[str, Any]] | None = None,
    roster_df: pd.DataFrame | None = None,
    lineup_df: pd.DataFrame | None = None,
    injury_context: dict[str, Any] | None = None,
    team_stance: str = "",
    roster_record: Mapping[str, Any] | None = None,
    auto_strategy: str = "",
    auto_strategy_label: str = "",
    season_progress: float | None = None,
    untouchable_player_ids: tuple[str, ...] = (),
    gm_target_player_ids: tuple[str, ...] = (),
    include_trade_and_waiver: bool = True,
    include_bye_cover: bool = False,
    team_profiles: Mapping[str, Any] | None = None,
) -> daily_gm_briefing.DailyGmBriefing:
    """The mobile "Next Move" briefing — same composition pipeline
    (organize_dashboard_items -> compose_daily_gm_briefing) app.py uses,
    fed by tiles computed fresh from this roster's live context.

    `trade_idea_records` is an optional pre-computed result of
    trade_hub_engine.generate_trade_idea_records for this exact
    (league_id, roster_id, team_strategy) — the mobile API passes its own
    cached copy (shared with the Trade Hub endpoint, since both ask the
    identical question) rather than letting this function recompute the
    same expensive search a second time. Omitting it (the default, and
    what every existing test/caller does) falls back to computing it fresh
    from the players_df/rosters already passed in, keeping this function
    pure and independently testable without needing to fake out live
    Sleeper/disk calls for a cache it doesn't otherwise know about.

    `roster_df`/`lineup_df`/`injury_context` are the same kind of optional
    override: the mobile API's dashboard endpoint needs this exact
    roster/lineup/injury pass a second time for its own team_snapshot
    display fields, and previously recomputed it from scratch (a second
    suggest_optimal_lineup call) rather than threading it through — this
    lets the caller compute it once and pass it to both. All three default
    to None and are computed fresh here when omitted, same purity
    guarantee as trade_idea_records above.

    `roster_record`/`auto_strategy`/`auto_strategy_label`/`season_progress`
    feed build_strategy_check_tile above — the caller's existing
    rankings_frame lookup and roster settings already have these for free,
    so this function never re-fetches league/rankings data itself to get
    them. All default to empty/None, which simply means that tile never
    fires (no stance comparison without the real inputs), not an error.

    `untouchable_player_ids`/`gm_target_player_ids` are the caller's GM
    Targets state (modules.gm_targets.cached_untouchable_ids / cached_target_ids)
    — used ONLY by the `trade_idea_records` fallback branch below.
    Recommendation-compliance audit finding: a caller that passes its own
    precomputed `trade_idea_records` (the Dashboard/Portfolio/mobile API —
    see their own calls to trade_hub_engine.generate_trade_idea_records_cached
    with untouchable_player_ids already threaded) already protected those
    players before this function ever saw the result, so these two
    parameters are no-ops for them. A caller that omits `trade_idea_records`
    (modules.push_triggers' scheduled push sweep, which has no live request
    context to share a precomputed copy with) previously had no way to pass
    its untouchable list to this function's own fallback generation at
    all — meaning a push notification could recommend trading away a
    player the user had explicitly protected in GM Targets, even though
    every other surface showing the identical recommendation already
    respected that flag. Both default to empty, matching every existing
    caller/test that predates this parameter.

    `include_trade_and_waiver=False` is for imported (ESPN / Fleaflicker / MFL)
    leagues: their snapshots can't tell a free agent from a player we failed to
    map, and Trade Hub needs Sleeper-only pick ownership, so no waiver or trade
    tile (and no waiver-driven news tile) is built rather than a guessed one.

    `include_bye_cover=True` (the Dashboard only) adds the "Bye Week Cover"
    watch tile from modules.bye_cover: a projected starter's upcoming NFL bye
    that the bench does not already cover, with healthy free-agent fill-ins.
    It needs the free-agent pool, so it is also skipped when
    `include_trade_and_waiver` is False. Built outside the shared tile cache
    because it depends on the calendar week.
    """

    if roster_df is None:
        roster_df = players_df[players_df["player_id"].astype(str).isin(roster_player_ids)].copy()
    if lineup_df is None:
        lineup_df = suggest_optimal_lineup(roster_df, league_settings, score_field=score_field)
    if injury_context is None:
        injury_context = roster_injury_context(roster_df, lineup_df)
    injury_display_context = injury_ui.resolve_team_injury_context(injury_context)
    def _compute_trade_independent_tiles() -> dict[str, Any]:
        # The one need model: this roster's starting slots ranked against every
        # other roster in the league (modules.roster_value_model).
        league_needs = roster_value_model.league_needs(
            valued=players_df, rosters=rosters or [], league=league, settings=dict(league_settings or {}),
            score_field=score_field,
        )
        team_needs_assessment = build_team_needs_assessment(
            league_needs.for_roster(roster_id), status=league_needs.status
        )
        needed_positions = get_needed_positions(team_needs_assessment, include_fallback=False)

        free_agents_df = derived_cache.derive_frame_key(
            players_df, players_df[~players_df["player_id"].astype(str).isin(all_rostered_player_ids)],
            "dashboard.free_agents", sorted(str(p) for p in all_rostered_player_ids),
        )
        if include_trade_and_waiver:
            top_waiver = select_top_waiver_opportunity(
                free_agents_df, roster_df, league_settings, score_field, needed_positions=needed_positions,
                league=league, rosters=rosters, roster_id=roster_id, valued=players_df,
                posture=str(team_strategy or ""),
            )
        else:
            top_waiver = None
            free_agents_df = players_df.iloc[0:0]

        need_tile = team_need_headline(
            team_needs_assessment, league_needs.for_roster(roster_id),
            strategy=str(team_strategy or ""), league=league, settings=league_settings,
        )
        need_tile["route_key"] = "my_team"
        injury_tile = build_injury_tile(injury_display_context)
        roster_pressure_tile = build_roster_pressure_tile(
            league_id=league_id, roster_id=roster_id, roster_df=roster_df, league_settings=league_settings
        )
        waiver_tile = (
            build_waiver_tile(top_waiver, league_id=league_id, roster_id=roster_id, score_field=score_field)
            if include_trade_and_waiver
            else None
        )

        value_trend_tile = build_value_trend_tile(roster_df, score_field)
        news_tiles = list(
            build_news_tiles(
                league_id=league_id,
                league_settings=league_settings,
                roster_df=roster_df,
                lineup_df=lineup_df,
                free_agents_df=free_agents_df,
                players_df=players_df,
            )
        )
        return {
            "roster_pressure_tile": roster_pressure_tile,
            "waiver_tile": waiver_tile,
            "need_tile": need_tile,
            "injury_tile": injury_tile,
            "value_trend_tile": value_trend_tile,
            "news_tiles": news_tiles,
        }

    tiles = _shared_trade_independent_tiles(
        _compute_trade_independent_tiles,
        players_df=players_df,
        league_id=league_id,
        roster_id=roster_id,
        roster_player_ids=roster_player_ids,
        all_rostered_player_ids=all_rostered_player_ids,
        league_settings=league_settings,
        score_field=score_field,
        injury_display_context=injury_display_context,
        rosters=rosters,
        waiver_posture=str(team_strategy or ""),
    )
    roster_pressure_tile = tiles["roster_pressure_tile"]
    waiver_tile = tiles["waiver_tile"]
    need_tile = tiles["need_tile"]
    injury_tile = tiles["injury_tile"]
    value_trend_tile = tiles["value_trend_tile"]
    news_tiles = tiles["news_tiles"]

    trade_tile = None
    try:
        my_roster_id = int(roster_id)
    except (TypeError, ValueError):
        my_roster_id = None
    if include_trade_and_waiver and my_roster_id is not None and rosters:
        records = (
            trade_idea_records
            if trade_idea_records is not None
            else trade_hub_engine.generate_trade_idea_records(
                league_id=league_id,
                my_roster_id=my_roster_id,
                players_df=players_df,
                rosters=rosters,
                league_settings=league_settings,
                score_field=score_field,
                team_strategy=team_strategy,
                team_stance=team_stance,
                untouchable_player_ids=untouchable_player_ids,
                gm_target_player_ids=gm_target_player_ids,
                # Shared league team profile (partner trade habits) for the
                # direct path; None (flag off / not provided) reads neutral.
                team_profiles=team_profiles,
            )
        )
        ranked_records = trade_hub_presentation.order_trade_hub_visible_ideas(list(records))
        headline_idea = ranked_records[0] if ranked_records else None
        trade_tile = build_trade_tile(
            headline_idea, league_id=league_id, roster_id=roster_id, score_field=score_field
        )

    # Order matches app.py's default dashboard-phase branch (roster_pressure,
    # trade, waiver, need, injury) — see module docstring. Value Trend/News
    # Alert are appended last: quick-glance "watch" signals (see
    # daily_gm_briefing._WATCH_LABELS), never competing with an existing
    # trade/waiver/need tile for the single Top Priority headline.
    items = [roster_pressure_tile]
    if trade_tile is not None:
        items.append(trade_tile)
    if waiver_tile is not None:
        items.append(waiver_tile)
    items.extend([need_tile, injury_tile])

    if value_trend_tile is not None:
        items.append(value_trend_tile)
    strategy_check_tile = build_strategy_check_tile(
        declared_team_stance=team_stance,
        auto_strategy=auto_strategy,
        auto_strategy_label=auto_strategy_label,
        roster_record=roster_record,
        season_progress=season_progress,
    )
    if strategy_check_tile is not None:
        items.append(strategy_check_tile)
    items.extend(news_tiles)

    bye_cover_tile = None
    if include_bye_cover and include_trade_and_waiver:
        try:
            bye_cover_tile = bye_cover.build_bye_cover_tile(
                league=league,
                roster_df=roster_df,
                lineup_df=lineup_df,
                free_agents_df=players_df[~players_df["player_id"].astype(str).isin(all_rostered_player_ids)],
                league_settings=league_settings,
                score_field=score_field,
                players_frame=players_df,
            )
        except Exception:
            bye_cover_tile = None
    if bye_cover_tile is not None:
        items.append(bye_cover_tile)

    immediate_labels = frozenset(
        label
        for label, active in (
            ("Roster Pressure", bool(roster_pressure_tile.get("over_limit"))),
            ("Injury Alert", int(injury_display_context.get("injured_starters") or 0) > 0),
            (bye_cover.LABEL, bye_cover_tile is not None and int(bye_cover_tile.get("weeks_away") or 0) <= 1),
        )
        if active
    )
    briefing = dashboard_workflow.organize_dashboard_items(items, immediate_labels=immediate_labels)
    return daily_gm_briefing.compose_daily_gm_briefing(
        briefing,
        league_id=league_id,
        roster_id=roster_id,
        valuation_lens=score_field,
        entitlement=entitlement,
    )


# Everyday, non-error outcomes a caller iterating many leagues should treat
# as "nothing to show for this one" rather than a bug — the same reasons
# _resolve_my_roster/get_league_dashboard (services/mobile_api_service.py)
# already surface for a single league.
# A Portfolio card is a quick glance across many leagues, not a second
# Dashboard — capped well under daily_gm_briefing.MAX_BRIEFING_ITEMS (5).
PORTFOLIO_MAX_SIGNALS = 3

LEAGUE_SUMMARY_SKIP_REASONS = frozenset(
    {
        "no_sleeper_username_linked",
        "sleeper_user_not_found",
        "league_not_found",
        "league_deleted",
        "not_a_member_of_league",
        "empty_roster",
        "no_player_data",
        "league_season_ended",
    }
)


# coridian_, 2026-10-19: real production repro on the "Revivalry" 12-team
# dynasty league — a back-to-back Portfolio reload still took ~10s instead
# of a sub-1s warm-cache hit, even AFTER the duplicate full-pool valuation
# pass fix (see modules.league_rankings' own comment on
# _build_league_summary_and_draft_capital_cached) made every downstream
# valuation/rankings/trade-idea computation genuinely shared via Redis.
#
# Root cause: THIS function's own four Sleeper reads below --
# sleeper_leagues.resolve_sleeper_user_id, sleeper.get_league,
# sleeper.get_rosters, sleeper.get_league_roster_profiles (itself a
# get_rosters + get_users pair) -- run unconditionally on every call, ahead
# of any of those now-Redis-shared caches, and were never migrated off
# modules.sleeper's plain per-process `lru_cache`. docker-compose.yml's
# mobile-api runs MOBILE_API_WORKERS (4 by default) separate uvicorn worker
# PROCESSES behind one shared port; a request landing on a different
# worker than the one that served the prior request has a stone-cold local
# lru_cache for these reads, forcing several real Sleeper network round
# trips every time, even though every heavier downstream pass
# (build_valued_players_frame_cached, build_league_rankings_frame_cached,
# generate_trade_idea_records_cached) is already a clean Redis hit.
#
# Deliberately NOT changing modules.sleeper.get_league/get_rosters/
# get_users/get_user_id themselves: they're shared by ~11 other
# league-scoped endpoints (Trade Hub, Waivers, My Team, Matchup, Team
# Rankings, ...) and by the single-process (no --workers) web app's own
# Game Plan manual-refresh flow, which depends on
# sleeper.clear_live_league_endpoint_caches() actually forcing a fresh
# fetch on demand -- a Redis layer there would need that invalidation path
# rewritten too (there's no league_id to target a SCAN/DELETE by, since
# redis_cache.build_cache_key hashes its parts), which is a materially
# bigger, riskier change than this one reported bug calls for. A short,
# call-site-local Redis single-flight cache here, wrapping only
# build_league_summary's own calls, fixes the actual reported
# Portfolio/Dashboard symptom the same narrow way
# build_valued_players_frame_cached already fixed its own reported caller.
#
# Keyed on a plain (namespace, league_id) pair with Redis's own TTL expiry
# -- the same shape _fetch_team_stance/_fetch_gm_target_player_ids/
# _fetch_profile_fields already use -- NOT a `time.time() // TTL` bucket
# component in the key the way league_rankings'/league_value_settings'
# frame caches do. A real CI run surfaced exactly why that matters here:
# this function makes FOUR of these calls in sequence within one request,
# each independently computing "the current bucket" a few milliseconds
# apart; if a bucket boundary happened to fall between two of those calls
# (plausible under real scheduling jitter, not just a test artifact), the
# later calls would key themselves into a brand-new, still-empty bucket
# and silently lose the cache-sharing benefit for the rest of that single
# request. A stable key + Redis TTL has no such boundary to straddle.
_LEAGUE_SUMMARY_SLEEPER_TTL_SECONDS = 30
_LEAGUE_SUMMARY_SLEEPER_LOCK_TIMEOUT_SECONDS = 6.0


def _resolve_sleeper_user_id_for_league_summary(sleeper_username: str) -> str | None:
    """Cross-worker-shared wrapper around sleeper_leagues.resolve_sleeper_user_id
    for build_league_summary's own call -- see the module comment above."""

    cache_key = redis_cache.build_cache_key("league_summary_sleeper_user_id", sleeper_username)
    try:
        return redis_cache.redis_single_flight_cache(
            cache_key=cache_key,
            ttl_seconds=_LEAGUE_SUMMARY_SLEEPER_TTL_SECONDS,
            compute=lambda: sleeper_leagues.resolve_sleeper_user_id(sleeper_username),
            lock_timeout_seconds=_LEAGUE_SUMMARY_SLEEPER_LOCK_TIMEOUT_SECONDS,
        )
    except Exception:
        return sleeper_leagues.resolve_sleeper_user_id(sleeper_username)


def _get_league_for_league_summary(league_id: str) -> dict[str, Any]:
    """Cross-worker-shared wrapper around sleeper.get_league for
    build_league_summary's own call -- see the module comment above."""

    cache_key = redis_cache.build_cache_key("league_summary_league", league_id)

    def _shared_view() -> dict[str, Any]:
        # The shared entry is the league as the provider gave it: nobody's answers are cached under a key that is
        # the same for everyone. The caller's own answers are applied on the way out.
        with league_settings_check.unbound():
            return sleeper.get_league(league_id)

    try:
        shared = redis_cache.redis_single_flight_cache(
            cache_key=cache_key,
            ttl_seconds=_LEAGUE_SUMMARY_SLEEPER_TTL_SECONDS,
            compute=_shared_view,
            lock_timeout_seconds=_LEAGUE_SUMMARY_SLEEPER_LOCK_TIMEOUT_SECONDS,
        )
    except Exception:
        return sleeper.get_league(league_id)
    return league_settings_check.overlay(league_id, shared)


def _get_rosters_for_league_summary(league_id: str) -> list[dict[str, Any]]:
    """Cross-worker-shared wrapper around sleeper.get_rosters for
    build_league_summary's own call -- see the module comment above."""

    cache_key = redis_cache.build_cache_key("league_summary_rosters", league_id)
    try:
        return redis_cache.redis_single_flight_cache(
            cache_key=cache_key,
            ttl_seconds=_LEAGUE_SUMMARY_SLEEPER_TTL_SECONDS,
            compute=lambda: sleeper.get_rosters(league_id),
            lock_timeout_seconds=_LEAGUE_SUMMARY_SLEEPER_LOCK_TIMEOUT_SECONDS,
        )
    except Exception:
        return sleeper.get_rosters(league_id)


def _get_league_roster_profiles_for_league_summary(league_id: str) -> dict[str, dict[str, Any]]:
    """Cross-worker-shared wrapper around sleeper.get_league_roster_profiles
    for build_league_summary's own call -- see the module comment above.
    get_league_roster_profiles itself has no caching of its own; it pairs
    get_rosters (already warmed by _get_rosters_for_league_summary above,
    within this same request) with get_users, the one Sleeper read
    build_league_summary needs that has no other cross-worker-shared call
    site in this function."""

    cache_key = redis_cache.build_cache_key("league_summary_roster_profiles", league_id)
    try:
        return redis_cache.redis_single_flight_cache(
            cache_key=cache_key,
            ttl_seconds=_LEAGUE_SUMMARY_SLEEPER_TTL_SECONDS,
            compute=lambda: sleeper.get_league_roster_profiles(league_id),
            lock_timeout_seconds=_LEAGUE_SUMMARY_SLEEPER_LOCK_TIMEOUT_SECONDS,
        )
    except Exception:
        return sleeper.get_league_roster_profiles(league_id)


def build_league_summary(
    *,
    league_id: str,
    lens: str,
    sleeper_username: str,
    players_db_path: str,
    team_stance_value: str = "",
    gm_target_player_ids: tuple[str, ...] = (),
    gm_untouchable_player_ids: tuple[str, ...] = (),
    entitlement: str = "free",
    defer_signals: bool = False,
) -> dict[str, Any]:
    """One league's compact standing/record/rank/top-need-or-opportunity
    summary — a cross-league "Portfolio" row.

    Built for the multi-league Portfolio view (mobile's GET /v1/portfolio
    and the web app's Portfolio page) so BOTH surfaces compute "my team in
    this league, at a glance" the exact same way, from the exact same
    engines `compose_next_move_briefing` above already uses for the
    single-league Dashboard (modules.league_value_settings for the lens,
    modules.trade_hub_engine for the trade tile, modules.league_rankings for
    power rank, modules.injury_ui for the health flag) — no new valuation or
    ranking math, just one more caller of what already exists, condensed to
    the handful of fields a league row needs instead of the full Dashboard's
    item list.

    Every field this function needs to resolve a user's roster in
    `league_id` (sleeper_username, declared team stance, GM Targets) is
    passed in rather than fetched here, so this stays a plain function any
    runtime can call — the FastAPI mobile API and the Streamlit web app
    fetch those from Supabase differently (bearer token vs. session state),
    and neither concern belongs in this module (see module docstring: this
    is a session-independent sibling to web's own dashboard, not a Supabase
    client).

    Returns `{"ok": False, "reason": "..."}` for any everyday non-member/
    no-data state (`LEAGUE_SUMMARY_SKIP_REASONS`) — never raises for those,
    matching `_resolve_my_roster`'s own non-error contract. A genuine
    failure (Sleeper unreachable, a malformed league payload, etc.) raises,
    same as the engines it calls — a caller iterating many leagues should
    catch that per league and report it, not swallow it here.

    `defer_signals=True` is the Portfolio "headline first" mode (Portfolio
    perf audit, docs/performance-audit-portfolio-2026-11.md): it returns every
    field EXCEPT the briefing-derived `top_item`/`top_items` (left None/[]),
    skipping the trade-idea search, the team posture and the briefing compose
    -- the bulk of a cold row's cost. Every field it does return is computed
    by the identical code path as the full summary, so it is byte-identical
    to the same fields of the full summary; the caller follows up with the
    full call (which reuses every cache this one warmed) to fill the signals.
    """

    if not str(sleeper_username or "").strip():
        return {"ok": False, "reason": "no_sleeper_username_linked"}

    sleeper_user_id = _resolve_sleeper_user_id_for_league_summary(sleeper_username)
    if not sleeper_user_id:
        return {"ok": False, "reason": "sleeper_user_not_found"}

    league = _get_league_for_league_summary(league_id)
    if not league:
        return {"ok": False, "reason": "league_not_found"}

    # coridian_, 2026-10-19: "5 leauges saved maybe only 2 populate (thats
    # correct ... the other leauges didnt renew this year) and it takes
    # 8+ seconds" — a league that never got a follow-up created for the
    # new season still resolves fine from Sleeper (the old league_id and
    # its final roster persist indefinitely), so without this check it ran
    # the FULL valuation/lineup/trade-ideas pipeline for a stale roster
    # before failing somewhere downstream, paying the expensive path for
    # exactly the leagues that have nothing useful to show. Bail out here,
    # before any of that work starts, the same cheap way save_league
    # already verifies a league exists at all.
    if str(league.get("season") or "") != str(sleeper.default_player_stats_season()):
        return {"ok": False, "reason": "league_season_ended"}

    rosters = _get_rosters_for_league_summary(league_id)
    my_roster = roster_ownership.roster_for_user(rosters, sleeper_user_id)
    if my_roster is None:
        return {"ok": False, "reason": "not_a_member_of_league"}

    roster_player_ids = {str(pid) for pid in (my_roster.get("players") or [])}
    if not roster_player_ids:
        return {"ok": False, "reason": "empty_roster"}

    settings = league_value_settings.detect_league_value_settings_from_payload(league)

    # Portfolio's real perf bug (coridian_, 2026-10-18: "~10s load"): this
    # used to re-run load -> filter -> apply_valuation_lens from scratch for
    # every saved league, every call — the full eligible-player-pool
    # valuation pass, not just this roster's slice of it. That's exactly
    # the shared "asker-independent, redone from scratch" cost
    # build_valued_players_frame_cached already exists to fix (same 30s
    # Redis-backed, single-flight cache modules.league_rankings/
    # modules.trade_hub_engine/modules.playoff_simulator/modules.waivers_logic
    # already use for their own downstream work) — this call site just
    # never used it, so every one of Portfolio's per-league fan-out threads
    # paid the full cost independently instead of sharing one cache entry
    # per (league_id, lens) across the whole 30s window.
    valued = league_value_settings.build_valued_players_frame_cached(
        league_id=league_id, lens=lens, players_db_path=players_db_path
    )
    if valued.empty:
        return {"ok": False, "reason": "no_player_data"}
    score_field = league_value_settings.valuation_score_field(lens)

    all_rostered_player_ids: set[str] = set()
    for roster in rosters:
        all_rostered_player_ids.update(str(pid) for pid in (roster.get("players") or []))

    roster_id = my_roster.get("roster_id")
    posture = None
    team_strategy = ""
    trade_idea_records = None
    if not defer_signals:
        # Same posture every trade surface uses (declared Team Situation > auto
        # classification > default); the rankings frame is the shared cached one.
        posture = trade_hub_engine.roster_posture(
            league_id=league_id,
            roster=my_roster,
            lens=lens,
            players_db_path=players_db_path,
            declared_stance=team_stance_value,
        )
        team_strategy = posture["key"]

    if defer_signals:
        pass
    elif league_calendar.trade_deadline_passed(league):
        # Past the trade deadline: no in-season trade tile (see
        # modules.league_calendar); [] keeps the briefing from regenerating.
        trade_idea_records = []
    else:
        try:
            trade_idea_records = trade_hub_engine.generate_trade_idea_records_cached(
                league_id=league_id,
                roster_id=int(roster_id),
                strategy=team_strategy,
                lens=lens,
                players_db_path=players_db_path,
                untouchable_player_ids=gm_untouchable_player_ids,
                gm_target_player_ids=gm_target_player_ids,
                team_stance=team_stance_value,
                posture=posture,
            )
        except (TypeError, ValueError, model_status.KeeperPricingUnavailable):
            pass

    roster_df = valued[valued["player_id"].astype(str).isin(roster_player_ids)].copy()
    lineup_df = suggest_optimal_lineup(roster_df, settings, score_field=score_field)
    injury_context = roster_injury_context(
        roster_df,
        lineup_df,
        taxi_player_ids=my_roster.get("taxi"),
        reserve_player_ids=my_roster.get("reserve"),
    )

    # Moved ahead of compose_next_move_briefing below (this used to run
    # AFTER it, purely for this function's own power_rank/archetype return
    # fields) so build_strategy_check_tile's auto_strategy/auto_strategy_
    # label inputs are free — the exact same already-cached rankings_frame
    # row this function already needed for archetype_label, read once.
    power_rank = None
    power_rank_tied = False
    franchise_rank = None
    franchise_rank_tied = False
    roster_value_rank = None
    roster_value_rank_tied = False
    archetype = None
    archetype_label = None
    auto_strategy = ""
    auto_strategy_label = ""
    rankings_frame = league_rankings.build_league_rankings_frame_cached(
        league_id=league_id, lens=lens, players_db_path=players_db_path
    )
    if not rankings_frame.empty:
        # Archetype/strategy classification degrades gracefully without the
        # heavier per-roster injury-summary pass web's cached_league_intelligence_frame
        # builds (health/balance inputs just default to neutral — see
        # modules.team_eval._rank_strength's fallback), so it's safe to run
        # directly on the cheap, already-cached rankings_frame — same choice
        # services/mobile_api_service.py's get_league_team_rankings makes.
        # roster_value_rank is already present too: build_league_rankings_frame
        # (which build_league_rankings_frame_cached wraps) runs
        # add_league_detail_ranks before returning.
        rankings_frame = league_rankings.apply_canonical_posture(
            rankings_frame, league_id=league_id, lens=lens, players_db_path=players_db_path
        )
        match = rankings_frame[rankings_frame["roster_id"].astype(str) == str(roster_id or "")]
        if not match.empty:
            row = match.iloc[0]
            power_rank = row.get("power_rank")
            power_rank_tied = bool(row.get("power_rank_tied"))
            franchise_rank = row.get("franchise_rank")
            franchise_rank_tied = bool(row.get("franchise_rank_tied"))
            roster_value_rank = row.get("roster_value_rank")
            roster_value_rank_tied = bool(row.get("roster_value_rank_tied"))
            archetype = row.get("archetype")
            archetype_label = row.get("archetype_label")
            auto_strategy = _text(row.get("strategy"))
            auto_strategy_label = _text(row.get("strategy_label"))

    briefing = None
    if not defer_signals:
        briefing = compose_next_move_briefing(
            league_id=league_id,
            roster_id=str(roster_id or ""),
            players_df=valued,
            roster_player_ids=roster_player_ids,
            all_rostered_player_ids=all_rostered_player_ids,
            league_settings=settings,
            score_field=score_field,
            entitlement=entitlement,
            rosters=rosters,
            league=league,
            team_strategy=team_strategy,
            trade_idea_records=trade_idea_records,
            roster_df=roster_df,
            lineup_df=lineup_df,
            injury_context=injury_context,
            team_stance=team_stance_value,
            roster_record=my_roster.get("settings"),
            auto_strategy=auto_strategy,
            auto_strategy_label=auto_strategy_label,
            season_progress=record_signal.season_progress_fraction(league),
        )

    injury_display_context = injury_ui.resolve_team_injury_context(injury_context)
    health_flag = (
        injury_ui.team_injury_display_label(injury_display_context, include_uncertainty=True)
        or "Stable"
    )

    team_profile = _get_league_roster_profiles_for_league_summary(league_id).get(str(roster_id or ""), {})
    roster_settings = my_roster.get("settings") or {}

    # The single highest-value-score asset on this roster — just the top row
    # of the already-computed roster_df (the exact same valuation `valued`/
    # score_field every other tile on this summary reads), no new valuation
    # logic. None only for the (empty_roster already short-circuits above,
    # so this is just defensive) case where score_field itself is missing.
    top_asset = None
    if not roster_df.empty and score_field in roster_df.columns:
        top_row = roster_df.sort_values(score_field, ascending=False).iloc[0]
        top_player_id = _text(top_row.get("player_id"))
        if top_player_id:
            top_asset = {
                "player_id": top_player_id,
                "name": _text(top_row.get("name")) or None,
                "position": _text(top_row.get("position")) or None,
                "team": _text(top_row.get("team")) or None,
                "tier": _text(top_row.get("player_tier")) or None,
                "score": top_row.get(score_field),
            }

    return {
        "ok": True,
        "reason": "",
        "roster_id": str(roster_id or ""),
        "team_name": _text(team_profile.get("team_name")),
        # coridian_, 2026-10-18 (screenshot): Portfolio's league cards had no
        # team logo at all. Same Sleeper CDN avatar team_profile's own
        # team_name above already reads from (sleeper.get_league_roster_
        # profiles) — not a second fetch, not a new avatar source.
        "team_avatar_url": _text(team_profile.get("avatar_url")),
        "wins": roster_settings.get("wins"),
        "losses": roster_settings.get("losses"),
        "ties": roster_settings.get("ties"),
        "health_flag": health_flag,
        "power_rank": power_rank,
        "power_rank_tied": power_rank_tied,
        "franchise_rank": franchise_rank,
        "franchise_rank_tied": franchise_rank_tied,
        "roster_value_rank": roster_value_rank,
        "roster_value_rank_tied": roster_value_rank_tied,
        "archetype": archetype,
        "archetype_label": archetype_label,
        "top_asset": top_asset,
        # Priority-ordered by organize_dashboard_items/compose_daily_gm_briefing
        # above — items[0] is already "the one thing to do in this league",
        # the same headline the single-league Dashboard leads with. Portfolio
        # wants more than that single headline at a glance (coridian_: "a
        # quick synopsis of the whole team situation" — a player's value
        # trending down, an injury, a news story, actionable waiver info),
        # so `top_items` carries the next few already-ranked/deduped signals
        # too, capped well under compose_daily_gm_briefing's own
        # MAX_BRIEFING_ITEMS so a Portfolio card stays a quick glance, not a
        # second Dashboard. `top_item` stays exactly as it was (its own first
        # entry) for every existing caller.
        "top_item": briefing.items[0].to_dict() if briefing is not None and briefing.items else None,
        "top_items": [item.to_dict() for item in briefing.items[:PORTFOLIO_MAX_SIGNALS]] if briefing is not None else [],
    }
