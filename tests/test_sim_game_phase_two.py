"""Fantasy Sim phase 2: weekly awards, head-to-head history and the season arc view (display history that older saves lack)."""

from __future__ import annotations

import copy

import pytest

from modules.sim import game_awards
from modules.sim.game_arc import arc_view
from modules.sim.game_state import GameState, fold

from test_sim_game_engine import _persisted, drafted, season

AWARD_KEYS = {"player_of_week", "best_manager", "upset", "hard_luck"}


@pytest.fixture(scope="module")
def played():
    return season(11)


def test_every_regular_week_stores_its_awards_in_order(played):
    snap, state, _, recaps = played
    regular = [r for r in recaps if r["kind"] == "regular"]
    assert len(state.awards) == len(regular) == snap.settings.regular_weeks
    assert [a["week"] for a in state.awards] == [r["week"] for r in regular]
    assert {a["season_no"] for a in state.awards} == {1}
    for entry, recap in zip(state.awards, regular):
        assert entry["items"] == recap["awards"]  # the recap and the history agree
        keys = [i["key"] for i in entry["items"]]
        assert len(keys) == len(set(keys)) and set(keys) <= AWARD_KEYS
        assert {"player_of_week", "best_manager"} <= set(keys)


def test_awards_name_real_facts_of_that_week(played):
    snap, state, _, recaps = played
    for recap in (r for r in recaps if r["kind"] == "regular"):
        scores = {}
        for g in recap["scores"]:
            scores[g["home"]], scores[g["away"]] = g["home_pts"], g["away_pts"]
        for item in recap["awards"]:
            if item["key"] == "best_manager":
                assert 0 < item["efficiency"] <= 1 and item["pts"] == round(scores[item["team_id"]], 1)
            if item["key"] == "hard_luck":
                game = next(g for g in recap["scores"] if item["team_id"] in (g["home"], g["away"]))
                assert game["winner"] is None and scores[item["team_id"]] < scores[item["opponent_id"]]
                assert item["pts"] > sum(scores.values()) / len(scores)
            if item["key"] == "upset":
                assert scores[item["team_id"]] > scores[item["opponent_id"]] and item["rank_gap"] >= game_awards.MIN_UPSET_GAP
            if item["key"] == "player_of_week":
                assert item["player"]["id"] and item["pts"] > 0


def test_the_user_head_to_head_matches_the_games_played(played):
    snap, state, _, recaps = played
    user = snap.user_team.tid
    assert state.h2h_since == {"season_no": 1, "week": 1}
    games = [g for r in recaps for g in r["scores"] if user in (g["home"], g["away"])]
    assert sum(r["w"] + r["l"] + r["t"] for r in state.h2h_user.values()) == len(games)
    assert sum(r["w"] for r in state.h2h_user.values()) == sum(1 for r in recaps if r["your_game"] and r["your_game"]["result"] == "win")
    for opp, row in state.h2h_user.items():
        assert opp != user and row["closest"] is not None and row["last"] is not None


def test_new_history_is_not_part_of_the_digest_and_old_saves_load_without_it(played):
    snap, state, em, _ = played
    with_history = state.digest()
    stripped = state.to_dict()
    for key in ("awards", "h2h_user", "h2h_since"):
        del stripped[key]  # an old checkpoint has none of them
    old = GameState.from_dict(snap, stripped)
    assert old.awards == [] and old.h2h_user == {} and old.h2h_since is None
    assert old.digest() == with_history
    # an old save keeps playing: the next recorded week starts the history honestly from there
    assert arc_view(snap, old)["awards"] == [] and arc_view(snap, old)["rivals_since"] is None


def test_checkpoint_resume_and_full_replay_agree_on_the_history():
    store, gid, snap, final, _ = _persisted(11, stop_week=6)
    resumed = store.load_state("u", gid, snap, use_checkpoint=True)
    replayed = store.load_state("u", gid, snap, use_checkpoint=False)
    assert resumed.awards == replayed.awards == final.awards and len(final.awards) == 5
    assert resumed.h2h_user == replayed.h2h_user == final.h2h_user


def test_recap_carries_the_pre_week_win_chance(played):
    _, _, _, recaps = played
    for r in recaps:
        g = r["your_game"]
        if r["kind"] == "regular" and g:
            assert 0.0 <= g["win_prob"] <= 1.0


def test_arc_view_reads_the_stored_rank_history():
    snap, state, em = drafted(11)
    from modules.sim.game_engine import advance

    for _ in range(5):
        advance(em, snap, state, 11)
    arc = arc_view(snap, state)
    assert [w["week"] for w in arc["weeks"]] == [1, 2, 3, 4, 5] and arc["missing_weeks"] == [] and arc["history_from"] == 1
    for w in arc["weeks"]:
        assert sorted(w["ranks"].values()) == list(range(1, len(snap.tids) + 1))
        assert w["ranks"] == {r["team_id"]: r["rank"] for r in state.recaps[str(w["week"])]["standings"]}
    assert len(arc["picture"]) == len(snap.tids) and [p["rank"] for p in arc["picture"]] == list(range(1, len(snap.tids) + 1))
    assert all(0.0 <= p["odds"] <= 1.0 for p in arc["picture"])
    assert [p["week"] for p in arc["path"]] == list(range(6, snap.settings.regular_weeks + 1))
    assert len(arc["form"]) == 5 and set(r["result"] for r in arc["form"]) <= {"w", "l", "t"}
    assert arc["runs"]["longest_w"] + arc["runs"]["longest_l"] >= 1
    assert arc["awards"][0]["week"] == 5 and len(arc["awards"]) == 5


def test_arc_view_says_which_weeks_have_no_stored_table():
    snap, state, em = drafted(11)
    from modules.sim.game_engine import advance

    for _ in range(4):
        advance(em, snap, state, 11)
    old = copy.deepcopy(state)
    for wk in ("1", "2"):  # a save whose early recaps never carried standings
        old.recaps[wk] = {**old.recaps[wk], "standings": []}
    arc = arc_view(snap, old)
    assert arc["missing_weeks"] == [1, 2] and arc["history_from"] == 3 and [w["week"] for w in arc["weeks"]] == [3, 4]


def test_clinch_and_elimination_are_only_claimed_when_certain():
    snap, state, em = drafted(11)
    from modules.sim.game_engine import advance

    for _ in range(snap.settings.regular_weeks - 1):
        advance(em, snap, state, 11)
    arc = arc_view(snap, state)
    spots = snap.settings.playoff_teams
    for row in arc["picture"]:
        if row["clinch"] == "clinched":
            assert row["rank"] <= spots
        if row["clinch"] == "eliminated":
            assert row["rank"] > spots
