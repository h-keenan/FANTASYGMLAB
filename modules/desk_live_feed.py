"""The Desk's live scoring events: one detection per NFL player for everybody, then a cheap per-user mapping.

Detection (`refresh`) runs against the league-wide stat lines (one shared fetch, see modules.live_stat_lines) and the
change rules of modules.live_big_plays.derive_play. It happens once per refresh interval cluster-wide, never per user
or per league. Each NFL player's event keeps the stat DELTA that caused it, not points, so any league can score it later
with its own settings (`present`). Recent events live in one Redis key per (season, week).

Honesty rules, all enforced here:
  - an event is only what the stat change shows: a touchdown, a long gain, a turnover, a 2-point try, a defensive score.
    No field position, direction, distance or tackler is ever invented, and the word "drop" is never used (the stats
    cannot show one);
  - when several things landed between two refreshes the wording is the combined one and ``approx`` is true;
  - a stat correction that takes a counted stat away edits the event (``corrected``) or withdraws it, and the id of a
    withdrawn event is returned so a client removes it;
  - times are when WE noticed the change, not the play clock; ESPN's play text is never read.

The source sits behind `EventSource`: swap `SleeperStatsSource` for a licensed play feed without touching the rest.
Redis trouble fails open to "no events" with a state that says so.
"""

from __future__ import annotations

import hashlib
import json
import logging
import time
from dataclasses import dataclass
from typing import Any, Mapping, Protocol

from modules import live_big_plays, live_stat_lines, redis_cache
from modules.coerce import number_or_default
from modules.player_names import short_player_name

logger = logging.getLogger(__name__)

# Detect at most this often cluster-wide (the shared stats payload itself is cached 20-30 s while live).
MIN_REFRESH_SECONDS = 10.0
LOCK_SECONDS = 8
# A baseline older than this could span many plays: re-baseline instead of guessing (same bound as the Matchup feed).
MAX_BASELINE_AGE_SECONDS = 20 * 60
# Live but no fresh stats for this long: say the data is late.
STATS_LATE_SECONDS = 3 * 60
EVENT_RETENTION_SECONDS = 6 * 3600
WITHDRAWN_RETENTION_SECONDS = 2 * 3600
MAX_STORED_EVENTS = 300
MAX_RETURNED_EVENTS = 15
STATE_TTL_SECONDS = 12 * 3600

KIND_BY_INTERNAL = {"td": "touchdown", "defense": "defense", "two_point": "two_point", "turnover": "turnover", "long": "long_gain"}
KIND_PRIORITY = ("td", "defense", "two_point", "turnover", "long")

# Stats an event keeps: what derive_play reads plus everything a league may score.
EVENT_KEYS: tuple[str, ...] = tuple(
    sorted(
        set(live_big_plays._SCORED_STATS)
        | {"rec", "rush_att", "pass_cmp", "pass_yd", "rec_yd", "rush_yd", "pass_td", "rush_td", "rec_td", "pass_2pt", "rush_2pt", "rec_2pt"}
    )
)

_HEADLINE_BY_DESCRIPTION = {"interception": "threw an interception", "fumble lost": "lost a fumble"}


@dataclass
class SourceSnapshot:
    """Cumulative stat lines for the week: ``{player_id: {stat: value}}`` (non-zero tracked stats only)."""

    lines: dict[str, dict[str, float]]


class EventSource(Protocol):
    """Where cumulative per-player lines come from. A licensed feed would implement this and nothing else changes."""

    name: str

    def fetch(self, season: int, week: int) -> SourceSnapshot | None: ...


class SleeperStatsSource:
    """Sleeper's league-wide live stats (one shared cached fetch for every user)."""

    name = "sleeper_live_stats"

    def fetch(self, season: int, week: int) -> SourceSnapshot | None:
        payload = live_stat_lines.week_payload(season, week)
        if not payload:
            return None
        lines: dict[str, dict[str, float]] = {}
        for pid in payload:
            line = live_stat_lines.compact_line(payload, pid)
            if line:
                lines[str(pid)] = line
        return SourceSnapshot(lines=lines)


def state_key(season: int, week: int) -> str:
    return redis_cache.build_cache_key("desk_live_feed", int(season), int(week))


def _lock_key(season: int, week: int) -> str:
    return redis_cache.build_cache_key("desk_live_feed_lock", int(season), int(week))


