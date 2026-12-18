from modules import player_availability as pa


def test_healthy_and_unknown_statuses_have_no_block():
    for status in (None, "", "  ", "Healthy", "Active", "nan", float("nan")):
        assert pa.build_availability(status) is None


def test_ir_gets_clean_label_and_honest_return_note():
    block = pa.build_availability("IR", "Hamstring", "Placed on IR")
    assert block["label"] == "Injured Reserve"
    assert block["unavailable"] is True
    assert block["body_part"] == "Hamstring"
    assert block["report"] == "Placed on IR"
    assert block["return_note"] == "No return date reported"


def test_missing_detail_is_none_not_invented():
    block = pa.build_availability("Questionable")
    assert block["label"] == "Questionable"
    assert block["unavailable"] is False
    assert block["body_part"] is None
    assert block["report"] is None


def test_news_explaining_injury_picks_latest_recent_injury_item_only():
    now = 10_000_000.0
    items = [
        {"title": "old", "event_type": "injury/status", "published_ts": now - 40 * 86400},
        {"title": "role", "event_type": "role/depth chart", "published_ts": now - 3600},
        {"title": "rumor", "event_type": "injury/status", "published_ts": now - 7200, "speculative": True},
        {"title": "a", "event_type": "injury/status", "published_ts": now - 5 * 86400},
        {"title": "b", "event_type": "injury/status", "published_ts": now - 2 * 86400},
        {"title": "undated", "event_type": "injury/status", "published_ts": None},
    ]
    assert pa.news_explaining_injury(items, now_ts=now)["title"] == "b"
    assert pa.news_explaining_injury(items[:3], now_ts=now) is None


YAHOO_ROUNDUP = "NFL Injury Report, Week 15: Gibbs, Lawrence, Irving and more"


def test_roundup_headline_is_not_a_players_injury_report():
    now = 10_000_000.0
    roundup = {"title": YAHOO_ROUNDUP, "event_type": "injury/status", "published_ts": now - 3600,
               "summary": "Also Achane (knee) is on injured reserve."}
    own = {"title": "Dolphins RB De'Von Achane out for the season with a knee injury", "event_type": "injury/status",
           "published_ts": now - 86400}
    assert pa.is_roundup_headline(YAHOO_ROUNDUP)
    assert not pa.is_roundup_headline(own["title"])
    # The newer roundup names other players only; it must not be picked for Achane.
    assert pa.news_explaining_injury([roundup], now_ts=now, player_name="De'Von Achane") is None
    assert pa.news_explaining_injury([roundup, own], now_ts=now, player_name="De'Von Achane")["title"] == own["title"]
    # A headline naming the player (by surname) matches.
    assert pa.news_explaining_injury(
        [{"title": "Achane (knee) placed on IR", "event_type": "injury/status", "published_ts": now - 60}],
        now_ts=now, player_name="De'Von Achane",
    )["title"] == "Achane (knee) placed on IR"
    # A roundup that does name him is still a roundup.
    both = {"title": "Injury roundup: Achane, Gibbs, Lawrence", "event_type": "injury/status", "published_ts": now - 60}
    assert pa.news_explaining_injury([both], now_ts=now, player_name="De'Von Achane") is None
    # Without a player name the old behavior is unchanged.
    assert pa.news_explaining_injury([roundup], now_ts=now)["title"] == YAHOO_ROUNDUP
