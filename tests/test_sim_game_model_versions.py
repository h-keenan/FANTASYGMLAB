"""Saved games keep the player model they were created with.

``player_model_v1.py`` is a frozen copy of player-model-1; a game stored with ``player_model-player-model-1``
must replay and resume with exactly the same results after newer models ship."""

from __future__ import annotations

import hashlib
from dataclasses import replace
from pathlib import Path

from modules.sim import game_scoring, player_model, player_model_v1, player_model_v2, player_model_v3, player_model_v4, player_model_v5, player_model_v6, player_model_v7, player_model_v8, player_model_v9
from tests.test_sim_game_engine import BYES, ROWS, InMemoryBackend
from tests import test_sim_game_engine as eng

V1_ID = "player_model-player-model-1"
V2_ID = "player_model-player-model-2"
V3_ID = "player_model-player-model-3"
V4_ID = "player_model-player-model-4"
V5_ID = "player_model-player-model-5"
V6_ID = "player_model-player-model-6"
V7_ID = "player_model-player-model-7"
V8_ID = "player_model-player-model-8"
V9_ID = "player_model-player-model-9"
V10_ID = "player_model-player-model-10"
# sha256 of modules/sim/player_model_v9.py: the frozen copy of player-model-9 before game-day status, rookies by slot, receivers on one team and the running-back breakout (player-model-10)
V9_SHA256 = "5aa9321ed26da6b83bc7c5711d3478a6ae44e5dfc4e444e9e68c1a77e71f7e94"
# state digests after weeks 2..6 for seed 11 / user slot 4 (the old-flags game of ``_play``), produced by the player-model-9 code (the default of origin/main) before player-model-10 existed
GOLDEN_V9_DIGESTS = {
    2: "ac4ab94a0189c3efdf1f43f60e831adb4f8f74d379fe8c7fbd784a93b8f62a4a",
    3: "ebb5223715c8f88d88234316e52244c320f8e26c589ad80be8616fa95755ef9e",
    4: "c344f0bcb9005e2e594bf11fbc1ff135956e42e32e2a005d71833d975ca51254",
    5: "abe7e4406cb3da1ca8af906eed05f0e704c1326fb6b8d70767e4a719c80c278b",
    6: "465465bc0e57579e0a67fa0faea7abc19b52987e45f605a2f8ec1b37359c544a",
}
# the same for a game with every current rule flag on (the ``_play_modern`` flags): seed 11 weeks 2..6 and seed 7 weeks 2..9
GOLDEN_V9_MODERN = {
    11: {
        2: "e1397cabece000211b040167998ea7f9631c00fc2855be1c82aa8d071fb67f41",
        3: "a25cd2b2056fc05e560910dd8a6eafd1ce82c7b42cd833164409cc93c58d1b7e",
        4: "8691a3016206e5f71fd25dc76c22c021f51dea38695b6b2145108711f91806eb",
        5: "f673a1fff35a6ab0ca690efce40930e85e40fc5bc594d85c53d00d764e631ca2",
        6: "d51fdfbf63618b9c6bd8ce5f2cbba00e0c38211a84ee2b0440d636cf27a226fe",
    },
    7: {
        2: "d9139fd695f2c06e87e9908d8db991619ab031af155879ab7e737f471b2b843f",
        3: "18e6cdd6046a68565c89c29c91757fe9a7361cb6f553e06cba712d5cc7cf7e24",
        4: "962ba4ee40e103eb0846e816c805548ade46b0600ed3c2d41876b4ef60f73942",
        5: "81934da6a0052f7dc55743d71649fbbe7c7d79bf403604fc748641dde4c3ac40",
        6: "fda203e3a454f9218bd9245e57df863891fa4135052a0cc75a4e220ce8f8d345",
        7: "2a11bcb05905e810e2e9a9f224da3f37925cc5be83ee442f1abf1a2157495b1f",
        8: "65bf49a1ec7f0df77c2bb48c3b58666b8810861e5c3c50ebf4dda5d537f12f91",
        9: "f8d0764d344c94aa94ffc050ea385d294258255df05627a01afd13812cc3b660",
    },
}
# sha256 of modules/sim/player_model_v8.py: the frozen copy of player-model-8 before teammates, backups, kickers and injuries (player-model-9)
V8_SHA256 = "7d7bf3dfd49376fc8e54a455d1fcd4b335ccb8e78144c58642fd619247552ed1"
# state digests after weeks 2..6 for seed 11 / user slot 4 (the old-flags game of ``_play``), produced by the player-model-8 code (the default of origin/main) before player-model-9 existed
GOLDEN_V8_DIGESTS = {
    2: "3ee82f33c4aab27014c36275f04b8bfd630f7f243edc34f34e41e768817bbad8",
    3: "042641d3d5681eed0174acad9427df747ecc9884e91f1e2e1b672c2daac8a70d",
    4: "ffb8b73a960096d6f620da9fa4fed76b2f3d969189fa4a47d7d199544f8a1a33",
    5: "48d5a9b39a39caffc108fb83fafc3eae0ab6f5a59881d458e3941d55511cb612",
    6: "9f11f6122532103c1f26ff5c9da51f83515ec6ee216050336085264e03fe92d2",
}
# the same for a game with every current rule flag on (oneseason / autosub / credit / fill / steady and the defaults: world_v, defense_v, injury_v ...): seed 11 weeks 2..6 and seed 7 weeks 2..9
GOLDEN_V8_MODERN = {
    11: {
        2: "69a95b8b696f0f0d57119553f590938304af307a3851f95b63c7ca339d77db4b",
        3: "60a4285d39ba834f4755d1b7a400a54be321cd90937bb36ab154c1357ac36c3a",
        4: "d65f13adc7bd3d3433d1169982d84d65a841c9322f5097eed29a3752d26dc1a7",
        5: "5748300d7a011b34d24341748c7ab4bad145f797fe1279e74bf9e22c98e5cba0",
        6: "36e8d8460d40ec2b6678f28b34b220ef5bf05805fc9077e37a6f1b84816b7047",
    },
    7: {
        2: "159eeb8267bf613f5915314bedc6271200b3370cb1a5a4eb982d71d7e227898e",
        3: "dbeb930be936fde12ae138aeec37815cbe54e03abae80fbc6f8f6ad08ac90ea2",
        4: "2a0cd9f45e489227fd67b8f69f2dfd52d103c79e20af52373d7cfd3ab9f4019e",
        5: "d5870b0d659f309726d385dbb4cebf963392dff24c216acf0401bef7c480d32c",
        6: "6f0c734d5b4be213afb26bee978fb6e9835cf9b00b722ea1af51381faf94ff3f",
        7: "9a29801202eda3380c1f06db8a2af69a723c8b2879da320ed4a8a15ace173a52",
        8: "ea893e5b729d8b2d9c6195121370281b64c207662f92b2123030e818fb57904a",
        9: "082d0361ae6d84589f59441ee3e9942ac830f86b72ca91f2c461f45186e97e8f",
    },
}
# sha256 of modules/sim/player_model_v7.py: the frozen copy of player-model-7 before the shallower top-tier bust (player-model-8)
V7_SHA256 = "7184fe31a43ee60db6f284bce6333f1fe48c8a3f9d36a3ffcabf2f3d225f62e8"
# state digests after weeks 2..6 for seed 11 / user slot 4 (ai_v 0), produced by the player-model-7 code (the default of origin/main) before player-model-8 existed
GOLDEN_V7_DIGESTS = {
    2: "e161df3466312cebd661993ec8d7b755a139908e22478775b2138488938599e7",
    3: "dbc195f2fe3db8bfaf2f7705296b36d9504d6d9a8119da260a5e3c242bf35386",
    4: "0fe506c358b662883f848dbdb3e2e78d6fffb108f23ff317917aef8dcc118a42",
    5: "9dd015a4f19cb9c1b7a748095397a84356203e8d059ac1d3d78da8dc8d97d6f6",
    6: "cc832ee1b9c852a5ab732218a84f2a1aaaca78aae6f4b76c9affeda44f2a556f",
}
# sha256 of modules/sim/player_model_v6.py: the frozen copy of player-model-6 before rookie outcome variance (player-model-7)
V6_SHA256 = "43fedc4328ec41b18f745d255fdb366f97bd2cad3cbb74d343da303504e19b39"
# sha256 of modules/sim/player_model_v5.py: the frozen copy of player-model-5 before the single-game tail bounds (player-model-6)
V5_SHA256 = "7f7aac6d2676b1d35b917eebd6bf9a3f57744eb68a94b941f5b5231b16cda8a1"
# state digests after weeks 2..6 for seed 11 / user slot 4 (ai_v 0), produced by the player-model-5 code (the default of origin/main) before player-model-6 existed
GOLDEN_V5_DIGESTS = {
    2: "edc0aa219ecec85a7cb71c92ffadf8b215bf367bc3ff961e5e10a4e9564fd337",
    3: "12f27dc20ae0490392a0aae8438cdc5822b41376223bd02c255cafa010835e01",
    4: "011cf3fb314ccf0287f62ebc177afe909eb94f41eeb234f9a27a1046f1445d1c",
    5: "1b46460a43157ab61c928f55020e5441093f4e8d05707c768ef3fa9e30605abf",
    6: "762c5fe8c44e498e0cd5cb6a03f5d89bd60275e46804a64bbd891170794a2770",
}
# sha256 of modules/sim/player_model_v4.py: the frozen copy of player-model-4 before the in-season path tilt (player-model-5)
V4_SHA256 = "af2ccc8062b0ea6b72a6de9ba291d6655bb8c80c6fc8896ce11c7a63f1507dfe"
# state digests after weeks 2..6 for seed 11 / user slot 4 (ai_v 0), produced by the player-model-4 code before player-model-5 existed
GOLDEN_V4_DIGESTS = {
    2: "16845171ac1717edde30e2d51dc5043ac4269f9738f83c586c932d6f31de7c23",
    3: "d5afe24f87fafbd31afe2161b60b7f34cf6313b5701e20315ed682805595e303",
    4: "61b468d52d92989435eea5f2e37eb950927bef59ee620b46fd2c240a7e54b6b2",
    5: "9b1dc12e2bb67f44e9e29bcf614e14c777de55a39ea82f8aa07c199168010e4d",
    6: "28511111c0bc86d841b41b873d9b131561c9c28f0aa0af372159756c83326361",
}
# sha256 of modules/sim/player_model_v3.py: the frozen copy of player-model-3 (multiplicative team roles) before player-model-4
V3_SHA256 = "a3516d0163b00d67710961774582dea310875cf9e603e64ffb1d288b8eaa8c75"
# state digests after weeks 2..6 for seed 11 / user slot 4, produced by the player-model-3 code before player-model-4 existed
GOLDEN_V3_DIGESTS = {
    2: "f735464118e9d00e231844cdc501fad68c1051e1a2219d122c033572ca6c91e0",
    3: "278b72d1596deb28a9c3fabef7af9b732aaeeb4329b8002fdf361ad3d300cb8c",
    4: "d07ae0281cc0e60a908fdab4a7d55fb69e595d6bd8e2e3bf77e0fb0febdf41b8",
    5: "cee768074372bd424016744b662465873ef45bcbc72a8c11739661b12f66f984",
    6: "97f20e407b48d7ab3b6f1ca39b54ff3a6b6ce086c98e1746676bb94f1af403a2",
}
# sha256 of modules/sim/player_model_v2.py: the frozen copy of player-model-2 as it was before team roles (player-model-3)
V2_SHA256 = "0f688ea2b0abb7656e2b1becc4416de06ed82e37ced658a61d9c16881202ec64"
# state digests after weeks 2..6 for seed 11 / user slot 4, produced by the player-model-2 code before team roles existed
GOLDEN_V2_DIGESTS = {
    2: "d0950036e9d540026d8c15ad0ec9869f142bb761c161a714eca28ad6ac300094",
    3: "d998d52cb2162ea2f148e956d08b4badbd92d3db05776b71f57a72639cb08684",
    4: "f89e0eabf1221d062964391677d99db42ff56997617b2cd718050cd737532397",
    5: "77b42d0764f25ef0af51a149f3e9991561a6303d151d92bdd8c159a86aed2845",
    6: "c9165f495b2c862b65e3858b575571ff0671f5db2c611738f3ba1d30605abae0",
}
# sha256 of modules/sim/player_model_v1.py as shipped in player-model-1 (origin/main before the v2 audit)
V1_SHA256 = "c97d05e9a6875db3c9d03e7ff44b40dd9f8a02df64e2bd9e794cbf2658aa5f1e"
# state digests after weeks 1..STOP_WEEK for seed 11 / user slot 4, produced by the player-model-1 code before v2 existed
GOLDEN_V1_DIGESTS = {
    2: "2a281ad6357e46320a06c82c912aa71e176033dc716c1c064bad42650069cd07",
    3: "40c8e42e7c3a9c513ee4ff736e032fab046094175c0da9947038cdf04e590563",
    4: "50401df981d8544ced75edbbec3ae7070f3adbb74736663113c7e28d910b341d",
    5: "9a55e9134e3f6a84cf3ae283697cc0df56aa4c16cc75b329c2519f984930bedb",
    6: "060894f427c11bf2089aec37a002351aca6a24c63053044c9d21d97fade52b87",
}
STOP_WEEK = 6


