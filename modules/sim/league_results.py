"""Results and ranks of finished ranked leagues: finalising a league, and the reads behind the rank, leaderboard and profile routes.

Finalising writes one result row per person (``sim_rank_results``, unique per source and person) and makes sure each of them has an
opaque public id. It can be run any number of times, by any number of workers, in any order, and stopped anywhere: it only ever adds
the rows that are missing, and the league is marked done (``results_at``) last. Points are never kept as a running total: every rank
is folded from the rows (``league_ranks.fold_user``), so a retry cannot count a league twice.

Result rows carry a ``kind`` ('league' or 'daily') and a ``source_key`` so another source of points can sit in the same table later.
Totals are folded over every kind; the profile's league counts, titles, best finish, best grade and league badges read ``kind='league'``.
"""

from __future__ import annotations

import re
import secrets
from collections import defaultdict
from datetime import datetime
from typing import Any, Mapping, Sequence

from modules.sim import league_core as core
from modules.sim import league_ranks as ranks
from modules.sim import card_styles
from modules.sim import league_twists
from modules.sim.game_engine import standing_rows
from modules.sim.game_state import GameState, apply_event
from modules.sim.league_store import LeagueStore, iso, parse_time
from modules.sim.daily_store import DailyStore
from modules.sim import usernames
from modules.sim.name_flags import load_flags
from modules.sim.store import SimStoreError

KIND_LEAGUE = "league"
KIND_DAILY = "daily"
PUBLIC_ID = re.compile(r"[A-Za-z0-9_-]{8,32}")
DRAFT_EVENTS = ("draft_complete", "league_start", "midseason_start")
LEADERBOARD_MAX = 100
PAGE_MAX = 50
BADGE_LABELS = {"champion": "Champion", "best_draft": "Best draft", "first_league": "First league"}
FINISH_ORDER = ("champion", "runner_up", "semifinal", "playoffs", "missed")


# ------------------------------------------------------------ finalising


def _replay(snap, events: Sequence[Mapping[str, Any]]) -> tuple[GameState, int, dict[str, int]]:
    """Fold the log once, counting for each seat how many nights an AI GM ran it (the mode right after each lock-in)."""

    state = GameState(snap)
    nights, ai = 0, defaultdict(int)
    for ev in events:
        apply_event(state, snap, ev)
        if ev["type"] == "lock_in":
            nights += 1
            for tid, seat in state.seats.items():
                if seat["mode"] == "autopilot":
                    ai[tid] += 1
    return state, nights, dict(ai)


def _draft_ranks(events: Sequence[Mapping[str, Any]]) -> dict[str, int]:
    """Each team's draft rank (1 is best; equal projections share the better rank) from the recap the league wrote when the draft ended."""

    recap = next((e["payload"]["recap"] for e in events if e["type"] in DRAFT_EVENTS), None)
    if not recap:
        raise SimStoreError("draft recap is missing")
    teams = recap["teams"]
    score = {str(t["team_id"]): t["starter_projection"] for t in teams}
    return {tid: 1 + sum(1 for other in score.values() if other > mine) for tid, mine in score.items()}


def _trades_by(events: Sequence[Mapping[str, Any]], tid: str) -> int:
    return sum(1 for e in events if e["type"] == "trade" and str(e["actor"]) == tid)


def _finished_at(store: LeagueStore, league: Mapping[str, Any], now: datetime) -> str:
    ticks = store.ticks(str(league["id"]))
    return str(ticks[-1]["ran_at"]) if ticks else iso(now)


