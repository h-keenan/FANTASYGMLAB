"""Real NFL leagues you make and join with a link: create, join, start, leave, remove, block (rules and storage; routes are in real_league_api.py).

A real league is a friend league (friend_league.py) whose lobby row has ``real_season`` set. Everything that already works for a friend league is
reused as it is: the lobby, its settings and rules, the change log, the commissioner tools, the seat rules, the automatic draft and the league
log. This module adds only what a real league needs on top, and ``REAL_LEAGUES_ENABLED`` (real_week.py) gates every route that reaches it.

Rules, all decided on the server:

* Private. A league is reached only by its code (a 0 and 10 letters and digits, so a guess is not realistic) and wrong codes are rate limited. A stranger,
  a person the commissioner blocked (or who blocked the commissioner) and a code that does not exist all get the same answer, "This link does not work."
* Age 13 or older, for creating AND for joining, checked before anything about the league or the seat is stored (age_check.py).
* The commissioner needs what a friend league needs (Pro, or the account's one free sim season, claimed when the league starts). Joining is free.
  Nothing is checked again after the start, so a season finishes even if the commissioner's Pro lapses.
* The league plays the NFL season it names. It can be made only once that season's schedule (every week through week 17, with kickoff times) and
  rosters are in the database, and it can start only before the first kickoff of week 1. A league that has not started by then never starts: it says
  so, and its code stops taking people. It is never started in the middle of a season.
* Settings: the friend settings, limited to what the real scoring engine scores. Week length, game time and season length do not exist here (the
  NFL calendar decides) and asking for them is refused with the reason. Every size ends by week 17 (``season_layout``).
* Empty seats are AI GMs and are always labelled as such.
"""

from __future__ import annotations

import threading
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Callable, Mapping

from modules.sim import age_check, draft_config, friend_commissioner, friend_league, friend_rules
from modules.sim import friend_settings as fs
from modules.sim import lobby, real_clock, real_week
from modules.sim.game_state import AUTOPILOT_AFTER
from modules.sim.game_types import TEAM_COUNTS, GameSettings, playoff_rounds
from modules.sim.league_store import GONE, LEAGUES, NFL_ROSTERS, LeagueStore, iso
from modules.sim.lobby import LOBBIES, MEMBERS, LobbyStore, reply
from modules.sim.names import clean_name
from modules.sim.real_data import TableSource
from modules.sim.store import CONFLICT, SimStoreError
from modules.sim.user_blocks import BLOCKED_NAME, Blocks

SEASONS = (2027,)  # the seasons a league may follow
CODE_LENGTH = 10  # random characters: 32 ** 10 codes, so a guess is not realistic, and wrong ones are rate limited anyway
CODE_PREFIX = "0"  # the shared code starts with 0, which no sim lobby code does, so both clients tell a real league by its code alone
LAST_WEEK = 17  # a season (regular weeks and playoff rounds) always ends by this NFL week
REMOVED = "sim_lobby_removed"
AI_LABEL = "AI GM"
MIN_SEATS_TO_START = lobby.MIN_START_MEMBERS
GUESS_LIMIT = (10, 600)  # wrong or refused codes per person per window (seconds)

NOT_PUBLISHED = "not_published"
SEASON_STARTED = "season_started"
LINK_FAILS = "link_not_working"
MESSAGES = {
    NOT_PUBLISHED: "Real NFL leagues open when the NFL schedule is out. Check back then.",
    SEASON_STARTED: "The NFL season has already kicked off, so a league cannot start for it. Real leagues for the next season open when its schedule is out.",
    LINK_FAILS: "This link does not work.",
    "removed_from_league": "You were removed from this league. The commissioner can invite you back.",
    "lobby_full": "This league is full.",
    "lobby_started": "This league has already started.",
    "not_host": "Only the commissioner can do that.",
    "host_cannot_leave": "The commissioner cannot leave. Hand the role to someone first, or delete the league before it starts.",
    "not_enough_members": "At least two people are needed to start.",
    "rate_limited": "Too many tries. Wait a few minutes and try again.",
    "team_name_taken": "Someone in this league already uses that team name.",
    "premium_required": "Creating a league needs Pro. Joining is free.",
}
NFL_CALENDAR_TEXT = "A real league plays on the NFL calendar, so it has no week length, game time or season length to choose."
CALENDAR_KEYS = ("week_hours", "game_hour", "game_time", "season_weeks", "season_days", "cadence_hours", "weeks")
DEFENSE_TEXT = "Team defenses always play in a real NFL league."


def say(reason: str, **extra: Any) -> dict[str, Any]:
    return reply(reason, **({"message": MESSAGES[reason]} if reason in MESSAGES else {}), **extra)


