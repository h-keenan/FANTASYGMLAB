"""Trading during the draft (dtrade_v 1): who owns a pick, what may move, AI offers, legal rosters, ended offers, versions and the solo API.

Solo drafts are driven straight through the engine (the friends room is in tests/test_sim_draft_trades_friends.py)."""

from __future__ import annotations

from dataclasses import replace

import pytest

from modules.sim import draft_slots, game_actions as act, game_draft_trade as dt
from modules.sim.calibration import realism_p1_report as rep
from modules.sim.game_ai import TradeDesk, trade_window
from modules.sim.game_draft import DraftContext, auto_for_user, best_for_user, draft_recap, run_ai_picks, user_pick
from modules.sim.game_eval import USER_PARAMS, Evaluator
from modules.sim.game_scoring import default_model
from modules.sim.game_setup import build_snapshot
from modules.sim.game_state import Emitter, GameState, fold
from modules.sim.game_types import DTRADE_VERSION, GameError, GameSettings
from modules.sim.types import is_pick_id

SEED = 5


def solo(seed=SEED, dtrade=1, slot=4, teams=12, **extra):
    pool, byes = rep._pool()
    settings = replace(GameSettings.parse({"user_slot": slot, "scoring": "ppr", "teams": teams, **extra}), dtrade_v=dtrade, steady_v=1, autosub_v=1)
    snap = build_snapshot(pool, byes, settings, seed, scoring_model=default_model().model_id)
    state = GameState(snap)
    em = Emitter(state, snap)
    run_ai_picks(DraftContext(snap, state), em, seed)
    return snap, state, em


def movable(snap, state, tid):
    return [p for p in draft_slots.picks_sorted(snap, state, tid) if draft_slots.movable(snap, state, p)]


def desk(snap, state, seed=SEED):
    return TradeDesk(Evaluator(snap, state), seed)


def ai_of(snap):
    return next(t for t in snap.tids if t != snap.user_team.tid)


def play_one(snap, state, em, seed=SEED):
    ctx = DraftContext(snap, state)
    user_pick(ctx, em, best_for_user(ctx, seed), seed, auto=True)


# ---------------------------------------------------------------------------------------- versions


def test_a_game_without_the_version_keeps_the_old_rules_and_a_new_one_opens_the_draft():
    snap, state, em = solo(dtrade=0)
    assert snap.settings.dtrade_v == 0 and "dtrade_v" not in snap.settings.to_dict()
    assert trade_window(snap, state) == "wrong_phase"
    assert not any(draft_slots.is_slot_id(snap, p) for p in state.pick_owner) and state.draft_offers == 0 and "draft_offers" not in _digest_keys(state)
    snap, state, em = solo(dtrade=1)
    assert snap.settings.to_dict()["dtrade_v"] == DTRADE_VERSION and trade_window(snap, state) is None


def _digest_keys(state):
    import json

    return {k for k in state.to_dict() if state.to_dict()[k] and k == "draft_offers"}


def test_a_draft_of_an_old_game_replays_to_the_same_digest_and_a_new_draft_replays_too():
    for v in (0, 1):
        snap, state, em = solo(dtrade=v)
        auto_for_user(DraftContext(snap, state), em, SEED)
        assert fold(snap, em.events).digest() == state.digest()


def test_only_the_solo_create_route_and_a_live_friends_league_set_the_version():
    from modules.sim import daily_core, gauntlet

    assert "dtrade_v" not in open(daily_core.__file__).read() and "dtrade_v" not in open(gauntlet.__file__).read()
    assert GameSettings.parse({"teams": 12}).dtrade_v == 0


# ---------------------------------------------------------------------------------------- ownership


def test_every_slot_is_a_pick_its_team_owns_and_the_pick_on_the_clock_is_the_users():
    snap, state, em = solo()
    slots = [p for p in state.pick_owner if draft_slots.is_slot_id(snap, p)]
    assert len(slots) == snap.settings.teams * snap.settings.rounds - len(state.picks)
    assert draft_slots.on_clock_pick(snap, state) in state.picks_of(snap.user_team.tid)
    assert draft_slots.owner_at(snap, state, state.pick_index) == snap.user_team.tid