def _empty_state() -> dict[str, Any]:
    return {"t": None, "changed_at": None, "baseline_at": None, "snap": {}, "events": []}


def _event_id(season: int, week: int, pid: str, line: Mapping[str, Any]) -> str:
    signature = "|".join(f"{k}={number_or_default(line.get(k)):g}" for k in EVENT_KEYS)
    digest = hashlib.sha1(f"{season}:{week}:{pid}:{signature}".encode()).hexdigest()[:12]
    return f"ev_{digest}"


def _kind(kinds: list[str]) -> str:
    for internal in KIND_PRIORITY:
        if internal in kinds:
            return KIND_BY_INTERNAL[internal]
    return KIND_BY_INTERNAL["long"]


def player_card(pid: str, players: Mapping[str, Any] | None) -> dict[str, Any]:
    row = (players or {}).get(pid)
    row = row if isinstance(row, dict) else {}
    team = str(row.get("team") or "").upper() or None
    position = str(row.get("position") or "").upper() or None
    if position == "DEF":
        team = team or pid.upper()
        return {"name": f"{team} defense", "team": team, "position": "DEF"}
    full = row.get("full_name") or " ".join(str(row.get(k) or "") for k in ("first_name", "last_name")).strip()
    return {"name": short_player_name(full) if full else None, "team": team, "position": position}


def _headline(name: str | None, team: str | None, description: str) -> str:
    who = name or (f"A {team} player" if team else "A player")
    return f"{who} {_HEADLINE_BY_DESCRIPTION[description]}" if description in _HEADLINE_BY_DESCRIPTION else f"{who}: {description}"


def _clean_delta(delta: Mapping[str, Any]) -> dict[str, float]:
    return {k: round(float(v), 1) for k, v in delta.items() if k in EVENT_KEYS and number_or_default(v) > 0}


def _build_event(season: int, week: int, pid: str, delta: dict[str, float], line: Mapping[str, Any], now: float, players: Any) -> dict[str, Any] | None:
    play = live_big_plays.derive_play({}, delta)
    if play is None:
        return None
    card = player_card(pid, players)
    return {
        "id": _event_id(season, week, pid, line),
        "at": int(now * 1000),
        "player_id": pid,
        **card,
        "kind": _kind(play["kinds"]),
        "kinds": play["kinds"],
        "description": play["description"],
        "headline": _headline(card["name"], card["team"], play["description"]),
        "approx": bool(play["approx"]),
        "delta": delta,
        "status": "ok",
    }


def _apply_correction(events: list[dict[str, Any]], pid: str, key: str, amount: float, now: float) -> None:
    """A stat fell by ``amount``: take it off the newest events of that player that counted it, then re-derive or withdraw."""

    touched: list[dict[str, Any]] = []
    remaining = amount
    for event in sorted(events, key=lambda e: -number_or_default(e.get("at"))):
        if remaining <= 0:
            break
        if event.get("player_id") != pid or event.get("status") == "withdrawn":
            continue
        have = number_or_default((event.get("delta") or {}).get(key))
        if have <= 0:
            continue
        take = min(have, remaining)
        event["delta"][key] = round(have - take, 1)
        remaining -= take
        touched.append(event)
    for event in touched:
        event["delta"] = _clean_delta(event["delta"])
        play = live_big_plays.derive_play({}, event["delta"])
        if play is None:
            event["status"] = "withdrawn"
            event["withdrawn_at"] = int(now * 1000)
            continue
        event.update(
            status="corrected",
            kind=_kind(play["kinds"]),
            kinds=play["kinds"],
            description=play["description"],
            headline=_headline(event.get("name"), event.get("team"), play["description"]),
            approx=bool(play["approx"]),
        )


