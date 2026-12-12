"""Season replay of the Waiver Board: rebuild a league AS OF week W, run the board, score it on weeks W..W+k.

Why this exists: the board's thresholds and signals were set by judgment. This module lets a script replay a real
season (Sleeper weekly stats, 2024+) so every suggestion can be compared with what then happened.

**No lookahead is a structural property, not a convention.** Everything the board may see at week W comes from
``History.through(season, week)``, the ONLY accessor that hands out rows, and it returns rows strictly before
``(season, week)``. Outcomes come from ``History.window``, which the board-side code never calls. ``Schedule`` (who plays
whom, bye weeks) is the published NFL schedule, read from the same table; it carries no scores. tests/test_waiver_replay.py
proves the invariance: perturbing every row at or after week W changes no input the board sees.

Honest simplifications (also listed in docs/audits/2026-12-waiver-board-replay.md):

* no historical value feed exists, so ``value_score`` is a monotone map of the as-of projected points per game;
* no historical injury designations exist, so status is inferred from games missed (a lagging proxy);
* depth-chart order is inferred from as-of snap share; rosters are synthetic 10-team leagues drafted on prior-season
  points, then run by a naive "best free agent by projection" manager so every roster evolves without lookahead.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterable, Mapping, Sequence

import numpy as np
import pandas as pd

POS = ("QB", "RB", "WR", "TE")
FLEX_POS = ("RB", "WR", "TE")
SLOTS = {"QB": 1, "RB": 2, "WR": 3, "TE": 1, "FLEX": 1}
ROSTER_POSITIONS = ["QB", "RB", "RB", "WR", "WR", "WR", "TE", "FLEX"] + ["BN"] * 7
ROSTER_SIZE = len(ROSTER_POSITIONS)
LAST_WEEK = 17
FIRST_SEASON_ABS = 2024
_ABS_WEEKS = 18

# value scale: rank in position -> value, QB discounted for 1QB scoring (judgment, one place)
POS_DEPTH = {"QB": 32, "RB": 70, "WR": 90, "TE": 30}
POS_VALUE_WEIGHT = {"QB": 0.8, "RB": 1.0, "WR": 1.0, "TE": 0.85}
PROJ_DECAY = 0.9  # per-game decay of the recency-weighted projection
PROJ_PRIOR_GAMES = 3.0
PROJ_WINDOW = 16


def abs_week(season: int, week: int) -> int:
    return (int(season) - FIRST_SEASON_ABS) * _ABS_WEEKS + int(week)


# --- data ----------------------------------------------------------------------------------------------------------------


@dataclass
class Meta:
    names: dict[str, str] = field(default_factory=dict)
    birth: dict[str, str] = field(default_factory=dict)
    years_exp_now: dict[str, float] = field(default_factory=dict)


def load_table(cache: Path, seasons: Iterable[int]) -> tuple[pd.DataFrame, Meta]:
    """Rows (one per player-game, gp > 0) from the Sleeper weekly stats/projection cache of projection_walkforward."""

    rows: list[dict[str, Any]] = []
    meta = Meta()
    for s in seasons:
        for w in range(1, 19):
            sp, pp = cache / f"stats_{s}_{w}.json", cache / f"proj_{s}_{w}.json"
            if not sp.exists():
                continue
            proj: dict[str, float] = {}
            if pp.exists():
                for r in json.loads(pp.read_text()):
                    v = (r.get("stats") or {}).get("pts_ppr")
                    if v is not None:
                        proj[str(r["player_id"])] = float(v)
            for r in json.loads(sp.read_text()):
                pl, st = r.get("player") or {}, r.get("stats") or {}
                pos = str(pl.get("position") or "").upper()
                if pos not in POS or not float(st.get("gp") or 0) > 0:
                    continue
                pid = str(r["player_id"])
                meta.names.setdefault(pid, f"{pl.get('first_name') or ''} {pl.get('last_name') or ''}".strip() or pid)
                rows.append({
                    "season": int(s), "week": int(w), "pid": pid, "team": str(r.get("team") or ""), "opp": str(r.get("opponent") or ""),
                    "pos": pos, "pts": float(st.get("pts_ppr") or 0.0), "off_snp": float(st.get("off_snp") or 0.0),
                    "tm_off_snp": float(st.get("tm_off_snp") or 0.0), "tgt": float(st.get("rec_tgt") or 0.0),
                    "rec": float(st.get("rec") or 0.0), "rush": float(st.get("rush_att") or 0.0),
                    "pass_att": float(st.get("pass_att") or 0.0), "proj": proj.get(pid),
                })
    table = pd.DataFrame(rows)
    table["abs"] = (table["season"] - FIRST_SEASON_ABS) * _ABS_WEEKS + table["week"]
    return table.sort_values(["abs", "pid"]).reset_index(drop=True), meta


def load_static_meta(meta: Meta, players_json: Path) -> Meta:
    """Birth dates and experience are fixed facts about a player (no information about a future week)."""

    data = json.loads(players_json.read_text())
    for pid, p in data.items():
        if p.get("birth_date"):
            meta.birth[str(pid)] = str(p["birth_date"])
        if p.get("years_exp") is not None:
            meta.years_exp_now[str(pid)] = float(p["years_exp"])
        if p.get("full_name"):
            meta.names.setdefault(str(pid), str(p["full_name"]))
    return meta


class History:
    """The table with one gate in front of it. Board-side code uses ``through``; scoring code uses ``window``."""

    def __init__(self, table: pd.DataFrame):
        self._t = table

    def through(self, season: int, week: int) -> pd.DataFrame:
        """Rows strictly before (season, week): what is knowable on the Tuesday of that week."""

        return self._t[self._t["abs"] < abs_week(season, week)]

    def window(self, season: int, first: int, last: int) -> pd.DataFrame:
        """Outcome rows for weeks first..last of a season. Scoring side only."""

        return self._t[(self._t["season"] == season) & (self._t["week"] >= first) & (self._t["week"] <= last)]

    def last_week(self, season: int) -> int:
        d = self._t[self._t["season"] == season]
        return int(d["week"].max()) if len(d) else 0


class Schedule:
    """Published schedule facts (opponent, bye) read from the table; carries no scores or stats."""

    def __init__(self, table: pd.DataFrame):
        self.opp: dict[tuple[int, int, str], str] = {}
        self.bye: dict[tuple[int, str], int] = {}
        slim = table[["season", "week", "team", "opp"]].drop_duplicates()
        for s, w, t, o in slim.itertuples(index=False):
            self.opp[(int(s), int(w), str(t))] = str(o)
        for s, g in table.groupby("season"):
            weeks = sorted(g["week"].unique())
            if len(weeks) < 8:
                continue
            by_team = g.groupby("team")["week"].apply(set)
            for team, played in by_team.items():
                missing = [w for w in weeks if w not in played and min(played) < w < max(played)]
                if len(missing) == 1:
                    self.bye[(int(s), str(team))] = int(missing[0])

    def opponent(self, season: int, week: int, team: str) -> str | None:
        return self.opp.get((int(season), int(week), str(team)))

    def team_bye(self, season: int, team: str) -> int | None:
        return self.bye.get((int(season), str(team)))


# --- as-of universe --------------------------------------------------------------------------------------------------


def _age_at(birth: str | None, season: int, week: int) -> float | None:
    if not birth:
        return None
    try:
        y, m, d = (int(x) for x in birth.split("-")[:3])
    except ValueError:
        return None
    ref = pd.Timestamp(year=season, month=9, day=1) + pd.Timedelta(weeks=week - 1)
    return round((ref - pd.Timestamp(year=y, month=m, day=d)).days / 365.25, 2)


def _weekly_rows(g: pd.DataFrame) -> list[dict[str, Any]]:
    out = []
    for r in g.itertuples(index=False):
        snap = r.off_snp / r.tm_off_snp if r.tm_off_snp > 0 else None
        out.append({
            "week": int(r.week), "games_played": 1, "fantasy_points_ppr": float(r.pts), "snap_share": snap,
            "rush_attempts": float(r.rush), "targets": float(r.tgt), "receptions": float(r.rec),
        })
    return out


def build_universe(hist: History, sched: Schedule, meta: Meta, season: int, week: int) -> pd.DataFrame:
    """Every skill player the league could roster at (season, week), valued from rows strictly before it."""

    from modules import rankings

    rows = hist.through(season, week)
    now = abs_week(season, week)
    rows = rows[rows["abs"] >= now - 26]  # the last ~1.5 seasons of weeks
    if rows.empty:
        return pd.DataFrame()
    pos_mean = rows.groupby("pos")["pts"].mean().to_dict()
    recs: list[dict[str, Any]] = []
    for pid, g in rows.groupby("pid", sort=False):
        g = g.sort_values("abs")
        pts = g["pts"].to_numpy()
        pos = str(g["pos"].iloc[-1])
        team = str(g["team"].iloc[-1])
        cur = g[g["season"] == season]
        last_abs = int(g["abs"].iloc[-1])
        # weeks the player's team played and he did not (byes are not misses)
        missed = 0
        if int(g["season"].iloc[-1]) == season:
            lw = int(g["week"].iloc[-1])
            bye = sched.team_bye(season, team)
            missed = sum(1 for w in range(lw + 1, week) if w != bye)
        else:
            missed = sum(1 for w in range(1, week) if w != sched.team_bye(season, team))
        last = pts[-PROJ_WINDOW:]
        w_ = PROJ_DECAY ** np.arange(len(last) - 1, -1, -1)
        prior = pos_mean.get(pos, 8.0) * 0.85
        proj = float((w_ * last).sum() + PROJ_PRIOR_GAMES * prior) / float(w_.sum() + PROJ_PRIOR_GAMES)
        snaps = (g["off_snp"] / g["tm_off_snp"].where(g["tm_off_snp"] > 0)).to_numpy()
        snap_cur = cur["off_snp"] / cur["tm_off_snp"].where(cur["tm_off_snp"] > 0)
        gp_cur = len(cur)
        recs.append({
            "player_id": str(pid), "name": meta.names.get(str(pid), str(pid)), "position": pos, "team": team,
            "age": _age_at(meta.birth.get(str(pid)), season, week),
            "years_exp": max(0.0, meta.years_exp_now.get(str(pid), 3.0) - (2026 - season)),
            "ppg": float(cur["pts"].mean()) if gp_cur else None, "games_played": float(gp_cur),
            "receptions": float(cur["rec"].sum()) if gp_cur else None,
            "targets": float(cur["tgt"].sum()), "rush_attempts": float(cur["rush"].sum()),
            "pass_attempts": float(cur["pass_att"].sum()),
            "proj_ppg": proj, "proj_scoring_applied": True,
            "snap_share": float(snap_cur.mean()) if gp_cur and snap_cur.notna().any() else (float(np.nanmean(snaps[-3:])) if np.isfinite(snaps[-3:]).any() else None),
            "snap_last3": float(np.nanmean(snaps[-3:])) if np.isfinite(snaps[-3:]).any() else None,
            "last_abs": last_abs, "missed": int(missed), "pass_last3": float(g["pass_att"].tail(3).mean()),
            "last_pts": float(pts[-1]), "last2_avg": float(np.mean(pts[-2:])),
        })
    uni = pd.DataFrame(recs)
    # Status: games missed since his last appearance (a lagging proxy; the real designation is not in the history).
    uni["status"] = np.where(uni["missed"] >= 4, "Injured Reserve", "Active")
    uni["injury_status"] = np.where(uni["missed"] >= 4, "IR", np.where(uni["missed"] >= 1, "Out", ""))
    uni = uni[uni["last_abs"] >= now - 30].copy()
    # value: rank of the as-of projection inside the position (inactive players keep a discounted value)
    uni["value_score"] = 0.0
    for pos, depth in POS_DEPTH.items():
        m = uni["position"] == pos
        rank = uni.loc[m, "proj_ppg"].rank(ascending=False, method="first")
        v = 100.0 + 9900.0 * np.clip(1.0 - rank / depth, 0.0, None) ** 1.8 * POS_VALUE_WEIGHT[pos]
        uni.loc[m, "value_score"] = v * np.where(uni.loc[m, "missed"] >= 4, 0.75, 1.0)
    uni["dynasty_score"] = [
        v * rankings.age_multiplier(p, a) if a is not None else v for v, p, a in zip(uni["value_score"], uni["position"], uni["age"])
    ]
    uni["score"] = uni["dynasty_score"]
    uni["overall_rating"] = np.clip(uni["value_score"] / 100.0, 0, 99)
    return _opportunity(uni, rankings).reset_index(drop=True)


def _opportunity(uni: pd.DataFrame, rankings) -> pd.DataFrame:
    """Depth order from as-of snap share (QB: pass attempts), then the repo's own opportunity labels."""

    uni = uni.copy()
    uni["_key"] = np.where(uni["position"] == "QB", uni["pass_last3"].fillna(0.0), uni["snap_last3"].fillna(0.0) * 100.0 + uni["proj_ppg"] * 0.01)
    uni["_active"] = uni["missed"] <= 3
    uni["depth_chart_order"] = 0
    for _, idx in uni[uni["_active"]].groupby([uni["team"], uni["position"]]).groups.items():
        order = uni.loc[idx].sort_values("_key", ascending=False).index
        for i, ix in enumerate(order, start=1):
            uni.at[ix, "depth_chart_order"] = i
    cols: list[dict[str, Any]] = []
    for r in uni.itertuples(index=False):
        order = int(r.depth_chart_order) or 9
        cols.append(rankings.opportunity_profile(
            r.position, None, 0.0, order, r.years_exp, r.age, r.status, r.injury_status, r.games_played, r.targets,
            r.receptions, r.rush_attempts, None, r.pass_attempts, r.snap_share,
        ))
    prof = pd.DataFrame(cols, index=uni.index)
    for c in ("opportunity_label", "workload_trend", "opportunity_score", "opportunity_confidence", "opportunity_source_flags", "opportunity_explanation", "projected_starter", "depth_chart_slot"):
        uni[c] = prof[c]
    uni["market_score"] = uni["value_score"]
    out = rankings.enrich_opportunity_context(uni)
    out["depth_chart_order"] = out["depth_chart_order"].astype(int)
    return out.drop(columns=[c for c in ("_key", "_active") if c in out.columns])


