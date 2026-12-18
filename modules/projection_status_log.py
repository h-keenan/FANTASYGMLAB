"""Projection audit logging foundation: Sleeper status + the weekly projection as served.

Why: the 2026-12-17 projection audit could not measure "false zeros" (players tagged
IR/Out who then played, projected as exactly 0) or status staleness, because the served
weekly projection was never logged and Sleeper statuses were snapshotted only on some days.
This module snapshots, for a bounded pool of QB/RB/WR/TE/K, the Sleeper status fields next
to the exact ``project_player_week`` output (the same call, inputs and fields the
``/v1/external/projections`` endpoint serves; it applies no league scoring and no weather).

It changes no model and no advice. It ships OFF: ``PROJECTION_STATUS_LOG_ENABLED`` must be
``1``/``true``/``on``/``yes``. Storage is the service-role-only Supabase table
``projection_status_snapshots`` (docs/supabase_projection_status_snapshots.sql). Nothing here
reads or writes ``data/players.db``: players come from ``sleeper.get_players()`` exactly like the
external bulk endpoint. Runbook: docs/projection_status_log.md.
"""

from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Any, Callable, Mapping

import requests

from modules import app_config
from modules.coerce import float_finite_or_none as _num

FLAG = "PROJECTION_STATUS_LOG_ENABLED"
TABLE = "projection_status_snapshots"
ON_CONFLICT = "capture_bucket,season,week,player_id"
_TRUE = {"1", "true", "yes", "on"}
CHUNK = 500

# Same pool the audit used (top N by the model's own estimate per position-week).
POOL_SIZES = {"QB": 24, "RB": 48, "WR": 60, "TE": 24, "K": 16}
# Sleeper player fields logged as served (raw text, empty -> null).
STATUS_FIELDS = (
    "status", "injury_status", "injury_body_part", "injury_notes", "injury_start_date",
    "practice_participation", "practice_description",
)


def enabled(*, environ: Mapping[str, Any] | None = None) -> bool:
    env = environ if environ is not None else os.environ
    return str(env.get(FLAG, "")).strip().lower() in _TRUE


class Config:
    def __init__(self, url: str = "", key: str = "") -> None:
        self.url, self.key = url.rstrip("/"), key

    @property
    def configured(self) -> bool:
        return bool(self.url and self.key)

    def headers(self, prefer: str = "") -> dict[str, str]:
        h = {"apikey": self.key, "Authorization": f"Bearer {self.key}", "Content-Type": "application/json"}
        if prefer:
            h["Prefer"] = prefer
        return h


def load_config(*, environ: Mapping[str, Any] | None = None) -> Config:
    return Config(app_config.config_value("SUPABASE_URL", environ=environ),
                  app_config.config_value("SUPABASE_SERVICE_ROLE_KEY", environ=environ))


def capture_bucket(captured_at: datetime) -> datetime:
    """UTC hour floor: a re-run inside the same hour is the same snapshot (idempotent)."""

    return captured_at.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)


def _text(value: Any) -> str | None:
    text = str(value).strip() if value is not None else ""
    return text or None


def build_row(player_id: str, player: Mapping[str, Any], result: Mapping[str, Any], *, season: int, week: int,
              captured_at: datetime) -> dict[str, Any]:
    """Pure: one player + the exact ``project_player_week`` result -> one table row."""

    basis = result.get("basis") if isinstance(result.get("basis"), Mapping) else {}
    availability = basis.get("availability") if isinstance(basis.get("availability"), Mapping) else {}
    ok = result.get("status") == "ok"
    multiplier = _num(availability.get("multiplier"))
    row: dict[str, Any] = {
        "captured_at": captured_at.astimezone(timezone.utc).isoformat(),
        "capture_bucket": capture_bucket(captured_at).isoformat(),
        "season": int(season),
        "week": int(week),
        "player_id": str(player_id),
        "gsis_id": _text(player.get("gsis_id")),
        "position": _text(result.get("position") or player.get("position")),
        "team": _text(result.get("team") or player.get("team")),
        "projection_status": str(result.get("status") or "unknown_player"),
        "point_estimate": _num(result.get("point_estimate")) if ok else None,
        "mean_estimate": _num(result.get("mean_estimate")) if ok else None,
        "low": _num(result.get("low")) if ok else None,
        "high": _num(result.get("high")) if ok else None,
        "confidence": _text(result.get("confidence")) if ok else None,
        "model_version": _text(basis.get("model_version")),
        "zero_reason": _text(availability.get("reason")) if multiplier == 0.0 else None,
        "availability_reason": _text(availability.get("reason")),
        "availability_multiplier": multiplier,
        "pre_availability_estimate": _num(basis.get("recent_weighted_avg_ppr")) if ok else None,
        "opponent": _text(result.get("opponent")),
        "game_id": _text(result.get("game_id")),
        "kickoff_at": _text(result.get("kickoff_at")),
    }
    for field in STATUS_FIELDS:
        row[f"sleeper_{field}"] = _text(player.get(field))
    return row


