

def test_dropped_web_events_are_tracked_and_week_prop_is_allowed():
    from modules import launch_analytics as la

    for name in ("fantasy_sim_opened", "seo_cta_clicked", "trade_offer_built", "trade_offer_opened_in_analyzer"):
        assert name in la.TRACKED_EVENTS
    assert "week" in la.ALLOWED_PROP_KEYS