def _play(model_id: str, seed: int = 11, stop_week: int = STOP_WEEK):
    snap = eng.build_snapshot(ROWS, BYES, replace(eng.GameSettings.parse({"user_slot": 4}), reserve_v=0, ir_slots=0, ai_v=0, hint_v=0, world_v=0, econ_v=0, incumbent_v=0, defense_v=0, injury_v=0, cap_v=0, posture_v=0, cover_v=0, wrapped_v=0), seed, scoring_model=model_id)  # settings of a save from before IR/taxi
    store = eng.GameStore(InMemoryBackend())
    row = store.create_game("u", snapshot=snap, seed=seed)
    gid = row["id"]
    state = eng.GameState(snap)
    em = eng.Emitter(state, snap)
    ctx = eng.DraftContext(snap, state)
    eng.run_ai_picks(ctx, em, seed)
    eng.auto_for_user(ctx, em, seed)
    eng.finish_draft(em, snap, state, seed)
    store.append_events("u", gid, em.events)
    store.save_checkpoint("u", gid, state, state.week)
    digests = {}
    while state.status != "complete" and state.week < stop_week:
        em = eng.Emitter(state, snap)
        eng.advance(em, snap, state, seed)
        store.append_events("u", gid, em.events)
        store.save_checkpoint("u", gid, state, state.week)
        digests[state.week] = state.digest()
    return store, gid, snap, state, digests


