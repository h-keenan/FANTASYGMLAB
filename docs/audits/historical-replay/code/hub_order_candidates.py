import os, sys, json, glob
import numpy as np, pandas as pd
REPO = os.environ.get("REPLAY_REPO", ".")
sys.path.insert(0, REPO)
from modules import trade_hub_presentation as thp
S = os.environ["REPLAY_SCRATCH"]
d = pd.concat([pd.read_parquet(f) for f in sorted(glob.glob(f"{S}/out*/ideas_base_*.parquet"))], ignore_index=True)
d["unit"] = d.season.astype(str) + d.mmdd + d.league + d.n_teams.astype(str) + d.team.astype(str)
d["picks"] = (d.send_pick_n + d.recv_pick_n) > 0
TRAIN = (2021, 2022, 2023)
d["period"] = np.where(d.season.isin(TRAIN), "dev 2021-23", "holdout 2024-25")
grp = {"contender": "contender", "fringe_contender": "contender", "rebuild": "rebuilder", "tank": "rebuilder", "retool": "retool"}
d["pgrp"] = d.posture.map(grp)

def NEW(idea):  # candidate B: the edge counts only on a complete (players-only, fully priced) market read
    ratio = float(idea.get("user_edge_ratio") or 0)
    edge = int(idea.get("market_edge") or 0) if idea.get("market_edge_complete") is True else 0
    return (1 if ratio <= thp.EDGE_ORDER_ACCEPT_RATIO else 0, edge)
A_KEYS = thp._edge_order_keys

def to_idea(r):
    i = {k: (None if (isinstance(v, float) and np.isnan(v)) else v) for k, v in r.items()}
    ids = [x for x in str(r["send_ids"] or "").split("|") if x]
    i["send_assets"] = [{"asset_type": "player", "player_id": x} for x in ids] or [{"asset_type": "pick", "label": str(r["send_names"])}]
    i["_row"] = r.name
    return i

def order(cand, ideas):
    if cand == "A":
        thp._edge_order_keys = A_KEYS; os.environ.pop(thp.HUB_EDGE_ORDER_ENV_KEY, None)
    elif cand == "B":
        thp._edge_order_keys = NEW; os.environ.pop(thp.HUB_EDGE_ORDER_ENV_KEY, None)
    else:
        thp._edge_order_keys = A_KEYS; os.environ[thp.HUB_EDGE_ORDER_ENV_KEY] = "0"
    out = thp.order_trade_hub_visible_ideas([dict(i) for i in ideas])
    os.environ.pop(thp.HUB_EDGE_ORDER_ENV_KEY, None); thp._edge_order_keys = A_KEYS
    return [i["_row"] for i in out[:3]]

tops = {c: {} for c in "ABC"}
for u, g in d.groupby("unit"):
    ideas = [to_idea(r) for _, r in g.iterrows()]
    for c in "ABC":
        tops[c][u] = order(c, ideas)
METR = ["u_ros", "u_valchg1", "u_val1"]
rows = []
for u, g in d.groupby("unit"):
    base = dict(unit=u, period=g.period.iloc[0], pgrp=g.pgrp.iloc[0], posture=g.posture.iloc[0], board_picks=bool(g.picks.any()),  season=int(g.season.iloc[0]),
                same_AB=tops["A"][u] == tops["B"][u], same_AC=tops["A"][u] == tops["C"][u])
    for c in "ABC":
        t = d.loc[tops[c][u]]
        for m in METR:
            base[f"{c}_{m}"] = t[m].mean() if t[m].notna().any() else np.nan
        base[f"{c}_picks_in_top3"] = int(t.picks.sum())
    rows.append(base)
U = pd.DataFrame(rows)
U["top_has_pick"] = (U.A_picks_in_top3 > 0) | (U.B_picks_in_top3 > 0) | (U.C_picks_in_top3 > 0)
U["a_top_has_pick"] = U.A_picks_in_top3 > 0
U.to_parquet(f"{S}/units.parquet")

def boot(x, n=2000, seed=7):
    x = np.asarray(x, float); x = x[~np.isnan(x)]
    if len(x) == 0: return (np.nan, np.nan, np.nan, 0)
    rng = np.random.default_rng(seed)
    idx = rng.integers(0, len(x), (n, len(x)))
    b = x[idx].mean(axis=1)
    return (float(x.mean()), float(np.percentile(b, 2.5)), float(np.percentile(b, 97.5)), len(x))

out = []
for per in ("dev 2021-23", "holdout 2024-25"):
  for pg in ("contender", "rebuilder", "retool", "all"):
    for bp in ("A top 3 players only", "A top 3 includes a pick idea", "all boards"):
        s = U[U.period == per]
        if pg != "all": s = s[s.pgrp == pg]
        if bp == "A top 3 players only": s = s[~s.a_top_has_pick]
        elif bp == "A top 3 includes a pick idea": s = s[s.a_top_has_pick]
        for m in METR:
            for c in "ABC":
                mean, lo, hi, n = boot(s[f"{c}_{m}"])
                out.append(dict(period=per, posture=pg, boards=bp, metric=m, cand=c, kind="level", mean=mean, lo=lo, hi=hi, n=n))
            for c in "BC":
                mean, lo, hi, n = boot(s[f"{c}_{m}"] - s[f"A_{m}"])
                out.append(dict(period=per, posture=pg, boards=bp, metric=m, cand=f"{c}-A", kind="paired", mean=mean, lo=lo, hi=hi, n=n))
        out.append(dict(period=per, posture=pg, boards=bp, metric="share_top3_differs", cand="B vs A", kind="share", mean=float((~s.same_AB).mean()) if len(s) else np.nan, lo=np.nan, hi=np.nan, n=len(s)))
        out.append(dict(period=per, posture=pg, boards=bp, metric="share_top3_differs", cand="C vs A", kind="share", mean=float((~s.same_AC).mean()) if len(s) else np.nan, lo=np.nan, hi=np.nan, n=len(s)))
R = pd.DataFrame(out)
R.to_csv(f"{S}/order_results.csv", index=False)

# reproduction of the published comparison: idea_rank top3 vs market-value-delta top3, ROS lineup points
rep = []
for per, seasons in (("dev 2021-23", TRAIN), ("holdout 2024-25", (2024, 2025))):
    s = d[d.season.isin(seasons)]
    cur = s[s.idea_rank < 3].groupby("unit").u_ros.mean()
    new = s.sort_values(["unit", "mkt_delta_start"], ascending=[True, False]).groupby("unit").head(3).groupby("unit").u_ros.mean()
    m, lo, hi, n = boot((new - cur).dropna(), n=400, seed=3)
    rep.append(dict(period=per, paired_gain_ros=m, lo=lo, hi=hi, team_dates=n,
                    cur_ros=s[s.idea_rank < 3].u_ros.mean(), mkt_ros=s.sort_values(["unit", "mkt_delta_start"], ascending=[True, False]).groupby("unit").head(3).u_ros.mean()))
pd.DataFrame(rep).to_csv(f"{S}/repro.csv", index=False)
print(pd.DataFrame(rep).round(2).to_string())
print(f"ideas={len(d)} units={len(U)} boards_with_picks={U.board_picks.mean():.3f}")