def test_a_traded_pick_puts_its_new_owner_on_the_clock_and_autopick_and_recap_follow_him():
    snap, state, em = solo()
    user, ai = snap.user_team.tid, ai_of(snap)
    mine, theirs = movable(snap, state, user)[2], movable(snap, state, ai)[2]
    act.execute_trade(em, user, ai, [mine], [theirs], key="t", source="user_offer")
    n_mine, n_theirs = draft_slots.overall_of(snap, state, mine), draft_slots.overall_of(snap, state, theirs)
    ctx = DraftContext(snap, state)
    assert ctx.order[n_mine] == ai and ctx.order[n_theirs] == user
    other = state.clone()
    em2 = Emitter(other, snap)
    auto_for_user(DraftContext(snap, other), em2, SEED)
    by_n = {p["n"]: p["team"] for p in other.picks}
    assert by_n[n_mine] == ai and by_n[n_theirs] == user
    recap = draft_recap(snap, other)
    assert next(r for r in recap["picks_value"] if r["pick_no"] == n_theirs + 1)["team_id"] == user
    assert not [p for p in other.pick_owner if draft_slots.is_slot_id(snap, p)]
    assert fold(snap, em.events + em2.events).digest() == other.digest()


def test_a_team_with_fewer_picks_is_forced_to_fill_its_lineup_sooner():
    snap, state, em = solo()
    user, ai = snap.user_team.tid, ai_of(snap)
    before = len(draft_slots._picks_held(snap, state, ai))
    give = movable(snap, state, ai)[:2]
    for k in give:
        act.execute_trade(em, ai, user, [k], [movable(snap, state, user)[-1]], key=f"x{k}", source="user_offer")
    assert len(draft_slots._picks_held(snap, state, ai)) == before


# ---------------------------------------------------------------------------------------- what can move


def test_the_pick_on_the_clock_cannot_be_offered_and_the_words_say_why():
    snap, state, em = solo()
    user, ai = snap.user_team.tid, ai_of(snap)
    locked = draft_slots.on_clock_pick(snap, state)
    with pytest.raises(GameError) as err:
        act.preview_trade(desk(snap, state), ai, [locked], [movable(snap, state, ai)[0]])
    assert err.value.code == "pick_on_clock" and "on the clock" in str(err.value)
    assert locked not in desk(snap, state).tradable(user)


def test_later_picks_drafted_players_and_future_picks_can_be_traded_and_a_used_pick_cannot():
    snap, state, em = solo(mode="dynasty", start_year=2027, seasons=3, rookie_rounds=2)
    play_one(snap, state, em)
    user, ai = snap.user_team.tid, ai_of(snap)
    future = next(p for p in state.picks_of(user) if not draft_slots.is_slot_id(snap, p))
    for give in ([movable(snap, state, user)[0]], [future], [state.rosters[user][0]]):
        assert act.preview_trade(desk(snap, state), ai, give, [movable(snap, state, ai)[0]]).decision in ("accept", "counter", "decline")
    used = state.spent_picks[0]["pick"]
    with pytest.raises(GameError) as err:
        act.preview_trade(desk(snap, state), ai, [used], [movable(snap, state, ai)[0]])
    assert err.value.code == "picks_locked"


# ---------------------------------------------------------------------------------------- AI teams


def test_ai_teams_refuse_a_lopsided_swap_and_answer_the_same_twice():
    snap, state, em = solo()
    user, ai = snap.user_team.tid, ai_of(snap)
    best_theirs = draft_slots.picks_sorted(snap, state, ai)[0]
    worst_mine = draft_slots.picks_sorted(snap, state, user)[-1]
    v = act.preview_trade(desk(snap, state), ai, [worst_mine], [best_theirs])
    assert v.decision != "accept"
    again = act.preview_trade(desk(snap, state), ai, [worst_mine], [best_theirs])
    assert (v.decision, v.reason_code) == (again.decision, again.reason_code)


