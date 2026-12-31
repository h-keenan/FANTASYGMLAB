"""A shared league gives every person the solo game's weekly recap, head-to-head book, awards, season grade, review and Wrapped, from their own seat.

All of it is derived at read time from the event log (modules/sim/league_recaps.py): the log's recap is the snapshot's own seat's, and nothing
about what the log stores or how it replays changes here.
"""

from __future__ import annotations

import json

import pytest

from modules.sim import game_result, game_engine
from modules.sim import league_core as core
from modules.sim import league_game_view as gview
from modules.sim import league_recaps as recaps
from modules.sim.game_state import GameState, apply_event
from tests.test_sim_friend_leagues import hdr, state_of, tid_of
from tests.test_sim_friend_waivers import claim as _claim, free, league, play_out, room, tick

STATS_ONLY = ("stats", "auto_filled_slots")  # what a week's log cannot hold: a player's stat line, and the slots the engine filled


def get(env, lid, user, path):
    r = env.client.get(f"/v1/sim/leagues/{lid}/game{path}", headers=hdr(user))
    assert r.status_code == 200, (path, r.text)
    return r.json()


def claim(env, lid, user, pid, **extra):
    """A claim that can win: a full roster drops a bench player, so the only reason a claim loses is another person's higher bid."""

    if room(env, lid, user) <= 0:
        state = state_of(env, lid)
        tid = tid_of(env, lid, user)
        started = {p for _, p in state.lineups[tid] if p}
        extra["drop"] = next(p for p in reversed(state.rosters[tid]) if p not in started)
    return _claim(env, lid, user, pid, **extra)


def without_stats(game):
    if game is None:
        return None
    game = json.loads(json.dumps(game))
    for key in ("starters", "bench", "opp_starters"):
        for row in game.get(key) or []:
            row["stats"] = None
    game.pop("auto_filled_slots", None)
    return game


@pytest.fixture(scope="module")
def played():
    """A whole season of an 8 team league with two people, played to the end (read only)."""

    env, _code, lid = league("bidding", 100)
    for _ in range(3):
        tick(env, lid)
    pid = free(env, lid, "ben", last=1)["items"][0]["id"]  # a claim that loses: its owner's, and nobody else's, to see
    assert claim(env, lid, "ben", pid, bid=5)["ok"] and claim(env, lid, "ann", pid, bid=60)["ok"]
    play_out(env, lid, 60)
    assert env.store.get(lid)["status"] == "complete"
    return env, lid


@pytest.fixture()
def midway():
    env, _code, lid = league("bidding", 100)
    for _ in range(3):
        tick(env, lid)
    return env, lid


def viewer(env, lid, tid):
    snap = core.get_snapshot(env.store, lid)
    return snap, gview.viewer_snap(snap, lid, tid, {}, state_of(env, lid))


# ------------------------------------------------------------------ the derivation is the engine's own


def test_the_snapshots_own_seat_gets_exactly_the_recap_the_engine_wrote(played):
    """The check that the derivation is the engine's own numbers: for the one seat the log's recap was written for, every week's game, moves
    and rival line come out equal (a stat line apart, which the log does not hold)."""

    env, lid = played
    snap, mine = viewer(env, lid, core.get_snapshot(env.store, lid).user_team.tid)
    state = state_of(env, lid)
    got = recaps.derive_weeks(mine.root, env.store.load_events(lid, 0), snap.user_team.tid, [int(k) for k in state.recaps])
    assert sorted(got) == sorted(int(k) for k in state.recaps)
    checked = 0
    for week, derived in got.items():
        stored = state.recaps[str(week)]
        assert without_stats(derived["your_game"]) == without_stats(stored["your_game"]), week
        assert derived["moves"] == stored.get("moves", []), week
        assert derived["rival"] == stored.get("rival"), week
        checked += bool(derived["your_game"] and derived["your_game"]["starters"])
    assert checked >= 14  # every regular week has a full game, not an empty one


