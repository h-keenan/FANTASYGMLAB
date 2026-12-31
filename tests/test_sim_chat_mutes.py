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