def diff(
    state: dict[str, Any],
    lines: Mapping[str, Mapping[str, float]],
    *,
    season: int,
    week: int,
    now: float,
    players: Any = None,
) -> dict[str, Any]:
    """The next state: new events from this refresh, corrections applied, old events pruned. Pure."""

    snap: Mapping[str, Mapping[str, float]] = state.get("snap") or {}
    events = [dict(e, delta=dict(e.get("delta") or {})) for e in state.get("events") or []]
    baseline_ok = (
        bool(snap)
        and state.get("t") is not None
        and now - number_or_default(state.get("t")) <= MAX_BASELINE_AGE_SECONDS
    )
    changed = lines != snap
    if baseline_ok:
        fresh: list[dict[str, Any]] = []
        for pid, line in lines.items():
            before = snap.get(pid) or {}
            if before == line:
                continue
            positive: dict[str, float] = {}
            for key in EVENT_KEYS:
                move = number_or_default(line.get(key)) - number_or_default(before.get(key))
                if move < -0.05:
                    _apply_correction(events + fresh, pid, key, -move, now)
                elif move > 0.05:
                    positive[key] = round(move, 1)
            if not positive:
                continue
            event = _build_event(season, week, pid, positive, line, now, players)
            if event is not None:
                fresh.append(event)
        by_id = {e["id"]: e for e in events}
        for event in fresh:
            old = by_id.get(event["id"])
            if old is not None and old.get("status") != "withdrawn":
                continue  # same cumulative state seen before: already reported
            if old is not None:
                events.remove(old)
            events.append(event)
    cutoff = now * 1000 - EVENT_RETENTION_SECONDS * 1000
    withdrawn_cutoff = now * 1000 - WITHDRAWN_RETENTION_SECONDS * 1000
    events = [
        e
        for e in events
        if number_or_default(e.get("at")) >= cutoff and (e.get("status") != "withdrawn" or number_or_default(e.get("withdrawn_at")) >= withdrawn_cutoff)
    ]
    events.sort(key=lambda e: -number_or_default(e.get("at")))
    return {
        "t": now,
        "changed_at": now if changed and baseline_ok else state.get("changed_at"),
        "baseline_at": state.get("baseline_at") if baseline_ok else now,
        "snap": {pid: dict(line) for pid, line in lines.items()},
        "events": events[:MAX_STORED_EVENTS],
    }


def _load(client: Any, key: str) -> dict[str, Any]:
    raw = client.get(key)
    if not raw:
        return _empty_state()
    data = json.loads(raw)
    return data if isinstance(data, dict) else _empty_state()


def read_state(season: int, week: int) -> tuple[dict[str, Any] | None, str]:
    """``(state, "ok")`` or ``(None, "unavailable")`` when Redis cannot be read."""

    try:
        return _load(redis_cache.get_redis_client(), state_key(season, week)), "ok"
    except Exception:  # noqa: BLE001 - fail open
        logger.debug("desk live feed state unavailable", exc_info=True)
        return None, "unavailable"


def refresh(
    season: int,
    week: int,
    source: EventSource,
    *,
    now: float | None = None,
    players: Any = None,
) -> tuple[dict[str, Any] | None, str]:
    """Detect new events once for everybody; returns ``(state, status)``.

    status: ``ok`` (refreshed or recently refreshed), ``stats_missing`` (the source gave nothing; old state kept),
    ``unavailable`` (Redis down). Only the worker that wins a short lock does the diff; the rest read its result."""

    now = time.time() if now is None else now
    try:
        client = redis_cache.get_redis_client()
        key = state_key(season, week)
        state = _load(client, key)
        if state.get("t") is not None and now - number_or_default(state.get("t")) < MIN_REFRESH_SECONDS:
            return state, "ok"
        if not client.set(_lock_key(season, week), "1", nx=True, ex=LOCK_SECONDS):
            return state, "ok"
    except Exception:  # noqa: BLE001 - fail open
        logger.debug("desk live feed refresh unavailable", exc_info=True)
        return None, "unavailable"
    try:
        snapshot = source.fetch(season, week)
        if snapshot is None or not snapshot.lines:
            return state, "stats_missing"
        if players is None:
            try:
                from modules import sleeper

                players = sleeper.get_players()
            except Exception:  # noqa: BLE001
                players = None
        nxt = diff(state, snapshot.lines, season=season, week=week, now=now, players=players)
        client.set(key, json.dumps(nxt), ex=STATE_TTL_SECONDS)
        return nxt, "ok"
    except Exception:  # noqa: BLE001 - never break the Desk
        logger.debug("desk live feed refresh failed", exc_info=True)
        return state, "stats_missing"
    finally:
        try:
            client.delete(_lock_key(season, week))
        except Exception:  # noqa: BLE001
            pass


