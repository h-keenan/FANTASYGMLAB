"""Alerts for Fantasy Sim friends leagues (``SIM_ALERTS_ENABLED``, default off).

What a person hears about, when it happens: their game was played (win or loss with the score), a trade offer came in, their draft is about to start,
they are on the clock, and (for the commissioner) somebody joined the league. Each one is a push on the phone and a row in the alerts list and bell.

How it works, in four rules:

* **Right when it happens.** The league worker pass (``league_core.run_pass``), the request that makes an offer or joins a lobby, and the draft
  room call in here right after their own write. Nothing waits for a schedule. A failure here is logged and swallowed: it never stops a game.
* **Exactly once.** Before anything is sent, one row per (person, thing) is written to ``push_notification_log`` (primary key user + id). The first
  writer wins, a second pass, a repeated request or a second process gets a conflict and sends nothing. The row is written with an old ``sent_at``
  so it never counts toward the weekly push cap of the other push categories. A push that could not leave the building gives its row back, so
  the next pass (the recovery window) tries again.
* **Only what that person may see.** A message carries the person's own score, the other team's name as that person sees it, and the players in
  an offer sent to them. Never an account, a bid or a lineup. A hidden team name reads "Team N".
* **Never**: about your own action, about a seat an AI GM runs, for a blocked person's offer, for somebody who left or was removed, or for a
  finished or deleted league.

The list people read in the app is not stored: ``feed`` works the same facts out again on read (a game from the last days, offers waiting for an
answer, a draft room that is open), so it can never disagree with the league. Read marks reuse ``mobile_alert_reads`` through the existing
alerts route. The spare timer (``maybe_catch_up``) lets a normal read start a worker pass in the API process if the server timer has stopped.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import threading
import time
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Mapping, Sequence
from urllib import request as urlrequest

from modules.sim import draft_config, game_autosub
from modules.sim import draft_room as room_rules
from modules.sim import league_core as core
from modules.sim import league_views as views
from modules.sim.league_store import GONE, LEAGUES, TICKS, LeagueStore, iso, parse_time
from modules.sim.lobby import LOBBIES, LobbyStore
from modules.sim.store import CONFLICT, SimStoreError
from modules.sim.types import is_pick_id
from modules.sim.user_blocks import Blocks

log = logging.getLogger(__name__)

ENV_FLAG = "SIM_ALERTS_ENABLED"
CATEGORY = "sim_leagues"  # the on/off key in user_settings.settings.push_categories (default on)
SOURCE = "Fantasy Sim leagues"
PUSH_LOG = "push_notification_log"
TOKENS = "push_tokens"
SETTINGS = "user_settings"
READS = "mobile_alert_reads"
EXPO_URL = "https://exp.host/--/api/v2/push/send"
BOOKKEEPING_SENT_AT = "2000-01-01T00:00:00Z"  # claim rows are bookkeeping: an old stamp keeps them out of the weekly and daily caps

RECOVER = timedelta(minutes=15)  # a worker pass looks back this far for games whose alert did not go out (a crash, storage down)
FEED_WINDOW = timedelta(days=3)
SOON_SECONDS = 15 * 60  # "your draft is about to start" from this long before
BUDGET_SECONDS = 8.0  # one delivery call never runs longer than this
HTTP_SECONDS = 5
MAX_PUSH_USERS = 200
FEED_CACHE_SECONDS = 20
CATCH_UP_STALE = timedelta(seconds=45)  # the server timer fires every minute and plays a due league at once: one this late means it has stopped
CATCH_UP_GAP_SECONDS = 30

# Request paths run delivery on a short-lived thread so the request is answered first. Tests turn this off to look at the result.
RUN_ASYNC = True


def enabled(environ: Mapping[str, str] | None = None) -> bool:
    env = environ if environ is not None else os.environ
    return str(env.get(ENV_FLAG, "")).strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Alert:
    user_id: str
    key: str  # one per (person, thing): the exactly-once identity
    kind: str  # game | final | friend_request | friend_accepted | invite | offer | joined | draft_soon | on_clock
    title: str
    body: str
    league_id: str
    at: str  # when it happened (UTC, the league tables' format)
    path: str  # the web page it opens
    screen: str  # the app screen it opens
    params: Mapping[str, Any] = field(default_factory=dict)
    result: str = ""  # a game: win | loss | tie
    claim: str = ""  # the exactly-once identity when it is not the key (an away person hears about games once a day, not once a game)

    def data(self) -> dict[str, Any]:
        return {"category": CATEGORY, "type": "sim_league_alert", "kind": self.kind, "league_id": self.league_id, "url": self.path,
                "screen": self.screen, "params": dict(self.params), "alert_key": alert_key(self.key)}


def once_key(a: Alert) -> str:
    return a.claim or a.key


def alert_key(key: str) -> str:
    """The opaque identity the alerts list and read marks use (never the raw key)."""

    return hashlib.sha256(key.encode("utf-8")).hexdigest()[:32]


# ------------------------------------------------------------------------------------------------------ words


def _pts(value: Any) -> str:
    return f"{float(value):.1f}"


def _list(names: Sequence[str]) -> str:
    shown = list(names[:2])
    extra = len(names) - len(shown)
    if extra > 0:
        return f"{', '.join(shown)} and {extra} more"
    return " and ".join(shown) if shown else "nothing"


def _asset(snap: Any, pid: str) -> str:
    if is_pick_id(pid):
        return "a draft pick"
    player = snap.players.get(pid)
    return player.name if player else "a player"


def _team_name(snap: Any, members: Sequence[Mapping[str, Any]], tid: str) -> str:
    """A team's name as a league member sees it: a name a founder or enough reports hid reads "Team N"."""

    held = next((m for m in members if str(m.get("tid") or "") == str(tid) and m.get("status", "active") not in GONE), None)
    if held is not None and held.get("name_review") == "hidden":
        return f"Team {tid}"
    try:
        return str(snap.team(tid).name)
    except KeyError:
        return "A team"