def test_v1_module_is_a_frozen_copy():
    path = Path(player_model_v1.__file__)
    assert hashlib.sha256(path.read_bytes()).hexdigest() == V1_SHA256, "player_model_v1.py must never change"
    assert player_model_v1.MODEL_VERSION == "player-model-1"
    assert player_model.MODEL_VERSION == "player-model-10"


def test_v2_module_is_a_frozen_copy():
    assert hashlib.sha256(Path(player_model_v2.__file__).read_bytes()).hexdigest() == V2_SHA256, "player_model_v2.py must never change"
    assert player_model_v2.MODEL_VERSION == "player-model-2"


def test_get_model_routes_each_id_to_its_own_module_and_new_games_use_the_latest():
    assert game_scoring.get_model(V1_ID)._m is player_model_v1
    assert game_scoring.get_model(V2_ID)._m is player_model_v2 and game_scoring.get_model(V3_ID)._m is player_model_v3
    assert game_scoring.get_model(V4_ID)._m is player_model_v4 and game_scoring.get_model(V5_ID)._m is player_model_v5 and game_scoring.get_model(V6_ID)._m is player_model_v6 and game_scoring.get_model(V7_ID)._m is player_model_v7 and game_scoring.get_model(V8_ID)._m is player_model_v8 and game_scoring.get_model(V9_ID)._m is player_model_v9 and game_scoring.get_model(V10_ID)._m is player_model
    assert game_scoring.get_model(V1_ID).model_id == V1_ID and game_scoring.get_model(V2_ID).model_id == V2_ID
    assert game_scoring.default_model().model_id == V10_ID
    assert game_scoring.get_model(game_scoring.FALLBACK_ID).model_id == game_scoring.FALLBACK_ID
    assert game_scoring.get_model("").model_id == game_scoring.FALLBACK_ID


