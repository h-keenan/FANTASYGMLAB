"""Game state as a pure fold over the append-only event log.

``apply_event`` is the ONLY place state changes. The weekly engine, the user
commands, resume (checkpoint + tail events) and replay (all events from the
start) all go through it, so they cannot disagree. Events are plain dicts:

    {"seq": int, "week": int, "actor": "user"|"engine"|<team id>, "type": str, "payload": {...}}

Event types and payloads are documented next to the code that emits them
(game_draft, game_actions, game_engine); the fold below is the reference.
"""

from __future__ import annotations

import copy
import hashlib
import json
import marshal
from typing import Any, Iterable, Mapping

from modules.sim.game_types import GamePlayer, GameSnapshot
from modules.sim.types import is_pick_id

STATUSES = ("drafting", "in_season", "playoffs", "offseason", "complete")
MAX_TRANSACTIONS = 200
AUTOPILOT_AFTER = 2  # shared leagues: consecutive locked-in weeks a person set nothing before the seat plays on autopilot


def _dup(value: Any) -> Any:
    """An independent deep copy of plain data (dict/list/str/number/None). marshal round-trips it exactly,
    several times faster than ``copy.deepcopy``; anything it cannot carry takes the general path."""

    try:
        return marshal.loads(marshal.dumps(value))
    except ValueError:
        return copy.deepcopy(value)


