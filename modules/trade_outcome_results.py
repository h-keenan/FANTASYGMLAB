"""Trade Outcomes — quiet "did it actually work?" result computation.

Separate, deliberately quiet sequel to modules/push_triggers.py's existing
"did this trade happen?" follow-up loop. That loop only asks whether a
shared trade was made (yes/no/didn't send/still pending) — it says nothing
about whether the trade was actually *good* for the user once it's had time
to play out. Per coridian_'s explicit brief: build the real follow-up, but
keep it quiet — no new push notification, no new popup. This module owns
only the *computation*; results are exposed exclusively through a pull-based
mobile endpoint (GET /v1/trade-outcomes/history in
services/mobile_api_service.py) that the mobile Trade History screen reads
when the user goes looking. Nothing here ever sends a push or triggers any in-app prompt.

Standalone Render Cron Job (scripts/run_trade_outcome_result_sweep.py, see
render.yaml's fantasygm-lab-trade-outcome-result-sweep entry), same
"own minimal service-role Supabase access" pattern modules/push_triggers.py
and modules/revenuecat_webhook.py already use — a bug here can't affect the
push-trigger sweep or vice versa. Run on its own daily schedule (not the
push sweep's */30 * * * *) because, unlike that sweep, a real run here loads
the full player rankings table and a season of Sleeper weekly stats — both
already-cached, but there's no reason to pay even the cache-hit cost every
30 minutes for a job that, by definition, only ever has new work once a
trade crosses a multi-week delay.

What gets evaluated:
    Only trade_outcomes rows the user themselves confirmed really happened
    (outcome == 'yes'), and only once RESULT_DELAY_DAYS have passed since
    that confirmation — "a few weeks", not immediately, so there's actually
    real production/valuation signal to look at (see module docstring on
    modules.player_projections for the same "don't claim precision you
    don't have" ethos this follows). Each row is evaluated **once**:
    result_computed_at is stamped whether or not a real verdict could be
    reached, so a permanently-unresolvable row (e.g. shared before this
    schema addition, so it carries no player_id) is never retried forever.

Data backing the comparison (both real, both already flowing through this
codebase — nothing fabricated):
    1. Value-score trend — trade_summary now optionally carries each
       tracked asset's player_id and the value_score visible to the user at
       share time (under whichever valuation_lens they had selected), via
       mobile/src/components/TradeSharePreviewModal.tsx. This sweep
       re-values the same players under the *same* lens (see
       modules.league_value_settings) and compares baseline vs current.
    2. Real production — what the trade did to the lineup (see
       lineup_effect_after_trade): per week since the trade, the best legal
       lineup with the received players against the same roster with them
       out and the sent players back, on the league's own points from its
       weekly matchups. The per-player PPR rows (get_season_player_stats)
       only decide whether enough games have been played. With no roster or
       league to work a lineup from there is no points verdict, never a sum
       of everyone's PPR points; value-score trend is secondary context.

Both signals are optional and independently gated — a row with only one
signal (e.g. a player_id present but no season stats yet) still gets a
low-confidence verdict from whichever signal exists; a row with neither
gets no verdict at all (status="insufficient_data"), which the mobile
Trade History screen simply renders without a result section. No verdict
is ever forced.

Feeding this back into trade recommendations (modules.trade_ideas) is
deliberately NOT done here. This tracking mechanism is brand new — at
launch there is no accumulated history of computed results for any user,
let alone enough per trade-type (buy-low/sell-high/consolidation) to
honestly say "this type of trade tends to work out for you." Wiring
fabricated pattern-recognition off of one or two data points would be
exactly the kind of dishonest verdict this module is built to avoid.
Once real volume accumulates, a future pass can look at
result_summary.verdict grouped by trade_summary shape and feed a real
signal back in — this module just needs to keep running long enough first.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Mapping

import pandas as pd
from modules import supabase_http

from modules import app_config, team_eval, league_settings_check, league_value_settings, player_eligibility, rankings, season_clock, sleeper
from modules.coerce import float_nan_to_none

PLAYERS_DB_PATH = "data/players.db"
TRADE_OUTCOMES_TABLE = "trade_outcomes"
DEFAULT_LENS = league_value_settings.DEFAULT_VALUATION_LENS

# "A few weeks", per the brief — long enough for real production data to
# exist, short enough that the user still remembers the trade when they see
# a result. Independent of, and much longer than, the existing 20h
# "did this happen?" follow-up delay in modules.push_triggers — this sweep
# never touches that constant or that sweep's behavior.
RESULT_DELAY_DAYS = 28
MAX_WEEKS_CONSIDERED = 8
# Only games played after the trade count. Until this many exist (the whole
# offseason, or a trade made in the last week of the season) there is no
# verdict, only a plain "not yet" that the sweep keeps re-checking.
MIN_GAMES_AFTER_TRADE = 2
# Stamped on every summary written by the games-after-the-trade rule. A "ready"
# summary without it was made from a player's most recent games whatever the
# date, so it can be last season's games from before the trade: readers treat
# it as not yet judged (current_result_summary) and the sweep redoes it.
RESULT_BASIS_VERSION = 3
# Version 3 judges the production half by the lineup (see lineup_effect_after_trade), not by a raw sum of the traded
# players' PPR points. A stored version 2 verdict is a raw sum: the sweep redoes it quietly (no push is ever sent from
# this sweep) and readers show it as stored until then, labelled PPR because it has no `basis`.
LINEUP_BASIS = "lineup"

# Thresholds below which a delta reads as noise rather than a real signal —
# deliberately conservative so a marginal edge doesn't get dressed up as a
# confident verdict.
PRODUCTION_THRESHOLD_PER_WEEK = 2.5  # net PPR pts/week edge
VALUE_DELTA_THRESHOLD_PCT = 8.0  # net value_score % edge


def _safe_text(value: Any, default: str = "") -> str:
    if value is None:
        return default
    text = str(value).strip()
    return text if text else default


@dataclass(frozen=True)
class ResultSweepConfig:
    url: str = ""
    service_role_key: str = ""

    @property
    def configured(self) -> bool:
        return bool(self.url and self.service_role_key)


def load_result_sweep_config(*, environ: dict | None = None, secrets: Any = None) -> ResultSweepConfig:
    """Own config loader (not modules.push_triggers.load_push_trigger_config)
    — same reasoning as that module's own docstring: this runs as its own
    standalone cron process, so a bug in one job's config handling can't
    reach the other's."""

    return ResultSweepConfig(
        url=app_config.config_value("SUPABASE_URL", environ=environ, secrets=secrets),
        service_role_key=app_config.config_value("SUPABASE_SERVICE_ROLE_KEY", environ=environ, secrets=secrets),
    )