def test_every_person_reads_their_own_game_from_the_same_week(played):
    env, lid = played
    ann, ben = tid_of(env, lid, "ann"), tid_of(env, lid, "ben")
    state = state_of(env, lid)
    met = 0
    for week in sorted(int(k) for k in state.recaps):
        a = get(env, lid, "ann", f"/recap?week={week}")["recap"]
        b = get(env, lid, "ben", f"/recap?week={week}")["recap"]
        assert a["week"] == b["week"] == week and a["scores"] == b["scores"]  # the league-wide parts are the same page
        ga, gb = a["your_game"], b["your_game"]
        for game, tid in ((ga, ann), (gb, ben)):
            if not game or game["result"] == "bye":
                continue
            assert round(sum(r["pts"] for r in game["starters"]), 2) == pytest.approx(game["your_pts"], abs=0.011)
            assert round(sum(r["pts"] for r in game["opp_starters"]), 2) == pytest.approx(game["opp_pts"], abs=0.011)
            assert game["bench"] is not None and game["optimal_pts"] >= game["your_pts"] - 1e-9 and 0 < game["efficiency"] <= 1.0001
            assert game["win_prob"] is None or 0 <= game["win_prob"] <= 1
            assert {r["is_you"] for r in a["standings"] if r["team_id"] == tid} == {tid == ann}
        if ga and gb and ga.get("opponent_id") == ben:
            met += 1
            assert gb["opponent_id"] == ann and (ga["your_pts"], ga["opp_pts"]) == (gb["opp_pts"], gb["your_pts"])
            assert {ga["result"], gb["result"]} in ({"win", "loss"}, {"tie"})
    assert met >= 1  # they play each other in a regular season of 14 games over 7 opponents


def test_the_recap_has_what_the_solo_recap_has(played):
    env, lid = played
    recap = get(env, lid, "ann", "/recap?week=3")["recap"]
    game = recap["your_game"]
    assert game["starters"] and game["opp_starters"] and "bench_pts" in game and game["mvp"]["pts"] >= max(r["pts"] for r in game["starters"] if r["player"]) - 1e-9
    assert recap["standings"] and recap["scores"] and recap["awards"] and "waivers" in recap and "injuries" in recap and recap["kind"] == "regular"
    assert all(r["player"] is None or r["player"]["name"] for r in game["starters"])
    assert [i for i in recap["injuries"] if i["is_yours"]] == [i for i in recap["injuries"] if i["team_id"] == tid_of(env, lid, "ann")]


def test_the_rival_line_and_moves_belong_to_the_seat_that_reads_them(played):
    env, lid = played
    snap = core.get_snapshot(env.store, lid)
    events = env.store.load_events(lid, 0)
    state = state_of(env, lid)
    owner = snap.user_team.tid
    owner_lines = {l["text"] for rc in state.recaps.values() for l in (rc.get("moves") or [])} | {rc["rival"]["text"] for rc in state.recaps.values() if rc.get("rival")}
    assert owner_lines  # the engine wrote some, for the snapshot's own team
    shown = 0
    for user in ("ann", "ben"):
        tid = tid_of(env, lid, user)
        mine = gview.viewer_snap(snap, lid, tid, {}, state)
        derived = recaps.derive_weeks(mine.root, events, tid, range(1, 15))
        for week in range(1, 15):
            recap = get(env, lid, user, f"/recap?week={week}")["recap"]
            assert recap.get("moves") == (derived[week]["moves"] or None) and recap.get("rival") == derived[week]["rival"]
            if recap.get("rival"):
                assert recap["your_game"]["opponent_id"] == recap["rival"]["team_id"]
                shown += 1
            for line in recap.get("moves") or []:
                assert line["text"].startswith("Your ")
            if tid != owner and recap["week"] in (1, 2, 3):
                assert not (set(l["text"] for l in recap.get("moves") or []) | {(recap.get("rival") or {}).get("text")}) & owner_lines - {None}
    assert shown >= 1  # somebody met their rival in 14 weeks