def defense_tiers(hist: History, season: int, week: int) -> dict[tuple[str, str], str]:
    """(defense team, position) -> weak/average/tough from points allowed per game through week-1 of this season."""

    rows = hist.through(season, week)
    rows = rows[rows["season"] == season]
    out: dict[tuple[str, str], str] = {}
    if rows.empty or rows["week"].nunique() < 3:
        return out
    games = rows.groupby("opp")["week"].nunique()
    for pos in POS:
        allowed = rows[rows["pos"] == pos].groupby("opp")["pts"].sum() / games
        allowed = allowed.dropna()
        if len(allowed) < 12:
            continue
        hi, lo = allowed.quantile(2 / 3), allowed.quantile(1 / 3)
        for team, v in allowed.items():
            out[(str(team), pos)] = "weak" if v >= hi else "tough" if v <= lo else "average"
    return out


# --- leagues -----------------------------------------------------------------------------------------------------------------


@dataclass
class League:
    season: int
    kind: str  # "Dynasty" | "Redraft"
    seed: int
    n_teams: int
    rosters: dict[str, list[str]]  # roster_id -> player ids (active list)

    @property
    def score_field(self) -> str:
        return "dynasty_score" if self.kind == "Dynasty" else "value_score"

    def settings(self, week: int) -> dict[str, Any]:
        return {
            "league_format": self.kind, "qb_format": "1QB", "qb_count": 1, "rb_count": 2, "wr_count": 3, "te_count": 1,
            "k_count": 0, "def_count": 0, "flex_count": 1, "regular_flex_count": 1, "superflex_count": 0,
            "starter_count": 8, "current_week": int(week), "season": int(self.season), "league_size": self.n_teams,
            "scoring_format": "PPR",
        }

    def league_payload(self) -> dict[str, Any]:
        return {"total_rosters": self.n_teams, "roster_positions": list(ROSTER_POSITIONS), "settings": {"reserve_slots": 0, "taxi_slots": 0}}

    def rosters_payload(self) -> list[dict[str, Any]]:
        return [{"roster_id": rid, "players": list(ids), "reserve": [], "taxi": []} for rid, ids in sorted(self.rosters.items(), key=lambda kv: int(kv[0]))]


