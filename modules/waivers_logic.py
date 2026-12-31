from typing import Any, Mapping
import pandas as pd
from modules import acquisition_status
from modules import age_profile
from modules import derived_cache
from modules import injury_status
from modules import league_calendar
from modules import league_maturity
from modules.frame_records import frame_records
from modules import league_display
from modules.player_names import short_player_name
from modules import player_eligibility
from modules import player_quick_view
from modules import player_state_authority
from modules import league_value_settings
from modules import rankings
from modules import waiver_context
from modules import waiver_never_played
from modules import redis_cache
from modules import swr_cache
from modules import sleeper
from modules import roster_value_model
from modules.roster_value_model import FILLS_NEED_MIN_PPW

# Same live-time-bucket idiom modules.trade_hub_engine/modules.league_rankings/
# modules.playoff_simulator already use for their own Redis-backed caches: a
# 30s window is short enough that a fresh add/drop or injury designation
# shows up on the wire within half a minute (this data's whole point is
# "what can I act on right now"), long enough that the flood of mobile
# clients polling Waivers during a live waiver period share one computed
# pool instead of each re-running it.
# coridian_, 2026-10-19, performance audit: widened from the original 30s
# to 2 minutes, alongside the same change in modules.league_value_settings/
# modules.league_rankings/modules.trade_hub_engine — still fast enough that
# a fresh add/drop or injury designation shows up well within any
# reasonable expectation, while cutting repeat-visit recompute cost during
# a live waiver period substantially.
WAIVER_POOL_TTL_SECONDS = 120


# Served stale-while-revalidate (modules.swr_cache) and keyed on the league-state fingerprint, not a clock bucket: a bucket made
# every visit after a 2 minute lull a cold ~0.4 s rebuild; now an aged pool is returned at once while one worker rebuilds it, and
# an add/drop/trade/players-file change is a different key (never served stale).
WAIVER_POOL_STALE_TTL_SECONDS = 1800


# Redis-backed single-flight + cache (modules.redis_cache.redis_single_flight_cache)
# — same pattern, and same reason, as modules.trade_hub_engine's and
# modules.league_rankings's own caches: services/mobile_api_service.py's
# `/v1/leagues/{league_id}/waivers` endpoint used to run this exact pool build
# (apply_valuation_lens over the WHOLE league-eligible pool, the overall_rating
# percentile pass, a row-wise `.apply(rankings.is_probably_stale_free_agent,
# axis=1)` over every free agent, then position/overall ranking) from scratch
# on every single request — every GM checking the wire pays the full cost
# independently, even though none of this depends on who's asking, only on
# (league_id, lens) and how recently a roster actually changed. Without a
# single-flight guard, N concurrent requests that all miss the same key before
# the first one finishes would each independently redo this pass instead of
# sharing one.
#
# Deliberately scoped to ONLY the league-wide, asker-independent part of the
# endpoint's pipeline. The per-roster work that follows it in the endpoint
# (modules.trade_analyzer_fit.build_team_needs_assessment, injury context,
# team_eval.suggest_optimal_lineup) runs over one caller's own ~15-25 man
# roster, not the full free-agent pool — cheap enough, and different enough
# per caller/roster_id, that folding it into this cache would only fragment
# the one entry every GM in the league could otherwise share. Same "outside
# the cache boundary" call modules.trade_hub_engine makes for team_stance.
_WAIVER_POOL_LOCK_TIMEOUT_SECONDS = 15.0


