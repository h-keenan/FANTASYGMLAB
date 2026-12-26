"""Basketball push alerts: pick voided, locks in about an hour, week ready.

Pure detectors plus a thin read layer. The existing push sweep (modules.push_triggers, run by the
box timer through scripts/run_push_trigger_sweep.py) calls ``fetch_basketball_items`` and feeds the
items through its normal pipeline: category toggle, dedupe against push_notification_log by
``recommendation_id``, quiet hours, caps, one batched Expo push. Nothing here sends anything.

Off unless BASKETBALL_ENABLED is on (same flag as the API). A pick voids by the same rule the API
uses (``picks.reconcile``), so a push and the My week screen never disagree. Nothing is invented:
a pick with no known game never alerts, and a missing read yields no items.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Iterable, Mapping, Optional

from modules.nba import picks as pk
from modules.nba.api import basketball_enabled
from modules.nba.types import OPEN, VOIDED, Game, GameLog, Pick, Player
from modules.player_names import short_player_name

PICK_VOIDED = "bb_pick_voided"
LOCK_SOON = "bb_lock_soon"
WEEK_READY = "bb_week_ready"
BASKETBALL_CATEGORIES = (PICK_VOIDED, LOCK_SOON, WEEK_READY)

# The sweep runs every 30 minutes; a 60-minute-wide window guarantees a run lands in it, and the
# per-pick dedupe key makes sure that only one of the runs inside it pushes.
LOCK_SOON_MIN = timedelta(minutes=30)
LOCK_SOON_MAX = timedelta(minutes=90)
# "Week ready" is for the start of a week, not a nag for someone who joins on Saturday.
WEEK_READY_MAX_AGE = timedelta(hours=48)
VOID_REASONS = ("late_scratch", "dnp")
ID_CHUNK = 100

Getter = Callable[[str, Mapping[str, str]], Optional[list]]  # (table, params) -> rows, None on failure


def _dt(value: Any) -> Optional[datetime]:
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def voided_copy(name: str, void_reason: str, games_left: bool) -> str:
    who = short_player_name(name) or "A player"
    if void_reason == "dnp":
        lead = f"{who} did not play, so that game does not count."
    else:
        lead = f"{who} was ruled out before tip-off, so that game does not count."
    if games_left:
        return f"{lead} Choose another game this week."
    return f"{lead} No games are left this week, so this pick scores 0."


def lock_soon_copy(name: str) -> str:
    who = short_player_name(name) or "A player"
    return f"{who}'s game locks in about an hour. Change this pick before tip-off if you want a different game."


WEEK_READY_COPY = "Your basketball week is ready. Review your picks before the first tip-off."


def _item(category: str, headline: str, key: str, *, player_id: str = "", player_name: str = "") -> dict:
    item: dict = {"league_id": "", "league_name": "", "category": category, "headline": headline,
                  "recommendation_id": key}
    if player_id:
        item["player_id"] = player_id
        item["player_name"] = player_name
    return item


def build_items(*, period_id: str, games: Iterable[Game], picks_by_user: Mapping[str, list],
                players: Mapping[str, Any], availability: Mapping[str, str], logs: Mapping[tuple, GameLog],
                squad_users: Iterable[str], period_start: datetime, now: datetime) -> dict:
    """user_id -> list of push items for the current week. Pure.

    ``players`` maps player_id -> Player, ``availability`` player_id -> label, ``logs`` maps
    (game_id, player_id) -> GameLog. ``squad_users`` are users with a squad this season.
    """
    games = list(games)
    by_id = {g.game_id: g for g in games}
    out: dict = {}

    def add(uid: str, item: dict) -> None:
        out.setdefault(uid, []).append(item)

    for uid, picks in picks_by_user.items():
        for pick in picks:
            if pick.superseded or not pick.game_id:
                continue
            game = by_id.get(pick.game_id)
            player = players.get(pick.player_id)
            if game is None or player is None:
                continue
            avail = availability.get(pick.player_id, "available")
            log = logs.get((pick.game_id, pick.player_id))
            if log is not None and not (log.final and log.dnp):
                log = None  # only a final DNP changes a pick here; settling is not an alert
            try:
                state = pk.reconcile(pick, game, now, avail, log, None)
            except pk.PickError:
                continue
            base = f"{period_id}:{pick.player_id}:{pick.game_id}"
            if state.state == VOIDED and state.void_reason in VOID_REASONS:
                left = [g for g in pk.eligible_games(games, player.team_id, now) if g.game_id != pick.game_id]
                add(uid, _item(PICK_VOIDED, voided_copy(player.name, state.void_reason, bool(left)),
                               f"{PICK_VOIDED}:{base}", player_id=pick.player_id, player_name=player.name))
            elif state.state == OPEN and game.status == "scheduled":
                until = game.tip_utc - now
                if LOCK_SOON_MIN < until <= LOCK_SOON_MAX:
                    add(uid, _item(LOCK_SOON, lock_soon_copy(player.name), f"{LOCK_SOON}:{base}",
                                   player_id=pick.player_id, player_name=player.name))

    if timedelta(0) <= now - period_start <= WEEK_READY_MAX_AGE:
        for uid in squad_users:
            add(uid, _item(WEEK_READY, WEEK_READY_COPY, f"{WEEK_READY}:{period_id}"))
    return out


def _chunks(ids: list, size: int = ID_CHUNK):
    for i in range(0, len(ids), size):
        yield ids[i:i + size]


def fetch_basketball_items(get: Getter, user_ids: list, now: datetime, *,
                           environ: Optional[Mapping[str, str]] = None) -> dict:
    """user_id -> items for opted-in ``user_ids``. Flag off, any failed read, or no live week: {}.

    ``get`` is a service-role PostgREST reader (the sweep supplies it); every user-owned read is
    filtered to ``user_ids``.
    """
    if not basketball_enabled(environ) or not user_ids:
        return {}
    iso = now.isoformat()
    periods = get("bb_period", {"select": "*", "start_utc": f"lte.{iso}", "end_utc": f"gt.{iso}", "limit": "1"})
    if not periods or periods[0].get("kind") != "week":
        return {}
    period = periods[0]
    start = _dt(period.get("start_utc"))
    pid, season = str(period["period_id"]), str(period.get("season") or "")
    rows = get("bb_game", {"select": "*", "period_id": f"eq.{pid}"})
    if rows is None or start is None:
        return {}
    games = []
    for r in rows:
        tip = _dt(r.get("tip_utc"))
        if tip:
            games.append(Game(r["game_id"], r["home_team_id"], r["away_team_id"], tip, r.get("status", "scheduled")))

    picks_by_user: dict = {}
    squad_users: set = set()
    for chunk in _chunks(list(user_ids)):
        inlist = "in.(" + ",".join(chunk) + ")"
        pick_rows = get("bb_pick", {"select": "*", "period_id": f"eq.{pid}", "superseded_by": "is.null",
                                    "user_id": inlist})
        squad_rows = get("bb_squad", {"select": "user_id", "season": f"eq.{season}", "user_id": inlist})
        if pick_rows is None or squad_rows is None:
            return {}
        for r in pick_rows:
            picks_by_user.setdefault(str(r["user_id"]), []).append(Pick(
                user_id=str(r["user_id"]), period_id=r["period_id"], player_id=r["player_id"],
                game_id=r.get("game_id"), source=r.get("source", "auto"), state=r.get("state", "open"),
                void_reason=r.get("void_reason") or "", reopened=bool(r.get("reopened")),
                confirmed=bool(r.get("confirmed"))))
        squad_users.update(str(r["user_id"]) for r in squad_rows)

    player_ids = sorted({p.player_id for ps in picks_by_user.values() for p in ps})
    players, availability = {}, {}
    for chunk in _chunks(player_ids):
        prow = get("bb_player", {"select": "*", "player_id": "in.(" + ",".join(chunk) + ")"})
        if prow is None:
            return {}
        for r in prow:
            players[r["player_id"]] = Player(r["player_id"], r.get("team_id") or "", r.get("name", ""), r.get("pos", ""))
            availability[r["player_id"]] = r.get("status") or "available"

    logs: dict = {}
    final_ids = sorted({g.game_id for g in games if g.status == "final"})
    for chunk in _chunks(final_ids):
        lrows = get("bb_game_log", {"select": "game_id,player_id,minutes,dnp,final", "dnp": "eq.true",
                                    "game_id": "in.(" + ",".join(chunk) + ")"})
        if lrows is None:
            return {}
        for r in lrows:
            logs[(r["game_id"], r["player_id"])] = GameLog(
                r["game_id"], r["player_id"], float(r.get("minutes") or 0), None, bool(r.get("dnp")),
                bool(r.get("final")))

    return build_items(period_id=pid, games=games, picks_by_user=picks_by_user, players=players,
                       availability=availability, logs=logs, squad_users=sorted(squad_users),
                       period_start=start, now=now)
