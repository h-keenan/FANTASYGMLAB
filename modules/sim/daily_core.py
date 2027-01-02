"""The Daily Season: the rules and the pure parts (the calendar, the mode table, building one day's definition, the board).

Once a day everybody gets the SAME already drafted team, schedule, bot teams and rules, and plays one season to the end.
Nothing here touches storage or the network; ``daily_store`` holds the tables and ``daily_play`` the create/finish flow.

Decided shape (see docs/fantasy-sim-api.md, "Daily Season"):

* One day is one UTC calendar day (``00:00:00Z`` to the next ``00:00:00Z``), the same for everyone. ``day_key`` is ``YYYY-MM-DD``.
* A person starts each day's season once. A season finished within ``COUNT_HOURS`` (48) of the day's start counts on that day's
  board; one finished later still finishes (and still counts toward the streak) but is not ranked.
* The day's mode comes from ``ROTATION`` (a small table) and is written into the day's definition, so editing the table later
  never changes a day that exists. Modes now: ``takeover`` (a ready-made team) and ``rescue`` (a weak ready-made team).
  ``draft`` (Draft day: everybody drafts from the same pool, in the same seat, against the same bots, then plays the season with the
  team they drafted) shows up about once a week, from ``DRAFT_FIRST_DAY`` on, on a different weekday each week (``is_draft_day``).
* The season seed lives only in the stored definition and the game rows (service role tables). No response and no log has it.
"""

from __future__ import annotations

import dataclasses
import hashlib
import statistics
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable, Iterable, Mapping, Sequence

from modules.sim import game_draft as draft
from modules.sim.game_eval import Evaluator
from modules.sim.game_scoring import default_model
from modules.sim.game_setup import build_snapshot
from modules.sim.game_state import Emitter, GameState
from modules.sim.game_types import START_LEAGUE, GameSettings, GameSnapshot, new_game_flags
from modules.sim.league_store import iso

ENV_FLAG = "SIM_DAILY_ENABLED"
TEAMS = 12
COUNT_HOURS = 48  # a season must finish within this long of the day's start to count on that day's board
TEAM_NAME_MAX = 40
BOARD_TOP = 100  # the board shows this many places, in pages
PAGE_SIZE = 25
BOARD_SCAN = 1000  # rows read to place people (the storage service returns at most this many in one answer)

# Finish tiers, best first. ``rank`` orders the board; ``label`` is what people read.
FINISHES = {
    "champion": {"rank": 5, "label": "Champion"},
    "final": {"rank": 4, "label": "Lost the final"},
    "semifinal": {"rank": 3, "label": "Semifinal"},
    "playoffs": {"rank": 2, "label": "Made the playoffs"},
    "missed": {"rank": 1, "label": "Missed the playoffs"},
}

MODES = {
    "takeover": {"label": "Takeover", "blurb": "Take over a ready-made team and play one full season."},
    "rescue": {"label": "Rescue", "blurb": "A weak ready-made team. Turn it around and see how far it goes."},
    "draft": {"label": "Draft day", "blurb": "Draft from the same pool as everyone else, then play one full season with your team."},
}

# One small table: week of a 4 week cycle x weekday (Monday first). S = strong takeover, A = average takeover, R = rescue.
# Each weekday carries a rescue once or never across the cycle, and the 7 rescue days fall on 7 different weekdays.
ROTATION = (
    "ASRASRA",
    "RASRASS",
    "SRASAAR",
    "ASAARSS",
)
_TIERS = {"S": ("takeover", "strong"), "A": ("takeover", "average"), "R": ("rescue", "weak")}
CYCLE_EPOCH = date(2026, 1, 5)  # a Monday: weekday 0 of cycle week 0

# Draft day: one day in each week from this day on (a Wednesday, so no day before it, built or not, ever changes). The weekday moves
# on by three each week, so it is a different weekday every week, all seven come round in seven weeks, and two draft days are never
# less than three days apart (three or ten).
DRAFT_FIRST_DAY = date(2027, 1, 6)
DRAFT_WEEKDAY_STEP = 3