def normalize_link_code(raw: Any) -> str:
    """The shared code of a real league: a 0, then ``CODE_LENGTH`` letters and digits. Anything else is "" (it can never match a league)."""
    code = "".join(ch for ch in str(raw or "").upper() if ch.isalnum())
    body = code[len(CODE_PREFIX):]
    if not code.startswith(CODE_PREFIX) or len(body) != CODE_LENGTH or any(ch not in lobby.CODE_ALPHABET for ch in body):
        return ""
    return code


def link_fails() -> dict[str, Any]:
    """The one answer for a code that does not exist, a league a stranger may not see and a person who may not open it."""

    return say(LINK_FAILS)


def utc(now: datetime) -> datetime:
    if now.tzinfo is None:
        raise ValueError("now must carry a time zone.")
    return now.astimezone(timezone.utc)


# ---------------------------------------------------------------------- the calendar


def season_rules(regular: int, last: int) -> list[dict[str, str]]:
    """What every member is told before it matters: ties, moved games, byes, people who stop playing, corrections and the end of the season."""

    after = AUTOPILOT_AFTER
    return [
        {"key": "ties", "text": "A tied game in the regular season is a tie in the standings. A tied playoff game goes to the team with the better seed, "
                                "and the week's recap says so when it decides a game."},
        {"key": "postponed", "text": "If an NFL game is moved, its players lock at the new kickoff. A moved game that is played before the week settles counts. "
                                      "One that is not played in its week scores 0 for that week and never counts later. A cancelled game scores 0 and never holds up the week."},
        {"key": "byes", "text": "A player on a bye scores 0. Your lineup shows a warning for every starter who is on a bye, and nothing is changed behind your back. "
                                "An automatic lineup never starts a player on a bye when another player can start in his place."},
        {"key": "away", "text": f"A person who sets nothing for {after} weeks in a row during the regular season is replaced by an AI GM, who is always labelled. "
                                f"Any command takes the seat back. Nobody is replaced during the playoffs (weeks {regular + 1} to {last}). "
                                "The commissioner can turn this off, and then nobody touches a team whose manager is away."},
        {"key": "corrections", "text": "Scores are final when a week settles. A stat correction after that never changes a finished week."},
        {"key": "season_end", "text": "After the final the league is closed. The champion, the final standings and the history stay, "
                                       "and claims and trades are refused."},
    ]


def season_layout(teams: int, playoff_teams: int | None = None) -> dict[str, Any]:
    """How a real season of this size is laid out on NFL weeks: 14 regular season weeks, then the playoff rounds, ending by week 17."""

    settings = GameSettings.parse({"teams": teams})
    regular = settings.regular_weeks
    field = int(playoff_teams or friend_rules.default_playoff_teams(teams))
    rounds = playoff_rounds(field)
    size = 2 ** rounds
    byes = size - field
    rounds_out = []
    for i in range(rounds):
        week = regular + 1 + i
        games = (size >> (i + 1))
        label = "Final" if i == rounds - 1 else "Semifinals" if i == rounds - 2 else "First round" if i == 0 else f"Round {i + 1}"
        rounds_out.append({"week": week, "name": label, "games": games})
    last = regular + rounds
    text = (f"{teams} teams. Everyone plays NFL weeks 1 to {regular}. The top {field} teams make the playoffs in weeks {regular + 1} to {last}"
            + (f", and the top {byes} seed{'s' if byes != 1 else ''} skip the first round." if byes else "."))
    return {"teams": teams, "regular_weeks": regular, "regular": {"first_week": 1, "last_week": regular}, "playoff_teams": field,
            "playoff_rounds": rounds_out, "first_playoff_week": regular + 1, "last_week": last, "byes": byes, "text": text,
            "rules": season_rules(regular, last)}


# ---------------------------------------------------------------------- settings


def _scoring_problem(host: Mapping[str, Any], teams: int) -> list[str]:
    settings = GameSettings.parse({**host, "teams": teams})
    return real_week.unsupported_scoring(settings)


def parse_settings(raw: Mapping[str, Any] | None, teams: int) -> dict[str, Any]:
    """The commissioner's choices, checked by the friend settings code and then by the real scoring engine. ``SettingNotAvailable`` carries the reason."""

    body = dict(raw or {})
    asked = [k for k in CALENDAR_KEYS if k in body]
    if asked:
        raise fs.SettingNotAvailable(asked, NFL_CALENDAR_TEXT)
    host = fs.parse_host({"include_def": True, **body}, teams=teams)  # a real league always plays team defenses: nothing sent means yes
    if not host["include_def"]:
        raise fs.SettingNotAvailable(["include_def"], DEFENSE_TEXT)
    bad = _scoring_problem(host, teams)
    if bad:
        raise fs.SettingNotAvailable(bad, "The real scoring engine does not score: " + ", ".join(bad) + ".")
    return host