def present(
    state: Mapping[str, Any] | None,
    leagues: list[Mapping[str, Any]],
    *,
    now: float | None = None,
) -> dict[str, Any]:
    """One user's events and withdrawn ids from the shared state.

    ``leagues``: ``{"league_id", "league_name", "scoring", "mine": set[str], "opponent": set[str] | None}``. An event
    is kept when its player is a starter (theirs, or the opponent's) in at least one league, and each such league
    scores the stored stat delta with its OWN scoring settings. ``effect`` says whom it helps in that league."""

    now = time.time() if now is None else now
    events_out: list[dict[str, Any]] = []
    withdrawn: list[str] = []
    for event in (state or {}).get("events") or []:
        pid = str(event.get("player_id") or "")
        affects: list[dict[str, Any]] = []
        for league in leagues:
            side = "mine" if pid in league["mine"] else "opponent" if pid in (league.get("opponent") or ()) else None
            if side is None:
                continue
            points = live_big_plays.score_stat_delta(None, event.get("delta") or {}, league.get("scoring"))
            effect: str | None = None
            if points is not None and abs(points) >= 0.05:
                gain = points > 0
                effect = "helps_you" if (gain == (side == "mine")) else "helps_opponent"
            affects.append(
                {
                    "league_id": league["league_id"],
                    "league_name": league["league_name"],
                    "side": side,
                    "points": points,
                    "effect": effect,
                }
            )
        if not affects:
            continue
        if event.get("status") == "withdrawn":
            withdrawn.append(event["id"])
            continue
        events_out.append(
            {
                "id": event["id"],
                "noticed_at": _iso(event.get("at")),
                "player_id": pid,
                "name": event.get("name"),
                "team": event.get("team"),
                "position": event.get("position"),
                "kind": event.get("kind"),
                "headline": event.get("headline"),
                "approx": bool(event.get("approx")),
                "corrected": event.get("status") == "corrected",
                "leagues": affects,
            }
        )
    return {"events": events_out[:MAX_RETURNED_EVENTS], "withdrawn_ids": withdrawn}


def _iso(ms: Any) -> str | None:
    if not isinstance(ms, (int, float)):
        return None
    from datetime import datetime, timezone

    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).isoformat(timespec="seconds")


def feed_state(status: str, state: Mapping[str, Any] | None, *, live: bool, now: float) -> str:
    """The one word the client reads: unavailable | stats_missing | stats_late | warming_up | quiet | ok."""

    if status == "unavailable" or state is None:
        return "unavailable"
    if live and (status == "stats_missing" and not state.get("t")):
        return "stats_missing"
    if live and state.get("t") is not None and now - number_or_default(state["t"]) > STATS_LATE_SECONDS:
        return "stats_late"
    if live and (state.get("t") is None or state.get("baseline_at") == state.get("t")):
        return "warming_up"  # only the first reading exists: nothing to compare yet
    return "ok" if live else "quiet"


def league_context(
    league_id: str,
    league_name: str,
    sleeper_username: str,
    week: int,
) -> dict[str, Any]:
    """One Sleeper league's side of the mapping, from the same cached reads the Matchup page makes (no new upstream
    call kind). ``{"skip": reason}`` when the league has no readable matchup this week."""

    from modules import sleeper, sleeper_leagues

    base = {"league_id": league_id, "league_name": league_name}
    league = sleeper.get_league(league_id)
    if not league:
        return {**base, "skip": "unavailable"}
    user_id = sleeper_leagues.resolve_sleeper_user_id(sleeper_username) if sleeper_username else None
    if not user_id:
        return {**base, "skip": "no_roster"}
    mine = next((r for r in sleeper.get_rosters(league_id) or [] if str(r.get("owner_id") or "") == user_id), None)
    if mine is None:
        return {**base, "skip": "no_roster"}
    roster_id = str(mine.get("roster_id") or "")
    matchups = sleeper.get_matchups(league_id, int(week)) or []
    mine_entry = next((m for m in matchups if str(m.get("roster_id") or "") == roster_id), None)
    if mine_entry is None:
        return {**base, "skip": "no_matchup"}
    other = None
    if mine_entry.get("matchup_id") is not None:
        other = next(
            (m for m in matchups if m.get("matchup_id") == mine_entry.get("matchup_id") and str(m.get("roster_id") or "") != roster_id),
            None,
        )

    def ids(entry: Mapping[str, Any] | None) -> set[str]:
        return {str(p) for p in (entry or {}).get("starters") or [] if p and str(p) != "0"}

    scoring = league.get("scoring_settings")
    return {
        **base,
        "scoring": scoring if isinstance(scoring, dict) and scoring else None,
        "mine": ids(mine_entry),
        "opponent": ids(other) if other is not None else None,
    }