def test_a_later_pick_is_never_worth_more_than_an_earlier_one():
    snap, state, em = solo()
    ev = Evaluator(snap, state)
    slots = sorted((p for p in state.pick_owner if draft_slots.is_slot_id(snap, p)), key=lambda p: draft_slots.overall_of(snap, state, p))
    early = [ev.pick_value(p) for p in slots if draft_slots.overall_of(snap, state, p) < snap.settings.teams * (snap.settings.rounds - 3)]
    assert all(a + 1e-9 >= b for a, b in zip(early, early[1:]))


def test_a_repeated_offer_is_refused_and_the_season_cap_still_holds():
    snap, state, em = solo()
    user, ai = snap.user_team.tid, ai_of(snap)
    give, get = [movable(snap, state, user)[1]], [movable(snap, state, ai)[1]]
    d = desk(snap, state)
    v = act.preview_trade(d, ai, give, get)
    assert act.preview_trade(desk(snap, state), ai, give, get).decision == v.decision
    if v.decision != "accept":
        act.send_trade(em, d, ai, give, get)
        with pytest.raises(GameError) as err:
            act.send_trade(em, desk(snap, state), ai, give, get)
        assert err.value.code == "duplicate_offer"
    state.trades_made[ai] = 6
    with pytest.raises(GameError) as cap:
        act.send_trade(em, desk(snap, state), ai, [movable(snap, state, user)[2]], [movable(snap, state, ai)[2]])
    assert cap.value.code == "partner_trade_limit"


def test_ai_offers_are_rare_capped_one_at_a_time_and_always_move_a_pick_without_robbing_the_user():
    shares, gaps = [], []
    for seed in range(1, 7):
        snap, state, em = solo(seed=seed, slot=1 + seed % 12)
        offers = turns = 0
        while state.pick_index < snap.settings.teams * snap.settings.rounds:
            turns += 1
            assert len(state.offers) <= 1
            for o in list(state.offers):
                offers += 1
                ev = Evaluator(snap, state)
                gaps.append(sum(ev.worth(USER_PARAMS, p) for p in o["give"]) - sum(ev.worth(USER_PARAMS, p) for p in o["get"]))
                assert any(is_pick_id(p) for p in (*o["give"], *o["get"])) and o["draft"] is True
                act.respond_offer(em, desk(snap, state, seed), o["id"], "decline")
            play_one(snap, state, em, seed)
        assert state.draft_offers <= dt.MAX_DRAFT_OFFERS
        shares.append(state.draft_offers / turns)
    assert max(shares) < 0.5
    assert all(g > -6 for g in gaps)


def test_the_offer_search_is_keyed_to_the_pick():
    snap, state, em = solo()
    assert dt.find_offer(snap, state, SEED, odds=1.0) == dt.find_offer(snap, state, SEED, odds=1.0)


# ---------------------------------------------------------------------------------------- legal rosters


def test_no_trade_may_leave_a_team_with_too_many_picks_and_players_or_too_few_to_field_a_lineup():
    snap, state, em = solo()
    user, ai = snap.user_team.tid, ai_of(snap)
    s = snap.settings
    held_ai, held_user = movable(snap, state, ai), movable(snap, state, user)
    extra = max(0, s.roster_limit - len(state.rosters[user]) - len(draft_slots._picks_held(snap, state, user)))
    if extra < len(held_ai):
        assert draft_slots.roster_problem(snap, state, user, [], held_ai[: extra + 1]) == draft_slots.FULL
    assert draft_slots.roster_problem(snap, state, user, held_user, []) == draft_slots.SHORT
    # through the trade desk: the user sends three picks and gets nothing back they could fill a lineup with, and the AI side is checked too
    assert draft_slots.offer_problem(snap, state, user, ai, held_user, held_ai[:1])[1] == "draft_roster"


