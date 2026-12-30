"""Shared-league seats must not change a single-player game: the digests below were taken on the code before seats existed."""

from __future__ import annotations

from modules.sim.game_state import GameState, fold
from tests.test_sim_game_engine import season

PINNED = {
    (11, ()): ("3d00eab7e4f1289e811aa7ee7b6f1948578fc24ff37a0c148860d705fea773e1", 585),
    (23, (("teams", 8),)): ("f892759107221dec2ae9432f723ed80a4de9e6c14d44205e989552f745b1c51b", 407),
}


def test_single_player_season_digest_is_byte_identical_to_before_seats():
    for (seed, kw), (digest, events) in PINNED.items():
        snap, state, em, _ = season(seed, **dict(kw))
        assert state.digest() == digest and state.seq == events
        assert state.seats == {}


def test_single_player_replay_matches_the_live_fold():
    snap, state, em, _ = season(11)
    replayed = fold(snap, em.events, GameState(snap))
    assert replayed.digest() == state.digest() == PINNED[(11, ())][0]
