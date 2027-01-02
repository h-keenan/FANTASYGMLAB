"""One rule for "which season is it": the season clock, never the calendar year.

On January 1 the calendar year turns over but the season (and the league's rookie class) does not.
"""

from __future__ import annotations

from datetime import date
from unittest import mock

import pandas as pd
import pytest

from modules import league_rankings, season_clock, sleeper_leagues, trade_lineup_impact

DEC = date(2026, 12, 15)
JAN_1 = date(2027, 1, 1)
FEB = date(2027, 2, 15)
AUG = date(2027, 8, 20)


@pytest.fixture
def freeze(monkeypatch):
    def _freeze(day: date) -> None:
        monkeypatch.setenv(season_clock.OFFLINE_ENV, "1")
        monkeypatch.setattr(season_clock, "_today_utc", lambda: day)
        monkeypatch.setattr(season_clock, "_clock_today", lambda now=None: day)
        season_clock.reset_cache()

    yield _freeze
    season_clock.reset_cache()


@pytest.mark.parametrize(
    "day, expected",
    [
        (DEC, [2026, 2025]),
        (JAN_1, [2026, 2025]),  # still the 2026 season: no 2027 leagues exist yet
        (FEB, [2027, 2026, 2025]),  # next season's leagues appear in the offseason: both are found
        (AUG, [2027, 2026, 2025]),
    ],
)
def test_sleeper_lookup_seasons_follow_the_clock(freeze, day, expected):
    freeze(day)
    assert season_clock.sleeper_lookup_seasons() == expected


def _asked_years(day, freeze):
    freeze(day)
    urls: list[str] = []

    def fake_get(url, timeout=0):
        urls.append(url)
        return mock.Mock(status_code=200, json=lambda: [])

    with mock.patch.object(sleeper_leagues, "_resolve_user_id", return_value=("U1", False)), mock.patch.object(
        sleeper_leagues.requests, "get", side_effect=fake_get
    ), mock.patch.object(sleeper_leagues.sleeper_budget, "record_call"):
        sleeper_leagues.lookup_user_leagues("someone")
    # The seasons are asked at the same time, so arrival order is not fixed: compare which seasons were asked, newest first.
    return sorted((int(u.rsplit("/", 1)[1]) for u in urls), reverse=True)


def test_league_lookup_does_not_jump_a_season_on_january_first(freeze):
    assert _asked_years(JAN_1, freeze) == [2026, 2025]


def test_league_lookup_finds_next_season_leagues_in_the_offseason(freeze):
    assert _asked_years(FEB, freeze)[:2] == [2027, 2026]


def test_explicit_season_is_respected(freeze):
    freeze(JAN_1)
    with mock.patch.object(sleeper_leagues, "_resolve_user_id", return_value=("U1", False)), mock.patch.object(
        sleeper_leagues.requests, "get", return_value=mock.Mock(status_code=200, json=lambda: [])
    ) as get, mock.patch.object(sleeper_leagues.sleeper_budget, "record_call"):
        sleeper_leagues.lookup_user_leagues("someone", season=2024)
    assert sorted(c.args[0].rsplit("/", 1)[1] for c in get.call_args_list) == ["2023", "2024"]


def _capital():
    return pd.DataFrame(
        {
            "roster_id": [1, 2],
            "team_name": ["a", "b"],
            "draft_capital": [10, 20],
            "pick_value_2027": [5, 0],
            "pick_value_2028": [5, 20],
        }
    )


def test_future_draft_capital_is_the_same_on_december_and_january_first(freeze):
    results = []
    for day in (DEC, JAN_1):
        freeze(day)
        out = league_rankings.build_draft_workspace_frame(_capital(), None)
        results.append(out[["roster_id", "future_draft_capital", "future_draft_capital_rank"]].values.tolist())
    assert results[0] == results[1]
    # 2027 picks are the league's upcoming class (season + 1), so they count as future capital.
    assert dict((r[0], r[1]) for r in results[1]) == {1: 10.0, 2: 20.0}