def _epoch(text: str) -> int:
    try:
        return int(parse_time(text).timestamp())
    except ValueError:
        try:
            return int(datetime.fromisoformat(text.replace("Z", "+00:00")).timestamp())
        except ValueError:
            return 0


# ------------------------------------------------------------------------------------------------------ facts


def _live(league: Mapping[str, Any] | None) -> bool:
    """Only a friends league that is still going: never a finished, cancelled or deleted one."""

    return league is not None and league.get("variant") == "private" and league.get("status") in ("open", "playing")


def _active(members: Sequence[Mapping[str, Any]]) -> list[Mapping[str, Any]]:
    return [m for m in members if m.get("status", "active") not in GONE]


def game_alerts(store: LeagueStore, league: Mapping[str, Any], now: datetime, *, within: timedelta = RECOVER, only: str = "") -> list[Alert]:
    """One alert for each person whose seat played the league's last game night, when that night was inside ``within``."""

    lid = str(league["id"])
    if league.get("status") not in ("playing", "complete") or league.get("variant") != "private":
        return []
    ticks = store.ticks(lid)
    if not ticks:
        return []
    ran = str(ticks[-1].get("ran_at") or "")
    if not ran or now - parse_time(ran) > within:
        return []  # a league that finished before this window stays silent
    members = _active(store.members([lid])[lid])
    if only:
        members = [m for m in members if str(m["user_id"]) == only]
    members = [m for m in members if m.get("tid")]  # a seat nobody ever held, or whose person left or was removed, has nobody to tell
    if not members:
        return []
    snap = core.get_snapshot(store, lid)
    state = store.load_state(lid, snap)
    if not state.history:
        return []
    week = int(state.history[-1]["week"])
    everyone = _active(store.members([lid])[lid])
    names = {t.tid: _team_name(snap, everyone, t.tid) for t in snap.teams}
    over = league.get("status") == "complete" or state.status == "complete"
    champion = str(state.champion or "")
    out: list[Alert] = []
    for m in members:
        tid = str(m["tid"])
        seat = state.seats.get(tid)
        if seat is None:
            continue
        away = seat.get("mode") != "human"
        if away and (seat.get("mode") != "autopilot" or seat.get("hand")):
            continue  # an AI GM the commissioner handed the seat to: nobody to tell
        extra = " The AI GM is running your team and you can take it back." if away else ""
        you = views._last_result(state, tid, names)
        mine = (you or {}).get("you")
        uid = str(m["user_id"])
        score = f"{_pts(mine['your_pts'])} to {_pts(mine['opp_pts'])}" if mine else ""
        if over:
            if mine and champion == tid:
                body = f"You won {score} against {mine['opponent']} and you are the champion."
            elif mine and mine["result"] == "loss" and champion and champion in (mine_game_teams(state, tid)):
                body = f"You lost {score} to {mine['opponent']} in the final."
            else:
                body = f"The season is over. {names.get(champion, 'A team')} won the title." if champion else "The season is over."
            out.append(Alert(uid, f"simalert:final:{lid}", "final", "The season is over", body + extra, lid, ran, f"/sim-leagues/{lid}/season",
                             "SimLeagueSeason", {"id": lid}, mine["result"] if mine else ""))
            continue
        if not mine:
            continue  # a bye
        verb = {"win": "won", "loss": "lost", "tie": "tied"}[mine["result"]]
        sub = game_autosub.alert_sentence(snap, state, tid)  # "Autosub put Keller in for Ross." (nothing when nobody was swapped in)
        body = f"You {verb} {score} against {mine['opponent']}." + (f" {sub}" if sub else "") + extra
        day = ran[:10]
        out.append(Alert(uid, f"simalert:game:{lid}:{week}", "game", "Your game was played", body, lid, ran,
                         f"/sim-leagues/{lid}", "SimLeagueDetail", {"id": lid}, mine["result"], claim=f"simalert:away:{day}" if away else ""))
    return out


def mine_game_teams(state: Any, tid: str) -> tuple[str, ...]:
    """Both teams of ``tid``'s game in the last night played (empty on a bye)."""

    g = next((g for g in state.history[-1]["games"] if tid in (g["home"], g["away"])), None)
    return (str(g["home"]), str(g["away"])) if g else ()


