"""A saved league keeps the stable Sleeper user id, so a renamed account keeps its leagues."""

from unittest.mock import patch

from modules import account_store
from services import mobile_api_service as api

USER = {"id": "uid", "_access_token": "t"}


def _setup(monkeypatch, rows, ids, rosters):
    monkeypatch.setattr(api.auth_supabase, "get_supabase_config", lambda: {})
    monkeypatch.setattr(api, "_fetch_saved_leagues_cached", lambda *a, **k: (rows, None))
    monkeypatch.setattr(api, "_free_league_allowed", lambda *a, **k: True)
    lookups = []

    def resolve(name):
        lookups.append(name)
        return ids.get(name)

    monkeypatch.setattr(api.sleeper_leagues, "resolve_sleeper_user_id", resolve)
    monkeypatch.setattr(api.sleeper, "get_rosters", lambda league_id: rosters)
    monkeypatch.setattr(api.sleeper, "diagnose_user_failure", lambda name: None)
    monkeypatch.setattr(api.sleeper, "diagnose_league_failure", lambda *a, **k: None)
    return lookups


def test_payload_leaves_out_an_unknown_owner_id_and_keeps_a_known_one():
    assert "owner_id" not in account_store.build_saved_league_payload(user_id="u", league_id="L")
    assert account_store.build_saved_league_payload(user_id="u", league_id="L", owner_id="U1")["owner_id"] == "U1"


def test_renamed_account_resolves_by_saved_id_without_a_name_lookup(monkeypatch):
    rosters = [{"roster_id": 1, "owner_id": "U1", "players": ["1"]}]
    rows = [{"league_id": "123", "sleeper_username": "oldname", "owner_id": "U1"}]
    lookups = _setup(monkeypatch, rows, {"newname": "U1"}, rosters)
    roster, reason = api._resolve_my_roster(USER, "123", profile={"sleeper_username": "newname"})
    assert reason == "" and roster["roster_id"] == 1
    assert lookups == []  # no extra Sleeper call on the normal path


def test_name_handed_to_somebody_else_never_resolves_to_their_roster(monkeypatch):
    rosters = [
        {"roster_id": 1, "owner_id": "U1", "players": ["1"]},
        {"roster_id": 2, "owner_id": "STRANGER", "players": ["2"]},
    ]
    rows = [{"league_id": "123", "sleeper_username": "oldname", "owner_id": "U1"}]
    _setup(monkeypatch, rows, {"oldname": "STRANGER"}, rosters)
    roster, _reason = api._resolve_my_roster(USER, "123", profile={"sleeper_username": "oldname"})
    assert roster["roster_id"] == 1


def test_row_without_id_falls_back_to_the_name_and_heals_once(monkeypatch):
    rosters = [{"roster_id": 3, "owner_id": "U1", "players": ["1"]}]
    rows = [{"league_id": "123", "sleeper_username": "me", "roster_id": "3"}]
    _setup(monkeypatch, rows, {"me": "U1"}, rosters)
    healed = []
    monkeypatch.setattr(api, "_kick_owner_id_heal", lambda *a: healed.append(a[3:]))
    roster, reason = api._resolve_my_roster(USER, "123", profile={"sleeper_username": "me"})
    assert reason == "" and roster["roster_id"] == 3
    assert healed == [("123", "U1")]


def test_no_heal_when_the_name_points_at_a_different_roster_than_the_row_was_saved_for(monkeypatch):
    rosters = [{"roster_id": 9, "owner_id": "STRANGER", "players": ["1"]}]
    rows = [{"league_id": "123", "sleeper_username": "oldname", "roster_id": "3"}]
    _setup(monkeypatch, rows, {"oldname": "STRANGER"}, rosters)
    healed = []
    monkeypatch.setattr(api, "_kick_owner_id_heal", lambda *a: healed.append(a))
    api._resolve_my_roster(USER, "123", profile={"sleeper_username": "oldname"})
    assert healed == []


def test_heal_writes_only_the_owner_id_and_never_raises(monkeypatch):
    calls = []
    monkeypatch.setattr(api.account_store, "patch_saved_league", lambda *a, **k: calls.append(k) or (True, ""))
    monkeypatch.setattr(api, "_forget_saved_leagues_cache", lambda uid: None)
    api._heal_saved_owner_id({}, "t", "uid", "123", "U1")
    assert calls == [{"user_id": "uid", "league_id": "123", "fields": {"owner_id": "U1"}}]
    monkeypatch.setattr(api.account_store, "patch_saved_league", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("down")))
    api._heal_saved_owner_id({}, "t", "uid", "123", "U1")


