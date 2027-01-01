"""A shared league read through the solo game's screens: same payloads, one member's seat, nothing another person queued."""

from __future__ import annotations

import json

import pytest

from modules.sim import league_game_view as gview
from modules.sim import league_core as core
from modules.sim.game_eval import Evaluator
from modules.sim.game_state import GameState, apply_event
from modules.sim.league_store import parse_time
from tests.test_sim_commissioner import cmd
from tests.test_sim_friend_leagues import hdr, state_of, tid_of
from tests.test_sim_friend_waivers import claim, free, league, tick

ROUTES = ("", "/home", "/lineup", "/players?page_size=40", "/league", "/league/rosters", "/recap")


def get(env, lid, user, path):
    r = env.client.get(f"/v1/sim/leagues/{lid}/game{path}", headers=hdr(user))
    assert r.status_code == 200, (path, r.text)
    return r.json()


def everything(env, lid, user):
    """Every payload a screen reads for this member: the routes above, every team, and a few players and histories."""

    out = {p or "/": get(env, lid, user, p) for p in ROUTES}
    for tid in sorted(out["/league/rosters"]["teams"], key=lambda t: t["team_id"]):
        out[f"/teams/{tid['team_id']}"] = get(env, lid, user, f"/teams/{tid['team_id']}")
        out[f"/teams/{tid['team_id']}/history"] = get(env, lid, user, f"/teams/{tid['team_id']}/history")
    for pid in [p["id"] for p in out["/players?page_size=40"]["items"][:5]]:
        out[f"/players/{pid}"] = get(env, lid, user, f"/players/{pid}")
        out[f"/players/{pid}/history"] = get(env, lid, user, f"/players/{pid}/history")
    return out


@pytest.fixture()
def bidding():
    env, code, lid = league("bidding", 100)
    tick(env, lid)  # one week played: there is a recap, and the week after it is open for claims
    return env, lid


def worst_starter_swap(env, lid, user):
    """A lineup change by one person: a starter goes to the bench and a bench player of the same position takes his slot."""

    mine = env.client.get(f"/v1/sim/leagues/{lid}/lineup", headers=hdr(user)).json()
    slots = [[s["slot"], s["player"]["id"] if s["player"] else None] for s in mine["slots"]]
    for i, s in enumerate(mine["slots"]):
        same = [b["id"] for b in mine["bench"] if s["player"] and b["pos"] == s["player"]["pos"]]
        if same:
            old, slots[i][1] = slots[i][1], same[0]
            return cmd(env, user, lid, "lineup", slots=slots), old
    raise AssertionError("no bench player fits a starting slot")


def test_the_screens_read_the_solo_payloads_from_the_members_own_seat(bidding):
    env, lid = bidding
    a = get(env, lid, "ann", "")
    assert a["ok"] and a["game"]["you"]["team_id"] == tid_of(env, lid, "ann") and a["game"]["status"] == "in_season"
    b = get(env, lid, "ben", "")
    assert b["game"]["you"]["team_id"] == tid_of(env, lid, "ben") != a["game"]["you"]["team_id"]
    assert a["game"]["you"]["name"] == "Ann FC" and b["game"]["you"]["name"] == "Ben FC"
    home = get(env, lid, "ann", "/home")
    assert home["ok"] and "checklist" in home and home["achievements"] == {"items": [], "counts": {}}
    assert [s["player"] is None or s["player"]["id"] for s in get(env, lid, "ann", "/lineup")["slots"]]
    page = get(env, lid, "ann", "/players?page_size=10&status=available")
    assert page["ok"] and page["items"] and page["queued_claims"] == []
    one = get(env, lid, "ann", f"/players/{page['items'][0]['id']}")
    assert one["ok"]
    assert get(env, lid, "ann", "/league")["ok"]


def test_the_capabilities_say_what_this_game_cannot_do(bidding):
    env, lid = bidding
    caps = get(env, lid, "ann", "")["capabilities"]
    assert (caps["kind"], caps["can_advance"], caps["can_undo"], caps["can_skip"], caps["can_revert"]) == ("league", False, False, False, False)
    assert caps["waiver_kind"] == "bidding" and caps["budget_total"] == 100 and caps["budget_left"] == 100
    assert caps["next_game_at"] and caps["commands_close_at"] and caps["closed"] is False
    assert caps["people_trades"] is True and caps["variant"] == "private"


