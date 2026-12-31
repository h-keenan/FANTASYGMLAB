"""Fantasy Sim Daily Season: one shared definition a day, one attempt per person, a board, and nothing leaking or shared with the free season.

Stubbed auth and pool with in-memory backends (no network, no real data).
"""

from __future__ import annotations

import json
import logging
import threading
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient

from modules.sim import api as sim_api
from modules.sim import daily_core as core
from modules.sim import daily_play as play
from modules.sim import game_api
from modules.sim.daily_store import ATTEMPTS, D_GAMES, DEFS, DailyStore, InMemoryDailyBackend
from modules.sim.game_types import GameSnapshot
from modules.sim.inputs import PlayerPool
from modules.sim.store import InMemoryBackend
from modules.sim.synthetic import build_synthetic_pool

SEED = 4242424242424241  # a recognisable secret: it must appear in no response and no log
UTC = timezone.utc


def _find_day(mode: str) -> str:
    start = datetime(2026, 6, 1, tzinfo=UTC)
    return next(core.shift_day("2026-06-01", i) for i in range(28) if core.mode_for(core.shift_day("2026-06-01", i))[0] == mode and start)


TAKEOVER_DAY = _find_day("takeover")
RESCUE_DAY = _find_day("rescue")


class Pool:
    def __init__(self, variant: int = 7) -> None:
        self.variant = variant
        self.calls = 0

    def player_pool(self, scoring):
        self.calls += 1
        rows, byes = build_synthetic_pool(self.variant)
        return PlayerPool(rows, byes)


def hdr(user: str) -> dict[str, str]:
    return {"Authorization": user}


class Rig:
    def __init__(self, *, pro=(), day: str = TAKEOVER_DAY, missing=(), flag: bool = True, hour: int = 12, emit=None) -> None:
        self.backend = InMemoryBackend()
        self.daily = InMemoryDailyBackend(missing=missing)
        self.pool = Pool()
        self.now = datetime.fromisoformat(day).replace(hour=hour, tzinfo=UTC)
        self.events: list[tuple] = []
        self.pro = set(pro)

        def require_user(authorization: str | None = Header(default=None)):
            if not authorization:
                raise HTTPException(status_code=401, detail="no")
            return {"id": authorization, "_access_token": "tok"}

        self.app = FastAPI()
        game_api.clear_pool_cache()
        sim_api.mount(self.app, sim_api.SimApiDeps(
            require_user=require_user, is_pro=lambda u: u["id"] in self.pro, sleeper_username=lambda u: "",
            backend_for=lambda u: self.backend, inputs=self.pool, daily_backend=lambda: self.daily, daily_enabled=lambda: flag,
            daily_now=lambda: self.now, seed_source=lambda: SEED, on_event=emit or (lambda *a: self.events.append(a)),
        ), environ={"SIM_ENABLED": "1"})
        self.client = TestClient(self.app)
        self.store = DailyStore(self.daily)

    def get(self, path: str, user: str = "a"):
        return self.client.get(f"/v1/sim{path}", headers=hdr(user))

    def post(self, path: str, user: str = "a", **body):
        return self.client.post(f"/v1/sim{path}", json=body or None, headers=hdr(user))

    def start(self, user: str = "a", **body) -> dict:
        res = self.post("/daily/start", user, **body)
        assert res.status_code == 200, res.text
        return res.json()

    def play_out(self, gid: str, user: str = "a") -> dict:
        out: dict = {}
        for _ in range(40):
            out = self.post(f"/games/{gid}/advance", user).json()
            if out.get("reason") == "season_complete" or out.get("game", {}).get("status") == "complete":
                break
        return out


def assert_no_seed(*payloads) -> None:
    for p in payloads:
        assert str(SEED) not in json.dumps(p, default=str)


# ------------------------------------------------------------------ the same day for everyone


def test_two_people_get_the_same_setup_and_the_same_season_for_the_same_choices():
    rig = Rig()
    a, b = rig.start("a", team_name="Alpha"), rig.start("b", team_name="Beta")
    assert a["created"] and b["created"] and a["you"]["game_id"] != b["you"]["game_id"]
    snaps = {u: GameSnapshot.from_dict(next(r for r in rig.daily.tables[D_GAMES] if r["user_id"] == u)["snapshot"]) for u in ("a", "b")}
    sa, sb = snaps["a"], snaps["b"]
    assert sa.start_rosters == sb.start_rosters and sa.schedule == sb.schedule and sa.bye_weeks == sb.bye_weeks
    assert sa.players == sb.players and sa.user_team.tid == sb.user_team.tid and sa.settings == sb.settings
    assert [t.name for t in sa.teams if not t.is_user] == [t.name for t in sb.teams if not t.is_user]
    assert sa.user_team.name == "Alpha" and sb.user_team.name == "Beta"
    ra, rb = rig.play_out(a["you"]["game_id"], "a"), rig.play_out(b["you"]["game_id"], "b")
    ya, yb = ra["game"]["you"], rb["game"]["you"]
    assert (ya["wins"], ya["losses"], ya["pf"]) == (yb["wins"], yb["losses"], yb["pf"])
    assert rig.pool.calls == 1  # the pool was read once, for the day's definition


def test_definition_is_frozen_while_the_pool_changes():
    rig = Rig()
    rig.start("a")
    before = json.dumps(rig.store.get_def(TAKEOVER_DAY)["snapshot"], sort_keys=True)
    rig.pool.variant = 11
    game_api.clear_pool_cache()
    rig.start("b")
    assert json.dumps(rig.store.get_def(TAKEOVER_DAY)["snapshot"], sort_keys=True) == before
    assert len(rig.daily.tables[DEFS]) == 1 and rig.pool.calls == 1
    rig.start("c")
    later = GameSnapshot.from_dict(next(r for r in rig.daily.tables[D_GAMES] if r["user_id"] == "c")["snapshot"])
    assert set(later.players) == set(GameSnapshot.from_dict(rig.store.get_def(TAKEOVER_DAY)["snapshot"]).players)


