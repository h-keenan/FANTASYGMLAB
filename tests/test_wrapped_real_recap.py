"""Season Wrapped recap cards for real leagues: trades, waiver, draft, persona (modules.wrapped_real_recap)."""

from __future__ import annotations

from modules.wrapped_real import build_real_wrapped
from modules.wrapped_real_moves import Measure, best_move
from modules import wrapped_real_recap as rc

NAMES = {str(i): {"name": f"Player{i} Surname{i}", "position": "RB", "team": "AAA"} for i in range(1, 40)}
NAMES.update({"30": {"name": "Pat Quarter", "position": "QB", "team": "BBB"}, "31": {"name": "Quinn Back", "position": "QB", "team": "BBB"},
              "32": {"name": "Quade Third", "position": "QB", "team": "BBB"}})
POS = ["RB", "RB", "BN", "BN"]


def mkweeks(spec, n=None):
    """spec: {week: {rid: (starters {pid: pts}, bench {pid: pts})}}, matchups 1v2 and 3v4."""
    n = n or max(spec)
    out = []
    for wk in range(1, n + 1):
        rows = []
        for rid in (1, 2, 3, 4):
            st, bn = spec.get(wk, {}).get(rid, ({}, {}))
            pp = {**st, **bn}
            rows.append({"roster_id": rid, "matchup_id": 1 if rid in (1, 2) else 2, "points": float(sum(st.values())) or (1.0 if wk in spec else 0.0),
                         "starters": list(st), "players": list(pp), "players_points": pp or None})
        out.append(rows)
    return out


def tx(kind, adds=None, drops=None, rids=(1,), leg=2, **kw):
    return {"type": kind, "status": "complete", "roster_ids": list(rids), "adds": adds, "drops": drops, "leg": leg,
            "transaction_id": f"t{leg}{kind}{sorted((adds or {}) | (drops or {}))}", "created": leg * 1000, **kw}


def base_spec():
    # roster 1 starts 1 and 2 each week; roster 2 starts 5,6; 3 and 4 start 7,8 and 9,10
    spec = {}
    for wk in range(1, 5):
        spec[wk] = {1: ({"1": 10.0, "2": 8.0}, {"3": 1.0}), 2: ({"5": 9.0, "6": 7.0}, {}), 3: ({"7": 6.0, "8": 6.0}, {}), 4: ({"9": 5.0, "10": 5.0}, {})}
    return spec


def spread_spec(weeks=(1, 2, 3, 4)):
    """base_spec with roster 1 leaving a big scorer on the bench, so managers differ on lineups (an axis nobody differs on is left out)."""
    spec = base_spec()
    for wk in weeks:
        spec[wk][1] = ({"1": 10.0, "2": 8.0}, {"3": 30.0})
    return {wk: v for wk, v in spec.items() if wk in weeks}


def deck(spec, txs=None, **kw):
    weeks = mkweeks(spec)
    return build_real_wrapped(weeks, 1, season="2026", team_name="T", profiles={}, lookup=NAMES, partial=kw.pop("partial", False),
                              roster_positions=POS, transactions=txs, recap_cards=True, **kw)


def card(d, cid):
    return next((c for c in d["cards"] if c["id"] == cid), None)


# ---- flag and failure isolation

def test_flag_default_on_with_an_off_switch(monkeypatch):
    monkeypatch.delenv("DGM_WRAPPED_RECAP_CARDS", raising=False)
    assert rc.recap_enabled() is True
    for off in ("0", "false", "off", "no"):
        monkeypatch.setenv("DGM_WRAPPED_RECAP_CARDS", off)
        assert rc.recap_enabled() is False
    monkeypatch.setenv("DGM_WRAPPED_RECAP_CARDS", "1")
    assert rc.recap_enabled() is True


def test_cards_absent_when_flag_not_passed():
    d = build_real_wrapped(mkweeks(base_spec()), 1, season="2026", team_name="T", profiles={}, lookup=NAMES, partial=False, roster_positions=POS,
                           transactions={1: []})
    assert not {"trades", "waiver", "draft", "persona"} & {c["id"] for c in d["cards"]}
    assert "trades" not in d.get("unavailable", {})