def _blocked_between(store: LeagueStore, a: str, b: str) -> bool:
    """True when either person blocked the other. A block table that is not set up has no blocks; storage that cannot be reached fails closed."""

    try:
        return Blocks(store.b).between(a, b)
    except SimStoreError as exc:
        return "Could not reach" in str(exc)


def offer_alert(store: LeagueStore, league: Mapping[str, Any], snap: Any, members: Sequence[Mapping[str, Any]], row: Mapping[str, Any]) -> Alert | None:
    """The alert for one open offer, to the person it was made to (None for an offer to an AI team, from yourself, from a blocked person)."""

    to_user, from_user = str(row.get("to_user") or ""), str(row.get("from_user") or "")
    lid = str(league["id"])
    if not to_user or to_user == from_user or row.get("status") != "open" or not _live(league):
        return None
    me = next((m for m in _active(members) if str(m["user_id"]) == to_user), None)
    if me is None or (from_user and _blocked_between(store, to_user, from_user)):
        return None
    team = _team_name(snap, members, str(row["from_tid"]))
    give = _list([_asset(snap, p) for p in row.get("give") or []])
    get = _list([_asset(snap, p) for p in row.get("get") or []])
    return Alert(to_user, f"simalert:offer:{row['id']}", "offer", "You got a trade offer", f"{team} offered {give} for your {get}.", lid,
                 str(row.get("created_at") or iso(datetime.now(timezone.utc))), *(("/sim-leagues/%s/draft" % lid, "SimLeagueDraft") if league.get("status") == "open" else (f"/sim-leagues/{lid}/trades", "SimLeagueTrades")), {"id": lid})


def draft_alerts(league: Mapping[str, Any], members: Sequence[Mapping[str, Any]], snap: Any, state: Any, now: datetime, *, only: str = "") -> list[Alert]:
    """"Your draft is about to start" for everyone, and "You are on the clock" for the person whose pick it is (a person, not an AI GM or autopick)."""

    room = getattr(state, "room", None)
    if not _live(league) or room is None or state.status != "drafting":
        return []
    lid, out = str(league["id"]), []
    people = [m for m in _active(members) if m.get("tid")]
    if room["state"] == "scheduled" and not room.get("manual"):
        left = int(room["start_at"]) - int(now.timestamp())
        if 0 < left <= SOON_SECONDS:
            when = draft_config.eastern_text(datetime.fromtimestamp(int(room["start_at"]), timezone.utc))
            for m in people:
                out.append(Alert(str(m["user_id"]), f"simalert:draftsoon:{lid}:{int(room['start_at'])}", "draft_soon", "Your draft is about to start",
                                 f"The draft for {league.get('name') or 'your league'} starts {when}.", lid, iso(now), f"/sim-leagues/{lid}/draft",
                                 "SimLeagueDraft", {"id": lid}))
    elif room["state"] == "live":
        tid = room_rules.on_clock(state, snap)
        held = next((m for m in people if str(m["tid"]) == str(tid)), None)
        seat = state.seats.get(str(tid)) or {}
        own_pick = bool(state.picks) and str(state.picks[-1]["team"]) == str(tid)
        if held is not None and not room["auto"].get(str(tid)) and seat.get("mode") != "autopilot" and not own_pick:
            n = int(state.pick_index)
            out.append(Alert(str(held["user_id"]), f"simalert:clock:{lid}:{n}", "on_clock", "You are on the clock",
                             f"Pick {n + 1} is yours. You have {draft_config.pick_time(room['seconds'])}.", lid, iso(now), f"/sim-leagues/{lid}/draft",
                             "SimLeagueDraft", {"id": lid}))
    return [a for a in out if not only or a.user_id == only]


def joined_alert(store: LeagueStore, lobby: Mapping[str, Any], joiner_id: str, team_name: str, joined_at: str) -> Alert | None:
    """To the commissioner: somebody joined the lobby (None for their own seat, a blocked person, or a host who left)."""

    host = str(lobby.get("host_user_id") or "")
    if not host or host == joiner_id or _blocked_between(store, host, joiner_id):
        return None
    from modules.sim.names import name_allowed

    shown = team_name if team_name and name_allowed(team_name) else "A new team"
    code, lid = str(lobby.get("code") or ""), str(lobby["id"])
    return Alert(host, f"simalert:joined:{lid}:{joiner_id}", "joined", "Someone joined your league", f"{shown} joined {lobby.get('name') or 'your league'}.",
                 lid, joined_at, f"/sim-lobby/{code}", "SimLobbyDetail", {"code": code})


def seat_taken_alert(store: LeagueStore, league: Mapping[str, Any], joiner_id: str, tid: str, team_name: str, joined_at: str) -> Alert | None:
    """To the commissioner of a started league: somebody took an open seat (None for their own seat, a blocked person, a host who is not in the league)."""

    host, lid = str(league.get("host_user_id") or ""), str(league["id"])
    if not _live(league) or not host or host == joiner_id or _blocked_between(store, host, joiner_id):
        return None
    if not any(str(m["user_id"]) == host for m in _active(store.members([lid])[lid])):
        return None
    from modules.sim.names import name_allowed

    shown = team_name if team_name and name_allowed(team_name) else "A new team"
    return Alert(host, f"simalert:joined:{lid}:{joiner_id}:{tid}", "joined", "Someone joined your league", f"{shown} joined {league.get('name') or 'your league'}.",
                 lid, joined_at, f"/sim-leagues/{lid}", "SimLeagueDetail", {"id": lid})


