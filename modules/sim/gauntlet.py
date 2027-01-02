"""The Gauntlet: one giant free tournament per rank season (rules: gauntlet_rules.py; tables: docs/supabase_sim_gauntlet.sql).

No second league engine. Every pool is a shared league (league_core) with ``variant='gauntlet'`` and ``ranked=False``: the same automatic draft,
the same nightly tick, the lineup that sets itself when a person is away. A pool never counts for ranks, ranked history or the leaderboard
(nothing finalises a league that is not ranked), never shows in the ranked or friend lists, and its own playoff bracket is never read. Its
engine weeks 15, 16 and 17 are the three knockout nights: a surviving team plays with its own pool roster, and the points its lineup scored
that night are its score.

Who does what:

* the worker (``run_pass``, called from the shared-league pass when SIM_GAUNTLET_ENABLED is on): opens a season's Gauntlet, counts sign-ups, draws
  the pools, and applies each cut once EVERY pool has played the night;
* a pool's own tick (``after_tick``, from ``league_core._bookkeep``): writes that pool's night rows before the pool's league row moves on, so a
  pool that has played a night has always written it, and a re-run writes the same rows (unique keys);
* ``tick_gate``: a pool does not play knockout night N+1 until the cut of night N exists, and a pool with no team left stops.

Every step is idempotent and ordered so a pass killed anywhere resumes to the same result: the cut row (unique per Gauntlet and night) is the
commit point, the Gauntlet row's ``cut_done`` is written last.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any, Mapping

from modules.sim import gauntlet_rules as rules
from modules.sim import league_ranks as ranks
from modules.sim.game_engine import standing_rows
from modules.sim.game_state import GameState
from modules.sim.game_types import GameSnapshot, new_game_flags
from modules.sim.gauntlet_store import GauntletStore, chunks
from modules.sim.league_store import EPOCH, LEAGUES, LeagueStore, iso, parse_time
from modules.sim.names import clean_name
from modules.sim.store import CONFLICT, SimStoreError

enabled = rules.enabled
NOT_READY = "The Gauntlet is not available yet."


def say(reason: str = "", **extra: Any) -> dict[str, Any]:
    return {"ok": not reason, "reason": reason, **extra}


# ------------------------------------------------------------------ the pools


def pool_row(g: Mapping[str, Any], pool_no: int, now: datetime) -> dict[str, Any]:
    starts = parse_time(g["starts_at"])
    return {"id": rules.pool_league_id(str(g["id"]), pool_no), "slot_key": rules.slot_key(str(g["id"]), pool_no), "name": f"Gauntlet pool {pool_no}",
            "variant": "gauntlet", "ranked": False, "status": "open", "cadence_hours": 24, "teams": rules.POOL_SIZE, "season_days": 17,
            "opens_at": g["opens_at"], "starts_at": g["starts_at"], "next_due_at": iso(starts + timedelta(minutes=rules.start_due_offset_minutes(pool_no))),
            "locked_until": EPOCH, "tick_no": 0, "current_week": 0, "seed": rules.pool_seed(int(g["seed"]), pool_no), "created_at": iso(now),
            "settings": new_game_flags(shared=True)}  # the same rules as a new Ranked or Friends league


def ensure_gauntlet(gs: GauntletStore, now: datetime) -> dict[str, Any] | None:
    """Open this rank season's Gauntlet when it does not exist yet (unique per season, so two runners make one). Nothing opens before the first
    rank season or once the season's sign-up would already be over."""

    if now.date() < ranks.ANCHOR:
        return None
    season = ranks.season_of(now)
    cal = rules.calendar(season)
    if now >= cal["closes_at"] or gs.by_season(season) is not None:
        return None
    import secrets
    import uuid

    row = {"id": str(uuid.uuid4()), "season": season, "name": rules.NAME, "status": "open", "opens_at": iso(cal["opens_at"]), "closes_at": iso(cal["closes_at"]),
           "starts_at": iso(cal["starts_at"]), "seed": secrets.randbits(62), "min_entrants": rules.MIN_ENTRANTS, "entered_n": 0, "counted_at": None,
           "pools_n": None, "teams_n": None, "steps": None, "counts": [], "drawn_at": None, "cut_done": -1, "champion": None, "finished_at": None,
           "created_at": iso(now)}
    return row if gs.create(row) else None