class GameState:
    def __init__(self, snapshot: GameSnapshot) -> None:
        self.status = "drafting"
        self.week = 0  # week to be played next; 0 while drafting
        self.pick_index = 0  # next overall pick, 0-based
        self.picks: list[dict[str, Any]] = []
        self.queue: list[str] = []
        self.rosters: dict[str, list[str]] = {t.tid: [] for t in snapshot.teams}
        # Reserve squads: players here are owned but not on the active roster (no lineup, no roster-limit spot).
        self.ir: dict[str, list[str]] = {t.tid: [] for t in snapshot.teams}
        self.taxi: dict[str, list[str]] = {t.tid: [] for t in snapshot.teams}
        self.lineups: dict[str, list[list[Any]]] = {
            t.tid: [[s, None] for s in snapshot.settings.slots] for t in snapshot.teams
        }
        self.out: dict[str, int] = {
            p.pid: p.injury_weeks for p in snapshot.players.values() if p.injury_weeks > 0
        }
        # injury_v 1+: what each current injury is, {pid: type}. Inert (and out of the digest) while empty.
        self.out_kind: dict[str, str] = {}
        # status_v 1+: the game-day status each player is listed with for the week to be played ({pid: "questionable" | "doubtful"}; everybody else is not listed).
        # The PUBLIC half only: whether a Questionable player plays is settled when the week is scored. Inert (and out of the digest) while empty.
        self.gameday: dict[str, str] = {}
        self.stand: dict[str, dict[str, float]] = {
            t.tid: {"w": 0, "l": 0, "t": 0, "pf": 0.0, "pa": 0.0} for t in snapshot.teams
        }
        self.h2h: dict[str, dict[str, list[int]]] = {t.tid: {} for t in snapshot.teams}
        self.streak: dict[str, str] = {t.tid: "" for t in snapshot.teams}
        self.history: list[dict[str, Any]] = []  # one entry per played week
        self.points: dict[str, list[float | None]] = {}
        # player-model-4: the team role (scale, points) a player had in each game he played, {pid: {"week": [scale, add]}}.
        self.role_hist: dict[str, dict[str, list[float]]] = {}
        self.claims: list[dict[str, Any]] = []
        self.offers: list[dict[str, Any]] = []
        self.offer_keys: list[str] = []
        self.draft_offers = 0  # dtrade_v 1: offers the AI teams made during drafts (a cap, see game_draft_trade); out of the digest while 0
        self.trades_made: dict[str, int] = {t.tid: 0 for t in snapshot.teams}
        self.transactions: list[dict[str, Any]] = []
        self.news: list[dict[str, Any]] = []
        self.playoff: dict[str, Any] | None = None
        self.champion = ""
        self.recaps: dict[str, dict[str, Any]] = {}
        self.seq = 0  # number of events applied
        self.boundary_seq = 0  # first seq of the current week's pending decisions
        # Dynasty (inert in every other mode; absent keys in an old checkpoint keep these defaults).
        self.season_no = 1  # the season in progress (or just finished, while in the offseason)
        self.pick_owner: dict[str, str] = {p.pid: p.owner for p in snapshot.start_picks}
        if snapshot.settings.dtrade_v:  # dtrade_v 1: every slot of the startup draft is a pick its team owns until it is used (modules/sim/draft_slots.py)
            from modules.sim import draft_slots

            self.pick_owner.update({pid: pid.rsplit(":", 1)[1] for pid in draft_slots.all_slot_ids(snapshot)})
        self.created_picks: list[str] = sorted(self.pick_owner)  # every pick ever made: the conservation ledger
        self.spent_picks: list[dict[str, Any]] = []  # picks used in a rookie draft
        self.seasons: list[dict[str, Any]] = []  # one archive per finished season
        self.offseason: dict[str, Any] | None = None  # stage, rookie-draft order and progress
        self.rookie_log: list[dict[str, Any]] = []  # completed rookie drafts
        self.retired: list[str] = []
        # Trade block (block_v 1+): the user's blocked assets, {asset_id: {"looking_for": pos | None, "week": n}}. Inert (and out of the digest) while empty.
        self.block: dict[str, dict[str, Any]] = {}
        # The game's settings history: one row per Realism update (``realism_upgrade`` event), see game_rules. Inert (and out of the digest) while empty.
        self.rules: list[dict[str, Any]] = []
        # posture_v 1+: each AI team's buy / sell posture, {tid: {"stance": "buy" | "sell" | "", "week": n, "odds": p}}. Inert (and out of the digest) while empty; cleared each season.
        self.posture: dict[str, dict[str, Any]] = {}
        # Real NFL leagues only (real_week.py), all written by ``real_teams`` events so a replay never looks anything up: the team a player is on NOW when it
        # differs from the snapshot's, the team he had when the week opened, the players whose game had already started when the week opened, and the
        # public injury list ({pid: "Out" | "Doubtful" | "Reserve"}). Inert (and out of the digest) while empty.
        self.real_teams: dict[str, str] = {}
        self.real_opened: dict[str, str] = {}
        self.real_locked: list[str] = []
        self.real_out: dict[str, str] = {}
        # Players who entered the NFL after the pool was frozen (``real_teams`` events carry their rows), {pid: row}: claimable from the settle that wrote them.
        self.real_added: dict[str, dict[str, Any]] = {}
        # The NFL players outside the pool on the first public roster the league read (the baseline: not new signings). None until it is read.
        self.real_seen: list[str] | None = None
        # Auto-manage lineup: the user's runtime switch (None = follow ``settings.auto_lineup``) and the week of their last
        # hand-set lineup (0 = none). Inert (and out of the digest) at their defaults, so every older save fingerprints as before.
        self.auto_manage: bool | None = None
        self.manual_lineup_week = 0
        # Solo draft pick clock and Auto draft choice, saved with the game so leaving and reopening keeps them. ``draft_clock`` is
        # {"n": pick index, "at": epoch seconds} for the pick that last went on the user's clock (None = never stamped, an older
        # save); ``auto_draft`` is {"on": bool, "mode": "team" | "value"} (None = never set). Display state, left out of the digest.
        self.draft_clock: dict[str, Any] | None = None
        self.auto_draft: dict[str, Any] | None = None
        # wrapped_v 1+: the projection shown going into each week, {pid: {"week": proj}}. Inert (and out of the digest) while empty.
        self.proj_hist: dict[str, dict[str, float]] = {}
        # Phase-2 history (display only, never part of the digest, absent in an old checkpoint = empty): the weekly awards,
        # [{"season_no", "week", "items": [...]}] (newest last, capped), and the user's head-to-head record against each team across
        # seasons, {tid: {"w","l","t","pf","pa","closest": [margin, season_no, week] | None, "last": [season_no, week, yours, theirs]}},
        # with ``h2h_since`` the {"season_no", "week"} it started being recorded from (earlier games are honestly not counted).
        self.awards: list[dict[str, Any]] = []
        self.h2h_user: dict[str, dict[str, Any]] = {}
        self.h2h_since: dict[str, int] | None = None
        # Shared leagues (modules/sim/league_*): the seats people own, {tid: {"mode": "human" | "autopilot", "missed", "active_week", "manual_week"}}.
        # A team that is not here is an AI GM. Driven only by ``seat_join`` / ``seat_set`` / ``lock_in`` events. Empty (and out of the
        # digest) in every single-player game, so those save and replay exactly as before.
        self.seats: dict[str, dict[str, Any]] = {}
        # Friend-league waiver rules (modules/sim/game_wire.py): the rolling order and/or each team's budget left. Driven only by the
        # ``rolled`` / ``paid`` parts of ``waiver_result`` events, so it is derived from the log. Empty (and out of the digest) in every
        # game that plays the default waiver order.
        self.wire: dict[str, Any] = {}
        # The live draft room of a friend or real league (modules/sim/draft_room.py): written only by ``draft_open`` and the draft events after it, so a
        # league that drafts in one step has None here and fingerprints exactly as before.
        self.room: dict[str, Any] | None = None
        # The commissioner's live switches (modules/sim/league_rules.py), {key: False} for each one turned OFF. Written only by ``league_switch`` events, so
        # a log that never carries one (every ranked league, the Daily, the Gauntlet, solo games and any friend league that kept the defaults) leaves it
        # empty and out of the digest, and fingerprints exactly as before.
        self.switches: dict[str, bool] = {}
        # Real NFL leagues: the players released (cut, or dropped by a claim or a trade) since the last weekly run. They stay on waivers until the next run and
        # can only be claimed (league_rules: free pickups). Derived from the log; display-grade, so it is never part of the digest.
        self.waived: list[str] = []
        # Autosub (modules/sim/game_autosub.py), all inert (and out of the digest) while empty. ``week_subs`` is the week being scored: {tid: [[slot, out, in, reason], ...]},
        # written by the ``autosub`` event just before ``week_scored`` and emptied by ``week_advanced``, so a swap never carries into the next week. ``backups`` is each
        # team's chosen backups, {tid: {starter: backup}}. ``autosub`` is a solo game's own switch (None = on when the game has it).
        self.week_subs: dict[str, list[list[Any]]] = {}
        self.real_league = False  # True once a real NFL week or its data was folded (display and guard only, never part of the digest)
        self.backups: dict[str, dict[str, str]] = {}
        self.autosub: bool | None = None

    # --------------------------------------------------------------- views

    @property
    def view_no(self) -> int:
        """Which season's player pool applies: the offseason already shows next
        season's aged players and incoming rookies."""

        return self.season_no + (1 if self.status == "offseason" else 0)

    def picks_of(self, tid: str) -> list[str]:
        return sorted(pid for pid, owner in self.pick_owner.items() if owner == tid)

    def owner_map(self) -> dict[str, str]:
        out = {pid: tid for tid, roster in self.rosters.items() for pid in roster}
        for squads in (self.ir, self.taxi):
            for tid, pids in squads.items():
                for pid in pids:
                    out[pid] = tid
        return out

    def no_team(self, pid: str) -> bool:
        """A real league: the NFL cut him and no team has him now (``real_teams`` holds an empty team). Always False in every other game."""

        return self.real_teams.get(pid) == ""

    def holdings(self, tid: str) -> list[str]:
        """Every player ``tid`` owns: active roster, IR and taxi."""

        return [*self.rosters[tid], *self.ir.get(tid, ()), *self.taxi.get(tid, ())]

    def where(self, tid: str, pid: str) -> str | None:
        if pid in self.rosters[tid]:
            return "roster"
        if pid in self.ir.get(tid, ()):
            return "ir"
        if pid in self.taxi.get(tid, ()):
            return "taxi"
        return None

    def _drop_everywhere(self, tid: str, pid: str) -> None:
        for squad in (self.rosters, self.ir, self.taxi):
            if pid in squad.get(tid, ()):
                squad[tid].remove(pid)

    def free_agents(self, snapshot: GameSnapshot) -> list[str]:
        owned = self.owner_map()
        return [p for p in snapshot.pids if p not in owned]

    def games_played(self, pid: str) -> list[float]:
        return [p for p in self.points.get(pid, ()) if p is not None]

    def last_points(self, pid: str) -> float | None:
        hist = self.points.get(pid)
        return hist[-1] if hist else None

    # --------------------------------------------------------------- (de)serialize

    def to_dict(self) -> dict[str, Any]:
        return _dup(self.__dict__)

    def clone(self) -> "GameState":
        """An independent copy, value-identical to ``to_dict`` + ``from_dict`` (the state is plain
        data, so marshal round-trips it exactly, several times faster than ``deepcopy``). The
        in-process state cache hands out one shared, never-mutated instance per game version;
        every command works on its own clone."""

        new = GameState.__new__(GameState)
        new.__dict__.update(_dup(self.__dict__))
        return new

    def packed(self) -> bytes:
        """This state as one small block of bytes (``unpacked`` gives back an independent copy): how a process keeps many leagues ready."""

        return marshal.dumps(self.__dict__)

    @classmethod
    def unpacked(cls, data: bytes) -> "GameState":
        new = cls.__new__(cls)
        new.__dict__.update(marshal.loads(data))
        return new

    @classmethod
    def from_dict(cls, snapshot: GameSnapshot, raw: Mapping[str, Any]) -> "GameState":
        state = cls(snapshot)
        for key, value in raw.items():
            if key in state.__dict__:
                setattr(state, key, _dup(value))
        return state

    def digest(self) -> str:
        """Stable fingerprint for resume-vs-replay equality checks."""

        raw = self.to_dict()
        # Dynasty / reserve fields at their inert defaults are left out, so a game that never
        # uses them fingerprints exactly as it did before they existed.
        for key in ("ir", "taxi"):
            if not any(raw[key].values()):
                del raw[key]
        for key in ("pick_owner", "created_picks", "spent_picks", "seasons", "rookie_log", "retired", "role_hist", "proj_hist", "block", "rules", "out_kind", "gameday", "posture", "real_teams", "real_opened", "real_locked", "real_out", "real_added", "real_seen"):
            if not raw[key]:
                del raw[key]
        for key in ("awards", "h2h_user", "h2h_since"):  # display history: left out always, so a save keeps its fingerprint whether or not it has any
            del raw[key]
        if not raw.get("draft_offers"):
            raw.pop("draft_offers", None)
        if not raw["seats"]:
            del raw["seats"]
        if not raw["wire"]:
            del raw["wire"]
        if not raw["switches"]:
            del raw["switches"]
        raw.pop("real_league", None)  # a marker for the autosub guard: never part of the fingerprint
        del raw["waived"]  # derived from the log (the week's released players): never part of the fingerprint
        if raw["room"] is None:
            del raw["room"]
        if raw["auto_manage"] is None:
            del raw["auto_manage"]
        for key in ("week_subs", "backups"):
            if not raw.get(key):
                raw.pop(key, None)
        if raw.get("autosub") is None:
            raw.pop("autosub", None)
        for key in ("draft_clock", "auto_draft"):  # wall-clock stamp and a UI choice: never part of the fingerprint
            del raw[key]
        if not raw["manual_lineup_week"]:
            del raw["manual_lineup_week"]
        if raw["season_no"] == 1:
            del raw["season_no"]
        if raw["offseason"] is None:
            del raw["offseason"]
        # Display-only recap fields are not part of the fingerprint, so every older game keeps its digest: ``proj`` on a
        # recap row (the projection shown going into the week), the letter grade on a recap player brief
        # (``grade`` / ``grade_range`` / ``grade_uncertain``) and ``rank_prev`` / ``rank_delta`` on a standings row.
        if raw.get("seasons"):  # ``you.lost_to`` on a season archive (who knocked the user out) is display history too
            raw["seasons"] = [{**a, "you": {k: v for k, v in a["you"].items() if k != "lost_to"}} if isinstance(a.get("you"), dict) and "lost_to" in a["you"] else a for a in raw["seasons"]]
        recaps = raw.get("recaps")
        if recaps:
            raw["recaps"] = {wk: _digest_recap(rc) if isinstance(rc, dict) else rc for wk, rc in recaps.items()}
        blob = json.dumps(raw, sort_keys=True, separators=(",", ":"), default=str)
        return hashlib.sha256(blob.encode()).hexdigest()