def _who(store: LeagueStore, viewer: str, other: str) -> str:
    """Another person's username as ``viewer`` reads it ("Someone" when they have none, or it is hidden or reported)."""

    from modules.sim import friends

    found = friends.names_of(store, viewer, [other]).get(other)
    return found.display if found is not None else "Someone"


def _friend_ok(store: LeagueStore, receiver: str, other: str, *, respect_off: bool) -> bool:
    """No alert between a blocked pair (either way), and, for requests, not to somebody who turned "allow requests" off."""

    from modules.sim import friends

    if not receiver or not other or receiver == other or friends.is_blocked(store, receiver, other):
        return False
    return not (respect_off and receiver in friends.requests_off(store, [receiver]))


def friend_request_alert(store: LeagueStore, sender: str, receiver: str, created_at: str) -> Alert | None:
    """To the person asked: somebody sent them a friend request."""

    if not _friend_ok(store, receiver, sender, respect_off=True):
        return None
    return Alert(receiver, f"simalert:freq:{sender}:{receiver}:{created_at}", "friend_request", "Friend request", f"{_who(store, receiver, sender)} sent you a friend request.",
                 "", created_at, "/friends?tab=friends", "Friends", {"tab": "friends"})


def friend_accepted_alert(store: LeagueStore, acceptor: str, sender: str, created_at: str, now: str) -> Alert | None:
    """To the person who asked: the other one said yes."""

    if not _friend_ok(store, sender, acceptor, respect_off=True):
        return None
    return Alert(sender, f"simalert:facc:{sender}:{acceptor}:{created_at}", "friend_accepted", "Friend request accepted",
                 f"{_who(store, sender, acceptor)} accepted your friend request.", "", now, "/friends?tab=friends", "Friends", {"tab": "friends"})


def invite_alert(store: LeagueStore, lobby: Mapping[str, Any], inviter: str, invitee: str, created_at: str) -> Alert | None:
    """To a friend: somebody invited them to a lobby that has not started."""

    if lobby.get("started_at") or not _friend_ok(store, invitee, inviter, respect_off=False):
        return None
    code, lid = str(lobby.get("code") or ""), str(lobby["id"])
    return Alert(invitee, f"simalert:invite:{lid}:{inviter}:{invitee}", "invite", "League invite",
                 f"{_who(store, invitee, inviter)} invited you to {lobby.get('name') or 'a league'}.", lid, created_at, f"/sim-lobby/{code}",
                 "SimLobbyDetail", {"code": code})


# ------------------------------------------------------------------------------------------------------ delivery


def _rows(store: LeagueStore, table: str, **kw: Any) -> list[dict[str, Any]]:
    rows, err = store.b.select(table, **kw)
    if err:
        raise SimStoreError(err)
    return rows


def claim(store: LeagueStore, user_id: str, key: str, league_id: str) -> bool | None:
    """True when this call is the first to take (person, thing); False when somebody already did; None when the log cannot be written."""

    ok, err = store.b.insert(PUSH_LOG, {"user_id": user_id, "recommendation_id": key, "league_id": league_id, "sent_at": BOOKKEEPING_SENT_AT})
    if ok:
        return True
    return False if err == CONFLICT else None


def release(store: LeagueStore, user_id: str, key: str) -> None:
    try:
        store.b.delete(PUSH_LOG, filters={"user_id": user_id, "recommendation_id": key})
    except Exception:  # noqa: BLE001 - a row that stays only means that one alert is not retried
        log.exception("sim alert release failed")


def _quiet(settings: Mapping[str, Any], tz_name: str, now: datetime) -> bool:
    """The person's own quiet hours (default 22:00 to 08:00 where they are)."""

    prefs = settings.get("notification_prefs") if isinstance(settings.get("notification_prefs"), Mapping) else {}
    if prefs.get("quiet_hours_enabled") is False:
        return False
    try:
        start, end = int(prefs.get("quiet_start", 22)), int(prefs.get("quiet_end", 8))
    except (TypeError, ValueError):
        start, end = 22, 8
    name = str(prefs.get("timezone") or tz_name or "America/New_York")
    try:
        from zoneinfo import ZoneInfo

        hour = now.astimezone(ZoneInfo(name)).hour
    except Exception:  # noqa: BLE001
        hour = (now.astimezone(timezone.utc).hour - 5) % 24
    return (start <= hour or hour < end) if start > end else (start <= hour < end)


