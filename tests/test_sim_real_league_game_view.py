"""A real NFL league read through the solo game's screens (``/leagues/{id}/game/...``), one member's seat at a time, on the attributed 2025 fixture:
before kickoff, mid-week with some players locked, provisional points, after the settle, claims, a pickup, a held trade, the end of the season and
privacy. The sim friend league's own answers are covered by tests/test_sim_league_game.py and must not change."""

from __future__ import annotations

import json
import re
from datetime import timedelta

import pytest

from modules.sim import league_core as core
from modules.sim import real_clock, real_data, real_league, real_week
from modules.sim.league_store import NFL_GAMES, NFL_WEEK_STATS, InMemoryLeagueBackend
from tests.real_week_support import SEASON
from tests.test_real_league_create import T0, hdr, join, make, make_app, post, run_timer, text_of

NO_DASHES = re.compile("[\\u2014\\u2013]")
SIM_NUMBERS = {"projection", "next_projection", "ros_mean", "floor", "ceiling", "grade", "grade_range", "adp", "role", "win_prob", "projection_note"}


@pytest.fixture(autouse=True)
def _fresh(monkeypatch):
    core.clear_caches()
    monkeypatch.setenv("REAL_LEAGUES_ENABLED", "1")
    monkeypatch.delenv("SIM_FRIEND_SHARED_ENABLED", raising=False)
    monkeypatch.setattr(real_league, "SEASONS", (SEASON,))
    yield
    core.clear_caches()