def test_unknown_model_ids_fall_back_to_the_default_with_a_note():
    model, note = game_scoring.resolve_model("player_model-player-model-99")
    assert model.model_id == V10_ID and note and "player_model-player-model-99" in note
    for known in (V1_ID, V2_ID, V3_ID, V4_ID, V5_ID, V6_ID, V7_ID, V8_ID, V9_ID, V10_ID, game_scoring.FALLBACK_ID, None):
        assert game_scoring.resolve_model(known)[1] is None


def test_v1_and_v2_really_produce_different_seasons():
    a = game_scoring.get_model(V1_ID).week
    assert a is not game_scoring.get_model(V2_ID).week
    p = {"player_id": "x", "pos": "WR", "age": 25.0, "team": "KC", "projection_mean_ppg": 12.0, "is_rookie": False}
    m1, m2 = game_scoring.get_model(V1_ID), game_scoring.get_model(V2_ID)  # v2 vs v3 share one season story; v1 differs
    r = lambda m: m.profile(p, player_model.profile_rng(3, "x")).season_mean_ppg  # noqa: E731
    assert r(m1) != r(m2)


def test_a_game_created_under_v1_replays_and_resumes_identically():
    store, gid, snap, state, digests = _play(V1_ID)
    assert snap.scoring_model == V1_ID
    assert GOLDEN_V1_DIGESTS and digests == GOLDEN_V1_DIGESTS, "v1 game results changed"
    resumed = store.load_state("u", gid, snap, use_checkpoint=True)
    replayed = store.load_state("u", gid, snap, use_checkpoint=False)
    assert resumed.digest() == replayed.digest() == state.digest() == GOLDEN_V1_DIGESTS[STOP_WEEK]
    # continuing the reloaded game lands on the same season as one that never stopped
    em = eng.Emitter(resumed, snap)
    while resumed.status != "complete":
        eng.advance(em, snap, resumed, 11)
    _, _, _, full, _ = _play(V1_ID, stop_week=99)
    assert resumed.digest() == full.digest()