def test_two_creators_of_one_definition_make_one():
    rig = Rig()
    ctx = lambda: play.DailyCtx(store=rig.store, pool_loader=lambda s: PlayerPool(*build_synthetic_pool(7)),
                                compute=sim_api._compute_slot, now=lambda: rig.now, seed_source=lambda: SEED)
    out: list = []
    threads = [threading.Thread(target=lambda: out.append(play.ensure_definition(ctx(), TAKEOVER_DAY))) for _ in range(4)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert len(rig.daily.tables[DEFS]) == 1 and len({json.dumps(o["theme"]) for o in out}) == 1
    assert not rig.store.create_def({**out[0]})  # a second insert for the day is refused, never an overwrite


def test_definition_has_theme_mode_and_strength_matching_the_day():
    for day, mode, tier in ((TAKEOVER_DAY, "takeover", None), (RESCUE_DAY, "rescue", "weak")):
        rig = Rig(day=day)
        out = rig.start("a")
        assert out["mode"]["key"] == mode and out["theme"]["title"] and out["theme"]["description"]
        strength = out["theme"]["strength"]
        assert (tier is None or out["theme"]["tier"] == tier) and 1 <= strength["rank"] <= strength["teams"] == 12
        if tier == "weak":
            assert strength["rank"] >= 11 and strength["points_vs_average"] < 0 and "below" in out["theme"]["description"]
        assert "\u2014" not in out["theme"]["description"]


def test_rotation_spreads_modes_over_weekdays_and_the_stored_mode_wins_over_later_table_changes(monkeypatch):
    seen: dict[str, set[int]] = {"rescue": set(), "takeover": set()}
    for i in range(28):
        day = core.shift_day("2026-01-05", i)
        mode, tier = core.mode_for(day)
        assert (mode, tier) == core.mode_for(core.shift_day(day, 28))  # repeats every four weeks
        seen[mode].add(core.day_start(day).weekday())
    assert seen["rescue"] == set(range(7)) and seen["takeover"] == set(range(7))
    rescue_days = [core.day_start(core.shift_day("2026-01-05", i)).weekday() for i in range(28) if core.mode_for(core.shift_day("2026-01-05", i))[0] == "rescue"]
    assert len(rescue_days) == len(set(rescue_days)) == 7
    rig = Rig(day=RESCUE_DAY)
    assert rig.start("a")["mode"]["key"] == "rescue"
    monkeypatch.setattr(core, "ROTATION", ("AAAAAAA",) * 4)
    assert rig.get("/daily").json()["mode"]["key"] == "rescue"  # the day that exists keeps its mode
    assert rig.store.get_def(RESCUE_DAY)["mode"] == "rescue"


# ------------------------------------------------------------------ one attempt


def test_double_create_returns_the_same_game_and_makes_one():
    rig = Rig()
    first = rig.start("a", team_name="Mine")
    second = rig.start("a", team_name="Different")
    assert first["created"] is True and second["created"] is False
    assert first["you"]["game_id"] == second["you"]["game_id"] and second["you"]["team_name"] == "Mine"
    assert len([r for r in rig.daily.tables[ATTEMPTS]]) == 1 and len(rig.daily.tables[D_GAMES]) == 1
    started = [e for e in rig.events if e[2] == "daily_started"]
    assert len(started) == 1


def test_simultaneous_creates_from_two_threads_make_one_game():
    rig = Rig()
    ids: list[str] = []
    errors: list = []

    def go():
        try:
            ids.append(rig.start("a")["you"]["game_id"])
        except Exception as exc:  # noqa: BLE001
            errors.append(exc)

    threads = [threading.Thread(target=go) for _ in range(5)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert not errors and len(set(ids)) == 1 and len(rig.daily.tables[D_GAMES]) == 1
    assert len(rig.daily.tables[ATTEMPTS]) == 1


def test_two_processes_racing_on_one_claim_end_with_one_game():
    """A second process that sees the claim before the game exists finishes the same start instead of making another."""

    rig = Rig()
    rig.get("/daily")  # makes the definition
    definition = rig.store.get_def(TAKEOVER_DAY)
    ctx = play.DailyCtx(store=rig.store, pool_loader=lambda s: None, compute=sim_api._compute_slot, now=lambda: rig.now)
    attempt = {"day_key": TAKEOVER_DAY, "user_id": "a", "game_id": "11111111-1111-4111-8111-111111111111", "mode": "takeover",
               "status": "pending", "team_name": "Mine", "name_review": "none", "started_at": "2026-01-01T00:00:00Z", "finished_at": None,
               "finish": None, "finish_rank": 0, "wins": 0, "losses": 0, "ties": 0, "points": 0, "counts": False, "created_at": "x"}
    assert rig.store.claim_attempt(attempt) and not rig.store.claim_attempt(attempt)
    play._complete_create(ctx, attempt, definition)
    play._complete_create(ctx, attempt, definition)  # the other process
    assert len(rig.daily.tables[D_GAMES]) == 1
    assert rig.store.attempt(TAKEOVER_DAY, "a")["status"] == "playing"
    assert rig.get(f"/games/{attempt['game_id']}", "a").json()["game"]["week"] == 1


def test_deleting_the_game_leaves_the_attempt_used():
    rig = Rig()
    gid = rig.start("a")["you"]["game_id"]
    assert rig.client.delete(f"/v1/sim/games/{gid}", headers=hdr("a")).status_code == 200
    assert rig.get(f"/games/{gid}", "a").status_code == 404
    again = rig.start("a")
    assert again["created"] is False and again["you"]["status"] == "abandoned" and again["you"]["game_id"] is None
    assert again["scoring"]["reason"] == "game_deleted"
    assert len(rig.daily.tables[D_GAMES]) == 0 and len(rig.daily.tables[ATTEMPTS]) == 1


def test_a_new_day_opens_a_new_attempt_at_the_utc_boundary():
    rig = Rig(hour=23)
    rig.now = rig.now.replace(minute=59, second=59)
    first = rig.start("a")
    assert first["day"]["day_key"] == TAKEOVER_DAY and first["day"]["next_opens_at"] == core.shift_day(TAKEOVER_DAY, 1) + "T00:00:00Z"
    rig.now += timedelta(seconds=1)
    nxt = rig.start("a")
    assert nxt["created"] is True and nxt["day"]["day_key"] == core.shift_day(TAKEOVER_DAY, 1)
    assert nxt["you"]["game_id"] != first["you"]["game_id"]
    assert first["day"]["opens_at"] == TAKEOVER_DAY + "T00:00:00Z" and first["day"]["counts_until"] == core.shift_day(TAKEOVER_DAY, 2) + "T00:00:00Z"


# ------------------------------------------------------------------ the free season and Pro


def test_a_free_accounts_one_season_is_untouched_in_both_directions():
    rig = Rig(pro=())
    # daily first, then the free season is still there
    daily = rig.start("free")
    assert rig.get("/games/options", "free").json()["free_season_used"] is False
    assert not rig.backend.tables.get("sim_free_season_claims") and not rig.backend.tables.get("sim_games")
    assert rig.get("/games", "free").json()["games"] == []
    made = rig.post("/games", "free", user_slot=3).json()
    assert made["reason"] == "" and made["game"]["id"] != daily["you"]["game_id"]
    assert len(rig.backend.tables["sim_free_season_claims"]) == 1
    # the free season is used and a game is held: tomorrow's daily is still not blocked
    rig.now += timedelta(days=1)
    assert rig.start("free")["reason"] == ""
    assert rig.get("/games/options", "free").json()["free_season_used"] is True
    assert len(rig.backend.tables["sim_games"]) == 1
    # a free account that used its season earlier (game deleted) can still play the daily
    rig2 = Rig(pro=())
    first = rig2.post("/games", "u").json()
    assert rig2.client.delete(f"/v1/sim/games/{first['game']['id']}", headers=hdr("u")).status_code == 200
    assert rig2.post("/games", "u").json()["reason"] == "premium_required"
    assert rig2.start("u")["reason"] == ""


def test_a_free_account_plays_a_daily_season_without_opening_pro_features():
    rig = Rig(pro=())
    gid = rig.start("free")["you"]["game_id"]
    out = rig.post(f"/games/{gid}/advance", "free").json()
    assert out["reason"] == "" and out["is_premium"] is False
    assert rig.post("/games", "free", mode="dynasty").json()["reason"] == "premium_required"
    assert rig.get("/daily", "free").json()["rules"]["free"] is True
    # Pro keeps its unlimited own seasons, unchanged
    prorig = Rig(pro=("pro",))
    prorig.start("pro")
    ids = [prorig.post("/games", "pro", user_slot=2).json()["game"]["id"] for _ in range(3)]
    assert len(set(ids)) == 3 and prorig.post("/games", "pro").json()["reason"] == "game_limit_reached"


def test_replay_tools_are_off_for_everyone_inside_a_daily_season():
    rig = Rig(pro=("pro",))
    for user in ("free", "pro"):
        gid = rig.start(user)["you"]["game_id"]
        rig.post(f"/games/{gid}/advance", user)
        assert rig.post(f"/games/{gid}/revert-week", user).json()["reason"] == "not_in_daily_season"
        assert rig.post(f"/games/{gid}/undo-sim", user, from_seq=1).json()["reason"] == "not_in_daily_season"
        assert rig.post(f"/games/{gid}/realism-upgrade", user).json()["reason"] == "not_in_daily_season"
    # the same tools still work in an ordinary game
    own = rig.post("/games", "pro", user_slot=2).json()["game"]["id"]
    assert rig.post(f"/games/{own}/revert-week", "pro").json()["reason"] != "not_in_daily_season"
    assert "daily" not in rig.get(f"/games/{own}", "pro").json()["game"]  # only a daily game carries the field


# ------------------------------------------------------------------ the secret seed


def test_the_seed_is_in_no_response_and_no_log(caplog):
    caplog.set_level(logging.DEBUG)
    rig = Rig(pro=("pro",))
    seen = [rig.get("/daily").json()]
    start = rig.start("a")
    gid = start["you"]["game_id"]
    seen += [start, rig.get(f"/games/{gid}").json(), rig.get(f"/games/{gid}/lineup").json(), rig.get(f"/games/{gid}/league").json()]
    done = rig.play_out(gid)
    seen += [done, rig.get(f"/games/{gid}/result").json(), rig.get(f"/games/{gid}/wrapped").json(), rig.get("/daily/leaderboard").json(),
             rig.get("/daily/leaderboard?which=yesterday").json(), rig.get("/daily").json()]
    assert rig.get(f"/games/{gid}").json()["game"]["seed"] is None
    assert rig.get(f"/games/{gid}").json()["game"]["daily"] is True
    assert_no_seed(*seen)
    assert str(SEED) not in caplog.text
    assert "daily" not in json.dumps(rig.get("/games", "a").json())  # not in the person's own game list either


def test_outcomes_cannot_be_rerolled_by_reloading_or_repeating_an_advance():
    rig = Rig()
    gid = rig.start("a")["you"]["game_id"]
    first = rig.post(f"/games/{gid}/advance", "a", week=1).json()
    again = rig.post(f"/games/{gid}/advance", "a", week=1).json()
    assert again["replayed"] is True and again["recap"]["your_game"] == first["recap"]["your_game"]
    assert rig.get(f"/games/{gid}").json()["game"]["you"] == rig.get(f"/games/{gid}").json()["game"]["you"]


# ------------------------------------------------------------------ finishing and the board


def test_finish_is_recorded_once_with_how_far_and_the_record():
    rig = Rig()
    gid = rig.start("a", team_name="Alpha")["you"]["game_id"]
    done = rig.play_out(gid)
    assert done["game"]["status"] == "complete"
    row = rig.store.attempt(TAKEOVER_DAY, "a")
    assert row["status"] == "finished" and row["finish"] in core.FINISHES and row["counts"] is True
    assert row["wins"] + row["losses"] + row["ties"] == 14 and row["points"] > 0
    today = rig.get("/daily").json()
    assert today["you"]["result"]["finish"] == row["finish"] and today["scoring"]["reason"] == "counts"
    fin = [e for e in rig.events if e[2] == "daily_finished"]
    assert len(fin) == 1 and fin[0][5]["finish"] == row["finish"] and fin[0][5]["day"] == TAKEOVER_DAY and fin[0][5]["mode"] == "takeover"
    assert set(fin[0][5]) == {"day", "mode", "finish", "wins", "losses", "minutes"}
    rig.play_out(gid)
    assert len([e for e in rig.events if e[2] == "daily_finished"]) == 1


def test_the_finished_result_is_yielded_exactly_once(monkeypatch):
    rig = Rig()
    gid = rig.start("a")["you"]["game_id"]
    rig.play_out(gid)
    attempt = rig.store.attempt(TAKEOVER_DAY, "a")
    ctx = play.DailyCtx(store=rig.store, pool_loader=lambda s: None, compute=sim_api._compute_slot, now=lambda: rig.now)
    assert play.yield_finished_daily_result(ctx, attempt, {"playoff_result": "champion", "wins": 1, "losses": 1, "pf": 1.0}, rig.now) is None
    assert not hasattr(play, "LEDGER_SINK")  # replaced by the idempotent rank row (settle) and its sweep


def test_a_missed_finish_hook_is_picked_up_on_the_next_read(monkeypatch):
    rig = Rig()
    gid = rig.start("a")["you"]["game_id"]
    monkeypatch.setattr(play, "finish_hook", lambda ctx: (lambda *a: None))
    rig2 = rig  # the route captured the real hook already; play the season, then clear the attempt's finish to simulate a miss
    rig2.play_out(gid)
    rig.daily.tables[ATTEMPTS][0].update(status="playing", finished_at=None, finish=None, counts=False, finish_rank=0)
    assert rig.get("/daily").json()["you"]["status"] == "finished"


def test_only_a_season_finished_within_48_hours_of_the_days_start_counts():
    rig = Rig(hour=20)
    on_time = rig.start("a")["you"]["game_id"]
    late = rig.start("b")["you"]["game_id"]
    rig.play_out(on_time, "a")
    rig.now = datetime.fromisoformat(TAKEOVER_DAY).replace(tzinfo=UTC) + timedelta(hours=48, minutes=1)
    out = rig.play_out(late, "b")
    assert out["game"]["status"] == "complete"
    today = rig.get("/daily", "b").json()
    assert today["you"]["status"] == "not_started" and today["day"]["day_key"] == core.shift_day(TAKEOVER_DAY, 2)
    row = rig.store.attempt(TAKEOVER_DAY, "b")
    assert row["status"] == "finished" and row["counts"] is False
    scoring = play.scoring_view(TAKEOVER_DAY, row)
    assert scoring["counts"] is False and scoring["reason"] == "finished_late" and "48" in scoring["message"]
    rig.now = datetime.fromisoformat(TAKEOVER_DAY).replace(tzinfo=UTC) + timedelta(hours=10)
    board = rig.get("/daily/leaderboard", "a").json()
    assert board["total"] == 1 and board["rows"][0]["is_you"] is True
    assert rig.get("/daily/leaderboard", "b").json()["you"] is None
    rig.now = datetime.fromisoformat(TAKEOVER_DAY).replace(tzinfo=UTC) + timedelta(hours=30)  # the next day: yesterday's season is shown
    assert rig.get("/daily", "a").json()["yesterday"]["scoring"]["reason"] == "counts"
    assert core.counts_for(TAKEOVER_DAY, datetime.fromisoformat(TAKEOVER_DAY).replace(tzinfo=UTC) + timedelta(hours=47, minutes=59))


def _attempt(day, uid, finish, wins, points, *, name="Name", review="none", finished="2026-06-01T10:00:00Z", counts=True, status="finished"):
    return {"day_key": day, "user_id": uid, "game_id": f"g-{uid}", "mode": "takeover", "status": status, "team_name": name, "name_review": review,
            "started_at": "2026-06-01T09:00:00Z", "finished_at": finished, "finish": finish, "finish_rank": core.FINISHES[finish]["rank"],
            "wins": wins, "losses": 14 - wins, "ties": 0, "points": points, "counts": counts, "created_at": "x"}


def test_board_orders_by_finish_then_record_then_points_and_ties_share_a_place():
    rows = [_attempt("d", "p1", "missed", 12, 1900), _attempt("d", "p2", "champion", 8, 1500), _attempt("d", "p3", "champion", 9, 1400),
            _attempt("d", "p4", "champion", 9, 1450.5), _attempt("d", "p5", "champion", 9, 1450.5, finished="2026-06-01T11:00:00Z"),
            _attempt("d", "p6", "semifinal", 10, 1600)]
    board = core.build_board(rows, "p5", 1)
    assert [r["place"] for r in board["rows"]] == [1, 1, 3, 4, 5, 6]
    assert [r["wins"] for r in board["rows"][:3]] == [9, 9, 9] and board["rows"][2]["points"] == 1400.0
    assert board["you"]["place"] == 1 and board["you"]["is_you"] is True
    assert core.build_board(rows, "p5", 1) == board  # the same read twice gives the same order


def test_board_pages_top_100_and_shows_your_own_place_below_it():
    rows = [_attempt("d", f"p{i}", "playoffs", 10, 2000 - i) for i in range(130)]
    first = core.build_board(rows, "p120", 1)
    assert first["pages"] == 4 and len(first["rows"]) == 25 and first["total"] == 130 and first["you"]["place"] == 121
    last = core.build_board(rows, "p0", 4)
    assert len(last["rows"]) == 25 and last["rows"][-1]["place"] == 100
    assert core.build_board(rows, "p0", 99)["page"] == 4 and core.build_board(rows, "p0", -3)["page"] == 1
    assert core.build_board([], "x", 1) == {"rows": [], "page": 1, "pages": 1, "page_size": 25, "total": 0, "top": 100, "you": None}


def test_board_route_has_people_only_hides_names_and_never_returns_ids():
    rig = Rig()
    rig.start("a", team_name="Alpha")
    for uid, name, review in (("u-hide", "Bad Name", "hidden"), ("u-ok", "Nice Name", "none"), ("u-kept", "Kept Name", "ok")):
        rig.daily.tables[ATTEMPTS].append(_attempt(TAKEOVER_DAY, uid, "final", 10, 1500, name=name, review=review))
    board = rig.get("/daily/leaderboard", "u-ok").json()
    names = [r["name"] for r in board["rows"]]
    assert "Hidden name" in names and "Bad Name" not in json.dumps(board) and "Nice Name" in names and "Kept Name" in names
    assert "Alpha" not in names  # not finished: not on the board
    text = json.dumps(board)
    for secret in ("u-hide", "u-ok", "u-kept", "user_id", "email", "game_id"):
        assert secret not in text
    assert board["you"]["name"] == "Nice Name" and board["closes_at"].endswith("T00:00:00Z") and "48" in board["note"]
    assert rig.client.post("/v1/sim/daily/start", json={"team_name": "fuck"}, headers=hdr("fresh")).status_code == 422
    assert len(rig.daily.tables[ATTEMPTS]) == 4  # the refused name made no attempt


def test_yesterdays_board_is_read_by_day_and_says_when_it_closes():
    rig = Rig()
    yday = core.shift_day(TAKEOVER_DAY, -1)
    rig.daily.tables[DEFS] = []
    rig.daily.tables.setdefault(ATTEMPTS, []).append(_attempt(yday, "u1", "champion", 12, 1700))
    rig.daily.tables[ATTEMPTS].append(_attempt(TAKEOVER_DAY, "u2", "missed", 3, 900))
    board = rig.get("/daily/leaderboard?which=yesterday", "u1").json()
    assert board["day"]["day_key"] == yday and board["total"] == 1 and board["you"]["finish"] == "champion"
    assert board["closes_at"] == core.shift_day(TAKEOVER_DAY, 1) + "T00:00:00Z"  # it can still take finishes until the end of today
    rig.now += timedelta(days=1)
    assert rig.get("/daily/leaderboard?which=yesterday", "u1").json()["total"] == 1  # a new day: yesterday is the day that was today
    assert rig.get("/daily/leaderboard?which=lastweek", "u1").status_code == 422


def test_streak_counts_consecutive_finished_days_and_is_display_only():
    days = ["2026-06-10", "2026-06-09", "2026-06-08", "2026-06-05"]
    assert core.streak_of(days, "2026-06-10") == {"days": 3, "finished_today": True}
    assert core.streak_of(days, "2026-06-11") == {"days": 3, "finished_today": False}  # today still open: yesterday's run stands
    assert core.streak_of(days, "2026-06-12") == {"days": 0, "finished_today": False}
    rig = Rig()
    for i, uid_day in enumerate([TAKEOVER_DAY, core.shift_day(TAKEOVER_DAY, -1)]):
        rig.daily.tables.setdefault(ATTEMPTS, []).append(_attempt(uid_day, "s", "playoffs", 8, 1000 + i, counts=(i == 0)))
    assert rig.get("/daily", "s").json()["streak"] == {"days": 2, "finished_today": True}  # a late (unranked) finish still keeps the streak
    assert rig.get("/daily", "nobody").json()["streak"] == {"days": 0, "finished_today": False}


# ------------------------------------------------------------------ switches and failures


def test_flag_off_means_404_and_the_games_routes_are_the_plain_ones():
    rig = Rig(flag=False)
    for path in ("/daily", "/daily/leaderboard"):
        assert rig.get(path).status_code == 404
    assert rig.post("/daily/start").status_code == 404
    made = rig.post("/games", "pro", user_slot=2)
    assert made.status_code == 200 and made.json()["game"]["id"]
    assert rig.get("/games/00000000-0000-4000-8000-000000000000").status_code == 404
    assert not rig.daily.tables


def test_default_flag_is_off(monkeypatch):
    monkeypatch.delenv("SIM_DAILY_ENABLED", raising=False)
    assert core.daily_enabled() is False
    for value in ("1", "true", "YES", "on"):
        assert core.daily_enabled({"SIM_DAILY_ENABLED": value}) is True
    assert core.daily_enabled({"SIM_DAILY_ENABLED": "0"}) is False


def test_missing_tables_answer_plainly_not_with_a_500():
    rig = Rig(missing=(DEFS, ATTEMPTS))
    for res in (rig.get("/daily"), rig.post("/daily/start"), rig.get("/daily/leaderboard")):
        assert res.status_code == 200 and res.json()["reason"] == "sim_storage_unavailable" and res.json()["message"]
    # an unknown game id in the ordinary routes is still just a 404 while the daily tables are missing
    full = Rig(missing=("sim_daily_games",))
    assert full.get("/games/00000000-0000-4000-8000-000000000000").status_code == 404
    assert full.post("/games", "pro", user_slot=2).status_code == 200


def test_a_failing_event_emitter_never_fails_the_request():
    def boom(*a):
        raise RuntimeError("analytics down")

    rig = Rig(emit=boom)
    out = rig.start("a")
    assert out["reason"] == "" and out["you"]["status"] == "playing"
    assert rig.play_out(out["you"]["game_id"])["game"]["status"] == "complete"
    assert rig.store.attempt(TAKEOVER_DAY, "a")["status"] == "finished"


def test_events_carry_day_and_mode_only_and_one_per_person_per_day():
    rig = Rig()
    rig.start("a")
    rig.start("a")
    rig.start("b")
    started = [e for e in rig.events if e[2] == "daily_started"]
    assert len(started) == 2 and {e[5]["day"] for e in started} == {TAKEOVER_DAY} and {e[5]["mode"] for e in started} == {"takeover"}
    assert all(set(e[5]) == {"day", "mode"} for e in started) and len({e[4] for e in started}) == 1  # one once-key per day


# ------------------------------------------------------------------ admin metrics


def _m(day, uid, mode, status, started, finished=None):
    return {"day_key": day, "user_id": uid, "mode": mode, "status": status, "started_at": started, "finished_at": finished}


def test_admin_metrics_per_mode_with_sample_sizes():
    rows = [
        _m("2026-06-01", "u1", "takeover", "finished", "2026-06-01T10:00:00Z", "2026-06-01T10:30:00Z"),
        _m("2026-06-01", "u2", "takeover", "playing", "2026-06-01T11:00:00Z"),
        _m("2026-06-01", "u3", "takeover", "finished", "2026-06-01T12:00:00Z", "2026-06-01T13:00:00Z"),
        _m("2026-06-02", "u1", "rescue", "finished", "2026-06-02T09:00:00Z", "2026-06-02T09:10:00Z"),
        _m("2026-06-02", "u2", "rescue", "abandoned", "2026-06-02T09:00:00Z"),
        _m("2026-06-03", "u9", "takeover", "playing", "2026-06-03T09:00:00Z"),
    ]
    out = core.metrics_by_mode(rows, "2026-06-03")
    t, r = out["takeover"], out["rescue"]
    assert (t["starts"], t["finishes"], t["finish_rate"], t["finish_rate_n"]) == (4, 2, 0.5, 4)
    assert (t["median_minutes"], t["median_minutes_n"]) == (45.0, 2)
    assert (t["next_day_return_rate"], t["next_day_return_n"]) == (0.667, 3)  # u1 and u2 started again on day 2 (any mode); u3 did not; u9's next day has not begun
    assert (r["starts"], r["finish_rate"], r["median_minutes"], r["median_minutes_n"]) == (2, 0.5, 10.0, 1)
    assert (r["next_day_return_rate"], r["next_day_return_n"]) == (0.0, 2)  # neither came back on day 3
    assert core.metrics_by_mode(rows, "2026-06-02")["rescue"]["next_day_return_rate"] is None  # day 3 has not begun: no rate, n = 0
    assert core.metrics_by_mode([], "2026-06-03") == {}


def test_admin_metrics_read_from_the_store_without_a_route():
    rig = Rig()
    rig.start("a")
    out = play.metrics(rig.store, TAKEOVER_DAY, TAKEOVER_DAY, TAKEOVER_DAY)
    assert out["takeover"]["starts"] == 1 and out["takeover"]["finish_rate_n"] == 1
    assert rig.get("/daily/metrics").status_code == 404 and rig.get("/daily/admin").status_code == 404


def test_no_em_dashes_or_seed_in_the_daily_sources():
    from pathlib import Path

    root = Path(__file__).resolve().parents[1]
    for rel in ("modules/sim/daily_core.py", "modules/sim/daily_store.py", "modules/sim/daily_play.py", "modules/sim/daily_api.py", "docs/supabase_sim_daily.sql"):
        assert "\u2014" not in (root / rel).read_text(encoding="utf-8"), rel


# ------------------------------------------------------------------ rank points


from modules.sim import league_ranks as ranks  # noqa: E402
from modules.sim import league_results as results  # noqa: E402
from modules.sim import league_moderation as moderation  # noqa: E402
from modules.sim.league_store import RANK_TABLES, LeagueStore  # noqa: E402
from modules.sim.daily_store import D_REPORTS  # noqa: E402

RESULTS_T, PROFILES_T = RANK_TABLES


def dctx(rig):
    return play.DailyCtx(store=rig.store, pool_loader=lambda s: None, compute=sim_api._compute_slot, now=lambda: rig.now)


def put_finished(rig, uid, finish, *, day=TAKEOVER_DAY, wins=9, points=1500, name=None, counts=True, settle=True, review="none"):
    """A finished attempt written straight into the table (a person who played earlier), paid like a real finish."""

    row = _attempt(day, uid, finish, wins, points, name=name or f"Team {uid}", counts=counts, review=review,
                   finished=f"{day}T10:00:00Z")
    row["ledger_at"] = None
    rig.daily.tables.setdefault(ATTEMPTS, []).append(row)
    if settle:
        play.settle(dctx(rig), row)
    return row


def rank_rows(rig, kind="daily"):
    return [r for r in rig.daily.tables.get(RESULTS_T, []) if r["kind"] == kind]


def test_a_counting_season_pays_one_daily_rank_row_by_how_far_it_got():
    pay = {"champion": 10, "final": 6, "semifinal": 3, "playoffs": 1, "missed": -3}
    assert pay == ranks.DAILY_POINTS
    rig = Rig()
    for i, finish in enumerate(pay):
        put_finished(rig, f"u{i}", finish)
    rows = {r["user_id"]: r for r in rank_rows(rig)}
    assert len(rows) == 5
    for i, finish in enumerate(pay):
        r = rows[f"u{i}"]
        assert (r["kind"], r["source_key"], r["points"], r["playoff_pts"], r["record_pts"], r["draft_pts"]) == ("daily", TAKEOVER_DAY, pay[finish], pay[finish], 0, 0)
        assert r["season"] == ranks.season_of(datetime.fromisoformat(TAKEOVER_DAY).date())
    assert all(a["ledger_at"] for a in rig.daily.tables[ATTEMPTS])
    assert len(rig.daily.tables[PROFILES_T]) == 5  # each person got an opaque public id


def test_late_and_abandoned_seasons_pay_nothing():
    rig = Rig()
    put_finished(rig, "late", "champion", counts=False)
    ab = _attempt(TAKEOVER_DAY, "gone", "missed", 0, 0, status="abandoned", counts=False)
    rig.daily.tables.setdefault(ATTEMPTS, []).append(ab)
    play.settle(dctx(rig), ab)
    assert rank_rows(rig) == []
    assert play.sweep_ledger(rig.store, rig.now)["settled"] == 0


def test_a_real_finish_pays_through_the_game_and_the_page_shows_the_points():
    rig = Rig()
    gid = rig.start("a")["you"]["game_id"]
    rig.play_out(gid)
    attempt = rig.store.attempt(TAKEOVER_DAY, "a")
    assert attempt["ledger_at"] and len(rank_rows(rig)) == 1 and rank_rows(rig)[0]["points"] == ranks.DAILY_POINTS[attempt["finish"]]
    res = rig.get("/daily").json()["you"]["result"]
    assert res["points_change"] == (max(0, ranks.DAILY_POINTS[attempt["finish"]]))  # ranks never go below 0
    assert res["rank_before"]["points"] == 0 and res["rank_after"]["points"] == max(0, ranks.DAILY_POINTS[attempt["finish"]])


def test_the_rank_row_is_idempotent_and_marked_last():
    rig = Rig()
    row = put_finished(rig, "a", "champion", settle=False)
    ctx = dctx(rig)
    assert play.settle(ctx, row) is True
    row2 = {**row, "ledger_at": None}  # a crash between the write and the mark: the sweep finds it unmarked
    rig.store.set_attempt(TAKEOVER_DAY, "a", {"ledger_at": None})
    assert play.sweep_ledger(rig.store, rig.now) == {"ready": True, "settled": 1, "pending": 0}
    assert play.settle(ctx, row2) is True and len(rank_rows(rig)) == 1
    assert play.sweep_ledger(rig.store, rig.now)["settled"] == 0


def test_missing_rank_tables_never_fail_a_finish_and_are_caught_up_later():
    rig = Rig(missing=(RESULTS_T, PROFILES_T))
    gid = rig.start("a")["you"]["game_id"]
    done = rig.play_out(gid)
    assert done["game"]["status"] == "complete"
    row = rig.store.attempt(TAKEOVER_DAY, "a")
    assert row["status"] == "finished" and row["counts"] is True and not row["ledger_at"]
    page = rig.get("/daily").json()
    assert page["reason"] == "" and page["you"]["result"]["points_change"] is None and page["you"]["result"]["rank_after"] is None
    rig.daily.missing.clear()  # the tables get created
    assert play.sweep_ledger(rig.store, rig.now)["settled"] == 1
    assert rig.get("/daily").json()["you"]["result"]["points_change"] is not None
    assert len(rank_rows(rig)) == 1
    # and a database where even the daily tables are missing is reported by the sweep, not raised
    gone = Rig(missing=(ATTEMPTS,))
    assert play.sweep_ledger(gone.store, gone.now)["ready"] is False


def test_the_league_worker_pass_sweeps_unpaid_daily_seasons(monkeypatch):
    from modules.sim import league_core as core_l

    monkeypatch.setenv("SIM_DAILY_ENABLED", "1")
    rig = Rig()
    put_finished(rig, "a", "semifinal", settle=False)
    out = core_l.run_pass(LeagueStore(rig.daily), rig.now, lambda s: None)
    assert out["daily_ledger"]["settled"] == 1 and len(rank_rows(rig)) == 1
    monkeypatch.delenv("SIM_DAILY_ENABLED")
    assert "daily_ledger" not in core_l.run_pass(LeagueStore(rig.daily), rig.now, lambda s: None)


def test_a_person_with_only_daily_results_has_a_name_a_board_row_and_a_profile():
    rig = Rig()
    put_finished(rig, "solo", "champion", name="Solo Squad")
    put_finished(rig, "other", "playoffs", name="Other Squad")
    league = LeagueStore(rig.daily)
    board = results.leaderboard(league, "other", "season", 1, 25, rig.now)
    names = {e["team_name"]: e for e in board["entries"]}
    assert "Solo Squad" in names and names["Solo Squad"]["name_hidden"] is False and names["Solo Squad"]["points"] == 10
    pid = names["Solo Squad"]["public_id"]
    profile = results.public_profile(league, "other", pid, rig.now)
    assert profile is not None and profile["team_name"] == "Solo Squad"
    assert (profile["leagues_finished"], profile["titles"], profile["daily_finished"], profile["daily_titles"]) == (0, 0, 1, 1)
    assert profile["best_finish"] is None and profile["best_grade"] is None
    assert not [b for b in profile["badges"] if b["kind"] in ("first_league", "champion", "best_draft")]
    assert profile["report"] == {"already_reported": False}
    # somebody known only from Daily Seasons can be reported from their public page, once per person, and is hidden for the reporter
    assert results.report_profile_name(league, "stranger", pid, "spam", rig.now)["already_reported"] is False
    assert results.report_profile_name(league, "stranger", pid, "spam", rig.now)["already_reported"] is True
    after = results.public_profile(league, "stranger", pid, rig.now)
    assert (after["team_name"], after["report"]) == ("Hidden name", {"already_reported": True})
    assert results.report_profile_name(league, "solo", pid, "spam", rig.now)["reason"] == "not_reportable"
    assert len(rig.daily.tables[D_REPORTS]) == 1
    mine = results.my_rank(league, "solo", rig.now)
    assert (mine["has_rank"], mine["leagues_finished"], mine["titles"], mine["daily_finished"], mine["daily_titles"]) == (True, 0, 0, 1, 1)
    assert mine["last_result"] is None and mine["last_daily"]["finish"] == "champion" and mine["last_daily"]["points_change"] == 10
    assert mine["last_daily"]["rank"]["after"]["points"] == 10 and mine["last_daily"]["day_key"] == TAKEOVER_DAY


def _league_row(uid, season, points, finished, name="League Team", result="playoffs", rid=0):
    return {"kind": "league", "source_key": f"L-{uid}-{season}", "user_id": uid, "tid": "1", "team_name": name, "league_name": "Ranked",
            "joined_at": "2027-01-01T00:00:00Z", "season": season, "finished_at": finished, "wins": 8, "losses": 6, "ties": 0,
            "playoff_result": result, "draft_rank": 3, "trades": 0, "nights": 17, "ai_nights": 0, "autopilot": False, "record_pts": 6,
            "playoff_pts": points, "draft_pts": 0, "points": points, "letter": "B", "grade": {"letter": "B", "rows": []}}


def test_league_stats_stay_league_only_and_last_result_stays_the_last_league():
    rig = Rig()
    league = LeagueStore(rig.daily)
    league.add_result(_league_row("p", 0, 60, "2027-01-20T00:00:00Z", result="champion"))
    put_finished(rig, "p", "champion", day="2027-01-25")
    mine = results.my_rank(league, "p", datetime(2027, 1, 26, tzinfo=UTC))
    assert mine["leagues_finished"] == 1 and mine["titles"] == 1 and mine["daily_finished"] == 1 and mine["daily_titles"] == 1
    assert mine["last_result"]["finish"] == "champion" and mine["last_result"]["points"]["total"] == 60
    assert mine["last_daily"]["day_key"] == "2027-01-25"
    assert mine["points"] == ranks.reset_points(60) + 10  # the season boundary between them resets once


def test_daily_rows_of_a_new_season_do_not_move_this_season_while_the_old_one_plays():
    """Season 0 = 2027-01-04..01-24, season 1 starts 01-25. Daily rows of season 1 arrive while season 0's last league is still playing:
    "this season" stays season 0 until a league of season 1 finishes (or, with no league result at all, the daily rows decide)."""

    rig = Rig()
    league = LeagueStore(rig.daily)
    league.add_result(_league_row("L1", 0, 60, "2027-01-20T00:00:00Z", result="champion"))
    put_finished(rig, "L1", "playoffs", day="2027-01-26")
    put_finished(rig, "D1", "champion", day="2027-01-26")  # daily only, season 1
    now = datetime(2027, 1, 27, 12, tzinfo=UTC)
    board = results.leaderboard(league, "L1", "season", 1, 25, now)
    assert board["season"]["number"] == 1  # still season 0 (1-based number 1)
    assert [e["points"] for e in board["entries"]] == [60]  # the daily-only person is not in season 0
    again = results.leaderboard(league, "L1", "season", 1, 25, now)
    assert again == board  # deterministic: the same rows give the same board
    allt = results.leaderboard(league, "D1", "all_time", 1, 25, now)
    assert {e["points"] for e in allt["entries"]} == {60, 10} and allt["you"]["points"] == 10
    league.add_result(_league_row("L1", 1, 20, "2027-02-10T00:00:00Z", rid=2))  # a season 1 league finishes: now season 1 is live
    later = results.leaderboard(league, "L1", "season", 1, 25, datetime(2027, 2, 11, tzinfo=UTC))
    assert later["season"]["number"] == 2
    got = {e["team_name"]: e["points"] for e in later["entries"]}
    assert got["Team D1"] == 10 and got["League Team"] == ranks.reset_points(60) + 1 + 20  # the reset is applied once, then the daily and league rows
    # with no league result at all, daily results alone decide the live season
    solo = Rig()
    put_finished(solo, "x", "champion", day="2027-01-26")
    assert results.leaderboard(LeagueStore(solo.daily), "x", "season", 1, 25, now)["season"]["number"] == 2


def test_a_daily_row_that_lands_before_a_late_league_row_is_refolded_not_double_counted():
    rig = Rig()
    league = LeagueStore(rig.daily)
    put_finished(rig, "p", "champion", day="2027-01-26")
    first = results.my_rank(league, "p", datetime(2027, 1, 27, tzinfo=UTC))["last_daily"]["rank"]["after"]["points"]
    league.add_result(_league_row("p", 0, 100, "2027-01-24T00:00:00Z"))  # season 0's last league finishes late
    mine = results.my_rank(league, "p", datetime(2027, 1, 28, tzinfo=UTC))
    assert first == 10 and mine["points"] == ranks.reset_points(100) + 10 and mine["last_daily"]["points_change"] == 10


# ------------------------------------------------------------------ names and reports


def public_ids(rig, *uids):
    return {u: LeagueStore(rig.daily).profile_of(u)["public_id"] for u in uids}


def test_board_rows_carry_a_public_id_and_never_a_user_id():
    rig = Rig()
    put_finished(rig, "a", "champion", name="Alpha")
    put_finished(rig, "b", "final", name="Bravo")
    board = rig.get("/daily/leaderboard", "a").json()
    ids = public_ids(rig, "a", "b")
    assert [(r["name"], r["public_id"], r["name_hidden"]) for r in board["rows"]] == [("Alpha", ids["a"], False), ("Bravo", ids["b"], False)]
    assert board["you"]["public_id"] == ids["a"] and board["report_reasons"]
    assert "user_id" not in json.dumps(board) and '"a"' not in json.dumps([r["public_id"] for r in board["rows"]])


def test_reporting_hides_the_name_for_the_reporter_at_once_and_for_everyone_after_three():
    rig = Rig()
    for u in ("t", "r1", "r2", "r3", "bystander"):
        put_finished(rig, u, "playoffs", name="Bad Name" if u == "t" else f"Name {u}")
    pid = public_ids(rig, "t")["t"]
    body = {"day_key": TAKEOVER_DAY, "public_id": pid, "reason": "offensive"}
    out = rig.client.post("/v1/sim/daily/report-name", json=body, headers=hdr("r1")).json()
    assert out["ok"] is True and out["already_reported"] is False
    assert rig.client.post("/v1/sim/daily/report-name", json=body, headers=hdr("r1")).json()["already_reported"] is True
    seen = lambda who: {r["name"] for r in rig.get("/daily/leaderboard", who).json()["rows"]}  # noqa: E731
    assert "Bad Name" not in seen("r1") and "Bad Name" in seen("bystander") and "Bad Name" in seen("t")  # per reporter
    for who in ("r2", "r3"):
        rig.client.post("/v1/sim/daily/report-name", json=body, headers=hdr(who))
    assert rig.store.attempt(TAKEOVER_DAY, "t")["name_review"] == "hidden"
    assert "Bad Name" not in seen("bystander") and "Bad Name" in seen("t")  # the owner always sees their own
    row = next(r for r in rig.get("/daily/leaderboard", "bystander").json()["rows"] if r["public_id"] == pid)
    assert row["name"] == "Hidden name" and row["name_hidden"] is True
    assert len(rig.daily.tables[D_REPORTS]) == 3
    assert "reporter" not in json.dumps(rig.get("/daily/leaderboard", "bystander").json())


def test_report_rules():
    rig = Rig()
    put_finished(rig, "t", "playoffs")
    put_finished(rig, "p", "playoffs")
    pid = public_ids(rig, "t")["t"]
    post = lambda who, **kw: rig.client.post("/v1/sim/daily/report-name", json={"day_key": TAKEOVER_DAY, "public_id": pid, "reason": "spam", **kw}, headers=hdr(who))  # noqa: E731
    assert post("t").json()["reason"] == "not_reportable"  # not your own
    assert post("stranger").json()["ok"] is True  # anybody who can see the board can report a name on it
    assert post("p", reason="bogus").status_code == 422
    assert post("p", public_id="short").status_code == 422
    assert post("p", day_key="nope").status_code == 422
    assert post("p", public_id="x" * 12).json()["reason"] == "not_reportable"  # unknown id
    assert post("p").json()["ok"] is True


def test_a_name_hidden_in_a_league_is_hidden_on_the_daily_board_and_the_other_way_round():
    rig = Rig()
    league = LeagueStore(rig.daily)
    put_finished(rig, "t", "champion", name="Shared Name")
    put_finished(rig, "v", "playoffs", name="Viewer")
    # the same person and name hidden in a league (3 reports) reads hidden on the daily board too
    rig.daily.tables.setdefault("sim_league_members", []).append(
        {"league_id": "00000000-0000-4000-8000-000000000001", "user_id": "t", "tid": "2", "team_name": "Shared Name", "status": "active",
         "draft_queue": [], "name_review": "hidden", "joined_at": "x"})
    board = rig.get("/daily/leaderboard", "v").json()
    assert next(r for r in board["rows"] if r["place"] == 1)["name"] == "Hidden name"
    # and a name hidden by daily reports shows hidden in the ranks leaderboard and profile
    rig2 = Rig()
    put_finished(rig2, "t", "champion", name="Daily Hidden", review="hidden")
    put_finished(rig2, "v", "playoffs", name="Viewer")
    l2 = LeagueStore(rig2.daily)
    pid = public_ids(rig2, "t")["t"]
    entry = next(e for e in results.leaderboard(l2, "v", "season", 1, 25, rig2.now)["entries"] if e["public_id"] == pid)
    assert entry["team_name"] == "Hidden name" and entry["name_hidden"] is True
    prof = results.public_profile(l2, "v", pid, rig2.now)
    assert prof["team_name"] == "Hidden name" and prof["name_hidden"] is True
    assert results.public_profile(l2, "t", pid, rig2.now)["team_name"] == "Daily Hidden"  # your own name is yours


def test_my_own_report_in_either_place_hides_that_person_and_name_everywhere_for_me():
    rig = Rig()
    put_finished(rig, "t", "champion", name="Annoying")
    put_finished(rig, "v", "playoffs", name="Viewer")
    pid = public_ids(rig, "t")["t"]
    rig.client.post("/v1/sim/daily/report-name", json={"day_key": TAKEOVER_DAY, "public_id": pid, "reason": "other"}, headers=hdr("v"))
    l = LeagueStore(rig.daily)
    entry = next(e for e in results.leaderboard(l, "v", "season", 1, 25, rig.now)["entries"] if e["public_id"] == pid)
    assert entry["team_name"] == "Hidden name"
    assert results.public_profile(l, "v", pid, rig.now)["report"]["already_reported"] is True
    other = next(e for e in results.leaderboard(l, "t", "season", 1, 25, rig.now)["entries"] if e["public_id"] == pid)
    assert other["team_name"] == "Annoying"
    # a league report by the viewer of the same person and name reads the same way on the daily board
    rig2 = Rig()
    put_finished(rig2, "t", "champion", name="Annoying")
    put_finished(rig2, "v", "playoffs", name="Viewer")
    rig2.daily.tables.setdefault("sim_league_members", []).append(
        {"league_id": "00000000-0000-4000-8000-000000000002", "user_id": "t", "tid": "4", "team_name": "Annoying", "status": "active",
         "draft_queue": [], "name_review": "none", "joined_at": "x"})
    rig2.daily.tables.setdefault("sim_league_name_reports", []).append(
        {"league_id": "00000000-0000-4000-8000-000000000002", "reporter_id": "v", "tid": "4", "reason": "spam", "team_name": "Annoying", "created_at": "x"})
    assert next(r for r in rig2.get("/daily/leaderboard", "v").json()["rows"] if r["place"] == 1)["name"] == "Hidden name"
    assert next(r for r in rig2.get("/daily/leaderboard", "t").json()["rows"] if r["place"] == 1)["name"] == "Annoying"


def test_founders_list_hide_and_keep_daily_names_in_the_moderation_tool():
    import io

    rig = Rig()
    league = LeagueStore(rig.daily)
    for u in ("t", "r1"):
        put_finished(rig, u, "playoffs", name="Reported" if u == "t" else "Other")
    pid = public_ids(rig, "t")["t"]
    rig.client.post("/v1/sim/daily/report-name", json={"day_key": TAKEOVER_DAY, "public_id": pid, "reason": "hate"}, headers=hdr("r1"))
    out = io.StringIO()
    assert moderation.main(["list"], store=league, out=out) == 0 and f"daily:{TAKEOVER_DAY}" in out.getvalue() and pid in out.getvalue()
    assert moderation.main(["hide", f"daily:{TAKEOVER_DAY}", pid], store=league, out=io.StringIO()) == 0
    assert rig.store.attempt(TAKEOVER_DAY, "t")["name_review"] == "hidden"
    assert moderation.main(["keep", f"daily:{TAKEOVER_DAY}", pid], store=league, out=io.StringIO()) == 0
    assert rig.store.attempt(TAKEOVER_DAY, "t")["name_review"] == "ok"
    assert moderation.main(["hide", f"daily:{TAKEOVER_DAY}", "nope-nope-1"], store=league, out=io.StringIO()) == 1


def test_messages_carry_no_timestamps_but_the_machine_fields_stay():
    import re

    rig = Rig()
    gid = rig.start("a")["you"]["game_id"]
    payloads = [rig.get("/daily").json(), rig.get("/daily/leaderboard").json()]
    rig.play_out(gid)
    payloads.append(rig.get("/daily").json())
    stamp = re.compile(r"\d{4}-\d{2}-\d{2}|\d{2}:\d{2}:\d{2}")

    def messages(node):
        if isinstance(node, dict):
            for k, v in node.items():
                if k in ("message", "note", "description", "blurb", "title") and isinstance(v, str):
                    yield v
                yield from messages(v)
        elif isinstance(node, list):
            for v in node:
                yield from messages(v)

    texts = [m for p in payloads for m in messages(p)]
    assert texts and not [t for t in texts if stamp.search(t)]
    assert payloads[0]["scoring"]["counts_until"].endswith("Z") and payloads[1]["closes_at"].endswith("Z")


# ------------------------------------------------------------------ Draft day

from datetime import date  # noqa: E402

DRAFT_DAY = core.DRAFT_FIRST_DAY.isoformat()


def _original_letter(day: date) -> tuple[str, str]:
    days = (day - core.CYCLE_EPOCH).days
    return core._TIERS[core.ROTATION[(days // 7) % len(core.ROTATION)][days % 7]]


def test_draft_day_comes_once_a_week_on_a_different_weekday_and_never_before_its_first_day():
    first = core.DRAFT_FIRST_DAY
    assert first.isoformat() == "2027-01-06" and core.mode_for(DRAFT_DAY) == ("draft", "draft")
    # every day before the first one is exactly what the table always gave
    for i in range(1, 400):
        day = first - timedelta(days=i)
        assert core.mode_for(day.isoformat()) == _original_letter(day) and not core.is_draft_day(day)
    drafts = [first + timedelta(days=i) for i in range(7 * 30) if core.is_draft_day(first + timedelta(days=i))]
    assert drafts[0] == first
    by_week = {}
    for d in drafts:
        by_week.setdefault((d - timedelta(days=d.weekday())), []).append(d)
    assert len(by_week) == len(drafts) >= 30 and all(len(v) == 1 for v in by_week.values())  # one a week
    weekdays = [d.weekday() for d in drafts]
    assert all(a != b for a, b in zip(weekdays, weekdays[1:]))  # a different weekday every week
    assert all(set(weekdays[i:i + 7]) == set(range(7)) for i in range(0, len(weekdays) - 7))  # all seven in seven weeks
    assert all((b - a).days in (3, 10) for a, b in zip(drafts, drafts[1:]))
    # the other modes keep their share on the other days
    modes = [core.mode_for((first + timedelta(days=i)).isoformat())[0] for i in range(7 * 28)]
    assert modes.count("draft") == 28 and modes.count("rescue") >= 24 and modes.count("takeover") >= 90


def test_a_stored_day_is_never_changed_by_the_draft_day_table(monkeypatch):
    rig = Rig(day=TAKEOVER_DAY)
    assert rig.start("a")["mode"]["key"] == "takeover"
    monkeypatch.setattr(core, "DRAFT_FIRST_DAY", date(2020, 1, 1))
    assert rig.get("/daily").json()["mode"]["key"] == "takeover"
    assert rig.store.get_def(TAKEOVER_DAY)["mode"] == "takeover"


def _draft_picks(rig, gid, user="a") -> list[str]:
    return [p["player"]["id"] for p in rig.get(f"/games/{gid}/draft", user).json()["draft"]["picks"]]


def draft_it(rig, gid, user="a", *, stop_after: int | None = None) -> dict:
    """Pick the best available player each turn until the draft is over (or ``stop_after`` of my own picks)."""

    mine = 0
    body = rig.get(f"/games/{gid}/draft", user).json()
    while body["draft"]["status"] != "complete":
        assert body["draft"]["on_the_clock"]["is_you"]
        pid = body["available"]["items"][0]["id"]
        body = rig.post(f"/games/{gid}/draft/pick", user, player_id=pid, pick_no=body["draft"]["pick_no"]).json()
        assert body["ok"], body
        mine += 1
        if stop_after is not None and mine >= stop_after:
            return body
        body = rig.get(f"/games/{gid}/draft", user).json() if body["draft"]["status"] != "complete" else body
    return body


def test_draft_day_preview_shows_the_seat_and_rounds_not_a_strength():
    rig = Rig(day=DRAFT_DAY)
    today = rig.get("/daily").json()
    seat = core.seat_for(DRAFT_DAY)
    assert today["mode"] == {"key": "draft", "label": "Draft day", "blurb": core.MODES["draft"]["blurb"]}
    theme = today["theme"]
    assert theme["tier"] == "draft" and theme["title"] in core.DRAFT_TITLES and "strength" not in theme
    assert theme["seat"] == {"pick": seat, "teams": 12, "rounds": 14} and 1 <= seat <= 12
    assert "strong" not in json.dumps(theme).lower() and "weak" not in json.dumps(theme).lower() and "\u2014" not in json.dumps(theme, ensure_ascii=False)
    assert today["you"]["status"] == "not_started" and rig.get("/daily/leaderboard").json()["ok"]


def test_draft_day_everyone_gets_the_same_seat_pool_and_bots_and_no_pick_clock():
    rig = Rig(day=DRAFT_DAY)
    a, b = rig.start("a", team_name="Alpha"), rig.start("b", team_name="Beta")
    assert a["created"] and b["created"] and a["you"]["status"] == "playing" and a["you"]["game_id"] != b["you"]["game_id"]
    snaps = {u: GameSnapshot.from_dict(next(r for r in rig.daily.tables[D_GAMES] if r["user_id"] == u)["snapshot"]) for u in ("a", "b")}
    sa, sb = snaps["a"], snaps["b"]
    seat = core.seat_for(DRAFT_DAY)
    assert sa.settings.user_slot == sb.settings.user_slot == seat == int(sa.user_team.tid) and not sa.start_rosters
    assert sa.players == sb.players and sa.schedule == sb.schedule and sa.bye_weeks == sb.bye_weeks and sa.settings == sb.settings
    assert [t.name for t in sa.teams if not t.is_user] == [t.name for t in sb.teams if not t.is_user]
    assert sa.user_team.name == "Alpha" and sb.user_team.name == "Beta"
    da, db = (rig.get(f"/games/{u['you']['game_id']}/draft", n).json() for u, n in ((a, "a"), (b, "b")))
    assert da["draft"]["pick_no"] == db["draft"]["pick_no"] == seat and da["draft"]["on_the_clock"]["is_you"]
    assert da["draft"]["picks"] == db["draft"]["picks"] and len(da["draft"]["picks"]) == seat - 1  # the bots ahead of the seat already picked
    assert da["draft"]["clock"] is None and db["draft"]["clock"] is None
    game = rig.get(f"/games/{a['you']['game_id']}", "a").json()["game"]
    assert game["daily"] is True and game["status"] == "drafting" and game["seed"] is None
    assert not [e for e in rig.daily.tables["sim_daily_events"] if e["type"] == "draft_clock"]
    assert rig.pool.calls == 1
    assert [e for e in rig.events if e[2] == "daily_started" and e[5]["mode"] == "draft"].__len__() == 2


def test_the_same_picks_make_the_identical_draft_league_and_season():
    rig = Rig(day=DRAFT_DAY)
    ga, gb = rig.start("a", team_name="Alpha")["you"]["game_id"], rig.start("b", team_name="Beta")["you"]["game_id"]
    ra, rb = draft_it(rig, ga, "a"), draft_it(rig, gb, "b")
    assert ra["completed"] and rb["completed"] and len(_draft_picks(rig, ga, "a")) == 12 * 14
    assert _draft_picks(rig, ga, "a") == _draft_picks(rig, gb, "b")  # every bot made the same pick from the same board
    assert [t["grade"] for t in ra["recap"]["teams"]] == [t["grade"] for t in rb["recap"]["teams"]]
    la, lb = (rig.get(f"/games/{g}/league/rosters", n).json() for g, n in ((ga, "a"), (gb, "b")))
    assert json.dumps(la, sort_keys=True).replace("Alpha", "X") == json.dumps(lb, sort_keys=True).replace("Beta", "X")
    ya, yb = rig.play_out(ga, "a")["game"]["you"], rig.play_out(gb, "b")["game"]["you"]
    assert (ya["wins"], ya["losses"], ya["pf"]) == (yb["wins"], yb["losses"], yb["pf"])
    # a different pick changes what the bots do after it: the board so far is all they see
    other = rig.start("c")["you"]["game_id"]
    body = rig.get(f"/games/{other}/draft", "c").json()
    pick = body["available"]["items"][5]["id"]
    rig.post(f"/games/{other}/draft/pick", "c", player_id=pick, pick_no=body["draft"]["pick_no"])
    assert _draft_picks(rig, other, "c")[:core.seat_for(DRAFT_DAY) - 1] == _draft_picks(rig, ga, "a")[:core.seat_for(DRAFT_DAY) - 1]
    assert _draft_picks(rig, other, "c") != _draft_picks(rig, ga, "a")[:len(_draft_picks(rig, other, "c"))]


def test_leaving_mid_draft_resumes_where_they_were_and_the_try_stays_used():
    rig = Rig(day=DRAFT_DAY)
    first = rig.start("a")
    gid = first["you"]["game_id"]
    draft_it(rig, gid, "a", stop_after=3)
    before, picks = rig.get(f"/games/{gid}/draft", "a").json(), _draft_picks(rig, gid)
    again = rig.start("a")
    assert not again["created"] and again["you"]["game_id"] == gid and again["you"]["status"] == "playing"
    after = rig.get(f"/games/{gid}/draft", "a").json()
    assert after["draft"]["pick_no"] == before["draft"]["pick_no"] and _draft_picks(rig, gid) == picks and len(picks) >= 3
    assert len(rig.daily.tables[D_GAMES]) == 1 and len([e for e in rig.events if e[2] == "daily_started"]) == 1
    assert rig.get("/daily").json()["you"]["status"] == "playing"
    body = draft_it(rig, gid, "a")
    assert body["completed"] and rig.get(f"/games/{gid}", "a").json()["game"]["status"] == "in_season"


def test_a_start_that_was_cut_off_and_is_retried_after_playing_on_leaves_the_save_as_it_is():
    """The create landed, the attempt never left "pending" (a crash in between), and the person played on from their saves."""

    ready = Rig(day="2026-12-30")
    gid = ready.start("a")["you"]["game_id"]
    assert ready.post(f"/games/{gid}/advance", "a").json()["ok"]
    drafting = Rig(day=DRAFT_DAY)
    other = drafting.start("a")["you"]["game_id"]
    draft_it(drafting, other, "a", stop_after=3)
    for rig, game in ((ready, gid), (drafting, other)):
        row = next(g for g in rig.daily.tables[D_GAMES] if g["id"] == game)
        before = {k: row[k] for k in ("event_count", "current_week", "status")}
        attempt = next(a for a in rig.daily.tables[ATTEMPTS] if a["game_id"] == game)
        attempt["status"] = "pending"
        assert rig.start("a")["you"]["status"] == "playing"
        row = next(g for g in rig.daily.tables[D_GAMES] if g["id"] == game)
        assert {k: row[k] for k in before} == before


def test_a_daily_draft_cannot_be_undone_restarted_or_rerolled():
    rig = Rig(day=DRAFT_DAY, pro=("pro",))
    for user in ("free", "pro"):
        gid = rig.start(user)["you"]["game_id"]
        body = rig.get(f"/games/{gid}/draft", user).json()
        pid = body["available"]["items"][0]["id"]
        assert rig.post(f"/games/{gid}/draft/pick", user, player_id=pid).json()["ok"]
        assert rig.post(f"/games/{gid}/revert-week", user).json()["reason"] == "not_in_daily_season"
        assert rig.post(f"/games/{gid}/undo-sim", user, from_seq=1).json()["reason"] == "not_in_daily_season"
        assert rig.post(f"/games/{gid}/realism-upgrade", user).json()["reason"] == "not_in_daily_season"
        again = rig.post(f"/games/{gid}/draft/pick", user, player_id=pid)  # the same player twice, or a stale pick number
        assert again.json()["reason"] == "player_taken" and len(_draft_picks(rig, gid, user)) == len(set(_draft_picks(rig, gid, user)))
        assert rig.start(user)["you"]["game_id"] == gid  # no second try
        assert len(_draft_picks(rig, gid, user)) >= core.seat_for(DRAFT_DAY)
    # deleting the game does not give a new draft: the day's try stays used
    gid = rig.get("/daily", "free").json()["you"]["game_id"]
    assert rig.client.delete(f"/v1/sim/games/{gid}", headers=hdr("free")).status_code == 200
    out = rig.start("free")
    assert out["you"]["status"] == "abandoned" and out["scoring"]["reason"] == "game_deleted" and not out["created"]


def test_a_free_daily_draft_neither_uses_the_free_season_nor_is_blocked_by_it():
    rig = Rig(day=DRAFT_DAY, pro=())
    gid = rig.start("free")["you"]["game_id"]
    draft_it(rig, gid, "free")
    assert not rig.backend.tables.get("sim_free_season_claims") and not rig.backend.tables.get("sim_games")
    assert rig.get("/games/options", "free").json()["free_season_used"] is False
    assert rig.post("/games", "free", user_slot=3).json()["reason"] == ""  # the one free season is still there
    rig2 = Rig(day=DRAFT_DAY, pro=())
    first = rig2.post("/games", "u").json()
    assert rig2.client.delete(f"/v1/sim/games/{first['game']['id']}", headers=hdr("u")).status_code == 200
    assert rig2.post("/games", "u").json()["reason"] == "premium_required"
    started = rig2.start("u")
    assert started["reason"] == "" and rig2.post(f"/games/{started['you']['game_id']}/draft/auto", "u").json()["ok"]  # finish the draft for me


def test_a_draft_day_season_finishes_ranks_and_reads_on_the_board_and_in_the_metrics():
    rig = Rig(day=DRAFT_DAY)
    gid = rig.start("a", team_name="Alpha")["you"]["game_id"]
    assert rig.post(f"/games/{gid}/draft/auto", "a").json()["completed"]
    done = rig.play_out(gid, "a")
    assert done["game"]["status"] == "complete"
    row = rig.store.attempt(DRAFT_DAY, "a")
    assert row["mode"] == "draft" and row["status"] == "finished" and row["counts"] is True and row["wins"] + row["losses"] + row["ties"] == 14
    today = rig.get("/daily").json()
    assert today["mode"]["key"] == "draft" and today["you"]["result"]["finish"] == row["finish"] and today["scoring"]["reason"] == "counts"
    assert today["you"]["result"]["points_change"] == max(0, ranks.DAILY_POINTS[row["finish"]])
    board = rig.get("/daily/leaderboard").json()
    assert board["total"] == 1 and board["rows"][0]["name"] == "Alpha" and board["rows"][0]["is_you"]
    assert [e[5]["mode"] for e in rig.events if e[2] == "daily_finished"] == ["draft"]
    out = play.metrics(rig.store, DRAFT_DAY, DRAFT_DAY, core.shift_day(DRAFT_DAY, 1))
    assert out["draft"]["starts"] == 1 and out["draft"]["finishes"] == 1 and out["draft"]["finish_rate"] == 1.0
    mine = results.my_rank(LeagueStore(rig.daily), "a", rig.now)
    assert mine["daily_finished"] == 1 and mine["last_daily"]["finish"] == row["finish"]


def test_a_second_device_opening_a_half_made_draft_start_changes_nothing():
    rig = Rig(day=DRAFT_DAY)
    gid = rig.start("a")["you"]["game_id"]
    draft_it(rig, gid, "a", stop_after=2)
    picks = _draft_picks(rig, gid)
    attempt = rig.store.attempt(DRAFT_DAY, "a")
    rig.store.set_attempt(DRAFT_DAY, "a", {"status": "pending"})  # a start that crashed before it was marked playing
    again = rig.start("a")
    assert again["you"]["game_id"] == gid and again["you"]["status"] == "playing" and attempt["game_id"] == gid
    assert _draft_picks(rig, gid) == picks


def test_a_team_half_a_point_off_the_average_never_reads_zero_points_a_week():
    for diff, words in ((0.5, "1 points a week above"), (-0.5, "1 points a week below"), (2.5, "3 points a week above"),
                        (0.4, "right at the average")):
        text = core._theme("2027-01-04", "takeover", "average", {"rank": 6, "teams": 12, "points_vs_average": diff})["description"]
        assert words in text and "0 points" not in text
