"""The league list row carries the viewer's team id, so the list draws the same crest as the league's own pages."""

from modules.sim import league_views


def _row():
    return {"id": "L1", "name": "Test League", "ranked": True, "status": "open", "teams": 12, "cadence_hours": 24, "variant": "public", "starts_at": "2027-02-01T12:00:00Z", "opens_at": "2027-01-01T12:00:00Z", "game_time_utc": "01:00", "season_days": 14}


def _member(user, joined, tid=None):
    return {"user_id": user, "joined_at": joined, "tid": tid, "team_name": f"Team {user}", "status": "active"}


def test_started_league_uses_the_real_tid():
    out = league_views.summary(_row(), [_member("a", "2027-01-01", "7")], "a")
    assert out["team_id"] == "7"


def test_before_the_start_there_is_no_seat_yet():
    """Seats are dealt when the league starts and a person leaving shifts them, so the list draws from the name, like the lobby does."""
    members = [_member("b", "2027-01-02"), _member("a", "2027-01-01")]
    assert league_views.summary(_row(), members, "b")["team_id"] is None


def test_not_a_member_has_no_seat():
    assert league_views.summary(_row(), [_member("a", "2027-01-01")], "zzz")["team_id"] is None