def test_awards_are_the_leagues_and_name_the_teams_the_viewer_may_see(midway):
    env, lid = midway
    recap = get(env, lid, "ann", "/recap?week=2")["recap"]
    items = recap["awards"]
    assert {i["key"] for i in items} & {"player_of_week", "best_manager"}
    names = {r["team_id"]: r["name"] for r in recap["standings"]}
    assert all(i["team_name"] == names[i["team_id"]] for i in items)
    assert get(env, lid, "ben", "/recap?week=2")["recap"]["awards"] == items  # the same awards for everyone
    tid = tid_of(env, lid, "ben")
    out = env.client.post(f"/v1/sim/leagues/{lid}/report-name", json={"team_id": tid, "reason": "spam"}, headers=hdr("ann")).json()
    assert out["ok"], out
    after = json.dumps(get(env, lid, "ann", "/recap?week=2")["recap"])
    assert "Ben FC" not in after and "Ben FC" in json.dumps(get(env, lid, "ben", "/recap?week=2")["recap"])


def test_head_to_head_and_rivals_are_filled_for_every_seat(played, midway):
    env, lid = played
    snap = core.get_snapshot(env.store, lid)
    state = state_of(env, lid)
    for user in ("ann", "ben"):
        tid = tid_of(env, lid, user)
        book = gview.viewer_state(gview.viewer_snap(snap, lid, tid, {}, state), state, tid, {}).h2h_user
        played_against = {o for h in state.history for g in h["games"] if tid in (g["home"], g["away"]) for o in (g["home"], g["away"]) if o != tid}
        assert set(book) == played_against and len(book) >= 6
        assert sum(r["w"] + r["l"] + r["t"] for r in book.values()) == sum(1 for h in state.history for g in h["games"] if tid in (g["home"], g["away"]))
        other = next(t for t in snap.tids if t != tid and t not in (tid_of(env, lid, "ann"), tid_of(env, lid, "ben")))
        assert other in book  # against an AI team too
    env, lid = midway
    for user in ("ann", "ben"):
        arc = get(env, lid, user, "/home")["arc"]
        assert arc["rivals"] and arc["rivals_since"] == {"season_no": 1, "week": 1}
        assert sum(r["games"] for r in arc["rivals"]) == 3 and all(r["name"] for r in arc["rivals"])
        assert arc["awards"]  # the league's weekly awards, for every seat


# ------------------------------------------------------------------------------- the season pages


def test_the_final_page_is_the_solo_one_for_each_person(played):
    env, lid = played
    state = state_of(env, lid)
    seen = {}
    for user in ("ann", "ben"):
        tid = tid_of(env, lid, user)
        body = get(env, lid, user, "/result")
        result = body["result"]
        seen[user] = result
        row = next(r for r in result["final_standings"] if r["team_id"] == tid)
        assert result["user"]["team_id"] == tid and result["user"]["wins"] == row["wins"] and result["user"]["rank"] == row["rank"]
        assert result["grade"]["letter"] and body["game"]["grade_letter"] == result["grade"]["letter"] and body["game"]["you"]["team_id"] == tid
        assert result["review"] and result["review"]["awards"] is not None and result["weeks"] and result["decisions_that_mattered"] is not None
        assert result["champion"]["team_id"] == state.champion and result["seed"] is None
        assert [w["opponent"] for w in result["weeks"]][:1] and len(result["weeks"]) >= 14
        draft = result["draft"]
        assert draft["rank"] >= 1 and (draft["best_pick"] is None or draft["best_pick"]["team_id"] == tid)
        assert all(d["kind"] in ("trade", "waiver", "lineup") for d in result["decisions_that_mattered"])
    assert seen["ann"]["user"] != seen["ben"]["user"] and seen["ann"]["weeks"] != seen["ben"]["weeks"]
    table = lambda r: [{**row, "is_you": None} for row in r["final_standings"]]  # noqa: E731
    assert table(seen["ann"]) == table(seen["ben"])  # the league's table is one table, marked for whoever reads it
    assert [r["team_id"] for r in seen["ann"]["final_standings"] if r["is_you"]] == [tid_of(env, lid, "ann")]