def keys(obj):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield k, v
            yield from keys(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from keys(v)


def real_env(people=("ann", "ben", "cal"), backend=None):
    env = make_app(league_backend=backend)
    created = make(env)
    env.created_answer = created  # the create answer as the server sent it (the fixture carries it so the clients read a real-shaped code)
    code = created["real_league"]["code"]
    for u in people:
        assert join(env, code, u, f"{u.title()} FC")["ok"]
    lid = post(env, code, "start")["real_league"]["league_id"]
    assert run_timer(env, T0)[0] == 0
    assert run_timer(env, T0 + timedelta(days=2))[0] == 0  # the first look after the start puts the league's due time on its week 1 settle moment
    return env, code, lid


def get(env, lid, user, path="", base="game"):
    r = env.client.get(f"/v1/sim/leagues/{lid}/{base}{path}", headers=hdr(user))
    assert r.status_code == 200, (path, r.text)
    return r.json()


def week_cal(env, week):
    return real_clock.week_calendar(env.source.games(SEASON), SEASON, week)


def tid(env, lid, user):
    return str(env.store.member(lid, user)["tid"])


ROUTES = ("", "/home", "/lineup", "/players?page_size=40", "/league", "/league/rosters", "/recap")


def everything(env, lid, user):
    out = {p or "/": get(env, lid, user, p) for p in ROUTES}
    for t in out["/league/rosters"]["teams"]:
        out[f"/teams/{t['team_id']}"] = get(env, lid, user, f"/teams/{t['team_id']}")
    return out


def players_in(obj):
    return [v for k, v in keys(obj) if isinstance(v, dict) and v.get("kind") == "player" and "id" in v] + \
           [v for _, v in keys(obj) if isinstance(v, list) for v in v if isinstance(v, dict) and v.get("kind") == "player"]


def test_a_real_league_answers_every_solo_screen_without_a_number_of_the_simulated_model():
    env, _, lid = real_env()
    got = everything(env, lid, "ann")
    for path, body in got.items():
        assert body["ok"] is True, (path, body.get("reason"))
        for k, v in keys(body):
            if k in SIM_NUMBERS and not isinstance(v, bool):
                assert v is None, (path, k, v)  # a number of the simulated model never reaches a real league's screen
            assert k not in ("odds", "win_prob") or v is None
    caps = got["/"]["capabilities"]
    assert caps["real"] is True and caps["projections"] is False and caps["grades"] is False and caps["live_scores"] is False
    assert caps["ai_trades"] is False and caps["chat"] is None
    assert caps["can_advance"] is False and caps["calendar"] == "nfl" and caps["lineup_locks"] == "player"
    assert got["/"]["game"]["seed"] is None and got["/"]["game"]["rules"]["pending"] == []
    assert not NO_DASHES.search(json.dumps(got, ensure_ascii=False))


def test_ai_teams_are_labelled_ai_gm_and_no_manager_or_personality_is_invented():
    env, _, lid = real_env()
    league = get(env, lid, "ann", "/league")
    mine = tid(env, lid, "ann")
    rows = {r["team_id"]: r for r in league["standings"]}
    people = {tid(env, lid, u) for u in ("ann", "ben", "cal")} | {tid(env, lid, "host") if env.store.member(lid, "host") else ""}
    for t, r in rows.items():
        if t in people:
            assert r["owner"] == "Manager" and r["ai"] is False
        else:
            assert r["owner"] == "AI GM" and r["ai"] is True and r["persona_id"] == "ai_gm"
    assert rows[mine]["is_you"] is True
    text = json.dumps(everything(env, lid, "ann"))
    for persona in ("Position Specialist", "Youth Hoarder", "Contender", "Rebuilder"):
        assert persona not in text


def test_players_carry_their_real_week_and_no_photo_before_kickoff():
    env, _, lid = real_env()
    env.clock[0] = week_cal(env, 1).first_kickoff - timedelta(days=1)
    page = get(env, lid, "ann", "/players?page_size=40")
    assert page["items"]
    cal = week_cal(env, 1)
    for p in page["items"]:
        assert p["headshot_id"] is None and p["locked"] is False and p["points_state"] == "not_played" and p["points"] is None
        assert p["nfl_status"] in ("Active", "Out", "Doubtful", "Injured reserve", "Cut")
        assert p["kickoff_at"] == real_clock._utc_text(cal.kickoffs[p["team"]]) or p["bye"] is True
        assert p["bye"] == (p["team"] in cal.byes)
    state = get(env, lid, "ann", "/lineup")["real_week"]
    assert state["phase"] == "before_kickoff" and state["live_scores"] is False and "no live play-by-play" in state["points_note"]
    assert state["claims_run_text"].startswith("Claims run on Wednesday") and state["attribution"].startswith("Player stats and schedules: nflverse")
    assert state["settles_at"] and "locks when his own game kicks off" in state["text"]


def test_mid_week_a_started_game_locks_its_players_and_a_lineup_is_shown_only_as_players_lock():
    env, _, lid = real_env()
    cal = week_cal(env, 1)
    env.clock[0] = cal.first_kickoff + timedelta(minutes=5)  # the Thursday game has started
    started = {t for t, at in cal.kickoffs.items() if at <= env.clock[0]}
    mine = get(env, lid, "ann", "/lineup")
    seen = [r["player"] for r in mine["slots"] if r["player"]] + mine["bench"]
    assert all(p["locked"] == (p["team"] in started) for p in seen)
    assert get(env, lid, "ann", "/lineup")["real_week"]["phase"] in ("games", "before_kickoff")
    # an opponent's lineup: a player shows only once his own game has started
    opp = get(env, lid, "ann", "/home")["matchup"]["opponent"]["team_id"]
    rows = get(env, lid, "ann", "/home")["matchup"]["rows"]
    for r in rows:
        if r["opp"] is not None:
            assert r["opp"]["team"] in started and r["opp"]["locked"] is True and r["opp_hidden"] is False
    theirs = get(env, lid, "ann", f"/teams/{opp}")["lineup"]
    assert all((s["player"] is None) or s["player"]["team"] in started for s in theirs)
    assert all(s["hidden"] is True for s in theirs if s["player"] is None)
    # nobody's lineup before kickoff
    env.clock[0] = cal.first_kickoff - timedelta(hours=1)
    assert all(s["player"] is None for s in get(env, lid, "ann", f"/teams/{opp}")["lineup"])
    assert all(r["opp"] is None for r in get(env, lid, "ann", "/home")["matchup"]["rows"])


def test_a_finished_game_shows_provisional_points_from_the_stored_stats_and_nothing_is_written_to_the_log():
    env, _, lid = real_env()
    cal = week_cal(env, 1)
    games = [dict(g) for g in env.source.games(SEASON) if int(g["week"]) == 1]
    first = min(games, key=lambda g: g["kickoff_at"])
    for g in env.league.tables[NFL_GAMES]:
        if int(g["week"]) == 1:
            g["status"] = "final" if g["game_id"] == first["game_id"] else "scheduled"  # only the first game is over
    snapshot = env.source.week_snapshot(SEASON, 1)
    real_data.save_week_stats(env.league, snapshot, final=False)
    env.clock[0] = cal.first_kickoff + timedelta(hours=5)
    before = env.store.load_state(lid, core.get_snapshot(env.store, lid)).seq
    page = get(env, lid, "ann", "/players?page_size=200")
    done = {first["home_team"], first["away_team"]}
    shown = [p for p in page["items"] if p["team"] in done]
    other = [p for p in page["items"] if p["team"] not in done]
    assert shown and all(p["points_state"] == "provisional" and p["points"] is not None for p in shown)
    assert other and all(p["points_state"] == "not_played" and p["points"] is None for p in other)
    assert any(p["points"] > 0 for p in shown)
    snap = core.get_snapshot(env.store, lid)
    line = snapshot.lines[shown[0]["id"]] if shown[0]["id"] in snapshot.lines else None
    if line is not None:
        want = real_week.provisional_points(snap, env.store.load_state(lid, snap), real_clock.week_calendar(env.league.tables[NFL_GAMES], SEASON, 1), snapshot)
        assert shown[0]["points"] == want[shown[0]["id"]]
    assert env.store.load_state(lid, snap).seq == before  # reading wrote nothing
    assert env.store.load_state(lid, snap).week == 1


def settle(env, lid, week):
    when = real_clock.week_calendar(env.source.games(SEASON), SEASON, week).settle_at
    assert run_timer(env, when)[0] == 0
    return when


def test_after_the_settle_the_week_is_in_the_recap_and_the_next_week_is_open():
    env, _, lid = real_env()
    settle(env, lid, 1)
    assert env.store.get(lid)["current_week"] == 2
    home = get(env, lid, "ann", "/home")
    assert home["week"] == 2 and home["real_week"]["week"] == 2 and home["real_week"]["phase"] == "before_kickoff"
    recap = get(env, lid, "ann", "/recap")
    assert recap["ok"] and recap["recap"] and recap["recap"]["week"] == 1 and recap["recap"]["scores"]
    standing = get(env, lid, "ann", "/league")["standings"]
    assert sum(r["pf"] for r in standing) > 0 and all(isinstance(r["pf"], float) for r in standing)
    page = get(env, lid, "ann", "/players?page_size=40")
    assert all(p["points_state"] == "not_played" for p in page["items"])  # the new week has no points yet
    mine = get(env, lid, "ann", "/lineup")
    assert any((p or {}).get("last_week") is not None for p in [r["player"] for r in mine["slots"]])


def test_claims_are_private_run_after_the_settle_and_say_when():
    env, _, lid = real_env()
    env.clock[0] = week_cal(env, 1).first_kickoff - timedelta(days=1)
    snap = core.get_snapshot(env.store, lid)
    state = env.store.load_state(lid, snap)
    owned = state.owner_map()
    free_pid = next(p for p in snap.pids if p not in owned and snap.players[p].pos == "WR")
    drop = state.rosters[tid(env, lid, "ann")][-1]
    out = env.client.post(f"/v1/sim/leagues/{lid}/commands", json={"kind": "claim", "command_id": "claim-0001", "expected_week": 1, "add": free_pid, "drop": drop},
                          headers=hdr("ann")).json()
    assert out["ok"], out
    assert out["claims_run_text"].startswith("Claims run on Wednesday")
    mine = get(env, lid, "ann", "/players?page_size=5")
    theirs = get(env, lid, "ben", "/players?page_size=5")
    assert [c["add"]["id"] for c in mine["queued_claims"]] == [free_pid] and theirs["queued_claims"] == []
    assert free_pid not in json.dumps(get(env, lid, "ben", "/lineup")["slots"]) and "claim-0001" not in json.dumps(everything(env, lid, "ben"))
    assert "c1" not in {c.get("id") for c in get(env, lid, "ben", "/players?page_size=5")["queued_claims"]}
    settle(env, lid, 1)
    after = env.store.load_state(lid, core.get_snapshot(env.store, lid))
    assert free_pid in after.rosters[tid(env, lid, "ann")] and drop not in after.rosters[tid(env, lid, "ann")]
    mine_recap = {w["add"]["id"]: w for w in get(env, lid, "ann", "/recap")["recap"]["waivers"]}
    assert mine_recap[free_pid]["is_you"] is True and mine_recap[free_pid]["ok"] is True
    seen_by_ben = {w["add"]["id"]: w for w in get(env, lid, "ben", "/recap")["recap"]["waivers"]}
    assert seen_by_ben[free_pid]["is_you"] is False  # a won claim is public, and only for its team does it say "you"


def test_a_free_pickup_after_the_run_joins_the_roster_and_shows_in_the_view():
    env, _, lid = real_env()
    env.clock[0] = week_cal(env, 1).first_kickoff - timedelta(days=1)
    snap = core.get_snapshot(env.store, lid)
    state = env.store.load_state(lid, snap)
    add = next(p for p in snap.pids if p not in state.owner_map() and snap.players[p].pos == "RB")
    drop = state.rosters[tid(env, lid, "ann")][-1]
    out = env.client.post(f"/v1/sim/leagues/{lid}/commands", json={"kind": "pickup", "command_id": "pickup-0001", "expected_week": 1, "add": add, "drop": drop},
                          headers=hdr("ann")).json()
    assert out["ok"] and out["added"] == add, out
    page = get(env, lid, "ben", f"/players/{add}")
    assert page["player"]["owner"]["team_id"] == tid(env, lid, "ann") and page["player"]["headshot_id"] is None
    assert get(env, lid, "ann", "")["capabilities"]["pickups"] is True


def test_a_trade_with_a_player_who_already_played_is_held_and_the_view_still_answers():
    env, _, lid = real_env(backend=InMemoryLeagueBackend(trades=True))
    cal = week_cal(env, 1)
    snap = core.get_snapshot(env.store, lid)
    state = env.store.load_state(lid, snap)
    ann, ben = tid(env, lid, "ann"), tid(env, lid, "ben")
    ordinary = lambda t: [p for p in state.rosters[t] if snap.players[p].pos not in ("K", "DEF") and snap.players[p].nfl_team in cal.kickoffs]
    gone = min(ordinary(ann), key=lambda p: cal.kickoffs[snap.players[p].nfl_team])
    back = max(ordinary(ben), key=lambda p: cal.kickoffs[snap.players[p].nfl_team])
    kick = cal.kickoffs[snap.players[gone].nfl_team]
    assert kick < cal.kickoffs[snap.players[back].nfl_team]
    env.clock[0] = kick - timedelta(hours=2)
    offered = env.client.post(f"/v1/sim/leagues/{lid}/trades/offer", json={"command_id": "offer-0001", "expected_week": 1, "partner": ben, "give": [gone], "get": [back]},
                              headers=hdr("ann")).json()
    assert offered["ok"], offered
    env.clock[0] = kick + timedelta(minutes=30)  # his game has started: the trade is agreed and waits for the settle
    got = env.client.post(f"/v1/sim/leagues/{lid}/trades/{offered["trade_id"]}/accept", json={"command_id": "accept-0001", "expected_week": 1},
                          headers=hdr("ben")).json()
    assert got.get("status") == "held", got
    team = get(env, lid, "ann", f"/teams/{ann}")
    assert gone in {p["id"] for p in team["players"]}  # still on his roster until the settle
    settle(env, lid, 1)
    after = env.store.load_state(lid, core.get_snapshot(env.store, lid))
    assert gone in after.rosters[ben] and back in after.rosters[ann]
    assert get(env, lid, "ann", "/league")["ok"]


def test_the_whole_season_ends_with_a_result_and_a_closed_league():
    env, _, lid = real_env(people=("ann", "ben"))
    for week in range(1, 18):
        if env.store.get(lid)["status"] == "complete":
            break
        settle(env, lid, week)
    assert env.store.get(lid)["status"] == "complete"
    caps = get(env, lid, "ann", "")["capabilities"]
    assert caps["closed"] is True and caps["real"] is True
    result = get(env, lid, "ann", "/result")
    assert result["ok"] and result["result"]
    for path in ("/home", "/lineup", "/wrapped", "/league", "/recap"):
        body = get(env, lid, "ann", path)
        assert body["ok"] is True or body["reason"] == "wrong_phase", (path, body.get("reason"))
    assert not get(env, lid, "ann", "/league").get("real_week")
    assert not NO_DASHES.search(json.dumps(result, ensure_ascii=False))


# ------------------------------------------------------------------ answers for the page tests (scripts/sim_page_fixtures.py writes them out)


def real_answers() -> dict:
    """What one member's pages read from a real league at three moments (before kickoff, mid week with a game final and some players locked,
    after the settle) and at the season's end. The caller sets REAL_LEAGUES_ENABLED and the season (the autouse fixture does it for the tests)."""
    core.clear_caches()
    out: dict[str, dict] = {}
    env, _, lid = real_env(backend=InMemoryLeagueBackend(trades=True))
    cal = week_cal(env, 1)
    # one open offer between two people (their last games of the week, so nothing is locked yet), so the trades page has something to draw
    snap = core.get_snapshot(env.store, lid)
    state = env.store.load_state(lid, snap)
    ann, ben = tid(env, lid, "ann"), tid(env, lid, "ben")
    late = lambda t: max((p for p in state.rosters[t] if snap.players[p].pos not in ("K", "DEF") and snap.players[p].nfl_team in cal.kickoffs), key=lambda p: cal.kickoffs[snap.players[p].nfl_team])
    env.clock[0] = cal.first_kickoff - timedelta(days=1)
    made = env.client.post(f"/v1/sim/leagues/{lid}/trades/offer", json={"command_id": "offer-0001", "expected_week": 1, "partner": ben, "give": [late(ann)], "get": [late(ben)]}, headers=hdr("ann")).json()
    assert made["ok"], made

    def record(moment: str, user: str = "ann", extra: dict | None = None) -> None:
        answers = {"game": get(env, lid, user, ""), "home": get(env, lid, user, "/home"), "lineup": get(env, lid, user, "/lineup"),
                   "players": get(env, lid, user, "/players?page_size=12"), "players_free": get(env, lid, user, "/players?status=available&page_size=12"), "league": get(env, lid, user, "/league"),
                   "rosters": get(env, lid, user, "/league/rosters"), "recap": get(env, lid, user, "/recap")}
        mine = tid(env, lid, user)
        opp = answers["home"].get("matchup", {}).get("opponent", {}).get("team_id") if answers["home"].get("matchup") else None
        other = opp or next(t["team_id"] for t in answers["league"]["standings"] if t["team_id"] != mine)
        answers["team"] = get(env, lid, user, f"/teams/{other}")
        pid = next(p["id"] for p in answers["players"]["items"])
        answers["player"] = get(env, lid, user, f"/players/{pid}")
        answers["trades"] = env.client.get(f"/v1/sim/leagues/{lid}/trades", headers=hdr(user)).json()
        answers.update(extra or {})
        out[moment] = answers

    record("before")
    out["lobby"] = {"created": env.created_answer, "opened": env.client.get(f"/v1/sim/real-leagues/{env.created_answer['real_league']['code']}", headers=hdr("ann")).json()}
    first = min((g for g in env.source.games(SEASON) if int(g["week"]) == 1), key=lambda g: g["kickoff_at"])
    for g in env.league.tables[NFL_GAMES]:
        if int(g["week"]) == 1:
            g["status"] = "final" if g["game_id"] == first["game_id"] else "scheduled"
    real_data.save_week_stats(env.league, env.source.week_snapshot(SEASON, 1), final=False)
    env.clock[0] = cal.first_kickoff + timedelta(hours=5)
    record("mid")
    for g in env.league.tables[NFL_GAMES]:
        if int(g["week"]) == 1:
            g["status"] = "final"
    settle(env, lid, 1)
    record("settled")
    for week in range(2, 18):
        if env.store.get(lid)["status"] == "complete":
            break
        settle(env, lid, week)
    out["ended"] = {"game": get(env, lid, "ann", ""), "home": get(env, lid, "ann", "/home"), "result": get(env, lid, "ann", "/result"),
                    "wrapped": get(env, lid, "ann", "/wrapped"), "league": get(env, lid, "ann", "/league"), "recap": get(env, lid, "ann", "/recap")}
    return out


def test_the_real_league_answers_the_page_tests_read_are_what_the_routes_answer_now():
    import importlib.util
    from pathlib import Path

    root = Path(__file__).resolve().parents[1]
    spec = importlib.util.spec_from_file_location("sim_page_fixtures", root / "scripts" / "sim_page_fixtures.py")
    script = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(script)
    text = script.generate_real()
    for target in script.REAL_TARGETS:
        assert target.read_text() == text, f"{target.relative_to(root)} is out of date: run python scripts/sim_page_fixtures.py"
    assert not NO_DASHES.search(text) and "sleeper" not in text.lower()
    assert len(text) < 700_000


def test_a_week_that_waits_for_a_game_says_which_game_in_one_plain_sentence():
    from modules.sim import real_clock

    env, _, lid = real_env()
    cal = week_cal(env, 1)
    store = env.store
    assert store.set_league(lid, {"real_phase": "waiting:game_not_final:2025_01_DAL_PHI"})
    env.clock[0] = cal.settle_at + timedelta(minutes=5)
    body = get(env, lid, "ann", "/home")
    assert body["real_week"]["waiting"] == ["The week waits for DAL at PHI, which is not final yet."], body["real_week"]
    assert real_clock.explain("game_not_final:2025_01_DAL_PHI") == body["real_week"]["waiting"][0]


def dicts(obj):
    """Every dict anywhere inside an answer (including each item of a list)."""

    if isinstance(obj, dict):
        yield obj
        for v in obj.values():
            yield from dicts(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from dicts(v)


LINEUP_HINTS = ("starting", "slot", "lineup_slot", "is_starter", "starter", "in_lineup", "lineup")


def test_nobody_sees_another_persons_unlocked_lineup_through_any_game_route():
    """Ben's starters whose game has not kicked off are a secret from Ann on every route she can read: the pages (home, team, rosters, league, recap), the
    trade page, the player list, one player's own page and every other team's page. Their rows may appear (a roster is public) but never as part of his
    lineup, and no page lists them as his starters. Ben himself still sees his whole lineup, and once their games start they show."""

    env, _, lid = real_env(backend=InMemoryLeagueBackend(trades=True))
    cal = week_cal(env, 1)
    snap = core.get_snapshot(env.store, lid)
    state = env.store.load_state(lid, snap)
    ben = tid(env, lid, "ben")
    # the first kickoff after which some of his starters are locked and some are not
    for at in sorted(set(cal.kickoffs.values())):
        env.clock[0] = at + timedelta(minutes=5)
        started = {t for t, k in cal.kickoffs.items() if k <= env.clock[0]}
        teams = [real_week.team_of(state, snap, pid) for _, pid in state.lineups[ben] if pid]
        if any(t in started for t in teams) and any(t not in started for t in teams):
            break
    secret = [pid for _, pid in state.lineups[ben] if pid and real_week.team_of(state, snap, pid) not in started]
    shown = [pid for _, pid in state.lineups[ben] if pid and real_week.team_of(state, snap, pid) in started]
    assert secret and shown, (len(secret), len(shown))  # a moment with both kinds exists in the fixture week
    got = everything(env, lid, "ann")
    got["/trades"] = env.client.get(f"/v1/sim/leagues/{lid}/trades?partner={ben}", headers=hdr("ann")).json()
    got["/trades-plain"] = env.client.get(f"/v1/sim/leagues/{lid}/trades", headers=hdr("ann")).json()
    got["/teams/ben-history"] = get(env, lid, "ann", f"/teams/{ben}/history")
    for pid in secret[:3]:
        got[f"/players/{pid}"] = get(env, lid, "ann", f"/players/{pid}")
        got[f"/players/{pid}/history"] = get(env, lid, "ann", f"/players/{pid}/history")
    for path, body in got.items():
        assert body.get("ok") is True, (path, body.get("reason"))
        for row in dicts(body):
            if row.get("id") in secret:
                leaked = {k: v for k, v in row.items() if k in LINEUP_HINTS and v}
                assert not leaked, (path, row["id"], leaked, "ben is", ben)  # a roster row, never marked as one of his starters
        if path in ("/", "/home", "/lineup", "/league", "/recap", "/trades-plain") or re.fullmatch(r"/teams/(?!%s$)\d+" % ben, path):
            text = json.dumps(body)
            assert not any(pid in text for pid in secret), (path, [(pid, text[max(0, text.index(pid) - 160):text.index(pid) + 60]) for pid in secret if pid in text][:1])  # not even by id
    # his page: the lineup rows of his locked players only
    his = got[f"/teams/{ben}"]["lineup"]
    assert {r["player"]["id"] for r in his if r["player"]} == set(shown)
    assert all(r["hidden"] is True for r in his if r["player"] is None and r["slot"])
    # the matchup rows of a game against Ben: his unlocked slots are hidden, not drawn
    for who in ("ann", "cal"):
        home = get(env, lid, who, "/home")["matchup"]
        if home and (home.get("opponent") or {}).get("team_id") == ben:
            assert all(r["opp"] is None or r["opp"]["id"] in shown for r in home["rows"])
    # Ben sees his own lineup in full
    mine = get(env, lid, "ben", "/lineup")
    assert {r["player"]["id"] for r in mine["slots"] if r["player"]} >= set(secret) | set(shown)
    # once every game has started, nothing of his lineup is hidden any more
    env.clock[0] = max(cal.kickoffs.values()) + timedelta(minutes=5)
    assert all(r["hidden"] is False for r in get(env, lid, "ann", f"/teams/{ben}")["lineup"])


# ---------------------------------------------------------------------------------------- no model number on any real page

from modules.sim import live_draft_view  # noqa: E402
from tests import test_sim_live_draft as live  # noqa: E402

MODEL_KEYS = {"projection", "grade", "grade_range", "grade_uncertain", "adp", "value_over_adp", "floor", "ceiling", "ros_mean"}


def test_a_real_draft_room_sends_no_model_number_and_says_so_once(monkeypatch):
    env, lid, users = live.draft_league(people=8, teams=8)
    live.at(env, live.GO)
    plain = live.get(env, "host", lid)
    assert "caps" not in plain and any(k in MODEL_KEYS for k, _ in keys(plain))  # a simulated friends league is untouched
    for p in plain["picks"]:
        assert "value_over_adp" in p
    monkeypatch.setattr(live_draft_view, "is_real", lambda league: True)
    for _ in range(3):
        live.human_pick(env, lid, users, _ + 1)
    room = live.get(env, "host", lid)
    assert room["caps"] == {"real": True, "projections": False, "grades": False}
    assert not {k for k, _ in keys(room)} & MODEL_KEYS, {k for k, _ in keys(room)} & MODEL_KEYS
    assert room["picks"] and all("value_over_adp" not in p for p in room["picks"])
    assert all(isinstance(i["overall_rank"], int) for i in room["best"]["items"])
    assert [i["overall_rank"] for i in room["best"]["items"]] == sorted(i["overall_rank"] for i in room["best"]["items"])
    poll = live.get(env, "host", lid, "/poll")
    assert not {k for k, _ in keys(poll)} & MODEL_KEYS


def test_the_home_injury_report_is_the_lineups_own_list(monkeypatch):
    env, _, lid = real_env()
    mine = tid(env, lid, "ann")
    snap = real_week.core.get_snapshot(env.store, lid)
    state = env.store.load_state(lid, snap)
    target = state.lineups[mine][0][1]
    real = real_week._nfl_status
    monkeypatch.setattr(real_week, "_nfl_status", lambda s, pid: "Doubtful" if pid == target else real(s, pid))
    home = get(env, lid, "ann", "/home")
    lineup = get(env, lid, "ann", "/lineup")
    listed = [(i["player"]["id"], i["player"]["nfl_status"], i["starting"]) for i in home["injuries"]]
    assert listed == [(target, "Doubtful", True)]
    shown = [s["player"] for s in lineup["slots"] if s["player"] and s["player"]["id"] == target]
    assert shown and shown[0]["nfl_status"] == "Doubtful"
    assert "projection" not in json.dumps(home["injuries"]) or home["injuries"][0]["note"] == "Listed doubtful this week."


def test_hot_and_cold_compare_a_player_with_his_own_season_average():
    class Raw:
        def __init__(self, games):
            self.g = games

        def games_played(self, pid):
            return self.g[pid]

        def last_points(self, pid):
            return self.g[pid][-1]

    raw = Raw({"a": [10.0, 10.0, 20.0], "b": [10.0, 10.0, 2.0], "c": [30.0], "d": [10.0, 11.0, 12.0]})
    mine = [{"player": {"id": p}} for p in "abcd"]
    got = real_week.season_trends({"wire": []}, raw, mine)
    assert [t["player"]["id"] for t in got["hot"]] == ["a"] and got["hot"][0]["delta"] == 10.0 and got["hot"][0]["avg"] == 10.0
    assert [t["player"]["id"] for t in got["cold"]] == ["b"] and got["cold"][0]["delta"] == -8.0
    assert all(t["basis"] == "season_average" for t in got["hot"] + got["cold"])  # c has one game: no average yet, so he is left out


def test_the_season_review_and_wrapped_have_no_steal_reach_boom_bust_or_projection_line():
    env, _, lid = real_env()
    for week in range(1, 18):
        if env.store.get(lid)["status"] == "complete":
            break
        settle(env, lid, week)
    result = get(env, lid, "ann", "/result")["result"]
    assert not {a["key"] for a in result["review"]["awards"]} & {"best_pick", "worst_pick", "boom", "bust"}
    assert "best_pick" not in result["draft"] and "worst_pick" not in result["draft"]
    cards = get(env, lid, "ann", "/wrapped")["wrapped"]["cards"]
    assert "consistency" not in {c["id"] for c in cards}
    assert not [c for c in cards if "projection" in str(c.get("sub") or "")]


def test_a_real_leagues_settings_in_words_have_no_week_length():
    from modules.sim import friend_league
    from modules.sim.league_store import InMemoryLeagueBackend, LeagueStore

    base = {"id": "L1", "cadence_hours": 24, "host_user_id": "h", "status": "playing", "settings": {}, "rules": {}, "variant": "private", "teams": 8}
    store = LeagueStore(InMemoryLeagueBackend())
    plain = friend_league.league_extras(base, [], "h", store)["settings"]
    real = friend_league.league_extras({**base, "real_season": 2025}, [], "h", store)["settings"]
    assert "24-hour weeks" in plain["headline"]
    assert "hour" not in real["headline"] and "NFL weeks" in real["headline"]
    assert "week_hours" not in {i["key"] for i in real["items"]} and "week_hours" not in real["current"]


def test_home_to_do_counts_the_offers_waiting_for_this_person():
    from datetime import timedelta

    from modules.sim import league_core as core
    from modules.sim.league_store import InMemoryLeagueBackend
    from tests.test_real_league_create import hdr
    from tests.test_sim_real_league_game_view import week_cal

    env, _, lid = real_env(backend=InMemoryLeagueBackend(trades=True))
    cal = week_cal(env, 1)
    snap = core.get_snapshot(env.store, lid)
    state = env.store.load_state(lid, snap)
    ann, ben = tid(env, lid, "ann"), tid(env, lid, "ben")
    late = lambda t: max((p for p in state.rosters[t] if snap.players[p].pos not in ("K", "DEF") and snap.players[p].nfl_team in cal.kickoffs), key=lambda p: cal.kickoffs[snap.players[p].nfl_team])
    env.clock[0] = cal.first_kickoff - timedelta(days=1)
    made = env.client.post(f"/v1/sim/leagues/{lid}/trades/offer", json={"command_id": "offer-0001", "expected_week": 1, "partner": ben, "give": [late(ann)], "get": [late(ben)]}, headers=hdr("ann")).json()
    assert made["ok"], made
    offers = lambda user: next(c for c in get(env, lid, user, "/home")["checklist"] if c["id"] == "offers")
    assert offers("ben")["done"] is False and offers("ben")["detail"] == "1 offer waiting for you."
    assert offers("ann")["done"] is True  # the one who made it has nothing to answer
