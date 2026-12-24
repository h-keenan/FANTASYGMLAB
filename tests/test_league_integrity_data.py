"""modules.league_integrity_data: the Sleeper-fetching wrapper, with fake
Sleeper calls (no network, no players database)."""

from __future__ import annotations

from unittest.mock import patch

import pandas as pd

from modules import league_integrity_data as data
from tests.test_league_integrity import TEAMS, _tank_lineups, build


def _run(status="in_season", leg=7, **extra_settings):
    built = build(_tank_lineups())
    league = {**built["league"], "status": status, "season": "2026",
              "settings": {**built["league"]["settings"], "leg": leg, **extra_settings}}
    players = {p: {"full_name": m["name"], "position": m["position"], "team": "XXX"} for p, m in built["player_meta"].items()}
    with patch("modules.sleeper.get_league", return_value=league), \
            patch("modules.sleeper.get_rosters", return_value=built["rosters"]), \
            patch("modules.sleeper.get_league_roster_profiles", return_value=built["profiles"]), \
            patch("modules.sleeper.get_matchups", side_effect=lambda lid, w: built["weekly"].get(w, [])), \
            patch("modules.sleeper.get_players", return_value=players), \
            patch("modules.sleeper.get_transactions", return_value=[]), \
            patch("modules.league_value_settings.build_valued_players_frame_cached", return_value=pd.DataFrame()), \
            patch("modules.nfl_schedule.team_bye_week", return_value=None):
        return data._build("L1", "record", "unused.db", 0)


def test_build_reads_weeks_before_current_leg_only():
    report = _run(leg=7)
    assert report["weeks_evaluated"] == 6 and report["week"] == 7
    tanker = next(t for t in report["teams"] if t["roster_id"] == 6)
    assert tanker["band"] == "worth_a_look"  # lineup only; no transactions fetched


def test_offseason_league_reports_offseason():
    assert _run(status="pre_draft", leg=0)["reason"] == "offseason"


def test_report_carries_the_league_calendar():
    built = build(_tank_lineups())
    with_deadline = {**built["league"], "status": "in_season", "season": "2026",
                     "settings": {**built["league"]["settings"], "leg": 7, "trade_deadline": 11, "playoff_week_start": 15}}
    cal = data.calendar_payload(with_deadline)
    assert cal["trade_deadline_week"] == 11 and cal["current_week"] == 7
    assert cal["weeks_to_deadline"] == 4 and cal["deadline_phase"] == "open"
    assert cal["playoff_week_start"] == 15 and cal["regular_season_weeks"] == 14
    # 99 means "no deadline" (modules.league_calendar), never shown as week 99.
    none = data.calendar_payload({"status": "in_season", "settings": {"trade_deadline": 99, "leg": 3}})
    assert none["trade_deadline_week"] is None and none["playoff_week_start"] is None
    assert _run(leg=7)["calendar"]["current_week"] == 7
    assert _run(status="pre_draft", leg=0)["calendar"]["in_season"] is False


# Fantasy playoffs (Revivalry, 2026-12-24): the calendar said Week 16 while
# League Integrity and the Lineup Check both said the season had not started.
def test_playoff_weeks_build_a_real_report_not_offseason():
    for status in ("in_season", "post_season"):
        for leg in (15, 16):
            report = _run(status=status, leg=leg, playoff_week_start=15)
            assert report.get("reason") != "offseason", (status, leg)
            assert report["week"] == leg
            assert report["weeks_evaluated"] <= 14  # regular season only
            assert report["calendar"]["season_phase"] == "playoffs"
            assert report["calendar"]["playoff_round"] == leg - 14


def test_week_carried_in_settings_week_when_leg_is_zero():
    report = _run(status="in_season", leg=0, week=16, playoff_week_start=15)
    assert report.get("reason") != "offseason" and report["week"] == 16


def test_complete_league_with_playoffs_over_still_reports():
    report = _run(status="complete", leg=17, playoff_week_start=15)
    assert report.get("reason") != "offseason" and report["week"] is None