def _person(store: LeagueStore, user_id: str, now: datetime) -> tuple[bool, list[str]] | None:
    """(may push now, the phone tokens) or None when it could not be told (settings or tokens unreadable)."""

    try:
        rows = _rows(store, SETTINGS, filters={"user_id": user_id}, limit=1)
        tokens = _rows(store, TOKENS, filters={"user_id": user_id})
    except SimStoreError:
        return None
    settings = rows[0].get("settings") if rows and isinstance(rows[0].get("settings"), Mapping) else {}
    cats = settings.get("push_categories") if isinstance(settings.get("push_categories"), Mapping) else {}
    live = [str(t.get("expo_push_token") or "") for t in tokens]
    live = [t for t in live if t.startswith(("ExponentPushToken[", "ExpoPushToken["))]
    tz = next((str(t.get("timezone") or "") for t in tokens if t.get("timezone")), "")
    return bool(cats.get(CATEGORY, True)) and not _quiet(settings, tz, now), live


def expo_send(tokens: Sequence[str], title: str, body: str, data: Mapping[str, Any]) -> bool:
    """One message to every phone of a person. True when Expo took them all."""

    try:
        for start in range(0, len(tokens), 100):
            messages = [{"to": t, "title": title, "body": body, "data": dict(data)} for t in tokens[start:start + 100]]
            req = urlrequest.Request(EXPO_URL, data=json.dumps(messages).encode("utf-8"),
                                     headers={"Content-Type": "application/json", "Accept": "application/json"}, method="POST")
            with urlrequest.urlopen(req, timeout=HTTP_SECONDS) as res:  # noqa: S310 - a fixed https address
                if res.status >= 300:
                    return False
        return True
    except Exception:  # noqa: BLE001
        return False


def _message(alerts: Sequence[Alert]) -> tuple[str, str, dict[str, Any]]:
    """One push for everything one person gets at once. Several games read as one message."""

    first = alerts[0]
    if len(alerts) == 1:
        return first.title, first.body, first.data()
    if all(a.kind == "game" and a.result for a in alerts):
        won, lost = sum(a.result == "win" for a in alerts), sum(a.result == "loss" for a in alerts)
        parts = [f"won {won}" if won else "", f"lost {lost}" if lost else ""]
        text = " and ".join(p for p in parts if p)
        body = f"You {text} in {len(alerts)} leagues." if text else f"{len(alerts)} of your games were played."
        data = {**first.data(), "kind": "games", "screen": "SimLeagues", "params": {}, "url": "/sim-leagues"}
        return "Your games were played", body, data
    data = {**first.data(), "kind": "updates", "screen": "SimLeagues", "params": {}, "url": "/sim-leagues"}
    return "Fantasy Sim leagues", f"You have {len(alerts)} new updates in your leagues.", data


def deliver(store: LeagueStore, alerts: Sequence[Alert], now: datetime, *, send: Callable[..., bool] | None = None) -> dict[str, int]:
    """Send each person what is new for them, once. Never raises."""

    out = {"claimed": 0, "sent": 0, "failed": 0, "skipped": 0}
    if not alerts or not enabled():
        return out
    sender = send or expo_send
    deadline = time.monotonic() + BUDGET_SECONDS
    by_user: dict[str, list[Alert]] = {}
    for a in alerts:
        if a.user_id and once_key(a) not in {once_key(x) for x in by_user.get(a.user_id, [])}:
            by_user.setdefault(a.user_id, []).append(a)
    for uid, mine in list(by_user.items())[:MAX_PUSH_USERS]:
        if time.monotonic() > deadline:
            out["skipped"] += len(mine)
            continue
        try:
            person = _person(store, uid, now)
            if person is None:
                out["skipped"] += len(mine)
                continue
            may_push, tokens = person
            fresh: list[Alert] = []
            for a in mine:
                got = claim(store, uid, once_key(a), a.league_id)
                if got:
                    fresh.append(a)
                elif got is None:
                    out["skipped"] += 1
            out["claimed"] += len(fresh)
            if not fresh or not may_push or not tokens:
                continue
            title, body, data = _message(fresh)
            if sender(tokens, title, body, data):
                out["sent"] += 1
            else:
                out["failed"] += 1
                for a in fresh:
                    release(store, uid, once_key(a))  # not sent: the next pass inside the recovery window tries again
        except Exception:  # noqa: BLE001 - one person's failure never stops the others or the game
            out["failed"] += 1
            log.exception("sim alert delivery failed")
    return out


_LOCAL = threading.local()


@contextmanager
def sync_mode():
    """The league worker is a short-lived process: inside it every alert is sent before the call returns, never on a thread that would be cut off."""

    before = getattr(_LOCAL, "sync", False)
    _LOCAL.sync = True
    try:
        yield
    finally:
        _LOCAL.sync = before


_POOL_WORKERS = 4  # request paths share a few threads: a burst of requests can never start a thread for each
_POOL_MAX_WAITING = 200
_POOL: Any = None
_POOL_LOCK = threading.Lock()
_WAITING = {"n": 0}