def test_future_draft_capital_uses_the_leagues_own_draft_year(freeze):
    freeze(JAN_1)
    out = league_rankings.build_draft_workspace_frame(_capital(), None, draft_year=2027)
    assert dict(zip(out["roster_id"], out["future_draft_capital"])) == {1: 5.0, 2: 20.0}


def test_bye_lookup_uses_the_season_not_the_calendar_year(freeze):
    freeze(JAN_1)
    asked: list[int] = []

    def fake_bye(team, season):
        asked.append(season)
        return 7

    df = pd.DataFrame({"player_id": ["1"], "team": ["KC"]})
    with mock.patch.object(trade_lineup_impact.nfl_schedule, "team_bye_week", side_effect=fake_bye):
        trade_lineup_impact.bye_player_ids(df, 7)
    assert asked and set(asked) == {2026}


def test_default_draft_year_comes_from_the_clock_not_the_wall_clock(freeze):
    freeze(date(2028, 2, 15))  # season 2027: its own class (2027) is "current", only 2028 is future
    out = league_rankings.build_draft_workspace_frame(_capital(), None)
    assert dict(zip(out["roster_id"], out["future_draft_capital"])) == {1: 5.0, 2: 20.0}


# Same table as web-next/src/lib/seasonYear.test.ts and mobile/src/lib/seasonYear.test.ts: the client twin must agree.
CLIENT_TWIN_TABLE = [
    (date(2025, 9, 3), 2024),
    (date(2025, 9, 4), 2025),
    (date(2026, 9, 9), 2025),
    (date(2026, 9, 10), 2026),
    (date(2026, 12, 31), 2026),
    (date(2027, 1, 1), 2026),
    (date(2027, 2, 15), 2026),
    (date(2027, 9, 8), 2026),
    (date(2027, 9, 9), 2027),
    (date(2028, 9, 6), 2027),
    (date(2028, 9, 7), 2028),
    (date(2029, 9, 5), 2028),
    (date(2029, 9, 6), 2029),
]


@pytest.mark.parametrize("day, season", CLIENT_TWIN_TABLE)
def test_server_season_matches_the_client_twin_table(day, season):
    assert season_clock.season_from_calendar(day) == season


def test_waiver_reminder_toggle_describes_both_pushes_in_the_same_words_on_web_and_app():
    """The toggle also controls the "Steal Available Now" push (push_triggers: waiver_steal rides waiver_reminder)."""

    import re
    from pathlib import Path

    from modules import push_triggers

    root = Path(__file__).resolve().parents[1]
    pattern = re.compile(r"value: ['\"]waiver_reminder['\"], label: ['\"]Waiver reminders['\"], description: (['\"])(.*?)\1 \}")
    texts = [
        pattern.search((root / path).read_text(encoding="utf-8")).group(2)
        for path in ("web-next/src/components/AccountContent.tsx", "mobile/src/screens/MoreScreen.tsx")
    ]
    assert texts[0] == texts[1]
    assert "free agent" in texts[0] and "waivers process" in texts[0]
    assert push_triggers.PREFERENCE_KEY_BY_CATEGORY["waiver_steal"] == "waiver_reminder"


def test_last_springs_picks_stop_being_capital_on_january_1_even_if_the_league_has_not_rolled_over(monkeypatch):
    """The season flips at kickoff, but a class that was drafted last spring is spent: it never comes back as a tradable pick."""
    from datetime import date

    from modules import league_format_context, season_clock

    monkeypatch.setattr(season_clock, "_today_utc", lambda: date(2027, 1, 2))
    assert season_clock.current_season() == 2026
    ask = dict(current_pick_year=2026, current_year_picks_active=True, settings={"type": 2})
    assert league_format_context.pick_is_actionable_capital(2026, **ask) is False
    assert league_format_context.pick_is_actionable_capital(2027, **ask) is True