def refresh_count(gs: GauntletStore, g: Mapping[str, Any], now: datetime) -> int:
    n = len(gs.entrants(str(g["id"])))
    if n != int(g.get("entered_n") or 0):
        gs.set(str(g["id"]), {"entered_n": n, "counted_at": iso(now)}, where={"status": "open"})
    return n


def _insert_leagues(store: LeagueStore, rows: list[dict[str, Any]]) -> None:
    for part in chunks(rows, 100):
        ok, err = store.b.insert_many(LEAGUES, part)
        if ok:
            continue
        if err != CONFLICT:
            raise SimStoreError(err)
        for row in part:  # some exist already (a draw that stopped halfway): one by one
            store.create_league(row)


def _insert_members(store: LeagueStore, rows: list[dict[str, Any]]) -> None:
    for part in chunks(rows, 200):
        ok, err = store.b.insert_many("sim_league_members", part)
        if ok:
            continue
        if err != CONFLICT:
            raise SimStoreError(err)
        for row in part:
            store.add_member(row)


def draw(gs: GauntletStore, g: Mapping[str, Any], now: datetime) -> str:
    """Sign-up is over: put the Gauntlet off when too few people entered, otherwise deal the people into pools and make the pool leagues. Idempotent:
    the plan is a fixed function of the entrants and the seed, every id is fixed, and each row is written only when it is missing."""

    gid = str(g["id"])
    store = gs.leagues
    entrants = gs.entrants(gid)
    n = len(entrants)
    if n < int(g["min_entrants"]):
        gs.set(gid, {"status": "put_off", "entered_n": n, "counted_at": iso(now), "finished_at": iso(now)}, where={"status": "open"})
        return "put_off"
    seed = int(g["seed"])
    by_user = {str(e["user_id"]): e for e in entrants}
    plan = rules.plan_pools(sorted(by_user), seed)
    pools = rules.pools_for(n)
    cal_close = parse_time(g["closes_at"])
    league_ids = [rules.pool_league_id(gid, p) for p in range(1, pools + 1)]
    have = {str(r["id"]) for part in chunks(league_ids, 25) for r in store.by_ids(part)}
    _insert_leagues(store, [pool_row(g, p, now) for p in range(1, pools + 1) if rules.pool_league_id(gid, p) not in have])
    seated = {(lid, str(m["user_id"])) for lid, members in store.members_of(league_ids).items() for m in members}
    missing = []
    for item in plan:
        lid = rules.pool_league_id(gid, item["pool_no"])
        if (lid, item["user_id"]) in seated:
            continue
        missing.append({"league_id": lid, "user_id": item["user_id"], "team_name": by_user[item["user_id"]]["team_name"], "tid": None, "status": "active",
                        "draft_queue": [], "name_review": "none", "joined_at": iso(cal_close + timedelta(seconds=item["seat"]))})
    _insert_members(store, missing)
    steps = rules.ladder_steps(pools)
    gs.set(gid, {"status": "playing", "pools_n": pools, "teams_n": pools * rules.POOL_SIZE, "entered_n": n, "counted_at": iso(now), "steps": steps,
                 "drawn_at": iso(now)}, where={"status": "open"})
    return "drawn"


# ----------------------------------------------------------------- pool hooks