_DISPLAY_ROW_KEYS = ("proj",)
_DISPLAY_PLAYER_KEYS = ("grade", "grade_range", "grade_uncertain")
_DISPLAY_STANDING_KEYS = ("rank_prev", "rank_delta")


def _plain_player(p: Any) -> Any:
    return {k: v for k, v in p.items() if k not in _DISPLAY_PLAYER_KEYS} if isinstance(p, dict) else p


def _digest_recap(rc: dict[str, Any]) -> dict[str, Any]:
    """A recap without its display-only fields (see ``GameState.digest``)."""
    out = dict(rc)
    out.pop("moves", None)  # the user's moves and rival lines: derived display text
    out.pop("rival", None)
    out.pop("awards", None)  # phase 2: the week's awards (kept in ``state.awards``) and the pre-week win chance below
    g = rc.get("your_game")
    if isinstance(g, dict):
        g = {k: v for k, v in g.items() if k != "win_prob"}
        for part in ("starters", "bench", "opp_starters"):
            if g.get(part):
                g[part] = [{**{k: v for k, v in r.items() if k not in _DISPLAY_ROW_KEYS}, **({"player": _plain_player(r["player"])} if "player" in r else {})} for r in g[part]]
        for key in ("mvp", "bust"):
            if isinstance(g.get(key), dict) and "player" in g[key]:
                g[key] = {**g[key], "player": _plain_player(g[key]["player"])}
        out["your_game"] = g
    if rc.get("injuries"):
        out["injuries"] = [{**i, "player": _plain_player(i.get("player"))} if isinstance(i, dict) else i for i in rc["injuries"]]
    if rc.get("standings"):
        out["standings"] = [{k: v for k, v in r.items() if k not in _DISPLAY_STANDING_KEYS} if isinstance(r, dict) else r for r in rc["standings"]]
    return out


def make_event(state: GameState, week: int, actor: str, etype: str, /, **payload: Any) -> dict[str, Any]:
    """Build the next event for ``state`` (does NOT apply it)."""

    return {"seq": state.seq, "week": int(week), "actor": str(actor), "type": etype, "payload": payload}


# ----------------------------------------------------------------- the fold


def _remove_from_lineups(state: GameState, tid: str, pids: Iterable[str]) -> None:
    gone = set(pids)
    for row in state.lineups[tid]:
        if row[1] in gone:
            row[1] = None


def _tx(state: GameState, week: int, kind: str, **fields: Any) -> None:
    state.transactions.append({"week": week, "type": kind, **fields})
    if len(state.transactions) > MAX_TRANSACTIONS:
        del state.transactions[: len(state.transactions) - MAX_TRANSACTIONS]


def apply_event(state: GameState, snapshot: GameSnapshot, ev: Mapping[str, Any]) -> None:
    kind = ev["type"]
    p = ev["payload"]
    week = int(ev.get("week") or 0)
    handler = _HANDLERS.get(kind)
    if handler is None:
        raise ValueError(f"unknown event type: {kind}")
    snapshot = snapshot.view_for(state)  # a later dynasty season has its own pool; a Realism update turns rules on from its event on
    handler(state, snapshot, week, p)
    state.seq = int(ev["seq"]) + 1


def _draft_pick(state, snap, week, p):
    state.rosters[p["team"]].append(p["pid"])
    state.picks.append({"n": p["n"], "round": p["round"], "team": p["team"], "pid": p["pid"], "auto": bool(p.get("auto"))})
    state.pick_index = int(p["n"]) + 1
    if snap.settings.dtrade_v:
        from modules.sim import draft_slots

        draft_slots.spend(state, snap, int(p["n"]), str(p["team"]))
    if p["pid"] in state.queue:
        state.queue.remove(p["pid"])
    if state.room is not None:  # a live draft: whose clock is next (modules/sim/draft_room.py)
        from modules.sim import draft_room

        draft_room.after_pick(state, snap, p)


def _league_rosters(state, snap, week, p):
    """A game imported from a real league starts from the snapshot's frozen
    copy of every team's roster instead of a draft."""

    state.rosters = {t.tid: list(snap.start_rosters.get(t.tid, ())) for t in snap.teams}
    state.ir = {t.tid: list(snap.start_ir.get(t.tid, ())) for t in snap.teams}
    state.taxi = {t.tid: list(snap.start_taxi.get(t.tid, ())) for t in snap.teams}


def _league_midseason(state, snap, week, p):
    """A league import that picks up from the real league's current week: the weeks it already played (real scores and player
    points), then the league's own current standings. ``state.week`` is set here; the closing ``midseason_start`` event opens
    the season (status, boundary), after the engine has set lineups and queued offers on this state."""

    n = int(p["week"])
    for wk in p.get("weeks", ()):
        w = int(wk["week"])
        games = [dict(g) for g in wk["games"]]
        _record_games(state, games)
        state.history.append({"week": w, "kind": "regular", "round": None, "games": games})
        for pid, pts in (wk.get("points") or {}).items():
            hist = state.points.setdefault(pid, [])
            while len(hist) < w - 1:
                hist.append(None)
            hist.append(float(pts))
        mine = next((g for g in games if snap.user_team.tid in (g["home"], g["away"])), None)
        if mine is not None:
            you_home = mine["home"] == snap.user_team.tid
            you, opp = (mine["home_pts"], mine["away_pts"]) if you_home else (mine["away_pts"], mine["home_pts"])
            opp_id = mine["away"] if you_home else mine["home"]
            state.recaps[str(w)] = {
                "week": w, "kind": "regular", "round": None, "real": True,
                "your_game": {"opponent_id": opp_id, "opponent_name": snap.team(opp_id).name, "your_pts": you, "opp_pts": opp,
                              "result": "win" if you > opp + 1e-9 else "loss" if you < opp - 1e-9 else "tie",
                              "starters": [], "bench": [], "opp_starters": []},
                "scores": [{"home": g["home"], "away": g["away"], "home_name": snap.team(g["home"]).name,
                            "away_name": snap.team(g["away"]).name, "home_pts": g["home_pts"], "away_pts": g["away_pts"],
                            "winner": None} for g in games],
                "standings": [], "waivers": [], "transactions": 0, "injuries": [], "playoffs": None,
                "season_complete": False, "champion": None, "next_week": w + 1,
            }
    for hist in state.points.values():  # every history lines up: one slot per played week
        while len(hist) < n - 1:
            hist.append(None)
    if p.get("stand"):  # the league's own record wins over the sum of the weeks (commissioner edits, forfeits, medians)
        state.stand = {t.tid: {k: (float(v) if k in ("pf", "pa") else int(v)) for k, v in p["stand"][t.tid].items()}
                       if t.tid in p["stand"] else state.stand[t.tid] for t in snap.teams}
    state.week = n