POS_CAP = {"QB": 3, "RB": 7, "WR": 7, "TE": 3}
POS_MIN_BEFORE_DROP = {"QB": 2, "RB": 3, "WR": 4, "TE": 1}


def draft_league(hist: History, meta: Meta, season: int, kind: str, seed: int, n_teams: int = 10) -> League:
    """Snake draft on PRIOR-season points (the preseason ADP stand-in), each team with its own taste noise."""

    prev = hist.through(season, 1)
    prev = prev[prev["season"] == season - 1]
    totals = prev.groupby(["pid", "pos"])["pts"].sum().reset_index()
    totals = totals[totals["pts"] > 40]
    rng = np.random.default_rng(seed)
    pids, base = totals["pid"].tolist(), totals["pts"].to_numpy()
    pos_of = dict(zip(totals["pid"], totals["pos"]))
    noise = rng.lognormal(0.0, 0.22, size=(n_teams, len(pids)))
    taken: set[str] = set()
    rosters: dict[str, list[str]] = {str(i + 1): [] for i in range(n_teams)}
    for rnd in range(ROSTER_SIZE):
        order = range(n_teams) if rnd % 2 == 0 else range(n_teams - 1, -1, -1)
        for t in order:
            rid = str(t + 1)
            have = [pos_of[p] for p in rosters[rid]]
            need_qb = have.count("QB") < 1 and rnd >= 5
            need_te = have.count("TE") < 1 and rnd >= 6
            ranked = np.argsort(-(base * noise[t]))
            for ix in ranked:
                p = pids[ix]
                if p in taken:
                    continue
                pos = pos_of[p]
                if have.count(pos) >= POS_CAP[pos]:
                    continue
                if need_qb and pos != "QB":
                    continue
                if need_te and not need_qb and pos != "TE":
                    continue
                rosters[rid].append(p)
                taken.add(p)
                break
    return League(season, kind, seed, n_teams, rosters)


