"""Fixture data for the adaptive advertising API tests and the docs example generator
(scripts/generate_external_ad_examples.py). Synthetic players, fixed dates."""

from __future__ import annotations

from datetime import datetime, timezone

import pandas as pd

NOW = datetime(2026, 12, 8, 15, 0, tzinfo=timezone.utc)
BOARD_AS_OF = "2026-12-08T09:00:00+00:00"


def _p(pid, name, pos, team, rank, score, *, inj="", yexp=4, age=26.0):
    return {
        "player_id": pid, "name": name, "position": pos, "team": team, "age": age, "years_exp": yexp,
        "status": "Active", "injury_status": inj or None, "score": score, "trade_score": score,
        "overall_rank": rank, "position_rank": rank, "tier": "Starter", "overall_rating": 80, "trend": None,
    }


BOARD = [
    _p("100", "Alex Hurt", "WR", "AAA", 12, 7000, inj="Out"),
    _p("101", "Bo Backup", "WR", "AAA", 44, 2100),
    _p("102", "Cy Stream", "WR", "CCC", 50, 1900),
    _p("103", "Dee Flex", "RB", "AAA", 20, 4200),
    _p("104", "Eli Flex", "RB", "BBB", 22, 4000),
    _p("105", "Fox Rookie", "RB", "CCC", 30, 3000, yexp=0, age=21.5),
    _p("106", "Gus Rookie", "WR", "BBB", 60, 1500, yexp=0, age=22.0),
]

TRENDING = [{"player_id": "101", "count": 5400}, {"player_id": "102", "count": 3100}, {"player_id": "103", "count": 900}]
ROSTER_PCT = {"101": {"current": 12.0}, "102": {"current": 31.5}}


def games() -> pd.DataFrame:
    rows = []
    # weeks 1-3 completed, weeks 14-17 schedule
    for wk, (h, a) in {1: ("AAA", "BBB"), 2: ("CCC", "AAA"), 3: ("BBB", "CCC"), 14: ("AAA", "BBB"), 15: ("AAA", "CCC"), 16: ("BBB", "AAA"), 17: ("CCC", "BBB")}.items():
        rows.append({"season": 2026, "week": wk, "game_type": "REG", "game_id": f"2026_{wk:02d}_{a}_{h}", "home_team": h, "away_team": a})
    return pd.DataFrame(rows)


def _d(avg, rank, tier, low=False):
    return {"weighted_points_allowed_per_game": avg, "simple_points_allowed_per_game": avg, "games_sampled": 10, "low_sample": low, "rank": rank, "tier": tier}


# AAA is tough (low points allowed), BBB is weak, CCC average.
DEFENSE = {
    "AAA": {p: _d(a, 1, "tough") for p, a in (("QB", 15.0), ("RB", 18.0), ("WR", 22.0), ("TE", 8.0))},
    "BBB": {p: _d(a, 3, "weak") for p, a in (("QB", 22.0), ("RB", 30.0), ("WR", 36.0), ("TE", 13.0))},
    "CCC": {p: _d(a, 2, "average") for p, a in (("QB", 18.0), ("RB", 24.0), ("WR", 29.0), ("TE", 10.0))},
}

LATEST_RATINGS = {"100": 90, "101": 70, "102": 60, "103": 75, "104": 66, "105": 71}
BASELINE_RATINGS = {"100": 90, "101": 62, "102": 61, "103": 80, "104": 66, "105": 70}

ROOKIE_ADP = {"as_of": "2026-12-07", "players": {"105": {"adp": 4.5, "drafts": 40}}}
SLEEPER_PLAYERS = {"105": {"depth_chart_order": 2}, "106": {"depth_chart_order": 3}}
DEPTH_SNAPSHOTS = {"2026-W48": {"103": 2, "104": 1}, "2026-W49": {"103": 1, "104": 1}}
# data/depth_chart_snapshots.meta.json: the real time the refresh job stored each week bucket. W48 predates the sidecar.
DEPTH_META = {"2026-W49": {"first_observed_at": "2026-12-07T01:20:00+00:00", "last_observed_at": "2026-12-08T06:30:00+00:00", "players": 2}}
RATINGS_COMPUTED_AT = "2026-12-07T07:03:41+00:00"
TABLE_AS_OF = datetime(2026, 12, 8, 6, 30, tzinfo=timezone.utc)  # players table modified time


def _stat(pid, pos, gp, ppg, **kw):
    base = {"player_id": pid, "position": pos, "team": "AAA", "stats_season": 2026.0, "games_played": gp, "ppg": ppg}
    base.update(kw)
    return base


