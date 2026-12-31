"""One matcher for "is this article about this player?" (alerts, My news, player news, news alerts)."""

from __future__ import annotations

import pandas as pd

from modules import my_news, news_identity, news_intelligence

PLAYERS = pd.DataFrame(
    [
        {"player_id": "1", "name": "Cole Marsh", "team": "BUF", "position": "QB", "status": "Active"},
        {"player_id": "2", "name": "Cole Marsh", "team": "JAX", "position": "LB", "status": "Active"},
        {"player_id": "3", "name": "Dante Pryor Jr.", "team": "DEN", "position": "WR", "status": "Active"},
        {"player_id": "4", "name": "Dante Pryor", "team": "", "position": "WR", "status": "Inactive"},
        {"player_id": "5", "name": "Tobias Rennick", "team": "MIA", "position": "WR", "status": "Active"},
        {"player_id": "6", "name": "Jared Quill", "team": "SEA", "position": "TE", "status": "Active"},
        {"player_id": "7", "name": "Jonas Quill", "team": "SF", "position": "K", "status": "Active"},
        {"player_id": "8", "name": "Michael Ashby", "team": "CHI", "position": "RB", "status": "Active"},
        {"player_id": "9", "name": "Mike Ashby", "team": "TB", "position": "WR", "status": "Active"},
    ]
)


def _article(title: str, **extra):
    return {"title": title, "summary": "", "link": f"http://x/{abs(hash(title))}", **extra}


def _roster(*ids):
    rows = PLAYERS[PLAYERS["player_id"].isin(ids)]
    return rows["name"].tolist(), rows[["player_id", "name", "team", "position"]].to_dict("records")


def _alerts(title: str, *ids, **extra):
    names, players = _roster(*ids)
    teams = sorted({p["team"] for p in players if p["team"]})
    return my_news.filter_news_for_players(
        [_article(title, **extra)], names, teams, roster_players=players, players_df=PLAYERS
    )


def test_namesake_on_another_team_is_not_an_alert_for_my_player():
    # The audit's case: a Jaguars linebacker's injury was an alert about the Bills quarterback.
    assert _alerts("Jaguars linebacker Cole Marsh ruled out with a hamstring injury", "1") == []
    assert len(_alerts("Bills quarterback Cole Marsh ruled out with a hamstring injury", "1")) == 1
    assert len(_alerts("Jaguars linebacker Cole Marsh ruled out with a hamstring injury", "2")) == 1


def test_a_shared_name_the_text_cannot_settle_is_sent_to_nobody():
    assert _alerts("Cole Marsh ruled out with a hamstring injury", "1") == []
    assert _alerts("Cole Marsh ruled out with a hamstring injury", "2") == []


def test_position_word_settles_a_shared_name_when_no_team_is_named():
    assert len(_alerts("Quarterback Cole Marsh ruled out with a hamstring injury", "1")) == 1
    assert _alerts("Quarterback Cole Marsh ruled out with a hamstring injury", "2") == []


def test_unique_names_keep_their_articles():
    assert len(_alerts("Tobias Rennick ruled out with a hamstring injury", "5")) == 1


def test_generational_suffix_and_a_retired_namesake():
    # The retired father (Inactive) does not make "Dante Pryor" ambiguous for the active Jr.
    assert len(_alerts("Dante Pryor ruled out with a hamstring injury", "3")) == 1
    assert len(_alerts("Broncos receiver Dante Pryor Jr. ruled out with a hamstring injury", "3")) == 1


def test_initials_need_evidence_when_two_players_share_initial_and_surname():
    assert _alerts("J. Quill ruled out with a hamstring injury", "6") == []
    assert len(_alerts("Seahawks tight end J. Quill ruled out with a hamstring injury", "6")) == 1
    assert _alerts("Seahawks tight end J. Quill ruled out with a hamstring injury", "7") == []


def test_first_name_nickname_is_the_same_name():
    # "Mike" and "Michael" read the same, so the two Ashbys are namesakes and the team settles it.
    assert len(_alerts("Bears running back Mike Ashby ruled out with a hamstring injury", "8")) == 1
    assert _alerts("Bears running back Mike Ashby ruled out with a hamstring injury", "9") == []
    assert _alerts("Mike Ashby ruled out with a hamstring injury", "8") == []


def test_ids_on_the_item_decide_first():
    assert _alerts("Cole Marsh ruled out with a hamstring injury", "1", matched_player_id="1") != []
    assert _alerts("Cole Marsh ruled out with a hamstring injury", "1", matched_player_id="2") == []


def test_player_page_news_uses_the_same_matcher():
    page = news_identity.article_names_player
    jag = _article("Jaguars linebacker Cole Marsh ruled out with a hamstring injury")
    assert page(jag, "2", "Cole Marsh", PLAYERS) is True
    assert page(jag, "1", "Cole Marsh", PLAYERS) is False
    assert page(_article("Cole Marsh ruled out"), "1", "Cole Marsh", PLAYERS) is False
    assert page(_article("Tobias Rennick limited in practice"), "5", "Tobias Rennick", PLAYERS) is True


def test_news_alert_resolves_a_shared_name_from_evidence_and_not_otherwise():
    kwargs = {"my_roster_ids": ["1"], "player_name_to_id": news_intelligence.canonical_player_name_index(PLAYERS), "players_df": PLAYERS}
    jag = news_intelligence.contextual_news_alert_from_article(
        _article("Jaguars linebacker Cole Marsh ruled out with a hamstring injury"), **kwargs
    )
    assert jag.event.player_id == "2"
    bare = news_intelligence.contextual_news_alert_from_article(_article("Cole Marsh ruled out with a hamstring injury"), **kwargs)
    assert not bare.event.player_id


def test_a_new_frame_never_gets_the_old_frames_directory():
    """Remembered by the frame itself, not its address: tomorrow's teams are tomorrow's."""

    import pandas as pd

    from modules import news_identity

    def frame(team):
        return pd.DataFrame([{"player_id": "1", "name": "Pat Example", "team": team, "position": "QB"}])

    for team in ("KC", "BUF", "DAL", "KC"):
        found = news_identity.namesake_directory(frame(team)).by_canon[news_identity.canon_name("Pat Example")]
        assert [p.team for p in found] == [team]