def _midseason_start(state, snap, week, p):
    state.status = "in_season"
    state.week = int(p["week"])
    state.queue = []
    state.boundary_seq = state.seq + 1


def _draft_queue(state, snap, week, p):
    state.queue = [str(x) for x in p["pids"]]


def _draft_complete(state, snap, week, p):
    state.status = "in_season"
    state.week = 1
    state.queue = []
    state.boundary_seq = state.seq + 1
    if state.room is not None:
        from modules.sim import draft_room

        draft_room.on_complete(state)


def _room_event(name: str):
    def handler(state, snap, week, p):
        from modules.sim import draft_room

        getattr(draft_room, name)(state, snap, p)

    return handler


def _draft_clock(state, snap, week, p):
    state.draft_clock = {"n": int(p["n"]), "at": p["at"]}  # a number the API stamped (stamp_clock)


def _draft_auto_set(state, snap, week, p):
    state.auto_draft = {"on": bool(p["on"]), "mode": str(p["mode"])}


def _lineup_set(state, snap, week, p):
    state.lineups[p["team"]] = [[s, pid] for s, pid in p["slots"]]
    if p.get("auto") is False:
        if state.seats:  # a shared league: every person has their own mark, whichever team the snapshot calls "yours"
            if p["team"] in state.seats:
                state.seats[p["team"]]["manual_week"] = int(week)
        elif p["team"] == snap.user_team.tid:
            state.manual_lineup_week = int(week)  # the user set this week's lineup by hand: auto-manage leaves it alone


def _auto_manage_set(state, snap, week, p):
    state.auto_manage = bool(p["on"])


def _autosub_set(state, snap, week, p):
    state.autosub = bool(p["on"])


def _autosub(state, snap, week, p):
    """The week's swaps for one team (``team``, ``swaps``: [slot, out, in, reason] rows). Read by the scoring that follows; emptied by ``week_advanced``."""

    state.week_subs[str(p["team"])] = [[str(r[0]), r[1], str(r[2]), str(r[3])] for r in p["swaps"]]


def _backup_set(state, snap, week, p):
    """A team's chosen backup for one starter (``backup`` None clears it). Nothing is stored for an empty choice."""

    team, starter = str(p["team"]), str(p["starter"])
    mine = dict(state.backups.get(team) or {})
    if p.get("backup"):
        mine[starter] = str(p["backup"])
    else:
        mine.pop(starter, None)
    if mine:
        state.backups[team] = mine
    else:
        state.backups.pop(team, None)


def apply_swaps(lineup, swaps) -> list[list[Any]]:
    """A copy of ``lineup`` with each swap ([slot, out, in, reason]) made: the sub takes the spot of the player who did not play (or the empty one)."""

    out = [list(r) for r in lineup]
    for slot, was, inn, _reason in swaps or ():
        for row in out:
            if row[0] == slot and row[1] == was:
                row[1] = inn
                break
    return out


def effective_lineup(state, tid: str) -> list[list[Any]]:
    """The lineup the week being scored counts for ``tid``: the set lineup with this week's autosub swaps in (the same lineup when there are none)."""

    return apply_swaps(state.lineups[tid], state.week_subs.get(tid))


def auto_manage_on(snap, state) -> bool:
    """Is the user's lineup auto-managed (the runtime switch, else the game's ``auto_lineup`` setting)?"""

    return bool(snap.settings.auto_lineup if state.auto_manage is None else state.auto_manage)


def _waiver_claim(state, snap, week, p):
    state.claims.append(dict(p))


def _waiver_cancel(state, snap, week, p):
    state.claims = [c for c in state.claims if c["id"] != p["id"]]


def _unblock(state, snap, pids) -> None:
    """block_v 2: assets that left the team come off the user's trade block (see ``GameSettings.block_forgets``)."""

    if snap.settings.block_forgets and state.block:
        for pid in pids:
            state.block.pop(pid, None)


def _waiver_result(state, snap, week, p):
    tid = p["team"]
    if p["ok"]:
        if p.get("drop"):
            _unblock(state, snap, [p["drop"]])
            _unmark(state, [p["drop"]])
            state.rosters[tid].remove(p["drop"])
            _remove_from_lineups(state, tid, [p["drop"]])
            state.waived.append(p["drop"])
        state.rosters[tid].append(p["add"])
        slot = p.get("start_slot")
        if slot:
            for row in state.lineups[tid]:
                if row[0] == slot:
                    row[1] = p["add"]
                    break
        if p.get("paid") is not None or p.get("rolled"):  # a league with its own waiver rule (game_wire); the default writes neither
            from modules.sim import game_wire  # late: it reads the settings and the draft order

            game_wire.apply(state, snap, p)
        _tx(state, week, "waiver", team=tid, add=p["add"], drop=p.get("drop"), **({"why": p["why"]} if p.get("why") else {}),
            **({"auto": True} if p.get("auto") else {}), **({"bid": p["paid"]} if p.get("paid") is not None else {}))


def _cut(state, snap, week, p):
    _unblock(state, snap, [p["pid"]])
    _unmark(state, [p["pid"]])
    state._drop_everywhere(p["team"], p["pid"])
    _remove_from_lineups(state, p["team"], [p["pid"]])
    state.waived.append(p["pid"])
    _tx(state, week, "drop", team=p["team"], pid=p["pid"], reason=p.get("reason", "cut"))


def _trade(state, snap, week, p):
    a, b = p["team_a"], p["team_b"]
    _unblock(state, snap, [*p["give"], *p["get"]])
    _unmark(state, [*p["give"], *p["get"]])
    for pid in p["give"]:
        if is_pick_id(pid):
            state.pick_owner[pid] = b
            continue
        state._drop_everywhere(a, pid)
        state.rosters[b].append(pid)
    for pid in p["get"]:
        if is_pick_id(pid):
            state.pick_owner[pid] = a
            continue
        state._drop_everywhere(b, pid)
        state.rosters[a].append(pid)
    _remove_from_lineups(state, a, p["give"])
    _remove_from_lineups(state, b, p["get"])
    state.trades_made[a] += 1
    state.trades_made[b] += 1
    if p.get("key"):
        state.offer_keys.append(p["key"])
    _tx(state, week, "trade", team_a=a, team_b=b, give=list(p["give"]), get=list(p["get"]), source=p.get("source", ""))


def _slot_move(state, snap, week, p):
    """Move one of a team's players between its active roster, IR and taxi squad."""

    tid, pid = p["team"], p["pid"]
    state._drop_everywhere(tid, pid)
    dst = {"roster": state.rosters, "ir": state.ir, "taxi": state.taxi}[p["dst"]]
    dst[tid].append(pid)
    _remove_from_lineups(state, tid, [pid])
    _tx(state, week, "reserve", team=tid, pid=pid, src=p.get("src"), dst=p["dst"])


def _offer_key(state, snap, week, p):
    state.offer_keys.append(p["key"])


def _block_set(state, snap, week, p):
    """The user puts an asset on (``on``) or takes it off the trade block, optionally with a position hint."""

    pid = str(p["pid"])
    if p.get("on"):
        state.block[pid] = {"looking_for": p.get("looking_for") or None, "week": int(week)}
    else:
        state.block.pop(pid, None)