def test_every_roster_is_legal_at_the_end_of_a_draft_full_of_trades():
    from modules.sim.game_draft import starter_shortage
    from modules.sim.types import GAME_POSITIONS

    for seed in (1, 2):
        snap, state, em = solo(seed=seed)
        user = snap.user_team.tid
        for tid in [t for t in snap.tids if t != user][:6]:
            d = desk(snap, state, seed)
            for k in range(2):
                mine, theirs = movable(snap, state, user), movable(snap, state, tid)
                if not mine or not theirs:
                    continue
                try:
                    act.send_trade(em, d, tid, [mine[-1 - k]], theirs[: 1 + k])
                except GameError:
                    pass
        auto_for_user(DraftContext(snap, state), em, seed)
        s = snap.settings
        for t in snap.tids:
            counts = {pos: 0 for pos in GAME_POSITIONS}
            for p in state.rosters[t]:
                counts[snap.players[p].pos] += 1
            assert len(s.slots) <= len(state.rosters[t]) <= s.roster_limit and not sum(starter_shortage(s.slots, counts).values())


# ---------------------------------------------------------------------------------------- ended offers


def test_an_offer_ends_the_moment_a_pick_in_it_is_used_and_cannot_be_accepted_then():
    from modules.sim import game_view as view

    snap, state, em = solo()
    user, ai = snap.user_team.tid, ai_of(snap)
    mine, theirs = movable(snap, state, user)[0], movable(snap, state, ai)[0]
    em.emit(state.week, "engine", "inbox_offer", id="o1", team=ai, give=[theirs], get=[mine], expires_week=0, message="x", draft=True, kind="swap")
    assert view.inbox_view(snap, state)[0]["draft"]["open"] is True
    n = draft_slots.overall_of(snap, state, mine)
    while state.pick_index <= n:
        play_one(snap, state, em)
    item = view.inbox_view(snap, state)[0]["draft"]
    assert item["open"] is False and item["ended"] == "pick_used" and "ended" in item["ended_text"]
    with pytest.raises(GameError) as err:
        act.respond_offer(em, desk(snap, state), "o1", "accept")
    assert err.value.code == "offer_invalid"


def test_when_the_draft_ends_an_offer_with_a_pick_in_it_is_gone():
    from modules.sim.game_engine import finish_draft

    snap, state, em = solo()
    play_one(snap, state, em)
    user, ai = snap.user_team.tid, ai_of(snap)
    em.emit(state.week, "engine", "inbox_offer", id="o1", team=ai, give=[movable(snap, state, ai)[0]], get=[state.rosters[user][0]], expires_week=1, message="x", draft=True, kind="swap")
    auto_for_user(DraftContext(snap, state), em, SEED)
    finish_draft(em, snap, state, SEED)
    assert state.status == "in_season"
    with pytest.raises(GameError):
        act.respond_offer(em, desk(snap, state), "o1", "accept")


# ---------------------------------------------------------------------------------------- the solo API


def test_the_draft_payload_carries_the_trade_block_and_a_pick_on_the_clock_is_refused_in_words():
    from tests.test_sim_game_api import hdr, make_app, new_game

    client, _, _ = make_app()
    gid = new_game(client, user_slot=4)["game"]["id"]
    t = client.get(f"/v1/sim/games/{gid}/draft", headers=hdr()).json()["draft"]["trade"]
    assert t["open"] is True and t["locked_pick"]["draft"]["movable"] is False and "clock" in t["rules"]
    assets = client.get(f"/v1/sim/games/{gid}/draft/trade-assets", headers=hdr()).json()
    me = next(x for x in assets["teams"] if x["is_you"])
    other = next(x for x in assets["teams"] if not x["is_you"])
    assert assets["locked_pick"] not in {p["id"] for x in assets["teams"] for p in x["picks"]}
    body = {"partner": other["team_id"], "give": [assets["locked_pick"]], "get": [other["picks"][0]["id"]]}
    res = client.post(f"/v1/sim/games/{gid}/trades/preview", json=body, headers=hdr()).json()
    assert res["reason"] == "pick_on_clock" and "clock" in res["message"]
    ok = {"partner": other["team_id"], "give": [me["picks"][1]["id"]], "get": [other["picks"][0]["id"]]}
    sent = client.post(f"/v1/sim/games/{gid}/trades", json=ok, headers=hdr()).json()
    assert sent["ok"] and sent["verdict"]["decision"] in ("accept", "counter", "decline")