def test_v2_games_still_resume_equal_replay():
    store, gid, snap, state, _ = _play(V2_ID)
    assert store.load_state("u", gid, snap, use_checkpoint=True).digest() == store.load_state("u", gid, snap, use_checkpoint=False).digest() == state.digest()


def test_a_game_created_under_v2_replays_and_resumes_identically():
    store, gid, snap, state, digests = _play(V2_ID)
    assert snap.scoring_model == V2_ID and digests == GOLDEN_V2_DIGESTS, "v2 game results changed"
    assert store.load_state("u", gid, snap, use_checkpoint=False).digest() == GOLDEN_V2_DIGESTS[STOP_WEEK]


def test_v3_module_is_a_frozen_copy():
    assert hashlib.sha256(Path(player_model_v3.__file__).read_bytes()).hexdigest() == V3_SHA256, "player_model_v3.py must never change"
    assert player_model_v3.MODEL_VERSION == "player-model-3" and player_model_v3.TEAM_ROLES


def test_a_game_created_under_v3_replays_and_resumes_identically():
    store, gid, snap, state, digests = _play(V3_ID)
    assert snap.scoring_model == V3_ID and digests == GOLDEN_V3_DIGESTS, "v3 game results changed"
    assert store.load_state("u", gid, snap, use_checkpoint=False).digest() == GOLDEN_V3_DIGESTS[STOP_WEEK]


def test_v4_games_resume_equal_replay():
    store, gid, snap, state, _ = _play(V4_ID)
    assert store.load_state("u", gid, snap, use_checkpoint=True).digest() == store.load_state("u", gid, snap, use_checkpoint=False).digest() == state.digest()


def test_v4_module_is_a_frozen_copy():
    assert hashlib.sha256(Path(player_model_v4.__file__).read_bytes()).hexdigest() == V4_SHA256, "player_model_v4.py must never change"
    assert player_model_v4.MODEL_VERSION == "player-model-4" and not hasattr(player_model_v4, "PATH_TILT")


def test_a_game_created_under_v4_replays_and_resumes_identically():
    store, gid, snap, state, digests = _play(V4_ID)
    assert snap.scoring_model == V4_ID and digests == GOLDEN_V4_DIGESTS, "v4 game results changed"
    assert store.load_state("u", gid, snap, use_checkpoint=False).digest() == GOLDEN_V4_DIGESTS[STOP_WEEK]