def _realism_upgrade(state, snap, week, p):
    """The Realism update: the listed rule flags apply from this event on (each at the boundary the payload names; see game_rules).
    The settings the engine and views read are derived from ``state.rules``, so nothing before this event changes."""

    from modules.sim.game_rules import make_entry  # lazy: game_rules imports game_types

    entry = make_entry(p["flags"], seq=state.seq, week=week, season_no=state.season_no, status=state.status, view_no=state.view_no)
    entry["bounds"] = dict(p.get("bounds") or entry["bounds"])
    state.rules.append(entry)
    _tx(state, week, "rules", flags=sorted(entry["flags"]))


def _inbox_offer(state, snap, week, p):
    state.offers.append(dict(p))
    if p.get("draft"):
        state.draft_offers += 1


def _inbox_response(state, snap, week, p):
    state.offers = [o for o in state.offers if o["id"] != p["id"]]


def _injury(state, snap, week, p):
    """``items`` is [[pid, weeks_out], ...]: weeks missed starting next week."""

    kinds = p.get("kinds") or {}
    for pid, weeks in p["items"]:
        state.out[pid] = int(weeks)
        row = {"week": week, "pid": pid, "weeks": int(weeks)}
        if pid in kinds:
            state.out_kind[pid] = kinds[pid]
            row["kind"] = kinds[pid]
        else:
            state.out_kind.pop(pid, None)
        state.news.append(row)
    del state.news[:-150]


def _game_day(state, snap, week, p):
    """``labels`` is {pid: "questionable" | "doubtful"} for the week to be played: the public status only, never whether he plays."""

    state.gameday = {str(pid): str(label) for pid, label in (p.get("labels") or {}).items()}


def _week_scored(state, snap, week, p):
    kind = p["kind"]
    state.gameday = {}
    games = p["games"]
    played = p["points"]
    if "real" in p:
        state.real_league = True
    state.week = week + 1  # next week to play (out-week counters tick below)
    for pid, ra in (p.get("roles") or {}).items():
        state.role_hist.setdefault(pid, {})[str(week)] = [float(ra[0]), float(ra[1])]
    for pid, pj in (p.get("proj") or {}).items():
        state.proj_hist.setdefault(pid, {})[str(week)] = float(pj)
    for pid in snap.pids:
        hist = state.points.setdefault(pid, [])
        while len(hist) < week - 1:
            hist.append(None)
        hist.append(played.get(pid))
    for pid in list(state.out):
        state.out[pid] -= 1
        if state.out[pid] <= 0:
            del state.out[pid]
            state.out_kind.pop(pid, None)
    _record_user_h2h(state, snap, week, games)
    if kind == "regular":
        _record_games(state, games)
    else:
        pl = state.playoff
        pl["alive"] = list(p["alive_next"])
        pl["rounds"].append({"round": p["round"], "week": week, "games": games})
        pl["results"].update(p["eliminated"])
    entry = {"week": week, "kind": kind, "round": p.get("round"), "games": games}
    if state.week_subs:  # autosub: who was swapped in this week (the ``autosub`` events just before); absent from every week without one
        entry["subs"] = {t: [list(r) for r in rows] for t, rows in state.week_subs.items()}
    state.history.append(entry)


def _record_games(state: GameState, games: Iterable[Mapping[str, Any]]) -> None:
    """Fold one regular-season week's games into the standings, head-to-head records and streaks."""

    for g in games:
        home, away = g["home"], g["away"]
        hs, aws = float(g["home_pts"]), float(g["away_pts"])
        sh, sa = state.stand[home], state.stand[away]
        sh["pf"] += hs
        sh["pa"] += aws
        sa["pf"] += aws
        sa["pa"] += hs
        res = _result(hs, aws)
        for me, opp, r in ((home, away, res), (away, home, {"w": "l", "l": "w", "t": "t"}[res])):
            state.stand[me][r] += 1
            rec = state.h2h[me].setdefault(opp, [0, 0, 0])
            rec["wlt".index(r)] += 1
            s = state.streak[me]
            state.streak[me] = (s[0] + str(int(s[1:] or 0) + 1)) if s and s[0] == r.upper() else r.upper() + "1"


from modules.sim.game_awards import MAX_AWARD_WEEKS  # noqa: E402


def record_h2h(book: dict[str, dict[str, Any]], user: str, season_no: int, week: int, games: Iterable[Mapping[str, Any]]) -> bool:
    """Fold one week's games into ``user``'s head-to-head ``book`` (against each team, playoffs included). True when ``user`` played in it."""

    played = False
    for g in games:
        if user not in (g["home"], g["away"]):
            continue
        played = True
        mine, theirs = (float(g["home_pts"]), float(g["away_pts"])) if g["home"] == user else (float(g["away_pts"]), float(g["home_pts"]))
        opp = g["away"] if g["home"] == user else g["home"]
        row = book.setdefault(opp, {"w": 0, "l": 0, "t": 0, "pf": 0.0, "pa": 0.0, "closest": None, "last": None})
        row["wlt"[0 if mine > theirs + 1e-9 else 1 if mine < theirs - 1e-9 else 2]] += 1
        row["pf"] = round(row["pf"] + mine, 2)
        row["pa"] = round(row["pa"] + theirs, 2)
        margin = round(abs(mine - theirs), 1)
        if row["closest"] is None or margin < row["closest"][0]:
            row["closest"] = [margin, season_no, week]
        row["last"] = [season_no, week, round(mine, 1), round(theirs, 1)]
    return played


def _record_user_h2h(state: GameState, snap: GameSnapshot, week: int, games: Iterable[Mapping[str, Any]]) -> None:
    """The user's head-to-head against each team across seasons, playoffs included. Recorded from the first week this runs."""

    if record_h2h(state.h2h_user, snap.user_team.tid, state.season_no, week, games) and state.h2h_since is None:
        state.h2h_since = {"season_no": state.season_no, "week": week}


def h2h_from_history(history: Iterable[Mapping[str, Any]], user: str, season_no: int) -> tuple[dict[str, dict[str, Any]], dict[str, int] | None]:
    """``user``'s head-to-head book and its start, read from a season's played weeks (``state.history``): the same numbers ``_record_user_h2h``
    keeps for the snapshot's own team, for any team. A game of an earlier season is not in ``history``, so this covers one season (a shared league is one)."""

    book: dict[str, dict[str, Any]] = {}
    since = None
    for entry in history:
        if record_h2h(book, user, season_no, int(entry["week"]), entry["games"]) and since is None:
            since = {"season_no": season_no, "week": int(entry["week"])}
    return book, since


def _result(hs: float, aws: float) -> str:
    if abs(hs - aws) < 1e-9:
        return "t"
    return "w" if hs > aws else "l"


def _playoff_seeded(state, snap, week, p):
    state.playoff = {
        "seeds": list(p["seeds"]), "slots": list(p["slots"]), "alive": list(p["slots"]),
        "rounds": [], "results": {t: "lost_round_1" for t in p["seeds"]},
    }


def _season_complete(state, snap, week, p):
    state.champion = p["champion"]
    if state.playoff is not None and p["champion"]:
        state.playoff["results"][p["champion"]] = "champion"
    if not p.get("offseason"):
        state.status = "complete"
        if p.get("archive"):  # a dynasty's last season still archives itself
            state.seasons.append(copy.deepcopy(p["archive"]))
        return
    # Dynasty: archive the season, retire players, open the offseason. From here on
    # ``state.view_no`` is the next season, so the pool is next year's aged players.
    state.seasons.append(copy.deepcopy(p["archive"]))
    gone = {str(x) for x in p.get("retired", ())}
    _unblock(state, snap, gone)
    _unmark(state, gone)
    for tid in state.rosters:
        for squad in (state.rosters, state.ir, state.taxi):
            squad[tid] = [pid for pid in squad.get(tid, ()) if pid not in gone]
        _remove_from_lineups(state, tid, gone)
    state.retired.extend(sorted(gone))
    state.status = "offseason"
    state.offseason = {"stage": "review", "year": int(p["year"]), "retired": list(p.get("retired", ())),
                       "order": [], "pick_index": 0, "slots": {}, "picks": [],
                       "retired_owner": dict(p.get("retired_owners", {}))}