def _build_waiver_free_agent_pool_cached(
    league_id: str,
    lens: str,
    players_db_path: str,
    _bucket: int,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    league = sleeper.get_league(league_id)
    if not league:
        return pd.DataFrame(), pd.DataFrame()
    settings = league_value_settings.detect_league_value_settings_from_payload(league)

    players_df = rankings.load_players(players_db_path)
    if players_df is None or players_df.empty:
        players_df = rankings.build_players_table(players_db_path)
    players_df = player_eligibility.filter_current_fantasy_players(
        players_df, surface="mobile_api_waivers", league=league
    )
    if players_df.empty:
        return pd.DataFrame(), pd.DataFrame()

    valued = league_value_settings.apply_valuation_lens(players_df, lens, settings)
    score_field = league_value_settings.valuation_score_field(lens)
    # Percentiled against the full league-eligible pool (rostered players
    # included), matching the hero ring's denominator — see
    # _project_waiver_row's overall_rating comment in
    # services/mobile_api_service.py.
    valued["_overall_rating_col"] = player_quick_view.overall_ratings_for_pool(
        valued, score_column=score_field
    )

    # A roster read that failed raises a retryable ProviderError (never cached) instead of reading as "nobody is rostered",
    # which would list every rostered player as a free agent for the whole league for the cache window. A league that
    # really has empty rosters still answers [] and works.
    rosters = sleeper.get_rosters_checked(league_id)
    roster_player_map = {
        str(roster.get("roster_id")): tuple(
            str(pid) for pid in (roster.get("players") or []) if pid is not None
        )
        for roster in rosters
        if roster.get("roster_id") is not None
    }

    free_agents = player_state_authority.waiver_actionable_player_pool(
        valued, roster_player_map, surface="mobile_api_waivers"
    )
    if free_agents.empty:
        return valued, free_agents

    free_agents = free_agents.copy()
    free_agents["stale_free_agent"] = pd.Series(
        [rankings.is_probably_stale_free_agent(row) for row in frame_records(free_agents)],
        index=free_agents.index,
        dtype=bool,
    )
    free_agents.loc[free_agents["stale_free_agent"], ["dynasty_score", "value_score"]] = 0
    free_agents = free_agents.sort_values(["stale_free_agent", score_field], ascending=[True, False])
    # Sleeper's global trending-add signal (cross-league, last 24h — see
    # annotate_sleeper_trending_add's docstring) — folded into this cached
    # pool build too, rather than fetched once per request outside it, so a
    # cache hit skips this network call as well.
    free_agents = annotate_sleeper_trending_add(free_agents, sleeper.trending_add_rank_map())

    score_series = pd.to_numeric(free_agents.get(score_field, 0), errors="coerce").fillna(0)
    free_agents["position_rank"] = (
        free_agents.groupby("position")[score_field]
        .rank(method="first", ascending=False)
        .fillna(0)
        .astype(int)
    )
    free_agents["overall_rank"] = score_series.rank(method="first", ascending=False).fillna(0).astype(int)
    return valued, free_agents


def build_waiver_free_agent_pool_cached(
    *,
    league_id: str,
    lens: str,
    players_db_path: str,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Cached front door for the Waivers endpoint's league-wide free-agent
    pool build — resolves its own league/settings/players_df from just
    (league_id, lens, players_db_path) rather than accepting them as
    arguments, so every caller asking about the same league/lens combo
    within the same 30s window hits one cache entry instead of each
    independently re-running `apply_valuation_lens` over the whole eligible
    pool, the overall-rating percentile pass, the row-wise
    `is_probably_stale_free_agent` check, and position/overall ranking.

    Returns `(valued, free_agents)`: `valued` is the full league-eligible
    pool (rostered players included — the endpoint needs it to slice out
    the caller's own roster for team-needs/injury context), `free_agents`
    is the unowned subset with `stale_free_agent`, the Sleeper trending-add
    columns, and `position_rank`/`overall_rank` already attached. Both are
    returned as copies so a caller mutating either (e.g. adding
    `injury_replacement_fit`) never corrupts the cached entry.

    Single-flight + cache, shared across every mobile-api worker via Redis:
    see modules.redis_cache.redis_single_flight_cache and this module's own
    comment above `_build_waiver_free_agent_pool_cached`."""

    key = (league_id, lens, players_db_path, league_value_settings.league_state_fingerprint(league_id, players_db_path))
    cache_key = redis_cache.build_cache_key("waiver_free_agent_pool", *key)
    valued, free_agents = swr_cache.redis_swr_cache(
        cache_key=cache_key,
        fresh_ttl_seconds=WAIVER_POOL_TTL_SECONDS,
        stale_ttl_seconds=WAIVER_POOL_STALE_TTL_SECONDS,
        compute=lambda: _build_waiver_free_agent_pool_cached(*key),
        lock_timeout_seconds=_WAIVER_POOL_LOCK_TIMEOUT_SECONDS,
    )
    # Tag the copies with the exact cache entry they came from so downstream pure derivations
    # (modules.derived_cache) can be reused under it.
    return (
        derived_cache.tag_frame(valued.copy(), derived_cache.fingerprint("waiver_pool.valued", cache_key)),
        derived_cache.tag_frame(free_agents.copy(), derived_cache.fingerprint("waiver_pool.free_agents", cache_key)),
    )


def annotate_sleeper_trending_add(
    free_agents: pd.DataFrame,
    trending_map: dict | None = None,
) -> pd.DataFrame:
    """Attach Sleeper's GLOBAL trending-add signal to each free-agent row.

    ``trending_map`` is ``modules.sleeper.trending_add_rank_map()``'s output
    (``player_id -> {"count": int, "rank": int}``) — callers fetch it once
    per request/render (one Sleeper call) and pass it in here rather than
    this function reaching the network itself, so both the web route
    (app.py) and the mobile endpoint (services/mobile_api_service.py) share
    this exact same join instead of duplicating it.

    This is deliberately labeled "sleeper_trending_add*", not just
    "trending*" — this codebase already uses "trending" for a different,
    roster-internal signal (role/usage trend, e.g. rankings.py's "Usage
    trending up/down"). Sleeper's trending-add list is a completely
    different thing: cross-league, platform-wide add velocity over the last
    24h, NOT scoped to this league. Adds three columns, all "not trending"
    when ``trending_map`` is empty/None or a given player has no entry:
      - ``sleeper_trending_add`` (bool) — currently on Sleeper's global
        trending-add list.
      - ``sleeper_trending_add_count`` (Optional[int]) — Sleeper's own
        24h add count for this player.
      - ``sleeper_trending_add_rank`` (Optional[int]) — 1-indexed rank
        within that global list (1 = most added across all of Sleeper).
    """

    if free_agents is None or free_agents.empty or "player_id" not in free_agents.columns:
        return free_agents

    annotated = free_agents.copy()
    mapping = trending_map or {}
    player_ids = annotated["player_id"].astype(str)
    if not mapping:
        annotated["sleeper_trending_add"] = False
        annotated["sleeper_trending_add_count"] = None
        annotated["sleeper_trending_add_rank"] = None
        return annotated

    annotated["sleeper_trending_add"] = player_ids.isin(set(mapping.keys()))
    # Built as plain Python lists on an object-dtype Series (not .map(), which
    # would upcast a None/int mix to float64 and silently turn "not trending"
    # into NaN instead of a real None) — downstream readers (the web badge
    # helper below, mobile's _clean_json_value) check `is None`/truthiness
    # directly.
    annotated["sleeper_trending_add_count"] = pd.Series(
        [mapping.get(pid, {}).get("count") for pid in player_ids],
        index=annotated.index,
        dtype="object",
    )
    annotated["sleeper_trending_add_rank"] = pd.Series(
        [mapping.get(pid, {}).get("rank") for pid in player_ids],
        index=annotated.index,
        dtype="object",
    )
    return annotated


# An "elite" wire add must clear an ABSOLUTE bar, not just beat the rest of
# the wire (audit P1-2: a wire scored [6..1] used to mint the same two "Elite"
# rows as [900..600]). Preferred bar: the 0-99 overall rating the endpoint
# already percentiles against the WHOLE league-eligible pool (72 = about the
# 80th percentile at the position, a real starter-level player). Frames that
# carry no rating fall back to a plain score floor.
ELITE_MIN_OVERALL_RATING = 72
ELITE_MIN_SCORE = 50.0

_STASH_OPPORTUNITIES = {"Backup With Upside", "Starter At Risk", "Committee Back"}
_PRIORITY_SIGNAL_COLUMNS = ("priority_need_fit", "priority_value_opportunity")


def _row_number(row, *keys) -> float | None:
    for key in keys:
        try:
            value = row.get(key)
        except Exception:
            value = None
        if value is None:
            continue
        try:
            number = float(value)
        except Exception:
            continue
        if number == number:
            return number
    return None


def _clear_elite_bar(row, score: float) -> bool:
    """Absolute (not wire-relative) "elite value" bar for one candidate."""

    rating = _row_number(row, "_overall_rating_col", "overall_rating")
    if rating is not None:
        return rating >= ELITE_MIN_OVERALL_RATING
    return score >= ELITE_MIN_SCORE


_CONTENDING_POSTURES = frozenset({"contender", "fringe_contender", "win-now", "win now", "competing"})
_REBUILDING_POSTURES = frozenset({"rebuild", "rebuilding", "tank", "retool"})


def posture_lean(posture: Any) -> str:
    """``"contend"``, ``"rebuild"`` or ``""`` for a posture / GM stance string."""

    key = _safe_text(posture).strip().casefold()
    key = key.replace(" ", "_") if key.replace(" ", "_") in _CONTENDING_POSTURES | _REBUILDING_POSTURES else key
    if key in _CONTENDING_POSTURES:
        return "contend"
    if key in _REBUILDING_POSTURES:
        return "rebuild"
    return ""


def candidate_availability(row) -> tuple[bool, float, str]:
    """``(out_now, p_play, label)`` for a waiver candidate's own injury status.

    ``out_now`` is a confirmed or near-certain absence (Out, IR, PUP,
    suspended, Doubtful): he cannot fill a lineup hole this week."""

    status = _safe_text(row.get("status")).strip()
    designation = _safe_text(row.get("injury_status")).strip()
    cls = injury_status.classify(status, designation)
    label = designation if designation and designation.lower() not in {"nan", "none"} else status
    out_now = injury_status.is_unavailable(status, designation)
    return out_now, float(cls.p_play), label


# A "steal" claims he is starter-level, so it needs real production: this season's points per game at or above
# a position floor (about a startable flex-level scorer), over at least STEAL_MIN_GAMES games. No ppg on the
# row means no evidence, so no steal (the add can still rank as an ordinary Add).
STEAL_MIN_GAMES = 2
STEAL_MIN_PPG = {"QB": 12.0, "RB": 7.0, "WR": 7.0, "TE": 5.0, "K": 6.0}
STEAL_MIN_PPG_DEFAULT = 6.0


def steal_has_production(row) -> bool:
    """True when the candidate's actual season scoring backs a "starter-level" claim."""

    ppg = _row_number(row, "ppg")
    if ppg is None:
        return False
    games = _row_number(row, "games_played")
    if games is not None and games < STEAL_MIN_GAMES:
        return False
    pos = _safe_text(row.get("position")).strip().upper()
    return ppg >= STEAL_MIN_PPG.get(pos, STEAL_MIN_PPG_DEFAULT)


def free_agent_urgency(row, *, starter_level: bool, injury_cover: bool) -> tuple[int, bool]:
    """``(urgency_points, steal_available)`` for one candidate.

    Only a free agent (an instant add, no claim to wait for) earns urgency,
    from several real signals together: a starter-level add (he fills a need
    or is a bigger upgrade, by the lineup model), cover for a hurt starter,
    Sleeper's trending adds, and a game still ahead this week so he can start.
    ``steal_available`` is the strongest read: starter-level AND can start
    this week AND real season production (``steal_has_production``). The points only reorder otherwise-comparable adds."""

    if _safe_text(row.get("acquisition")) != acquisition_status.FREE_AGENT_NOW:
        return 0, False
    can_start = bool(row.get("acquisition_can_start_this_week"))
    points = 0
    points += 2 if starter_level else 0
    points += 2 if injury_cover else 0
    points += 1 if bool(row.get("sleeper_trending_add")) else 0
    points += 1 if can_start else 0
    return points, bool(starter_level and can_start and steal_has_production(row))


def waiver_recommendation(row, position_rank: int) -> tuple[str, str, str, str]:
    """ONE verdict for a waiver candidate: ``(label, tone, confidence, reason)``.

    Label and confidence come from the same branch so they cannot disagree:

    * Add   (High)   - fills a real roster need (positional depth vs starting
      requirements, injury/bye hole) or is a big lineup upgrade over the
      starter/bench player it replaces.
    * Stash (Medium/Low) - cheap upside for later: the best stash at a need
      nobody on the wire fills, elite wire value with no need today, or a
      young / contingent-role player (age alone is a long-term-format lever:
      in redraft it is not a reason to hold a bench spot).
    * Watch (Low)    - nothing to do now.

    ``position_rank`` (rank among free agents) only appears in the reason
    text; it never decides the label. Rows that never went through
    ``rank_priority_add_candidates`` carry no need signals, so their
    confidence is "" (never fabricated) and they can only be Stash or Watch.

    The verdict weighs the candidate's own availability (a player who is Out
    cannot fill a hole this week, so he is never an "Add"; a Questionable one
    keeps the label at lower confidence), the team's stance (``roster_posture``
    on the row: a contender wants help now, a rebuilding team does not spend a
    claim on a short-term veteran and values youth), the league format
    (``league_format``: dynasty holds for later, redraft does not), need,
    upgrade size, age/upside and wire competition. The reason says which of
    those moved it.
    """

    computed = any(col in row for col in _PRIORITY_SIGNAL_COLUMNS)
    pos = _safe_text(row.get("position")).strip().upper()
    score = _row_number(row, "score", "value_score") or 0.0
    age = _row_number(row, "age") or 0.0
    ppw = _row_number(row, "priority_wire_ppw", "lineup_ppw")
    opportunity = _safe_text(row.get("opportunity_label")).strip()
    posture = _safe_text(row.get("roster_posture") or row.get("posture")).strip()
    lean = posture_lean(posture)
    redraft = _safe_text(row.get("league_format")).strip().casefold() == "redraft"
    out_now, p_play, injury_label = candidate_availability(row)
    try:
        rank = int(position_rank or 0)
    except Exception:
        rank = 0

    def ctx(*lead: str) -> str:
        parts = [p for p in lead if p]
        if ppw is not None and ppw >= FILLS_NEED_MIN_PPW:
            parts.append(f"worth about +{ppw:.1f} pts/wk in your lineup")
        if age and age_profile.is_young(pos, age, legacy_max=24):
            parts.append(f"age {int(age)} with room to grow")
        elif age and age_profile.is_aging(pos, age, legacy_min=31):
            parts.append(f"age {int(age)}, short shelf life")
        if opportunity:
            parts.append(opportunity.lower())
        if rank and rank <= 3 and pos:
            parts.append(f"#{rank} {pos} on the wire")
        elif rank and pos:
            parts.append(f"only #{rank} {pos} on the wire, so less competition")
        if posture and not lean:
            parts.append(f"fits a {posture.lower()} posture")
        text = "; ".join(parts[:5])
        return text[:1].upper() + text[1:] + "." if text else ""

    if bool(row.get("stale_free_agent")) or (computed and score <= 0):
        return ("Watch", "neutral", "Low" if computed else "",
                "Stale or low value under the current lens; nothing to do now.")

    # The candidate himself is out: whatever the team needs, he cannot fill it
    # this week. Hold him only where holding makes sense (a long-term format
    # and a rebuilding team or a young / role-driven player); otherwise watch.
    if out_now:
        held = (not redraft) and bool(
            lean == "rebuild"
            or (age and age_profile.is_young(pos, age, legacy_max=26))
            or opportunity in _STASH_OPPORTUNITIES
        )
        why = (
            f"Listed {injury_label}, so he cannot fill a lineup hole this week"
            if injury_label
            else "Not available this week, so he cannot fill a lineup hole"
        )
        if held:
            tail = (
                "a contender gets nothing from him now, so only hold him if a spot is free"
                if lean == "contend"
                else "worth holding for later"
            )
            return ("Stash", "information", "Low" if computed else "", f"{why}; {tail}.")
        return ("Watch", "neutral", "Low" if computed else "", f"{why}; check back when he returns.")

    availability_note = ""
    if p_play < 1.0 and injury_label:
        availability_note = f"listed {injury_label}, so he may not play this week"
    # Real NFL schedule: a bye this week means no points until next week; a
    # bye next week or a notably soft/tough fantasy-playoff run is named too.
    schedule_note = _safe_text(row.get("schedule_note"))
    on_bye_now = bool(row.get("on_bye_now"))
    if schedule_note:
        availability_note = "; ".join(p for p in (availability_note, schedule_note) if p)
    cover_for = short_player_name(_safe_text(row.get("injury_cover_for")))
    handcuff_of = short_player_name(_safe_text(row.get("handcuff_of")))
    late = bool(row.get("late_season"))

    def softened(confidence: str) -> str:
        # An uncertain game-time status lowers a High add to Medium.
        return "Medium" if ((availability_note and confidence == "High") and (p_play < 1.0 or on_bye_now)) else confidence

    need_fit = bool(row.get("priority_need_fit")) or bool(row.get("injury_replacement_fit"))
    bigger = bool(row.get("priority_bigger_upgrade"))
    older_rebuild = bool(lean == "rebuild" and age and age_profile.is_aging(pos, age, legacy_min=29)) and not redraft  # one-season: age is not a reason on its own
    stance_note = ""
    if lean == "contend" and (need_fit or bigger):
        stance_note = "helps you now, which fits a contending team"
    elif older_rebuild and (need_fit or bigger):
        stance_note = "an older short-term fix, a weak fit for a rebuild"
    if bigger:
        conf = "Medium" if older_rebuild else softened("High")
        return ("Add", "opportunity", conf,
                ctx("Bigger lineup upgrade than the best fix at your biggest need", availability_note, stance_note))
    if need_fit:
        lead = (
            f"Direct backup to your injured {cover_for}, so he inherits the work"
            if cover_for
            else "Covers an injury hole in your lineup"
            if bool(row.get("injury_replacement_fit"))
            else f"Fills a real {pos or 'roster'} need".replace("  ", " ")
        )
        conf = "Medium" if older_rebuild else softened("High")
        return "Add", "opportunity", conf, ctx(lead, availability_note, stance_note)
    if bool(row.get("priority_stash_for_need")):
        return ("Stash", "information", "Medium",
                ctx("Best stash at your top need; nobody on the wire would start there", availability_note))
    if bool(row.get("priority_insurance")) and handcuff_of:
        if redraft:
            tail = "insurance for the playoff run" if late else "insurance if he goes down"
            lead = f"Handcuff to your {handcuff_of}: {tail}"
        else:
            lead = f"Handcuff to your {handcuff_of}: protects a dynasty asset you could not replace from the wire"
        return ("Stash", "information", "Medium", ctx(lead, availability_note))
    if bool(row.get("priority_value_opportunity")):
        lead = "Elite value on the wire, but no roster need today"
        if lean == "contend":
            lead += " (a contender can wait on this)"
        return ("Stash", "information", "Medium", ctx(lead, availability_note))
    young = bool(age and age_profile.is_young(pos, age, legacy_max=24)) and not redraft
    if young or opportunity in _STASH_OPPORTUNITIES:
        lead = "Cheap upside for later, no need today"
        conf = "Low" if computed else ""
        if lean == "rebuild" and young:
            lead = "Young upside that fits a rebuild, no need today"
            conf = "Medium" if computed else ""
        return ("Stash", "information", conf, ctx(lead, availability_note))
    return ("Watch", "neutral", "Low" if computed else "",
            ctx("Depth only; no need or value signal", availability_note))


_safe_text = league_display._safe_text


def waiver_confidence_label(row, position_rank: int) -> tuple[str, str]:
    """Confidence badge ``(label, reason)``; a view of ``waiver_recommendation``."""

    _label, _tone, confidence, reason = waiver_recommendation(row, position_rank)
    return confidence, reason if confidence else ""


def waiver_recommendation_label(row, position_rank: int) -> tuple[str, str]:
    """Add / Stash / Watch ``(label, tone)``; a view of ``waiver_recommendation``."""

    label, tone, _confidence, _reason = waiver_recommendation(row, position_rank)
    return label, tone


def default_played_ids(league: Mapping[str, Any] | None) -> set[str] | None:
    """Ids with a game this season (``players_with_games``), best effort.

    None when the league has no current week yet or the stats fetch fails:
    callers then skip the "has played" gate, as the Waivers page does."""

    try:
        week = int(((league or {}).get("settings") or {}).get("leg") or 0)
    except (TypeError, ValueError):
        week = 0
    # Between seasons Sleeper still reports last season's final week in `leg`.
    # The "has played" gate would then hide every rookie and new signing from
    # the wire all summer, so it is skipped until the league is back in season.
    if week <= 0 or league_calendar.is_offseason(league):
        return None
    try:
        stats = sleeper.get_season_player_stats(
            season=sleeper.default_player_stats_season(), retain_weekly=True
        )
    except Exception:
        return None
    return players_with_games(stats) if stats else None


def shared_waiver_adds(
    free_agents: pd.DataFrame,
    roster_df: pd.DataFrame | None,
    league_settings: dict | None,
    score_field: str,
    *,
    needed_positions: list[str] | None = None,
    needs_model: Mapping[str, Any] | None = None,
    played_ids: set[str] | None = None,
    posture: str = "",
    league: Mapping[str, Any] | None = None,
    rosters: list[Mapping[str, Any]] | None = None,
    roster_id: Any = None,
    valued: pd.DataFrame | None = None,
    max_items: int = 6,
    defense_strength: Mapping[str, Any] | None = None,
    bracket_out: bool = False,
) -> pd.DataFrame:
    """THE waiver recommendation source: every screen that names a waiver add
    (Waivers page, Today tile, league glance, push reminder, trade-idea
    waiver guardrail) ranks through here, so one player gets one answer.

    It resolves the same inputs for all of them: the lineup need model (built
    from ``valued``/``rosters``/``roster_id`` over this exact free-agent pool
    when the caller has no model of its own), the has-played gate, the team
    posture and the league format, then ranks with
    ``rank_priority_add_candidates``. Callers that already hold a richer
    need model (the Waivers page builds one with projections) pass it and
    get exactly their own model back."""

    if free_agents is None or free_agents.empty:
        return free_agents.iloc[0:0].copy() if free_agents is not None else pd.DataFrame()
    settings = league_settings or {}
    if needs_model is None and valued is not None and rosters and roster_id is not None:
        strategy = posture if posture in roster_value_model.tlm.POSTURE_WEIGHTS else roster_value_model.NEUTRAL_STRATEGY
        needs_model = roster_value_model.league_needs(
            valued=valued, rosters=rosters, league=league, settings=settings,
            score_field=score_field, strategy=strategy, pool=free_agents,
            only_roster_ids=[roster_id],  # only this roster's model is read
        ).for_roster(roster_id)
        # A model that priced no free agent at all (no per-game data behind
        # the frame) says nothing about needs; fall back to the position list.
        if needs_model is not None and not any(e.get("wire") for e in needs_model.get("positions") or ()):
            needs_model = None
    if played_ids is None:
        played_ids = default_played_ids(league)
    return rank_priority_add_candidates(
        free_agents,
        score_field=score_field,
        needed_positions=needed_positions or [],
        league_settings=settings,
        roster_df=roster_df if roster_df is not None else pd.DataFrame(),
        max_items=max_items,
        league=league,
        rosters=rosters,
        needs_model=needs_model,
        played_ids=played_ids,
        posture=posture,
        defense_strength=defense_strength,
        bracket_out=bracket_out,
        players_frame=valued,
    )


def select_top_waiver_opportunity(
    free_agents: pd.DataFrame,
    roster_df: pd.DataFrame,
    league_settings: dict | None,
    score_field: str,
    *,
    needed_positions: list[str] | None = None,
    league: Mapping[str, Any] | None = None,
    rosters: list[Mapping[str, Any]] | None = None,
    needs_model: Mapping[str, Any] | None = None,
    played_ids: set[str] | None = None,
    posture: str = "",
    roster_id: Any = None,
    valued: pd.DataFrame | None = None,
):
    if free_agents is None or free_agents.empty:
        return pd.Series(dtype="object")

    ranked = shared_waiver_adds(
        free_agents,
        roster_df,
        league_settings,
        score_field,
        needed_positions=needed_positions,
        needs_model=needs_model,
        played_ids=played_ids,
        posture=posture,
        league=league,
        rosters=rosters,
        roster_id=roster_id,
        valued=valued,
        max_items=1,
    )
    if ranked.empty:
        return pd.Series(dtype="object")
    selected = ranked.iloc[0].copy()
    kicker_required = int((league_settings or {}).get("k_count") or 0) > 0
    if (
        str(selected.get("position") or "").strip().upper() == "K"
        and kicker_required
        and bool(selected.get("priority_need_fit"))
    ):
        selected["kicker_need_fit"] = True
        selected["injury_replacement_note"] = (
            "Your lineup requires a kicker and the roster does not currently "
            "have a viable active option."
        )
    return selected


def align_headline_with_adds(needs_model: Mapping[str, Any], priority: pd.DataFrame) -> str:
    """The need headline, plus one sentence when the top Priority Add is not at
    the biggest need, saying why (so the two never seem to contradict)."""

    headline = str(needs_model.get("headline") or "")
    biggest = str(needs_model.get("biggest_need") or "").upper()
    if not biggest or priority is None or priority.empty:
        return headline
    top = priority.iloc[0]
    top_pos = str(top.get("position") or "").upper()
    if top_pos == biggest:
        return headline
    entry = next((e for e in needs_model.get("positions") or () if e.get("position") == biggest), None)
    bigger = bool(top.get("priority_bigger_upgrade"))
    if entry is None or (entry.get("wire_verdict") in (None, "unknown", "upgrade") and not bigger):
        return headline
    ppw = top.get("priority_wire_ppw")
    gain = "" if ppw is None or pd.isna(ppw) else f" (+{float(ppw):.1f} pts/wk)"
    reason = (
        f"top add is {top_pos} {top.get('name')}{gain}"
        if bool(top.get("priority_need_fit")) or bigger
        else f"top add is {top.get('name')}"
    )
    return f"{headline} So the {reason}" + ("" if reason.endswith(".") else ".")


def _roster_has_viable_kicker(roster_df: pd.DataFrame) -> bool:
    if roster_df is None or roster_df.empty:
        return False
    positions = (
        roster_df.get("position", pd.Series(dtype="object"))
        .fillna("")
        .astype(str)
        .str.upper()
    )
    kicker_rows = roster_df[positions.eq("K")].copy()
    if kicker_rows.empty:
        return False
    team_values = kicker_rows.get(
        "team",
        pd.Series("", index=kicker_rows.index),
    ).fillna("").astype(str).str.strip().str.upper()
    status_values = (
        kicker_rows.get(
            "status",
            pd.Series("", index=kicker_rows.index),
        ).fillna("").astype(str).str.strip().str.lower()
        + " "
        + kicker_rows.get(
            "injury_status",
            pd.Series("", index=kicker_rows.index),
        ).fillna("").astype(str).str.strip().str.lower()
    )
    unavailable = status_values.str.contains(
        r"\b(?:ir|out|inactive|suspended|pup|nfi)\b",
        regex=True,
    )
    return bool(
        (
            team_values.ne("")
            & ~team_values.isin({"FA", "FREE AGENT", "NONE", "N/A"})
            & ~unavailable
        ).any()
    )


def _qb_format(league_settings: dict | None) -> str:
    settings = league_settings or {}
    raw = str(settings.get("qb_format") or "").strip().casefold()
    if "super" in raw or raw in {"sf", "superflex"}:
        return "superflex"
    if "2qb" in raw or raw == "2":
        return "2qb"
    if int(settings.get("superflex_count") or 0) > 0:
        return "superflex"
    return "1qb"


def _score_series(frame: pd.DataFrame, score_field: str) -> pd.Series:
    return pd.to_numeric(frame.get(score_field, 0), errors="coerce").fillna(0.0)


def players_with_games(season_stats: Mapping[str, Any] | None) -> set[str]:
    """Player ids with at least one game recorded this season."""

    out: set[str] = set()
    for pid, row in (season_stats or {}).items():
        if not isinstance(row, Mapping):
            continue
        weekly = row.get("weekly")
        if weekly:
            played = any(
                isinstance(e, Mapping) and float(e.get("games_played", 1) or 0) > 0 for e in weekly
            )
        else:
            played = float(row.get("games_played", 0) or 0) > 0
        if played:
            out.add(str(pid))
    return out


def _value_is_backed(row: Mapping[str, Any]) -> bool:
    """A high value score is only "elite" when something current stands behind it: real starter-level production this season, or
    a young player the position's age curve still expects to grow. An old player scoring below a starter's pace has value from
    past seasons only. Rows with no production figure are not second-guessed."""

    if _row_number(row, "ppg") is None:
        return True
    if steal_has_production(row):
        return True
    age = _row_number(row, "age")
    position = _safe_text(row.get("position")).strip().upper()
    return bool(age and age_profile.is_young(position, age, legacy_max=26))


# Values within this share of each other count as a tie (the band the ranker already sorts by when no lineup model is present).
NEAR_TIE_SHARE = 0.05

# Points per game only means something over a real sample: the same four-game bar the value-trend and rank displays use.
BEATEN_BY_MIN_GAMES = 4


def _beaten_by(frame: pd.DataFrame, scores: pd.Series, *, include_unavailable: bool = False) -> dict[str, set[str]]:
    """``player_id -> ids of free agents at his position who beat him on BOTH value and production`` (this season's points per
    game over at least ``BEATEN_BY_MIN_GAMES`` games). A missing figure neither beats nor is beaten, so a player is only listed
    on real evidence. A free agent who cannot play (out, on IR, suspended, no team) never beats a healthy one, unless
    ``include_unavailable`` (a stash is a bet on the future)."""

    if frame is None or frame.empty or "player_id" not in frame.columns or "ppg" not in frame.columns:
        return {}
    ppg = pd.to_numeric(frame["ppg"], errors="coerce")
    games = pd.to_numeric(frame["games_played"], errors="coerce") if "games_played" in frame.columns else pd.Series(float("nan"), index=frame.index)
    position = frame["position"].astype(str).str.upper() if "position" in frame.columns else pd.Series("", index=frame.index)
    pids = frame["player_id"].astype(str)
    team = frame["team"].astype(str).str.strip().str.upper() if "team" in frame.columns else pd.Series("X", index=frame.index)
    records = frame.to_dict("records")
    can_play = {
        i: bool(team.at[i] not in {"", "FA", "NONE", "NAN"} and not candidate_availability(rec)[0])
        for i, rec in zip(frame.index, records)
    }
    out: dict[str, set[str]] = {}
    for _pos, group in position.groupby(position):
        idx = [i for i in group.index if not pd.isna(ppg.at[i])]
        beaters = [j for j in idx if games.at[j] >= BEATEN_BY_MIN_GAMES and (include_unavailable or can_play[j])]
        for i in idx:
            better = {pids.at[j] for j in beaters if j != i and scores.at[j] > scores.at[i] and ppg.at[j] > ppg.at[i]}
            if better:
                out[pids.at[i]] = better
    return out


def rank_priority_add_candidates(
    free_agents: pd.DataFrame,
    *,
    score_field: str,
    needed_positions: list[str] | None,
    league_settings: dict | None,
    roster_df: pd.DataFrame | None,
    max_items: int = 6,
    league: Mapping[str, Any] | None = None,
    rosters: list[Mapping[str, Any]] | None = None,
    needs_model: Mapping[str, Any] | None = None,
    played_ids: set[str] | None = None,
    posture: str = "",
    defense_strength: Mapping[str, Any] | None = None,
    bracket_out: bool = False,
    players_frame: pd.DataFrame | None = None,
) -> pd.DataFrame:
    """Order Priority Adds for THIS roster — not bare dynasty-score tops.

    Preserves Best Available as a separate Snapshot surface. Uses existing
    TeamNeedsAssessment outputs + score/injury flags. Does not invent a new
    opaque score.

    ``needs_model`` (``roster_value_model.assess_needs`` output, optional) is
    the ONE source of truth for "what does this roster need": when given, a
    free agent "fills a need" only if the lineup model says he adds at least
    ``FILLS_NEED_MIN_PPW`` points per week at a position the model lists as a
    need, need-fit adds are ordered by the model's own need order (weakest
    position first) and then by those marginal lineup points, and the best
    stash at the top need is kept on the board when nobody on the wire would
    actually start there. Without it (model unavailable) the older
    positions-list behaviour applies.

    ``played_ids`` (optional, from ``players_with_games``): when given, a player
    with no game this season is never a Priority Add. A value score alone must
    not recommend someone who has not scored a point (coridian_, 2026-11-08).

    ``posture`` (the GM stance / auto posture key, optional) and the league
    format from ``league_settings`` are stamped on every returned row
    (``roster_posture`` / ``league_format``) so ``waiver_recommendation`` and
    every surface reading the row weigh the same stance and format. A
    candidate who is himself Out (or Doubtful) never fills a need or a bigger
    upgrade: in a long-term format he can still be a value stash, in redraft
    he is not actionable at all.

    `league`/`rosters` (both optional, for callers that already have them —
    the real Waivers endpoint does) let this detect a pre-/mid-draft league
    via modules.league_maturity.build_league_evidence's own
    roster_population_ratio — see the kicker-suppression comment below for
    why this matters specifically for the kicker-need signal.
    """

    if free_agents is None or free_agents.empty or max_items <= 0:
        return free_agents.iloc[0:0].copy() if free_agents is not None else pd.DataFrame()

    # Production candidate builders publish this canonical decision.  Keep the
    # ranker defensive when it receives a complete raw player record, while
    # preserving small internal/test frames that intentionally contain only
    # already-vetted ranking inputs.
    if "waiver_actionable" in free_agents.columns:
        candidates = free_agents[
            free_agents["waiver_actionable"].fillna(False).astype(bool)
        ].copy()
    elif {"team", "status", "active"}.issubset(free_agents.columns):
        candidates = player_state_authority.filter_waiver_actionable_players(free_agents)
    else:
        candidates = free_agents.copy()
    if "acquisition" in candidates.columns:
        # A player whose game has kicked off is locked until the league's next
        # waiver clear day (modules.acquisition_status): not an add this week.
        candidates = candidates[candidates["acquisition"] != acquisition_status.LOCKED_UNTIL_WAIVERS].copy()
    if candidates.empty:
        return candidates
    # Never recommend a player with no recorded NFL game unless real news backs him (modules.waiver_never_played).
    # Survivors with zero games carry ``zero_game_news``: the one clause the card shows as his reason.
    candidates = waiver_never_played.gate(candidates, players=players_frame)
    if candidates.empty:
        return candidates
    settings = league_settings or {}
    # Context the lineup model cannot see: the player directly behind one of
    # YOUR injured starters / studs, and the real NFL schedule (byes, playoff
    # weeks). Pure additive columns; a missing input leaves them empty.
    candidates = waiver_context.annotate_insurance(candidates, roster_df, score_field)
    if league is not None:
        try:
            candidates = waiver_context.annotate_schedule(
                candidates, league, season=sleeper.default_player_stats_season(), defense_strength=defense_strength,
                bracket_out=bracket_out,
            )
        except Exception:
            pass
    needed = {
        str(pos).upper()
        for pos in (needed_positions or [])
        if str(pos).upper()
    }
    positions = (
        candidates.get("position", pd.Series("", index=candidates.index))
        .fillna("")
        .astype(str)
        .str.upper()
    )
    scores = _score_series(candidates, score_field)
    stale = candidates.get(
        "stale_free_agent",
        pd.Series(False, index=candidates.index, dtype="bool"),
    ).fillna(False)
    injury_fit = candidates.get(
        "injury_replacement_fit",
        pd.Series(False, index=candidates.index, dtype="bool"),
    ).fillna(False)
    # rankings.opportunity_profile() sets workload_trend="Blocked" as the
    # fallback tier of its own opportunity hierarchy (below Buried Depth/
    # Handcuff/Committee Back/etc.) precisely for players with no live path
    # to snaps right now — the same value the Player Detail screen renders
    # as "Role trending down — Blocked". value_score/dynasty_score are
    # long-horizon (draft capital, age curve) and can stay high for a young
    # former-high-pick player years after their real-world role has
    # collapsed; without this gate that legacy value score alone was enough
    # to clear the "elite wire value" cutoff below and surface a 0%-snap,
    # role-blocked player (e.g. Audric Estime, RB) as a Priority Add. A
    # candidate whose opportunity genuinely reopens (e.g. the player ahead
    # of them gets hurt) is re-labeled out of "Blocked" upstream in
    # rankings.py on the next refresh, so gating on this column does not
    # punish real opportunity swings — only players rankings.py itself has
    # already judged to have no current role.
    role_blocked = (
        candidates.get(
            "workload_trend",
            pd.Series("", index=candidates.index, dtype="object"),
        )
        .fillna("")
        .astype(str)
        .str.strip()
        .str.casefold()
        == "blocked"
    )

    # coridian_, 2026-10-20, screenshot: a league that "hasn't even
    # drafted" surfaced 5 kickers at the top of Priority Adds.
    # _roster_has_viable_kicker(roster_df) correctly returns False for a
    # genuinely empty roster — but a pre-/mid-draft roster is ALSO empty,
    # for a completely different reason (nothing's been picked yet, not
    # "the user forgot a kicker"). A naive roster-SIZE cutoff (tried first,
    # reverted) broke a real, intentional case: a roster that's otherwise
    # mostly filled but genuinely missing only a kicker correctly gets
    # recommended one regardless of its exact size. The real signal is
    # LEAGUE-wide, not single-roster: modules.league_maturity's own
    # roster_population_ratio (already shipped, already tested, already
    # used by the Streamlit app's own startup-mode detection — just never
    # wired into this endpoint) checks what fraction of EVERY roster in
    # the league has any players at all, which correctly tells "the whole
    # league hasn't drafted yet" apart from "my team specifically is
    # missing just a kicker" without needing per-user draft-status
    # plumbing. league/rosters are optional here so existing callers that
    # don't have full league context keep their current behavior.
    league_is_pre_draft = False
    if league is not None or rosters is not None:
        evidence = league_maturity.build_league_evidence(league=league, rosters=rosters)
        league_is_pre_draft = bool(
            evidence.get("roster_count")
        ) and evidence.get("roster_population_ratio", 1.0) < 0.5

    kicker_required = int(settings.get("k_count") or 0) > 0
    has_viable_kicker = _roster_has_viable_kicker(
        roster_df if roster_df is not None else pd.DataFrame()
    )
    suppress_kickers = not (
        kicker_required and not has_viable_kicker and not league_is_pre_draft
    )
    qb_format = _qb_format(settings)
    league_format = _safe_text(settings.get("league_format")).strip()
    redraft = league_format.casefold() == "redraft"

    model_positions = list((needs_model or {}).get("positions") or [])
    use_model = needs_model is not None and bool(model_positions)
    need_rank: dict[str, int] = {}
    wire_ppw: dict[str, float] = {}
    stash_ids: dict[str, str] = {}
    bigger_ids: set[str] = set()
    if use_model:
        bigger_ids = {str(o["player_id"]) for o in needs_model.get("outsized_adds") or ()}
        for entry in model_positions:
            for option in entry.get("wire") or ():
                wire_ppw[str(option["player_id"])] = float(option["ppw"])
            if entry.get("tier") in ("primary", "secondary"):
                need_rank[str(entry["position"]).upper()] = len(need_rank)
        top_need = next((e for e in model_positions if e.get("tier") in ("primary", "secondary")), None)
        if top_need is not None and top_need.get("wire_verdict") in ("marginal", "none"):
            if top_need.get("wire_verdict") == "marginal" and top_need.get("wire"):
                stash_ids[str(top_need["wire"][0]["player_id"])] = str(top_need["position"]).upper()
            elif top_need.get("stash"):
                stash_ids[str(top_need["stash"]["player_id"])] = str(top_need["position"]).upper()

    # Starters the lineup model says are out and would start if healthy, by position (their names, lowercase).
    lost_starter_ids: dict[str, set[str]] = {}
    lost_starters: dict[str, set[str]] = {}
    if use_model:
        for entry in model_positions:
            ids = {str(i) for i in entry.get("injured_starter_ids") or () if str(i)}
            if ids:
                lost_starter_ids[str(entry["position"]).upper()] = ids
            names = {_safe_text(n).strip().casefold() for n in entry.get("injured_starters") or () if _safe_text(n).strip()}
            if names:
                lost_starters[str(entry["position"]).upper()] = names

    has_played = (
        candidates["player_id"].astype(str).isin(played_ids)
        if played_ids is not None and "player_id" in candidates.columns
        else pd.Series(True, index=candidates.index)
    )
    positive = candidates[(~stale) & (~role_blocked) & (scores > 0) & has_played].copy()
    if positive.empty:
        return candidates.iloc[0:0].copy()

    pos_scores = _score_series(positive, score_field)
    beaten_by = _beaten_by(positive, pos_scores)
    # A stash is a bet on the future, so an injured but better player may still win it.
    stash_beaten_by = _beaten_by(positive, pos_scores, include_unavailable=True)
    by_pid = {str(r.get("player_id")): r for r in positive.to_dict("records")}

    def value_backed(pid: str) -> bool:
        return _value_is_backed(by_pid.get(pid) or {})

    # A stash is a bet on the future, so it must be a real one: not a player another free agent beats on every number, and
    # not an old player with no production this season (value alone is a long-horizon number). The best free agent who
    # beats him takes the stash instead.
    for sid, spos in list(stash_ids.items()):
        if sid in by_pid and sid not in stash_beaten_by and value_backed(sid):
            continue
        del stash_ids[sid]
        better = [b for b in stash_beaten_by.get(sid, ()) if b not in stash_beaten_by and value_backed(b)]
        if better:
            stash_ids[max(better, key=lambda b: float(pos_scores.get(positive.index[positive["player_id"].astype(str) == b][0], 0.0)))] = spos
    # A stash at a position the team needs now: players whose value is within the near-tie band of the pick count as equal,
    # and among equals the one who scores more takes it (value alone cannot tell them apart, production can).
    for sid, spos in list(stash_ids.items()):
        base_row = by_pid.get(sid)
        base_value = _row_number(base_row or {}, score_field)
        if base_row is None or base_value is None:
            continue
        near = [
            r for pid, r in by_pid.items()
            if r.get("position") == base_row.get("position")
            and pid not in stash_beaten_by and value_backed(pid)
            and (_row_number(r, score_field) or 0.0) >= base_value * (1.0 - NEAR_TIE_SHARE)
            and (_row_number(r, "games_played") or 0.0) >= BEATEN_BY_MIN_GAMES
            and _row_number(r, "ppg") is not None
        ]
        best = max(near, key=lambda r: (_row_number(r, "ppg") or 0.0, _row_number(r, score_field) or 0.0), default=None)
        if best is not None and str(best.get("player_id")) != sid and (_row_number(best, "ppg") or 0.0) > (_row_number(base_row, "ppg") or 0.0):
            del stash_ids[sid]
            stash_ids[str(best.get("player_id"))] = spos
    # Exceptional wire value: top overall FA or clearly above the featured pack.
    top_cutoff = float(pos_scores.quantile(0.85)) if len(pos_scores) >= 4 else float(pos_scores.max())
    overall_rank = pos_scores.rank(ascending=False, method="first")

    need_fit = []
    insurance_flags: list[bool] = []
    urgency_values: list[int] = []
    steal_flags: list[bool] = []
    edge_values: list[int] = []
    stash_flags: list[bool] = []
    bigger_flags: list[bool] = []
    value_opportunity = []
    elite_flags: list[bool] = []
    actionable = []
    cover_kept: list[str] = []
    skill_needs = (set(need_rank) if use_model else needed) - {"QB", "TE", "K"}
    # One records pass instead of a per-candidate ``.loc[idx]`` Series build (up to three per row:
    # each is a mixed-dtype row copy that dominated this loop).
    records = positive.to_dict("records")
    for row_number, idx in enumerate(positive.index):
        row = records[row_number]
        position = str(positive.at[idx, "position"] or "").upper()
        score = float(pos_scores.at[idx])
        injured = bool(injury_fit.at[idx] if idx in injury_fit.index else False)
        pid = str(positive.at[idx, "player_id"]) if "player_id" in positive.columns else ""
        if use_model and position in {"QB", "RB", "WR", "TE"}:
            # The model's own verdict: a need position, and this player is a
            # priced add worth real lineup points there.
            injured = False
            is_need = position in need_rank and wire_ppw.get(pid, 0.0) >= FILLS_NEED_MIN_PPW
        else:
            is_need = position in needed or injured
        if position == "K":
            is_need = bool(kicker_required and not has_viable_kicker)
        is_elite_value = bool(
            (overall_rank.at[idx] <= 2 or score >= top_cutoff)
            and _clear_elite_bar(row, score)
            # Not "elite wire value" when another free agent at his position is better on both value and production.
            and pid not in beaten_by
            and value_backed(pid)
        )
        if position in {"QB", "TE"} and position not in (need_rank if use_model else needed) and not injured:
            is_need = False
            # Do not let covered QB/TE displace true skill-position needs.
            if skill_needs:
                is_elite_value = False
            elif position == "QB" and qb_format == "1qb":
                # Adequate 1QB rooms: ordinary QBs are not Priority Adds.
                is_elite_value = False
            elif position == "TE":
                is_elite_value = bool(
                    overall_rank.at[idx] <= 1 and score >= top_cutoff and _clear_elite_bar(row, score)
                )
            else:
                # Superflex without a true QB need: only exceptional wire QB value.
                is_elite_value = bool(
                    overall_rank.at[idx] <= 2 and score >= top_cutoff and _clear_elite_bar(row, score)
                )
        if position == "K" and suppress_kickers:
            is_need = False
            is_elite_value = False
        is_stash = bool(use_model and pid in stash_ids and not is_need)
        # The shared model's "bigger upgrade than your need" (roster_value_model.
        # outsized_adds): always actionable and ranked first, whatever its tag.
        is_bigger = bool(use_model and pid in bigger_ids)
        cover_for = _safe_text(row.get("injury_cover_for"))
        handcuff_of = _safe_text(row.get("handcuff_of"))
        if cover_for and position in {"QB", "RB", "WR", "TE"}:
            # The player directly behind one of YOUR ruled-out starters inherits
            # his work: a real need regardless of what the wire-wide model priced.
            # But only a lost STARTER leaves a hole: when the lineup model has a
            # healthy lineup without the hurt player (a bench or IR body, or a
            # starter already replaced), his backup fills nothing. And a backup
            # another free agent beats on both value and production does not fill
            # a hole better than that free agent would.
            cover_id = _safe_text(row.get("injury_cover_for_id"))
            if not use_model:
                hurt_is_starter = True
            elif cover_id and position in lost_starter_ids:
                hurt_is_starter = cover_id in lost_starter_ids[position]  # ids when the model has them: two players can share a name
            else:
                hurt_is_starter = cover_for.strip().casefold() in lost_starters.get(position, set())
            if hurt_is_starter and pid not in beaten_by:
                is_need = True
            elif not is_need:
                cover_for = ""
        is_insurance = bool(
            handcuff_of
            and not is_need
            and not (posture_lean(posture) == "rebuild" and redraft)
        )
        if candidate_availability(row)[0]:
            # He is out himself: he cannot fill a hole this week. Only a
            # long-term format keeps him on the board, as a value stash.
            is_need = is_bigger = is_stash = False
            injured = False
            is_insurance = False
            is_elite_value = bool(is_elite_value and not redraft)
        cover_kept.append(cover_for)
        urgency, steal = free_agent_urgency(
            row,
            starter_level=bool((is_need or is_bigger) and not candidate_availability(row)[0]),
            injury_cover=bool(cover_for or injured),
        )
        urgency_values.append(urgency)
        steal_flags.append(steal)
        insurance_flags.append(is_insurance)
        edge_values.append(int(_row_number(row, "playoff_edge") or 0))
        bigger_flags.append(is_bigger)
        stash_flags.append(is_stash)
        need_fit.append(is_need)
        value_opportunity.append(bool(is_elite_value and not is_need and not is_stash))
        elite_flags.append(bool(is_elite_value))
        actionable.append(bool(is_need or is_elite_value or is_stash or is_bigger or is_insurance))

    positive = positive.copy()
    # The depth-chart link survives only where it really leaves a hole (the reason text reads this column).
    positive["injury_cover_for"] = cover_kept
    positive["priority_need_fit"] = need_fit
    positive["priority_value_opportunity"] = value_opportunity
    positive["priority_actionable"] = actionable
    positive["_elite_value"] = elite_flags
    positive["_priority_score"] = pos_scores
    positive["_injury_fit"] = injury_fit.reindex(positive.index).fillna(False)
    positive["roster_posture"] = _safe_text(posture).strip()
    positive["league_format"] = league_format
    positive["priority_stash_for_need"] = stash_flags
    positive["priority_insurance"] = insurance_flags
    positive["_playoff_edge"] = edge_values
    positive["_fa_urgency"] = urgency_values
    positive["steal_available"] = steal_flags
    positive["priority_bigger_upgrade"] = bigger_flags
    positive["priority_wire_ppw"] = [
        wire_ppw.get(str(pid)) for pid in positive["player_id"]
    ] if "player_id" in positive.columns else None
    positive = positive[positive["priority_actionable"]].copy()
    if positive.empty:
        return positive

    if use_model:
        # The model's need order (weakest position first), then the lineup
        # points the add is worth, then value. A stash for the top need (when
        # nobody there would start) follows the real need adds.
        positive["_need_rank"] = [
            need_rank.get(str(pos).upper(), 99) if fit else 99
            for pos, fit in zip(positive["position"], positive["priority_need_fit"])
        ]
        positive["_ppw"] = pd.to_numeric(positive["priority_wire_ppw"], errors="coerce").fillna(-1.0)
        # Bigger-than-the-need adds lead, among themselves by lineup points.
        positive["_bigger_ppw"] = positive["_ppw"].where(positive["priority_bigger_upgrade"], -2.0)
        # Late season, a friendlier playoff stretch breaks a near-tie in lineup
        # points (within half a point a week): the same pts/wk, a better path.
        positive["_ppw_band"] = (positive["_ppw"] * 2).round() / 2
        sort_keys = ["_bigger_ppw", "priority_need_fit", "priority_stash_for_need", "_need_rank", "_fa_urgency", "_ppw_band",
                     "_playoff_edge", "_ppw", "priority_insurance", "priority_value_opportunity", "_priority_score"]
        sort_ascending = [False, False, False, True, False, False, False, False, False, False, False]
    else:
        # Scores within 5% of the best count as a tie, so a friendlier playoff
        # stretch only breaks near-ties (never outranks a clearly better player).
        top_score = max(float(positive["_priority_score"].max()), 1.0)
        positive["_score_band"] = (positive["_priority_score"] / (NEAR_TIE_SHARE * top_score)).round()
        sort_keys = ["_injury_fit", "priority_need_fit", "_score_band", "_fa_urgency", "_playoff_edge", "priority_insurance",
                     "priority_value_opportunity", "_priority_score"]
        sort_ascending = [False] * len(sort_keys)
    positive = positive.sort_values(sort_keys, ascending=sort_ascending)

    # One open slot, one answer: once the board holds the best pick for each open lineup slot at a position, further candidates
    # for that same slot are not needs any more (they stay on the full Waivers list, they just do not repeat the board).
    # Open slots come from the lineup model (starters minus healthy players) and, for a kicker, from the league's K count.
    slot_capacity: dict[str, int] = {}
    if use_model:
        for entry in model_positions:
            if entry.get("tier") in ("primary", "secondary") or str(entry.get("position")).upper() in lost_starters:
                open_slots = int(entry.get("starters") or 1) - int(entry.get("healthy_count") or 0)
                slot_capacity[str(entry["position"]).upper()] = max(1, open_slots)
    slot_capacity["K"] = max(1, int(settings.get("k_count") or 1))
    filled_slots: dict[str, int] = {}
    demoted: list = []
    for idx, row in positive.iterrows():
        if not row.get("priority_need_fit"):
            continue
        pos = str(row.get("position") or "").upper()
        cap = slot_capacity.get(pos)
        if cap is None:
            continue
        if filled_slots.get(pos, 0) >= cap:
            demoted.append(idx)
        else:
            filled_slots[pos] = filled_slots.get(pos, 0) + 1
    if demoted:
        # He is no longer a need, but whatever else he is still counts: a top free agent stays on the board on his own value,
        # and takes the place that value earns rather than the one the need gave him.
        positive.loc[demoted, "priority_need_fit"] = False
        if "_need_rank" in positive.columns:
            positive.loc[demoted, "_need_rank"] = 99
        # A kicker is only worth his lineup slot (no trade or future value), so a spare one is never "elite value".
        positive.loc[demoted, "_elite_value"] = (
            positive["_elite_value"] & positive["position"].astype(str).str.upper().ne("K")).loc[demoted]
        positive.loc[demoted, "priority_value_opportunity"] = (positive["_elite_value"] & ~positive["priority_stash_for_need"]).loc[demoted]
        keep = (positive["priority_stash_for_need"] | positive["priority_bigger_upgrade"] | positive["priority_insurance"]
                | positive["_elite_value"])
        positive.loc[demoted, "priority_actionable"] = keep.loc[demoted]
        positive = positive[positive["priority_actionable"]].sort_values(sort_keys, ascending=sort_ascending)

    # Soft diversity: prefer decision utility across rooms without a rigid 1-of-each rule.
    selected_indices: list = []
    position_counts: dict[str, int] = {}
    soft_cap = 2
    chosen_pids: set[str] = set()
    for idx, row in positive.iterrows():
        position = str(row.get("position") or "").upper()
        count = position_counts.get(position, 0)
        if (
            not row.get("priority_insurance")  # a handcuff protects YOUR player: a better stranger does not replace him
            and beaten_by.get(str(row.get("player_id")))
            and beaten_by[str(row.get("player_id"))] & chosen_pids
        ):
            # A better free agent at his position is already on the board: he adds nothing beside him.
            continue
        exceptional = bool(row.get("priority_need_fit")) or bool(row.get("_injury_fit"))
        if count >= soft_cap and not (
            exceptional and count < soft_cap + 1 and qb_format != "1qb" and position == "QB"
        ):
            # Allow a third same-position pick only for true need/injury, and never
            # flood 1QB boards with ordinary QBs (already demoted above).
            if count >= soft_cap and not (exceptional and position != "QB"):
                if count >= soft_cap + 1:
                    continue
                if position == "QB" and qb_format == "1qb":
                    continue
                if not exceptional:
                    continue
        selected_indices.append(idx)
        chosen_pids.add(str(row.get("player_id")))
        position_counts[position] = count + 1
        if len(selected_indices) >= max_items:
            break

    if len(selected_indices) < max_items:
        for idx in positive.index:
            if idx in selected_indices:
                continue
            if beaten_by.get(str(positive.at[idx, "player_id"])) and not positive.at[idx, "priority_insurance"]:
                continue  # filling the board never re-adds a player another free agent beats on value and production
            selected_indices.append(idx)
            if len(selected_indices) >= max_items:
                break

    result = positive.loc[selected_indices].copy()
    drop_cols = [col for col in ("_priority_score", "_elite_value", "_injury_fit", "_need_rank", "_ppw", "_ppw_band", "_playoff_edge", "_score_band", "_fa_urgency") if col in result.columns]
    if drop_cols:
        result = result.drop(columns=drop_cols)
    return result.reset_index(drop=True)
