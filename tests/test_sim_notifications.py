"""The notification center is derived from the event log: replay-safe, capped, with a client-held read cursor."""

from __future__ import annotations

import pytest

from modules.sim import game_api, game_notifications as notif
from tests.test_sim_dynasty import H
from tests.test_sim_store_constraints import StrictBackend, client


@pytest.fixture(autouse=True)
def _fresh():
    game_api.clear_pool_cache()
    yield
    game_api.clear_pool_cache()


def _game(c):
    gid = c.post("/v1/sim/games", json={"mode": "dynasty", "teams": 8, "seasons": 3, "rookie_rounds": 2, "user_slot": 3}, headers=H).json()["game"]["id"]
    c.post(f"/v1/sim/games/{gid}/draft/auto", headers=H)
    return gid


def _get(c, gid, since=0):
    r = c.get(f"/v1/sim/games/{gid}/notifications", params={"since": since}, headers=H)
    assert r.status_code == 200, r.text
    return r.json()


def test_recap_and_offers_appear_newest_first_and_the_read_cursor_clears_unread():
    c = client(StrictBackend())
    gid = _game(c)
    c.post(f"/v1/sim/games/{gid}/advance", headers=H)
    c.post(f"/v1/sim/games/{gid}/advance", headers=H)
    body = _get(c, gid)
    kinds = [i["kind"] for i in body["items"]]
    assert "recap" in kinds
    assert [i["seq"] for i in body["items"]] == sorted((i["seq"] for i in body["items"]), reverse=True)
    assert len(body["items"]) <= notif.MAX_ITEMS
    recaps = [i for i in body["items"] if i["kind"] == "recap"]
    assert {i["headline"] for i in recaps} >= {"Week 1 recap is ready", "Week 2 recap is ready"}
    assert body["unread"] == len(body["items"])
    # marking all read = since the latest seq: nothing is unread, including the state-derived ones (stable synthetic seq)
    again = _get(c, gid, since=body["seq"])
    assert again["unread"] == 0
    assert [i["id"] for i in again["items"]] == [i["id"] for i in body["items"]]  # ids are stable (replay-safe)
    # a new week makes new items unread again
    c.post(f"/v1/sim/games/{gid}/advance", headers=H)
    after = _get(c, gid, since=body["seq"])
    assert after["unread"] >= 1
    assert any(i["headline"] == "Week 3 recap is ready" and i["seq"] > body["seq"] for i in after["items"])


def test_items_have_a_screen_to_open_and_a_week():
    c = client(StrictBackend())
    gid = _game(c)
    c.post(f"/v1/sim/games/{gid}/advance", headers=H)
    for item in _get(c, gid)["items"]:
        assert item["target"]["screen"] in ("trades", "team", "home", "players", "league", "draft", "achievements")
        assert isinstance(item["week"], int) and item["icon"] and item["headline"]


def test_the_endpoint_is_replay_safe_the_same_log_gives_the_same_items():
    c = client(StrictBackend())
    gid = _game(c)
    c.post(f"/v1/sim/games/{gid}/advance", headers=H)
    a = _get(c, gid)
    b = _get(c, gid)
    assert a["items"] == b["items"] and a["seq"] == b["seq"]


def test_derivation_from_a_played_season_covers_offers_expiries_injuries_and_the_title():
    from tests.test_sim_dynasty import Run

    run = Run()
    run.play_season()
    snap, state = run.snap, run.state
    events = [{"seq": e["seq"], "week": e["week"], "actor": e["actor"], "type": e["type"], "payload": e["payload"]} for e in run.em.events]
    out = notif.derive(snap, state, events, since=0, limit=500)
    by_kind: dict[str, list[dict]] = {}
    for item in out["items"]:
        by_kind.setdefault(item["kind"], []).append(item)
    assert len(by_kind["recap"]) >= 14
    assert by_kind["offer"], "AI offers reach the user"
    # only proposals that actually reached the inbox, worded as what they offer for what they ask
    inbox_ids = {e["payload"]["id"] for e in events if e["type"] == "inbox_offer"}
    assert {i["target"]["offer_id"] for i in by_kind["offer"]} == inbox_ids
    assert all(" offers " in i["headline"] and " for " in i["headline"] for i in by_kind["offer"])
    assert by_kind.get("offer_expired"), "unanswered offers expire at a week boundary"
    for item in by_kind.get("injury", []):
        pid = item["target"]["player_id"]
        assert state.where(snap.user_team.tid, pid) is not None  # only your own players
    assert "title" in by_kind
    # the cap and the unread count
    capped = notif.derive(snap, state, events, since=0, limit=10)
    assert len(capped["items"]) == 10 and capped["unread"] == 10
    assert notif.derive(snap, state, events, since=out["seq"])["unread"] == 0