def _headers(config: ResultSweepConfig, *, prefer: str = "") -> dict[str, str]:
    headers = {
        "apikey": config.service_role_key,
        "Authorization": f"Bearer {config.service_role_key}",
        "Content-Type": "application/json",
    }
    if prefer:
        headers["Prefer"] = prefer
    return headers


def fetch_pending_trade_outcome_results(config: ResultSweepConfig) -> list[dict[str, Any]]:
    """Confirmed ('yes') trade_outcomes rows old enough to evaluate and not
    yet computed (service-role, cross-user)."""

    if not config.configured:
        return []
    cutoff = (datetime.now(timezone.utc) - timedelta(days=RESULT_DELAY_DAYS)).isoformat()
    try:
        response = supabase_http.get(
            f"{config.url}/rest/v1/{TRADE_OUTCOMES_TABLE}",
            headers=_headers(config),
            params={
                "select": "id,user_id,league_id,trade_summary,outcome_recorded_at",
                "outcome": "eq.yes",
                # Not yet judged, or judged by the old rule (a verdict with no basis_version).
                "or": (
                    "(result_computed_at.is.null,"
                    "and(result_summary->>status.eq.ready,result_summary->>basis_version.is.null),"
                    f"and(result_summary->>status.eq.ready,result_summary->>basis_version.neq.{RESULT_BASIS_VERSION}))"
                ),
                "outcome_recorded_at": f"lte.{cutoff}",
            },
            timeout=15,
        )
    except Exception:
        return []
    if response.status_code >= 400:
        return []
    try:
        rows = response.json()
    except Exception:
        return []
    return [row for row in rows if isinstance(row, Mapping)] if isinstance(rows, list) else []


def store_trade_outcome_result(
    config: ResultSweepConfig, *, outcome_id: str, result_summary: dict[str, Any], final: bool = True
) -> None:
    """Stamp the computed (or permanently inconclusive) result. Never
    retried again once this succeeds, unless it is not `final`: a "waiting"
    summary is stored with no result_computed_at so the next sweep looks again."""

    if not config.configured or not outcome_id:
        return
    try:
        supabase_http.patch(
            f"{config.url}/rest/v1/{TRADE_OUTCOMES_TABLE}",
            headers=_headers(config, prefer="return=minimal"),
            params={"id": f"eq.{outcome_id}"},
            json={
                "result_summary": result_summary,
                "result_computed_at": datetime.now(timezone.utc).isoformat() if final else None,
            },
            timeout=15,
        )
    except Exception:
        pass