def test_a_persons_pickups_are_their_decisions_and_nobody_elses(played):
    env, lid = played
    events = env.store.load_events(lid, 0)
    state = state_of(env, lid)
    snap = core.get_snapshot(env.store, lid)
    for user, expect in (("ann", True), ("ben", False)):
        tid = tid_of(env, lid, user)
        mine = gview.viewer_snap(snap, lid, tid, {}, state)
        trades, waivers = game_result._decision_candidates(mine, state, recaps.seat_log(events, tid, season_over=True))
        assert not trades
        assert all(res["payload"]["team"] == tid and res["payload"]["ok"] for _, res in waivers)
        assert bool(waivers) is expect  # ann won the claim ben lost (a bid of 60 over 5): it is her decision, and his lost one is not a move
    # The same candidates for ann read from the unfiltered log would be the same set: nobody else's pickup is hers.
    mine = gview.viewer_snap(snap, lid, tid_of(env, lid, "ann"), {}, state)
    assert game_result._decision_candidates(mine, state, recaps.seat_log(events, tid_of(env, lid, "ann"))) == game_result._decision_candidates(
        mine, state, recaps.seat_log(events, tid_of(env, lid, "ann"), season_over=True))


def test_the_lineup_decisions_are_each_seats_own_misses(played):
    env, lid = played
    for user in ("ann", "ben"):
        tid = tid_of(env, lid, user)
        result = get(env, lid, user, "/result")["result"]
        for d in result["decisions_that_mattered"]:
            if d["kind"] != "lineup":
                continue
            game = get(env, lid, user, f"/recap?week={d['week']}")["recap"]["your_game"]
            assert game["optimal_pts"] - game["your_pts"] == pytest.approx(float(d["title"].split(": ")[1].split(" ")[0]), abs=0.11)
            assert tid_of(env, lid, user) == tid


def test_wrapped_is_each_persons_own_deck(played, midway):
    env, lid = played
    ann = get(env, lid, "ann", "/wrapped")["wrapped"]
    ben = get(env, lid, "ben", "/wrapped")["wrapped"]
    assert ann["partial"] is False and ann["team_name"] == "Ann FC" and ben["team_name"] == "Ben FC"
    letter = get(env, lid, "ann", "/result")["result"]["grade"]["letter"]
    grade = next(c for c in ann["cards"] if c["id"] == "grade")
    assert letter in json.dumps(grade["data"]) and all(not c["locked"] for c in ann["cards"])
    assert {c["id"]: c["data"] for c in ann["cards"]} != {c["id"]: c["data"] for c in ben["cards"]}
    env2, lid2 = midway
    so_far = get(env2, lid2, "ann", "/wrapped")["wrapped"]
    assert so_far["partial"] is True and so_far["team_name"] == "Ann FC"


def test_the_result_waits_for_the_end_and_the_capabilities_say_what_is_on(midway, played):
    env, lid = midway
    body = get(env, lid, "ann", "/result")
    assert body["ok"] and body["reason"] == "not_complete" and "result" not in body
    caps = get(env, lid, "ann", "")["capabilities"]
    assert caps["can_recap"] is True and caps["can_review"] is True
    assert (caps["can_advance"], caps["can_undo"], caps["can_skip"], caps["can_revert"]) == (False, False, False, False)
    done_env, done = played
    assert get(done_env, done, "ann", "")["capabilities"]["can_recap"] is True
    assert get(env, lid, "ann", "/wrapped")["ok"]


def test_a_week_that_was_not_played_has_no_recap(midway):
    env, lid = midway
    out = get(env, lid, "ann", "/recap?week=9")
    assert out["reason"] == "no_recap" and out["recap"] is None
    assert get(env, lid, "ann", "/recap")["recap"]["week"] == 3  # the last one played, by default


# ------------------------------------------------------------------------------------- privacy


def test_other_peoples_private_moves_never_reach_the_log_a_season_page_reads(played):
    env, lid = played
    ann, ben = tid_of(env, lid, "ann"), tid_of(env, lid, "ben")
    events = env.store.load_events(lid, 0)
    log = recaps.seat_log(events, ann, season_over=True)
    private = ("waiver_claim", "waiver_cancel", "draft_queue", "block_set", "auto_manage_set", "inbox_offer", "inbox_response")
    for ev in log:
        p = ev["payload"]
        if ev["type"] in private:
            assert ev["actor"] == "user" and p.get("team", ann) == ann, ev  # only this person's own
        if ev["type"] == "waiver_result" and not p.get("ok"):
            assert p["team"] == ann
    assert any(e["type"] == "waiver_claim" and e["actor"] == ben for e in events)  # he did queue one, and it is not in ann's log
    assert not any(e["type"] in private and e["actor"] == ben for e in log)
    assert len(log) < len(events)
    # Every team's lineups are history once the season is over (the counterfactual needs every real score), but not before.
    assert any(e["type"] == "lineup_set" and e["payload"]["team"] == ben for e in log)
    assert not any(e["type"] == "lineup_set" and e["payload"]["team"] == ben for e in recaps.seat_log(events, ann))
    assert [e for e in log if e["type"] in ("draft_complete", "league_start")][0]["payload"]["recap"]["your_team"]["team_id"] == ann