def test_what_another_person_queued_never_changes_my_answers(bidding):
    env, lid = bidding
    before = everything(env, lid, "ann")
    pid = free(env, lid, "ben", last=1)["items"][0]["id"]
    done = claim(env, lid, "ben", pid, bid=37)
    assert done["ok"], done
    changed, benched = worst_starter_swap(env, lid, "ben")
    assert changed.get("ok"), changed
    after = everything(env, lid, "ann")
    assert after == before  # strict: not one field of any of ann's screens moved
    text = json.dumps(after)
    assert done["claim_id"] not in text and '"bid": 37' not in text
    mine = get(env, lid, "ben", "/players?page_size=40&status=available")
    assert [c["add"]["id"] for c in mine["queued_claims"]] == [pid]
    assert get(env, lid, "ben", "")["game"]["pending"]["claims"] == 1 and get(env, lid, "ann", "")["game"]["pending"]["claims"] == 0


def test_another_persons_lost_claim_and_hidden_name_stay_theirs(bidding):
    env, lid = bidding
    pid = free(env, lid, "ben", last=1)["items"][0]["id"]
    assert claim(env, lid, "ben", pid, bid=5)["ok"] and claim(env, lid, "ann", pid, bid=60)["ok"]
    tick(env, lid)
    for user, other in (("ann", "ben"), ("ben", "ann")):
        recap = get(env, lid, user, "/recap")["recap"]
        mine = next(t for t in get(env, lid, user, "/league/rosters")["teams"] if t["is_you"])
        assert all(w["ok"] or w["team_id"] == mine["team_id"] for w in recap["waivers"])
        assert recap["your_game"]["starters"] and recap["your_game"]["opponent_id"] != mine["team_id"]  # their own game, from their own seat
        for h in (get(env, lid, user, f"/teams/{tid_of(env, lid, other)}/history"),):
            assert h["ok"]
    ann_losses = [w for w in get(env, lid, "ann", "/recap")["recap"]["waivers"] if not w["ok"]]
    ben_losses = [w for w in get(env, lid, "ben", "/recap")["recap"]["waivers"] if not w["ok"]]
    assert ann_losses == [] and len(ben_losses) == 1 and ben_losses[0]["is_you"] is True


def test_the_other_persons_lineup_is_their_best_one_not_the_one_they_chose(bidding):
    env, lid = bidding
    snap = gview.viewer_snap(core.get_snapshot(env.store, lid), lid, tid_of(env, lid, "ann"), {}, state_of(env, lid))
    changed, _ = worst_starter_swap(env, lid, "ben")
    assert changed["ok"]
    state = state_of(env, lid)
    ben = tid_of(env, lid, "ben")
    seen = gview.viewer_state(snap, state, tid_of(env, lid, "ann"), {})
    # What he chose is in the log, not in what ann's screens are built from: they hold his best lineup, whatever he set.
    best = [list(r) for r in Evaluator(snap, state).best_lineup(state.rosters[ben], max(state.week, 1))[0]]
    assert seen.lineups[ben] == best
    assert seen.lineups[tid_of(env, lid, "ann")] == state.lineups[tid_of(env, lid, "ann")]
    assert seen.claims == [] and seen.offers == []


def test_reads_write_nothing_and_only_members_read(bidding):
    env, lid = bidding
    seq, rows = state_of(env, lid).seq, {k: len(v) for k, v in env.league.tables.items()}
    everything(env, lid, "ann")
    assert state_of(env, lid).seq == seq and {k: len(v) for k, v in env.league.tables.items()} == rows
    for path in ROUTES:
        out = env.client.get(f"/v1/sim/leagues/{lid}/game{path}", headers=hdr("stranger")).json()
        assert out["ok"] is False and out["reason"] == "league_not_found"
    assert env.client.get(f"/v1/sim/leagues/{lid}/game", headers={}).status_code == 401
    assert env.client.get(f"/v1/sim/leagues/{lid}/game/players?pos=XX", headers=hdr("ann")).status_code == 422
    assert env.client.get(f"/v1/sim/leagues/{lid}/game/players/nobody", headers=hdr("ann")).status_code == 404
    assert env.client.get(f"/v1/sim/leagues/{lid}/game/teams/nobody", headers=hdr("ann")).status_code == 404