def test_v5_module_is_a_frozen_copy():
    assert hashlib.sha256(Path(player_model_v5.__file__).read_bytes()).hexdigest() == V5_SHA256, "player_model_v5.py must never change"
    assert player_model_v5.MODEL_VERSION == "player-model-5" and hasattr(player_model_v5, "PATH_TILT") and not hasattr(player_model_v5, "STAT_CAPS")


def test_a_game_created_under_v5_replays_and_resumes_identically():
    store, gid, snap, state, digests = _play(V5_ID)
    assert snap.scoring_model == V5_ID and digests == GOLDEN_V5_DIGESTS, "v5 game results changed"
    assert store.load_state("u", gid, snap, use_checkpoint=False).digest() == GOLDEN_V5_DIGESTS[STOP_WEEK]


def test_v6_module_is_a_frozen_copy():
    assert hashlib.sha256(Path(player_model_v6.__file__).read_bytes()).hexdigest() == V6_SHA256, "player_model_v6.py must never change"
    assert player_model_v6.MODEL_VERSION == "player-model-6"
    assert player_model_v6.SEASON.sig_rook == 0.0 and not hasattr(player_model_v6.SEASON, "bust_sd_rook")
    assert player_model.SEASON.bust_sd_rook > 0.0 and player_model.SEASON.sig_rook_add > 0.0


def test_v7_module_is_a_frozen_copy_and_a_v7_game_replays_identically():
    assert hashlib.sha256(Path(player_model_v7.__file__).read_bytes()).hexdigest() == V7_SHA256, "player_model_v7.py must never change"
    assert player_model_v7.MODEL_VERSION == "player-model-7" and not hasattr(player_model_v7.SEASON, "bust_sd_star")
    assert player_model_v8.SEASON.bust_sd_star > 0.0 and player_model_v8.SEASON.pu_star < 0.0
    store, gid, snap, state, digests = _play(V7_ID)
    assert snap.scoring_model == V7_ID and digests == GOLDEN_V7_DIGESTS, "v7 game results changed"
    assert store.load_state("u", gid, snap, use_checkpoint=False).digest() == GOLDEN_V7_DIGESTS[STOP_WEEK]


def test_v8_changes_only_the_top_tier_bust():
    """A starter / flex / depth player draws the same season under v7 and v8 (the star terms are zero at or below the reference tier). ``player_model`` is v10 now; v8 is its frozen copy."""

    import numpy as np

    for proj in (3.0, 6.0, 9.0, 11.0):
        r1, r2 = player_model_v7.profile_rng(5, "x"), player_model_v8.profile_rng(5, "x")
        p = {"player_id": "x", "pos": "WR", "age": 25.0, "team": "KC", "projection_mean_ppg": proj, "is_rookie": False}
        a = player_model_v7.draw_season_profile(p, r1)
        b = player_model_v8.draw_season_profile(p, r2)
        assert a.season_mean_ppg == b.season_mean_ppg and a.archetype == b.archetype
    u = {"cat": np.array([0.2]), "z1": np.array([0.0]), "z2": np.array([-2.0]), "g": np.array([1.0]), "c2": np.array([0.99])}
    args = (np.array([2]), np.array([20.0]), np.array([25.0]), np.array([False]), u)
    # a star in a bust season: shallower than in v7 (same draw, smaller log-sd)
    assert player_model_v8.season_level(*args)[1][0] > player_model_v7.season_level(*args)[1][0]


def test_v7_games_resume_equal_replay():
    store, gid, snap, state, _ = _play(V7_ID)
    assert store.load_state("u", gid, snap, use_checkpoint=True).digest() == store.load_state("u", gid, snap, use_checkpoint=False).digest() == state.digest()


def _play_modern(model_id: str, seed: int, stop_week: int):
    """A game with every current rule flag on (the defaults of a new game), digests after each week up to ``stop_week``."""

    snap = eng.build_snapshot(ROWS, BYES, eng.GameSettings.parse({"user_slot": 4, "oneseason_v": 1, "autosub_v": 1, "credit_v": 1, "fill_v": 1, "steady_v": 1}), seed, scoring_model=model_id)
    state = eng.GameState(snap)
    em = eng.Emitter(state, snap)
    ctx = eng.DraftContext(snap, state)
    eng.run_ai_picks(ctx, em, seed)
    eng.auto_for_user(ctx, em, seed)
    eng.finish_draft(em, snap, state, seed)
    digests = {}
    while state.status != "complete" and state.week < stop_week:
        em = eng.Emitter(state, snap)
        eng.advance(em, snap, state, seed)
        digests[state.week] = state.digest()
    return snap, digests