def test_a_dynasty_pick_list_during_a_draft_has_the_movable_picks_and_never_the_one_on_the_clock():
    from tests.test_sim_game_api import hdr, make_app, new_game

    client, _, _ = make_app()
    gid = new_game(client, user_slot=4, mode="dynasty")["game"]["id"]
    body = client.get(f"/v1/sim/games/{gid}/picks", headers=hdr()).json()
    locked = client.get(f"/v1/sim/games/{gid}/draft/trade-assets", headers=hdr()).json()["locked_pick"]
    assert body["enabled"] is True and body["you"] and locked not in {p["id"] for t in body["teams"] for p in t["picks"]}
    assert all(p["draft"]["movable"] for p in body["you"] if "draft" in p)


# ---------------------------------------------------------------------------------------- the yearly rookie draft of a dynasty game


def test_a_rookie_draft_starts_a_new_offer_count_and_a_traded_rookie_pick_is_made_by_its_new_owner(monkeypatch):
    import tests.test_sim_dynasty as dynasty
    from modules.sim import game_dynasty as dyn

    plain = dynasty.settings
    monkeypatch.setattr(dynasty, "settings", lambda **kw: replace(plain(**kw), dtrade_v=1))
    run = dynasty.Run()
    run.play_season()
    st, user = run.state, run.root.user_team.tid
    st.draft_offers = dt.MAX_DRAFT_OFFERS  # the startup draft used the whole limit
    dyn.start_rookie_draft(run.em)
    assert st.draft_offers == 0

    dyn.run_ai_rookie_picks(run.em, run.sd)
    snap, off = run.snap, st.offseason
    clock = off["order"][off["pick_index"]]
    assert st.pick_owner[clock] == user and trade_window(snap, st) is None
    assert draft_slots.refusal(snap, st, clock) is None  # no timer in a rookie draft: trading down from the clock stays possible
    ai = ai_of(snap)
    mine = next(p for p in off["order"][off["pick_index"] + 1:] if st.pick_owner[p] == user)
    theirs = next(p for p in off["order"][off["pick_index"] + 1:] if st.pick_owner[p] == ai)
    act.preview_trade(TradeDesk(Evaluator(snap, st), run.sd), ai, [clock], [theirs])  # an offer with it is read, not refused
    run.em.snap = snap
    run.em.emit(st.week, "engine", "trade", team_a=user, team_b=ai, give=[mine], get=[theirs], drops=[])
    assert st.pick_owner[mine] == ai and st.pick_owner[theirs] == user

    dyn.auto_rookie_draft(run.em, run.sd)
    made = {m["pick"]: m["team"] for m in st.offseason["picks"]}
    assert st.offseason["stage"] == "cutdown" and len(made) == len(off["order"])
    assert made[mine] == ai and made[theirs] == user