def options() -> dict[str, Any]:
    """What a page offers a new commissioner: the friend options without the calendar choices, and how each size is laid out."""

    base = fs.options()
    fields = [f for f in base["fields"] if f["key"] != "include_def"]
    return {"fields": fields, "team_counts": list(TEAM_COUNTS), "defaults": {k: v for k, v in base["defaults"].items() if k != "include_def"},
            "layouts": {str(t): {str(p): season_layout(t, p) for p in friend_rules.playoff_choices(t)} for t in TEAM_COUNTS},
            "not_available": [{"key": "calendar", "label": "Week length, game time and season length", "reason": NFL_CALENDAR_TEXT},
                              {"key": "defense_off", "label": "Playing without team defenses", "reason": DEFENSE_TEXT},
                              *base["not_available"]]}


# ---------------------------------------------------------------------- the schedule


@dataclass(frozen=True)
class Schedule:
    """Where a season stands for making and starting leagues. ``status`` is ``open`` (before the first kickoff), ``not_published`` or ``started``."""

    season: int
    status: str
    first_kickoff: datetime | None = None

    @property
    def open(self) -> bool:
        return self.status == "open"


def schedule_for(games: list[Mapping[str, Any]], season: int, now: datetime, rosters_present: bool = True) -> Schedule:
    """The season's state from its schedule rows. Published means every week 1 to ``LAST_WEEK`` has games, every week 1 game has a kickoff time (a
    time is never guessed) and the season's rosters are loaded. Open means ``now`` is before week 1's first kickoff."""

    now = utc(now)
    mine = [g for g in games if int(g["season"]) == season]
    weeks = {int(g["week"]) for g in mine}
    cal = real_clock.week_calendar(mine, season, 1) if 1 in weeks else None
    week_one = [g for g in mine if int(g["week"]) == 1]
    if (not all(w in weeks for w in range(1, LAST_WEEK + 1)) or cal is None or cal.first_kickoff is None
            or any(real_clock.parse_utc(g.get("kickoff_at")) is None for g in week_one) or not rosters_present):
        return Schedule(season, NOT_PUBLISHED, None)
    return Schedule(season, "open" if now < cal.first_kickoff else "started", cal.first_kickoff)


# ---------------------------------------------------------------------- the limiter


class MissLimiter:
    """Wrong or refused codes per person: after ``limit`` of them in ``window`` seconds every try is refused until the window ends."""

    def __init__(self, limit: int = GUESS_LIMIT[0], window: int = GUESS_LIMIT[1], clock: Callable[[], float] = time.time) -> None:
        self.limit, self.window, self.clock = limit, window, clock
        self._hits: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def _live(self, key: str) -> list[float]:
        cutoff = self.clock() - self.window
        live = [t for t in self._hits.get(key, []) if t > cutoff]
        if live:
            self._hits[key] = live
        else:
            self._hits.pop(key, None)
        return live

    def blocked(self, key: str) -> bool:
        with self._lock:
            return len(self._live(key)) >= self.limit

    def miss(self, key: str) -> None:
        with self._lock:
            if len(self._hits) > 5000:
                for k in list(self._hits):
                    self._live(k)
            live = self._live(key)
            live.append(self.clock())
            self._hits[key] = live


# ---------------------------------------------------------------------- the service


@dataclass(frozen=True)
class Roster:
    """Who is in a league, decided in ONE place. Before the start the lobby's rows say; after the start the league's own members do (a person who took
    an open seat exists only there, and a person who left or was removed still has a lobby row but is not in). ``host`` is the commissioner NOW
    (the role can move after the start); ``everyone`` also holds the people who left or were removed."""

    started: bool
    members: list[dict[str, Any]]
    everyone: list[dict[str, Any]]
    host: str
    league: Mapping[str, Any] | None = None

    def has(self, user_id: str) -> bool:
        return any(str(m["user_id"]) == user_id for m in self.members)

    def status_of(self, user_id: str) -> str:
        m = next((m for m in self.everyone if str(m["user_id"]) == user_id), None)
        return "" if m is None else str(m.get("status", "active"))

    def open_seats(self) -> int:
        if not self.started or self.league is None or self.league.get("status") != "playing":
            return 0
        held = {str(m.get("tid") or "") for m in self.members}
        return len([t for t in (self.league.get("open_seats") or []) if str(t) not in held])


