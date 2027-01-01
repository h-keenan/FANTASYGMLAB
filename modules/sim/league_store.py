"""Storage for shared Fantasy Sim leagues (docs/supabase_sim_leagues.sql).

One league is one append-only event log everybody plays into, so unlike the per-user ``sim_*`` tables these tables
are read and written only by the API and the tick runner with the service role: ``LeagueBackend`` is the
service-role backend in production and ``InMemoryLeagueBackend`` is its twin in tests. A table that was never created
reads as ``SimStoreError`` ("not available yet"), never as an empty league list.
"""

from __future__ import annotations

import copy
import threading
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Mapping, Sequence

from modules.sim.backend import ServiceRoleLobbyBackend, _session
from modules.sim.game_state import GameState
from modules.sim.game_store import GameConflict
from modules.sim.game_types import GameSnapshot
from modules.sim.store import CONFLICT, SimStoreError

LEAGUES = "sim_leagues"
MEMBERS = "sim_league_members"
EVENTS = "sim_league_events"
TICKS = "sim_league_ticks"
CHECKPOINTS = "sim_league_checkpoints"
SNAPSHOTS = "sim_league_snapshots"
REPORTS = "sim_league_name_reports"
ALL_TABLES = (LEAGUES, MEMBERS, EVENTS, TICKS, CHECKPOINTS, SNAPSHOTS, REPORTS)
CHANGES = "sim_league_changes"  # friend leagues only (friend_league.py): deliberately not in ALL_TABLES, so a missing one never stops a ranked tick
TRADES = "sim_league_trades"  # trades between people in friend leagues (friend_trades.py): not in ALL_TABLES for the same reason as CHANGES
GONE = ("left", "removed")  # member statuses that no longer count as being in the league
REACTIONS = "sim_league_reactions"  # quick reactions (league_reactions.py): not in ALL_TABLES, a missing one only hides the feature
REACTION_PREFS = "sim_reaction_prefs"
USERNAMES = "sim_usernames"  # usernames (usernames.py, docs/supabase_usernames.sql): not in ALL_TABLES, a missing one only hides the feature
USERNAME_REPORTS = "sim_username_reports"
USERNAME_LIMITS = "sim_username_limits"
CHAT_MESSAGES = "sim_chat_messages"  # league chat (league_chat.py): not in ALL_TABLES, a missing one only hides the feature
CHAT_REPORTS = "sim_chat_reports"
CHAT_BLOCKS = "sim_chat_blocks"  # the ONE block list of the whole Sim: real leagues (user_blocks.py) use it too
CHAT_PREFS = "sim_chat_prefs"
CHAT_STATE = "sim_chat_state"
CHAT_MUTES = "sim_chat_mutes"
CHAT_RATE = "sim_chat_rate"
FRIEND_PREFS = "sim_friend_prefs"  # the friends list (friends.py, docs/supabase_friends.sql): not in ALL_TABLES, a missing one only hides the feature
FRIENDSHIPS = "sim_friendships"
FRIEND_REQUESTS = "sim_friend_requests"
FRIEND_INVITES = "sim_friend_invites"
FRIEND_HIDES = "sim_friend_hides"
GAUNTLETS = "sim_gauntlets"  # The Gauntlet (gauntlet.py): not in ALL_TABLES, a missing one only hides the feature and never stops a ranked tick
GAUNTLET_ENTRANTS = "sim_gauntlet_entrants"
GAUNTLET_SCORES = "sim_gauntlet_scores"
GAUNTLET_CUTS = "sim_gauntlet_cuts"
GAUNTLET_RESULTS = "sim_gauntlet_results"
GAUNTLET_TABLES = (GAUNTLETS, GAUNTLET_ENTRANTS, GAUNTLET_SCORES, GAUNTLET_CUTS, GAUNTLET_RESULTS)
CARD_STYLES = "sim_card_styles"  # earned card styles (card_styles.py): not in ALL_TABLES, a missing one only hides the feature
RESULTS = "sim_rank_results"
PROFILES = "sim_rank_profiles"
RANK_TABLES = (RESULTS, PROFILES)  # kept apart from ALL_TABLES: a worker without them still plays the leagues