def test_auto_set_is_the_leagues_own_lineup_command(bidding):
    env, lid = bidding
    changed, _ = worst_starter_swap(env, lid, "ann")
    assert changed["ok"]
    best = env.client.post(f"/v1/sim/leagues/{lid}/game/lineup/auto", headers=hdr("ann")).json()
    assert best["ok"], best
    state = state_of(env, lid)
    assert state.lineups[tid_of(env, lid, "ann")] == gview.best_lineup_slots(
        gview.open_view(lid, env.store.get(lid), core.get_snapshot(env.store, lid), state, tid_of(env, lid, "ann"), {}))
    assert env.client.post(f"/v1/sim/leagues/{lid}/game/lineup/auto", headers=hdr("stranger")).json()["reason"] == "league_not_found"
    env.clock[0] = parse_time(env.store.get(lid)["next_due_at"])
    assert env.client.post(f"/v1/sim/leagues/{lid}/game/lineup/auto", headers=hdr("ann")).json()["reason"] == "week_locked"
    assert get(env, lid, "ann", "")["capabilities"]["can_auto_manage"] is False


def test_gauntlet_pools_keep_their_own_pages_and_real_nfl_leagues_read_the_solo_screens():
    assert gview.is_supported({"real_season": None, "variant": "private"}) and gview.is_supported({"variant": None})
    assert gview.is_supported({"real_season": 2026, "variant": "private"})  # a real league now answers the solo shapes (see test_sim_real_league_game_view.py)
    assert not gview.is_supported({"real_season": None, "variant": "gauntlet"})


def test_a_reported_name_goes_away_at_once_though_no_week_was_played(bidding):
    """Reporting a name adds nothing to the event log, so a view kept for that log length must not keep showing the name."""

    env, lid = bidding
    tid = tid_of(env, lid, "ben")
    for path in ("/home", "/league", "/league/rosters", f"/teams/{tid}"):
        get(env, lid, "ann", path)
    assert "Ben FC" in json.dumps(get(env, lid, "ann", "/league"))
    out = env.client.post(f"/v1/sim/leagues/{lid}/report-name", json={"team_id": tid, "reason": "spam"}, headers=hdr("ann")).json()
    assert out["ok"], out
    for path in ("/home", "/league", "/league/rosters", f"/teams/{tid}"):
        assert "Ben FC" not in json.dumps(get(env, lid, "ann", path)), path
    assert "Ben FC" in json.dumps(get(env, lid, "ben", "/league"))


def test_the_team_sheet_offers_a_trade_by_the_leagues_own_rule(bidding):
    env, lid = bidding
    other = get(env, lid, "ann", f"/teams/{tid_of(env, lid, 'ben')}")
    assert other["trade"] == {"open": True, "reason": None}


def test_every_seat_has_its_own_head_to_head_book_as_the_solo_game_keeps_it(bidding):
    """Replaced: the book used to be kept for the snapshot's own seat only. Now each seat reads the book the solo fold records when that seat is
    "yours" (``apply_event`` over the whole log with the seat's own snapshot), for the stored seat and for everybody else."""

    env, lid = bidding
    tick(env, lid)
    snap = core.get_snapshot(env.store, lid)
    state = state_of(env, lid)
    events = env.store.load_events(lid, 0)
    for tid in sorted(snap.tids):
        mine = core.viewer_snapshot(snap, lid, tid)
        solo = GameState(mine)
        for ev in events:
            apply_event(solo, mine, ev)
        seen = gview.viewer_state(gview.viewer_snap(snap, lid, tid, {}, state), state, tid, {})
        assert seen.h2h_user == solo.h2h_user and seen.h2h_since == solo.h2h_since, tid
        assert seen.h2h_user, tid  # two games played: every seat has met somebody
    assert gview.viewer_state(gview.viewer_snap(snap, lid, snap.user_team.tid, {}, state), state, snap.user_team.tid, {}).h2h_user == state.h2h_user


def test_every_page_shows_the_same_projection_for_this_weeks_game(bidding):
    """Home, Team and the game summary add up the lineup the opponent is about to start, not the one it started last week."""

    env, lid = bidding
    checked = 0
    for _ in range(5):
        for user in ("ann", "ben"):
            game = get(env, lid, user, "")["game"]["this_week"]
            match, team = get(env, lid, user, "/home")["matchup"], get(env, lid, user, "/lineup")
            if match["bye"]:
                continue
            checked += 1
            assert team["opponent"]["projection"] == match["opp_projection"] == game["opponent_projection"]
            assert team["projected_total"] == match["you_projection"] == game["your_projection"]
        tick(env, lid)
    assert checked >= 5