# Stored players-table rows (read-only columns). 101 has a full usage set; 102 has almost nothing stored.
STAT_ROWS = {
    "100": _stat("100", "WR", 12, 15.2, snap_share=0.81, targets=96, recency_sample_n=12, recency_usage_rate=7.5, recency_baseline_rate=8.4,
                 recency_trend=-0.107, recency_confidence=1.0, workload_trend="Cooling", opportunity_label="Elite Opportunity", opportunity_score=9700,
                 opportunity_confidence=94, opportunity_source_flags="sleeper_depth|season_usage_rates"),
    "101": _stat("101", "WR", 11, 9.4, snap_share=0.62, targets=70, recency_sample_n=11, recency_usage_rate=6.8, recency_baseline_rate=5.1,
                 recency_trend=0.333, recency_confidence=1.0, workload_trend="Rising", opportunity_label="Solid Role", opportunity_score=6100,
                 opportunity_confidence=80, opportunity_source_flags="sleeper_depth"),
    "102": _stat("102", "WR", 2, None),
    "103": _stat("103", "RB", 12, 14.1, snap_share=0.66, targets=40, rush_attempts=180, recency_sample_n=12, recency_usage_rate=19.0,
                 recency_baseline_rate=21.2, recency_trend=-0.104, recency_confidence=1.0, workload_trend="Cooling", opportunity_label="Lead Back",
                 opportunity_score=8000, opportunity_confidence=90, opportunity_source_flags="sleeper_depth"),
    "104": _stat("104", "RB", 12, 11.0, snap_share=0.55, targets=30, rush_attempts=150, recency_sample_n=3, recency_usage_rate=15.0,
                 recency_baseline_rate=15.0, recency_trend=0.0, recency_confidence=0.33, workload_trend="Stable"),
    "105": _stat("105", "RB", 12, 8.0),
}


# --- identity / availability / claim evidence fixtures ----------------------

ID_DUMP = {
    "100": {"player_id": "100", "gsis_id": "00-0034001", "espn_id": "4000100", "yahoo_id": "31000", "sportradar_id": "sr-100", "rotowire_id": 9100},
    "101": {"player_id": "101", "gsis_id": None, "espn_id": None, "yahoo_id": "31001", "sportradar_id": "sr-101", "rotowire_id": None},
    "102": {"player_id": "102", "gsis_id": "00-0034002", "espn_id": "4000102", "yahoo_id": None},
    "103": {"player_id": "103", "gsis_id": "00-0034003"},
    "104": {"player_id": "104", "gsis_id": "00-0034004"},
}
ID_MAP_ROWS = {
    "100": {"sleeper_id": "100", "gsis_id": "00-0034001", "espn_id": "4000100", "yahoo_id": "31000", "pfr_id": "HurtAl00", "sportradar_id": "sr-100", "rotowire_id": "9100", "null_reasons": ""},
    "101": {"sleeper_id": "101", "gsis_id": "", "espn_id": "4000101", "yahoo_id": "31001", "pfr_id": "", "null_reasons": "gsis_id=no_id_in_sources;pfr_id=no_id_in_sources"},
}

# One official NFL report row per row below (nflverse injuries). Alex Hurt's row is
# stamped inside the freshness window; Cy Stream's has no date_modified (as the real 2026 file) so only our own first_seen_at proves it fresh.
OFFICIAL_ROWS = [
    {"season": "2026", "season_type": "REG", "week": "15", "team": "AAA", "gsis_id": "00-0034001", "sleeper_id": "100", "position": "WR",
     "full_name": "Alex Hurt", "report_status": "Out", "report_primary_injury": "Hamstring", "report_secondary_injury": "",
     "practice_status": "Did Not Participate In Practice", "practice_primary_injury": "Hamstring", "practice_secondary_injury": "",
     "date_modified": "2026-12-07T21:30:00Z"},
    {"season": "2026", "season_type": "REG", "week": "15", "team": "CCC", "gsis_id": "00-0034002", "sleeper_id": "102", "position": "WR",
     "full_name": "Cy Stream", "report_status": "Questionable", "report_primary_injury": "Ankle", "report_secondary_injury": "",
     "practice_status": "Limited Participation in Practice", "practice_primary_injury": "Ankle", "practice_secondary_injury": "",
     "date_modified": "", "first_seen_at": "2026-12-08T09:00:00Z"},
]
# Our sync's last check of the nflverse file (data/injury_history/official_report_status.json).
OFFICIAL_STATUS = {"season": 2026, "checked_at": "2026-12-08T12:00:00Z", "latest_week_loaded": 15, "last_new_rows_at": "2026-12-08T09:00:00Z"}
STATUS_EVENTS = [
    {"captured_at": "2026-12-06T08:30:00Z", "season": "2026", "week": "14", "player_id": "100", "team": "AAA", "position": "WR",
     "status": "Active", "injury_status": "Out", "body_part": "Hamstring", "practice": "", "practice_desc": "", "source": "sleeper_live"},
]
NEWS_REPORTS = {
    "100": [{"headline": "Alex Hurt ruled out for Week 15 with a hamstring injury", "url": "https://www.rotowire.com/football/news/alex-hurt-1",
             "publisher_domain": "rotowire.com", "published_ts": 1796680800, "first_seen_at": "2026-12-07T22:10:00+00:00",
             "event_type": "INJURY", "speculative": False}],
}