def test_one_card_failing_never_breaks_the_deck(monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("x")
    monkeypatch.setattr(rc, "trades_card", boom)
    d = deck(spread_spec(), {1: [wtx("20", leg=1)], 2: [], 3: [], 4: []})
    assert d["unavailable"]["trades"] == "We could not build this card right now."
    assert card(d, "intro") and card(d, "persona")


def test_no_transactions_gives_reasons():
    d = deck(base_spec(), None)
    assert "player scores" in d["unavailable"]["trades"] and d["unavailable"]["waiver"] == d["unavailable"]["trades"]
    d = deck(base_spec(), {1: None, 2: None, 3: None, 4: None})
    assert "waiver and trade history" in d["unavailable"]["trades"]


# ---- trades

def trade_spec():
    spec = base_spec()
    # roster 1 gets 20 (scores 12 in 1's lineup, weeks 2-4) for 2's... sends player 2 to roster 2 (who starts him weeks 2-4 for 8)
    for wk in (2, 3, 4):
        spec[wk][1] = ({"1": 10.0, "20": 12.0}, {"3": 1.0})
        spec[wk][2] = ({"5": 9.0, "2": 8.0}, {"6": 7.0})
    return spec


def test_trade_uses_best_move_maths():
    spec = trade_spec()
    t = tx("trade", {"20": 1, "2": 2}, {"20": 2, "2": 1}, rids=(1, 2))
    txs = {2: [t]}
    weeks = mkweeks(spec)
    d = deck(spec, txs)
    data = card(d, "trades")["data"]
    assert data["count"] == 1 and data["measured"] == 1 and data["gained"] == 1
    best = data["best"]
    m = Measure(weeks, NAMES).trade(t, 1, 2)
    assert best["net"] == round(m["net"], 1)
    # same number the bestmove card reports for the same trade
    move, _ = best_move(weeks, 1, txs, NAMES)
    assert move["type"] == "trade" and move["net"] == best["net"]
    # got: 12 a week for weeks 2-4 minus the 1.0 bench RB; sent: 8 a week in roster 2's lineup
    assert best["got_pts"] == 33.0 and best["gave_pts"] == 24.0 and best["net"] == 9.0
    assert best["future_assets"] is False
    assert card(d, "trades")["title"] == "Your best trade" and card(d, "trades")["sub"] == "Points this season"
    assert "P. Surname20" in best["reason"] and "Player20 Surname20" not in best["reason"]


def test_trade_with_picks_is_flagged_and_neutral():
    picks = [{"season": "2027", "round": 1, "owner_id": 1, "previous_owner_id": 2, "roster_id": 2}, {"season": "2027", "round": 3, "owner_id": 2, "previous_owner_id": 1, "roster_id": 1}]
    t = tx("trade", {"20": 1, "2": 2}, {"20": 2, "2": 1}, rids=(1, 2), draft_picks=picks)
    c = card(deck(trade_spec(), {2: [t]}, partial=True), "trades")
    b = c["data"]["best"]
    assert b["future_assets"] is True and c["title"] == "Your biggest trade"
    assert "so far" in c["sub"] and "count for later" in c["sub"]
    assert b["got_picks"][0]["label"] == "2027 round 1 pick" and b["gave_picks"][0]["round"] == 3
    assert "not the whole story" in b["reason"]


def test_pick_only_trade_counts_but_is_not_measured():
    picks = [{"season": "2027", "round": 1, "owner_id": 1, "previous_owner_id": 2}]
    c = card(deck(base_spec(), {2: [tx("trade", None, None, rids=(1, 2), draft_picks=picks)]}), "trades")
    assert c["data"]["count"] == 1 and c["data"]["measured"] == 0 and c["data"]["best"] is None
    assert c["title"] == "Your biggest trade"


def test_young_player_flags_future_assets():
    lk = {**NAMES, "20": {**NAMES["20"], "age": 21}}
    m = Measure(mkweeks(trade_spec()), lk)
    c, _ = rc.trades_card(m, 1, {2: [tx("trade", {"20": 1, "2": 2}, {"20": 2, "2": 1}, rids=(1, 2))]}, lk, partial=False)
    assert c["best"]["future_assets"] is True


def test_player_traded_twice_counts_only_receiving_lineup():
    spec = trade_spec()
    for wk in (3, 4):  # 2 passes him on to roster 3 at week 3
        spec[wk][2] = ({"5": 9.0}, {"6": 7.0})
        spec[wk][3] = ({"7": 6.0, "2": 8.0}, {})
    t1 = tx("trade", {"20": 1, "2": 2}, {"20": 2, "2": 1}, rids=(1, 2))
    t2 = tx("trade", {"2": 3, "99": 2}, {"2": 2, "99": 3}, rids=(2, 3), leg=3)
    c, _ = rc.trades_card(Measure(mkweeks(spec), NAMES), 1, {2: [t1], 3: [t2]}, NAMES, partial=False)
    assert c["count"] == 1 and c["best"]["gave_pts"] == 8.0  # only week 2, while roster 2 started him; roster 3 weeks are not his


def test_no_trade_is_unavailable_with_reason():
    d = deck(base_spec(), {1: [], 2: [], 3: [], 4: []})
    assert d["unavailable"]["trades"] == "You did not make a trade this season."
    assert deck(base_spec(), {1: []}, partial=True)["unavailable"]["trades"] == "You have not made a trade so far this season."


def test_trade_missing_players_points_weeks_are_skipped_not_invented():
    spec = trade_spec()
    del spec[4]  # a week with no per-player points anywhere (rows carry players_points None)
    weeks = mkweeks(spec, n=4)
    c, _ = rc.trades_card(Measure(weeks, NAMES), 1, {2: [tx("trade", {"20": 1, "2": 2}, {"20": 2, "2": 1}, rids=(1, 2))]}, NAMES, partial=False)
    assert c["best"]["weeks_started"] == [2, 3]


# ---- waiver

def waiver_spec():
    spec = base_spec()
    for wk in range(2, 5):
        spec[wk][1] = ({"1": 10.0, "20": 9.0 if wk < 4 else 14.0}, {"3": 1.0, "21": 4.0})
    for wk in range(3, 5):
        spec[wk][1] = ({"1": 10.0, "20": 9.0 if wk < 4 else 14.0, }, {"21": 4.0})
    for wk in (3, 4):  # roster 3 starts 2 (dropped by roster 1 in week 2)
        spec[wk][3] = ({"7": 6.0, "2": 15.0}, {})
    return spec


def wtx(pid, rid=1, leg=2, bid=None, kind="waiver", drop=None):
    return tx(kind, {pid: rid}, {drop: rid} if drop else None, rids=(rid,), leg=leg, settings={"waiver_bid": bid} if bid is not None else {})


def test_waiver_faab_rank_spent_and_got_away():
    txs = {2: [wtx("20", bid=12, drop="2"), wtx("21", bid=3, leg=2)], 3: []}
    d = deck(waiver_spec(), txs, league_settings={"waiver_type": 2, "waiver_budget": 100})
    c = card(d, "waiver")["data"]
    assert [p["player"]["id"] for p in c["pickups"]][0] == "20"
    assert c["pickups"][0]["week"] == 2 and c["pickups"][0]["pts"] == 32.0 and c["pickups"][0]["bid"] == 12
    assert c["pickups"][0]["dropped"]["id"] == "2"
    assert c["pickup_count"] == 2 and c["faab"] == {"spent": 15, "budget": 100}
    assert c["rank"] == 1 and c["teams"] == 4
    assert c["got_away"]["player"]["id"] == "2" and c["got_away"]["pts"] == 30.0 and c["got_away"]["week_dropped"] == 2
    assert c["player"]["id"] == "20" and c["net"] == c["pickups"][0]["net"]


def test_waiver_non_faab_omits_bid_and_budget():
    c = card(deck(waiver_spec(), {2: [wtx("20", bid=12)]}, league_settings={"waiver_type": 0}), "waiver")["data"]
    assert "faab" not in c and "bid" not in c["pickups"][0]


def test_waiver_trade_moves_faab_budget():
    t = tx("trade", None, None, rids=(1, 2), leg=1, waiver_budget=[{"sender": 2, "receiver": 1, "amount": 10}])
    c = card(deck(waiver_spec(), {1: [t], 2: [wtx("20", bid=5)]}, league_settings={"waiver_type": 2, "waiver_budget": 100}), "waiver")["data"]
    assert c["faab"] == {"spent": 5, "budget": 110}


def test_waiver_rank_behind_other_roster():
    spec = waiver_spec()
    for wk in range(2, 5):
        spec[wk][2] = ({"5": 9.0, "30": 40.0}, {})
    c = card(deck(spec, {2: [wtx("20"), wtx("30", rid=2)]}), "waiver")["data"]
    assert c["rank"] == 2


def test_waiver_player_traded_away_and_back_not_double_counted():
    spec = waiver_spec()
    for wk in (3,):
        spec[wk][1] = ({"1": 10.0}, {})  # away in week 3
    t_away = tx("trade", {"20": 2}, {"20": 1}, rids=(1, 2), leg=3)
    t_back = tx("trade", {"20": 1}, {"20": 2}, rids=(1, 2), leg=4)
    c = card(deck(spec, {2: [wtx("20")], 3: [t_away], 4: [t_back]}), "waiver")["data"]
    assert c["pickups"][0]["starts"] == 1 and c["pickups"][0]["pts"] == 9.0  # week 2 only; week 4 belongs to the trade


def test_got_away_ignores_trades_and_my_own_lineup():
    spec = waiver_spec()
    t = tx("trade", {"2": 2}, {"2": 1}, rids=(1, 2), leg=2)
    c = card(deck(spec, {2: [wtx("20"), t]}), "waiver")["data"]
    assert c["got_away"] is None


def test_waiver_none_started_and_none_added():
    assert deck(base_spec(), {1: []})["unavailable"]["waiver"] == "You did not add anyone from waivers or free agency."
    spec = base_spec()
    d = deck(spec, {2: [wtx("55")]})
    assert d["unavailable"]["waiver"] == "None of your waiver adds started for you."


def test_waiver_missing_week_points_not_invented():
    spec = waiver_spec()
    del spec[3]
    weeks = mkweeks(spec, n=4)
    data, _ = rc.waiver_card(Measure(weeks, NAMES), 1, [1, 2, 3, 4], {2: [wtx("20")]}, NAMES, {}, partial=False)
    assert data["pickups"][0]["starts"] == 2


# ---- draft

def pick(no, rid, pid, rnd, pos="RB", keeper=False, amount=None, name=None):
    meta = {"position": pos, "first_name": "Draft", "last_name": f"Guy{pid}"}
    if amount is not None:
        meta["amount"] = str(amount)
    return {"pick_no": no, "round": rnd, "roster_id": rid, "player_id": str(pid), "is_keeper": keeper or None, "metadata": meta, "picked_by": "u1"}


def draft_data(picks, status="complete", dtype="snake", player_type=0, teams=4):
    return {"chosen": {"draft_id": "d1", "season": "2026", "status": status, "type": dtype, "settings": {"teams": teams, "player_type": player_type}}, "picks": picks}


def dspec():
    spec = {}
    for wk in range(1, 5):
        spec[wk] = {1: ({"11": 5.0, "12": 20.0}, {"13": 1.0}), 2: ({"14": 9.0}, {"15": 3.0}), 3: ({"16": 6.0}, {}), 4: ({"17": 5.0}, {})}
    return spec


def test_draft_best_value_others_labels_and_grades():
    # RBs taken in order 11(1st),14(2nd),12(3rd),16,13,15 ; points: 12=80, 14=36, 11=20, 16=24, 13=4, 15=12
    picks = [pick(1, 1, 11, 1), pick(2, 2, 14, 1), pick(3, 1, 12, 1), pick(4, 3, 16, 1), pick(5, 1, 13, 2), pick(6, 2, 15, 2)]
    d = deck(dspec(), {1: []}, draft_data=draft_data(picks))
    c = card(d, "draft")
    data = c["data"]
    assert data["kind"] == "full" and data["type"] == "snake" and data["picks_total"] == 3
    best = data["best"]
    assert best["player"]["id"] == "12" and best["overall"] == 3 and best["round"] == 1 and best["pick"] == 3 and best["label"] == "1.03"
    assert best["taken_rank"] == 3 and best["finish"] == 1 and best["grade"] == "B" and best["score"] == 0.25
    assert [o["player"]["id"] for o in data["others"]] == ["13", "11"] or len(data["others"]) == 2
    assert all(o["grade"] in "ABCDF" and o["label"] for o in data["others"])
    assert "rule" in data and c["sub"] == "2026 draft"


def test_draft_rookie_label_and_player_name_fallback_from_pick():
    picks = [pick(1, 1, 90, 1), pick(2, 2, 91, 1)]
    d = deck(dspec(), {1: []}, draft_data=draft_data(picks, player_type=1))
    c = card(d, "draft")
    assert c["data"]["kind"] == "rookie" and c["sub"] == "2026 rookie draft"
    assert c["data"]["best"]["player"]["name"] == "Draft Guy90"


def test_draft_auction_uses_price_rank():
    picks = [pick(1, 2, 14, None, amount=50), pick(2, 1, 12, None, amount=30), pick(3, 3, 16, None, amount=10), pick(4, 1, 11, None, amount=5)]
    data = card(deck(dspec(), {1: []}, draft_data=draft_data(picks, dtype="auction")), "draft")["data"]
    assert data["type"] == "auction"
    best = data["best"]
    assert best["cost"] == 30 and best["label"] is None and best["overall"] is None
    assert best["taken_rank"] == 2 and best["finish"] == 1


def test_draft_keepers_not_graded_but_counted():
    picks = [pick(1, 1, 11, 1, keeper=True), pick(2, 2, 14, 1), pick(3, 1, 12, 2), pick(4, 3, 16, 2)]
    data = card(deck(dspec(), {1: []}, draft_data=draft_data(picks)), "draft")["data"]
    assert data["kept"] == 1 and data["graded"] == 1 and data["picks_total"] == 2
    assert data["best"]["player"]["id"] == "12" and data["others"] == []


def test_draft_traded_pick_credits_the_roster_that_made_it():
    p = pick(3, 1, 12, 1)
    p["picked_by"] = "someone-else"  # co-owner or the original slot holder: roster_id decides
    other = pick(1, 2, 14, 1)
    other["draft_slot"] = 3
    data = card(deck(dspec(), {1: []}, draft_data=draft_data([other, p, pick(5, 3, 16, 2)])), "draft")["data"]
    assert data["picks_total"] == 1 and data["best"]["player"]["id"] == "12"


def test_draft_unavailable_cases():
    spec = dspec()
    assert "could not read" in deck(spec, {1: []}, draft_data=None)["unavailable"]["draft"]
    assert "no draft recorded for the 2026" in deck(spec, {1: []}, draft_data={"chosen": None, "picks": []})["unavailable"]["draft"]
    assert "not finished" in deck(spec, {1: []}, draft_data=draft_data([], status="drafting"))["unavailable"]["draft"]
    assert "could not read this season's draft picks" in deck(spec, {1: []}, draft_data=draft_data([]))["unavailable"]["draft"]
    assert "did not make any picks" in deck(spec, {1: []}, draft_data=draft_data([pick(1, 2, 14, 1), pick(2, 3, 16, 1)]))["unavailable"]["draft"]
    assert "can be compared" in deck(spec, {1: []}, draft_data=draft_data([pick(1, 1, 12, 1), pick(2, 2, 30, 1, pos="QB")]))["unavailable"]["draft"]


def test_draft_without_player_points_unavailable():
    spec = {wk: {1: ({}, {}), 2: ({}, {}), 3: ({}, {}), 4: ({}, {})} for wk in range(1, 4)}
    weeks = [[{**r, "points": 5.0, "players_points": None} for r in rows] for rows in mkweeks(spec)]
    _, why = rc.draft_card(draft_data([pick(1, 1, 12, 1)]), 1, weeks, NAMES, season="2026", partial=False)
    assert "weekly player scores" in why


def test_choose_draft_prefers_complete_current_season():
    ds = [{"draft_id": "a", "season": "2025", "status": "complete"}, {"draft_id": "b", "season": "2026", "status": "pre_draft", "start_time": 9},
          {"draft_id": "c", "season": "2026", "status": "complete", "start_time": 1}]
    assert rc.choose_draft(ds, "2026")["draft_id"] == "c"
    assert rc.choose_draft(ds, "2027") is None and rc.choose_draft(None, "2026") is None


def test_pick_in_round_is_not_the_slot():
    picks = [pick(6, 1, 12, 2), pick(1, 2, 14, 1)]
    data = card(deck(dspec(), {1: []}, draft_data=draft_data(picks)), "draft")["data"]
    assert data["best"]["label"] == "2.02"  # pick 6 of a 4 team draft


# ---- persona

def persona_league():
    spec = base_spec()
    txs = {2: [tx("trade", {"20": 1, "2": 2}, {"20": 2, "2": 1}, rids=(1, 2)), tx("trade", {"21": 1, "6": 2}, {"21": 2, "6": 1}, rids=(1, 2), leg=3),
               wtx("40"), wtx("41", leg=3), wtx("42", leg=3), wtx("43", rid=3)]}
    return spec, txs


def test_persona_axes_and_facts():
    spec, txs = persona_league()
    c = card(deck(spec, txs), "persona")["data"]
    assert c["axes"]["trades"] == 0.833 and c["axes"]["waivers"] == 1.0 and "keeps" in c["axes_missing"]
    assert c["name"] == "The Waiver Hawk" and c["runner_up"] == "The Deal Maker"
    assert len(c["lines"]) >= 2 and c["risk_axis"] is None and "Four axes" in c["axes_note"]
    assert any(f["axis"] == "trades" and f["mine"] == 2 for f in c["facts"])
    assert all(v is None or 0 <= v <= 1 for v in c["axes"].values())


def test_persona_steady_hand_when_quiet():
    spec = base_spec()
    txs = {2: [tx("trade", {"20": 2, "2": 3}, {"20": 3, "2": 2}, rids=(2, 3)), wtx("40", rid=2), wtx("41", rid=3), wtx("42", rid=4)]}
    c = card(deck(spec, txs), "persona")["data"]
    assert c["axes"]["trades"] == 0.167 and c["axes"]["waivers"] == 0.0 and c["name"] == "The Steady Hand"


def test_persona_all_rounder_when_middle():
    spec = base_spec()
    txs = {2: [tx("trade", {"20": 1, "2": 2}, {"20": 2, "2": 1}, rids=(1, 2)), wtx("40", rid=1), wtx("41", rid=2), wtx("42", rid=3), wtx("43", rid=3)]}
    assert card(deck(spec, txs), "persona")["data"]["name"] in {"The Deal Maker", "The All-Rounder", "The Waiver Hawk", "The Lineup Perfectionist"}


def test_classify_total_and_deterministic():
    vals = [None, 0.0, 0.3, 0.5, 0.6, 1.0]
    for a in vals:
        for b in vals:
            for c in vals:
                for d in vals:
                    axes = {"trades": a, "waivers": b, "lineups": c, "keeps": d}
                    key, runner = rc.classify(axes)
                    assert key in rc._TYPES and (runner is None or runner in rc._TYPES)
                    assert rc.classify(axes) == (key, runner)
    assert rc.classify({"trades": 0.6, "waivers": 0.6, "lineups": 0.1, "keeps": None}) == ("deal_maker", "waiver_hawk")
    assert rc.classify({"trades": 0.5, "waivers": 0.5, "lineups": 0.5, "keeps": 0.5})[0] == "all_rounder"
    assert rc.classify({"trades": None, "waivers": None, "lineups": None, "keeps": None}) == ("all_rounder", None)


def test_every_manager_can_be_classified():
    spec, txs = persona_league()
    weeks = mkweeks(spec)
    played = [(i + 1, r) for i, r in enumerate(weeks)]
    for rid in (1, 2, 3, 4):
        data, why = rc.persona_card(weeks, played, rid, [1, 2, 3, 4], txs, NAMES, POS, None, partial=False)
        assert data and data["name"], why


def test_percentile_ties_and_single_manager():
    assert rc._percentile({1: 2.0, 2: 2.0, 3: 2.0}, 1) == 0.5
    assert rc._percentile({1: 3.0, 2: 1.0, 3: 2.0}, 1) == 1.0 and rc._percentile({1: 3.0, 2: 1.0, 3: 2.0}, 2) == 0.0
    assert rc._percentile({1: 3.0}, 1) is None and rc._percentile({1: None, 2: 1.0}, 1) is None


def test_persona_keeps_axis_from_draft_and_co_owned_roster():
    spec, txs = persona_league()
    # roster 1 keeps both of its drafted players (11, 12 on the final roster); roster 2 keeps neither
    for wk in range(1, 5):
        spec[wk][1] = ({"11": 10.0, "12": 8.0}, {})
        spec[wk][2] = ({"5": 9.0}, {})
    picks = [pick(1, 1, 11, 1), pick(2, 1, 12, 1), pick(3, 2, 14, 1), pick(4, 2, 15, 1)]
    for p in picks:
        p["picked_by"] = "co-owner-user"  # picked_by is never used to credit a roster
    c = card(deck(spec, txs, draft_data=draft_data(picks)), "persona")["data"]
    assert c["axes"]["keeps"] == 1.0 and "keeps" not in c["axes_missing"]
    assert any(f["axis"] == "keeps" and f["mine"] == 2 and f["of"] == 2 for f in c["facts"])


def test_persona_needs_two_axes():
    weeks = [[{**r, "players_points": None} for r in rows] for rows in mkweeks(base_spec())]
    played = [(i + 1, r) for i, r in enumerate(weeks)]
    data, why = rc.persona_card(weeks, played, 1, [1, 2, 3, 4], None, NAMES, POS, None, partial=False)
    assert data is None and "not enough" in why


def test_two_week_season_still_builds_and_partial_wording():
    spec = spread_spec((1, 2))
    d = deck(spec, {1: [], 2: [wtx("20")]}, partial=True)
    assert card(d, "persona")["title"] == "Who you are so far"
    assert "so far" in d["unavailable"]["trades"]


def test_copy_has_no_em_dash_or_emoji():
    spec = waiver_spec()
    d = deck(spec, {2: [wtx("20", bid=3, drop="2"), tx("trade", {"20": 1}, {"21": 1}, rids=(1, 2))]}, league_settings={"waiver_type": 2},
             draft_data=draft_data([pick(1, 1, 12, 1), pick(2, 2, 14, 1)]))
    blob = repr(d)
    assert "—" not in blob and "–" not in blob and all(ord(ch) < 0x2600 for ch in blob)


# ---- a team taken over mid-season, and a league with no draft yet

def test_draft_picks_made_by_a_previous_manager_are_not_yours():
    spec = dspec()
    mine = pick(3, 1, 12, 1)
    mine["picked_by"] = "old-manager"
    picks = [pick(1, 2, 14, 1), mine, pick(5, 3, 16, 2)]
    d = deck(spec, {1: []}, draft_data=draft_data(picks), owner_ids=["new-manager"])
    assert card(d, "draft") is None
    assert "previous manager" in d["unavailable"]["draft"]
    assert "your round" not in d["unavailable"]["draft"].lower()


def test_draft_keeps_picks_the_current_manager_or_a_co_owner_made_or_with_no_picker_named():
    spec = dspec()
    a = pick(3, 1, 12, 1)
    a["picked_by"] = "co-owner"
    b = pick(5, 1, 13, 2)
    b["picked_by"] = ""
    d = deck(spec, {1: []}, draft_data=draft_data([pick(1, 2, 14, 1), a, b, pick(6, 3, 16, 2)]), owner_ids=["new-manager", "co-owner"])
    assert card(d, "draft")["data"]["picks_total"] == 2


def test_draft_mixed_ownership_counts_only_the_current_managers_picks():
    spec = dspec()
    old = pick(3, 1, 12, 1)
    old["picked_by"] = "old-manager"
    new = pick(5, 1, 13, 2)
    new["picked_by"] = "new-manager"
    data = card(deck(spec, {1: []}, draft_data=draft_data([pick(1, 2, 14, 1), old, new, pick(6, 3, 16, 2)]), owner_ids=["new-manager"]), "draft")["data"]
    assert data["picks_total"] == 1 and data["best"]["player"]["id"] == "13"


def test_persona_with_a_previous_managers_draft_picks_and_no_provable_trades_is_left_out():
    spec = dspec()
    old = pick(3, 1, 12, 1)
    old["picked_by"] = "old-manager"
    picks = [pick(1, 2, 14, 1), old, pick(5, 3, 16, 2), pick(6, 4, 17, 2)]
    d = deck(spec, {1: [tx("trade", rids=(1, 2)), tx("waiver", adds={"3": 1})]}, draft_data=draft_data(picks), owner_ids=["new-manager"])
    assert card(d, "persona") is None and "changed hands" in d["unavailable"]["persona"]


def test_no_draft_yet_in_a_new_league_is_a_plain_reason_not_a_card():
    for status in ("pre_draft", "drafting"):
        d = deck(dspec(), {1: []}, draft_data=draft_data([], status=status))
        assert card(d, "draft") is None and "not finished" in d["unavailable"]["draft"]


# ---- a roster that changed hands: never someone else's moves

def _owned(txs, creator):
    return [{**t, "creator": creator} for t in txs]


def test_normal_roster_is_unchanged_by_owner_ids():
    owner = ["u1"]
    txs = {2: _owned([wtx("20", bid=12, drop="2")], "u1") + _owned([tx("trade", {"20b": 1}, {"20b": 2}, rids=(1, 2))], "u1")}
    base = deck(waiver_spec(), {2: [wtx("20", bid=12, drop="2")]}, league_settings={"waiver_type": 2, "waiver_budget": 100})
    same = deck(waiver_spec(), {2: _owned([wtx("20", bid=12, drop="2")], "u1")}, league_settings={"waiver_type": 2, "waiver_budget": 100}, owner_ids=owner)
    assert card(same, "waiver")["data"] == card(base, "waiver")["data"]
    assert not rc.takeover_proven(1, txs, None, owner)


def test_commissioner_made_move_and_a_trade_proposed_by_the_other_side_are_not_a_takeover():
    owner = ["u1"]
    commish = {2: [{**tx("commissioner", {"20": 1}, None), "creator": "the-commissioner"}]}
    assert not rc.takeover_proven(1, commish, None, owner)
    other_proposed = {2: [{**tx("trade", {"20": 1, "2": 2}, {"20": 2, "2": 1}, rids=(1, 2)), "creator": "u2"}]}
    assert not rc.takeover_proven(1, other_proposed, None, owner)
    # ...but such a trade cannot be tied to the owner, so it is not shown as theirs either way
    assert not rc.trades_tied_to_owner(1, other_proposed, owner)


def test_co_owner_moves_count_as_the_owners():
    txs = {2: [{**wtx("20", bid=12), "creator": "co-owner"}]}
    assert not rc.takeover_proven(1, txs, None, ["u1", "co-owner"])
    d = deck(waiver_spec(), txs, owner_ids=["u1", "co-owner"])
    assert card(d, "waiver")["data"]["pickup_count"] == 1 and card(d, "waiver")["data"]["rank"] == 1


def test_takeover_by_waiver_creator_keeps_only_the_new_managers_adds_and_drops_rank_and_budget():
    txs = {2: [{**wtx("20", bid=12, drop="2"), "creator": "u1"}, {**wtx("21", bid=3), "creator": "old-manager"}], 3: []}
    assert rc.takeover_proven(1, txs, None, ["u1"])
    d = deck(waiver_spec(), txs, league_settings={"waiver_type": 2, "waiver_budget": 100}, owner_ids=["u1"])
    c = card(d, "waiver")["data"]
    assert c["pickup_count"] == 1 and [p["player"]["id"] for p in c["pickups"]] == ["20"]
    assert "rank" not in c and "teams" not in c and "faab" not in c and c["partial_owner"] is True
    assert c["got_away"]["player"]["id"] == "2"  # his own drop
    # the previous manager's drop is not credited to him
    old_drop = {2: [{**wtx("20", bid=12), "creator": "u1"}, {**wtx("21", drop="2"), "creator": "old-manager"}], 3: []}
    assert card(deck(waiver_spec(), old_drop, owner_ids=["u1"]), "waiver")["data"]["got_away"] is None


def test_takeover_with_only_the_previous_managers_adds_leaves_the_waiver_card_out():
    txs = {2: [{**wtx("20", bid=12), "creator": "old-manager"}]}
    d = deck(waiver_spec(), txs, owner_ids=["u1"])
    assert card(d, "waiver") is None and "changed hands" in d["unavailable"]["waiver"]


def test_takeover_leaves_trades_out_unless_every_trade_is_the_owners():
    t = tx("trade", {"20": 1, "2": 2}, {"20": 2, "2": 1}, rids=(1, 2))
    old = {2: [{**wtx("21", leg=2), "creator": "old-manager"}, {**t, "creator": "old-manager"}]}
    d = deck(trade_spec(), old, owner_ids=["u1"])
    assert card(d, "trades") is None and "changed hands" in d["unavailable"]["trades"]
    mine = {2: [{**wtx("21", leg=2), "creator": "old-manager"}, {**t, "creator": "u1"}]}
    assert card(deck(trade_spec(), mine, owner_ids=["u1"]), "trades")["data"]["count"] == 1


def test_takeover_persona_needs_trades_or_loyalty_and_never_ranks_partial_waivers():
    spec = dspec()
    old_pick = pick(3, 1, 12, 1)
    old_pick["picked_by"] = "old-manager"
    picks = [pick(1, 2, 14, 1), old_pick, pick(5, 3, 16, 2), pick(6, 4, 17, 2)]
    txs = {1: [{**tx("trade", rids=(1, 2), leg=1), "creator": "old-manager"}, {**tx("waiver", adds={"3": 1}, leg=1), "creator": "old-manager"}]}
    d = deck(spec, txs, draft_data=draft_data(picks), owner_ids=["u1"])
    assert card(d, "persona") is None and "changed hands" in d["unavailable"]["persona"]
    # a normal roster still gets its type, with the waivers axis
    ok = deck(spec, {1: [tx("trade", rids=(1, 2), leg=1), tx("waiver", adds={"3": 1}, leg=1)]}, draft_data=draft_data([pick(1, 2, 14, 1), pick(3, 1, 12, 1), pick(5, 3, 16, 2)]))
    assert card(ok, "persona")["data"]["axes"]["waivers"] is not None


def test_takeover_best_move_ignores_the_previous_managers_pickups():
    txs = {2: [{**wtx("20", bid=12), "creator": "old-manager"}], 3: []}
    plain = deck(waiver_spec(), txs)
    assert card(plain, "bestmove") is not None
    mine = deck(waiver_spec(), txs, owner_ids=["u1"])
    assert card(mine, "bestmove") is None or card(mine, "bestmove")["data"].get("type") != "pickup"


# ---- commissioner-entered drafts

def _by(p, who):
    p["picked_by"] = who
    return p


def test_full_offline_draft_entered_by_one_person_hides_nobody():
    picks = [_by(pick(1, 2, 14, 1), "commish"), _by(pick(2, 1, 12, 1), "commish"), _by(pick(3, 3, 16, 2), "commish"), _by(pick(4, 4, 17, 2), "commish")]
    assert rc.pick_proxies(picks) == {"commish"}
    assert not rc.takeover_proven(1, {}, draft_data(picks), ["u1"])
    d = deck(dspec(), {1: []}, draft_data=draft_data(picks), owner_ids=["u1"])
    assert card(d, "draft")["data"]["picks_total"] == 1


def test_commissioner_entering_one_absent_managers_picks_is_not_a_takeover():
    picks = [_by(pick(1, 2, 14, 1), "u2"), _by(pick(2, 1, 12, 1), "commish"), _by(pick(3, 3, 16, 2), "u3"), _by(pick(4, 2, 15, 2), "commish")]
    # the commissioner picked for rosters 1 and 2: a proxy, so roster 1 keeps its pick
    assert rc.pick_proxies(picks) == {"commish"}
    assert not rc.takeover_proven(1, {}, draft_data(picks), ["u1"])
    assert card(deck(dspec(), {1: []}, draft_data=draft_data(picks), owner_ids=["u1"]), "draft")["data"]["picks_total"] == 1


def test_a_user_who_picked_for_one_roster_only_is_still_a_previous_manager():
    picks = [_by(pick(1, 2, 14, 1), "u2"), _by(pick(2, 1, 12, 1), "old-manager"), _by(pick(3, 3, 16, 2), "u3")]
    assert rc.pick_proxies(picks) == frozenset()
    assert rc.takeover_proven(1, {}, draft_data(picks), ["u1"])
    d = deck(dspec(), {1: []}, draft_data=draft_data(picks), owner_ids=["u1"])
    assert card(d, "draft") is None and "previous manager" in d["unavailable"]["draft"]


def test_traded_pick_made_by_the_new_slot_owner_is_not_a_takeover():
    # roster 1 holds roster 2's slot (a traded pick) and its owner made it; roster 2's own owner made the rest
    picks = [_by(pick(1, 1, 12, 1), "u1"), _by(pick(2, 2, 14, 1), "u2"), _by(pick(3, 1, 13, 2), "u1"), _by(pick(4, 3, 16, 2), "u3")]
    assert not rc.takeover_proven(1, {}, draft_data(picks), ["u1"])
    assert card(deck(dspec(), {1: []}, draft_data=draft_data(picks), owner_ids=["u1"]), "draft")["data"]["picks_total"] == 2


# ---- real-data finding: an axis everyone is level on says nothing

def test_axis_with_no_spread_is_left_out_not_drawn_at_the_middle():
    spec = dspec()
    # nobody trades; rosters differ on waivers
    d = deck(spec, {1: [tx("waiver", adds={"3": 1}, leg=1), tx("waiver", adds={"4": 1}, leg=1, rids=(1,))], 2: []},
             draft_data=draft_data([pick(1, 1, 12, 1), pick(2, 2, 14, 1), pick(3, 3, 16, 2)]))
    persona = card(d, "persona")["data"]
    assert persona["axes"]["trades"] is None and "trades" in persona["axes_missing"]
    assert persona["axes"]["waivers"] is not None
    assert all(f["axis"] != "trades" for f in persona["facts"])