def test_waiver_results_become_claim_items_with_the_player_and_the_real_reason():
    from tests.test_sim_dynasty import Run

    run = Run()
    snap, state = run.snap, run.state
    user = snap.user_team.tid
    won, lost = [p for p in snap.pids if p not in state.owner_map()][:2]
    events = [
        {"seq": 5, "week": 2, "actor": "user", "type": "waiver_result", "payload": {"team": user, "add": won, "drop": None, "ok": True, "reason": "", "claim_id": "c1"}},
        {"seq": 6, "week": 2, "actor": "user", "type": "waiver_result", "payload": {"team": user, "add": lost, "drop": None, "ok": False, "reason": "taken", "claim_id": "c2"}},
        {"seq": 7, "week": 2, "actor": "engine", "type": "waiver_result", "payload": {"team": next(t for t in snap.tids if t != user), "add": lost, "drop": None, "ok": True, "reason": ""}},
    ]
    items = {i["kind"]: i for i in notif.derive(snap, state, events, since=0)["items"] if i["kind"].startswith("claim_")}
    assert set(items) == {"claim_won", "claim_lost"}  # another team's claim never reaches your bell
    for kind, pid in (("claim_won", won), ("claim_lost", lost)):
        p = snap.players[pid]
        assert items[kind]["player"] == {"id": pid, "name": p.name, "pos": p.pos, "team": p.nfl_team, "headshot_id": items[kind]["player"]["headshot_id"]}
        assert items[kind]["target"]["player_id"] == pid
    assert items["claim_won"]["headline"] == f"Claim won: {snap.players[won].name}"
    assert items["claim_lost"]["reason"] == "taken" and items["claim_lost"]["headline"].endswith("(taken)")
    assert "reason" not in items["claim_won"]


class StampingBackend(StrictBackend):
    """Stamps every event like the database's created_at default does (a rising clock)."""

    clock = 0

    def insert_many(self, table, rows):
        if table == "sim_events":
            rows = [{**r, "created_at": f"2027-01-01T{StampingBackend._tick():06d}+00:00"} for r in rows]
        return super().insert_many(table, rows)

    @staticmethod
    def _tick() -> int:
        StampingBackend.clock += 1
        return StampingBackend.clock


def test_items_carry_when_they_were_written_so_a_replay_after_undo_is_told_from_what_was_read():
    StampingBackend.clock = 0
    backend = StampingBackend()
    c = client(backend)
    gid = _game(c)
    for _ in range(3):
        c.post(f"/v1/sim/games/{gid}/advance", headers=H)
    first = _get(c, gid)
    assert first["at"] and all(i["at"] for i in first["items"] if i["kind"] in ("recap", "injury"))
    recap_at = {i["seq"]: i["at"] for i in first["items"] if i["kind"] == "recap"}
    cursor = (first["seq"], first["at"])  # what a client stores after "mark all read"
    from_seq = [e["seq"] for e in backend.tables["sim_events"] if e["type"] == "advance"][1]  # weeks 2 and 3 are taken back
    # undo back to the first advance and play again: the same seq numbers come back, written later
    assert c.post(f"/v1/sim/games/{gid}/undo-sim", json={"from_seq": from_seq}, headers=H).json().get("undone"), "undo failed"
    c.post(f"/v1/sim/games/{gid}/advance", headers=H)
    after = _get(c, gid)
    replayed = [i for i in after["items"] if i["kind"] == "recap" and i["seq"] >= from_seq]
    kept = [i for i in after["items"] if i["kind"] == "recap" and i["seq"] < from_seq]
    assert replayed and all(i["at"] > cursor[1] and i["seq"] <= cursor[0] for i in replayed)  # same numbers, written later
    assert kept and all(i["at"] == recap_at[i["seq"]] and i["at"] <= cursor[1] for i in kept)  # what was read stays as it was


def test_a_store_that_does_not_stamp_events_sends_no_at_and_clients_fall_back_to_seq():
    c = client(StrictBackend())
    gid = _game(c)
    c.post(f"/v1/sim/games/{gid}/advance", headers=H)
    body = _get(c, gid)
    assert "at" not in body and all("at" not in i for i in body["items"])
