"""The account export includes the person's own Fantasy Sim data, and only theirs."""

from __future__ import annotations

import json

from modules import account_store

ME, ANN, BOB = "u-me", "u-ann", "u-bob"


class Tables:
    """A tiny stand-in for the service role reader: rows by table, filtered the way PostgREST would."""

    def __init__(self, tables, fail=()):
        self.tables, self.fail, self.asked = tables, set(fail), []

    def select(self, table, *, filters=None, order="", limit=0):
        self.asked.append((table, dict(filters or {})))
        if table in self.fail:
            return [], f"{table}: boom"
        rows = list(self.tables.get(table, []))
        for key, want in (filters or {}).items():
            if str(want).startswith("in.("):
                keep = str(want)[4:-1].split(",")
                rows = [r for r in rows if str(r.get(key)) in keep]
            else:
                rows = [r for r in rows if str(r.get(key)) == str(want)]
        return (rows[:limit] if limit else rows), ""


def world():
    return {
        "sim_usernames": [
            {"user_id": ME, "status": "active", "display": "MeMe", "review": "none", "chosen_at": "t", "changed_at": None},
            {"user_id": ANN, "status": "active", "display": "AnnA", "review": "none"},
            {"user_id": BOB, "status": "active", "display": "BobB", "review": "hidden"},
        ],
        "sim_age_checks": [{"user_id": ME, "result": "13_plus", "checked_on": "2026-01-01", "rule_version": 1}, {"user_id": ANN, "result": "under_13", "checked_on": "2026-01-02", "rule_version": 1}],
        "sim_league_members": [
            {"league_id": "L1", "user_id": ME, "tid": "t1", "team_name": "My FC", "status": "active", "joined_at": "2026-02-01", "draft_queue": ["secret"], "name_review": "none"},
            {"league_id": "L1", "user_id": ANN, "tid": "t2", "team_name": "Ann FC", "status": "active", "joined_at": "2026-02-02", "name_review": "none"},
        ],
        "sim_leagues": [{"id": "L1", "name": "Pals", "variant": "private", "ranked": False, "status": "playing", "host_user_id": ME, "seed": 99}],
        "sim_league_trades": [
            {"id": "T1", "league_id": "L1", "from_user": ME, "to_user": ANN, "from_tid": "t1", "to_tid": "t2", "give": ["p1"], "get": ["p2"], "status": "open", "week": 1, "created_at": "2026-02-03"},
            {"id": "T2", "league_id": "L1", "from_user": ANN, "to_user": BOB, "from_tid": "t2", "to_tid": "t3", "give": ["p3"], "get": ["p4"], "status": "open", "week": 1, "created_at": "2026-02-04"},
        ],
        "sim_chat_messages": [
            {"id": 1, "league_id": "L1", "user_id": ME, "body": "hello", "created_at": "2026-02-03", "command_id": "abc12345"},
            {"id": 2, "league_id": "L1", "user_id": ANN, "body": "private to ann", "created_at": "2026-02-03"},
        ],
        "sim_chat_reports": [{"message_id": 2, "reporter_id": ME, "league_id": "L1", "reason": "spam"}],
        "sim_friendships": [{"a_id": ANN, "b_id": ME, "created_at": "2026-02-05"}],
        "sim_chat_blocks": [{"blocker_id": ME, "blocked_id": BOB, "created_at": "2026-02-06"}, {"blocker_id": ANN, "blocked_id": ME, "created_at": "2026-02-06"}],
        "sim_daily_attempts": [{"user_id": ME, "day_key": "2026-02-07", "mode": "draft", "status": "finished", "team_name": "Daily FC", "wins": 5, "losses": 2, "ties": 0, "points": 9}],
        "sim_lobby_members": [{"lobby_id": "B1", "user_id": ME, "team_name": "Lobby FC", "joined_at": "2026-02-01"}],
        "sim_lobbies": [{"id": "B1", "code": "ABC123", "host_user_id": ME, "name": "Lobby", "visibility": "invite", "week_hours": 24, "teams": 8, "created_at": "2026-02-01"}],
    }


def test_the_export_holds_the_persons_own_sim_data_by_section():
    out = account_store.export_sim_data(Tables(world()), user_id=ME)
    assert set(out) == set(account_store.SIM_EXPORT_SECTIONS)
    assert out["username"]["rows"][0]["display"] == "MeMe"
    assert out["age_answer"]["rows"] == [{"result": "13_plus", "checked_on": "2026-01-01", "rule_version": 1}]
    assert out["friends_leagues"]["rows"][0]["team_name"] == "My FC" and out["friends_leagues"]["rows"][0]["you_are_commissioner"] is True
    assert out["friends_lobbies"]["rows"][0]["code"] == "ABC123"
    assert [r["body"] for r in out["chat_messages"]["rows"]] == ["hello"]
    assert out["friends"]["rows"] == [{"username": "AnnA", "since": "2026-02-05"}]
    assert out["blocks"]["rows"] == [{"username": "Player", "blocked_at": "2026-02-06"}]  # a name a founder hid is shown as the app shows it
    assert out["daily_results"]["rows"][0]["team_name"] == "Daily FC"
    offer = out["trade_offers"]["rows"][0]
    assert offer["you"] == "made" and offer["to_team"] == "Ann FC" and offer["from_team"] == "My FC"
    assert all(s["about"] for s in out.values())


def test_nothing_of_anyone_elses_is_in_the_export():
    text = json.dumps(account_store.export_sim_data(Tables(world()), user_id=ME))
    for other in (ANN, BOB, "private to ann", "secret", "under_13", "BobB", "T2", "99"):
        assert other not in text
    assert "reporter_id" not in text and "draft_queue" not in text and "seed" not in text
    assert "u-" not in text.replace("u-me", "")  # no other account id anywhere


def test_a_long_list_is_cut_and_says_how_many_it_kept():
    many = world()
    many["sim_chat_messages"] = [{"id": i, "league_id": "L1", "user_id": ME, "body": f"m{i}", "created_at": "t"} for i in range(1, account_store.SIM_EXPORT_CAP + 6)]
    section = account_store.export_sim_data(Tables(many), user_id=ME)["chat_messages"]
    assert section["capped"] is True and section["count"] == account_store.SIM_EXPORT_CAP == len(section["rows"]) and section["limit"] == account_store.SIM_EXPORT_CAP


def test_a_table_that_cannot_be_read_is_named_and_the_rest_still_come():
    out = account_store.export_sim_data(Tables(world(), fail={"sim_chat_messages"}), user_id=ME)
    assert "sim_chat_messages" in out["chat_messages"]["error"] and "rows" not in out["chat_messages"]
    assert out["username"]["rows"] and out["daily_results"]["rows"]


def test_without_service_storage_every_section_says_so():
    out = account_store.export_sim_data(None, user_id=ME)
    assert all("error" in s for s in out.values())