def after_tick(store: LeagueStore, league: Mapping[str, Any], snap: GameSnapshot, state: GameState, tick_no: int) -> None:
    """A pool has just played night ``tick_no``. Night 14 records the pool's final table; knockout nights record each surviving team's score. Runs
    before the pool's league row moves on, so a re-run (a crash, a reconciled tick) just finds its rows already there."""

    parsed = rules.parse_slot(league.get("slot_key"))
    if parsed is None or not rules.POOL_NIGHTS <= tick_no <= rules.LAST_NIGHT:
        return
    gid, pool_no = parsed
    gs = GauntletStore(store)
    if tick_no == rules.POOL_NIGHTS:
        rows = [{"gauntlet_id": gid, "night": 0, "pool_no": pool_no, "tid": r["team_id"], "name": r["name"], "score": r["pf"], "pf": r["pf"], "wins": r["wins"],
                 "losses": r["losses"], "ties": r["ties"], "pool_rank": r["rank"]} for r in standing_rows(snap, state)]
    else:
        night = tick_no - rules.POOL_NIGHTS
        prev = gs.cut(gid, night - 1)
        if prev is None:
            return  # the gate never lets a pool play before the previous cut exists
        rows = [{"gauntlet_id": gid, "night": night, "pool_no": pool_no, "tid": str(e[1]), "name": snap.team(str(e[1])).name,
                 "score": rules.team_score(state.lineups[str(e[1])], state.points, tick_no), "pf": e[4], "wins": None, "losses": None, "ties": None,
                 "pool_rank": e[3]} for e in prev["order"][:int(prev["keep"])] if int(e[0]) == pool_no]
    gs.add_scores(rows)


def tick_gate(store: LeagueStore, league: Mapping[str, Any]) -> str:
    """May this pool play its next night? ``go``; ``wait`` (the cut it needs does not exist yet); ``done`` (no team of this pool is left)."""

    parsed = rules.parse_slot(league.get("slot_key"))
    tick = int(league.get("tick_no") or 0)
    if parsed is None or tick < rules.POOL_NIGHTS:
        return "go"
    gid, pool_no = parsed
    cut = GauntletStore(store).cut(gid, tick - rules.POOL_NIGHTS)
    if cut is None:
        return "wait"
    return "go" if any(int(e[0]) == pool_no for e in cut["order"][:int(cut["keep"])]) else "done"


def finish_pool(store: LeagueStore, league_id: str) -> None:
    store.set_league(league_id, {"status": "complete", "next_due_at": None, "locked_until": EPOCH})


# ------------------------------------------------------------------- the cut


def alive_pools(gs: GauntletStore, g: Mapping[str, Any], night: int) -> list[int] | None:
    if night == 0:
        return list(range(1, int(g["pools_n"]) + 1))
    prev = gs.cut(str(g["id"]), night - 1)
    if prev is None:
        return None
    return sorted({int(e[0]) for e in prev["order"][:int(prev["keep"])]})


def _held(gs: GauntletStore, gid: str, pool_nos: list[int]) -> set[tuple[int, str]]:
    ids = {rules.pool_league_id(gid, p): p for p in pool_nos}
    return {(ids[lid], tid) for (lid, tid) in gs.people_by_team(list(ids))}


def build_cut(gs: GauntletStore, g: Mapping[str, Any], night: int) -> dict[str, Any] | None:
    """The cut of ``night`` as a row, or None while a pool has not written its night. A pure function of the stored rows: any runner builds the same row."""

    gid, seed, steps = str(g["id"]), int(g["seed"]), list(g["steps"])
    pools = alive_pools(gs, g, night)
    if pools is None:
        return None
    if night == 0:
        rows = gs.scores(gid, 0, pools=pools, per_pool=rules.ADVANCE_PER_POOL, pool_rank=f"lte.{rules.ADVANCE_PER_POOL}")
        entries = [[int(r["pool_no"]), str(r["tid"]), r["pf"], int(r["pool_rank"]), r["pf"], str(r["name"])] for r in rows]
        if len(entries) != steps[0] or len({e[0] for e in entries}) != len(pools):
            return None
        order = sorted(entries, key=lambda e: rules.pool_order_key(seed, e))
        keep, field_in = len(order), int(g["teams_n"])
        held = _held(gs, gid, pools)
        people_in = len(held)
    else:
        prev = gs.cut(gid, night - 1)
        field = {(int(e[0]), str(e[1])) for e in prev["order"][:int(prev["keep"])]}
        rows = gs.scores(gid, night, pools=pools, per_pool=rules.ADVANCE_PER_POOL)
        entries = [[int(r["pool_no"]), str(r["tid"]), r["score"], int(r["pool_rank"]), r["pf"], str(r["name"])] for r in rows]
        if {(e[0], e[1]) for e in entries} != field:
            return None
        order = rules.rank_field(seed, night, entries)
        keep, field_in = steps[night], len(order)
        held = _held(gs, gid, pools)
        people_in = sum(1 for e in order if (e[0], e[1]) in held)
    people_keep = sum(1 for e in order[:keep] if (e[0], e[1]) in held)
    return {"gauntlet_id": gid, "night": night, "field_in": field_in, "keep": keep, "people_in": people_in, "ai_in": field_in - people_in,
            "people_keep": people_keep, "ai_keep": keep - people_keep,
            "cut_score": order[keep - 1][2] if night else None, "first_out_score": order[keep][2] if night and len(order) > keep else None,
            "order": order, "created_at": None}


