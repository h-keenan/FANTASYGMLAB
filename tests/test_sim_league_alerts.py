"""Fantasy Sim friends league alerts (modules/sim/league_alerts.py): what is said, once, to the right person, and nothing with the flag off."""

from __future__ import annotations

import re
import threading
from datetime import datetime, timedelta, timezone

import pytest

from modules.sim import draft_room, league_alerts as la
from modules.sim import league_core as core
from modules.sim.league_store import CHAT_BLOCKS, LEAGUES, InMemoryLeagueBackend, iso, parse_time
from tests.test_sim_friend_leagues import T0, code_of, hdr, join, loader, run_pass, start, state_of, tid_of
from tests.test_sim_friend_trades import league, offer, tapp
from tests.test_sim_live_draft import GO, at, draft_league

EMOJI_OR_DASH = re.compile(r"[\u2014\u2013\U0001F300-\U0001FAFF\u2600-\u27BF]")


class Phone:
    """Stands in for Expo: records what would have been pushed."""

    def __init__(self, ok=True):
        self.sent, self.ok = [], ok

    def __call__(self, tokens, title, body, data):
        self.sent.append({"tokens": list(tokens), "title": title, "body": body, "data": dict(data)})
        return self.ok

    def to(self, token, title=""):
        return [m for m in self.sent if token in m["tokens"] and (not title or m["title"] == title)]

    def games(self):
        return [m for m in self.sent if m["title"] in ("Your game was played", "Your games were played")]


@pytest.fixture(autouse=True)
def _on(monkeypatch):
    monkeypatch.setenv("SIM_ALERTS_ENABLED", "1")
    monkeypatch.setattr(la, "RUN_ASYNC", False)
    la._HANDLED.clear()
    la.clear_cache()
    yield
    la._HANDLED.clear()
    la.clear_cache()


@pytest.fixture
def phone(monkeypatch):
    p = Phone()
    monkeypatch.setattr(la, "expo_send", p)
    return p


def give_phones(env, *users, quiet=False):
    for u in users:
        env.league.insert("push_tokens", {"expo_push_token": f"ExponentPushToken[{u}]", "user_id": u, "platform": "ios", "timezone": "America/New_York"})
        env.league.insert("user_settings", {"user_id": u, "settings": {"notification_prefs": {"quiet_hours_enabled": quiet}}})


def play_night(env, lid):
    due = parse_time(env.store.get(lid)["next_due_at"])
    env.clock[0] = due + timedelta(seconds=30)
    return run_pass(env, env.clock[0])


def log_rows(env):
    rows, _ = env.league.select("push_notification_log")
    return rows


def friends_league(env=None):
    env, _code, lid = league(env=env or tapp(), people=(("ann", "Ann FC"), ("ben", "Ben FC")))
    give_phones(env, "host", "ann", "ben")
    return env, lid


# ------------------------------------------------------------------ the flag


def test_with_the_flag_off_nothing_is_written_sent_or_listed(monkeypatch, phone):
    monkeypatch.setenv("SIM_ALERTS_ENABLED", "")
    env, lid = friends_league()
    out = play_night(env, lid)
    assert "alerts" not in out and phone.sent == [] and log_rows(env) == []
    assert la.feed(env.store, "ann", env.clock[0]) == [] and la.after_pass(env.store, env.clock[0]) == {}


# ------------------------------------------------------------------ a game was played


def test_everyone_is_told_their_own_result_with_the_score(phone):
    env, lid = friends_league()
    out = play_night(env, lid)
    assert out["errors"] == []
    assert len(phone.games()) == 3
    for user in ("host", "ann", "ben"):
        (msg,) = phone.to(f"ExponentPushToken[{user}]", "Your game was played")
        assert msg["title"] == "Your game was played"
        assert re.fullmatch(r"You (won|lost|tied) \d+\.\d to \d+\.\d against .+\.", msg["body"]), msg["body"]
        assert msg["data"]["url"] == f"/sim-leagues/{lid}" and msg["data"]["screen"] == "SimLeagueDetail" and msg["data"]["params"] == {"id": lid}
        assert msg["data"]["category"] == "sim_leagues" and not EMOJI_OR_DASH.search(msg["title"] + msg["body"])
    assert len([r for r in log_rows(env) if ":game:" in r["recommendation_id"]]) == 3


