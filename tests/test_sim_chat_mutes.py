"""The commissioner, and only the commissioner, is told which teams they muted (modules/sim/league_chat.py read)."""

from test_sim_chat import LID, T0, _on, at, page, ready, say  # noqa: F401
from modules.sim import league_chat as chat


def test_only_the_commissioner_is_told_which_teams_are_muted_on_a_full_read():
    _, store = ready()
    assert say(store, "ben", "hello", at(0))["ok"]
    assert chat.mute(store, LID, "host", {"team_id": "3"}, T0)["muted"] is True
    assert page(store, "host")["muted_teams"] == ["3"]
    assert "muted_teams" not in page(store, "ann") and "muted_teams" not in page(store, "ben")
    assert "muted_teams" not in page(store, "host", since=0)  # a poll does not carry it
    assert chat.mute(store, LID, "host", {"team_id": "3", "muted": False}, at(20))["muted"] is False
    assert page(store, "host")["muted_teams"] == []


# ---- usernames in chat (USERNAMES_ENABLED): one username read and one profile read for the whole page

from modules.sim import usernames  # noqa: E402
from modules.sim.league_store import USERNAMES  # noqa: E402
from test_sim_chat import count_reads  # noqa: E402


def _name(backend, user, display, review="none", status="active"):
    backend.tables.setdefault(USERNAMES, []).append({"folded": display.lower(), "status": status, "user_id": user, "display": display, "review": review, "reserved_for": None})


def test_messages_carry_the_username_and_the_public_id_when_usernames_are_on(monkeypatch):
    monkeypatch.setenv(usernames.ENV_FLAG, "1")
    backend, store = ready()
    _name(backend, "ben", "BisonBeth")
    store.add_profile({"user_id": "ben", "public_id": "pubBen123", "created_at": "2027-03-01T00:00:00Z"})
    assert say(store, "ben", "hello", at(0))["ok"] and say(store, "ann", "hi", at(3))["ok"]
    got = {m["text"]: m["from"] for m in page(store, "ann")["messages"]}
    assert got["hello"]["username"] == "BisonBeth" and got["hello"]["public_id"] == "pubBen123"
    assert "username" not in got["hi"] and "public_id" not in got["hi"]  # ann has neither a name nor a public profile
    poll = page(store, "ann", since=0)
    assert any(m["from"].get("username") == "BisonBeth" for m in poll["recent"])


def test_a_name_hidden_by_review_reads_player(monkeypatch):
    monkeypatch.setenv(usernames.ENV_FLAG, "1")
    backend, store = ready()
    _name(backend, "ben", "SomethingRude", review="hidden")
    assert say(store, "ben", "hello", at(0))["ok"]
    assert page(store, "ann")["messages"][0]["from"]["username"] == usernames.HIDDEN


def test_nothing_changes_with_usernames_off_and_the_extra_reads_do_not_grow_with_the_page(monkeypatch):
    backend, store = ready()
    _name(backend, "ben", "BisonBeth")
    assert say(store, "ben", "hello", at(0))["ok"]
    assert "username" not in page(store, "ann")["messages"][0]["from"]
    monkeypatch.setenv(usernames.ENV_FLAG, "1")
    counts = []
    for n in (1, 12):
        for i in range(n):
            say(store, "ben" if i % 2 else "ann", f"m{i}", at(10 + i * 3))  # a rate limit may refuse some: the page just has more or fewer messages
        probe = count_reads(backend)
        page(store, "ann", limit=20)
        counts.append(probe.n)
        probe.stop()
    assert len(set(counts)) == 1, counts


def test_the_blocked_list_carries_the_username_with_one_read_when_usernames_are_on(monkeypatch):
    monkeypatch.setenv(usernames.ENV_FLAG, "1")
    backend, store = ready()
    _name(backend, "ben", "BisonBeth")
    assert say(store, "ben", "hello", at(0))["ok"]
    assert chat.block(store, LID, "ann", 1, T0)["ok"]
    got = chat.blocks(store, "ann")["blocks"]
    assert got and got[0]["username"] == "BisonBeth" and "_user" not in got[0] and "name" in got[0]