def _rookie_draft_started(state, snap, week, p):
    off = state.offseason
    off["stage"] = "rookie_draft"
    state.draft_offers = 0  # the offer limit is per draft (dtrade_v 1); already 0 in every other game
    off["order"] = list(p["order"])
    off["slots"] = {str(k): int(v) for k, v in p["slots"].items()}
    off["pick_index"] = 0
    off["picks"] = []


def _rookie_pick(state, snap, week, p):
    off = state.offseason
    pid_pick = p["pick"]
    owner = state.pick_owner.pop(pid_pick)
    _unblock(state, snap, [pid_pick])
    state.rosters[p["team"]].append(p["pid"])
    entry = {"n": int(p["n"]), "round": int(p["round"]), "pick": pid_pick, "orig": p["orig"], "team": p["team"],
             "pid": p["pid"], "auto": bool(p.get("auto"))}
    off["picks"].append(entry)
    off["pick_index"] = int(p["n"]) + 1
    state.spent_picks.append({"pick": pid_pick, "team": p["team"], "was": owner, "n": int(p["n"]), "year": off["year"]})


def _rookie_draft_complete(state, snap, week, p):
    off = state.offseason
    off["stage"] = "cutdown"
    for raw in p.get("new_picks", ()):
        pick_id = f"pick:{int(raw['season'])}:{int(raw['round'])}:{raw['orig']}"
        state.pick_owner[pick_id] = str(raw["owner"])
        state.created_picks.append(pick_id)
    state.rookie_log.append({"year": off["year"], "picks": copy.deepcopy(off["picks"])})


def _season_started(state, snap, week, p):
    """The next dynasty season begins: every per-season record resets; rosters,
    picks, history (``seasons``) and the player pool carry over."""

    state.season_no = int(p["season_no"])
    state.status = "in_season"
    state.week = 1
    state.stand = {t.tid: {"w": 0, "l": 0, "t": 0, "pf": 0.0, "pa": 0.0} for t in snap.teams}
    state.h2h = {t.tid: {} for t in snap.teams}
    state.streak = {t.tid: "" for t in snap.teams}
    state.history = []
    state.points = {}
    state.role_hist = {}
    state.proj_hist = {}
    state.claims = []
    state.posture = {}
    state.offers = []
    state.offer_keys = []
    state.trades_made = {t.tid: 0 for t in snap.teams}
    state.news = []
    state.playoff = None
    state.champion = ""
    state.recaps = {}
    state.out = {pid: pl.injury_weeks for pid, pl in snap.players.items() if pl.injury_weeks > 0 and pid in state.owner_map()}
    state.out_kind = {}
    state.gameday = {}
    state.offseason = None
    if snap.settings.league_anchor:
        _compact_old_seasons(state, snap)
    state.boundary_seq = state.seq + 1


KEEP_DRAFT_YEARS = 4  # rookie drafts kept in full; older ones shrink to the user's own picks (long dynasties)


def _compact_old_seasons(state, snap) -> None:
    """dynasty_v 3: bound what a long game carries. Rookie drafts older than ``KEEP_DRAFT_YEARS`` keep only the user's picks, and
    their spent-pick ledger rows (and the matching created ids) are dropped, so state size stops growing with the number of seasons
    played. Per-season archives, the champions list and records are unaffected."""

    cutoff = snap.settings.start_year + state.season_no - 1 - KEEP_DRAFT_YEARS
    user = snap.user_team.tid
    old = {s["pick"] for s in state.spent_picks if s["year"] < cutoff}
    if old:
        state.spent_picks = [s for s in state.spent_picks if s["pick"] not in old]
        state.created_picks = [c for c in state.created_picks if c not in old]
    state.rookie_log = [
        e if e["year"] >= cutoff else {"year": e["year"], "picks": [x for x in e["picks"] if x["team"] == user]} for e in state.rookie_log
    ]


def _depth_chart(state, snap, week, p):
    """Story record only (``incumbent_v``): who took whose starting job and why. The roles that play are resolved from the pool and injuries, never from this."""


def _advance_requested(state, snap, week, p):
    """Marker only: the user tapped Advance (lets a replay re-issue it)."""


def _posture(state, snap, week, p):
    """posture_v 1+: the AI teams whose buy / sell posture changed this week (the event carries only the changes)."""

    for tid, row in p["teams"].items():
        state.posture[str(tid)] = dict(row)


def _seat_join(state, snap, week, p):
    """A person takes the team ``tid`` (shared leagues). Who they are stays in the membership row: the log never names an account."""

    state.seats[str(p["tid"])] = {"mode": "human", "missed": 0, "active_week": 0, "manual_week": 0}


def _seat_prefs(state, snap, week, p):
    """A person's own choices for their seat (``set``: only the keys that changed; a value of True is the default and is dropped), or all cleared
    (``clear``: the seat changed hands). Nothing is stored at the defaults."""

    seat = state.seats.get(str(p["tid"]))
    if seat is None:
        return
    prefs = dict(seat.get("prefs") or {})
    if p.get("clear"):
        prefs = {}
        seat.pop("untouchable", None)
        if p.get("backups"):  # the person's chosen autosub backups go with them (older events never carry this key, so they replay as they always did)
            state.backups.pop(str(p["tid"]), None)
    if p.get("untouchable"):
        marked = [x for x in seat.get("untouchable") or () if x not in set(p["untouchable"].get("remove") or ())]
        for pid in p["untouchable"].get("add") or ():
            if pid not in marked:
                marked.append(str(pid))
                state.block.pop(str(pid), None)  # a player nobody may ask for is not on the trade block
        if marked:
            seat["untouchable"] = sorted(marked)
        else:
            seat.pop("untouchable", None)
    for key, value in (p.get("set") or {}).items():
        if value:
            prefs.pop(str(key), None)
        else:
            prefs[str(key)] = False
    if prefs:
        seat["prefs"] = prefs
    else:
        seat.pop("prefs", None)


def _seat_set(state, snap, week, p):
    """A seat plays by hand (``human``) or on ``autopilot`` (an AI GM sets its lineup and works the wire)."""

    seat = state.seats[str(p["tid"])]
    seat["mode"] = p["mode"]
    if p["mode"] == "autopilot" and p.get("hand"):
        seat["hand"] = True  # the commissioner handed it over while "AI GM takes over" was off: this AI GM runs it whatever the switch says
    if p["mode"] == "human":
        seat.pop("hand", None)
        seat["missed"] = 0
        seat["active_week"] = int(week)  # they did something this week: not away


def _lock_in(state, snap, week, p):
    """The week's lineups lock: ``missed`` seats did nothing at all this week, ``kept`` seats did. Too many misses in a row hand a seat to autopilot."""

    for tid in p.get("kept", ()):
        state.seats[tid]["missed"] = 0
    for tid in p.get("missed", ()):
        seat = state.seats[tid]
        seat["missed"] += 1
        if seat["mode"] == "human" and seat["missed"] >= AUTOPILOT_AFTER:
            seat["mode"] = "autopilot"