def _result_row(g: Mapping[str, Any], member: Mapping[str, Any], finish: str, place: int, of_n: int, pool_no: int, pool_rank: int | None,
                cut: Mapping[str, Any], now: datetime, record: Mapping[str, Any] | None = None) -> dict[str, Any]:
    rec = record or {}
    return {"gauntlet_id": g["id"], "user_id": member["user_id"], "season": int(g["season"]), "finish": finish, "label": rules.finish_label(finish, g["steps"]),
            "place": place, "of_n": of_n, "pool_no": pool_no, "pool_rank": pool_rank, "team_name": member["team_name"], "wins": rec.get("wins"),
            "losses": rec.get("losses"), "ties": rec.get("ties"), "people_entered": int(g["entered_n"]), "teams_total": int(g["teams_n"]),
            "people_in_field": int(cut["people_in"]), "ai_in_field": int(cut["ai_in"]), "claimed_at": None, "created_at": iso(now)}


def apply_cut(gs: GauntletStore, g: Mapping[str, Any], cut: Mapping[str, Any], now: datetime) -> None:
    """Everything that follows from a stored cut, each step idempotent, the Gauntlet's own ``cut_done`` last."""

    gid, night = str(g["id"]), int(cut["night"])
    order, keep = cut["order"], int(cut["keep"])
    before = alive_pools(gs, g, night) or []
    kept_pools = sorted({int(e[0]) for e in order[:keep]})
    lid = lambda p: rules.pool_league_id(gid, p)  # noqa: E731
    finish = rules.finish_after(night)
    results: list[dict[str, Any]] = []
    if night == 0:
        out_rows = gs.scores(gid, 0, pools=before, per_pool=rules.POOL_SIZE - rules.ADVANCE_PER_POOL, pool_rank=f"gt.{rules.ADVANCE_PER_POOL}")
        people = gs.people_by_team([lid(p) for p in before])
        for r in out_rows:
            m = people.get((lid(int(r["pool_no"])), str(r["tid"])))
            if m is not None:
                results.append(_result_row(g, m, finish, int(r["pool_rank"]), rules.POOL_SIZE, int(r["pool_no"]), int(r["pool_rank"]), cut, now, r))
    else:
        people = gs.people_by_team([lid(p) for p in before])
        for i, e in enumerate(order):
            m = people.get((lid(int(e[0])), str(e[1])))
            if m is None or (i < keep and night < rules.KNOCKOUT_NIGHTS):
                continue
            results.append(_result_row(g, m, "champion" if i == 0 and night == rules.KNOCKOUT_NIGHTS else finish, i + 1, len(order), int(e[0]), int(e[3]), cut, now))
    gs.add_results(results)
    for pool_no in before:
        if pool_no not in kept_pools:
            finish_pool(gs.leagues, lid(pool_no))
    counts = [c for c in (g.get("counts") or []) if int(c["night"]) != night] + [
        {"night": night, "field_in": int(cut["field_in"]), "keep": keep, "people_in": int(cut["people_in"]), "ai_in": int(cut["ai_in"]),
         "people_keep": int(cut["people_keep"]), "ai_keep": int(cut["ai_keep"]), "cut_score": cut.get("cut_score")}]
    values: dict[str, Any] = {"cut_done": night, "counts": sorted(counts, key=lambda c: int(c["night"]))}
    if night == rules.KNOCKOUT_NIGHTS:
        champ = order[0]
        values.update({"status": "complete", "finished_at": iso(now), "champion": {"pool_no": int(champ[0]), "tid": str(champ[1]), "name": champ[5], "score": champ[2]}})
    gs.set(gid, values, where={"cut_done": f"lt.{night}"})