TITLES = {
    "strong": ("Loaded Roster", "Top of the Board", "Contender's Keys"),
    "average": ("Middle of the Pack", "Fair Fight", "Even Ground"),
    "weak": ("Rescue Mission", "Fixer Upper", "Last Place Rebuild"),
}
DRAFT_TITLES = ("Draft Day", "Same Board, Your Picks", "Build It Yourself")
CALLS = {"strong": "Do not waste it.", "average": "Every move counts.", "weak": "Make something of it."}


# ------------------------------------------------------------------ calendar


def daily_enabled(environ: Mapping[str, str] | None = None) -> bool:
    import os

    value = (environ if environ is not None else os.environ).get(ENV_FLAG, "")
    return str(value).strip().lower() in {"1", "true", "yes", "on"}


def day_key_for(now: datetime) -> str:
    return now.astimezone(timezone.utc).strftime("%Y-%m-%d")


def day_start(day_key: str) -> datetime:
    return datetime.strptime(day_key, "%Y-%m-%d").replace(tzinfo=timezone.utc)


def valid_day_key(text: str) -> bool:
    try:
        return day_start(text).strftime("%Y-%m-%d") == text
    except ValueError:
        return False


def shift_day(day_key: str, days: int) -> str:
    return day_key_for(day_start(day_key) + timedelta(days=days))


def window(day_key: str) -> dict[str, str]:
    """When the day opens and closes for starting, and until when a finish still counts on its board."""

    start = day_start(day_key)
    return {"day_key": day_key, "opens_at": iso(start), "next_opens_at": iso(start + timedelta(days=1)),
            "counts_until": iso(start + timedelta(hours=COUNT_HOURS))}


def counts_for(day_key: str, finished_at: datetime) -> bool:
    return finished_at < day_start(day_key) + timedelta(hours=COUNT_HOURS)


def is_draft_day(day: date) -> bool:
    """True for the one draft day of each week, from ``DRAFT_FIRST_DAY`` on. Never true before it."""

    if day < DRAFT_FIRST_DAY:
        return False
    monday = DRAFT_FIRST_DAY - timedelta(days=DRAFT_FIRST_DAY.weekday())
    week, weekday = divmod((day - monday).days, 7)
    return weekday == (DRAFT_FIRST_DAY.weekday() + DRAFT_WEEKDAY_STEP * week) % 7


