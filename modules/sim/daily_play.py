"""The Daily Season flow: make the day's definition once, start a person's one attempt, record the finish once, read the boards.

No web framework in here (``daily_api`` is the routes). Every function takes a ``DailyCtx`` so tests and the service wire the same code.
Nothing returned or logged from this module contains the season seed, a user id, an email or a username.
"""

from __future__ import annotations

import logging
import secrets
import threading
import uuid
from contextlib import AbstractContextManager, nullcontext
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable, Mapping

from modules.sim import daily_core as core
from modules.sim import game_draft as draft
from modules.sim import game_funnel_events as funnel
from modules.sim import league_core
from modules.sim import league_results as rank_results
from modules.sim import usernames
from modules.sim.name_flags import load_flags
from modules.sim.daily_store import NOT_READY, DailyStore
from modules.sim.game_engine import start_from_league
from modules.sim.game_result import season_summary
from modules.sim.game_state import Emitter, GameState
from modules.sim.game_store import GameConflict
from modules.sim.game_types import GAME_ENGINE_VERSION
from modules.sim.league_store import LeagueStore, iso
from modules.sim.names import clean_name
from modules.sim.store import SimStoreError

DEFAULT_TEAM_NAME = "Your Team"  # what an attempt keeps when nobody typed a name (the screens no longer ask for one)
_log = logging.getLogger(__name__)
_LOCKS = [threading.Lock() for _ in range(64)]


def reply(reason: str = "", **extra: Any) -> dict[str, Any]:
    return {"ok": not reason, "reason": reason, **extra}


def unavailable() -> dict[str, Any]:
    return reply("sim_storage_unavailable", message=NOT_READY)


def _lock(*key: str) -> threading.Lock:
    return _LOCKS[hash(key) % len(_LOCKS)]


@dataclass
class DailyCtx:
    store: DailyStore
    pool_loader: Callable[[Any], Any]  # GameSettings -> PlayerPool (rows, bye_weeks, notes)
    compute: Callable[[], AbstractContextManager[bool]]
    now: Callable[[], datetime] = lambda: datetime.now(timezone.utc)
    on_event: Callable[..., Any] | None = None
    seed_source: Callable[[], int] = field(default=lambda: secrets.randbits(62))


# --------------------------------------------------------------- definition


def ensure_definition(ctx: DailyCtx, day_key: str) -> dict[str, Any] | None:
    """The day's one stored definition, made on first use. Two callers (threads, processes) never make two: the day key is the
    table's primary key, the loser of the insert reads the winner's row, and a definition is never rewritten. ``None`` when the
    sim's compute pool is full (try again)."""

    found = ctx.store.get_def(day_key)
    if found is not None:
        return found
    with _lock("def", day_key):
        found = ctx.store.get_def(day_key)
        if found is not None:
            return found
        with ctx.compute() as ok:
            if not ok:
                return None
            mode, tier = core.mode_for(day_key)
            pool = ctx.pool_loader(core.settings_for_day())
            built = core.build_definition(pool.rows, pool.bye_weeks, day_key, ctx.seed_source(), mode=mode, tier=tier, notes=pool.notes)
        row = {**built, "engine_version": GAME_ENGINE_VERSION, "created_at": iso(ctx.now())}
        if not ctx.store.create_def(row):
            return ctx.store.get_def(day_key)
        return row


# --------------------------------------------------------------- attempts