def lineup_points(points: Mapping[str, float], ids: Sequence[str], pos_of: Mapping[str, str]) -> tuple[float, list[str]]:
    """Best lineup by the given points (dedicated slots first, then the flex): returns (total, started ids)."""

    started: list[str] = []
    total = 0.0
    left: list[tuple[float, str]] = []
    by_pos: dict[str, list[tuple[float, str]]] = {p: [] for p in POS}
    for pid in ids:
        pos = pos_of.get(pid)
        if pos in by_pos:
            by_pos[pos].append((float(points.get(pid, 0.0)), pid))
    for pos in POS:
        by_pos[pos].sort(key=lambda x: (-x[0], x[1]))
        n = SLOTS.get(pos, 0)
        for pts, pid in by_pos[pos][:n]:
            total += pts
            started.append(pid)
        if pos in FLEX_POS:
            left.extend(by_pos[pos][n:])
    left.sort(key=lambda x: (-x[0], x[1]))
    for pts, pid in left[: SLOTS["FLEX"]]:
        total += pts
        started.append(pid)
    return total, started


def evolve_week(league: League, uni: pd.DataFrame, week: int, rng: np.random.Generator) -> list[tuple[str, str, str]]:
    """The naive manager: one add per team per week, the best healthy free agent by projection over the weakest bench player
    (injured players are valued at 85% of their projection, so a hurt star is held and a hurt scrub is cut).

    Returns [(roster_id, added, dropped)]. Reads only the as-of universe, so it cannot see the future."""

    if uni.empty:
        return []
    info = uni.set_index("player_id")
    taken = {p for ids in league.rosters.values() for p in ids}
    moves = []
    teams = list(league.rosters)
    rng.shuffle(teams)
    # Keep key = what a manager values: an injured star is held (IR), an injured scrub is cut.
    eff = lambda pid: float(info.at[pid, "proj_ppg"]) * (0.85 if info.at[pid, "missed"] >= 1 else 1.0) if pid in info.index else 0.0  # noqa: E731
    fa = info[~info.index.isin(taken) & (info["missed"] == 0)].sort_values("proj_ppg", ascending=False)
    for rid in teams:
        ids = league.rosters[rid]
        pos_of = {p: info.at[p, "position"] for p in ids if p in info.index}
        _, started = lineup_points({p: eff(p) for p in ids}, ids, pos_of)
        counts = pd.Series(list(pos_of.values())).value_counts().to_dict()
        bench = [p for p in ids if p not in started and counts.get(pos_of.get(p), 0) > POS_MIN_BEFORE_DROP.get(pos_of.get(p), 0)]
        if not bench:
            continue
        worst = min(bench, key=lambda p: (eff(p), p))
        for pid, row in fa.iterrows():
            if pid in taken:
                continue
            if row["proj_ppg"] > eff(worst) * 1.15 + 0.5:
                ids[ids.index(worst)] = pid
                taken.discard(worst)
                taken.add(pid)
                moves.append((rid, pid, worst))
            break
    return moves