def test_v8_module_is_a_frozen_copy_and_a_v8_game_replays_identically():
    assert hashlib.sha256(Path(player_model_v8.__file__).read_bytes()).hexdigest() == V8_SHA256, "player_model_v8.py must never change"
    assert player_model_v8.MODEL_VERSION == "player-model-8"
    assert not hasattr(player_model_v8, "TEAM_SHOCK") and not hasattr(player_model_v8, "ROLE_SCHEME") and not hasattr(player_model_v8, "SHOCK_LOAD")
    assert player_model.TEAM_SHOCK and player_model.ROLE_SCHEME == "lead"
    store, gid, snap, state, digests = _play(V8_ID)
    assert snap.scoring_model == V8_ID and digests == GOLDEN_V8_DIGESTS, "v8 game results changed"
    assert store.load_state("u", gid, snap, use_checkpoint=False).digest() == GOLDEN_V8_DIGESTS[STOP_WEEK]
    assert store.load_state("u", gid, snap, use_checkpoint=True).digest() == state.digest()


def test_a_v8_game_with_every_current_rule_flag_replays_identically():
    """The v8 golden for the modern rules (world_v, defense_v, injury_v, autosub, fill ...): no shock, no lead roles, v8 injuries, v8 kickers."""

    for seed, golden in GOLDEN_V8_MODERN.items():
        snap, digests = _play_modern(V8_ID, seed, max(golden))
        assert snap.scoring_model == V8_ID and digests == golden, f"v8 modern game results changed (seed {seed})"


def test_a_v9_game_plays_resumes_and_replays_identically_and_differs_from_v8():
    store, gid, snap, state, digests = _play(V9_ID)
    assert snap.scoring_model == V9_ID and digests != GOLDEN_V8_DIGESTS
    assert store.load_state("u", gid, snap, use_checkpoint=True).digest() == store.load_state("u", gid, snap, use_checkpoint=False).digest() == state.digest()
    again = _play(V9_ID)[4]
    assert again == digests


def test_v9_module_is_a_frozen_copy_and_a_v9_game_replays_identically():
    assert hashlib.sha256(Path(player_model_v9.__file__).read_bytes()).hexdigest() == V9_SHA256, "player_model_v9.py must never change"
    assert player_model_v9.MODEL_VERSION == "player-model-9"
    assert not hasattr(player_model_v9, "player_shock") and not hasattr(player_model_v9, "game_day_labels") and not hasattr(player_model_v9, "ROOKIE_SLOT_FIT")
    assert game_scoring.get_model(V9_ID)._m is player_model_v9 and game_scoring.get_model(V10_ID)._m is player_model
    assert not game_scoring.get_model(V9_ID).game_day and game_scoring.get_model(V10_ID).game_day
    store, gid, snap, state, digests = _play(V9_ID)
    assert snap.scoring_model == V9_ID and digests == GOLDEN_V9_DIGESTS, "v9 game results changed"
    assert store.load_state("u", gid, snap, use_checkpoint=False).digest() == GOLDEN_V9_DIGESTS[STOP_WEEK]


def test_a_v9_game_with_every_current_rule_flag_replays_identically():
    """Every flag a game of the time could have, and status_v off: the v9 save is the same bytes as before player-model-10 (status_v only ever rides a fresh game)."""

    for seed, golden in GOLDEN_V9_MODERN.items():
        snap, digests = _play_modern(V9_ID, seed, max(golden))
        assert snap.scoring_model == V9_ID and digests == golden, f"v9 modern game results changed (seed {seed})"


def test_a_v10_game_plays_resumes_and_replays_identically_and_differs_from_v9():
    store, gid, snap, state, digests = _play(V10_ID)
    assert snap.scoring_model == V10_ID and digests != GOLDEN_V9_DIGESTS
    assert store.load_state("u", gid, snap, use_checkpoint=True).digest() == store.load_state("u", gid, snap, use_checkpoint=False).digest() == state.digest()
    assert _play(V10_ID)[4] == digests