DRAFT_PRESENCE = "sim_draft_presence"  # who is in a live draft room right now (live_draft.py, docs/supabase_real_draft.sql): not in ALL_TABLES, a missing one only hides "who is here"
NFL_GAMES = "nfl_games"  # real NFL weeks (real_data.py, docs/supabase_real_leagues.sql): not in ALL_TABLES, a missing one only holds real leagues back
NFL_WEEK_STATS = "nfl_week_stats"
NFL_PLAYER_STATUS = "nfl_player_status"
NFL_PLAYERS = "nfl_players"  # the real pool (real_pool.py): players and this season's rosters, from the nflverse files
NFL_ROSTERS = "nfl_rosters"
EVENT_PAGE = 1000
EPOCH = "1970-01-01T00:00:00Z"
NOT_READY = "Sim leagues are not available yet."
_OPS = ("lte.", "lt.", "gte.", "gt.")


def iso(moment: datetime) -> str:
    """The one timestamp format the tables use (UTC, whole seconds, a ``Z``): it sorts as text and is URL safe."""

    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_time(text: Any) -> datetime:
    return datetime.strptime(str(text), "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)


_WIDTH = 16 # the most reads in flight for the whole process at once
_POOL: Any = None
_POOL_LOCK = threading.Lock()
_INSIDE = threading.local()


def _pool() -> Any:
    global _POOL
    if _POOL is None:
        with _POOL_LOCK:
            if _POOL is None:
                from concurrent.futures import ThreadPoolExecutor

                _POOL = ThreadPoolExecutor(max_workers=_WIDTH, thread_name_prefix="league-reads")
    return _POOL


def _attempt(read: Any) -> tuple[Any, BaseException | None]:
    try:
        return read(), None
    except BaseException as exc:  # noqa: BLE001 - held until every read is done, then raised in order
        return None, exc


def together(*reads: Any) -> list[Any]:
    """Run independent READS side by side and answer their results in the order given. Each read is a function with no arguments.

    The first read runs on the calling thread and the rest on one shared, bounded pool, so a request never starts a pool of its own. When
    one read fails, the others still finish and then the failure of the FIRST one in the given order is raised, as a plain run one after
    another would have raised it. One read (or a call made from inside a read already running here) is just run, with no thread at all.
    Only for reads: the others are not stopped when one fails."""

    if len(reads) <= 1 or getattr(_INSIDE, "busy", False):
        return [read() for read in reads]
    import contextvars

    def run(read: Any) -> tuple[Any, BaseException | None]:
        _INSIDE.busy = True
        try:
            return _attempt(read)
        finally:
            _INSIDE.busy = False

    pool = _pool()
    started = [pool.submit(contextvars.copy_context().run, run, read) for read in reads[1:]]
    _INSIDE.busy = True
    try:
        first = _attempt(reads[0])
    finally:
        _INSIDE.busy = False
    done = [first, *(f.result() for f in started)]
    for _, exc in done:
        if exc is not None:
            raise exc
    return [value for value, _ in done]


def seat_in(members: Sequence[Mapping[str, Any]], user_id: str) -> dict[str, Any] | None:
    """What ``LeagueStore.member`` answers, read from a member list already loaded: the person's seat, or None when they left or were removed."""

    row = next((m for m in members if str(m["user_id"]) == user_id), None)
    return row if row is not None and row.get("status") not in GONE else None


def _is_id(text: str) -> bool:
    """League ids arrive in the address and go into a storage filter: anything but a real id is simply not a league."""

    try:
        return str(uuid.UUID(text)) == text.lower()
    except ValueError:
        return False


def _match(row_value: Any, expr: Any) -> bool:
    text = str(expr)
    if text == "is.null":
        return row_value is None
    if text.startswith("in.(") and text.endswith(")"):
        return str(row_value) in {p for p in text[4:-1].split(",") if p}
    for op in _OPS:
        if text.startswith(op):
            if row_value is None:
                return False
            left, right = str(row_value), text[len(op):]
            try:
                left_n, right_n = int(left), int(right)
                left, right = left_n, right_n  # type: ignore[assignment]
            except ValueError:
                pass
            return {"lte.": left <= right, "lt.": left < right, "gte.": left >= right, "gt.": left > right}[op]  # type: ignore[operator]
    if isinstance(row_value, bool):
        row_value = str(row_value).lower()
    return str(row_value) == text


class InMemoryLeagueBackend:
    """Test/dev backend with the contract of ``ServiceRoleLeagueBackend``. ``missing`` names tables that do not exist. The trades table
    (docs/supabase_sim_trades.sql, applied by hand after everything else) does not exist unless ``trades=True``, like a database that has not
    had that file applied: a test that does not ask for trades plays a friend league exactly as it was before trades between people."""

    KEYS = {LEAGUES: ("id",), MEMBERS: ("league_id", "user_id"), EVENTS: ("league_id", "seq"), TICKS: ("league_id", "tick_no"),
            CHECKPOINTS: ("league_id", "week"), SNAPSHOTS: ("league_id",),
            REPORTS: ("league_id", "reporter_id", "tid"), CHANGES: ("league_id", "seq"), TRADES: ("id",),
            REACTIONS: ("league_id", "week", "tid"), REACTION_PREFS: ("user_id",),
            USERNAMES: ("folded",), USERNAME_REPORTS: ("folded", "reporter_id"), USERNAME_LIMITS: ("user_id", "scope", "bucket", "n"),
            CHAT_MESSAGES: ("id",), CHAT_REPORTS: ("message_id", "reporter_id"), CHAT_BLOCKS: ("blocker_id", "blocked_id"), CHAT_PREFS: ("user_id",),
            CHAT_STATE: ("league_id", "user_id"), CHAT_MUTES: ("league_id", "user_id"), CHAT_RATE: ("user_id",),
            FRIEND_PREFS: ("user_id",), FRIENDSHIPS: ("a_id", "b_id"), FRIEND_REQUESTS: ("from_id", "to_id"), FRIEND_INVITES: ("lobby_id", "invitee_id"),
            FRIEND_HIDES: ("user_id", "hidden_id"),
            RESULTS: ("kind", "source_key", "user_id"), PROFILES: ("user_id",), CARD_STYLES: ("user_id",),
            NFL_GAMES: ("game_id",), NFL_WEEK_STATS: ("season", "week", "fingerprint"), NFL_PLAYER_STATUS: ("season", "week", "gsis_id"),
            DRAFT_PRESENCE: ("league_id", "user_id"), GAUNTLETS: ("id",), GAUNTLET_ENTRANTS: ("gauntlet_id", "user_id"), GAUNTLET_SCORES: ("gauntlet_id", "night", "pool_no", "tid"),
            GAUNTLET_CUTS: ("gauntlet_id", "night"), GAUNTLET_RESULTS: ("gauntlet_id", "user_id"), "sim_age_checks": ("user_id",),
            "push_notification_log": ("user_id", "recommendation_id"), "mobile_alert_reads": ("user_id", "league_id", "alert_key")}  # (league_alerts.py: exactly-once claims and read marks)
    UNIQUE = {LEAGUES: (("slot_key",),), EVENTS: (("league_id", "command_id"),), PROFILES: (("public_id",),), USERNAMES: (("user_id",),), GAUNTLETS: (("season",),),
              CHAT_MESSAGES: (("league_id", "user_id", "command_id"),), FRIEND_PREFS: (("link_token",),)}
    # ``create unique index ... where tid is not null and status = 'active'`` (docs/supabase_sim_commissioner.sql): a seat has one ACTIVE
    # holder, while people who left or were removed keep their old seat number on their row until somebody takes the seat over.
    UNIQUE_ACTIVE_TID = {MEMBERS: ("league_id", "tid")}
    # Column defaults, so a row written before a column existed answers the way the database does.
    DEFAULTS = {LEAGUES: {"host_rev": 0, "extended_hours": 0, "paused_at": None, "pause_remaining_s": None, "pause_used_s": 0, "game_time": None, "open_seats": [], "rules": None, "final": None}}
    AUTO_ID = (RESULTS, CHAT_MESSAGES, CHAT_BLOCKS, FRIENDSHIPS, FRIEND_REQUESTS, FRIEND_INVITES)  # ``id bigint generated always as identity`` in the SQL

    def __init__(self, *, missing: Sequence[str] = (), fail: bool = False, trades: bool = False, without: Sequence[str] = ()) -> None:
        self.without = set(without)  # columns the database does not have yet (their SQL file was not run): never selected, a write naming one fails
        self.tables: dict[str, list[dict[str, Any]]] = {}
        self.missing = set(missing) | (set() if trades else {TRADES})
        self.fail = fail
        self._lock = threading.RLock()
        self._ids: dict[str, int] = {}

    def _gate(self, table: str) -> str:
        if self.fail or table in self.missing:
            return "Supabase tables are not set up yet. (404)"
        return ""

    def _unknown_column(self, table: str, named: Mapping[str, Any] | None) -> str:
        return "Supabase request failed. (400)" if table == LEAGUES and self.without & set(named or ()) else ""  # PostgREST: the column does not exist

    def _shown(self, table: str, row: Mapping[str, Any]) -> dict[str, Any]:
        out = {**self.DEFAULTS.get(table, {}), **row}
        if table == LEAGUES:
            for c in self.without:
                out.pop(c, None)
        return out

    def _hits(self, table, filters):
        defaults = self.DEFAULTS.get(table, {})
        return [r for r in self.tables.get(table, []) if all(_match(r.get(k, defaults.get(k)), v) for k, v in (filters or {}).items())]

    def select(self, table, *, filters=None, order="", limit=0):
        with self._lock:
            err = self._gate(table) or self._unknown_column(table, filters)
            if err:
                return [], err
            rows = [self._shown(table, r) for r in self._hits(table, filters)]
            for part in reversed([o for o in order.split(",") if o]):  # "a.desc,b.asc": sort by the last key first (stable)
                name, _, direction = part.partition(".")
                rows.sort(key=lambda r, name=name: (r.get(name) is None, r.get(name)), reverse=direction == "desc")
            if limit:
                rows = rows[:limit]
            return copy.deepcopy(rows), ""

    def _clash(self, table: str, rows: list[dict[str, Any]], row: Mapping[str, Any]) -> bool:
        for keys in (self.KEYS.get(table, ()), *self.UNIQUE.get(table, ())):
            if not keys or any(row.get(k) is None for k in keys):
                continue
            if any(all(r.get(k) == row.get(k) for k in keys) for r in rows):
                return True
        keys = self.UNIQUE_ACTIVE_TID.get(table)
        if keys and row.get(keys[1]) is not None and row.get("status", "active") == "active":
            return any(r is not row and r.get(keys[1]) is not None and r.get("status", "active") == "active"
                       and all(r.get(k) == row.get(k) for k in keys) for r in rows)
        return False

    def insert(self, table, row):
        return self.insert_many(table, [row])

    def insert_many(self, table, rows):
        with self._lock:
            err = self._gate(table) or self._unknown_column(table, {k: 1 for row in rows for k in row})
            if err:
                return False, err
            existing = self.tables.setdefault(table, [])
            staged: list[dict[str, Any]] = []
            for row in rows:
                if self._clash(table, existing + staged, row):
                    return False, CONFLICT
                staged.append(copy.deepcopy(dict(row)))
            if table in self.AUTO_ID:
                for row in staged:
                    self._ids[table] = self._ids.get(table, 0) + 1
                    row["id"] = self._ids[table]
            existing.extend(staged)
            return True, ""

    def update(self, table, *, filters, values):
        with self._lock:
            err = self._gate(table) or self._unknown_column(table, {**filters, **values})
            if err:
                return [], err
            hit = self._hits(table, filters)
            for r in hit:
                after = {**r, **copy.deepcopy(dict(values))}
                if table in self.UNIQUE_ACTIVE_TID and self._clash(table, [o for o in self.tables.get(table, []) if o is not r], after):
                    return [], CONFLICT  # the database's unique index, on an update
            for r in hit:
                r.update(copy.deepcopy(dict(values)))
            return [self._shown(table, r) for r in copy.deepcopy(hit)], ""  # the database returns every column, defaults included

    def delete(self, table, *, filters):
        with self._lock:
            err = self._gate(table)
            if err:
                return False, err
            self.tables[table] = [r for r in self.tables.get(table, []) if not all(_match(r.get(k), v) for k, v in filters.items())]
            return True, ""


class ServiceRoleLeagueBackend(ServiceRoleLobbyBackend):
    """PostgREST with the service role key. Adds range filters (``lte.``) and one atomic batched insert."""

    def _query(self, filters):
        return [f"{k}={v if str(v).startswith(('in.(', 'is.') + _OPS) else 'eq.' + str(v)}" for k, v in (filters or {}).items()]

    def update(self, table, *, filters, values):
        """The base update, except that a unique index refusing it (HTTP 409) is ``CONFLICT``, so a seat claim can lose cleanly."""

        try:
            res = (self.session or _session()).patch(f"{self.base}/rest/v1/{table}?{'&'.join(self._query(filters))}",
                                                     headers={**self.headers, "Prefer": "return=representation"}, json=dict(values), timeout=15)
        except Exception:  # noqa: BLE001
            return [], "Could not reach Supabase table storage."
        if res.status_code == 409:
            return [], CONFLICT
        if res.status_code >= 400:
            return [], f"Supabase update failed. ({res.status_code})"
        try:
            rows = res.json()
        except Exception:  # noqa: BLE001
            return [], "Supabase returned invalid JSON."
        return (rows if isinstance(rows, list) else []), ""

    def insert_many(self, table, rows):
        rows = [dict(r) for r in rows]
        if not rows:
            return True, ""
        try:
            res = (self.session or _session()).post(
                f"{self.base}/rest/v1/{table}", headers={**self.headers, "Prefer": "return=minimal"}, json=rows, timeout=30)
        except Exception:  # noqa: BLE001 - any transport failure is "storage unavailable"
            return False, "Could not reach Supabase table storage."
        if res.status_code == 409:
            return False, CONFLICT
        return (True, "") if res.status_code < 400 else (False, f"Supabase insert failed. ({res.status_code})")


class LeagueStore:
    def __init__(self, backend: Any) -> None:
        self.b = backend

    def _rows(self, table: str, **kw: Any) -> list[dict[str, Any]]:
        rows, err = self.b.select(table, **kw)
        if err:
            raise SimStoreError(err)
        return rows

    def ready(self) -> None:
        """Raise ``SimStoreError`` unless every league table can be read."""

        for table in ALL_TABLES:
            self._rows(table, limit=1)

    # -------------------------------------------------------------- leagues

    def create_league(self, row: Mapping[str, Any]) -> bool:
        """True when inserted; False when the slot already has its league (a second creator lost the race)."""

        ok, err = self.b.insert(LEAGUES, row)
        if ok:
            return True
        if err == CONFLICT:
            return False
        raise SimStoreError(err)

    def has_rules_column(self) -> bool:
        """False only when the leagues table can be read but its ``rules`` column cannot (docs/supabase_sim_twists.sql not applied).
        Storage that is down raises, so a short outage is never mistaken for a missing column."""

        _, err = self.b.select(LEAGUES, filters={"rules": "is.null"}, limit=1)
        if not err:
            return True
        self._rows(LEAGUES, limit=1)
        return False

    def get(self, league_id: str) -> dict[str, Any] | None:
        if not _is_id(league_id):
            return None
        rows = self._rows(LEAGUES, filters={"id": league_id}, limit=1)
        return rows[0] if rows else None

    def by_ids(self, ids: Sequence[str]) -> list[dict[str, Any]]:
        return self._rows(LEAGUES, filters={"id": f"in.({','.join(ids)})"}, order="created_at.desc") if ids else []

    def running_hosted(self, user_id: str) -> list[dict[str, Any]]:
        """The leagues this person is the commissioner of right now: still drafting or in season (finished ones are not)."""

        return self._rows(LEAGUES, filters={"host_user_id": user_id, "status": "in.(open,playing)"})

    def open_ranked(self) -> list[dict[str, Any]]:
        return self._rows(LEAGUES, filters={"status": "open", "ranked": "true"}, order="starts_at.asc", limit=50)

    def with_slot(self, slot_key: str) -> dict[str, Any] | None:
        rows = self._rows(LEAGUES, filters={"slot_key": slot_key}, limit=1)
        return rows[0] if rows else None

    def set_league(self, league_id: str, values: Mapping[str, Any], *, where: Mapping[str, str] | None = None) -> bool:
        rows, err = self.b.update(LEAGUES, filters={"id": league_id, **(where or {})}, values=values)
        if err:
            raise SimStoreError(err)
        return bool(rows)

    def claim_due(self, now: datetime, lease_seconds: int, *, limit: int = 0, lease_at: datetime | None = None,
                  skip: Sequence[str] = ()) -> list[dict[str, Any]]:
        """Lease open or playing leagues whose next step is due at ``now`` and whose lease has lapsed. One atomic update, so a second
        runner (or an overlapping timer) gets none of the rows the first took; a crashed runner's lease simply expires.

        ``limit`` takes only that many (oldest due first, ``skip`` ids never), so a pass leases a small batch at a time and a slow pass never
        holds leases on leagues it has not reached. ``lease_at`` is the real moment of the claim: the lease runs from there and only a lease
        that lapsed before it is taken, while "due" is still judged at the pass's own ``now``."""

        at = lease_at or now
        filters = {"status": "in.(open,playing)", "next_due_at": f"lte.{iso(now)}", "locked_until": f"lt.{iso(at)}"}
        if limit:
            skipped = {str(i) for i in skip}
            picked = self._rows(LEAGUES, filters=filters, order="next_due_at.asc,id.asc", limit=limit + len(skipped))
            ids = [str(r["id"]) for r in picked if str(r["id"]) not in skipped][:limit]
            if not ids:
                return []
            filters = {**filters, "id": f"in.({','.join(ids)})"}
        rows, err = self.b.update(LEAGUES, filters=filters, values={"locked_until": iso(at + timedelta(seconds=lease_seconds))})
        if err:
            raise SimStoreError(err)
        return sorted(rows, key=lambda r: (str(r.get("next_due_at")), str(r["id"])))

    def renew_lease(self, league_id: str, held_until: str, until: datetime) -> bool:
        """Push a lease this runner holds further out. False when the row's lease is no longer the one it took (another runner has it)."""

        return self.set_league(league_id, {"locked_until": iso(until)}, where={"locked_until": held_until})

    # -------------------------------------------------------------- members

    def members(self, league_ids: Sequence[str]) -> dict[str, list[dict[str, Any]]]:
        out: dict[str, list[dict[str, Any]]] = {i: [] for i in league_ids}
        if not league_ids:
            return out
        for row in self._rows(MEMBERS, filters={"league_id": f"in.({','.join(league_ids)})"}, order="joined_at.asc"):
            out.setdefault(str(row["league_id"]), []).append(row)
        return out

    def memberships(self, user_id: str) -> list[dict[str, Any]]:
        return [m for m in self._rows(MEMBERS, filters={"user_id": user_id}) if m.get("status") not in GONE]

    def member(self, league_id: str, user_id: str) -> dict[str, Any] | None:
        """The person's seat, or None when they are not in the league (a person who left it is not in it)."""

        if not _is_id(league_id):
            return None
        rows = self._rows(MEMBERS, filters={"league_id": league_id, "user_id": user_id}, limit=1)
        return rows[0] if rows and rows[0].get("status") not in GONE else None

    def add_member(self, row: Mapping[str, Any]) -> bool:
        ok, err = self.b.insert(MEMBERS, row)
        if ok:
            return True
        if err == CONFLICT:
            return False
        raise SimStoreError(err)

    def remove_member(self, league_id: str, user_id: str) -> None:
        ok, err = self.b.delete(MEMBERS, filters={"league_id": league_id, "user_id": user_id})
        if not ok:
            raise SimStoreError(err)

    def set_member(self, league_id: str, user_id: str, values: Mapping[str, Any]) -> None:
        _, err = self.b.update(MEMBERS, filters={"league_id": league_id, "user_id": user_id}, values=values)
        if err:
            raise SimStoreError(err)

    def set_member_if(self, league_id: str, user_id: str, where: Mapping[str, str], values: Mapping[str, Any]) -> bool:
        """Change one membership only if it still looks the way the caller read it. False when it no longer does, or when another person
        holds the seat the update would give (the unique index on an active seat)."""

        rows, err = self.b.update(MEMBERS, filters={"league_id": league_id, "user_id": user_id, **where}, values=values)
        if err == CONFLICT:
            return False
        if err:
            raise SimStoreError(err)
        return bool(rows)

    # --------------------------------------------------------- name reports

    def add_report(self, row: Mapping[str, Any]) -> bool:
        """False when this person already reported this team (one report each)."""

        ok, err = self.b.insert(REPORTS, row)
        if ok:
            return True
        if err == CONFLICT:
            return False
        raise SimStoreError(err)

    def reports(self, league_id: str = "", *, tid: str = "", reporter_id: str = "") -> list[dict[str, Any]]:
        filters = {k: v for k, v in (("league_id", league_id), ("tid", tid), ("reporter_id", reporter_id)) if v}
        return self._rows(REPORTS, filters=filters, order="created_at.desc", limit=EVENT_PAGE)

    # ----------------------------------------------------------- rank results

    def active_ranked(self) -> list[dict[str, Any]]:
        """Ranked leagues still open or playing (a season is not over while one of its leagues is)."""

        return self._rows(LEAGUES, filters={"status": "in.(open,playing)", "ranked": "true"}, limit=EVENT_PAGE)

    def unfinalised(self, limit: int = 50) -> list[dict[str, Any]]:
        """Finished ranked leagues whose results are not (fully) written yet: oldest first."""

        return self._rows(LEAGUES, filters={"status": "complete", "ranked": "true", "results_at": "is.null"}, order="created_at.asc", limit=limit)

    def results_for(self, kind: str, source_key: str) -> list[dict[str, Any]]:
        return self._rows(RESULTS, filters={"kind": kind, "source_key": source_key}, order="id.asc", limit=EVENT_PAGE)

    def results_of(self, user_id: str) -> list[dict[str, Any]]:
        return self._rows(RESULTS, filters={"user_id": user_id}, order="id.asc", limit=EVENT_PAGE)

    def all_results(self) -> list[dict[str, Any]]:
        """Every result row of every kind, oldest first, read a page at a time (the service caps one read)."""

        out: list[dict[str, Any]] = []
        cursor = 0
        while True:
            rows = self._rows(RESULTS, filters={"id": f"gt.{cursor}"}, order="id.asc", limit=EVENT_PAGE)
            out.extend(rows)
            if len(rows) < EVENT_PAGE:
                return out
            cursor = int(rows[-1]["id"])

    def add_result(self, row: Mapping[str, Any]) -> bool:
        """False when this person already has the result for this source (a retry or a second runner)."""

        ok, err = self.b.insert(RESULTS, row)
        if ok:
            return True
        if err == CONFLICT:
            return False
        raise SimStoreError(err)

    def add_results(self, rows: Sequence[Mapping[str, Any]]) -> bool:
        """All rows or none; False on a conflict (somebody wrote some of them first)."""

        ok, err = self.b.insert_many(RESULTS, list(rows))
        if ok:
            return True
        if err == CONFLICT:
            return False
        raise SimStoreError(err)

    def profile_of(self, user_id: str) -> dict[str, Any] | None:
        rows = self._rows(PROFILES, filters={"user_id": user_id}, limit=1)
        return rows[0] if rows else None

    def profile_by_public(self, public_id: str) -> dict[str, Any] | None:
        rows = self._rows(PROFILES, filters={"public_id": public_id}, limit=1)
        return rows[0] if rows else None

    def profiles_of(self, user_ids: Sequence[str]) -> dict[str, dict[str, Any]]:
        out: dict[str, dict[str, Any]] = {}
        ids = list(user_ids)
        for i in range(0, len(ids), 40):
            for row in self._rows(PROFILES, filters={"user_id": f"in.({','.join(ids[i:i + 40])})"}, limit=EVENT_PAGE):
                out[str(row["user_id"])] = row
        return out

    def add_profile(self, row: Mapping[str, Any]) -> bool:
        ok, err = self.b.insert(PROFILES, row)
        if ok:
            return True
        if err == CONFLICT:
            return False
        raise SimStoreError(err)

    def hidden_members(self) -> list[dict[str, Any]]:
        """Members whose team name a founder or enough reports hid (``name_review == 'hidden'``), in any league."""

        return self._rows(MEMBERS, filters={"name_review": "hidden"}, limit=EVENT_PAGE)

    def members_of(self, league_ids: Sequence[str]) -> dict[str, list[dict[str, Any]]]:
        """``members`` in chunks, so a long list of leagues never makes an oversized query."""

        out: dict[str, list[dict[str, Any]]] = {}
        ids = list(dict.fromkeys(league_ids))
        for i in range(0, len(ids), 25):
            out.update(self.members(ids[i:i + 25]))
        return out

    # --------------------------------------------------------------- events

    def append_events(self, league_id: str, events: Sequence[Mapping[str, Any]], *, command_id: str | None = None) -> None:
        """Insert-only and atomic (all rows or none). A duplicate ``(league_id, seq)`` is a lost race: ``GameConflict``.
        ``command_id`` rides on the first event, so a replayed command can be found and answered without running twice."""

        if not events:
            return
        stamp = iso(datetime.now(timezone.utc))
        rows = [{"league_id": league_id, "seq": int(e["seq"]), "week": int(e["week"]), "actor": str(e["actor"]),
                 "type": str(e["type"]), "payload": e["payload"], "command_id": command_id if i == 0 else None,
                 "created_at": stamp} for i, e in enumerate(events)]
        ok, err = self.b.insert_many(EVENTS, rows)
        if ok:
            return
        if err == CONFLICT:
            raise GameConflict()
        raise SimStoreError(err or "event write failed")

    def load_events(self, league_id: str, from_seq: int = 0) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        cursor = from_seq
        while True:
            rows = self._rows(EVENTS, filters={"league_id": league_id, "seq": f"gte.{cursor}"}, order="seq.asc", limit=EVENT_PAGE)
            out.extend({k: r[k] for k in ("seq", "week", "actor", "type", "payload")} for r in rows)
            if len(rows) < EVENT_PAGE:
                return out
            cursor = int(rows[-1]["seq"]) + 1

    def find_command(self, league_id: str, command_id: str) -> dict[str, Any] | None:
        rows = self._rows(EVENTS, filters={"league_id": league_id, "command_id": command_id}, limit=1)
        return rows[0] if rows else None

    # ----------------------------------------------------- snapshot, state

    def put_snapshot(self, league_id: str, snapshot: GameSnapshot) -> None:
        ok, err = self.b.insert(SNAPSHOTS, {"league_id": league_id, "snapshot": snapshot.to_dict()})
        if not ok and err != CONFLICT:  # a retry after a crash finds the one it wrote
            raise SimStoreError(err)

    def get_snapshot(self, league_id: str) -> GameSnapshot | None:
        rows = self._rows(SNAPSHOTS, filters={"league_id": league_id}, limit=1)
        return GameSnapshot.from_dict(rows[0]["snapshot"]) if rows else None

    def save_checkpoint(self, league_id: str, state: GameState, week: int) -> None:
        row = {"league_id": league_id, "week": week, "event_seq": state.seq, "state": state.to_dict()}
        ok, err = self.b.insert(CHECKPOINTS, row)
        if not ok:
            if err != CONFLICT:
                raise SimStoreError(err)
            _, err = self.b.update(CHECKPOINTS, filters={"league_id": league_id, "week": str(week)},
                                   values={"event_seq": state.seq, "state": row["state"]})
            if err:
                raise SimStoreError(err)
        self.b.delete(CHECKPOINTS, filters={"league_id": league_id, "week": f"lt.{week - 2}"})  # best effort: a rebuildable cache

    def latest_checkpoint(self, league_id: str) -> dict[str, Any] | None:
        rows = self._rows(CHECKPOINTS, filters={"league_id": league_id}, order="week.desc", limit=1)
        return rows[0] if rows else None

    def load_state(self, league_id: str, snapshot: GameSnapshot) -> GameState:
        """The latest checkpoint plus the events after it (every event from the start without one). A process keeps the last state it read of
        each league (league_core._STATES) and then reads only the events written since, so a page costs one small read instead of the whole
        checkpoint. The last event of the kept state is read along and must still be the same: a log that is shorter or different (a database
        restored from a backup) is read in full again."""

        from modules.sim import league_core  # late: it reads this module
        from modules.sim.game_state import fold

        kept = league_core._STATES.get(league_id)
        state = None
        if kept is not None:
            seq, last, packed = kept
            events = self.load_events(league_id, seq - 1)
            if events and events[0] == last:
                state, events = GameState.unpacked(packed), events[1:]
        if state is None:
            kept = None
            cp = self.latest_checkpoint(league_id)
            if cp is not None:
                state = GameState.from_dict(snapshot, cp["state"])
                seq = int(cp["event_seq"])
                if state.seq != seq:
                    raise SimStoreError("checkpoint is inconsistent")
            else:
                state, seq = GameState(snapshot), 0
            events = self.load_events(league_id, max(0, seq - 1))
            last = events.pop(0) if seq and events and int(events[0]["seq"]) == seq - 1 else None
        if events and int(events[0]["seq"]) != seq:
            raise SimStoreError("event log has a gap")
        fold(snapshot, events, state)
        if state.real_added:  # players who signed after the pool froze exist in every snapshot of this league, however it was loaded
            from modules.sim.game_state import register_players

            register_players(snapshot, state.real_added)
        last = events[-1] if events else last
        if last is not None and (kept is None or events):
            try:
                league_core._STATES.put(league_id, (state.seq, last, state.packed()))
            except ValueError:  # something marshal cannot carry: this league is simply read in full again next time
                pass
        return state

    # ---------------------------------------------------------------- ticks

    def add_tick(self, row: Mapping[str, Any]) -> bool:
        ok, err = self.b.insert(TICKS, row)
        if ok:
            return True
        if err == CONFLICT:
            return False
        raise SimStoreError(err)

    def ticks(self, league_id: str) -> list[dict[str, Any]]:
        return self._rows(TICKS, filters={"league_id": league_id}, order="tick_no.asc")


__all__ = [
    "LeagueStore", "InMemoryLeagueBackend", "ServiceRoleLeagueBackend", "iso", "parse_time", "EPOCH", "NOT_READY", "ALL_TABLES",
    "LEAGUES", "MEMBERS", "EVENTS", "TICKS", "CHECKPOINTS", "SNAPSHOTS", "REPORTS", "CHANGES", "TRADES", "GONE",
    "NFL_GAMES", "NFL_WEEK_STATS", "NFL_PLAYER_STATUS", "DRAFT_PRESENCE", "RESULTS", "PROFILES", "RANK_TABLES", "GAUNTLETS", "GAUNTLET_ENTRANTS", "GAUNTLET_SCORES", "GAUNTLET_CUTS", "GAUNTLET_RESULTS", "GAUNTLET_TABLES",
]