# --- scoring the suggestions ---------------------------------------------------------------------------------------------


def points_table(hist: History, season: int, first: int, last: int) -> dict[str, dict[int, float]]:
    out: dict[str, dict[int, float]] = {}
    for r in hist.window(season, first, last).itertuples(index=False):
        out.setdefault(r.pid, {})[int(r.week)] = float(r.pts)
    return out


def horizon_weekly(
    roster: Sequence[str], add: str, drop: str | None, pts: Mapping[str, Mapping[int, float]], pos_of: Mapping[str, str],
    weeks: Sequence[int],
) -> list[tuple[int, float, bool]]:
    """Per week: (week, hindsight lineup points gained by (add, drop), whether the add improved that week's lineup)."""

    after = [p for p in roster if p != drop] + ([add] if add not in roster else [])
    out = []
    for w in weeks:
        wp = {p: pts.get(p, {}).get(w, 0.0) for p in set(roster) | {add}}
        base, _ = lineup_points(wp, roster, pos_of)
        new, st = lineup_points(wp, after, pos_of)
        out.append((w, new - base, bool(add in st and new > base)))  # he only 'started' when he actually improved that week
    return out


def horizon_gain(
    roster: Sequence[str], add: str, drop: str | None, pts: Mapping[str, Mapping[int, float]], pos_of: Mapping[str, str],
    weeks: Sequence[int],
) -> tuple[float, int]:
    """Hindsight lineup points gained by (add, drop) over ``weeks`` (roster otherwise held fixed) and weeks the add started."""

    per = horizon_weekly(roster, add, drop, pts, pos_of, weeks)
    return sum(g for _, g, _ in per), sum(1 for _, _, st in per if st)