def _background(work: Callable[[], Any]) -> None:
    """Run delivery after the request is answered. In the worker (``sync_mode``) and in tests it runs at once; in the API process it goes to a small
    shared pool. When more than 200 are waiting (storage or Expo is slow) the newest is dropped and logged: the request never waits on it."""

    global _POOL
    if not RUN_ASYNC or getattr(_LOCAL, "sync", False):
        work()
        return
    with _POOL_LOCK:
        if _WAITING["n"] >= _POOL_MAX_WAITING:
            log.warning("sim alert dropped: %s waiting", _WAITING["n"])
            return
        if _POOL is None:
            from concurrent.futures import ThreadPoolExecutor

            _POOL = ThreadPoolExecutor(max_workers=_POOL_WORKERS, thread_name_prefix="sim-alerts")
        _WAITING["n"] += 1

    def run() -> None:
        try:
            work()
        finally:
            with _POOL_LOCK:
                _WAITING["n"] -= 1

    _POOL.submit(run)


def _safe(label: str, work: Callable[[], Any]) -> None:
    try:
        work()
    except Exception:  # noqa: BLE001
        log.exception("sim alert %s failed", label)


# ------------------------------------------------------------------------------------------------------ hooks


_HANDLED: set[tuple[str, int]] = set()


def after_pass(store: LeagueStore, now: datetime, *, send: Callable[..., bool] | None = None) -> dict[str, int]:
    """The league worker calls this after every pass: games played in the last minutes (also ones a crashed pass left behind), one message per person."""

    if not enabled():
        return {}
    out: dict[str, int] = {}

    def work() -> None:
        ticks, err = store.b.select(TICKS, filters={"ran_at": f"gte.{iso(now - RECOVER)}"}, limit=500)
        if err:
            return
        alerts: list[Alert] = []
        pending: list[tuple[str, int]] = []
        for lid in sorted({str(t["league_id"]) for t in ticks}):
            league = store.get(lid)
            if league is None or league.get("variant") != "private" or league.get("status") not in ("playing", "complete"):
                continue
            handled = (lid, int(league.get("tick_no") or 0))
            if handled in _HANDLED:
                continue
            alerts.extend(game_alerts(store, league, now))
            pending.append(handled)
        result = deliver(store, alerts, now, send=send)  # one call for the whole pass: a person whose games finished together gets one message
        out.update(result)
        if not result.get("skipped") and not result.get("failed"):
            if len(_HANDLED) > 2000:
                _HANDLED.clear()
            _HANDLED.update(pending)  # this process finished those game nights: later passes need not read them again

    _safe("pass", work)
    return out


def on_draft_change(store: LeagueStore, league: Mapping[str, Any], snap: Any, state: Any, now: datetime, *, send: Callable[..., bool] | None = None) -> None:
    """The draft room calls this when the clock moved on (a pick was written) and once a minute while a draft waits to start."""

    if not enabled():
        return

    def work() -> None:
        members = store.members([str(league["id"])])[str(league["id"])]
        deliver(store, draft_alerts(league, members, snap, state, now), now, send=send)

    _safe("draft", lambda: _background(work))


def after_offer(store: LeagueStore, league: Mapping[str, Any], snap: Any, members: Sequence[Mapping[str, Any]], row: Mapping[str, Any], now: datetime, *,
                send: Callable[..., bool] | None = None) -> None:
    """A trade offer was just stored (by a person, or by an AI team)."""

    if not enabled():
        return

    def work() -> None:
        found = offer_alert(store, league, snap, members, row)
        if found is not None:
            deliver(store, [found], now, send=send)

    _safe("offer", lambda: _background(work))


def after_join(store: LeagueStore, lobby: Mapping[str, Any], joiner_id: str, team_name: str, now: datetime, *, send: Callable[..., bool] | None = None) -> None:
    """Somebody just took a seat in a lobby."""

    if not enabled():
        return

    def work() -> None:
        found = joined_alert(store, lobby, joiner_id, team_name, iso(now))
        if found is not None:
            deliver(store, [found], now, send=send)

    _safe("join", lambda: _background(work))


def after_seat_taken(store: LeagueStore, league: Mapping[str, Any], joiner_id: str, tid: str, team_name: str, now: datetime, *,
                     send: Callable[..., bool] | None = None) -> None:
    """Somebody just took an open seat in a league that has started."""

    if enabled():
        _safe("seat taken", lambda: _background(lambda: _deliver_one(store, seat_taken_alert(store, league, joiner_id, tid, team_name, iso(now)), now, send)))


def after_friend_request(store: LeagueStore, sender: str, receiver: str, created_at: str, now: datetime, *, send: Callable[..., bool] | None = None) -> None:
    """A friend request was just stored."""

    if enabled():
        _safe("friend request", lambda: _background(lambda: _deliver_one(store, friend_request_alert(store, sender, receiver, created_at), now, send)))


def after_friend_accepted(store: LeagueStore, acceptor: str, sender: str, created_at: str, now: datetime, *, send: Callable[..., bool] | None = None) -> None:
    """A friend request was just accepted (also when the other person had asked at the same time)."""

    if enabled():
        _safe("friend accepted", lambda: _background(lambda: _deliver_one(store, friend_accepted_alert(store, acceptor, sender, created_at, iso(now)), now, send)))


def after_invite(store: LeagueStore, lobby: Mapping[str, Any], inviter: str, invitee: str, now: datetime, *, send: Callable[..., bool] | None = None) -> None:
    """A lobby invite was just stored."""

    if enabled():
        _safe("invite", lambda: _background(lambda: _deliver_one(store, invite_alert(store, lobby, inviter, invitee, iso(now)), now, send)))


