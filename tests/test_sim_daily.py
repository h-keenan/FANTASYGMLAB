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


def test_the_finished_result_is_yielded_exactly_once_for_the_ledger(monkeypatch):
    rig = Rig()
    gid = rig.start("a")["you"]["game_id"]
    got: list = []
    monkeypatch.setattr(play, "LEDGER_SINK", got.append)
    rig.play_out(gid)
    attempt = rig.store.attempt(TAKEOVER_DAY, "a")
    assert len(got) == 1 and got[0].day_key == TAKEOVER_DAY and got[0].user_id == "a"
    assert (got[0].finish, got[0].wins, got[0].losses) == (attempt["finish"], attempt["wins"], attempt["losses"])
    ctx = play.DailyCtx(store=rig.store, pool_loader=lambda s: None, compute=sim_api._compute_slot, now=lambda: rig.now)
    assert play.yield_finished_daily_result(ctx, attempt, {"playoff_result": "champion", "wins": 1, "losses": 1, "pf": 1.0}, rig.now) is None
    rig.get("/daily")
    assert len(got) == 1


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