# --- outcome scoring (the only place that reads weeks >= W) -------------------------------------------------------------------

HORIZON_WEEKS = {"upgrades": 3, "stashes": 4, "block": 3, "streamers": 1, "next_year": 3, "dynasty_upside": 3, "swap": 3}


def _mean(xs: Sequence[float]) -> float | None:
    xs = list(xs)
    return float(np.mean(xs)) if xs else None


def _bench_drop(roster: Sequence[str], proj: Mapping[str, float], pos_of: Mapping[str, str]) -> str | None:
    """The cut a manager would make on projections alone: the weakest player outside the projected lineup."""

    _, started = lineup_points({p: proj.get(p, 0.0) for p in roster}, roster, pos_of)
    bench = [p for p in roster if p not in started]
    return min(bench, key=lambda p: (proj.get(p, 0.0), p)) if bench else None


def score_items(
    items: Sequence[Mapping[str, Any]], snaps: Mapping[str, Any], hist: History, pos_of: Mapping[str, str], name_to_pid: Mapping[str, str],
    baseline_n: int = 10, trend_n: int = 3, bye_week=None,
) -> pd.DataFrame:
    """One outcome row per board item. Every number is a realised fantasy point total over the item's horizon weeks."""

    out: list[dict[str, Any]] = []
    cache: dict[tuple[int, int, int], dict[str, dict[int, float]]] = {}
    for r in items:
        if r.get("category") == "_board":
            continue
        season, week, cat = int(r["season"]), int(r["week"]), r["category"]
        key = f"{season}|{r['kind']}|{week}"
        snap = snaps.get(key)
        if not snap:
            continue
        last_played = hist.last_week(season)
        want = HORIZON_WEEKS[cat]
        weeks = [w for w in range(week, week + want) if w <= min(last_played, LAST_WEEK)]
        if len(weeks) < want:
            continue  # incomplete horizon: not scored
        ck = (season, week, want)
        if ck not in cache:
            cache[ck] = points_table(hist, season, week, week + want - 1)
        pts = cache[ck]
        total = lambda pid: sum(pts.get(pid, {}).get(w, 0.0) for w in weeks)  # noqa: E731
        add, pos = r["pid"], r["pos"]
        roster = snap["rosters"][r["roster"]]
        base_ids = [p for p in snap["base"].get(pos, []) if p != add][:baseline_n]
        trend_ids = [p for p in snap["trend"].get(pos, []) if p != add][:trend_n]
        row: dict[str, Any] = {k: r.get(k) for k in ("season", "kind", "week", "roster", "category", "pid", "name", "pos", "agree", "known", "board_score")}
        row.update({k: r.get(k) for k in (
            "missed", "games_played", "ppw", "bar", "week_gain", "week_proj", "vs_week_proj", "at_risk_ppw", "tier", "label", "trend",
            "stash_kind", "stash_for", "block_for", "snap_pct", "snap_delta", "direction", "volume", "next_year_gain", "fills_future_gap", "age", "value", "value_delta", "proj_ppg", "ppg",
            "is_best", "pick_kind", "priority", "hold",
        )})
        row["proj_lead"] = snap["proj"].get(r.get("stash_for")) if r.get("stash_for") else None
        row.update({"sig_" + k: v for k, v in (r.get("sig") or {}).items()})
        row["pts_add"] = total(add)
        row["pts_base"] = _mean(total(p) for p in base_ids)
        row["pts_trend"] = _mean(total(p) for p in trend_ids)
        row["beat_base"] = None if row["pts_base"] is None else row["pts_add"] > row["pts_base"]
        row["beat_trend"] = None if row["pts_trend"] is None else row["pts_add"] > row["pts_trend"]
        if cat == "block":
            opp = snap["rosters"].get(str(r.get("block_for")))
            if opp is None:
                continue
            cut = _bench_drop(opp, snap["proj"], pos_of)
            g, st = horizon_gain(opp, add, cut, pts, pos_of, weeks)
            row.update({"gain": g, "started": st > 0, "hit": g > 0})
            gb = [horizon_gain(opp, p, cut, pts, pos_of, weeks)[0] for p in base_ids]
            row["gain_base"] = _mean(gb)
        elif cat == "streamers":
            vs = name_to_pid.get(r.get("vs_name") or "")
            vs_pts = pts.get(vs, {}).get(week, 0.0) if vs else None
            row["pts_drop"] = vs_pts
            row["hit"] = None if vs_pts is None else row["pts_add"] > vs_pts
            row["gain"] = None if vs_pts is None else row["pts_add"] - vs_pts
            row["gain_base"] = None if row["pts_base"] is None or vs_pts is None else row["pts_base"] - vs_pts
        else:
            if cat in ("next_year", "dynasty_upside"):
                # The outcome of a future pick is next season's points per game, and needs no cut to be read.
                ny = None
                if season + 1 in (2025, 2026) and hist.last_week(season + 1) >= 6:
                    L = hist.last_week(season + 1)
                    nxt = points_table(hist, season + 1, 1, L)
                    s_add = sum(nxt.get(add, {}).values()) / L
                    s_base = _mean(sum(nxt.get(p, {}).values()) / L for p in base_ids)
                    ny = (s_add, s_base)
                row["ny_add"], row["ny_base"] = (ny if ny else (None, None))
            drop = r.get("swap_out") if cat == "swap" and r.get("swap_out") else r.get("drop")
            if not drop:
                # A pick the board holds (no legal cut) is still an item with a season outcome; a lineup outcome needs a cut.
                if cat in ("next_year", "dynasty_upside"):
                    out.append(row)
                continue
            row["pts_drop"] = total(drop)
            row["beat_drop"] = row["pts_add"] > row["pts_drop"]
            g, st = horizon_gain(roster, add, drop, pts, pos_of, weeks)
            row.update({"gain": g, "started": st > 0, "hit": g > 0})
            gb = [horizon_gain(roster, p, drop, pts, pos_of, weeks) for p in base_ids]
            row["gain_base"] = _mean(x[0] for x in gb)
            row["base_started"] = _mean(float(x[1] > 0) for x in gb)
            if cat == "stashes" and r.get("stash_for"):
                lead = r["stash_for"]
                bye = bye_week(season, lead) if bye_week else None
                out_weeks = [w for w in weeks if w != bye and w not in pts.get(lead, {})]
                row["lead_out"] = bool(out_weeks)
                if out_weeks:
                    per = {w: (g, st) for w, g, st in horizon_weekly(roster, add, drop, pts, pos_of, weeks)}
                    row["started_when_lead_out"] = any(per[w][1] for w in out_weeks)
                    row["pts_when_lead_out"] = sum(pts.get(add, {}).get(w, 0.0) for w in out_weeks) / len(out_weeks)
        out.append(row)
    return pd.DataFrame(out)