def _result_row(league: Mapping[str, Any], member: Mapping[str, Any], standing: Mapping[str, Any], label: str, draft_rank: int, teams: int,
                trades: int, nights: int, ai_nights: int, finished_at: str) -> dict[str, Any]:
    pts = ranks.league_points(standing["wins"], standing["losses"], label, draft_rank, teams, ai_nights=ai_nights, nights=nights)
    grade = ranks.season_grade(wins=standing["wins"], losses=standing["losses"], ties=standing["ties"], standing_rank=standing["rank"],
                               playoff_result=label, draft_rank=draft_rank, teams=teams, trades=trades, autopilot=pts["autopilot"])
    return {
        "kind": KIND_LEAGUE, "source_key": str(league["id"]), "user_id": str(member["user_id"]), "tid": str(member["tid"]),
        "team_name": str(member["team_name"]), "league_name": str(league["name"]), "joined_at": str(member["joined_at"]),
        "season": ranks.season_of(parse_time(league["opens_at"])), "finished_at": finished_at,
        "wins": standing["wins"], "losses": standing["losses"], "ties": standing["ties"], "playoff_result": label,
        "draft_rank": draft_rank, "trades": trades, "nights": nights, "ai_nights": ai_nights, "autopilot": pts["autopilot"],
        "record_pts": pts["record"], "playoff_pts": pts["playoffs"], "draft_pts": pts["draft"], "points": pts["total"],
        "letter": grade["letter"], "grade": grade,
    }


def ensure_profile(store: LeagueStore, user_id: str, now: datetime) -> dict[str, Any]:
    """The person's opaque public id, created once. A lost race or a clash of ids simply reads back (or draws again)."""

    for _ in range(5):
        found = store.profile_of(user_id)
        if found is not None:
            return found
        store.add_profile({"user_id": user_id, "public_id": secrets.token_urlsafe(9), "created_at": iso(now)})
    raise SimStoreError("could not make a public id")


def finalize_league(store: LeagueStore, league: Mapping[str, Any], now: datetime) -> str:
    """Write the results of a finished ranked league. Returns ``done``, or ``skipped`` when it is not a finished ranked league."""

    lid = str(league["id"])
    if not league.get("ranked") or league.get("status") != "complete":
        return "skipped"
    snap = core.get_snapshot(store, lid)
    events = store.load_events(lid, 0)
    state, nights, ai = _replay(snap, events)
    if state.status != "complete":
        return "skipped"
    people = [m for m in store.members([lid])[lid] if m.get("tid") and str(m["tid"]) in state.seats]
    draft = _draft_ranks(events)
    standings = {r["team_id"]: r for r in standing_rows(snap, state)}
    labels = (state.playoff or {}).get("results", {})
    finished = _finished_at(store, league, now)
    teams = len(snap.tids)
    for m in people:
        ensure_profile(store, str(m["user_id"]), now)
    have = {str(r["user_id"]) for r in store.results_for(KIND_LEAGUE, lid)}
    rows = []
    for m in people:
        tid = str(m["tid"])
        if str(m["user_id"]) not in have:
            rows.append(_result_row(league, m, standings[tid], str(labels.get(tid, "missed")), draft[tid], teams,
                                    _trades_by(events, tid), nights, ai.get(tid, 0), finished))
    if rows and not store.add_results(rows):  # somebody wrote some of them first: add what is still missing, one by one
        have = {str(r["user_id"]) for r in store.results_for(KIND_LEAGUE, lid)}
        for row in rows:
            if row["user_id"] not in have:
                store.add_result(row)
    store.set_league(lid, {"results_at": iso(now)})
    return "done"


def finalize_pass(store: LeagueStore, now: datetime) -> dict[str, Any]:
    """Finalise every finished ranked league that has no results yet (this also backfills leagues that finished before ranks existed).
    One league failing never stops the others. A database without the rank tables is reported, not raised, so the leagues keep ticking."""

    out: dict[str, Any] = {"finalized": [], "errors": [], "ready": True}
    try:
        pending = store.unfinalised()
    except SimStoreError:
        out["ready"] = False
        return out
    for league in pending:
        lid = str(league["id"])
        try:
            if finalize_league(store, league, now) == "done":
                out["finalized"].append(lid)
        except SimStoreError as exc:
            if "not set up" in str(exc) or "not available" in str(exc):
                out["ready"] = False
                return out
            out["errors"].append({"league": lid, "error": type(exc).__name__})
        except Exception as exc:  # noqa: BLE001 - the next pass retries it, the other leagues go on
            out["errors"].append({"league": lid, "error": type(exc).__name__})
    return out


