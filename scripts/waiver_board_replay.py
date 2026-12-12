"""Season replay of the Waiver Board (2025 + the 2026 weeks played): what the board said, and what then happened.

    python scripts/waiver_board_replay.py fetch  --cache <dir>                      # Sleeper weekly stats + projections
    python scripts/waiver_board_replay.py run    --cache <dir> --out <dir> [--config tuned|baseline|wide]
    python scripts/waiver_board_replay.py report --out <dir> [--tuned <dir>]        # tables

Everything the board sees at week W is built from rows strictly before W (modules/waiver_replay.History.through; proved
by tests/test_waiver_replay.py). Outcomes are scored over weeks W..W+k-1 from the same table. The cache and outputs live
OUTSIDE the repo; nothing here touches data/ or any database. Method, limits and results:
docs/audits/2026-12-waiver-board-replay.md.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))

from modules import waiver_replay as R  # noqa: E402

SEASONS = (2024, 2025, 2026)
HORIZON = 3  # weeks W..W+2 for adds, swaps, blocks
STASH_HORIZON = 4
EVAL_WEEKS = {2025: range(4, 16), 2026: range(4, 12)}
PLAYOFF_START = 14  # weeks 1..13 are regular season in the simulated leagues
LEAGUES = (("Dynasty", 11), ("Redraft", 23))
BASELINE_N = 10  # the "random free agent" baseline: the top N same-position free agents by as-of projection
TREND_N = 3  # the "best trending add" baseline: the top 3 same-position free agents by last-2-game average

# Board constants a config may override (module attribute -> value). "baseline" is the board as merged.
CONFIGS: dict[str, dict[str, Any]] = {
    "baseline": {},  # the board as it stands in the working tree (use --board-ref origin/main for the merged 'before' board)
    "tuned": {},
    "wide": {},  # every candidate, no bars: the tuning sweeps
    # the structural fixes (availability gates) with the pre-tuning constants, to separate fix from tuning
    "fixes_only": {"BACKUP_TRANSFER_SHARE": {"QB": 0.9, "RB": 0.7, "WR": 0.4, "TE": 0.5}, "SIGNAL_MIN_PPG": 7.0},
}


def fetch(cache: Path) -> None:
    import projection_walkforward as pw
    from concurrent.futures import ThreadPoolExecutor

    cache.mkdir(parents=True, exist_ok=True)
    jobs = []
    for s in SEASONS:
        for w in range(1, 19):
            jobs.append((f"https://api.sleeper.com/stats/nfl/{s}/{w}?season_type=regular&{pw._Q}", cache / f"stats_{s}_{w}.json"))
            jobs.append((f"https://api.sleeper.com/projections/nfl/{s}/{w}?season_type=regular&{pw._Q}", cache / f"proj_{s}_{w}.json"))
    with ThreadPoolExecutor(4) as ex:
        list(ex.map(lambda a: pw._get(*a), jobs))


# --- one league-season --------------------------------------------------------------------------------------------------


def _round_robin(rids: list[str], weeks: int) -> dict[int, list[tuple[str, str]]]:
    n = len(rids)
    ring = list(rids)
    out: dict[int, list[tuple[str, str]]] = {}
    for w in range(1, weeks + 1):
        out[w] = [(ring[i], ring[n - 1 - i]) for i in range(n // 2)]
        ring = [ring[0]] + [ring[-1]] + ring[1:-1]
    return out


def _odds(league: R.League, week: int, schedule: dict, scores: dict[int, dict[str, float]], power: dict[str, float]) -> dict[str, Any]:
    from modules import playoff_simulator as ps

    rids = sorted(league.rosters, key=int)
    wins = {r: 0.0 for r in rids}
    pf = {r: 0.0 for r in rids}
    pa = {r: 0.0 for r in rids}
    completed = []
    for w in range(1, week):
        for a, b in schedule.get(w, []):
            sa, sb = scores[w][a], scores[w][b]
            pf[a] += sa; pf[b] += sb; pa[a] += sb; pa[b] += sa
            win = a if sa >= sb else b
            wins[win] += 1
            completed.append((a, b, win))
    played = {r: float(len(completed) and sum(1 for g in completed if r in g[:2])) for r in rids}
    remaining_weeks = [schedule[w] for w in range(week, PLAYOFF_START) if w in schedule]
    remaining = [g for wk in remaining_weeks for g in wk]
    res = ps.simulate_playoff_odds(
        roster_ids=rids, power_scores=[power[r] for r in rids], current_wins=[wins[r] for r in rids],
        current_losses=[played[r] - wins[r] for r in rids], current_ties=[0.0] * len(rids), points_for=[pf[r] for r in rids],
        points_against=[pa[r] for r in rids], team_names=[f"Team {r}" for r in rids], completed_games=completed,
        remaining_games=remaining, playoff_teams=4, n_trials=800, rng=np.random.default_rng(week * 7919 + league.seed),
        remaining_weeks=remaining_weeks,
    )
    return {"teams": [{"roster_id": r, "team_name": f"Team {r}", "playoff_probability": res["teams"][r]["playoff_probability"],
                       "median_seed": res["teams"][r]["median_seed"]} for r in rids]}


def _usage_for(hist: R.History, season: int, week: int):
    """Free usage numbers (as production's _waiver_board_usage, Pro view), from rows before ``week`` only."""

    from modules import usage_trends

    rows = hist.through(season, week)
    rows = rows[rows["season"] == season]
    cache: dict[str, dict[str, Any] | None] = {}
    by_pid = {pid: g for pid, g in rows.groupby("pid")}

    def profile(pid: str, pos: str):
        g = by_pid.get(pid)
        if g is None or pos not in usage_trends.COVERED_POSITIONS:
            return None
        return usage_trends.build_usage_profile(pos, R._weekly_rows(g.sort_values("week")), None)

    def usage(row) -> dict[str, Any] | None:
        pid, pos = str(row.get("player_id")), str(row.get("position") or "").upper()
        if pid in cache:
            return cache[pid]
        prof = profile(pid, pos)
        out = None
        if prof:
            blocks = {m["key"]: m for m in prof.get("metrics") or ()}
            snap, target, opps = blocks.get("snap_share"), blocks.get("target_share"), blocks.get("opportunities") or blocks.get("touches")
            if snap is not None or target is not None or opps is not None:
                pct = lambda b, k: None if not b or b.get(k) is None else round(float(b[k]) * 100, 0)  # noqa: E731
                out = {"snap_pct": pct(snap, "season"), "target_share_pct": pct(target, "season"), "snap_delta": pct(snap, "delta_last4_vs_prior"),
                       "direction": (snap or {}).get("direction") or "unknown", "volume": None, "flag": None}
                if opps and opps.get("season") is not None:
                    out["volume"] = {"per_game": round(float(opps["season"]), 1), "unit": "opps", "good": 10.0 if pos == "RB" else 5.0}
        cache[pid] = out
        return out

    def guard(pid: str, pos: str):
        from modules import drop_candidates

        return drop_candidates.usage_guard(profile(pid, pos), display=False)

    return usage, guard


def run_board(league: R.League, uni: pd.DataFrame, hist: R.History, sched: R.Schedule, tiers: dict, week: int, rid: str, odds: dict) -> dict[str, Any]:
    from modules import roster_value_model as rvm, trade_grade, waiver_board as wb

    settings = league.settings(week)
    payload = league.league_payload()
    rosters = league.rosters_payload()
    rostered = {p for ids in league.rosters.values() for p in ids}
    my_ids = [p for p in league.rosters[rid] if p in set(uni["player_id"])]
    valued = uni
    roster_df = valued[valued["player_id"].isin(my_ids)].copy()
    pool = valued[~valued["player_id"].isin(rostered)].copy()
    now = R.abs_week(league.season, week)
    pool["stale_free_agent"] = (now - pool["last_abs"]) > 12
    pool["injury_replacement_fit"] = False
    pool["acquisition"] = "free_agent_now"
    pool["acquisition_can_start_this_week"] = True
    pool["position_rank"] = pool.groupby("position")["proj_ppg"].rank(ascending=False, method="first")
    window = trade_grade.season_window(settings)
    values = valued[valued["player_id"].isin(rostered)][league.score_field].tolist()
    rvc = rvm.build_context(
        roster_df=roster_df, all_players_df=valued, pool=pool[~pool["stale_free_agent"]], my_roster={"players": my_ids, "reserve": [], "taxi": []},
        league=payload, settings=settings, score_field=league.score_field, strategy="retool", window=window, league_rostered_values=values,
    )
    table = rvm.league_position_table(valued, rosters, rvc.model_ctx)
    dynasty = league.kind == "Dynasty"
    needs = rvm.assess_needs(rvc, table, rid, dynasty=dynasty)
    opponents, reason = wb.likely_opponents(odds, rid)
    opp_needs: dict[str, Any] = {}
    if opponents:
        ids = [o["roster_id"] for o in opponents[: wb.BLOCK_MAX_OPPONENTS]]
        lt = rvm.league_needs(valued=valued, rosters=rosters, league=payload, settings=settings, score_field=league.score_field,
                              strategy=rvc.strategy, pool=rvc.pool, only_roster_ids=ids)
        opp_needs = {r: lt.for_roster(r) for r in ids if lt.for_roster(r)}
    usage, guard = _usage_for(hist, league.season, week)
    uguard = {pid: guard(pid, rvc.profiles[pid].position) for pid in rvc.limits.active_ids if pid in rvc.profiles}
    played = set(valued.loc[valued["games_played"] > 0, "player_id"])
    opp_of = lambda team: sched.opponent(league.season, week, team)  # noqa: E731

    def tier_for(team: str, pos: str):
        o = opp_of(team)
        return tiers.get((o, pos)) if o else None

    def project(row) -> dict[str, Any]:
        o = opp_of(str(row.get("team")))
        return {"player_id": row["player_id"], "name": row["name"], "position": row["position"], "team": row.get("team"),
                "age": row.get("age"), "score": row.get("score"), "position_rank": int(row["position_rank"]) if pd.notna(row.get("position_rank")) else None,
                "opponent": o, "opponent_defense_tier": tier_for(str(row.get("team")), str(row["position"])), "schedule_note": "", "bye_week": None}

    import inspect

    extra: dict[str, Any] = {}
    if "playoff_odds" in inspect.signature(wb.build_waiver_board).parameters:  # the board before the posture/calendar change has none
        mine = next((t for t in (odds.get("teams") or []) if str(t.get("roster_id")) == str(rid)), None)
        if mine is not None and mine.get("playoff_probability") is not None:
            extra["playoff_odds"] = max(0.0, min(1.0, float(mine["playoff_probability"]) / 100.0))
    return wb.build_waiver_board(
        **extra,
        rvc=rvc, free_agents=pool, score_field=league.score_field, needs_model=needs, project=project, played_ids=played, tier_for=tier_for,
        opponents=opponents, opponents_reason=reason, opponent_needs=opp_needs, dynasty=dynasty, in_season=True, untouchable=set(),
        usage_guard=uguard, usage_for=usage, cost_for=lambda row: {"text": "Free agent: add now, no bid", "fair": True},
        needed_positions=needs["needed_positions"], max_items=wb.MAX_ITEMS_PER_CATEGORY,
    )


def _item_record(it: dict[str, Any], league: R.League, week: int, rid: str, info: pd.DataFrame, best: str | None = None) -> dict[str, Any]:
    lineup = it.get("lineup") or {}
    drop = (it["add_drop"].get("drop") or {}).get("player_id")
    sig = {s["key"]: s["agree"] for s in it["signals"]}
    asof = info.loc[it["player_id"]] if it["player_id"] in info.index else None
    return {
        "missed": None if asof is None else int(asof["missed"]), "games_played": None if asof is None else float(asof["games_played"]),
        "label": None if asof is None else asof["opportunity_label"], "trend": None if asof is None else asof["workload_trend"],
        "season": league.season, "kind": league.kind, "week": week, "roster": rid, "category": it["category"], "pid": it["player_id"],
        "name": it["name"], "pos": it["position"], "age": it.get("age"), "drop": drop, "open_spot": it["add_drop"].get("open_spot"),
        "agree": it["signals_agree"], "known": it["signals_known"], "sig": sig, "board_score": it.get("board_score"),
        "value": it.get("value"), "value_delta": it.get("value_delta"), "also": it.get("also"),
        "ppw": lineup.get("ppw"), "bar": lineup.get("bar"), "week_gain": lineup.get("week_gain"), "week_proj": lineup.get("week_proj"),
        "vs_name": lineup.get("vs_name"), "vs_week_proj": lineup.get("vs_week_proj"), "at_risk_ppw": lineup.get("at_risk_ppw"),
        "stash_kind": it.get("stash_kind"), "stash_for": (it.get("stash_for") or {}).get("player_id"),
        "block_for": (it.get("block_for") or {}).get("roster_id"), "next_year_gain": it.get("next_year_gain"),
        "fills_future_gap": it.get("fills_future_gap"), "swap_out": (it.get("swap_out") or {}).get("player_id"),
        "snap_pct": ((it.get("evidence") or {}).get("usage") or {}).get("snap_pct"),
        "snap_delta": ((it.get("evidence") or {}).get("usage") or {}).get("snap_delta"),
        "direction": ((it.get("evidence") or {}).get("usage") or {}).get("direction"),
        "volume": (((it.get("evidence") or {}).get("usage") or {}).get("volume") or {}).get("per_game"),
        "ppg": (it.get("evidence") or {}).get("ppg"), "proj_ppg": (it.get("evidence") or {}).get("proj_ppg"),
        "tier": (it.get("evidence") or {}).get("opponent_defense_tier"),
        "is_best": best is not None and it["player_id"] == best, "pick_kind": it.get("kind"), "priority": it.get("priority"),
        "hold": bool(it["add_drop"].get("hold")),
    }


def _load_board_at(ref: str):
    """Load modules/waiver_board.py as it is at a git ref (the 'before' board) in place of the working-tree file."""

    import subprocess
    import types

    import modules

    src = subprocess.run(["git", "show", f"{ref}:modules/waiver_board.py"], cwd=ROOT, check=True, capture_output=True, text=True).stdout
    mod = types.ModuleType("modules.waiver_board")
    mod.__file__ = str(ROOT / "modules" / "waiver_board.py")
    sys.modules["modules.waiver_board"] = mod
    setattr(modules, "waiver_board", mod)
    exec(compile(src, f"waiver_board@{ref}", "exec"), mod.__dict__)  # noqa: S102 (our own repo's source, pinned to a ref)


def run(cache: Path, out: Path, config: str, seasons: list[int], limit_weeks: int | None = None, board_ref: str | None = None) -> None:
    if board_ref:
        _load_board_at(board_ref)
    from modules import nfl_schedule, waiver_board as wb

    cfg = dict(CONFIGS[config])
    if config == "wide":
        cfg.update({"MAX_ITEMS_PER_CATEGORY": 60, "MAX_QUALIFYING_PER_CATEGORY": 60, "UPGRADE_MIN_PPW": 0.0, "STREAMER_MIN_GAIN": 0.0})
    for k, v in cfg.items():
        setattr(wb, k, v)
    table, meta = R.load_table(cache, SEASONS)
    R.load_static_meta(meta, ROOT / "data" / "sleeper_players.json")
    hist, sched = R.History(table), R.Schedule(table)
    out.mkdir(parents=True, exist_ok=True)
    nfl_schedule.team_bye_week = lambda team, season, **kw: sched.team_bye(int(season), str(team))  # replay's published schedule
    records: list[dict[str, Any]] = []
    snaps: dict[str, Any] = {}
    for season in seasons:
        last_played = hist.last_week(season)
        weeks_eval = [w for w in EVAL_WEEKS[season] if w + HORIZON - 1 <= min(last_played, R.LAST_WEEK)]
        if limit_weeks:
            weeks_eval = weeks_eval[:limit_weeks]
        for kind, seed in LEAGUES:
            league = R.draft_league(hist, meta, season, kind, seed)
            rids = sorted(league.rosters, key=int)
            schedule = _round_robin(rids, PLAYOFF_START - 1)
            scores: dict[int, dict[str, float]] = {}
            rng = np.random.default_rng(seed + season)
            for week in range(1, max(weeks_eval) + 1):
                uni = R.build_universe(hist, sched, meta, season, week)
                info = uni.set_index("player_id") if not uni.empty else uni
                eff = lambda p: float(info.at[p, "proj_ppg"]) * (0.0 if info.at[p, "missed"] >= 4 else 0.5 if info.at[p, "missed"] >= 1 else 1.0) if p in info.index else 0.0  # noqa: E731  (lineup-setting view)
                power = {r: R.lineup_points({p: eff(p) for p in league.rosters[r]}, league.rosters[r], {p: info.at[p, "position"] for p in league.rosters[r] if p in info.index})[0] for r in rids} if week > 1 else {r: 1.0 for r in rids}
                if week in weeks_eval:
                    tiers = R.defense_tiers(hist, season, week)
                    odds = _odds(league, week, schedule, scores, power)
                    taken = {p for ids in league.rosters.values() for p in ids}
                    fa = uni[~uni["player_id"].isin(taken) & (uni["missed"] == 0) & (uni["games_played"] > 0)]
                    snaps[f"{season}|{kind}|{week}"] = {
                        "rosters": {r: list(ids) for r, ids in league.rosters.items()},
                        "base": {pos: fa[fa["position"] == pos].sort_values("proj_ppg", ascending=False)["player_id"].head(BASELINE_N + 6).tolist() for pos in R.POS},
                        "trend": {pos: fa[fa["position"] == pos].sort_values("last2_avg", ascending=False)["player_id"].head(TREND_N + 3).tolist() for pos in R.POS},
                        "proj": {p: float(v) for p, v in zip(uni["player_id"], uni["proj_ppg"])},
                    }
                    for rid in rids:
                        board = run_board(league, uni, hist, sched, tiers, week, rid, odds)
                        best = (board.get("best_move") or {}).get("player_id")
                        for cat, col in board["categories"].items():
                            for it in col["items"]:
                                records.append(_item_record(it, league, week, rid, info, best))
                        records.append({"season": season, "kind": league.kind, "week": week, "roster": rid, "category": "_board", "pid": "",
                                        "n_items": board["total"], "no_need": board["no_need"]})
                    print(f"{config} {season} {kind} week {week} items={sum(1 for r in records if r['season']==season and r['kind']==kind and r['week']==week and r['category']!='_board')}", flush=True)
                R.evolve_week(league, uni, week, rng)
                # Lineups are set on projections, scored on the week's real points (needed only for later weeks' odds)
                pts = R.points_table(hist, season, week, week)
                scores[week] = {}
                for r in rids:
                    pos_of = {p: info.at[p, "position"] for p in league.rosters[r] if p in info.index}
                    _, started = R.lineup_points({p: eff(p) for p in league.rosters[r]}, league.rosters[r], pos_of)
                    scores[week][r] = sum(pts.get(p, {}).get(week, 0.0) for p in started)
            # rosters at the START of each eval week are what boards used; rosters are re-derived for scoring below
    (out / f"items_{config}.json").write_text(json.dumps({"items": records, "snaps": snaps}, default=lambda o: None if o is None else str(o)))
    print("wrote", out / f"items_{config}.json", len(records))


def score(cache: Path, items_path: Path, out_csv: Path) -> pd.DataFrame:
    table, meta = R.load_table(cache, SEASONS)
    R.load_static_meta(meta, ROOT / "data" / "sleeper_players.json")
    hist = R.History(table)
    pos_of = dict(zip(table["pid"], table["pos"]))
    names = {}
    for pid, nm in meta.names.items():
        names.setdefault(nm, pid)
    blob = json.loads(items_path.read_text())
    sched = R.Schedule(table)
    team_of = table.sort_values("abs").groupby(["season", "pid"])["team"].last().to_dict()
    df = R.score_items(blob["items"], blob["snaps"], hist, pos_of, names, BASELINE_N, TREND_N,
                       bye_week=lambda season, pid: sched.team_bye(season, team_of.get((season, pid), "")))
    df.to_csv(out_csv, index=False)
    return df


def _rate(s: pd.Series) -> str:
    s = s.dropna().astype(float)
    return f"{100 * s.mean():.0f}% (n={len(s)})" if len(s) else "n/a"


def summarize(df: pd.DataFrame) -> pd.DataFrame:
    """Per-category outcome table (the numbers the audit reports)."""

    rows = []
    for cat in ("upgrades", "streamers", "stashes", "block", "next_year", "dynasty_upside", "swap"):
        d = df[df["category"] == cat]
        if d.empty:
            rows.append({"category": cat, "n": 0})
            continue
        r: dict[str, Any] = {"category": cat, "n": len(d)}
        if cat in ("upgrades", "swap", "next_year", "dynasty_upside", "stashes"):
            r["beat_drop"] = _rate(d["beat_drop"]) if "beat_drop" in d else "n/a"
        r["beat_top10_FA"] = _rate(d["beat_base"])
        r["beat_trending"] = _rate(d["beat_trend"])
        r["avg_pts_gained"] = round(float(d["gain"].mean()), 2) if d["gain"].notna().any() else None
        r["avg_pts_gained_baseline"] = round(float(d["gain_base"].mean()), 2) if d["gain_base"].notna().any() else None
        if cat == "stashes":
            r["became_starter"] = _rate(d["started"])
            r["baseline_became_starter"] = f"{100 * d['base_started'].mean():.0f}%"
            r["lead_missed_a_game"] = _rate(d["lead_out"])
            r["started_when_lead_out"] = _rate(d["started_when_lead_out"])
        if cat == "streamers":
            r["win_vs_benched"] = _rate(d["hit"])
        if cat == "block":
            r["opponent_would_start"] = _rate(d["hit"])
        if cat in ("next_year", "dynasty_upside"):
            d2 = d.dropna(subset=["ny_add", "ny_base"])
            r["next_season_ppg_beats_baseline"] = _rate(d2["ny_add"] > d2["ny_base"]) if len(d2) else "n/a"
        rows.append(r)
    return pd.DataFrame(rows)


def summarize_best(df: pd.DataFrame) -> pd.DataFrame:
    """The Best move pick only (one per roster-week): its category mix and how it did against the same baselines."""

    if "is_best" not in df.columns:
        return pd.DataFrame()
    d = df[df["is_best"].fillna(False).astype(bool)]
    if d.empty:
        return pd.DataFrame([{"best_move": "none scored"}])
    rows = []
    for cat, g in [("all", d), *d.groupby("category")]:
        r = {"best_move_category": cat, "n": len(g), "beat_top10_FA": _rate(g["beat_base"]), "beat_trending": _rate(g["beat_trend"])}
        r["hit"] = _rate(g["hit"]) if "hit" in g else "n/a"
        r["avg_pts_gained"] = round(float(g["gain"].mean()), 2) if "gain" in g and g["gain"].notna().any() else None
        rows.append(r)
    return pd.DataFrame(rows)


def calibration(df: pd.DataFrame, outcome: str = "beat_base") -> pd.DataFrame:
    d = df[df["category"].isin(["upgrades", "stashes", "swap", "streamers", "next_year", "dynasty_upside"])].dropna(subset=[outcome])
    g = d.groupby("agree")[outcome].agg(["count", "mean"]).rename(columns={"count": "n", "mean": "hit_rate"})
    return g


TUNE_SEASON, VALID_SEASON = 2025, 2026  # tune on one season, report on the other (adjacent weeks share outcomes, so no interleaving)


def threshold_sweep(d: pd.DataFrame, col: str, grid: list[float], hit: str = "hit") -> pd.DataFrame:
    """Outcome of the items at or above each bar of ``col`` (the evidence number the board gates on)."""

    rows = []
    for t in grid:
        x = d[d[col] >= t]
        rows.append({"bar": t, "n": len(x), "hit": round(float(x[hit].mean()), 3) if len(x) else None,
                     "beat_top10": round(float(x["beat_base"].mean()), 3) if len(x) else None,
                     "gain": round(float(x["gain"].mean()), 2) if len(x) else None,
                     "gain_baseline": round(float(x["gain_base"].mean()), 2) if len(x) else None})
    return pd.DataFrame(rows)


def realised_transfer_share(d: pd.DataFrame) -> pd.DataFrame:
    """Share of the lead's projected points the stash actually scored in the weeks the lead was out (per position)."""

    x = d[(d["category"] == "stashes") & d["lead_out"].fillna(False) & d["proj_lead"].notna()]
    g = x.groupby("pos").apply(lambda t: pd.Series({"n": len(t), "realised_share": t["pts_when_lead_out"].sum() / t["proj_lead"].sum()}), include_groups=False)
    return g.round(3)


def fit_logistic(X: np.ndarray, y: np.ndarray, l2: float = 1.0, iters: int = 50) -> np.ndarray:
    """Ridge logistic regression (IRLS); column 0 of X is the intercept."""

    w = np.zeros(X.shape[1])
    for _ in range(iters):
        p = 1 / (1 + np.exp(-X @ w))
        W = p * (1 - p) + 1e-9
        H = X.T @ (X * W[:, None]) + l2 * np.eye(X.shape[1])
        w = w + np.linalg.solve(H, X.T @ (y - p) - l2 * w)
    return w


def auc(score: np.ndarray, y: np.ndarray) -> float:
    r = pd.Series(score).rank().to_numpy()
    pos = y == 1
    n1, n0 = pos.sum(), (~pos).sum()
    return float((r[pos].sum() - n1 * (n1 + 1) / 2) / (n1 * n0)) if n1 and n0 else float("nan")


def shrunk_transfer_share(d: pd.DataFrame, prior: dict[str, float], n0: float = 30.0) -> pd.DataFrame:
    """Realised share per position shrunk toward the previous constants by ``n0`` pseudo-observations."""

    r = realised_transfer_share(d).reset_index()
    r["prior"] = r["pos"].map(prior)
    r["shrunk"] = ((r["n"] * r["realised_share"] + n0 * r["prior"]) / (r["n"] + n0)).round(3)
    return r.set_index("pos")


def youden(d: pd.DataFrame, col: str, grid: list[float], outcome: str = "beat_base") -> dict[float, float]:
    x = d.dropna(subset=[col, outcome])
    y = x[outcome].astype(bool).to_numpy()
    out = {}
    for t in grid:
        m = (x[col] >= t).to_numpy()
        out[t] = round(float((m & y).sum() / max(1, y.sum()) - (m & ~y).sum() / max(1, (~y).sum())), 3)
    return out


def tune_report(wide: pd.DataFrame, base: pd.DataFrame) -> str:
    """Every number the tuning decisions rest on: tune season first, held-out season second."""

    out: list[str] = []
    for season, label in ((TUNE_SEASON, "TUNE"), (VALID_SEASON, "HELD OUT")):
        w, b = wide[wide["season"] == season], base[base["season"] == season]
        out.append(f"## {label} season {season}")
        out.append("Upgrade bar (ppw, lineup pts/wk):\n" + threshold_sweep(w[w["category"] == "upgrades"], "ppw", [0, 0.25, 0.5, 0.75, 1.0]).to_string(index=False))
        out.append("Streamer bar (projected week gain):\n" + threshold_sweep(w[w["category"] == "streamers"], "week_gain", [0, 0.5, 1, 1.5, 2, 2.5, 3]).to_string(index=False))
        out.append("Transfer share (wide; prior = merged constants):\n" + shrunk_transfer_share(w, {"QB": 0.9, "RB": 0.7, "WR": 0.4, "TE": 0.5}).to_string())
        sig = b[b["category"].isin(["upgrades", "stashes", "swap", "streamers", "next_year"])]
        out.append("Output-signal PPG bar, Youden J:\n" + str(youden(sig, "ppg", [4, 5, 6, 7, 8, 9, 10, 11, 12])))
        out.append("Role-signal snap% bar, Youden J:\n" + str(youden(sig, "snap_pct", [20, 30, 40, 50, 60, 70])))
        out.append("Signal-count calibration (baseline board, beat the top-10 FA baseline):\n" + calibration(b).T.round(3).to_string())
    return "\n\n".join(out)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["fetch", "run", "score", "tune", "report"])
    ap.add_argument("--dir", type=Path, help="tune/report: the --out directory holding scored_<config>.csv")
    ap.add_argument("--season", type=int, default=VALID_SEASON)
    ap.add_argument("--items", type=Path)
    ap.add_argument("--cache", type=Path, required=True)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--config", default="baseline", choices=list(CONFIGS))
    ap.add_argument("--seasons", default="2025,2026")
    ap.add_argument("--limit-weeks", type=int)
    ap.add_argument("--board-ref", help="git ref whose modules/waiver_board.py to replay (the before board)")
    a = ap.parse_args()
    if a.cmd == "fetch":
        fetch(a.cache)
    elif a.cmd == "tune":
        print(tune_report(pd.read_csv(a.dir / "scored_wide.csv"), pd.read_csv(a.dir / "scored_baseline.csv")))
    elif a.cmd == "report":
        for cfg in ("baseline", "fixes_only", "tuned"):
            f = a.dir / f"scored_{cfg}.csv"
            if f.exists():
                d = pd.read_csv(f)
                d = d[d["season"] == a.season]
                print(f"### {cfg} (season {a.season}, n={len(d)})\n" + summarize(d).to_string(index=False) + "\nBEST MOVE ONLY\n" + summarize_best(d).to_string(index=False) + "\n" + calibration(d).T.round(3).to_string() + "\n")
    elif a.cmd == "score":
        d = score(a.cache, a.items, a.out)
        print(summarize(d).to_string())
        print(calibration(d).to_string())
    else:
        run(a.cache, a.out, a.config, [int(s) for s in a.seasons.split(",")], a.limit_weeks, a.board_ref)