def test_changing_the_username_refreshes_only_rows_with_the_same_sleeper_id(monkeypatch):
    rows = [
        {"league_id": "A", "sleeper_username": "oldname", "owner_id": "U1"},
        {"league_id": "B", "sleeper_username": "other", "owner_id": "U2"},
        {"league_id": "C", "sleeper_username": "oldname", "owner_id": ""},
        {"league_id": "D", "sleeper_username": "newname", "owner_id": "U1"},
    ]
    monkeypatch.setattr(api.sleeper_leagues, "resolve_sleeper_user_id", lambda n: "U1")
    monkeypatch.setattr(api, "_fetch_saved_leagues_cached", lambda *a, **k: (rows, None))
    monkeypatch.setattr(api, "_forget_saved_leagues_cache", lambda uid: None)
    patched = []
    monkeypatch.setattr(api.account_store, "patch_saved_league", lambda *a, **k: patched.append((k["league_id"], k["fields"])) or (True, ""))
    api._refresh_saved_usernames({}, "t", "uid", "newname")
    assert patched == [("A", {"sleeper_username": "newname"})]


def test_save_path_stores_the_id_from_the_username_lookup(monkeypatch):
    monkeypatch.setattr(api.sleeper_leagues, "resolve_sleeper_user_id", lambda n: "U1")
    assert api._sleeper_owner_id_for("me") == "U1"
    assert api._sleeper_owner_id_for("") == ""
    monkeypatch.setattr(api.sleeper_leagues, "resolve_sleeper_user_id", lambda n: (_ for _ in ()).throw(RuntimeError("x")))
    assert api._sleeper_owner_id_for("me") == ""



def test_league_glance_uses_a_saved_sleeper_id_without_any_name(monkeypatch):
    from modules import league_glance

    lookups = []
    monkeypatch.setattr(league_glance.sleeper_leagues, "resolve_sleeper_user_id", lambda n: lookups.append(n))
    monkeypatch.setattr(league_glance.sleeper, "get_league", lambda league_id: {})
    out = league_glance.build_league_glance(league_id="L", lens="x", sleeper_username="", players_db_path="", sleeper_user_id="U1")
    assert out == {"ok": False, "reason": "league_not_found"} and lookups == []
    out = league_glance.build_league_glance(league_id="L", lens="x", sleeper_username="", players_db_path="")
    assert out["reason"] == "no_sleeper_username_linked"


def test_old_rows_without_an_id_are_claimed_only_when_their_saved_roster_is_owned_by_the_new_id(monkeypatch):
    rosters = {
        "A": [{"roster_id": 3, "owner_id": "U1"}],  # the saved roster is mine
        "B": [{"roster_id": 5, "owner_id": "STRANGER"}],  # somebody else's now
        "C": [{"roster_id": 2, "owner_id": "X", "co_owners": ["U1"]}],  # co-owned
        "D": [{"roster_id": 9, "owner_id": "U1"}],  # the saved roster id is not in the league
    }
    monkeypatch.setattr(api.sleeper, "get_rosters", lambda league_id: rosters[league_id])
    patched = []
    monkeypatch.setattr(api.account_store, "patch_saved_league", lambda *a, **k: patched.append((k["league_id"], k["fields"])) or (True, ""))
    monkeypatch.setattr(api, "_forget_saved_leagues_cache", lambda uid: None)
    rows = [
        {"league_id": "A", "roster_id": "3"},
        {"league_id": "B", "roster_id": "5"},
        {"league_id": "C", "roster_id": "2"},
        {"league_id": "D", "roster_id": "4"},
    ]
    api._adopt_rows_by_roster({}, "t", "uid", "newname", "U1", rows)
    assert patched == [("A", {"owner_id": "U1", "sleeper_username": "newname"}), ("C", {"owner_id": "U1", "sleeper_username": "newname"})]


def test_relink_hands_only_id_less_rows_with_a_saved_roster_to_the_background_read(monkeypatch):
    rows = [
        {"league_id": "A", "sleeper_username": "old", "roster_id": "3"},
        {"league_id": "B", "sleeper_username": "old", "roster_id": ""},
        {"league_id": "C", "sleeper_username": "old", "roster_id": "1", "owner_id": "U9"},
    ]
    monkeypatch.setattr(api.sleeper_leagues, "resolve_sleeper_user_id", lambda n: "U1")
    monkeypatch.setattr(api, "_fetch_saved_leagues_cached", lambda *a, **k: (rows, None))
    monkeypatch.setattr(api.account_store, "patch_saved_league", lambda *a, **k: (True, ""))
    seen = []

    class Instant:
        def __init__(self, target, args, **kw):
            self.target, self.args = target, args

        def start(self):
            seen.append([r["league_id"] for r in self.args[5]])

    monkeypatch.setattr(api.threading, "Thread", Instant)
    api._refresh_saved_usernames({}, "t", "uid", "newname")
    assert seen == [["A"]]