def _deliver_one(store: LeagueStore, found: Alert | None, now: datetime, send: Callable[..., bool] | None) -> None:
    if found is not None:
        deliver(store, [found], now, send=send)


# ------------------------------------------------------------------------------------------------------ the list


_FEED: dict[str, tuple[float, list[dict[str, Any]]]] = {}
_FEED_LOCK = threading.Lock()


def clear_cache() -> None:
    with _FEED_LOCK:
        _FEED.clear()


def item_of(a: Alert) -> dict[str, Any]:
    """One alert as a row of the alerts list (the shape of a news alert, plus where it opens)."""

    return {"title": a.title, "link": a.path, "source": SOURCE, "summary": a.body, "published_ts": _epoch(a.at), "event_type": "league",
            "speculative": False, "alert_key": alert_key(a.key), "read": False, "matched_player": None, "matched_player_id": None,
            "matched_player_position": None, "matched_player_team": None, "matched_player_tier": None, "relevance_reason": None,
            "roster_relationship": None, "sim_screen": a.screen, "sim_params": dict(a.params)}


def feed(store: LeagueStore, user_id: str, now: datetime, *, limit: int = 6) -> list[dict[str, Any]]:
    """What the alerts list shows from the friends leagues: worked out on read, newest first, never raises. Empty with the flag off."""

    if not enabled() or not user_id:
        return []
    with _FEED_LOCK:
        hit = _FEED.get(user_id)
    if hit is not None and time.monotonic() - hit[0] < FEED_CACHE_SECONDS:
        return hit[1][:limit]
    found: list[Alert] = []
    try:
        ids = [str(m["league_id"]) for m in store.memberships(user_id)]
        leagues = sorted([r for r in store.by_ids(ids) if _live(r) or (r.get("variant") == "private" and r.get("status") == "complete")], key=lambda r: str(r.get("created_at") or ""), reverse=True)[:8]
        for league in leagues:
            _safe("feed", lambda league=league: found.extend(_league_feed(store, league, user_id, now)))
        _safe("feed lobbies", lambda: found.extend(_lobby_feed(store, user_id, now)))
        _safe("feed friends", lambda: found.extend(_friend_feed(store, user_id, now)))
    except SimStoreError:
        return []
    except Exception:  # noqa: BLE001
        log.exception("sim alert feed failed")
        return []
    found.sort(key=lambda a: _epoch(a.at), reverse=True)
    items = [item_of(a) for a in found]
    with _FEED_LOCK:
        if len(_FEED) > 2000:
            _FEED.clear()  # a bound on memory, not a cache policy: the next reads fill it again
        _FEED[user_id] = (time.monotonic(), items)
    return items[:limit]


def _league_feed(store: LeagueStore, league: Mapping[str, Any], user_id: str, now: datetime) -> list[Alert]:
    lid = str(league["id"])
    out: list[Alert] = []
    if league.get("status") == "complete":
        out.extend(game_alerts(store, league, now, within=FEED_WINDOW, only=user_id))
    elif league.get("status") == "playing":
        out.extend(game_alerts(store, league, now, within=FEED_WINDOW, only=user_id))
        from modules.sim import friend_trades

        if friend_trades.table_ready(store):
            snap, members = core.get_snapshot(store, lid), store.members([lid])[lid]
            for row in friend_trades.rows_of(store, lid, statuses=["open"], to_user=user_id):
                found = offer_alert(store, league, snap, members, row)
                if found is not None:
                    out.append(found)
    elif league.get("status") == "open" and draft_config.is_live(league):
        from modules.sim import live_draft

        snap = core.get_snapshot(store, lid)
        out.extend(draft_alerts(league, store.members([lid])[lid], snap, live_draft.load_room(store, lid, snap), now, only=user_id))
    return out


def _lobby_feed(store: LeagueStore, user_id: str, now: datetime) -> list[Alert]:
    """To a commissioner: the people who joined a lobby of theirs that has not started, in the last days."""

    lobbies = LobbyStore(store.b)
    mine = [r for r in lobbies._rows(LOBBIES, filters={"host_user_id": user_id, "started_at": "is.null"}) if not r.get("started_at")]
    out: list[Alert] = []
    for row in mine[:4]:
        for m in lobbies.members([str(row["id"])])[str(row["id"])]:
            when = _epoch(str(m.get("joined_at") or ""))
            if str(m["user_id"]) != user_id and now.timestamp() - when <= FEED_WINDOW.total_seconds():
                found = joined_alert(store, row, str(m["user_id"]), str(m.get("team_name") or ""), str(m.get("joined_at") or ""))
                if found is not None:
                    out.append(found)
    return out