def test_nothing_one_person_queues_changes_another_persons_recap_or_wrapped(midway):
    env, lid = midway
    before = {p: get(env, lid, "ann", p) for p in ("/recap?week=2", "/recap", "/wrapped", "/home", "/league")}
    pid = free(env, lid, "ben", last=1)["items"][0]["id"]
    assert claim(env, lid, "ben", pid, bid=41)["ok"]
    from tests.test_sim_league_game import worst_starter_swap

    assert worst_starter_swap(env, lid, "ben")[0]["ok"]
    after = {p: get(env, lid, "ann", p) for p in before}
    assert after == before
    assert '"bid": 41' not in json.dumps(after)


def test_a_lost_claim_is_in_nobodys_recap_but_its_owners(midway):
    env, lid = midway
    pid = free(env, lid, "ben", last=1)["items"][0]["id"]
    assert claim(env, lid, "ben", pid, bid=5)["ok"] and claim(env, lid, "ann", pid, bid=60)["ok"]
    tick(env, lid)
    ann_lost = [w for w in get(env, lid, "ann", "/recap")["recap"]["waivers"] if not w["ok"]]
    ben_lost = [w for w in get(env, lid, "ben", "/recap")["recap"]["waivers"] if not w["ok"]]
    assert ann_lost == [] and len(ben_lost) == 1 and ben_lost[0]["is_you"]


def test_the_other_persons_game_in_my_recap_is_the_lineup_they_played_not_one_they_queued(midway):
    """My opponent's starters are the lineup that scored in that week (history). The one they queue for the next week is not in any week's recap."""

    env, lid = midway
    from tests.test_sim_league_game import worst_starter_swap

    before = get(env, lid, "ann", "/recap?week=3")["recap"]
    assert worst_starter_swap(env, lid, "ben")[0]["ok"]
    assert get(env, lid, "ann", "/recap?week=3")["recap"] == before


# ------------------------------------------------------------------------------- what stays as it was


def test_real_nfl_leagues_and_gauntlet_pools_have_no_season_pages_here(midway):
    env, lid = midway
    for change in ({"real_season": 2026}, {"variant": "gauntlet"}):
        row = env.store.get(lid)
        env.store.set_league(lid, {k: row.get(k) for k in change} | change)
        for path in ("/recap", "/result", "/wrapped"):
            out = get(env, lid, "ann", path)
            assert out["ok"] is False and out["reason"] == "not_available", (change, path)
        env.store.set_league(lid, {k: row.get(k) for k in change})


def test_the_answers_a_person_had_before_keep_their_shape(midway):
    env, lid = midway
    recap = get(env, lid, "ann", "/recap")["recap"]
    assert {"week", "kind", "round", "your_game", "scores", "standings", "waivers", "transactions", "injuries", "playoffs", "season_complete", "champion", "next_week"} <= set(recap)
    assert get(env, lid, "ann", "/recap")["also_played"] == []


# ------------------------------------------------------------------------------------ cheap