def _asset_list(trade_summary: Mapping[str, Any], side: str) -> list[dict[str, Any]]:
    assets = trade_summary.get(side)
    if not isinstance(assets, list):
        return []
    return [asset for asset in assets if isinstance(asset, Mapping)]


def _tracked_assets(assets: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [asset for asset in assets if _safe_text(asset.get("player_id"))]


def weeks_elapsed_for(days_since_trade: int | None) -> int:
    """Weeks since a recorded moment, bounded. Used by modules.decision_log to size its recent-games window."""

    days = days_since_trade if days_since_trade is not None else RESULT_DELAY_DAYS
    return max(1, min(MAX_WEEKS_CONSIDERED, days // 7))


def games_windows(recorded: datetime) -> list[tuple[int, int]]:
    """(season, after_week) spans whose games were played after the trade, in
    order. A trade made in the regular season counts the later weeks of that
    season (and next season's too when fewer than MIN_GAMES_AFTER_TRADE weeks
    remain); a trade made in the playoffs or offseason counts next season only."""

    clock = season_clock.clock_from_calendar(season_clock.clock_today(recorded))
    if clock.phase == season_clock.PHASE_REGULAR and clock.week:
        windows = [(clock.season, int(clock.week))]
        if season_clock.REGULAR_SEASON_WEEKS - int(clock.week) < MIN_GAMES_AFTER_TRADE:
            windows.append((clock.season + 1, 0))
        return windows
    return [(clock.season + 1, 0)]


def _side_production_after_trade(
    assets: list[dict[str, Any]],
    stats_by_season: Mapping[int, Mapping[str, Any]],
    windows: list[tuple[int, int]],
) -> dict[str, Any]:
    """Real PPR points these tracked players scored in games played after the
    trade (the first MAX_WEEKS_CONSIDERED of them). Weekly rows carry a week
    number and no date, so "after the trade" is the trade date mapped to a
    season and week by the season clock (`games_windows`). A bye/inactive week
    simply isn't in a player's weekly list, so it doesn't zero out their total."""

    total_points = 0.0
    max_weeks_counted = 0
    any_data = False
    players: list[dict[str, Any]] = []
    for asset in _tracked_assets(assets):
        player_id = _safe_text(asset.get("player_id"))
        games: list[Mapping[str, Any]] = []
        for season, after_week in windows:
            record = (stats_by_season.get(season) or {}).get(player_id)
            weekly_rows = record.get("weekly") if isinstance(record, Mapping) else None
            rows = [
                row
                for row in (weekly_rows or [])
                if isinstance(row, Mapping)
                and isinstance(row.get("week"), (int, float))
                and after_week < row["week"] <= season_clock.REGULAR_SEASON_WEEKS
            ]
            rows.sort(key=lambda row: row["week"])
            games.extend(rows)
        recent = games[:MAX_WEEKS_CONSIDERED]
        points = sum(float(row.get("fantasy_points_ppr") or 0.0) for row in recent)
        if recent:
            any_data = True
        total_points += points
        max_weeks_counted = max(max_weeks_counted, len(recent))
        players.append(
            {
                "player_id": player_id,
                "name": _safe_text(asset.get("name")),
                "points_ppr": round(points, 1),
                "weeks_counted": len(recent),
            }
        )
    return {
        "points_ppr": round(total_points, 1),
        "weeks_counted": max_weeks_counted,
        "players": players,
        "has_data": any_data,
    }


def _side_production(
    assets: list[dict[str, Any]],
    season_stats: Mapping[str, Any],
    weeks_elapsed: int,
) -> dict[str, Any]:
    """(Used by modules.decision_log, which grades from recent games.) Real PPR points these tracked players actually scored, over their own
    most recent `weeks_elapsed` games with recorded stats — an approximation
    of "since the trade" by recency rather than an exact trade-date week
    lookup (this codebase has no ready trade-date -> NFL-week mapping; see
    modules.player_projections's own documented "don't over-claim precision"
    pattern). A bye/inactive week simply isn't in a player's weekly list, so
    it doesn't unfairly zero out their total."""

    total_points = 0.0
    max_weeks_counted = 0
    any_data = False
    players: list[dict[str, Any]] = []
    for asset in _tracked_assets(assets):
        player_id = _safe_text(asset.get("player_id"))
        weekly = ((season_stats.get(player_id) or {}) if isinstance(season_stats.get(player_id), Mapping) else {})
        weekly_rows = weekly.get("weekly") if isinstance(weekly, Mapping) else None
        rows = [row for row in (weekly_rows or []) if isinstance(row, Mapping) and isinstance(row.get("week"), (int, float))]
        rows.sort(key=lambda row: row["week"], reverse=True)
        recent = rows[:weeks_elapsed]
        points = sum(float(row.get("fantasy_points_ppr") or 0.0) for row in recent)
        if recent:
            any_data = True
        total_points += points
        max_weeks_counted = max(max_weeks_counted, len(recent))
        players.append(
            {
                "player_id": player_id,
                "name": _safe_text(asset.get("name")),
                "points_ppr": round(points, 1),
                "weeks_counted": len(recent),
            }
        )
    return {
        "points_ppr": round(total_points, 1),
        "weeks_counted": max_weeks_counted,
        "players": players,
        "has_data": any_data,
    }


def _side_value(assets: list[dict[str, Any]], current_value_by_player: Mapping[str, float]) -> dict[str, Any]:
    """Baseline (share-time) vs current value_score for tracked assets where
    both are available — legacy assets missing either are simply excluded
    from the total rather than treated as zero."""

    baseline_total = 0.0
    current_total = 0.0
    matched = 0
    for asset in _tracked_assets(assets):
        baseline = float_nan_to_none(asset.get("value_score"))
        current = float_nan_to_none(current_value_by_player.get(_safe_text(asset.get("player_id"))))
        if baseline is None or current is None:
            continue
        baseline_total += baseline
        current_total += current
        matched += 1
    return {"baseline": round(baseline_total, 1), "current": round(current_total, 1), "matched": matched}


def waiting_message(games_counted: int) -> str:
    if games_counted <= 0:
        return (
            "No verdict yet. None of these players has played a game since the trade. "
            f"It is judged once {MIN_GAMES_AFTER_TRADE} games are in."
        )
    return (
        f"No verdict yet. Only {games_counted} game since the trade has been played. "
        f"It is judged once {MIN_GAMES_AFTER_TRADE} games are in."
    )


def current_result_summary(result_summary: Any) -> dict[str, Any] | None:
    """A stored result as readers should see it. A verdict stored before the
    games-after-the-trade rule (no `basis_version`) may come from games played
    before the trade, so it is shown as not yet judged until the sweep redoes
    it (the sweep picks those rows up again, see fetch_pending_trade_outcome_results)."""

    if not isinstance(result_summary, Mapping):
        return None
    if result_summary.get("status") == "ready" and not result_summary.get("basis_version"):
        return {
            "status": "waiting",
            "reason": "recheck",
            "verdict": None,
            "days_since_trade": result_summary.get("days_since_trade"),
            "basis_version": RESULT_BASIS_VERSION,
            "message": "No verdict yet. This is being re-checked against games played after the trade.",
        }
    return dict(result_summary)


VERDICT_LABELS = {
    "worked_out": "This trade has worked out",
    "didnt_pan_out": "This trade hasn't paid off yet",
    "mixed": "Mixed results so far",
    "neutral": "Roughly even so far",
}


def _combine_directions(
    *, production_direction: int | None, value_direction: int | None
) -> tuple[str, str]:
    """Combine whichever signals exist into (verdict_key, confidence).
    Conflicting non-zero directions read as "mixed" rather than picking a
    side; agreement across both available signals is the only "high"
    confidence path."""

    directions = [d for d in (production_direction, value_direction) if d is not None]
    if not directions:
        return "neutral", "low"
    nonzero = [d for d in directions if d != 0]
    if not nonzero:
        return "neutral", "medium" if len(directions) == 2 else "low"
    if 1 in nonzero and -1 in nonzero:
        return "mixed", "low"
    direction = nonzero[0]
    confidence = "high" if len(directions) == 2 and len(nonzero) == 2 else "medium" if len(directions) == 2 else "low"
    return ("worked_out" if direction > 0 else "didnt_pan_out"), confidence


def lineup_effect_after_trade(
    *,
    receive_ids: list[str],
    send_ids: list[str],
    matchups_by_week: Mapping[int, list[Mapping[str, Any]]],
    positions: Mapping[str, str],
    slots: Mapping[str, int],
    after_week: int,
) -> dict[str, Any] | None:
    """What the trade did to the lineup, in the league's own scoring, or None when that cannot be known.

    For each week after the trade that the league has played: the best legal lineup (the one lineup fill,
    trade_lineup_model.solve_lineup) from the roster as it was that week, against the same roster with the received
    players taken out and the sent players put back. Points are Sleeper's own per-player `players_points` from the
    weekly matchups, which are already in the league's scoring. The week's difference is `with - without`.

    Approximated, on purpose: the roster is the one the user's team had each week, so later adds and drops
    on it are inside both sides (a received player dropped later simply stops counting for the trade), and the
    counting stops for good once another team holds a received player; the user's
    team is the one holding most of the received players in the first week they are held; a sent player nobody
    rosters that week scores 0; kickers and defences follow the league's slots, IDP slots are not scored.
    """

    from modules import trade_lineup_model

    recv = {str(pid) for pid in receive_ids if pid}
    sent = {str(pid) for pid in send_ids if pid}
    if not recv or not sent or not slots or not matchups_by_week:
        return None
    roster_id: Any = None
    weeks: list[dict[str, Any]] = []
    for week in sorted(w for w in matchups_by_week if isinstance(w, int) and w > after_week):
        entries = [e for e in (matchups_by_week.get(week) or []) if isinstance(e, Mapping)]
        points: dict[str, float] = {}
        for entry in entries:
            pp = entry.get("players_points")
            if isinstance(pp, Mapping):
                for pid, pts in pp.items():
                    value = float_nan_to_none(pts)
                    if value is not None:
                        points[str(pid)] = value
        if not points or not any(points.values()):
            continue  # a week not played yet
        if roster_id is None:
            best = 0
            for entry in entries:
                held = len(recv & {str(p) for p in (entry.get("players") or [])})
                if held > best:
                    best, roster_id = held, entry.get("roster_id")
            if roster_id is None:
                continue
        mine = next((e for e in entries if e.get("roster_id") == roster_id), None)
        if mine is None:
            continue
        if any(
            recv & {str(p) for p in (e.get("players") or [])} for e in entries if e.get("roster_id") != roster_id
        ):
            break  # a received player was moved on: from here a later deal decides, and its return would count twice
        roster = {str(p) for p in (mine.get("players") or [])}

        def _best(ids: set[str]) -> float:
            candidates = [(pid, positions[pid], points.get(pid, 0.0)) for pid in ids if positions.get(pid)]
            return trade_lineup_model.solve_lineup(candidates, slots)[0]

        with_trade = _best(roster)
        without_trade = _best((roster - recv) | sent)
        weeks.append({"week": week, "with": round(with_trade, 1), "without": round(without_trade, 1)})
        if len(weeks) >= MAX_WEEKS_CONSIDERED:
            break
    if not weeks:
        return None
    net = sum(w["with"] - w["without"] for w in weeks)
    return {"weeks": weeks, "net_points": round(net, 1), "weeks_counted": len(weeks)}


def compute_trade_result(
    *,
    trade_summary: Mapping[str, Any],
    outcome_recorded_at: str | None,
    current_value_by_player: Mapping[str, float],
    stats_by_season: Mapping[int, Mapping[str, Any]],
    now: datetime | None = None,
    lineup: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """Pure computation (no network I/O) — everything provider-facing is
    resolved by the caller first, so this is exhaustively unit-testable
    without ever touching modules.rankings or modules.sleeper directly."""

    now = now or datetime.now(timezone.utc)
    days_since_trade: int | None = None
    recorded = _parse_recorded(outcome_recorded_at)
    if recorded is not None:
        days_since_trade = max(0, (now - recorded).days)

    send_assets = _asset_list(trade_summary, "send")
    receive_assets = _asset_list(trade_summary, "receive")
    tracked_send = _tracked_assets(send_assets)
    tracked_receive = _tracked_assets(receive_assets)

    base: dict[str, Any] = {
        "days_since_trade": days_since_trade,
        "tracked_send_count": len(tracked_send),
        "tracked_receive_count": len(tracked_receive),
        "total_send_count": len(send_assets),
        "total_receive_count": len(receive_assets),
        "basis_version": RESULT_BASIS_VERSION,
    }

    if not tracked_send and not tracked_receive:
        return {**base, "status": "insufficient_data", "reason": "no_tracked_players", "verdict": None}

    windows = games_windows(recorded) if recorded is not None else []
    send_production = _side_production_after_trade(send_assets, stats_by_season, windows)
    receive_production = _side_production_after_trade(receive_assets, stats_by_season, windows)
    games_counted = max(send_production["weeks_counted"], receive_production["weeks_counted"])
    if games_counted < MIN_GAMES_AFTER_TRADE:
        # No verdict from games that were played before the trade, and none from
        # a value trend alone: say so plainly and judge it once enough new games exist.
        return {
            **base,
            "status": "waiting",
            "reason": "no_games_since_trade" if games_counted == 0 else "few_games_since_trade",
            "verdict": None,
            "games_counted": games_counted,
            "games_needed": MIN_GAMES_AFTER_TRADE,
            "message": waiting_message(games_counted),
        }
    send_value = _side_value(send_assets, current_value_by_player)
    receive_value = _side_value(receive_assets, current_value_by_player)

    # The points verdict is the lineup effect in the league's scoring. With no roster or league to work it out, there
    # is no points verdict at all (never a raw sum of everyone's PPR points): the value half alone, or "not enough".
    production_signal: dict[str, Any] | None = None
    if lineup:
        weeks_counted = int(lineup.get("weeks_counted") or 0)
        net_points = float(lineup.get("net_points") or 0.0)
        if weeks_counted > 0:
            production_signal = {
                "net_points_ppr": round(net_points, 1),
                "avg_net_per_week": round(net_points / weeks_counted, 2),
                "weeks_counted": weeks_counted,
                "basis": LINEUP_BASIS,
                "scoring": "league",
            }

    value_signal: dict[str, Any] | None = None
    if send_value["matched"] and receive_value["matched"] and send_value["baseline"] and receive_value["baseline"]:
        sent_delta_pct = (send_value["current"] - send_value["baseline"]) / send_value["baseline"] * 100
        received_delta_pct = (receive_value["current"] - receive_value["baseline"]) / receive_value["baseline"] * 100
        value_signal = {
            "sent_delta_pct": round(sent_delta_pct, 1),
            "received_delta_pct": round(received_delta_pct, 1),
            "net_delta_pct": round(received_delta_pct - sent_delta_pct, 1),
        }

    if production_signal is None and value_signal is None:
        return {
            **base,
            "status": "insufficient_data",
            "reason": "no_stat_data_yet",
            "verdict": None,
            "send": {"production": send_production, "value": send_value},
            "receive": {"production": receive_production, "value": receive_value},
        }

    production_direction = None
    if production_signal is not None:
        avg = production_signal["avg_net_per_week"]
        production_direction = 1 if avg >= PRODUCTION_THRESHOLD_PER_WEEK else -1 if avg <= -PRODUCTION_THRESHOLD_PER_WEEK else 0

    value_direction = None
    if value_signal is not None:
        net = value_signal["net_delta_pct"]
        value_direction = 1 if net >= VALUE_DELTA_THRESHOLD_PCT else -1 if net <= -VALUE_DELTA_THRESHOLD_PCT else 0

    verdict_key, confidence = _combine_directions(production_direction=production_direction, value_direction=value_direction)

    return {
        **base,
        "status": "ready",
        "reason": "",
        "verdict": verdict_key,
        "verdict_label": VERDICT_LABELS[verdict_key],
        "confidence": confidence,
        "production": production_signal,
        "value": value_signal,
        "send": {"production": send_production, "value": send_value},
        "receive": {"production": receive_production, "value": receive_value},
    }


def _parse_recorded(value: Any) -> datetime | None:
    if not value:
        return None
    try:
        recorded = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except Exception:
        return None
    return recorded if recorded.tzinfo else recorded.replace(tzinfo=timezone.utc)


def load_valued_players_for_result(lens: str, league_settings: Mapping[str, Any] | None) -> tuple[pd.DataFrame, str]:
    """Same cache-first/build-fallback shape as
    modules.push_triggers.load_valued_players — kept as its own copy (not
    imported) so this standalone cron job never depends on the push-trigger
    sweep module. NEVER call rankings.load_players/build_players_table
    against anything but this real production path from a test — tests must
    monkeypatch this function or the two rankings calls it wraps."""

    players_df = rankings.load_players(PLAYERS_DB_PATH)
    if players_df is None or players_df.empty:
        players_df = rankings.build_players_table(PLAYERS_DB_PATH)
    players_df = player_eligibility.filter_current_fantasy_players(players_df, surface="trade_outcome_result_sweep")
    if players_df.empty:
        return players_df, ""
    valued = league_value_settings.apply_valuation_lens(players_df, lens, league_settings)
    score_field = league_value_settings.valuation_score_field(lens)
    return valued, score_field


def _lineup_for_row(
    trade_summary: Mapping[str, Any],
    recorded: datetime | None,
    league_id: str,
    league: Any,
    valued_df: pd.DataFrame,
    matchups_cache: dict[tuple[str, int], list[Mapping[str, Any]]],
) -> dict[str, Any] | None:
    """The lineup effect for one trade, from the league's cached weekly matchups; None when the league, its slots, the
    trade date or the weeks are not available (the result then has no points verdict). Sweep only: a slow provider
    read never happens on a page load."""

    if recorded is None or not league_id or not isinstance(league, Mapping) or valued_df is None or valued_df.empty:
        return None
    window = games_windows(recorded)[0]
    # Sleeper starts a new league id each season; the ids saved on a trade are the one it was shared in. Only a
    # league still in the season the games are counted from can be read here.
    if str(league.get("season") or "") != str(window[0]) or window[0] > season_clock.current_season():
        return None
    try:
        slots = team_eval._lineup_slots(league_value_settings.detect_league_value_settings_from_payload(league))
    except Exception:
        return None
    if "player_id" not in valued_df.columns or "position" not in valued_df.columns:
        return None
    positions = {
        str(pid): str(pos).upper()
        for pid, pos in zip(valued_df["player_id"].astype(str), valued_df["position"].fillna("").astype(str))
        if pos
    }
    for side in ("send", "receive"):
        for asset in _tracked_assets(_asset_list(trade_summary, side)):
            positions.setdefault(_safe_text(asset.get("player_id")), _safe_text(asset.get("position")).upper())
    from modules import league_recaps

    # Finished weeks only: a week with just its Thursday game played would compare half lineups.
    weeks = range(window[1] + 1, min(league_recaps.last_scored_week(league), season_clock.REGULAR_SEASON_WEEKS) + 1)
    matchups: dict[int, list[Mapping[str, Any]]] = {}
    for week in weeks:
        if (league_id, week) not in matchups_cache:
            matchups_cache[(league_id, week)] = sleeper.get_matchups(league_id, week) or []
        matchups[week] = matchups_cache[(league_id, week)]
        if not any(
            float_nan_to_none(pts)
            for entry in matchups[week]
            if isinstance(entry, Mapping) and isinstance(entry.get("players_points"), Mapping)
            for pts in entry["players_points"].values()
        ):
            break  # first week not played yet
        if len([w for w in matchups if matchups[w]]) >= MAX_WEEKS_CONSIDERED + 2:
            break
    return lineup_effect_after_trade(
        receive_ids=[_safe_text(a.get("player_id")) for a in _tracked_assets(_asset_list(trade_summary, "receive"))],
        send_ids=[_safe_text(a.get("player_id")) for a in _tracked_assets(_asset_list(trade_summary, "send"))],
        matchups_by_week=matchups,
        positions=positions,
        slots=slots,
        after_week=window[1],
    )


def _current_value_by_player(valued_df: pd.DataFrame, score_field: str) -> dict[str, float]:
    if valued_df is None or valued_df.empty or not score_field or score_field not in valued_df.columns:
        return {}
    ids = valued_df["player_id"].astype(str) if "player_id" in valued_df.columns else None
    if ids is None:
        return {}
    scores = pd.to_numeric(valued_df[score_field], errors="coerce")
    return {pid: float(score) for pid, score in zip(ids, scores) if score == score}  # drop NaN


def run_trade_outcome_result_sweep(*, environ: dict | None = None, secrets: Any = None) -> dict[str, Any]:
    """One sweep of the quiet "did it work?" result computation. Never
    raises — a bad row is logged into `errors` and skipped. Sends no push,
    shows no popup: purely writes result_summary/result_computed_at for the
    mobile Trade History screen (GET /v1/trade-outcomes/history) to read on
    its own next pull."""

    config = load_result_sweep_config(environ=environ, secrets=secrets)
    stats: dict[str, Any] = {
        "ok": True,
        "configured": config.configured,
        "outcomes_checked": 0,
        "results_computed": 0,
        "errors": [],
    }
    if not config.configured:
        stats["ok"] = False
        stats["errors"].append("Supabase service-role is not configured.")
        return stats

    pending = fetch_pending_trade_outcome_results(config)
    if not pending:
        return stats

    # Each person's own answers to "Check your league settings" decide how THEIR trade is graded. A failed read must not
    # grade (and store, for good) a result as if nobody had answered: stop and let the next run try again.
    answers_by_user = league_settings_check.fetch_answers_for_users(
        config.url, _headers(config), [_safe_text(r.get("user_id")) for r in pending]
    )
    if answers_by_user is None:
        stats["ok"] = False
        stats["errors"].append("League setting answers could not be read; computed nothing this run.")
        return stats

    current_season = season_clock.current_season()
    season_stats_cache: dict[int, Mapping[str, Any]] = {}
    valued_cache: dict[tuple[str, str, str], tuple[pd.DataFrame, str]] = {}
    league_payloads: dict[tuple[str, str], Any] = {}
    matchups_cache: dict[tuple[str, int], list[Mapping[str, Any]]] = {}

    for row in pending:
        stats["outcomes_checked"] += 1
        outcome_id = _safe_text(row.get("id"))
        if not outcome_id:
            continue
        trade_summary = row.get("trade_summary") if isinstance(row.get("trade_summary"), Mapping) else {}
        try:
            tracked = _tracked_assets(_asset_list(trade_summary, "send")) or _tracked_assets(
                _asset_list(trade_summary, "receive")
            )
            if not tracked:
                store_trade_outcome_result(
                    config,
                    outcome_id=outcome_id,
                    result_summary={
                        "status": "insufficient_data",
                        "reason": "no_tracked_players",
                        "verdict": None,
                        "basis_version": RESULT_BASIS_VERSION,
                    },
                )
                stats["results_computed"] += 1
                continue

            recorded = _parse_recorded(row.get("outcome_recorded_at"))
            stats_by_season: dict[int, Mapping[str, Any]] = {}
            for season, _after in games_windows(recorded) if recorded is not None else []:
                # A season that has not started has no games to load.
                if season > current_season:
                    continue
                if season not in season_stats_cache:
                    season_stats_cache[season] = sleeper.get_season_player_stats(season, retain_weekly=True) or {}
                stats_by_season[season] = season_stats_cache[season]

            first = compute_trade_result(
                trade_summary=trade_summary,
                outcome_recorded_at=row.get("outcome_recorded_at"),
                current_value_by_player={},
                stats_by_season=stats_by_season,
            )
            if first.get("status") == "waiting":
                # Too few games since the trade: keep it pending, skip the valuation load.
                store_trade_outcome_result(config, outcome_id=outcome_id, result_summary=first, final=False)
                stats["results_computed"] += 1
                continue

            league_id = _safe_text(row.get("league_id"))
            user_answers = (answers_by_user.get(_safe_text(row.get("user_id"))) or {}).get(league_id) or {}
            answers_sig = league_settings_check.signature(user_answers)
            payload_key = (league_id, answers_sig)
            if payload_key not in league_payloads:
                try:
                    with league_settings_check.bound_answers({league_id: user_answers} if user_answers else None):
                        league_payloads[payload_key] = sleeper.get_league(league_id) if league_id else None
                except Exception:
                    league_payloads[payload_key] = None
            league = league_payloads[payload_key]
            # A stored lens wins; otherwise the league's own default (redraft
            # leagues grade on the Non-Dynasty scale), never a blanket Dynasty.
            lens = _safe_text(trade_summary.get("valuation_lens")) or (
                league_value_settings.default_lens_for_league(league) if league else DEFAULT_LENS
            )
            cache_key = (league_id, lens, answers_sig)
            if cache_key not in valued_cache:
                league_settings: dict[str, Any] = {}
                if league:
                    try:
                        league_settings = league_value_settings.detect_league_value_settings_from_payload(league)
                    except Exception:
                        league_settings = {}
                valued_cache[cache_key] = load_valued_players_for_result(lens, league_settings)
            valued_df, score_field = valued_cache[cache_key]
            current_value_by_player = _current_value_by_player(valued_df, score_field)
            lineup = _lineup_for_row(
                trade_summary, recorded, league_id, league, valued_df, matchups_cache
            )

            result_summary = compute_trade_result(
                trade_summary=trade_summary,
                outcome_recorded_at=row.get("outcome_recorded_at"),
                current_value_by_player=current_value_by_player,
                stats_by_season=stats_by_season,
                lineup=lineup,
            )
            store_trade_outcome_result(config, outcome_id=outcome_id, result_summary=result_summary)
            stats["results_computed"] += 1
        except Exception as exc:
            stats["errors"].append(f"{outcome_id}: {exc}")

    return stats