def _friend_feed(store: LeagueStore, user_id: str, now: datetime) -> list[Alert]:
    """Friend requests waiting for an answer and lobby invites that still stand (the accepted message is a push only: nothing keeps it)."""

    from modules.sim import friend_invites, friends
    from modules.sim.league_store import FRIEND_INVITES, FRIEND_REQUESTS

    out: list[Alert] = []
    if not friends.enabled():
        return out
    for row in friends.rows(store, FRIEND_REQUESTS, filters={"to_id": user_id, "status": "open"}, order="id.desc", limit=4):
        if now.timestamp() - _epoch(str(row.get("created_at") or "")) <= FEED_WINDOW.total_seconds():
            found = friend_request_alert(store, str(row["from_id"]), user_id, str(row["created_at"]))
            if found is not None:
                out.append(found)
    lobbies = LobbyStore(store.b)
    invites = friends.rows(store, FRIEND_INVITES, filters={"invitee_id": user_id}, order="id.desc", limit=4)
    for entry in friend_invites.live(store, lobbies, invites)[:4]:
        row = entry["row"]
        lobby = lobbies.by_ids([str(row["lobby_id"])])
        found = invite_alert(store, lobby[0], str(row["inviter_id"]), user_id, str(row.get("created_at") or "")) if lobby else None
        if found is not None:
            out.append(found)
    return out


def read_keys(store: LeagueStore, user_id: str, league_ids: Sequence[str]) -> set[str]:
    """Which list rows this person already marked read (the same table the news alerts use)."""

    ids = [i for i in dict.fromkeys(str(x) for x in league_ids if x)]
    if not ids or not user_id:
        return set()
    try:
        rows = _rows(store, READS, filters={"user_id": user_id, "league_id": f"in.({','.join(ids)})"})
    except SimStoreError:
        return set()
    return {str(r.get("alert_key")) for r in rows if r.get("alert_key")}


def alert_source(backend_factory: Callable[[], Any], now: Callable[[], datetime] | None = None) -> Callable[..., list[dict[str, Any]]]:
    """What the service adds to its alerts list: ``source(user, limit, league_ids)`` -> rows (read marks filled in). Never raises."""

    clock = now or (lambda: datetime.now(timezone.utc))

    def source(user: Mapping[str, Any], limit: int, league_ids: Sequence[str]) -> list[dict[str, Any]]:
        try:
            if not enabled():
                return []
            store, moment, uid = LeagueStore(backend_factory()), clock(), str(user.get("id") or "")
            maybe_catch_up(store, moment)
            items = feed(store, uid, moment, limit=limit)
            if not items:
                return []
            marked = read_keys(store, uid, league_ids)
            return [{**i, "read": i["alert_key"] in marked} for i in items]
        except Exception:  # noqa: BLE001 - the news alerts are answered either way
            log.exception("sim alert list failed")
            return []

    return source


# ------------------------------------------------------------------------------------------------------ the spare timer

_CATCH = {"last": 0.0}
_CATCH_LOCK = threading.Lock()


def maybe_catch_up(store: LeagueStore, now: datetime, *, runner: Callable[[], Any] | None = None) -> bool:
    """If the server timer has stopped (a league is a little past its time and nobody played it), run one worker pass here.

    Called from normal reads. One run at a time in this process (a lock and a minimum gap), and the worker pass itself leases each league, so two
    processes can never play the same game night twice: the second one finds the lease taken and moves on. A healthy timer never lets a league
    get this late, so with it running this is one cheap read and nothing else. Returns whether a pass was started.

    What it cannot do: a league more than two minutes late is not played but moved to a later time (``LATE_GRACE_SECONDS``, the league clock's own rule
    for a late runner), so with the server timer stopped a game night is played by the first read that lands within two minutes of its time, and
    otherwise moves on in steps of fifteen minutes until one does. Nothing is lost, and no game is played twice."""

    if not enabled():
        return False
    if time.monotonic() - _CATCH["last"] < CATCH_UP_GAP_SECONDS or not _CATCH_LOCK.acquire(blocking=False):
        return False
    try:
        _CATCH["last"] = time.monotonic()
        late = store.b.select(LEAGUES, filters={"status": "in.(open,playing)", "next_due_at": f"lte.{iso(now - CATCH_UP_STALE)}"}, limit=1)
        if late[1] or not late[0]:
            _CATCH_LOCK.release()
            return False
    except Exception:  # noqa: BLE001
        _CATCH_LOCK.release()
        return False

    def run() -> None:
        try:
            if runner is not None:
                runner()
            else:
                import io

                from modules.sim import league_worker

                league_worker.main([], environ=os.environ, store=store, out=io.StringIO())
        except Exception:  # noqa: BLE001
            log.exception("sim spare timer pass failed")
        finally:
            _CATCH_LOCK.release()

    if RUN_ASYNC:
        threading.Thread(target=run, daemon=True, name="sim-spare-timer").start()
    else:
        run()
    return True


__all__ = ["Alert", "enabled", "sync_mode", "deliver", "after_pass", "after_offer", "after_join", "after_seat_taken", "after_friend_request", "after_friend_accepted", "after_invite", "on_draft_change", "feed", "item_of", "read_keys", "maybe_catch_up", "alert_source",
           "game_alerts", "offer_alert", "draft_alerts", "joined_alert", "claim", "alert_key", "CATEGORY", "ENV_FLAG", "SOURCE"]