def test_a_second_pass_or_a_second_call_sends_nothing_more(phone):
    env, lid = friends_league()
    play_night(env, lid)
    la._HANDLED.clear()  # as if another process ran the same recovery look
    again = la.after_pass(env.store, env.clock[0])
    assert again["sent"] == 0 and len(phone.games()) == 3
    run_pass(env, env.clock[0] + timedelta(seconds=10))
    assert len(phone.games()) == 3


def test_two_processes_at_once_send_one_message(phone):
    env, lid = friends_league()
    play_night(env, lid)
    mine = la.game_alerts(env.store, env.store.get(lid), env.clock[0], only="ann")
    assert len(mine) == 1
    phone.sent.clear()
    env.league.tables["push_notification_log"] = []
    gate = threading.Barrier(8)
    results = []

    def go():
        gate.wait()
        results.append(la.deliver(env.store, mine, env.clock[0]))

    threads = [threading.Thread(target=go) for _ in range(8)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sum(r["sent"] for r in results) == 1 and len(phone.sent) == 1


def test_several_games_for_one_person_are_one_message(phone):
    env, lid1 = friends_league()
    env, _code, lid2 = league(env=env, people=(("ann", "Ann Two"), ("ben", "Ben Two")))
    due = max(parse_time(env.store.get(i)["next_due_at"]) for i in (lid1, lid2))
    env.clock[0] = due + timedelta(seconds=30)
    out = run_pass(env, env.clock[0])
    assert out["errors"] == []
    (msg,) = phone.to("ExponentPushToken[ann]", "Your games were played")
    assert "2 leagues" in msg["body"] and msg["data"]["url"] == "/sim-leagues"
    assert phone.to("ExponentPushToken[ann]", "Your game was played") == []
    assert len([r for r in log_rows(env) if r["user_id"] == "ann" and ":game:" in r["recommendation_id"]]) == 2  # one claim for each game, one message


def test_a_seat_nobody_holds_hears_nothing_and_an_old_finished_league_stays_silent(phone):
    env, lid = friends_league()
    assert env.client.post(f"/v1/sim/leagues/{lid}/commissioner/teams/{tid_of(env, lid, 'ben')}/hand-to-ai", headers=hdr("host")).json()["ok"]
    play_night(env, lid)
    assert len(phone.games()) == 2 and phone.to("ExponentPushToken[ben]") == []
    env.store.set_league(lid, {"status": "cancelled"})
    assert la.after_pass(env.store, env.clock[0]) == {"claimed": 0, "sent": 0, "failed": 0, "skipped": 0}
    env.store.set_league(lid, {"status": "complete"})
    assert la.game_alerts(env.store, env.store.get(lid), env.clock[0] + timedelta(hours=1)) == []  # finished before this pass: silent


def play_to_the_end(env, lid):
    for _ in range(40):
        before = len(env.store.ticks(lid))
        play_night(env, lid)
        if env.store.get(lid)["status"] == "complete":
            return before
    raise AssertionError("the league never finished")


def test_the_final_game_tells_everyone_how_the_season_ended_and_opens_the_season_review(phone):
    env, lid = friends_league()
    phone.sent.clear()
    play_to_the_end(env, lid)
    finals = [m for m in phone.sent if m["title"] == "The season is over"]
    assert sorted(m["tokens"][0] for m in finals) == sorted(f"ExponentPushToken[{u}]" for u in ("host", "ann", "ben"))
    for m in finals:
        assert re.fullmatch(r"(You won \d+\.\d to \d+\.\d against .+ and you are the champion\.|You lost \d+\.\d to \d+\.\d to .+ in the final\.|The season is over\. .+ won the title\.)( The AI GM is running your team and you can take it back\.)?",
                            m["body"]), m["body"]
        assert m["data"]["url"] == f"/sim-leagues/{lid}/season" and m["data"]["screen"] == "SimLeagueSeason" and m["data"]["params"] == {"id": lid}
        assert not EMOJI_OR_DASH.search(m["body"])
    again = len(phone.sent)
    la._HANDLED.clear()
    la.after_pass(env.store, env.clock[0])
    assert len(phone.sent) == again  # once
    assert any(i["link"].endswith("/season") for i in la.feed(env.store, "ann", env.clock[0]))


def test_a_person_whose_ai_gm_took_over_still_hears_once_a_day_with_a_second_sentence(phone):
    from modules.sim import friend_commissioner as fc

    env, lid1 = friends_league()
    env, _code, lid2 = league(env=env, people=(("ann", "Ann Two"), ("ben", "Ben Two")))
    for lid in (lid1, lid2):
        assert fc._autopilot(env.store, lid, tid_of(env, lid, "ben"))
        assert env.store.member(lid, "ben")["status"] == "active"
    due = max(parse_time(env.store.get(i)["next_due_at"]) for i in (lid1, lid2))
    env.clock[0] = due + timedelta(seconds=30)
    run_pass(env, env.clock[0])
    mine = phone.to("ExponentPushToken[ben]")
    assert len(mine) == 1 and len([r for r in log_rows(env) if r["user_id"] == "ben" and ":away:" in r["recommendation_id"]]) == 1
    assert "Your game" in mine[0]["title"]
    one = la.game_alerts(env.store, env.store.get(lid1), env.clock[0], only="ben")
    assert one[0].body.endswith(" The AI GM is running your team and you can take it back.") and one[0].user_id == "ben" and not EMOJI_OR_DASH.search(one[0].body)


def test_somebody_taking_an_open_seat_after_the_start_tells_the_commissioner(phone):
    env, lid = friends_league()
    snap = core.get_snapshot(env.store, lid)
    held = {str(m["tid"]) for m in env.store.members([lid])[lid]}
    open_tid = next(t for t in snap.tids if t not in held)
    assert env.client.post(f"/v1/sim/leagues/{lid}/commissioner/teams/{open_tid}/open", headers=hdr("host")).json()["ok"]
    give_phones(env, "cat")
    phone.sent.clear()
    code = env.store.get(lid).get("code") or code_of_league(env, lid)
    out = env.client.post(f"/v1/sim/lobbies/{code}/join", json={"team_name": "Cat FC"}, headers=hdr("cat")).json()
    assert out["ok"], out
    (msg,) = phone.to("ExponentPushToken[host]", "Someone joined your league")
    assert msg["body"].startswith("Cat") or " joined " in msg["body"]
    assert msg["data"]["url"] == f"/sim-leagues/{lid}" and phone.to("ExponentPushToken[cat]") == []


def code_of_league(env, lid):
    rows, _ = env.lobby.select("sim_lobbies", filters={"id": lid})
    return rows[0]["code"]


# ------------------------------------------------------------------ friends


def _friend_rig(monkeypatch, phone):
    from tests.test_sim_friends import IDS, Rig

    monkeypatch.setenv("FRIENDS_ENABLED", "1")
    monkeypatch.setenv("USERNAMES_ENABLED", "1")
    rig = Rig("ann", "ben")
    for u in ("ann", "ben"):
        rig.backend.insert("push_tokens", {"expo_push_token": f"ExponentPushToken[{u}]", "user_id": IDS[u], "platform": "ios", "timezone": "America/New_York"})
        rig.backend.insert("user_settings", {"user_id": IDS[u], "settings": {"notification_prefs": {"quiet_hours_enabled": False}}})
    return rig, IDS


def test_a_friend_request_and_its_acceptance_are_told_once_each_and_a_blocked_or_closed_person_is_not(monkeypatch, phone):
    from modules.sim import friends

    rig, IDS = _friend_rig(monkeypatch, phone)
    assert rig.send("ann", "ben")["ok"]
    (msg,) = phone.to("ExponentPushToken[ben]")
    assert msg["title"] == "Friend request" and msg["body"].endswith(" sent you a friend request.") and not msg["body"].startswith("Someone")
    assert msg["data"]["screen"] == "Friends" and msg["data"]["params"] == {"tab": "friends"} and msg["data"]["url"] == "/friends?tab=friends"
    assert rig.send("ann", "ben")["ok"] and len(phone.sent) == 1  # asking again says and sends nothing more
    items = la.feed(rig.store, IDS["ben"], datetime.now(timezone.utc))
    assert any(i["title"] == "Friend request" for i in items)
    assert friends.accept_request(rig.store, IDS["ben"], {"username": "Foxden"}, datetime.now(timezone.utc))["ok"]
    (back,) = phone.to("ExponentPushToken[ann]")
    assert back["title"] == "Friend request accepted" and back["body"].endswith(" accepted your friend request.")
    rig.add("cy")
    rig.backend.insert("push_tokens", {"expo_push_token": "ExponentPushToken[cy]", "user_id": IDS["cy"], "platform": "ios", "timezone": "America/New_York"})
    rig.backend.insert("user_settings", {"user_id": IDS["cy"], "settings": {"notification_prefs": {"quiet_hours_enabled": False}}})
    rig.backend.insert(CHAT_BLOCKS, {"blocker_id": IDS["cy"], "blocked_id": IDS["ann"], "created_at": "x"})
    assert la.friend_request_alert(rig.store, IDS["ann"], IDS["cy"], "t") is None  # a blocked pair, either way
    assert la.friend_request_alert(rig.store, IDS["cy"], IDS["ann"], "t") is None
    rig.add("dee")
    assert friends.set_allow_requests(rig.store, IDS["dee"], False, datetime.now(timezone.utc))["ok"]
    assert la.friend_request_alert(rig.store, IDS["ann"], IDS["dee"], "t") is None  # "requests off"


def test_a_league_invite_tells_the_friend_once_and_opens_the_lobby(monkeypatch, phone):
    rig, IDS = _friend_rig(monkeypatch, phone)
    rig.befriend("ann", "ben")
    phone.sent.clear()
    lobby = rig.lobby("ann")
    command = "cmd-invite-0001"
    assert rig.invite("ann", lobby, ["Nightowl"], command)["results"][0]["result"] == "invited"
    (msg,) = phone.to("ExponentPushToken[ben]")
    assert msg["title"] == "League invite" and msg["body"] == "Foxden invited you to Thursday Lights."
    assert msg["data"]["screen"] == "SimLobbyDetail" and msg["data"]["params"] == {"code": lobby["code"]} and not EMOJI_OR_DASH.search(msg["body"])
    assert rig.invite("ann", lobby, ["Nightowl"], command)["ok"] and len(phone.sent) == 1  # the same command twice: once
    assert la.invite_alert(rig.store, {**lobby, "started_at": "x"}, IDS["ann"], IDS["ben"], "t") is None



def test_the_person_can_turn_the_group_off_and_quiet_hours_hold_the_push_but_not_the_list(phone):
    env, lid = friends_league()
    env.league.update("user_settings", filters={"user_id": "ann"}, values={"settings": {"push_categories": {"sim_leagues": False}}})
    env.league.update("user_settings", filters={"user_id": "ben"}, values={"settings": {"notification_prefs": {"quiet_hours_enabled": True, "quiet_start": 0, "quiet_end": 23}}})
    play_night(env, lid)
    assert [m["tokens"] for m in phone.games()] == [["ExponentPushToken[host]"]]
    assert "Your game was played" in [i["title"] for i in la.feed(env.store, "ann", env.clock[0])]


def test_a_push_that_could_not_leave_is_tried_again_and_a_broken_one_never_stops_the_pass(phone, monkeypatch):
    env, lid = friends_league()
    phone.ok = False
    out = play_night(env, lid)
    assert out["errors"] == [] and out["alerts"]["failed"] >= 3
    assert [r for r in log_rows(env) if ":game:" in r["recommendation_id"]] == []  # nothing was sent, so nothing counts as told
    phone.ok, phone.sent = True, []
    la._HANDLED.clear()
    la.after_pass(env.store, env.clock[0])
    assert len(phone.games()) == 3
    boom = lambda *a, **k: (_ for _ in ()).throw(RuntimeError("down"))  # noqa: E731
    monkeypatch.setattr(la, "game_alerts", boom)
    env.clock[0] += timedelta(hours=26)
    assert run_pass(env, env.clock[0])["errors"] == []


# ------------------------------------------------------------------ a trade offer


def test_the_person_an_offer_is_for_is_told_who_and_what_and_the_sender_is_not(phone):
    env, lid = friends_league()
    out = offer(env, lid, "ann", "ben")
    assert out["ok"], out
    (msg,) = phone.to("ExponentPushToken[ben]")
    assert msg["title"] == "You got a trade offer" and msg["body"].startswith("Ann FC offered ") and " for your " in msg["body"]
    assert msg["data"]["screen"] == "SimLeagueTrades" and msg["data"]["url"] == f"/sim-leagues/{lid}/trades" and not EMOJI_OR_DASH.search(msg["body"])
    assert phone.to("ExponentPushToken[ann]") == []
    assert len(phone.sent) == 1


def test_a_blocked_persons_offer_makes_no_alert(phone):
    env, lid = friends_league()
    env.league.insert(CHAT_BLOCKS, {"blocker_id": "ben", "blocked_id": "ann", "created_at": "x"})
    assert offer(env, lid, "ann", "ben")["ok"]
    assert phone.sent == [] and la.feed(env.store, "ben", env.clock[0]) == []


def test_the_list_shows_the_offer_until_it_is_answered_and_opens_the_trades_page(phone):
    env, lid = friends_league()
    sent = offer(env, lid, "ann", "ben")
    items = la.feed(env.store, "ben", env.clock[0])
    assert [i["title"] for i in items] == ["You got a trade offer"]
    row = items[0]
    assert row["link"] == f"/sim-leagues/{lid}/trades" and row["sim_screen"] == "SimLeagueTrades" and row["source"] == "Fantasy Sim leagues" and row["read"] is False
    assert la.feed(env.store, "ann", env.clock[0]) == []
    la.clear_cache()
    env.client.post(f"/v1/sim/leagues/{lid}/trades/{sent['trade_id']}/decline", json={"command_id": "declinecmd1", "expected_week": 1}, headers=hdr("ben"))
    assert la.feed(env.store, "ben", env.clock[0]) == []


# ------------------------------------------------------------------ someone joined


def test_the_commissioner_is_told_when_somebody_joins_and_a_blocked_person_is_not_announced(phone):
    from tests.test_sim_friend_leagues import make_app

    env = make_app(league_backend=InMemoryLeagueBackend(trades=True))
    give_phones(env, "host", "ann", "cat")
    code = code_of(env)
    assert join(env, code, "ann", "Ann FC")["ok"]
    (msg,) = phone.to("ExponentPushToken[host]")
    assert msg["title"] == "Someone joined your league" and msg["body"].startswith("Ann FC joined ")
    assert msg["data"]["screen"] == "SimLobbyDetail" and msg["data"]["params"] == {"code": code}
    assert phone.to("ExponentPushToken[ann]") == []
    env.league.insert(CHAT_BLOCKS, {"blocker_id": "host", "blocked_id": "cat", "created_at": "x"})
    assert join(env, code, "cat", "Cat FC")["ok"] and len(phone.sent) == 1
    from modules.sim.league_store import LeagueStore

    rows = la._lobby_feed(LeagueStore(env.lobby), "host", datetime.now(timezone.utc))  # (the lobbies live in the lobby tables of this test's two stores)
    assert [r.body.split(" joined ")[0] for r in rows] == ["Ann FC", "Cat FC"]  # (the block list is in the league tables, which this lobby store does not see)


# ------------------------------------------------------------------ the draft


def test_the_draft_is_announced_before_it_starts_and_the_person_on_the_clock_is_told(phone):
    env, lid, users = draft_league()
    give_phones(env, *users)
    users = users[:12]
    at(env, GO - timedelta(minutes=10))
    core.run_pass(env.store, env.clock[0], loader, open_weekly=False)
    soon = [m for m in phone.sent if m["title"] == "Your draft is about to start"]
    assert len(soon) == 12 and all(m["data"]["screen"] == "SimLeagueDraft" for m in soon)
    core.run_pass(env.store, env.clock[0], loader, open_weekly=False)
    assert len([m for m in phone.sent if m["title"] == "Your draft is about to start"]) == 12
    at(env, GO + timedelta(seconds=5))
    league_row = env.store.get(lid)
    snap = core.get_snapshot(env.store, lid)
    from modules.sim import live_draft

    state = live_draft.evaluate(env.store, league_row, snap, env.clock[0])
    clock_msgs = [m for m in phone.sent if m["title"] == "You are on the clock"]
    tid = draft_room.on_clock(state, snap)
    held = [u for u in users if tid_of(env, lid, u) == tid]
    assert len(clock_msgs) == len(held)
    assert all(m["body"].startswith("Pick 1 is yours.") for m in clock_msgs)


# ------------------------------------------------------------------ the spare timer


def test_the_spare_timer_runs_only_when_the_server_timer_has_stopped_and_only_once(monkeypatch):
    env, lid = friends_league()
    monkeypatch.setattr(la, "_CATCH", {"last": 0.0})
    ran = []
    due = parse_time(env.store.get(lid)["next_due_at"])
    assert la.maybe_catch_up(env.store, due + timedelta(seconds=20), runner=lambda: ran.append(1)) is False  # a healthy timer: seconds late is normal
    la._CATCH["last"] = 0.0
    assert la.maybe_catch_up(env.store, due + timedelta(minutes=10), runner=lambda: ran.append(1)) is True
    assert la.maybe_catch_up(env.store, due + timedelta(minutes=10), runner=lambda: ran.append(1)) is False  # not again inside the gap
    assert ran == [1]
    monkeypatch.setenv("SIM_ALERTS_ENABLED", "")
    la._CATCH["last"] = 0.0
    assert la.maybe_catch_up(env.store, due + timedelta(days=1), runner=lambda: ran.append(2)) is False


def test_the_spare_timer_plays_the_late_game_and_the_alerts_still_go_out_once(phone, monkeypatch):
    env, lid = friends_league()
    monkeypatch.setattr(la, "_CATCH", {"last": 0.0})
    due = parse_time(env.store.get(lid)["next_due_at"])
    env.clock[0] = due + timedelta(seconds=70)
    assert la.maybe_catch_up(env.store, env.clock[0], runner=lambda: core.run_pass(env.store, env.clock[0], loader, open_weekly=False)) is True
    assert len(phone.games()) == 3
    la._HANDLED.clear()
    la.after_pass(env.store, env.clock[0])
    assert len(phone.games()) == 3


def test_the_bell_source_adds_rows_with_read_marks_and_never_raises(phone):
    env, lid = friends_league()
    offer(env, lid, "ann", "ben")
    source = la.alert_source(lambda: env.league, lambda: env.clock[0])
    rows = source({"id": "ben"}, 6, [lid])
    assert [r["title"] for r in rows] == ["You got a trade offer"] and rows[0]["read"] is False
    env.league.insert("mobile_alert_reads", {"user_id": "ben", "league_id": lid, "alert_key": rows[0]["alert_key"]})
    la.clear_cache()
    assert source({"id": "ben"}, 6, [lid])[0]["read"] is True
    assert la.alert_source(lambda: (_ for _ in ()).throw(RuntimeError("x")))({"id": "ben"}, 6, []) == []


# ------------------------------------------------------------------ the service's alerts list


def test_the_alerts_route_answers_exactly_as_before_without_a_source_and_puts_the_rows_first_with_one(monkeypatch):
    from types import SimpleNamespace

    from services import mobile_api_service as svc

    request = SimpleNamespace(path_params={"league_id": "L1"})
    news = {"ok": True, "items": [{"alert_key": "n1", "read": False}], "reason": "", "roundup_notice": None}
    monkeypatch.setattr(svc, "_league_alerts_core", lambda *a, **k: news)
    monkeypatch.setattr(svc, "_ALERT_SOURCES", [])
    assert svc.get_league_alerts(request, "L1", 12, {"id": "ben"}) is news  # nothing registered: the very same answer
    row = {"alert_key": "s1", "read": False, "published_ts": 5}
    monkeypatch.setattr(svc, "_ALERT_SOURCES", [lambda user, limit, ids: [row], lambda user, limit, ids: 1 / 0])
    out = svc.get_league_alerts(request, "L1", 12, {"id": "ben"})
    assert [i["alert_key"] for i in out["items"]] == ["s1", "n1"] and out["reason"] == ""
    empty = {"ok": True, "items": [], "reason": "empty_roster"}
    monkeypatch.setattr(svc, "_league_alerts_core", lambda *a, **k: empty)
    monkeypatch.setattr(svc, "_ALERT_SOURCES", [lambda user, limit, ids: []])
    assert svc.get_league_alerts(request, "L1", 12, {"id": "ben"}) is empty


def test_the_toggle_exists_only_while_the_flag_is_on_at_start(monkeypatch):
    import importlib

    from modules import push_triggers

    try:
        assert "sim_leagues" in importlib.reload(push_triggers).TOGGLEABLE_PUSH_CATEGORIES
        monkeypatch.setenv("SIM_ALERTS_ENABLED", "")
        assert "sim_leagues" not in importlib.reload(push_triggers).TOGGLEABLE_PUSH_CATEGORIES
    finally:
        monkeypatch.setenv("SIM_ALERTS_ENABLED", "")
        importlib.reload(push_triggers)