def _rank_value(row: Mapping[str, Any]) -> float:
    """Pool ranking value: the served estimate, or the pre-availability baseline for a zeroed player,
    so a high-usage player the model zeroed stays in the pool (that is exactly the false-zero case)."""

    if row.get("availability_multiplier") == 0.0:
        return row.get("pre_availability_estimate") or 0.0
    return row.get("point_estimate") or 0.0


def select_pool(rows: list[dict[str, Any]], pool_sizes: Mapping[str, int] = POOL_SIZES) -> list[dict[str, Any]]:
    """Top N per position among rows that carry a projection ('ok'); bounded and deterministic."""

    out: list[dict[str, Any]] = []
    for position, limit in pool_sizes.items():
        group = [r for r in rows if r["position"] == position and r["projection_status"] == "ok"]
        group.sort(key=lambda r: (-_rank_value(r), r["player_id"]))
        out.extend(group[:limit])
    return out


def collect_rows(season: int, week: int, *, captured_at: datetime | None = None,
                 players: Mapping[str, Any] | None = None, weekly_stats: Mapping[str, Any] | None = None,
                 project: Callable[..., Mapping[str, Any]] | None = None,
                 pool_sizes: Mapping[str, int] = POOL_SIZES) -> list[dict[str, Any]]:
    """Project every candidate exactly as the external bulk endpoint does, then keep the bounded pool.

    Uses ``sleeper.get_players()`` (never ``rankings.load_players``) and the cached season stats.
    ``players`` / ``weekly_stats`` / ``project`` are injectable for tests.
    """

    from modules import player_projections, sleeper

    now = captured_at or datetime.now(timezone.utc)
    players = players if players is not None else sleeper.get_players()
    if weekly_stats is None:
        weekly_stats = sleeper.get_season_player_stats(season=season, retain_weekly=True)
    project_fn = project or player_projections.project_player_week
    defense_strength: Any = None
    qb_attempts: Any = None
    if project is None:
        defense_strength = player_projections.team_defense_points_allowed_by_position(
            season, weekly_stats=weekly_stats, players=players)
        qb_attempts = player_projections.team_qb_pass_attempts_by_week(players, weekly_stats)
    rows: list[dict[str, Any]] = []
    for player_id, player in players.items():
        position = str((player or {}).get("position") or "").strip().upper()
        if position not in pool_sizes or not (player or {}).get("team"):
            continue
        record = weekly_stats.get(str(player_id))
        weekly_rows = record.get("weekly") if isinstance(record, Mapping) else None
        kwargs: dict[str, Any] = dict(
            players=players, player_weekly_rows=weekly_rows or [], defense_strength=defense_strength,
            team_qb_pass_attempts_by_team=qb_attempts,
            team_history=player_projections.team_history_for_player(str(player_id), season) if project is None else None,
            inactive_weeks=record.get("inactive_weeks") if isinstance(record, Mapping) else None,
        )
        result = project_fn(str(player_id), int(week), int(season), **kwargs)
        rows.append(build_row(str(player_id), player, result, season=season, week=week, captured_at=now))
    return select_pool(rows, pool_sizes)


def write_rows(config: Config, rows: list[dict[str, Any]], *, post: Callable[..., Any] | None = None) -> int:
    """Idempotent upsert-ignore on (capture_bucket, season, week, player_id). Raises on a failed write."""

    post_fn = post or requests.post
    for start in range(0, len(rows), CHUNK):
        response = post_fn(
            f"{config.url}/rest/v1/{TABLE}",
            headers=config.headers("resolution=ignore-duplicates,return=minimal"),
            params={"on_conflict": ON_CONFLICT},
            json=rows[start:start + CHUNK],
            timeout=30,
        )
        response.raise_for_status()
    return len(rows)