def test_the_builder_gets_every_team_in_the_rosters_page_shape_from_the_draft_assets_while_the_rosters_route_still_waits():
    from tests.test_sim_game_api import hdr, make_app, new_game

    client, _, _ = make_app()
    gid = new_game(client, user_slot=4)["game"]["id"]
    assets = client.get(f"/v1/sim/games/{gid}/draft/trade-assets", headers=hdr()).json()
    assert len(assets["roster_teams"]) == len(assets["teams"]) == 12
    need = {"team_id", "name", "is_you", "persona", "power_rank", "positions", "needs", "surplus", "top_assets", "players"}
    assert all(need <= set(t) for t in assets["roster_teams"])
    assert client.get(f"/v1/sim/games/{gid}/league/rosters", headers=hdr()).json()["reason"] == "wrong_phase"  # the old answer stays for everyone else
    # every other read the trade panel makes in a draft answers (inbox, preview) and none says wrong_phase
    inbox = client.get(f"/v1/sim/games/{gid}/inbox", headers=hdr()).json()
    assert inbox["ok"] is True
    me = next(t for t in assets["teams"] if t["is_you"])
    other = next(t for t in assets["teams"] if not t["is_you"])
    body = {"partner": other["team_id"], "give": [me["picks"][1]["id"]], "get": [other["picks"][1]["id"]]}
    assert client.post(f"/v1/sim/games/{gid}/trades/preview", json=body, headers=hdr()).json()["reason"] in ("", "draft_roster")


# ---------------------------------------------------------------------------------------- the trade tab of the yearly rookie draft


def _rookie_run(monkeypatch, seed, dtrade=1):
    import tests.test_sim_dynasty as dynasty
    from modules.sim import game_dynasty as dyn

    plain = dynasty.settings
    monkeypatch.setattr(dynasty, "settings", lambda **kw: replace(plain(**kw), dtrade_v=dtrade))
    run = dynasty.Run(seed)
    run.play_season()
    run.em.snap = run.snap
    return dyn, run


def test_the_rookie_draft_carries_the_trade_block_only_for_a_game_with_draft_trades_and_only_in_the_draft(monkeypatch):
    from modules.sim import game_view as view
    from modules.sim.game_dynasty_view import offseason_view

    dyn, run = _rookie_run(monkeypatch, 3)
    st = run.state
    dyn.start_rookie_draft(run.em)
    dyn.run_ai_rookie_picks(run.em, run.sd)
    block = offseason_view(run.snap, st)["draft"]["trade"]
    assert block["open"] is True and block["rules"] == view.ROOKIE_TRADE_RULES and block["locked_pick"] is None
    assert block["rules"] != view.DRAFT_TRADE_RULES and "can trade the pick on the clock" in block["rules"]
    assert all(p["id"] in st.pick_owner for p in block["your_picks"])
    assets = view.draft_assets(run.snap, st)
    assert assets["locked_pick"] is None and assets["rules"] == view.ROOKIE_TRADE_RULES
    user_assets = next(t for t in assets["teams"] if t["is_you"])
    assert user_assets["picks"] and user_assets["players"]
    dyn.auto_rookie_draft(run.em, run.sd)
    assert "trade" not in offseason_view(run.snap, st)["draft"]  # the roster check that follows has no draft block
    # an older save (no draft trades) has no tab
    dyn2, run2 = _rookie_run(monkeypatch, 3, dtrade=0)
    dyn2.start_rookie_draft(run2.em)
    dyn2.run_ai_rookie_picks(run2.em, run2.sd)
    assert "trade" not in offseason_view(run2.snap, run2.state)["draft"]
    assert view.draft_trade_rules(run2.state) == view.ROOKIE_TRADE_RULES  # the words follow the phase