def _real_teams(state, snap, week, p):
    """Real NFL leagues: what the public data said at this moment (the event carries it, so a replay reads nothing). ``now`` maps a player to his
    team today, ``opened`` says this is a week opening (the teams then are the teams the week opened with), ``locked`` lists the players whose game had
    already started and ``out`` the public injury list. ``locked`` and ``out`` replace the old lists."""

    state.real_league = True
    state.real_teams.update({str(k): str(v) for k, v in (p.get("now") or {}).items()})
    if p.get("opened"):
        state.real_opened = dict(state.real_teams)
        state.real_locked = sorted(str(x) for x in (p.get("locked") or ()))
    if "out" in p:
        state.real_out = {str(k): str(v) for k, v in p["out"].items()}
    if "seen" in p:
        state.real_seen = sorted(str(x) for x in p["seen"])
    if p.get("signed"):  # players who entered the NFL since the pool froze: the rows ride in the event, so a replay builds them without a lookup
        state.real_added.update({str(k): dict(v) for k, v in p["signed"].items()})
        register_players(snap, p["signed"])


def register_players(snap, rows) -> None:
    """Make the players in ``rows`` (pool-row shape, plus nothing else) exist in ``snap``, only ever by adding, after the ones it has (so no
    existing player's index moves). Safe to call again: a player who is already there is left alone.

    Snapshots are cached and read by several threads at once, so the maps are never changed: new ones are built and swapped in with one
    attribute set each, ``players`` and ``index`` before ``pids``. A reader that already holds the old maps keeps a complete, consistent view;
    one that sees the new ``pids`` always finds every id in ``players`` and ``index``. A copy of the snapshot (a member's view) keeps the maps it
    was made with until it is made again, which ``league_core.viewer_snapshot`` does whenever the length of ``pids`` differs."""

    fresh = {str(pid): r for pid, r in rows.items() if str(pid) not in snap.players}
    if not fresh:
        return
    added = sorted(fresh)
    players = {**snap.players, **{pid: GamePlayer.from_dict({**fresh[pid], "pid": pid, "adp": fresh[pid].get("adp") or 999.0, "value": fresh[pid].get("value") or 0.0}) for pid in added}}
    pids = tuple(snap.pids) + tuple(added)
    index = {**snap.index, **{p: len(snap.pids) + i for i, p in enumerate(added)}}
    object.__setattr__(snap, "players", players)
    object.__setattr__(snap, "index", index)
    object.__setattr__(snap, "pids", pids)


def _real_recap(state, snap, week, p):
    """Real leagues: the claim results of the waiver run that opened the next week go into the recap of the week that just settled (additive: the
    recap row keeps every key it had, ``waivers`` and ``transactions`` just stop being empty)."""

    state.real_league = True
    rc = state.recaps.get(str(p["week"]))
    if isinstance(rc, dict):
        rc = state.recaps[str(p["week"])] = dict(rc)  # a copy: the recap object is also the payload of the ``week_advanced`` event, which must not change
        rc["waivers"] = [dict(r) for r in p.get("waivers") or ()]
        if p.get("transactions") is not None:
            rc["transactions"] = p["transactions"]
        for key in ("ties", "notes"):  # a tied playoff game and a postponed game, in plain words
            if p.get(key):
                rc[key] = copy.deepcopy(p[key])


def real_hold(state, snap, week, p):
    """Marker only: a claim or trade that could not go through because a player's game had started, and why (``reason`` is plain words)."""


def team_of(state, snap, pid: str) -> str:
    """The NFL team a player is on now: the newest team a real league recorded (empty when he was cut and has none), else the snapshot's."""

    return state.real_teams[pid] if pid in state.real_teams else snap.players[pid].nfl_team


def bye_week_of(state, snap, pid: str) -> int:
    return int(snap.bye_weeks.get(team_of(state, snap, pid), 0))


def _clock_shift(state, snap, week, p):
    """Marker only: a shared league's week was extended (the server missed its tick). The wall clock lives in the league row, never in the fold."""


def switch_on(state: GameState, key: str, snap: Any = None) -> bool:
    """A commissioner switch (modules/sim/league_rules.py): on unless the log turned it off. The log decides, so a replay reads the same value.
    ``autosub`` is the exception: it is on only in a league made with it (``settings.autosub_v``) unless the log says otherwise, so ``snap`` is needed to read it."""

    if key == "autosub":
        return state.switches.get(key, bool(snap.settings.autosub_v) if snap is not None else True)
    return state.switches.get(key, True)


def seat_pref(state: GameState, tid: str, key: str) -> bool:
    """One person's choice for their own seat (``ai_cover``, ``ai_trades``, ``best_lineup``): on unless the log stored it off. The seat dict carries a ``prefs``
    key only while something is off, so a league nobody ever changed folds and fingerprints as before."""

    return ((state.seats.get(tid) or {}).get("prefs") or {}).get(key, True)


def ai_runs(state: GameState, tid: str, *, league_only: bool = False) -> bool:
    """Does an AI GM move this seat (claims, drops, trades, its own lineup)? Yes for an autopilot seat unless the commissioner switched "AI GM takes over" off
    or its person switched "AI runs my team when I'm away" off (the person's choice holds while they keep the seat; it is cleared when the seat changes hands).
    A seat the commissioner handed to an AI GM while the switch was off keeps its AI GM (``hand``). A team that never had a person is not a seat at all.
    ``league_only`` leaves the person's choice out (what the commissioner's own list may show)."""

    seat = state.seats.get(tid)
    return (bool(seat) and seat["mode"] == "autopilot" and (switch_on(state, "ai_takeover") or bool(seat.get("hand")))
            and (league_only or seat_pref(state, tid, "ai_cover")))


def untouched(state: GameState, tid: str, *, league_only: bool = False) -> bool:
    """A seat nobody moves: its person is away or gone, and the commissioner switched "AI GM takes over" off (or the person switched their own cover off).
    It stays exactly as it is."""

    seat = state.seats.get(tid)
    return bool(seat) and seat["mode"] == "autopilot" and not ai_runs(state, tid, league_only=league_only)


SEAT_CHOICES = ("ai_cover", "ai_trades", "best_lineup", "autosub")  # a person's own choices for their seat, all on unless the log says off
SEAT_CHOICE_LEAGUE_SWITCH = {"ai_cover": "ai_takeover", "ai_trades": "ai_team_trades", "best_lineup": "best_lineup", "autosub": "autosub"}  # the commissioner's switch for everyone that a choice sits under


def seat_settings(state, tid: str, snap: Any = None, *, autosub: bool = False) -> dict[str, Any]:
    """What a person sees of their own seat's choices: each value as chosen, whether the Commissioner's league-wide switch turned it off for everyone
    (then it is off and cannot be edited), and whether an AI GM is running the seat now. Only ever read for the person's own seat."""

    out: dict[str, Any] = {}
    for key in SEAT_CHOICES:
        if key == "autosub" and not autosub:  # only a friends league that is not a real NFL league has it (the caller says so)
            continue
        league_off = key in SEAT_CHOICE_LEAGUE_SWITCH and not switch_on(state, SEAT_CHOICE_LEAGUE_SWITCH[key], snap)
        out[key] = {"on": seat_pref(state, tid, key) and not league_off, "by_commissioner": league_off}
    out["ai_running"] = ai_runs(state, tid)
    if marks_of(state, tid):  # the person's own marked players (everyone's are in ``capabilities.untouchable``)
        out["untouchable"] = list(marks_of(state, tid))
    return out


def marks_of(state: GameState, tid: str) -> tuple[str, ...]:
    """The players this team's person marked Untouchable (public to the league). A throwaway copy made for a search may carry them aside in ``_marks``
    (it empties ``seats`` so the solo search sees no people); everywhere else they live on the seat, which has the key only while any is marked."""

    aside = state.__dict__.get("_marks")
    if aside is not None:
        return tuple(aside.get(tid, ()))
    return tuple((state.seats.get(tid) or {}).get("untouchable") or ())


