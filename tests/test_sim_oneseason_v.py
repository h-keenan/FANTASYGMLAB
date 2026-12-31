"""oneseason_v 1: a one-season game's AI drafts take no taste for age; dynasty and every older save keep theirs."""

from __future__ import annotations

import hashlib
import json

from modules.sim.calibration import realism_p1_report as rep
from modules.sim.game_types import ONESEASON_VERSION, GameSettings


def _picks(seed: int, flags: dict, extra: dict | None = None) -> list[str]:
    events: list = []
    rep._new_game(seed, flags, extra, events)
    return [str(e["payload"]["pid"]) for e in events if e.get("type") == "draft_pick"]


def test_gate_and_serialization():
    assert GameSettings.parse({}).oneseason_v == 0  # ranked, Daily and friend leagues are not opted in
    s = GameSettings.parse({"oneseason_v": ONESEASON_VERSION})
    assert ONESEASON_VERSION == 1 and s.oneseason_v == 1 and s.to_dict()["oneseason_v"] == 1
    assert GameSettings.parse({"mode": "dynasty", "oneseason_v": 1}).oneseason_v == 0
    assert s.policy.draft_age_mult == 0.0
    d = s.to_dict()
    d.pop("oneseason_v")
    old = GameSettings.from_dict(d)
    assert old.oneseason_v == 0 and "oneseason_v" not in old.to_dict()
    assert old.policy.draft_age_mult == 1.0  # a save from before it keeps the persona age taste


def test_dynasty_keeps_its_age_taste():
    d = GameSettings.parse({"mode": "dynasty"})
    assert d.policy.draft_age_mult == 2.0 and d.policy.dynasty


def test_old_save_and_new_game_draft_differently_but_old_replays():
    old = _picks(3, {"oneseason_v": 0})
    again = _picks(3, {"oneseason_v": 0})
    new = _picks(3, {"oneseason_v": 1})
    assert old == again and len(old) > 100
    assert old != new  # the age taste moved some AI picks
    assert len(set(old) ^ set(new)) > 0


def test_new_one_season_draft_ignores_age(monkeypatch):
    from modules.sim import game_draft

    seen = []
    real = game_draft.choose_pick

    def spy(ctx, tid, n, seed, *, human=False):
        pid = real(ctx, tid, n, seed, human=human)
        seen.append(pid)
        return pid

    monkeypatch.setattr(game_draft, "choose_pick", spy)
    base = _picks(5, {"oneseason_v": 1})
    # flip every age (old becomes young): with no age taste the draft cannot change
    from dataclasses import replace
    from modules.sim import game_types

    orig_snapshot = rep.build_snapshot

    def older(pool, byes, settings, seed, **kw):
        snap = orig_snapshot(pool, byes, settings, seed, **kw)
        snap.players.update({k: replace(p, age=52.0 - p.age) for k, p in snap.players.items()})
        return snap

    monkeypatch.setattr(rep, "build_snapshot", older)
    assert _picks(5, {"oneseason_v": 1}) == base
    assert _picks(5, {"oneseason_v": 0}) != base  # while the old rule does react to age
    assert game_types and seen


def test_a_new_solo_game_is_opted_in_and_a_dynasty_is_not():
    from test_sim_game_api import make_app, new_game

    client, _, _ = make_app()
    one = new_game(client)["game"]
    assert one["settings"]["oneseason_v"] == 1
    dyn = new_game(client, mode="dynasty")["game"]
    assert "oneseason_v" not in dyn["settings"]