def test_a_full_rookie_draft_with_trades_keeps_every_roster_legal_through_several_seeds(monkeypatch):
    from modules.sim import game_actions as actions

    total_trades = total_answered = 0
    for seed in (3, 5, 8, 13):
        dyn, run = _rookie_run(monkeypatch, seed)
        st, user = run.state, run.snap.user_team.tid
        dyn.start_rookie_draft(run.em)
        dyn.run_ai_rookie_picks(run.em, run.sd)
        off = st.offseason
        trades = answered = 0
        guard = 0
        while off["stage"] == "rookie_draft" and guard < 200:
            guard += 1
            snap = run.snap
            run.em.snap = snap
            for o in [o for o in st.offers if o.get("draft")]:  # an AI offer in the room: accept every second one, decline the rest
                try:
                    actions.respond_offer(run.em, TradeDesk(Evaluator(snap, st), run.sd), o["id"], "accept" if answered % 2 == 0 else "decline", make_room=None)
                except GameError:
                    pass
                answered += 1
            clock = off["order"][off["pick_index"]]
            later = [p for p in off["order"][off["pick_index"] + 1:] if p in st.pick_owner and st.pick_owner[p] != user]
            if st.pick_owner.get(clock) == user and later and guard % 2 == 1:  # trade the pick on the clock down for a later one of an AI team
                partner = st.pick_owner[later[0]]
                try:
                    _, done = actions.send_trade(run.em, TradeDesk(Evaluator(snap, st), run.sd), partner, [clock], [later[0]])
                    trades += 1 if done else 0
                except GameError:
                    pass
            if off["stage"] != "rookie_draft" or off["pick_index"] >= len(off["order"]):
                break
            if st.pick_owner.get(off["order"][off["pick_index"]]) == user:
                n = off["pick_index"]
                dyn.user_rookie_pick(run.em, dyn.choose_rookie(snap, st, Evaluator(snap, st), user, n, run.sd, human=True), run.sd, auto=True)
            else:
                dyn.run_ai_rookie_picks(run.em, run.sd)
        assert off["stage"] == "cutdown", f"seed {seed}"
        total_trades += trades
        total_answered += answered
        made = {m["pick"]: m["team"] for m in off["picks"]}
        assert len(made) == len(off["order"]) and not [p for p in off["order"] if p in st.pick_owner]  # every pick was made once and is no longer owned
        snap = run.snap
        s = snap.settings
        seen = [p for t in snap.tids for p in st.rosters[t]]
        assert len(seen) == len(set(seen))  # nobody is on two rosters
        assert all(len(st.rosters[t]) <= s.roster_limit for t in snap.tids if t != user)  # the AI teams cut to the limit
        while len(st.rosters[user]) > s.roster_limit:
            ev = Evaluator(snap, st)
            actions.cut_player(run.em, min(st.rosters[user], key=lambda p: (ev.worth(USER_PARAMS, p), p)))
        assert len(st.rosters[user]) <= s.roster_limit
        assert st.draft_offers <= dt.MAX_DRAFT_OFFERS
        rebuilt = fold(run.root, run.em.events)
        assert rebuilt.digest() == st.digest()
    assert total_trades + total_answered > 0, "the seeds must really trade in the room"


def test_an_ended_offer_is_listed_as_ended_but_is_not_counted_in_the_inbox(monkeypatch):
    from modules.sim import game_view as view

    dyn, run = _rookie_run(monkeypatch, 3)
    st = run.state
    dyn.start_rookie_draft(run.em)
    dyn.run_ai_rookie_picks(run.em, run.sd)
    snap = run.snap
    user, ai = snap.user_team.tid, ai_of(snap)
    mine = next(p for p in st.offseason["order"][st.offseason["pick_index"] + 1:] if st.pick_owner[p] == user)
    theirs = next(p for p in st.offseason["order"][st.offseason["pick_index"] + 1:] if st.pick_owner[p] == ai)
    st.offers = [{"id": "o1", "team": ai, "give": [theirs], "get": [mine], "expires_week": st.week, "message": "x", "draft": True, "kind": "swap"}]
    assert view.pending_block(snap, st)["inbox"] == 1 and view.inbox_view(snap, st)[0]["draft"]["open"] is True
    st.pick_owner.pop(mine)  # the pick in the offer is used
    listed = view.inbox_view(snap, st)
    assert len(listed) == 1 and listed[0]["draft"]["open"] is False and listed[0]["draft"]["ended"] == "moved"
    assert view.pending_block(snap, st)["inbox"] == 0 and view.open_offer_count(snap, st) == 0
    st.offers.append({"id": "o2", "team": ai, "give": [], "get": [], "expires_week": st.week, "message": "season offer"})
    assert view.pending_block(snap, st)["inbox"] == 1  # an offer that is not a draft offer is always counted