# ------------------------------------------------------------------ reads


def _date(stamp: Any) -> str:
    return str(stamp)[:10]


def _season_info(season: int | None, *, closed: bool, counted: int) -> dict[str, Any] | None:
    if season is None:
        return None
    start, end = ranks.season_window(season)
    return {"number": season + 1, "starts_on": start.isoformat(), "ends_on": end.isoformat(), "closed": closed,
            "leagues_in_season": ranks.SEASON_LEAGUES, "leagues_counted": counted}


class Board:
    """Everybody's folded points, built from the result rows (one read of the table, no stored totals to drift)."""

    def __init__(self, store: LeagueStore, now: datetime) -> None:
        self.store = store
        self.calendar = ranks.season_of(core.week_start(now))
        self.active = {ranks.season_of(parse_time(r["opens_at"])) for r in store.active_ranked()}
        rows = store.all_results()
        self.by_user: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for r in rows:
            self.by_user[str(r["user_id"])].append(r)
        self.fold = {u: ranks.fold_user(rs, self.calendar, self.active) for u, rs in self.by_user.items()}
        # The season whose results are arriving now. League results decide it, exactly as before daily results existed: a Daily Season
        # pays into the season of its day, and those rows arrive while the previous season's leagues are still playing, so letting
        # them move "this season" would flip it weeks early. With no league result at all (a new game, daily only) the daily rows decide.
        league_seasons = [int(r["season"]) for r in rows if r["kind"] == KIND_LEAGUE]
        every = [s for f in self.fold.values() for s in f["seasons"]]
        self.live = max(league_seasons) if league_seasons else (max(every) if every else None)

    def closed(self, season: int) -> bool:
        return season < self.calendar and season not in self.active

    def leagues(self, user_id: str) -> list[dict[str, Any]]:
        return [r for r in self.by_user.get(user_id, []) if r["kind"] == KIND_LEAGUE]

    def dailies(self, user_id: str) -> list[dict[str, Any]]:
        return [r for r in self.by_user.get(user_id, []) if r["kind"] == KIND_DAILY]

    def titles(self, user_id: str) -> int:
        return sum(1 for r in self.leagues(user_id) if r["playoff_result"] == "champion")

    def daily_titles(self, user_id: str) -> int:
        return sum(1 for r in self.dailies(user_id) if r["playoff_result"] == "champion")

    def season_entries(self) -> list[dict[str, Any]]:
        out = []
        if self.live is None:
            return out
        for u, f in self.fold.items():
            end = f["seasons"].get(self.live)
            if end is None:
                continue
            moved = end["moved_row"]
            out.append({"user_id": u, "points": end["points"], "titles": self.titles(u), "reached": ranks.row_key(moved)})
        return self._sorted(out)

    def all_time_entries(self) -> list[dict[str, Any]]:
        out = [{"user_id": u, "points": f["peak"], "titles": self.titles(u), "reached": ranks.row_key(f["peak_row"])}
               for u, f in self.fold.items() if f["peak_row"] is not None]
        return self._sorted(out)

    @staticmethod
    def _sorted(entries: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Higher points, then more titles, then who reached it first (then the account, only so the order is always the same)."""

        entries.sort(key=lambda e: (-e["points"], -e["titles"], e["reached"][1:], e["user_id"]))
        for i, e in enumerate(entries, start=1):
            e["place"] = i
        return entries


def _latest_row(board: Board, user_id: str) -> dict[str, Any] | None:
    """The person's most recent result of any kind: its name is the one other people read."""

    rows = board.by_user.get(user_id, [])
    return max(rows, key=ranks.row_key) if rows else None


def _names(store: LeagueStore, board: Board, viewer: str, user_ids: Sequence[str]) -> dict[str, tuple[str, bool]]:
    flags = load_flags(store, viewer)  # the one shared rule (name_flags): leagues and daily boards read the same way
    out = {}
    for u in user_ids:
        row = _latest_row(board, u)
        out[u] = flags.shown(viewer, u, str(row["team_name"] or "")) if row is not None else (ranks.HIDDEN_NAME, True)
    return out


def _result_view(entry: Mapping[str, Any]) -> dict[str, Any]:
    """One finished league as its person sees it: grade, the three point parts, and the rank before and after."""

    row = entry["row"]
    before, after = ranks.rank_of(entry["before"]), ranks.rank_of(entry["after"])
    delta = after["points"] - before["points"]
    return {
        "grade": {"letter": row["letter"], "rows": [{k: r[k] for k in ("key", "label", "letter", "text")} for r in (row.get("grade") or {}).get("rows", [])]},
        "points": {"record": int(row["record_pts"]), "playoffs": int(row["playoff_pts"]), "draft": int(row["draft_pts"]),
                   "total": int(row["points"]), "autopilot": bool(row["autopilot"]),
                   "reason": ranks.AUTOPILOT_REASON if row["autopilot"] else ""},
        "rank": {"before": before, "after": after, "points_change": delta,
                 "moved": "up" if after["label"] != before["label"] and delta > 0 else "down" if after["label"] != before["label"] else "same"},
        "finish": str(row["playoff_result"]), "record": {"wins": int(row["wins"]), "losses": int(row["losses"]), "ties": int(row["ties"])},
    }


def league_result(store: LeagueStore, league: Mapping[str, Any], user_id: str) -> dict[str, Any] | None:
    """The viewer's result for a finished ranked league: None when it does not count, ``{"ready": False}`` until it is written."""

    if not league.get("ranked") or league.get("status") != "complete":
        return None
    lid = str(league["id"])
    if not any(str(r["user_id"]) == user_id for r in store.results_for(KIND_LEAGUE, lid)):
        return {"ready": False}
    fold = ranks.fold_user(store.results_of(user_id), 0, set())  # before and after come from this person's own rows alone
    entry = next(e for e in fold["rows"] if e["row"]["kind"] == KIND_LEAGUE and str(e["row"]["source_key"]) == lid)
    return {"ready": True, **_result_view(entry)}


def daily_row(attempt: Mapping[str, Any], season: int) -> dict[str, Any]:
    """The rank row for one Daily Season that counted: a playoff part by how far it got, nothing else."""

    pts = ranks.daily_points(str(attempt["finish"]))
    return {
        "kind": KIND_DAILY, "source_key": str(attempt["day_key"]), "user_id": str(attempt["user_id"]), "tid": None,
        "team_name": str(attempt["team_name"]), "league_name": None, "joined_at": None, "season": season,
        "finished_at": str(attempt["finished_at"]), "wins": int(attempt["wins"]), "losses": int(attempt["losses"]),
        "ties": int(attempt.get("ties") or 0), "playoff_result": str(attempt["finish"]), "draft_rank": None, "trades": 0, "nights": 0,
        "ai_nights": 0, "autopilot": False, "record_pts": 0, "playoff_pts": pts, "draft_pts": 0, "points": pts, "letter": None, "grade": None,
    }


def write_daily_result(store: LeagueStore, attempt: Mapping[str, Any], now: datetime) -> bool:
    """Write (idempotently) the rank row and the public id of a finished, counting Daily Season. True when the row exists afterwards."""

    from datetime import date

    ensure_profile(store, str(attempt["user_id"]), now)
    season = ranks.season_of(date.fromisoformat(str(attempt["day_key"])))
    store.add_result(daily_row(attempt, season))  # False on a repeat: the row is already there, which is what we want
    return True


def daily_rank_view(store: LeagueStore, user_id: str, day_key: str, now: datetime) -> dict[str, Any] | None:
    """What a written daily result did to this person's rank: ``points_change`` and the rank before and after (folded from the rows, so it
    is always consistent with the totals). None until the row is written or while the rank tables are missing."""

    try:
        if not any(str(r["user_id"]) == user_id for r in store.results_for(KIND_DAILY, day_key)):
            return None
        entry = next(e for e in Board(store, now).fold[user_id]["rows"] if e["row"]["kind"] == KIND_DAILY and str(e["row"]["source_key"]) == day_key)
    except (SimStoreError, KeyError, StopIteration):
        return None
    return _daily_entry_view(entry)


def _daily_entry_view(entry: Mapping[str, Any]) -> dict[str, Any]:
    before, after = ranks.rank_of(entry["before"]), ranks.rank_of(entry["after"])
    return {"day_key": str(entry["row"]["source_key"]), "finish": str(entry["row"]["playoff_result"]),
            "points_change": after["points"] - before["points"], "rank": {"before": before, "after": after}}


def _entry_view(board: Board, e: Mapping[str, Any], names: Mapping[str, tuple[str, bool]], profiles: Mapping[str, Mapping[str, Any]],
                viewer: str) -> dict[str, Any]:
    u = e["user_id"]
    name, hidden = names[u]
    return {"place": e["place"], "public_id": profiles[u]["public_id"], "team_name": name, "name_hidden": hidden,
            "rank": ranks.rank_of(e["points"]), "points": e["points"], "titles": e["titles"], "is_you": u == viewer}


def my_rank(store: LeagueStore, user_id: str, now: datetime) -> dict[str, Any]:
    board = Board(store, now)
    fold = board.fold.get(user_id)
    season_places = {e["user_id"]: e["place"] for e in board.season_entries()}
    all_places = {e["user_id"]: e["place"] for e in board.all_time_entries()}
    profile = store.profile_of(user_id)
    live = board.live if board.live is not None else board.calendar
    counted = len({str(r["source_key"]) for r in board.leagues(user_id) if r["season"] == live})
    info = _season_info(live, closed=board.closed(live), counted=counted)
    base = {"ladder": ranks.ladder(), "season": info, "public_id": profile["public_id"] if profile else None}
    if league_twists.enabled():  # the rule change of the season leagues are opening in now, and the next one's, announced ahead
        base["twists"] = league_twists.season_block(board.calendar)
    if fold is None:
        return {**base, "has_rank": False, "rank": ranks.rank_of(0), "points": 0, "peak": None, "leagues_finished": 0, "titles": 0,
                "daily_finished": 0, "daily_titles": 0, "place": {"season": None, "all_time": None}, "last_result": None, "last_daily": None}
    last_league = max((e for e in fold["rows"] if e["row"]["kind"] == KIND_LEAGUE), key=lambda e: ranks.row_key(e["row"]), default=None)
    last_daily = max((e for e in fold["rows"] if e["row"]["kind"] == KIND_DAILY), key=lambda e: ranks.row_key(e["row"]), default=None)
    return {**base, "has_rank": True, "rank": ranks.rank_of(fold["points"]), "points": fold["points"],
            "peak": {**ranks.rank_of(fold["peak"]), "date": _date(fold["peak_row"]["finished_at"])},
            "leagues_finished": len(board.leagues(user_id)), "titles": board.titles(user_id),
            "daily_finished": len(board.dailies(user_id)), "daily_titles": board.daily_titles(user_id),
            "place": {"season": season_places.get(user_id), "all_time": all_places.get(user_id)},
            "last_result": _result_view(last_league) if last_league else None,
            "last_daily": _daily_entry_view(last_daily) if last_daily else None}


def leaderboard(store: LeagueStore, user_id: str, scope: str, page: int, page_size: int, now: datetime) -> dict[str, Any]:
    """The top 100 (people only) a page at a time, plus the caller's own row and place wherever it is."""

    if scope not in ("season", "all_time"):
        raise ValueError("scope must be season or all_time.")
    board = Board(store, now)
    entries = board.season_entries() if scope == "season" else board.all_time_entries()
    page_size = max(1, min(PAGE_MAX, page_size))
    top = entries[:LEADERBOARD_MAX]
    pages = max(1, -(-len(top) // page_size))
    page = max(1, min(pages, page))
    chunk = top[(page - 1) * page_size: page * page_size]
    mine = next((e for e in entries if e["user_id"] == user_id), None)
    wanted = [e["user_id"] for e in chunk] + ([mine["user_id"]] if mine and mine not in chunk else [])
    profiles = store.profiles_of(wanted)
    names = _names(store, board, user_id, wanted)
    shown = [e for e in chunk if e["user_id"] in profiles]
    you = _entry_view(board, mine, names, profiles, user_id) if mine and mine["user_id"] in profiles else None
    live = board.live
    cards = _cards(store, board, [e["user_id"] for e in shown] + ([mine["user_id"]] if you else []))  # {} with the flag off or the table missing
    out = {"scope": scope, "season": _season_info(live, closed=board.closed(live), counted=0) if live is not None and scope == "season" else None,
            "page": page, "page_size": page_size, "pages": pages, "total": len(top), "ranked_people": len(entries),
            "entries": [_entry_view(board, e, names, profiles, user_id) for e in shown], "you": you}
    if cards:  # one batched read for the whole page, only with SIM_CARD_STYLES_ENABLED
        for entry, uid in zip([*out["entries"], *([you] if you else [])], [e["user_id"] for e in shown] + ([mine["user_id"]] if you else [])):
            entry["card"] = cards.get(uid)
    if usernames.enabled():  # one read for the whole page; without it (flag off, or the read fails) the answer is exactly as it was
        found = usernames.lookup(store, user_id, wanted)
        usernames.stamp(found, [*((e["user_id"], v) for e, v in zip(shown, out["entries"])), *(((mine["user_id"], you),) if you else ())])
    return out


def _cards(store: LeagueStore, board: Board, user_ids: Sequence[str]) -> dict[str, dict[str, str]]:
    """Card styles for a page of people at once; empty when the flag is off, the table is missing or the read failed (the page keeps working)."""

    if not card_styles.enabled():
        return {}
    try:
        return card_styles.cards_for(store, board, user_ids)
    except SimStoreError:
        return {}


def _source_name(row: Mapping[str, Any]) -> str:
    return str(row["league_name"]) if row.get("league_name") else "Daily Season"


def _badges(board: Board, user_id: str) -> list[dict[str, Any]]:
    """Earned badges, rebuilt from the rows every time, so each occurrence exists exactly once. Newest first."""

    fold = board.fold[user_id]
    out: list[dict[str, Any]] = []
    league_rows = sorted(board.leagues(user_id), key=ranks.row_key)
    for i, r in enumerate(league_rows):
        base = {"date": _date(r["finished_at"]), "league": str(r["league_name"])}
        if i == 0:
            out.append({"kind": "first_league", "label": BADGE_LABELS["first_league"], **base})
        if r["playoff_result"] == "champion":
            out.append({"kind": "champion", "label": BADGE_LABELS["champion"], **base})
        if int(r["draft_rank"]) == 1:
            out.append({"kind": "best_draft", "label": BADGE_LABELS["best_draft"], **base})
    peak = ranks.rank_of(fold["peak"])
    if fold["peak"] >= ranks.STEP_POINTS and fold["peak_row"] is not None:
        r = fold["peak_row"]
        out.append({"kind": "top_rank", "label": f"Top rank: {peak['label']}", "rank": peak["label"], "date": _date(r["finished_at"]), "league": _source_name(r)})
    for season, end in sorted(fold["seasons"].items()):
        if board.closed(season):
            r = end["row"]
            final = ranks.rank_of(end["points"])
            out.append({"kind": "season_end", "label": f"Season {season + 1} finish: {final['label']}", "rank": final["label"], "season": season + 1,
                        "date": _date(r["finished_at"]), "league": _source_name(r)})
    out.sort(key=lambda b: (b["date"], b["kind"]), reverse=True)
    return out


def _finish_label(label: str) -> str:
    return ranks.PLAYOFF_LABELS.get(label, "Made the playoffs" if str(label).startswith("lost_round") else "Missed the playoffs")


def _finish_rank(label: str) -> int:
    key = label if label in FINISH_ORDER else "playoffs" if str(label).startswith("lost_round") else "missed"
    return FINISH_ORDER.index(key)


def public_profile(store: LeagueStore, viewer: str, public_id: str, now: datetime) -> dict[str, Any] | None:
    """The public page of one person, found by the opaque id (never an account id, email, username or handle). None when unknown."""

    if not PUBLIC_ID.fullmatch(public_id or ""):
        return None
    profile = store.profile_by_public(public_id)
    if profile is None:
        return None
    user_id = str(profile["user_id"])
    board = Board(store, now)
    fold = board.fold.get(user_id)
    rows = board.leagues(user_id)
    dailies = board.dailies(user_id)
    if fold is None or not (rows or dailies):
        return None
    name, hidden = _names(store, board, viewer, [user_id])[user_id]
    best = min(rows, key=lambda r: _finish_rank(str(r["playoff_result"]))) if rows else None
    grade = None
    for r in rows:
        grade = ranks.better_letter(grade, r.get("letter"))
    report = None
    if user_id != viewer:
        latest = _latest_row(board, user_id)
        already = (user_id, str(latest["team_name"])) in load_flags(store, viewer).reported if latest else False
        report = {"already_reported": already}
    badges = _badges(board, user_id)
    card = None
    if card_styles.enabled():  # the Gauntlet title badge and the card style, both from stored results; a missing table only hides them
        try:
            champs = card_styles.gauntlet_champions(store, [user_id]).get(user_id, [])
            badges = sorted([*badges, *card_styles.gauntlet_badges(champs)], key=lambda b: (b["date"], b["kind"]), reverse=True)
            card = card_styles.cards_for(store, board, [user_id])[user_id]
        except SimStoreError:
            card = None
    out = {
        "public_id": public_id, "team_name": name, "name_hidden": hidden, "is_you": user_id == viewer,
        "member_since": min(str(r["joined_at"] or r["finished_at"]) for r in [*rows, *dailies])[:7], "leagues_finished": len(rows),
        "titles": board.titles(user_id), "daily_finished": len(dailies), "daily_titles": board.daily_titles(user_id),
        "best_finish": {"result": str(best["playoff_result"]), "label": _finish_label(str(best["playoff_result"]))} if best else None,
        "best_grade": grade, "rank": ranks.rank_of(fold["points"]),
        "peak_rank": ranks.rank_of(fold["peak"]), "badges": badges,
        "report": report,
    }
    if card is not None:
        out["card"] = card
    if usernames.enabled():
        usernames.stamp(usernames.lookup(store, viewer, [user_id]), [(user_id, out)])
    return out


def report_profile_name(store: LeagueStore, viewer: str, public_id: str, reason: str, now: datetime) -> dict[str, Any]:
    """Report the team name on a public page. Anybody who can see the name can report it: the report lands on the result that name comes
    from (the person's latest league or Daily Season), in the same list and with the same rules as a report made there."""

    profile = store.profile_by_public(public_id) if PUBLIC_ID.fullmatch(public_id or "") else None
    rows = store.results_of(str(profile["user_id"])) if profile else []
    if not rows:
        return core.reply("profile_not_found")
    latest = max(rows, key=ranks.row_key)
    if latest["kind"] == KIND_DAILY:
        from modules.sim import daily_play  # late: daily_play reads the ranks through this module

        return daily_play.report_attempt(DailyStore(store.b), str(latest["source_key"]), str(latest["user_id"]), viewer, reason, now)
    return core.report_name(store, str(latest["source_key"]), viewer, str(latest["tid"]), reason, now, members_only=False)