def untouchable(state: GameState, tid: str, pid: str) -> bool:
    """Is ``pid`` marked Untouchable by the person of team ``tid``? Never cut, never dropped by an AI GM, in no trade offer. Always False in a game without seats."""

    return pid in marks_of(state, tid)


def untouchable_anywhere(state: GameState, pid: str) -> str | None:
    """The team whose person marked ``pid`` Untouchable, or None."""

    aside = state.__dict__.get("_marks")
    seats = aside if aside is not None else {t: v.get("untouchable") for t, v in state.seats.items()}
    return next((t for t, marked in sorted(seats.items()) if marked and pid in marked), None)


def _unmark(state, pids) -> None:
    """A player who left a roster any way (cut, dropped, traded, retired) loses his Untouchable mark."""

    if not state.seats:
        return
    gone = {str(p) for p in pids}
    for seat in state.seats.values():
        marked = seat.get("untouchable")
        if marked and gone.intersection(marked):
            left = [p for p in marked if p not in gone]
            if left:
                seat["untouchable"] = left
            else:
                del seat["untouchable"]


def clear_seat_prefs(em: "Emitter", state: GameState, tid: str) -> bool:
    """The seat changes hands (its person left, was removed or was deleted, or a new manager takes it): the choices were the person's, so they go. True when there was any."""

    seat = state.seats.get(tid) or {}
    backups = bool(state.backups.get(tid)) and tid in state.seats
    if not (seat.get("prefs") or seat.get("untouchable") or backups):
        return False
    # ``backups`` is only said when there are some, so a league without autosub backups writes the very same event it always did.
    em.emit(state.week, "engine", "seat_prefs", tid=tid, clear=True, **({"backups": True} if backups else {}))
    return True


def no_ai_trades(state: GameState) -> set[str]:
    """The seats an AI GM covers whose person switched "AI can trade my players while I'm away" off: no AI trade involves them, on either side."""

    return {tid for tid, seat in state.seats.items() if seat.get("prefs") and not seat_pref(state, tid, "ai_trades") and ai_runs(state, tid)}


def managed_tids(snap: GameSnapshot, state: GameState) -> set[str]:
    """The teams no AI moves this week: the user's in a single-player game; in a shared league every ``human`` seat, and every seat that nobody moves
    (``untouched``). This is the one place that decides who plays a seat."""

    if state.seats:
        return {tid for tid, seat in state.seats.items() if seat["mode"] == "human" or untouched(state, tid)}
    return {snap.user_team.tid}


def best_lineup_for(state: GameState, tid: str) -> bool:
    """Does the week's best lineup start for this seat when its person set none? On unless the commissioner switched "Best lineup every week" off,
    in which case the last lineup stays. A lineup the person set for the week always wins (the caller checks ``manual_week``)."""

    return switch_on(state, "best_lineup") and seat_pref(state, tid, "best_lineup")


def _league_switch(state, snap, week, p):
    """The commissioner turned a switch off or on again (``key``, ``value``). From this event on, in the log, every decision reads the new value."""

    key = str(p["key"])
    if key == "autosub":  # the one switch whose default depends on the league: ON in a league made with autosub, OFF in one that never had it (stored only when it differs)
        if bool(p["value"]) == bool(snap.settings.autosub_v):
            state.switches.pop(key, None)
        else:
            state.switches[key] = bool(p["value"])
        return
    if p["value"]:
        state.switches.pop(key, None)
    else:
        state.switches[key] = False


def _week_advanced(state, snap, week, p):
    state.recaps[str(p["week"])] = p["recap"]
    if p.get("awards"):
        state.awards.append({"season_no": state.season_no, "week": int(p["week"]), "items": copy.deepcopy(p["awards"])})
        del state.awards[:-MAX_AWARD_WEEKS]
    state.week = int(p["next_week"])
    state.week_subs = {}  # a sub never carries into the next week: the starter is back in his spot
    state.waived = []  # the weekly run starts here: what was released before it is up for claims in it, then free
    state.claims = []
    state.offer_keys = []
    state.offers = [o for o in state.offers if int(o.get("expires_week", 0)) >= state.week]
    if state.status not in ("complete", "offseason"):
        state.status = "playoffs" if state.week > snap.settings.regular_weeks else "in_season"
    state.boundary_seq = state.seq + 1


_HANDLERS = {
    "draft_open": _room_event("on_open"), "draft_config": _room_event("on_config"), "draft_order": _room_event("on_order"), "draft_go": _room_event("on_go"),
    "draft_pause": _room_event("on_pause"), "draft_resume": _room_event("on_resume"), "draft_extra": _room_event("on_extra"), "draft_undo": _room_event("on_undo"),
    "draft_auto": _room_event("on_auto"),
    "draft_pick": _draft_pick, "draft_queue": _draft_queue, "draft_clock": _draft_clock, "draft_auto_set": _draft_auto_set, "draft_complete": _draft_complete,
    "league_rosters": _league_rosters, "league_start": _draft_complete,
    "league_midseason": _league_midseason, "midseason_start": _midseason_start,
    "lineup_set": _lineup_set, "auto_manage_set": _auto_manage_set, "autosub": _autosub, "autosub_set": _autosub_set, "backup_set": _backup_set, "waiver_claim": _waiver_claim, "waiver_cancel": _waiver_cancel,
    "waiver_result": _waiver_result, "cut": _cut, "drop": _cut, "trade": _trade,
    "trade_reject": _offer_key, "trade_counter": _offer_key, "inbox_offer": _inbox_offer,
    "inbox_response": _inbox_response, "injury": _injury, "game_day": _game_day, "week_scored": _week_scored,
    "playoff_seeded": _playoff_seeded, "season_complete": _season_complete,
    "week_advanced": _week_advanced, "advance": _advance_requested,
    "clock_shift": _clock_shift, "real_teams": _real_teams, "real_hold": real_hold, "real_recap": _real_recap, "seat_join": _seat_join, "seat_set": _seat_set, "seat_prefs": _seat_prefs, "league_switch": _league_switch, "lock_in": _lock_in,
    "slot_move": _slot_move, "block_set": _block_set, "realism_upgrade": _realism_upgrade, "posture": _posture, "rookie_draft_started": _rookie_draft_started, "rookie_pick": _rookie_pick,
    "rookie_draft_complete": _rookie_draft_complete, "season_started": _season_started, "depth_chart": _depth_chart,
}


class Emitter:
    """Builds events, applies each to ``state`` immediately (so the next decision
    sees it) and collects them for persistence."""

    def __init__(self, state: GameState, snapshot: GameSnapshot) -> None:
        self.state = state
        self.snap = snapshot
        self.events: list[dict[str, Any]] = []

    def emit(self, week: int, actor: str, etype: str, /, **payload: Any) -> dict[str, Any]:
        ev = make_event(self.state, week, actor, etype, **payload)
        apply_event(self.state, self.snap, ev)
        self.events.append(ev)
        if etype == "realism_upgrade":  # the rules changed under this emitter: what it hands out from here on is the updated game
            self.snap = self.snap.view_for(self.state)
        return ev


def fold(snapshot: GameSnapshot, events: Iterable[Mapping[str, Any]], state: GameState | None = None) -> GameState:
    """Fold ``events`` (ascending seq) onto ``state`` (a fresh one by default)."""

    state = state or GameState(snapshot)
    for ev in events:
        apply_event(state, snapshot, ev)
    return state


__all__ = ["GameState", "Emitter", "apply_event", "fold", "make_event", "managed_tids", "STATUSES"]