class RealLeagues:
    def __init__(self, lobby_backend: Any, league_backend: Any, *, seasons: tuple[int, ...] = SEASONS) -> None:
        self.b = lobby_backend
        self.lb = league_backend  # the age answers and the blocks live with the league tables: league chat reads the same ones
        self.lobbies = LobbyStore(lobby_backend)
        self.leagues = LeagueStore(league_backend)
        self.source = TableSource(league_backend)
        self.blocks = Blocks(league_backend)
        self.seasons = tuple(seasons)

    def roster(self, row: Mapping[str, Any], lobby_members: list[dict[str, Any]] | None = None) -> Roster:
        lid = str(row["id"])
        if row.get("started_at") and friend_league.is_shared(row):
            league = self.leagues.get(lid)
            if league is not None:
                everyone = self.leagues.members([lid])[lid]
                active = [m for m in everyone if m.get("status", "active") not in GONE]
                return Roster(True, active, everyone, str(league.get("host_user_id") or ""), league)
        members = lobby_members if lobby_members is not None else self.lobbies.members([lid])[lid]
        return Roster(bool(row.get("started_at")), members, members, str(row["host_user_id"]))

    # ---- reads
    def schedule(self, season: int, now: datetime, *, rosters: bool = False) -> Schedule:
        games = self.source.games(season)  # one read
        present = True
        if rosters and games:
            rows = self.leagues._rows(NFL_ROSTERS, filters={"season": str(season)}, limit=1)
            present = bool(rows)
        return schedule_for(games, season, now, present)

    def row_by_code(self, code: Any) -> dict[str, Any] | None:
        clean = normalize_link_code(code)
        rows = self.lobbies._rows(LOBBIES, filters={"link_code": clean}, limit=1) if clean else []
        return rows[0] if rows and rows[0].get("real_season") is not None else None

    def removed(self, lobby_id: str, user_id: str) -> bool:
        rows, err = self.b.select(REMOVED, filters={"lobby_id": lobby_id, "user_id": user_id}, limit=1)
        if err:
            raise SimStoreError(err)
        return bool(rows)

    def removed_list(self, lobby_id: str) -> list[dict[str, Any]]:
        rows, err = self.b.select(REMOVED, filters={"lobby_id": lobby_id})
        if err:
            raise SimStoreError(err)
        return rows

    # ---- seats
    def claim_seat(self, lobby_id: str, user_id: str, team_name: str, teams: int) -> tuple[str, int]:
        """Take the lowest free seat. The unique (lobby_id, seat) index decides exactly one winner when two people go for the last seat: the
        loser re-reads and finds the league full. -> ('ok' | 'already' | 'full' | 'started', seat)"""

        for _ in range(teams + 2):
            members = self.lobbies.members([lobby_id])[lobby_id]
            if any(str(m["user_id"]) == user_id for m in members):
                return "already", 0
            taken = {int(m["seat"]) for m in members if m.get("seat") is not None}
            free = [n for n in range(1, teams + 1) if n not in taken]
            if not free:
                return "full", 0
            ok, err = self.b.insert(MEMBERS, {"lobby_id": lobby_id, "user_id": user_id, "team_name": team_name or f"Team {free[0]}", "seat": free[0], "seat_key": f"{lobby_id}:{free[0]}",
                                              "joined_at": datetime.now(timezone.utc).isoformat()})
            if ok:
                return "ok", free[0]
            if err == "lobby_started":
                return "started", 0
            if err != CONFLICT:
                raise SimStoreError(err)
        return "full", 0

    # ---- create
    def create(self, user_id: str, body: Mapping[str, Any] | None, *, pro: bool, free_used: bool, now: datetime) -> dict[str, Any]:
        raw = dict(body or {})
        now = utc(now)
        decision = age_check.decide(self.lb, user_id, *age_check.from_body(raw), now)  # before anything about the league is read or stored
        if not decision.allowed:
            return reply(decision.reason, message=decision.message)
        name = clean_name(raw.get("name"), lobby.NAME_MAX)
        if not name:
            raise ValueError("name is required.")
        asked = [k for k in CALENDAR_KEYS if k in raw]
        if asked:
            return reply("setting_not_available", message=NFL_CALENDAR_TEXT, fields=asked)
        teams = raw.get("teams", lobby.DEFAULT_TEAMS)
        if isinstance(teams, bool) or teams not in TEAM_COUNTS:
            raise ValueError("teams must be one of: " + ", ".join(str(t) for t in TEAM_COUNTS))
        season = raw.get("season", self.seasons[-1])
        if isinstance(season, bool) or season not in self.seasons:
            raise ValueError("season must be one of: " + ", ".join(str(s) for s in self.seasons))
        team_name = clean_name(raw.get("team_name"), lobby.TEAM_NAME_MAX, default="Your Team", field="team_name")
        sent = raw.get("settings")
        if sent is not None and not isinstance(sent, Mapping):
            raise ValueError("settings must be an object.")
        try:
            host_settings = parse_settings(sent, teams)
        except fs.SettingNotAvailable as exc:
            return reply("setting_not_available", message=exc.reason, fields=exc.fields)
        sched = self.schedule(int(season), now, rosters=True)
        if not sched.open:
            return say(NOT_PUBLISHED if sched.status == NOT_PUBLISHED else SEASON_STARTED, season=int(season))
        if not pro and free_used:
            return say("premium_required", is_premium=False, upsell=lobby.UPSELL_HOST)
        if self.hosting_left(user_id, pro) <= 0:
            return reply("lobby_limit_reached", is_premium=pro, upsell=None if pro else lobby.UPSELL_HOST, message=lobby.limit_message(pro))
        start_rules = friend_league.parse_create_draft(raw, int(teams), host_settings, now, sched.first_kickoff)  # the draft choice, in the same call
        row = self._insert_lobby(user_id, name, int(teams), team_name, host_settings, int(season), now, start_rules)
        if self.lobbies.lost_hosting_race(str(row["id"]), user_id, pro, self.leagues):  # two creates at once both passed the count: the later one gives way
            self.lobbies.delete_lobby(str(row["id"]))
            return reply("lobby_limit_reached", is_premium=pro, upsell=None if pro else lobby.UPSELL_HOST, message=lobby.limit_message(pro))
        return reply(row=row, is_premium=pro)

    def hosting_left(self, user_id: str, pro: bool) -> int:
        """How many more leagues this person may make: the same count the friends lobby uses (lobby.LobbyStore.hosting_left)."""

        try:
            return self.lobbies.hosting_left(user_id, pro, self.leagues)
        except SimStoreError:  # the league tables are down: every started lobby counts, the answer before this rule
            return self.lobbies.hosting_left(user_id, pro, None)

    def _insert_lobby(self, host: str, name: str, teams: int, team_name: str, settings: Mapping[str, Any], season: int, now: datetime,
                      rules: Mapping[str, Any] | None = None) -> dict[str, Any]:
        for _ in range(8):
            # ``code`` is the lobby's own six character key. It starts with a 0, which the old lobby routes never accept, so they can never open a real league;
            # ``link_code`` is the long one people share.
            row = {"id": str(uuid.uuid4()), "code": "0" + lobby.new_code(5), "link_code": CODE_PREFIX + lobby.new_code(CODE_LENGTH), "host_user_id": host, "name": name, "visibility": "invite",
                   "week_hours": 24, "teams": teams, "created_at": now.isoformat(), "settings": dict(settings), "settings_rev": 0, "real_season": season}
            if rules:
                row["rules"] = dict(rules)
            ok, err = self.b.insert(LOBBIES, row)
            if ok:
                try:
                    status, _seat = self.claim_seat(row["id"], host, team_name, teams)
                    if status != "ok":
                        raise SimStoreError("Could not seat the commissioner.")
                except SimStoreError:
                    self.b.delete(MEMBERS, filters={"lobby_id": row["id"]})
                    self.b.delete(LOBBIES, filters={"id": row["id"]})
                    raise
                return row
            if err != CONFLICT:
                raise SimStoreError(err)
        raise SimStoreError("Could not allocate a league code.")

    # ---- join
    def join(self, code: Any, user_id: str, body: Mapping[str, Any] | None, *, now: datetime) -> dict[str, Any]:
        now = utc(now)
        row = self.row_by_code(code)
        if row is None:
            return link_fails()
        lid = str(row["id"])
        roster = self.roster(row)
        members = roster.members
        if roster.has(user_id):
            return say("already_joined", row=row)  # a block never locks a member out
        if roster.host != user_id and self.blocks.between(roster.host, user_id):
            return link_fails()  # never "you are blocked"
        if roster.status_of(user_id) == "removed" or self.removed(lid, user_id):
            return say("removed_from_league")
        if row.get("started_at"):
            return self._join_started(row, user_id, body, now)
        sched = self.schedule(int(row["real_season"]), now)
        if not sched.open:
            return say(SEASON_STARTED if sched.status == "started" else NOT_PUBLISHED, row=row)
        if len(members) >= int(row["teams"]):
            return say("lobby_full", row=row)
        decision = age_check.decide(self.lb, user_id, *age_check.from_body(body), now)  # before the seat is stored
        if not decision.allowed:
            return reply(decision.reason, message=decision.message)
        team_name = clean_name((body or {}).get("team_name"), lobby.TEAM_NAME_MAX, default="", field="team_name")
        status, _seat = self.claim_seat(lid, user_id, team_name, int(row["teams"]))
        if status == "full":
            return say("lobby_full", row=row)
        if status == "started":
            return say("lobby_started", row=row)
        return reply(row=self.lobbies.by_id(lid) or row, joined=status == "ok")

    def _join_started(self, row: Mapping[str, Any], user_id: str, body: Mapping[str, Any] | None, now: datetime) -> dict[str, Any]:
        """A started league takes a new person only into a seat its commissioner opened (friend_commissioner.take_open_seat)."""

        decision = age_check.decide(self.lb, user_id, *age_check.from_body(body), now)
        if not decision.allowed:
            return reply(decision.reason, message=decision.message)
        out = friend_commissioner.take_open_seat(self.leagues, row, user_id, body, now)
        if out.get("reason") in ("no_open_seats", "lobby_started"):
            return say("lobby_started", row=row)
        return {**out, "row": row}

    # ---- start
    def start(self, row: Mapping[str, Any], user_id: str, *, pro: bool, game_store: Any, now: datetime) -> dict[str, Any]:
        now = utc(now)
        if self.roster(row).host != user_id:
            return say("not_host")
        if not row.get("started_at"):
            sched = self.schedule(int(row["real_season"]), now)
            if not sched.open:
                return say(SEASON_STARTED if sched.status == "started" else NOT_PUBLISHED, row=row)
        kickoff = self.schedule(int(row["real_season"]), now).first_kickoff if not row.get("started_at") or draft_config.is_live(row) else None
        out = friend_league.start(self.lobbies, self.leagues, row, user_id, pro=pro, game_store=game_store, now=now, kickoff=kickoff)
        if out.get("reason") == "not_enough_members":
            return say("not_enough_members", row=row)
        if out.get("reason") == "premium_required":
            return say("premium_required", row=row, **{k: out[k] for k in ("is_premium", "upsell") if k in out})
        return out

    # ---- settings (the friend code, with the real limits in front of it)
    def edit_settings(self, row: Mapping[str, Any], user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
        if str(row["host_user_id"]) != user_id:
            return say("not_host")
        asked = [k for k in CALENDAR_KEYS if k in body]
        if asked:
            return reply("setting_not_available", message=NFL_CALENDAR_TEXT, fields=asked)
        old = fs.terms(row)
        teams = body.get("teams", old["teams"])
        if isinstance(teams, bool) or teams not in TEAM_COUNTS:
            raise ValueError("teams must be one of: " + ", ".join(str(t) for t in TEAM_COUNTS))
        sent = body.get("settings")
        if sent is not None and not isinstance(sent, Mapping):
            raise ValueError("settings must be an object.")
        try:
            parse_settings({**{k: old[k] for k in fs.HOST_KEYS}, **dict(sent or {})}, int(teams))
        except fs.SettingNotAvailable as exc:
            return reply("setting_not_available", message=exc.reason, fields=exc.fields)
        kickoff = self.schedule(int(row["real_season"]), now).first_kickoff if "draft" in body or friend_rules.stored(row).get("draft") else None
        out = friend_league.edit_settings(self.lobbies, self.leagues, row, user_id, body, now, kickoff)
        return out

    # ---- leaving, deleting, removing
    def leave(self, row: Mapping[str, Any], user_id: str, now: datetime) -> dict[str, Any]:
        lid = str(row["id"])
        if row.get("started_at"):
            return friend_league.leave_started(self.leagues, lid, user_id, now)
        if str(row["host_user_id"]) == user_id:
            return say("host_cannot_leave")
        self.lobbies.remove_member(lid, user_id)
        fresh = self.lobbies.by_id(lid)
        if fresh is not None and fresh.get("started_at"):
            return friend_league.leave_started(self.leagues, lid, user_id, now)  # the start landed while this left
        return reply()

    def delete(self, row: Mapping[str, Any], user_id: str) -> dict[str, Any]:
        if str(row["host_user_id"]) != user_id:
            return say("not_host")
        if row.get("started_at"):
            return say("lobby_started")
        self.lobbies.delete_lobby(str(row["id"]))
        return reply()

    def _target(self, row: Mapping[str, Any], ref: Any) -> dict[str, Any] | None:
        if not isinstance(ref, str) or not ref:
            raise ValueError("ref must be a member id from the league.")
        lid = str(row["id"])
        pool = self.roster(row).members + [{**r, "team_name": r.get("team_name") or "A manager"} for r in self.removed_list(lid)]
        return next((m for m in pool if friend_rules.member_ref(lid, str(m["user_id"])) == ref), None)

    def remove(self, row: Mapping[str, Any], user_id: str, ref: Any, now: datetime) -> dict[str, Any]:
        """Before the start: the commissioner takes a person out. They cannot come back with the code until the commissioner invites them back.
        After the start the commissioner's tools on the league do this (friend_commissioner.release_member)."""

        if str(row["host_user_id"]) != user_id:
            return say("not_host")
        if row.get("started_at"):
            return say("lobby_started")
        lid = str(row["id"])
        members = self.lobbies.members([lid])[lid]
        target = next((m for m in members if friend_rules.member_ref(lid, str(m["user_id"])) == ref), None) if isinstance(ref, str) else None
        if target is None:
            return reply("not_a_member", message="That person is not in this league.")
        if str(target["user_id"]) == user_id:
            return reply("cannot_remove_self", message=friend_commissioner.MESSAGES["cannot_remove_self"])
        who = str(target["user_id"])
        ok, err = self.b.insert(REMOVED, {"lobby_id": lid, "user_id": who, "team_name": str(target["team_name"])[:40], "removed_at": now.isoformat()})
        if not ok and err != CONFLICT:
            raise SimStoreError(err)
        self.lobbies.remove_member(lid, who)
        fresh = self.lobbies.by_id(lid)
        if fresh is not None and fresh.get("started_at"):  # the start landed while this ran: the league's own tools do removals now, so take the row back
            self.b.delete(REMOVED, filters={"lobby_id": lid, "user_id": who})
            return say("lobby_started")
        return reply(removed=True)

    def invite_back(self, row: Mapping[str, Any], user_id: str, ref: Any) -> dict[str, Any]:
        if self.roster(row).host != user_id:
            return say("not_host")
        lid = str(row["id"])
        gone = next((r for r in self.removed_list(lid) if friend_rules.member_ref(lid, str(r["user_id"])) == ref), None) if isinstance(ref, str) else None
        if gone is None:
            return reply("not_removed", message="That person was not removed from this league.")
        ok, err = self.b.delete(REMOVED, filters={"lobby_id": lid, "user_id": str(gone["user_id"])})
        if not ok:
            raise SimStoreError(err)
        return reply(invited=True)

    # ---- blocks
    def block(self, row: Mapping[str, Any], user_id: str, ref: Any, now: datetime, *, undo: bool = False) -> dict[str, Any]:
        target = self._target(row, ref)
        if target is None:
            return reply("not_a_member", message="That person is not in this league.")
        other = str(target["user_id"])
        if other == user_id:
            raise ValueError("You cannot block yourself.")
        if undo:
            self.blocks.unblock(user_id, other)
        else:
            self.blocks.block(user_id, other, now)
        return reply(blocked=not undo)

    # ---- views
    def view(self, row: Mapping[str, Any], user_id: str, now: datetime, *, sched: Schedule | None = None) -> dict[str, Any]:
        """A member reads the whole lobby or league; a stranger gets ``preview`` (league facts, no names). Constant number of reads."""

        lid = str(row["id"])
        roster = self.roster(row)
        members = roster.members
        sched = sched or self.schedule(int(row["real_season"]), now)
        if not roster.has(user_id):
            return self.preview(row, roster, sched)
        mine_blocked = self.blocks.blocked_by(user_id)
        out = friend_league.decorate(lobby.lobby_view(row, members, user_id), row, members, user_id, self.leagues)
        t = fs.terms(row)
        summary = fs.summary(t)
        out["settings"] = {**out["settings"], "items": [i for i in summary["items"] if i["key"] != "week_hours"],
                           "headline": summary["headline"].replace(f"{t['week_hours']}-hour weeks", "NFL weeks"),
                           "current": {k: v for k, v in t.items() if k != "week_hours"}}
        for k in ("week_hours", "week_label", "season_days"):
            out.pop(k, None)
        rules = friend_rules.stored(row)
        out["real"] = self._real_block(row, rules, sched)
        out["season_weeks"] = out["real"]["layout"]["last_week"]
        out["ai_label"] = AI_LABEL
        out["ai_note"] = "Empty seats are played by AI GMs, and every AI GM is labelled."
        out["code"] = row["link_code"]
        refs = {}
        if roster.started and roster.league is not None:
            for dm, m in zip(out["members"], roster.members):
                dm["ref"] = friend_rules.member_ref(lid, str(m["user_id"]))
                refs[dm["ref"]] = str(m["user_id"])
        else:
            for dm, m in zip(out["members"], members):
                refs[dm["ref"]] = str(m["user_id"])
        for dm in out["members"]:
            if refs.get(dm.get("ref")) in mine_blocked:
                dm["team_name"], dm["blocked"] = BLOCKED_NAME, True
        if roster.host == user_id:
            out["removed"] = [{"ref": friend_rules.member_ref(lid, str(r["user_id"])), "team_name": r.get("team_name") or "A manager"} for r in self.removed_list(lid)]
        return out

    def _real_block(self, row: Mapping[str, Any], rules: Mapping[str, Any], sched: Schedule) -> dict[str, Any]:
        started = bool(row.get("started_at"))
        status = "started" if started else "expired" if sched.status == "started" else "waiting_for_schedule" if sched.status == NOT_PUBLISHED else "filling"
        out = {"season": int(row["real_season"]), "layout": season_layout(int(row["teams"]), rules["playoff_teams"]), "status": status,
               "first_kickoff_at": iso(sched.first_kickoff) if sched.first_kickoff else None,
               "can_start_until": iso(sched.first_kickoff) if sched.first_kickoff and not started else None,
               "min_age": age_check.MIN_AGE}
        if status == "expired":
            out["message"] = "This league did not start before the season kicked off, so it will not start. Make a new league when the next schedule is out."
        return out

    def preview(self, row: Mapping[str, Any], roster: Roster, sched: Schedule) -> dict[str, Any]:
        """What anyone with the code and no ban sees: the league's rules and how full it is. No names and nobody's account."""

        t = fs.terms(row)
        summary = fs.summary(t)
        rules = friend_rules.stored(row)
        teams = int(row["teams"])
        block = self._real_block(row, rules, sched)
        members = roster.members
        if roster.started:  # a started league takes a person only into a seat its commissioner opened
            open_n = roster.open_seats()
            joinable, why, seats_open = open_n > 0, "" if open_n > 0 else "lobby_started", open_n
        else:
            joinable = sched.open and len(members) < teams
            why = "" if joinable else (SEASON_STARTED if sched.status == "started" else NOT_PUBLISHED if sched.status == NOT_PUBLISHED else "lobby_full")
            seats_open = max(0, teams - len(members))
        return {"code": row["link_code"], "name": row["name"], "is_member": False, "teams": teams, "seats_filled": len(members), "seats_open": seats_open,
                "ai_seats": max(0, teams - len(members)), "ai_label": AI_LABEL, "joinable": joinable, "why_not": why, "real": block,
                "settings": {"headline": summary["headline"].replace(f"{t['week_hours']}-hour weeks", "NFL weeks"),
                             "items": [i for i in summary["items"] if i["key"] != "week_hours"]},
                "rules": {"waiver": friend_rules.waiver_text(friend_rules.waiver_of(row)), "playoff_teams": friend_rules.say("playoff_teams", rules["playoff_teams"]),
                          "trade_deadline": friend_rules.say("trade_deadline", rules["trade_deadline"]),
                          "trade_review": friend_rules.say("trade_review", rules["trade_review"]),
                          **{k: friend_rules.switch_text(k, on) for k, on in friend_rules.switches_of(row).items() if k not in friend_rules.NOT_REAL_SWITCHES}}}

    def mine(self, user_id: str, now: datetime) -> list[dict[str, Any]]:
        """The caller's real leagues, in a small summary each. Before a start the lobby says who is in; after it the league does (a person who took an
        open seat is only there, and one who left or was removed still has a lobby row). A fixed number of reads however many leagues there are."""

        in_leagues = {str(m["league_id"]) for m in self.leagues.memberships(user_id) if m.get("status", "active") not in GONE}
        lobby_ids = [str(m["lobby_id"]) for m in self.lobbies.memberships(user_id)]
        rows = [r for r in self.lobbies.by_ids(list(dict.fromkeys(lobby_ids + sorted(in_leagues)))) if r.get("real_season") is not None]
        ids = [str(r["id"]) for r in rows]
        mem = self.lobbies.members(ids)
        league_rows = {str(r["id"]): r for r in self.leagues._rows(LEAGUES, filters={"id": f"in.({','.join(ids)})"})} if ids else {}
        league_mem = self.leagues.members(ids) if ids else {}
        out = []
        for r in rows:
            lid = str(r["id"])
            if r.get("started_at"):
                league = league_rows.get(lid)
                if lid not in in_leagues:
                    continue
                active = [m for m in league_mem.get(lid, []) if m.get("status", "active") not in GONE]
                host = str(league.get("host_user_id") or "") if league else str(r["host_user_id"])
                filled = len(active)
            else:
                host, filled = str(r["host_user_id"]), len(mem[lid])
            out.append({"code": r["link_code"], "name": r["name"], "season": int(r["real_season"]), "teams": int(r["teams"]), "seats_filled": filled,
                        "started": bool(r.get("started_at")), "is_commissioner": host == user_id, "league_id": lid if r.get("started_at") else None})
        return out


__all__ = ["SEASONS", "CODE_LENGTH", "CODE_PREFIX", "normalize_link_code", "LAST_WEEK", "AI_LABEL", "RealLeagues", "MissLimiter", "Schedule", "schedule_for", "season_layout", "parse_settings",
           "options", "link_fails", "MESSAGES", "NFL_CALENDAR_TEXT", "LINK_FAILS", "NOT_PUBLISHED", "SEASON_STARTED", "GUESS_LIMIT"]