def test_in_season_without_any_week_is_an_honest_empty_state():
    assert _run(status="in_season", leg=0)["reason"] == "offseason"


def test_calendar_and_lineup_week_share_one_definition():
    from services import mobile_api_service as api
    from modules import league_calendar as cal

    for status, leg, week, phase in [
        ("in_season", 16, None, "playoffs"), ("post_season", 16, None, "playoffs"),
        ("in_season", 0, 16, "playoffs"), ("in_season", 14, None, "regular_season"),
        ("complete", 17, None, "offseason"), ("pre_draft", 0, None, "offseason"),
    ]:
        league = {"status": status, "settings": {"leg": leg, "week": week, "playoff_week_start": 15}}
        payload = data.calendar_payload(league)
        lineup_week = api._league_current_lineup_week(league)
        assert cal.season_phase(league) == payload["season_phase"] == phase
        assert (lineup_week or None) == cal.live_week(league)
        assert (payload["current_week"] if payload["in_season"] else None) == (lineup_week or None)


# --- injury checker: real report/snapshot files in a temp root ---------------------------------------------------

def _injury_root(tmp_path):
    from modules import injury_history as ih
    from modules import nflverse_injury_reports as reports

    def row(week, team, sid, status):
        return {
            "season": "2026", "season_type": "REG", "week": str(week), "team": team, "gsis_id": f"g{sid}",
            "sleeper_id": sid, "position": "RB", "full_name": "X", "report_status": status,
            "report_primary_injury": "", "report_secondary_injury": "", "practice_status": "",
            "practice_primary_injury": "", "practice_secondary_injury": "", "date_modified": "",
        }

    path = reports.report_path(tmp_path, 2026)
    path.parent.mkdir(parents=True)
    path.write_bytes(reports.serialize([
        row(3, "KC", "1", "Out"), row(3, "KC", "2", "Questionable"), row(3, "KC", "3", "Doubtful"),
        row(4, "KC", "9", "Questionable"),
    ]))
    ih.append_rows(ih.snapshots_path(tmp_path, 2026), [{
        "snapshot_key": "k5", "captured_at": "2026-11-05T12:00:00Z", "season": "2026", "week": "5", "player_id": "4",
        "team": "KC", "position": "RB", "status": "Inactive", "injury_status": "IR", "body_part": "Knee",
        "practice": "", "practice_desc": "", "source": "sleeper_snapshot",
    }], ih.SNAPSHOT_COLUMNS)
    ih.append_rows(ih.index_path(tmp_path), [{
        "snapshot_key": "k5", "captured_at": "x", "season": "2026", "week": "5", "tracked_players": "1", "rows": "1",
    }], ih.INDEX_COLUMNS)


def test_injury_checker_out_doubtful_ir_excuse_questionable_does_not_and_gaps_are_unknown(tmp_path):
    from modules import league_integrity as li

    _injury_root(tmp_path)
    players = {str(i): {"team": "KC", "gsis_id": f"g{i}"} for i in (1, 2, 3, 4, 5)}
    status = data._injury_checker(2026, players, root=tmp_path)
    assert status("1", 3) == li.INJURY_OUT
    assert status("3", 3) == li.INJURY_OUT  # Doubtful
    assert status("2", 3) == li.INJURY_HEALTHY  # Questionable never excuses
    assert status("5", 3) == li.INJURY_HEALTHY  # team filed reports that week, he was not listed
    assert status("4", 5) == li.INJURY_OUT  # IR from our own snapshot (official reports drop IR)
    assert status("5", 5) == li.INJURY_HEALTHY  # snapshot week covered, he was absent
    assert status("5", 9) == li.INJURY_UNKNOWN  # no report and no snapshot for that week


def test_injury_checker_without_any_files_is_all_unknown(tmp_path):
    from modules import league_integrity as li

    status = data._injury_checker(2026, {"1": {"team": "KC"}}, root=tmp_path)
    assert status("1", 3) == li.INJURY_UNKNOWN
