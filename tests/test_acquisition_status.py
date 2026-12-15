"""Free agent vs on waivers vs locked vs unknown, and the ranking boost."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pandas as pd
import pytest

from modules import acquisition_status as acq
from modules import waivers_logic

NOW = datetime(2026, 11, 29, 15, 0, tzinfo=timezone.utc)  # Sunday
LEAGUE = {"settings": {"waiver_type": 2, "waiver_day_of_week": 2, "waiver_clear_days": 2, "waiver_budget": 100}}


def _ms(dt: datetime) -> int:
    return int(dt.timestamp() * 1000)


def _game(kickoff: datetime) -> dict:
    return {"week": 12, "bye": False, "played": False, "kickoff_at": kickoff.isoformat()}


def _frame(*rows):
    return pd.DataFrame([{"player_id": pid, "team": team} for pid, team in rows])


def _run(frame, matchups, *, league=LEAGUE, transactions=(), **kw):
    out = acq.annotate_acquisition(
        frame, league, list(transactions), matchup_by_team=matchups, week=12, offseason=False, now=NOW, **kw
    )
    return out.set_index("player_id")


def test_free_agent_whose_game_has_not_kicked_off_is_instant_and_can_start():
    out = _run(_frame(("1", "KC")), {"KC": _game(NOW + timedelta(hours=3))})
    row = out.loc["1"]
    assert row["acquisition"] == acq.FREE_AGENT_NOW
    assert row["acquisition_can_start_this_week"]
    assert "instantly" in row["acquisition_reason"]


def test_kicked_off_game_is_locked_until_waivers():
    out = _run(_frame(("1", "KC")), {"KC": _game(NOW - timedelta(hours=1))})
    row = out.loc["1"]
    assert row["acquisition"] == acq.LOCKED_UNTIL_WAIVERS
    assert row["acquisition_until"] is None  # never a made-up clear timestamp
    assert not row["acquisition_can_start_this_week"]


def test_bye_week_free_agent_is_instant_but_cannot_start():
    out = _run(_frame(("1", "KC")), {"KC": {"week": 12, "bye": True, "kickoff_at": None}})
    assert out.loc["1", "acquisition"] == acq.FREE_AGENT_NOW
    assert not out.loc["1", "acquisition_can_start_this_week"]


def test_recent_drop_is_on_waivers_until_clear_days_pass():
    dropped = NOW - timedelta(hours=20)
    tx = [{"type": "waiver", "status": "complete", "status_updated": _ms(dropped), "drops": {"1": 5}}]
    out = _run(_frame(("1", "KC")), {"KC": _game(NOW + timedelta(hours=3))}, transactions=tx)
    row = out.loc["1"]
    assert row["acquisition"] == acq.ON_WAIVERS
    assert datetime.fromisoformat(row["acquisition_until"]) == dropped + timedelta(days=2)


def test_old_drop_is_a_free_agent_again():
    tx = [{"type": "free_agent", "status": "complete", "status_updated": _ms(NOW - timedelta(days=3)), "drops": {"1": 5}}]
    out = _run(_frame(("1", "KC")), {"KC": _game(NOW + timedelta(hours=3))}, transactions=tx)
    assert out.loc["1", "acquisition"] == acq.FREE_AGENT_NOW


def test_free_agent_add_dropped_within_24h_skips_waivers():
    added = NOW - timedelta(hours=10)
    tx = [
        {"type": "free_agent", "status": "complete", "status_updated": _ms(added), "adds": {"1": 5}},
        {"type": "free_agent", "status": "complete", "status_updated": _ms(added + timedelta(hours=5)), "drops": {"1": 5}},
    ]
    out = _run(_frame(("1", "KC")), {"KC": _game(NOW + timedelta(hours=3))}, transactions=tx)
    assert out.loc["1", "acquisition"] == acq.FREE_AGENT_NOW


def test_failed_drop_does_not_put_player_on_waivers():
    tx = [{"type": "waiver", "status": "failed", "status_updated": _ms(NOW - timedelta(hours=2)), "drops": {"1": 5}}]
    out = _run(_frame(("1", "KC")), {"KC": _game(NOW + timedelta(hours=3))}, transactions=tx)
    assert out.loc["1", "acquisition"] == acq.FREE_AGENT_NOW


@pytest.mark.parametrize(
    "league,matchups,kwargs,needle",
    [
        ({"settings": {"daily_waivers": 1}}, {"KC": _game(NOW + timedelta(hours=3))}, {}, "Daily waivers"),
        (LEAGUE, {}, {}, "schedule"),
        (LEAGUE, {"KC": {"week": 12, "bye": False, "kickoff_at": None}}, {}, "kickoff"),
        (LEAGUE, {"KC": _game(NOW + timedelta(hours=3))}, {"transactions_ok": False}, "transactions"),
    ],
)
def test_insufficient_data_is_unknown_with_a_reason(league, matchups, kwargs, needle):
    out = _run(_frame(("1", "KC")), matchups, league=league, **kwargs)
    assert out.loc["1", "acquisition"] == acq.UNKNOWN
    assert needle.lower() in out.loc["1", "acquisition_reason"].lower()


def test_offseason_and_unreported_clear_days_are_unknown():
    off = acq.annotate_acquisition(_frame(("1", "KC")), LEAGUE, [], matchup_by_team={}, week=0, offseason=True, now=NOW)
    assert off.loc[0, "acquisition"] == acq.UNKNOWN
    tx = [{"type": "waiver", "status": "complete", "status_updated": _ms(NOW - timedelta(hours=5)), "drops": {"1": 5}}]
    out = _run(_frame(("1", "KC")), {"KC": _game(NOW + timedelta(hours=3))}, league={"settings": {}}, transactions=tx)
    assert out.loc["1", "acquisition"] == acq.UNKNOWN


# --- ranking -------------------------------------------------------------------------------------


def _wire(rows):
    df = pd.DataFrame(rows)
    df["stale_free_agent"] = False
    df["injury_replacement_fit"] = False
    return df


def _cand(pid, acquisition, *, score=100.0, trending=False, can_start=True, cover="", ppg=11.0):
    return {
        "player_id": pid, "name": pid, "position": "RB", "team": "KC", "dynasty_score": score,
        "acquisition": acquisition, "acquisition_can_start_this_week": can_start and acquisition == acq.FREE_AGENT_NOW,
        "sleeper_trending_add": trending, "injury_cover_for": cover, "status": "Active", "active": True,
        "waiver_actionable": True, "workload_trend": "", "value_score": score,
        "ppg": ppg, "games_played": 10,
    }


def _rank(rows, needed=("RB",)):
    return waivers_logic.rank_priority_add_candidates(
        _wire(rows), score_field="dynasty_score", needed_positions=list(needed), league_settings={},
        roster_df=pd.DataFrame(), max_items=6,
    )


def test_locked_player_is_not_a_priority_add():
    ranked = _rank([_cand("L", acq.LOCKED_UNTIL_WAIVERS), _cand("F", acq.FREE_AGENT_NOW, score=90)])
    assert list(ranked["player_id"]) == ["F"]


def test_free_agent_outranks_an_equal_on_waivers_player_and_flags_the_steal():
    ranked = _rank([_cand("W", acq.ON_WAIVERS), _cand("F", acq.FREE_AGENT_NOW)])
    assert list(ranked["player_id"]) == ["F", "W"]
    flags = dict(zip(ranked["player_id"], ranked["steal_available"]))
    assert flags == {"F": True, "W": False}


def test_boost_weighs_several_factors_not_one_rule():
    # Same need and score: injury cover + trending free agent beats a plain free agent,
    # and a free agent on bye (cannot start) is no steal.
    ranked = _rank([
        _cand("plain", acq.FREE_AGENT_NOW),
        _cand("hot", acq.FREE_AGENT_NOW, trending=True, cover="Starter"),
        _cand("bye", acq.FREE_AGENT_NOW, can_start=False),
    ])
    assert ranked["player_id"].iloc[0] == "hot"
    steal = dict(zip(ranked["player_id"], ranked["steal_available"]))
    assert steal["bye"] is False and steal["plain"] is True


def test_boost_does_not_lift_a_free_agent_who_fills_no_need():
    ranked = _rank([_cand("F", acq.FREE_AGENT_NOW, score=10)], needed=("WR",))
    assert ranked.empty or not bool(ranked["steal_available"].iloc[0])


def test_low_production_free_agent_is_never_a_steal():
    """A free agent who fills the need but has scored ~2 points all season is not "starter-level"."""
    ranked = _rank([_cand("CJ", acq.FREE_AGENT_NOW, ppg=0.3), _cand("real", acq.FREE_AGENT_NOW, ppg=11.0)])
    steal = dict(zip(ranked["player_id"], ranked["steal_available"]))
    assert steal["real"] is True
    assert steal.get("CJ", False) is False


def test_steal_needs_real_ppg_and_games():
    base = {"position": "WR"}
    assert waivers_logic.steal_has_production({**base, "ppg": 9.0, "games_played": 8})
    assert not waivers_logic.steal_has_production({**base, "ppg": 0.3, "games_played": 8})
    assert not waivers_logic.steal_has_production({**base, "ppg": 20.0, "games_played": 1})
    assert not waivers_logic.steal_has_production(base)