def mode_for(day_key: str) -> tuple[str, str]:
    """(mode, tier) the table gives this day. Only used when a day's definition is first made: afterwards the stored one rules."""

    if is_draft_day(day_start(day_key).date()):
        return "draft", "draft"
    days = (day_start(day_key).date() - CYCLE_EPOCH).days
    letter = ROTATION[(days // 7) % len(ROTATION)][days % 7]
    return _TIERS[letter]


def _pick(day_key: str, label: str, n: int) -> int:
    return int.from_bytes(hashlib.sha256(f"{day_key}:{label}".encode()).digest()[:4], "big") % n


def _ordinal(n: int) -> str:
    return f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


# ------------------------------------------------------------------ definition


def settings_for_day(user_slot: int = 1) -> GameSettings:
    """A new day plays by the newest shared rules. They are frozen in the day's stored definition, so a day already made never changes."""

    return GameSettings.parse({"teams": TEAMS, "user_slot": user_slot, "auto_lineup": True, **new_game_flags(shared=True)})


def seat_for(day_key: str) -> int:
    """The draft seat (1 = first pick) of a Draft day: the same for everybody that day."""

    return 1 + _pick(day_key, "seat", TEAMS)


def _draft_everyone(snap: GameSnapshot, seed: int) -> GameState:
    """The existing bot draft, run once for all 12 teams (the user's slot included: its picks use the same rules as any bot)."""

    state = GameState(snap)
    em = Emitter(state, snap)
    ctx = draft.DraftContext(snap, state)
    while state.pick_index < ctx.total:
        n = state.pick_index
        tid = ctx.order[n]
        em.emit(0, tid, "draft_pick", n=n, round=n // snap.settings.teams + 1, team=tid, pid=draft.choose_pick(ctx, tid, n, seed), auto=False)
    return state


def _strengths(snap: GameSnapshot, state: GameState) -> dict[str, float]:
    ev = Evaluator(snap, state)
    return {tid: ev.lineup_projection(ev.best_lineup(state.rosters[tid], 1)[0], 1) for tid in snap.tids}


def _take_team(snap: GameSnapshot, state: GameState, day_key: str, tier: str) -> tuple[GameSnapshot, dict[str, Any]]:
    """Make one of the drafted teams "yours": strong = one of the top two by projected weekly points, average = one of the middle
    two, weak = one of the bottom two. The team that held the "you" seat swaps its personality and name with it, so every bot
    keeps a real manager."""

    points = _strengths(snap, state)
    order = sorted(points, key=lambda t: (-points[t], t))
    n = len(order)
    slot = {"strong": _pick(day_key, tier, 2), "average": n // 2 - 1 + _pick(day_key, tier, 2), "weak": n - 1 - _pick(day_key, tier, 2)}[tier]
    target_tid = order[slot]
    mean = statistics.fmean(points.values())
    seat = snap.user_team
    teams = []
    for t in snap.teams:
        if t.tid == target_tid and t.tid != seat.tid:
            t = dataclasses.replace(t, is_user=True, persona_id="you", horizon=seat.horizon, pos_bias=dict(seat.pos_bias), name="Your Team", owner="You")
        elif t.tid == seat.tid and target_tid != seat.tid:
            other = snap.team(target_tid)
            t = dataclasses.replace(t, is_user=False, persona_id=other.persona_id, horizon=other.horizon, pos_bias=dict(other.pos_bias),
                                    name=other.name, owner=other.owner)
        teams.append(t)
    settings = dataclasses.replace(snap.settings, user_slot=int(target_tid), rounds=0, start=START_LEAGUE)
    rosters = {t: tuple(state.rosters[t]) for t in snap.tids}
    final = dataclasses.replace(snap, teams=tuple(teams), settings=settings, start_rosters=rosters)
    diff = points[target_tid] - mean
    return final, {"rank": slot + 1, "teams": n, "points_per_week": round(points[target_tid], 1), "league_average": round(mean, 1),
                   "points_vs_average": round(diff, 1)}


def _theme(day_key: str, mode: str, tier: str, info: Mapping[str, Any]) -> dict[str, Any]:
    """The day's title and plain sentence. A ready-made team carries its ``strength``; a Draft day carries its ``seat`` instead."""

    if mode == "draft":
        return {"title": DRAFT_TITLES[_pick(day_key, "title", len(DRAFT_TITLES))], "description": MODES[mode]["blurb"], "tier": tier,
                "mode": mode, "mode_label": MODES[mode]["label"], "seat": dict(info)}
    titles = TITLES[tier]
    diff = info["points_vs_average"]
    gap = "right at the average" if abs(diff) < 0.5 else f"{int(abs(diff) + 0.5):d} points a week {'above' if diff > 0 else 'below'} the average"
    text = f"Your team starts {_ordinal(info['rank'])} of {info['teams']} on projected points, {gap}. {CALLS[tier]}"
    return {"title": titles[_pick(day_key, "title", len(titles))], "description": text, "tier": tier, "mode": mode,
            "mode_label": MODES[mode]["label"], "strength": dict(info)}


def _shape_ready_made(snap: GameSnapshot, seed: int, day_key: str, tier: str) -> tuple[GameSnapshot, dict[str, Any]]:
    return _take_team(snap, _draft_everyone(snap, seed), day_key, tier)


def _shape_draft(snap: GameSnapshot, seed: int, day_key: str, tier: str) -> tuple[GameSnapshot, dict[str, Any]]:
    """Nobody is drafted for: the pool, the seat and the bots are the day's, and the person drafts their own team in the game.
    Returns the seat (``pick`` of ``teams``, ``rounds`` of picks)."""

    return snap, {"pick": snap.settings.user_slot, "teams": snap.settings.teams, "rounds": snap.settings.rounds}


# mode -> how the day's league becomes this day's game. A ready-made mode drafts all 12 teams here and hands one over; Draft day keeps
# the draft for the player.
_SHAPERS: dict[str, Callable[..., tuple[GameSnapshot, dict[str, Any]]]] = {"takeover": _shape_ready_made, "rescue": _shape_ready_made, "draft": _shape_draft}


def build_definition(rows: Iterable[Mapping[str, Any]], bye_weeks: Mapping[str, int], day_key: str, seed: int, *,
                     mode: str, tier: str, notes: Iterable[str] = ()) -> dict[str, Any]:
    """One day's definition row (without storage bookkeeping): the frozen game snapshot (players, every roster, your seat, schedule,
    byes, rules), the theme, the mode and the SECRET seed. Pure: same inputs, same definition."""

    if mode not in _SHAPERS:
        raise ValueError("Unknown daily mode.")
    settings = settings_for_day(seat_for(day_key) if mode == "draft" else 1)
    base = build_snapshot(list(rows), bye_weeks, settings, seed, user_team_name="Your Team", scoring_model=default_model().model_id, notes=notes)
    snap, info = _SHAPERS[mode](base, seed, day_key, tier)
    return {"day_key": day_key, "mode": mode, "tier": tier, "theme": _theme(day_key, mode, tier, info), "snapshot": snap.to_dict(),
            "seed": int(seed), "user_tid": snap.user_team.tid}


def snapshot_for_player(definition: Mapping[str, Any], team_name: str) -> GameSnapshot:
    """The day's snapshot with the player's team name on their own team. Nothing else differs between people."""

    snap = GameSnapshot.from_dict(definition["snapshot"])
    name = team_name[:TEAM_NAME_MAX] or "Your Team"
    return dataclasses.replace(snap, teams=tuple(dataclasses.replace(t, name=name) if t.is_user else t for t in snap.teams))


# ------------------------------------------------------------------ results


def finish_of(summary: Mapping[str, Any]) -> str:
    """How far the season went: champion, final, semifinal, playoffs or missed (``season_summary`` of the finished game)."""

    label = str(summary.get("playoff_result") or "missed")
    if label == "champion":
        return "champion"
    if label == "runner_up":
        return "final"
    if label == "semifinal":
        return "semifinal"
    return "playoffs" if summary.get("made_playoffs") else "missed"


@dataclass(frozen=True)
class DailyResult:
    """What the points ledger will read, once per finished daily season. No team name, no game id."""

    day_key: str
    user_id: str
    finish: str
    wins: int
    losses: int


def board_key(row: Mapping[str, Any]) -> tuple[int, int, float]:
    """Best first: how far you got, then wins, then points scored. Equal keys share a place."""

    return (int(row["finish_rank"]), int(row["wins"]), round(row["points"], 2))


def rank_rows(rows: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """The people who counted that day, in board order with their place (ties share a place: 1, 1, 3). Equal rows keep the order they
    finished in, so a page never shuffles between two reads."""

    ordered = sorted(rows, key=lambda r: (tuple(-v for v in board_key(r)), str(r["finished_at"]), str(r["started_at"])))
    out: list[dict[str, Any]] = []
    for i, r in enumerate(ordered):
        same = out and board_key(out[-1]["row"]) == board_key(r)
        out.append({"place": out[-1]["place"] if same else i + 1, "row": r})
    return out


def public_name(row: Mapping[str, Any]) -> str:
    """The name a board row shows when nothing else is known: the one the player picked unless it was hidden after reports."""

    return "Hidden name" if row.get("name_review") == "hidden" else str(row.get("team_name") or "Your Team")


Decorate = Callable[[Sequence[Mapping[str, Any]]], Mapping[str, Mapping[str, Any]]]


def _plain_info(rows: Sequence[Mapping[str, Any]]) -> dict[str, dict[str, Any]]:
    return {str(r["user_id"]): {"name": public_name(r), "name_hidden": r.get("name_review") == "hidden", "public_id": None} for r in rows}


def board_row(placed: Mapping[str, Any], viewer: str, info: Mapping[str, Any]) -> dict[str, Any]:
    r = placed["row"]
    return {"place": placed["place"], "public_id": info["public_id"], "name": info["name"], "name_hidden": bool(info["name_hidden"]),
            "finish": r["finish"], "finish_label": FINISHES[r["finish"]]["label"],
            "wins": int(r["wins"]), "losses": int(r["losses"]), "ties": int(r.get("ties") or 0), "points": round(r["points"], 1),
            "is_you": str(r["user_id"]) == viewer, **({"username": info["username"]} if info.get("username") else {})}


def build_board(rows: Sequence[Mapping[str, Any]], viewer: str, page: int, decorate: Decorate = _plain_info) -> dict[str, Any]:
    """Top 100 in pages of 25, plus the viewer's own row and place wherever they are. People only (bots are not on it).
    ``decorate`` supplies, for the rows being shown, each person's shown name, whether it was hidden, and their opaque public id."""

    placed = rank_rows(rows)
    shown = [p for p in placed if p["place"] <= BOARD_TOP][:BOARD_TOP]
    pages = max(1, -(-len(shown) // PAGE_SIZE))
    page = min(max(1, page), pages)
    chunk = shown[(page - 1) * PAGE_SIZE: page * PAGE_SIZE]
    mine = next((p for p in placed if str(p["row"]["user_id"]) == viewer), None)
    info = decorate([p["row"] for p in chunk] + ([mine["row"]] if mine and mine not in chunk else []))
    return {"rows": [board_row(p, viewer, info[str(p["row"]["user_id"])]) for p in chunk], "page": page, "pages": pages,
            "page_size": PAGE_SIZE, "total": len(placed), "top": BOARD_TOP,
            "you": board_row(mine, viewer, info[viewer]) if mine else None}


def streak_of(finished_days: Iterable[str], today: str) -> dict[str, Any]:
    """Consecutive days with a FINISHED Daily Season, ending today (or yesterday while today's is still open). Display only."""

    days = set(finished_days)
    cursor = today if today in days else shift_day(today, -1)
    run = 0
    while cursor in days:
        run += 1
        cursor = shift_day(cursor, -1)
    return {"days": run, "finished_today": today in days}


# ------------------------------------------------------------------ admin metrics


def metrics_by_mode(attempts: Sequence[Mapping[str, Any]], today: str) -> dict[str, dict[str, Any]]:
    """Per mode: starts, finishes, finish rate, median minutes from start to finish and next-day return rate, each rate beside the
    number of people it is over. Read-only; run from a shell on the server, never a public route.

    ``attempts`` are rows of ``sim_daily_attempts`` (day_key, user_id, mode, status, started_at, finished_at). The return rate counts a
    person who started on day D as returning when they also started D+1, over the people whose D+1 has already begun (``today``)."""

    started = {(str(a["day_key"]), str(a["user_id"])) for a in attempts}
    out: dict[str, dict[str, Any]] = {}
    for mode in sorted({str(a["mode"]) for a in attempts}):
        mine = [a for a in attempts if str(a["mode"]) == mode]
        done = [a for a in mine if a["status"] == "finished" and a.get("finished_at")]
        minutes = [(datetime.strptime(a["finished_at"], "%Y-%m-%dT%H:%M:%SZ") - datetime.strptime(a["started_at"], "%Y-%m-%dT%H:%M:%SZ")).total_seconds() / 60.0
                   for a in done]
        eligible = [a for a in mine if shift_day(str(a["day_key"]), 1) <= today]
        back = [a for a in eligible if (shift_day(str(a["day_key"]), 1), str(a["user_id"])) in started]
        out[mode] = {
            "starts": len(mine), "finishes": len(done),
            "finish_rate": round(len(done) / len(mine), 3) if mine else None, "finish_rate_n": len(mine),
            "median_minutes": round(statistics.median(minutes), 1) if minutes else None, "median_minutes_n": len(minutes),
            "next_day_return_rate": round(len(back) / len(eligible), 3) if eligible else None, "next_day_return_n": len(eligible),
        }
    return out


__all__ = [
    "ENV_FLAG", "COUNT_HOURS", "FINISHES", "MODES", "ROTATION", "DRAFT_FIRST_DAY", "DailyResult", "build_board", "build_definition", "counts_for", "daily_enabled",
    "day_key_for", "day_start", "finish_of", "is_draft_day", "metrics_by_mode", "mode_for", "seat_for", "public_name", "rank_rows", "shift_day", "snapshot_for_player",
    "streak_of", "valid_day_key", "window",
]