def test_a_recap_is_one_pass_over_the_log_and_one_evaluator(midway, monkeypatch):
    env, lid = midway
    events = env.store.load_events(lid, 0)
    snap, mine = viewer(env, lid, tid_of(env, lid, "ann"))
    folds, evaluators = [], []
    real_apply, real_eval = recaps.apply_event, recaps.Evaluator
    monkeypatch.setattr(recaps, "apply_event", lambda *a: (folds.append(1), real_apply(*a))[1])
    monkeypatch.setattr(recaps, "Evaluator", lambda *a, **k: (evaluators.append(1), real_eval(*a, **k))[1])
    got = recaps.derive_weeks(mine.root, events, tid_of(env, lid, "ann"), [2])
    assert sorted(got) == [2] and len(folds) == len(events) and len(evaluators) == 1
    folds.clear(), evaluators.clear()
    recaps.derive_weeks(mine.root, events, tid_of(env, lid, "ann"), [1, 2, 3])
    assert len(folds) == len(events) and len(evaluators) == 3  # one pass whatever the number of weeks: one evaluator per week asked for
    folds.clear()
    assert recaps.derive_weeks(mine.root, events, tid_of(env, lid, "ann"), []) == {} and not folds


def test_a_played_week_is_worked_out_once_and_the_log_is_folded_only_when_it_is_missing(midway, monkeypatch):
    env, lid = midway
    recaps.clear(), gview.clear()
    folds = []
    real = recaps.derive_weeks
    monkeypatch.setattr(recaps, "derive_weeks", lambda *a, **k: (folds.append(a[3]), real(*a, **k))[1])
    first = get(env, lid, "ann", "/recap?week=2")
    assert folds == [[2]]
    for _ in range(3):
        assert get(env, lid, "ann", "/recap?week=2") == first
    from tests.test_sim_league_game import worst_starter_swap

    assert worst_starter_swap(env, lid, "ben")[0]["ok"]  # the log grew, and a played week does not change: it is not folded again
    assert get(env, lid, "ann", "/recap?week=2")["recap"] == first["recap"]
    assert folds == [[2]]
    get(env, lid, "ann", "/recap?week=3")
    assert folds == [[2], [3]]  # only the week that is missing
    get(env, lid, "ben", "/recap?week=2")
    assert folds == [[2], [3], [2]]  # and a seat's weeks are its own


def test_the_season_pages_never_replay_a_season(played, monkeypatch):
    env, lid = played
    recaps.clear(), gview.clear()
    boom = lambda *a, **k: (_ for _ in ()).throw(AssertionError("a season was replayed"))  # noqa: E731
    monkeypatch.setattr(game_result, "replay_game", boom)
    monkeypatch.setattr(game_engine, "advance", boom)
    monkeypatch.setattr(game_engine, "run_week", boom)
    folds = []
    real = recaps.apply_event
    monkeypatch.setattr(recaps, "apply_event", lambda *a: (folds.append(1), real(*a))[1])
    reads = []
    real_load = env.store.load_events
    monkeypatch.setattr(env.store, "load_events", lambda *a, **k: (reads.append(a), real_load(*a, **k))[1])
    n_events = len(real_load(lid, 0))
    body = get(env, lid, "ann", "/result")
    assert body["result"]["grade"]["letter"]
    weeks = len(state_of(env, lid).recaps)
    assert len(folds) == n_events  # all the weeks of the season in ONE pass of the log
    assert len(reads) <= 2 * 3  # the log is read a bounded number of times (the page's own memo, the loaded state), never once per week
    assert weeks >= 14
    folds.clear()
    assert get(env, lid, "ann", "/result") == body and not folds  # the second read is the memo
    get(env, lid, "ann", "/wrapped")
    assert not folds  # Wrapped reuses the weeks the result already derived


def test_reads_write_nothing_on_a_finished_league_either(played):
    env, lid = played
    seq, rows = state_of(env, lid).seq, {k: len(v) for k, v in env.league.tables.items()}
    for path in ("/recap", "/result", "/wrapped", "/recap?week=5"):
        get(env, lid, "ann", path)
        assert get(env, lid, "stranger", path)["reason"] == "league_not_found"
    assert state_of(env, lid).seq == seq and {k: len(v) for k, v in env.league.tables.items()} == rows


def test_the_leagues_log_replays_exactly_as_before(played):
    """The derivation reads the log and never changes what it stores: a fold of the whole log with the stored snapshot reproduces the loaded state."""

    env, lid = played
    snap = core.get_snapshot(env.store, lid)
    rebuilt = GameState(snap)
    for ev in env.store.load_events(lid, 0):
        apply_event(rebuilt, snap, ev)
    assert rebuilt.digest() == state_of(env, lid).digest()