def run_cut(gs: GauntletStore, g: Mapping[str, Any], now: datetime) -> str:
    """Make the next cut when every pool still in has played the night. Returns ``early``, ``waiting`` or ``cut``."""

    gid, night = str(g["id"]), int(g["cut_done"]) + 1
    if night > rules.KNOCKOUT_NIGHTS:
        return "done"
    if now < rules.cut_night_at(parse_time(g["starts_at"]), night):
        return "early"
    cut = gs.cut(gid, night)
    if cut is None:
        pools = alive_pools(gs, g, night)
        if pools is None:
            return "waiting"
        ids = [rules.pool_league_id(gid, p) for p in pools]
        rows = [r for part in chunks(ids, 25) for r in gs.leagues.by_ids(part)]
        if len(rows) != len(ids) or any(int(r["tick_no"]) < rules.POOL_NIGHTS + night for r in rows):
            return "waiting"  # a pool has not played the night yet: nobody is cut until every pool has
        built = build_cut(gs, g, night)
        if built is None:
            return "waiting"
        built["created_at"] = iso(now)
        gs.add_cut(built)
        cut = gs.cut(gid, night)  # the stored one is the truth, whoever wrote it
        if cut is None:
            return "waiting"
    apply_cut(gs, g, cut, now)
    return "cut"


def run_pass(store: LeagueStore, now: datetime) -> dict[str, Any]:
    """One worker step for The Gauntlet. A missing table answers ``available: False`` and changes nothing; a problem in one Gauntlet never stops
    another, and none of it can stop a ranked league."""

    gs = GauntletStore(store)
    out: dict[str, Any] = {"available": True, "opened": None, "drawn": [], "cuts": [], "errors": []}
    try:
        made = ensure_gauntlet(gs, now)
        if made:
            out["opened"] = made["id"]
        for g in gs.running():
            gid = str(g["id"])
            try:
                if g["status"] == "open":
                    if now >= parse_time(g["closes_at"]):
                        out["drawn"].append({"gauntlet": gid, "result": draw(gs, g, now)})
                    else:
                        refresh_count(gs, g, now)
                elif g["status"] == "playing":
                    result = run_cut(gs, g, now)
                    if result in ("cut", "waiting"):
                        out["cuts"].append({"gauntlet": gid, "night": int(g["cut_done"]) + 1, "result": result})
            except SimStoreError:
                raise
            except Exception as exc:  # noqa: BLE001 - the next pass retries; one Gauntlet never stops another
                out["errors"].append({"gauntlet": gid, "error": type(exc).__name__})
    except SimStoreError:
        return {"available": False, "opened": None, "drawn": [], "cuts": [], "errors": []}
    return out


# ----------------------------------------------------------- results, once


def yield_finished_result(store: LeagueStore, user_id: str, now: datetime) -> dict[str, Any] | None:
    """A finished Gauntlet result, exactly once: the row goes from unread to read for the ONE call that moves it and every later call (a repeat, a
    second device, two processes) gets None. The same shape as ``daily_play.yield_finished_daily_result``. Badges will build on this."""

    gs = GauntletStore(store)
    for row in sorted((r for r in gs.results_of(user_id, 100) if not r.get("claimed_at")), key=lambda r: int(r["season"])):
        got = gs.claim_result(str(row["gauntlet_id"]), user_id, iso(now))
        if got is not None:
            return got
    return None


def sign_name(value: object) -> str:
    return clean_name(value, rules.TEAM_NAME_MAX, default="Your Team", field="team_name")