def _as_time(text: Any) -> datetime:
    value = datetime.fromisoformat(str(text).replace("Z", "+00:00"))
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def yield_finished_daily_result(ctx: DailyCtx, attempt: Mapping[str, Any], summary: Mapping[str, Any], finished_at: datetime) -> core.DailyResult | None:
    """THE finished daily result, exactly once: records the finish on the attempt and returns ``DailyResult(day_key, user_id, finish,
    wins, losses)`` to the one call that moved it from playing to finished, and None to every later call (a repeated advance, a second
    device, two processes). The rank row itself is written by ``settle`` (idempotent, marked last, swept later)."""

    day, uid = str(attempt["day_key"]), str(attempt["user_id"])
    finish = core.finish_of(summary)
    values = {"status": "finished", "finished_at": iso(finished_at), "finish": finish, "finish_rank": core.FINISHES[finish]["rank"],
              "wins": int(summary["wins"]), "losses": int(summary["losses"]), "ties": int(summary.get("ties") or 0),
              "points": round(summary["pf"], 2), "counts": core.counts_for(day, finished_at)}
    if not ctx.store.move_attempt(day, uid, values, only_if={"status": "playing"}):
        return None
    result = core.DailyResult(day_key=day, user_id=uid, finish=finish, wins=values["wins"], losses=values["losses"])
    minutes = max(0, int((finished_at - _as_time(attempt["started_at"])).total_seconds() // 60))
    funnel.daily_finished(ctx.on_event, uid, str(attempt["game_id"]), day, str(attempt["mode"]), finish, values["wins"], values["losses"], minutes)
    if values["counts"]:
        settle(ctx, {**attempt, **values})  # the rank row, now; if it fails the sweep and the person's next read catch it up
    return result


# --------------------------------------------------------------- the rank ledger


def settle(ctx: DailyCtx, attempt: Mapping[str, Any]) -> bool:
    """Pay a finished, counting Daily Season into the points ledger (``sim_rank_results``, kind 'daily', source_key = the day) and mark the
    attempt LAST (``ledger_at``). The row is idempotent (unique kind, source and person), so running this twice, or crashing between the
    write and the mark, can never pay twice. Late and abandoned seasons pay nothing. Never raises: missing rank tables are caught up later."""

    if attempt.get("status") != "finished" or not attempt.get("counts") or attempt.get("ledger_at"):
        return False
    try:
        rank_results.write_daily_result(LeagueStore(ctx.store.b), attempt, ctx.now())
        ctx.store.set_attempt(str(attempt["day_key"]), str(attempt["user_id"]), {"ledger_at": iso(ctx.now())})
        return True
    except Exception:  # noqa: BLE001 - a finish is never failed by the ledger; the sweep retries
        _log.warning("daily rank row not written yet", exc_info=True)
        return False


def sweep_ledger(store: DailyStore, now: datetime, *, user_id: str = "") -> dict[str, Any]:
    """Settle every finished, counting, unmarked attempt (everybody's, or one person's). Called from the league worker pass and when a
    person reads their own daily page. A database without the daily or rank tables reports ``ready: False`` and changes nothing."""

    ctx = DailyCtx(store=store, pool_loader=lambda s: None, compute=lambda: nullcontext(True), now=lambda: now)
    try:
        pending = store.unsettled(user_id)
    except SimStoreError:
        return {"ready": False, "settled": 0, "pending": 0}
    done = sum(1 for a in pending if settle(ctx, a))
    return {"ready": True, "settled": done, "pending": len(pending) - done}


def finish_hook(ctx: DailyCtx) -> Callable[..., None]:
    """For the game routes: called after an advance leaves a daily game complete. Never raises."""

    def hook(user_id: str, game_id: str, snap: Any, state: GameState) -> None:
        try:
            attempt = ctx.store.attempt_for_game(user_id, game_id)
            if attempt is not None and attempt["status"] == "playing":
                yield_finished_daily_result(ctx, attempt, season_summary(snap, state), ctx.now())
        except Exception:  # noqa: BLE001 - the advance already happened; a lazy read picks the finish up
            _log.warning("daily finish hook failed", exc_info=True)

    return hook


def _complete_create(ctx: DailyCtx, attempt: Mapping[str, Any], definition: Mapping[str, Any]) -> None:
    """Make the saved game of a claimed attempt and open week 1. Safe to run twice (a second device, a retry after a crash): the game
    id is fixed, a row or events already there are left as they are, and only one caller moves the attempt to playing."""

    day, uid, gid = str(attempt["day_key"]), str(attempt["user_id"]), str(attempt["game_id"])
    games = ctx.store.game_store()
    # Your team in your own game carries your username. The attempt keeps the plain name, so a username hidden later never lives on in a result.
    mine = usernames.lookup(LeagueStore(ctx.store.b), uid, [uid]).get(uid) if attempt["team_name"] == DEFAULT_TEAM_NAME else None
    snap = core.snapshot_for_player(definition, mine or str(attempt["team_name"]))
    seed = int(definition["seed"])
    row = games.get_game(uid, gid)
    if row is None:
        games.create_game(uid, snapshot=snap, seed=seed, status="drafting", game_id=gid)
    elif int(row.get("event_count") or 0) > 0:
        # Already opened (a second device, or a retry after the person drafted or played on): the events, week and count are theirs.
        # Opening it again would find its own events written and set the save's count and week back to the opening.
        if ctx.store.move_attempt(day, uid, {"status": "playing"}, only_if={"status": "pending"}):
            funnel.daily_started(ctx.on_event, uid, gid, day, str(attempt["mode"]))
        return
    state = GameState(snap)
    em = Emitter(state, snap)
    if definition["mode"] == "draft":
        # Draft day: the bots pick until the person's seat is on the clock, and the draft waits there (no pick clock is stamped).
        draft.run_ai_picks(draft.DraftContext(snap, state), em, seed)
    else:
        start_from_league(em, snap, state, seed)
    try:
        if em.events:
            games.commit(uid, gid, state, em.events, checkpoint_week=None if definition["mode"] == "draft" else (state.season_no - 1) * 100 + state.week).finish()
    except GameConflict:
        pass  # the other device wrote the same opening first
    if ctx.store.move_attempt(day, uid, {"status": "playing"}, only_if={"status": "pending"}):
        funnel.daily_started(ctx.on_event, uid, gid, day, str(attempt["mode"]))


def _sync(ctx: DailyCtx, attempt: dict[str, Any], definition: Mapping[str, Any] | None) -> dict[str, Any]:
    """Bring an attempt up to date with its game: finish a half-made start, notice a deleted game, pick up a finish the finish hook missed."""

    uid, day = str(attempt["user_id"]), str(attempt["day_key"])
    if attempt["status"] == "pending" and definition is not None:
        _complete_create(ctx, attempt, definition)
        return ctx.store.attempt(day, uid) or attempt
    if attempt["status"] != "playing":
        return attempt
    games = ctx.store.game_store()
    row = games.get_game(uid, str(attempt["game_id"]))
    if row is None:
        ctx.store.move_attempt(day, uid, {"status": "abandoned"}, only_if={"status": "playing"})
        return ctx.store.attempt(day, uid) or attempt
    if row.get("status") == "complete":
        snap, state = games.load_game(uid, str(attempt["game_id"]), row)
        if snap is not None and state is not None:
            yield_finished_daily_result(ctx, attempt, season_summary(snap.view_for(state), state), _as_time(row.get("updated_at") or iso(ctx.now())))
            return ctx.store.attempt(day, uid) or attempt
    return attempt


def start_daily(ctx: DailyCtx, user_id: str, team_name: str) -> dict[str, Any]:
    """Start today's season, or give back the one already started. Creating it twice (double tap, two devices, two processes) returns
    the same game; a deleted game leaves the attempt used. Raises ValueError for a refused team name (HTTP 422)."""

    day = core.day_key_for(ctx.now())
    definition = ensure_definition(ctx, day)
    if definition is None:
        return reply("sim_busy", message="The simulator is busy. Try again in a moment.")
    with _lock("attempt", day, user_id):
        attempt = ctx.store.attempt(day, user_id)
        created = False
        if attempt is None:
            name = clean_name(team_name, core.TEAM_NAME_MAX, default=DEFAULT_TEAM_NAME, field="team_name")
            row = {"day_key": day, "user_id": user_id, "game_id": str(uuid.uuid4()), "mode": definition["mode"], "status": "pending",
                   "team_name": name, "name_review": "none", "started_at": iso(ctx.now()), "finished_at": None, "finish": None,
                   "finish_rank": 0, "wins": 0, "losses": 0, "ties": 0, "points": 0, "counts": False, "ledger_at": None, "created_at": iso(ctx.now())}
            created = ctx.store.claim_attempt(row)
            attempt = row if created else ctx.store.attempt(day, user_id)
        attempt = _sync(ctx, attempt, definition)
    return {**today_view(ctx, user_id, day, definition=definition, attempt=attempt), "created": created}


# --------------------------------------------------------------- views


def scoring_view(day: str, attempt: Mapping[str, Any] | None) -> dict[str, Any]:
    """Whether this person's season is, or will be, on the day's board, and why. Always says which."""

    win = core.window(day)
    base = {"counts_hours": core.COUNT_HOURS, "counts_until": win["counts_until"]}
    if attempt is None:
        return {**base, "state": "not_started", "counts": None, "reason": "not_started",
                "message": f"Finish the season within {core.COUNT_HOURS} hours of the day's start to be ranked on its board."}
    status = attempt["status"]
    if status == "finished" and attempt["counts"]:
        return {**base, "state": "ranked", "counts": True, "reason": "counts",
                "message": "Finished in time, so this season counts on the day's board."}
    if status == "finished":
        return {**base, "state": "unranked", "counts": False, "reason": "finished_late",
                "message": f"Finished more than {core.COUNT_HOURS} hours after the day's start. Only seasons finished within {core.COUNT_HOURS} hours of the day's start are ranked."}
    if status == "abandoned":
        return {**base, "state": "unranked", "counts": False, "reason": "game_deleted",
                "message": "The game was deleted before it was finished. The day's attempt is used and cannot be restarted."}
    return {**base, "state": "open", "counts": None, "reason": "not_finished",
            "message": f"Finish within {core.COUNT_HOURS} hours of the day's start to be ranked. A later finish still counts toward your streak but is not ranked."}


def you_view(attempt: Mapping[str, Any] | None, rank: Mapping[str, Any] | None = None) -> dict[str, Any]:
    """``rank`` is what the written rank row did (``league_results.daily_rank_view``): null until the row exists."""

    if attempt is None:
        return {"status": "not_started", "game_id": None, "team_name": None, "result": None}
    result = None
    if attempt["status"] == "finished":
        finish = str(attempt["finish"])
        result = {"finish": finish, "finish_label": core.FINISHES[finish]["label"], "wins": int(attempt["wins"]), "losses": int(attempt["losses"]),
                  "ties": int(attempt.get("ties") or 0), "points": round(attempt["points"], 1), "finished_at": attempt["finished_at"],
                  "points_change": rank["points_change"] if rank else None,
                  "rank_before": rank["rank"]["before"] if rank else None, "rank_after": rank["rank"]["after"] if rank else None}
    status = {"pending": "starting"}.get(attempt["status"], attempt["status"])
    return {"status": status, "game_id": None if attempt["status"] == "abandoned" else attempt["game_id"],
            "team_name": attempt["team_name"], "started_at": attempt["started_at"], "result": result}


def _rank_of(ctx: DailyCtx, attempt: Mapping[str, Any] | None) -> dict[str, Any] | None:
    if attempt is None or attempt["status"] != "finished" or not attempt.get("counts"):
        return None
    return rank_results.daily_rank_view(LeagueStore(ctx.store.b), str(attempt["user_id"]), str(attempt["day_key"]), ctx.now())


def today_view(ctx: DailyCtx, user_id: str, day: str, *, definition: Mapping[str, Any] | None = None,
               attempt: Mapping[str, Any] | None = None, sync: bool = False) -> dict[str, Any]:
    definition = definition or ensure_definition(ctx, day)
    if definition is None:
        return reply("sim_busy", message="The simulator is busy. Try again in a moment.")
    if attempt is None:
        attempt = ctx.store.attempt(day, user_id)
    if sync and attempt is not None:
        with _lock("attempt", day, user_id):
            attempt = _sync(ctx, dict(attempt), definition)
    if sync:
        sweep_ledger(ctx.store, ctx.now(), user_id=user_id)  # a finish whose rank row was missed is paid now
        attempt = ctx.store.attempt(day, user_id) if attempt is not None else None
    theme, mode = definition["theme"], definition["mode"]
    prev_day = core.shift_day(day, -1)
    prev = ctx.store.attempt(prev_day, user_id)
    if prev is not None and sync:
        with _lock("attempt", prev_day, user_id):
            prev = _sync(ctx, dict(prev), ctx.store.get_def(prev_day))
            prev = ctx.store.attempt(prev_day, user_id)
    streak = core.streak_of(ctx.store.finished_days(user_id), day)
    return reply(
        day=core.window(day), mode={"key": mode, "label": core.MODES[mode]["label"], "blurb": core.MODES[mode]["blurb"]},
        theme={"title": theme["title"], "description": theme["description"], "tier": theme["tier"],
               **{k: theme[k] for k in ("strength", "seat") if k in theme}},  # a ready-made team has its strength, a Draft day its seat
        you=you_view(attempt, _rank_of(ctx, attempt)), scoring=scoring_view(day, attempt), streak=streak,
        # Yesterday's season, while it can still be finished and ranked (None when you did not start one).
        yesterday=None if prev is None else {"day": core.window(prev_day), "you": you_view(prev, _rank_of(ctx, prev)), "scoring": scoring_view(prev_day, prev)},
        rules={"one_attempt_per_day": True, "free": True, "finish_order": [{"key": k, "label": v["label"]} for k, v in core.FINISHES.items()],
               "tools_off": ["undo_sim", "revert_week", "realism_upgrade"]},
    )


def _decorator(ctx: DailyCtx, viewer: str) -> core.Decorate:
    """Names and public ids for the rows being shown. Names go through the shared rule (``name_flags``): hidden after reports, no longer
    allowed, or reported by this viewer reads ``Hidden name``, the same as on the ranks leaderboard and profile."""

    def decorate(rows):
        league = LeagueStore(ctx.store.b)
        flags = load_flags(league, viewer)
        try:
            profiles = league.profiles_of([str(r["user_id"]) for r in rows])
        except SimStoreError:
            profiles = {}  # rank tables not set up: the board still reads, it just cannot be reported from yet
        found = usernames.lookup(league, viewer, [str(r["user_id"]) for r in rows]) if usernames.enabled() else {}  # ONE read for the page
        out = {}
        for r in rows:
            uid = str(r["user_id"])
            name, hidden = flags.shown(viewer, uid, str(r.get("team_name") or DEFAULT_TEAM_NAME))
            out[uid] = {"name": name, "name_hidden": hidden, "public_id": (profiles.get(uid) or {}).get("public_id"),
                        **({"username": found[uid]} if uid in found else {})}
        return out

    return decorate


def board_view(ctx: DailyCtx, user_id: str, which: str, page: int) -> dict[str, Any]:
    today = core.day_key_for(ctx.now())
    day = today if which == "today" else core.shift_day(today, -1)
    win = core.window(day)
    board = core.build_board(ctx.store.board_rows(day), user_id, page, _decorator(ctx, user_id))
    mine = ctx.store.attempt(day, user_id)
    note = f"Seasons finished within {core.COUNT_HOURS} hours of the day's start are ranked, so this board can still change until it closes."
    return reply(day=win, which=which, closes_at=win["counts_until"], note=note, report_reasons=list(league_core.REPORT_REASONS),
                 scoring=scoring_view(day, mine) if mine is not None else None, **board)


def report_attempt(store: DailyStore, day_key: str, user_id: str, reporter_id: str, reason: str, now: datetime) -> dict[str, Any]:
    """File one report on the team name of a finished, counting Daily Season. The reporter stops seeing that name at once;
    ``REPORTS_TO_HIDE`` different people hide it for everyone until a founder looks (``league_moderation``)."""

    if reason not in league_core.REPORT_REASONS:
        raise ValueError("Pick a reason.")
    target = store.attempt(day_key, user_id)
    if target is None or target["status"] != "finished" or not target.get("counts") or user_id == reporter_id:
        return reply("not_reportable")  # your own name is yours
    added = store.add_report({"day_key": day_key, "user_id": user_id, "reporter_id": reporter_id, "reason": reason,
                              "team_name": str(target["team_name"]), "created_at": iso(now)})
    if target.get("name_review") == "none" and len(store.reports(day_key=day_key, user_id=user_id)) >= league_core.REPORTS_TO_HIDE:
        store.set_attempt(day_key, user_id, {"name_review": "hidden"})
    return reply(already_reported=not added)


def report_name(ctx: DailyCtx, reporter_id: str, day_key: str, public_id: str, reason: str) -> dict[str, Any]:
    """Report another person's team name on a daily board, by the opaque public id the board gave. Anybody who can see the board can
    report a name on it. Raises ValueError for a bad reason, day or id (HTTP 422)."""

    if reason not in league_core.REPORT_REASONS:
        raise ValueError("Pick a reason.")
    if not core.valid_day_key(day_key) or not rank_results.PUBLIC_ID.fullmatch(public_id or ""):
        raise ValueError("Unknown name.")
    profile = LeagueStore(ctx.store.b).profile_by_public(public_id)
    if profile is None:
        return reply("not_reportable")
    return report_attempt(ctx.store, day_key, str(profile["user_id"]), reporter_id, reason, ctx.now())


def moderation_rows(store: DailyStore) -> list[dict[str, Any]]:
    """Reported daily names for the founders' command line: one row per (day, person), the ones nobody has decided on first."""

    from collections import Counter

    found = store.reports()
    league = LeagueStore(store.b)
    out = []
    for (day, uid), count in Counter((str(r["day_key"]), str(r["user_id"])) for r in found).items():
        mine = [r for r in found if (str(r["day_key"]), str(r["user_id"])) == (day, uid)]
        attempt = store.attempt(day, uid)
        profile = league.profile_of(uid)
        out.append({"league": f"daily:{day}", "team": (profile or {}).get("public_id", "-"), "name": mine[0]["team_name"], "reports": count,
                    "status": str((attempt or {}).get("name_review") or "left"), "reasons": sorted({str(r["reason"]) for r in mine}),
                    "first": min(str(r["created_at"]) for r in mine)})
    return out


def decide_name(store: DailyStore, day_key: str, public_id: str, review: str) -> bool:
    """A founder's decision on a daily name (``hidden`` or ``ok``). False when no such finished attempt."""

    profile = LeagueStore(store.b).profile_by_public(public_id) if rank_results.PUBLIC_ID.fullmatch(public_id or "") else None
    if profile is None or store.attempt(day_key, str(profile["user_id"])) is None:
        return False
    store.set_attempt(day_key, str(profile["user_id"]), {"name_review": review})
    return True


def streak_view(ctx: DailyCtx, user_id: str) -> dict[str, Any]:
    return core.streak_of(ctx.store.finished_days(user_id), core.day_key_for(ctx.now()))


def metrics(store: DailyStore, first_day: str, last_day: str, today: str) -> dict[str, dict[str, Any]]:
    """Admin only (a shell on the server, no route): per mode starts, finishes, finish rate, median minutes and next-day return rate,
    each rate with the number of people it is over. See ``daily_core.metrics_by_mode``."""

    return core.metrics_by_mode(store.attempts_between(first_day, last_day), today)


__all__ = ["DailyCtx", "board_view", "report_attempt", "report_name", "settle", "sweep_ledger", "ensure_definition", "finish_hook", "metrics", "reply", "start_daily", "streak_view",
           "today_view", "unavailable", "yield_finished_daily_result"]
