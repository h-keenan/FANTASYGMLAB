// Card data shaped exactly like modules/wrapped_real_recap.py sends it (shared by the tests and the picture fixtures).
import type { WrappedCard, WrappedDeck, WrappedPlayer } from "./wrapped";

export const player = (id: string, name: string, pos: string, team: string): WrappedPlayer => ({ id, headshot_id: /^\d+$/.test(id) ? id : null, name, pos, team });

export const GIBBS = player("9221", "Jahmyr Gibbs", "RB", "DET");
export const ADAMS = player("2133", "Davante Adams", "WR", "LAR");
export const IRVING = player("11584", "Bucky Irving", "RB", "TB");
export const MCCONKEY = player("11635", "Ladd McConkey", "WR", "LAC");
export const BOWERS = player("11604", "Brock Bowers", "TE", "LV");
export const CHASE = player("7564", "Ja'Marr Chase", "WR", "CIN");
export const NACUA = player("9493", "Puka Nacua", "WR", "LAR");
export const LONDON = player("8112", "Drake London", "WR", "ATL");
export const DANIELS = player("11566", "Jayden Daniels", "QB", "WAS");

const card = (id: string, eyebrow: string, title: string, sub: string | null, data: Record<string, unknown> | null): WrappedCard => ({ id, eyebrow, title, sub, pro: false, locked: false, data });

export const tradesCard = (over: Record<string, unknown> = {}, best: Record<string, unknown> | null | undefined = undefined): WrappedCard =>
  card("trades", "TRADES", "Your best trade", "Points so far", {
    count: 4,
    measured: 4,
    gained: 3,
    points_only: true,
    complete: true,
    best: best === undefined ? { week: 6, net: 61.4, got: [GIBBS], gave: [ADAMS], got_picks: [], gave_picks: [{ season: "2027", round: 1, label: "2027 round 1 pick" }], future_assets: false, weeks_started: 8, got_pts: 140.2, gave_pts: 78.8, reason: "x" } : best,
    ...over,
  });

export const waiverCard = (over: Record<string, unknown> = {}): WrappedCard =>
  card("waiver", "WAIVER WIRE", "Your best pickups", "Points so far in your starting lineup", {
    pickups: [
      { player: IRVING, week: 3, pts: 128.2, net: 128.2, starts: 9, bid: 14, dropped: null },
      { player: MCCONKEY, week: 5, pts: 104.9, net: 104.9, starts: 8, dropped: null },
      { player: BOWERS, week: 9, pts: 79.5, net: 79.5, starts: 5, bid: 22, dropped: null },
    ],
    pickup_count: 6,
    total_pts: 312.6,
    rank: 2,
    teams: 12,
    faab: { spent: 36, budget: 100 },
    got_away: { player: player("6797", "Bryce Thomas", "WR", "SEA"), week_dropped: 2, pts: 141, starts: 7 },
    ...over,
  });

export const draftCard = (over: Record<string, unknown> = {}): WrappedCard =>
  card("draft", "DRAFT", "Your best draft pick", "2026 draft", {
    kind: "full",
    type: "snake",
    season: "2026",
    teams: 12,
    best: { player: DANIELS, position: "QB", taken_rank: 6, finish: 2, pts: 401.2, grade: "A", score: 0.5, overall: 76, round: 6, pick: 4, label: "6.04" },
    others: [
      { player: CHASE, position: "WR", taken_rank: 1, finish: 1, pts: 330.1, grade: "A", score: 0.5, overall: 4, round: 1, pick: 4, label: "1.04" },
      { player: NACUA, position: "WR", taken_rank: 7, finish: 4, pts: 290.4, grade: "A", score: 0.43, overall: 19, round: 2, pick: 7, label: "2.07" },
      { player: LONDON, position: "WR", taken_rank: 15, finish: 19, pts: 150.3, grade: "C", score: -0.27, overall: 39, round: 3, pick: 3, label: "3.04" },
    ],
    graded: 9,
    kept: 0,
    picks_total: 14,
    points_so_far: false,
    ...over,
  });

export const personaCard = (over: Record<string, unknown> = {}): WrappedCard =>
  card("persona", "YOUR MANAGER TYPE", "Who you were this season", null, {
    key: "deal_maker",
    name: "The Deal Maker",
    glyph: "swap",
    runner_up: "The Waiver Hawk",
    lines: ["4 trades, the league average was 1.6"],
    axes: { trades: 0.95, waivers: 0.8, lineups: 0.9, keeps: 0.3 },
    axes_missing: [],
    facts: [
      { axis: "trades", mine: 4, league_avg: 1.6, text: "4 trades, the league average was 1.6" },
      { axis: "lineups", mine: 0.91, league_avg: 0.84, text: "Lineups at 91% of the best you could have set" },
      { axis: "keeps", mine: 5, of: 14, league_avg: 0.6, text: "Still have 5 of the 14 players you drafted" },
    ],
    risk_axis: null,
    axes_note: "Four axes.",
    rule: "r",
    teams: 12,
    complete: true,
    ...over,
  });

export const realBase: WrappedCard[] = [
  card("intro", "2026", "Your season", null, { record: "10-4", outcome: "Rank 2 of 12", rank: 2, teams: 12, points_for: 1684.3, weeks: 14 }),
  card("mvp", "MVP", "Your MVP", null, { player: GIBBS, pts: 287.4, over_proj: null, ppg: 20.5, best: { week: null, pts: 41.2 }, share: 17 }),
  card("luck", "LUCK", "Luck", null, { actual_wins: 10, expected_wins: 11.4, diff: -1.4, games: 14 }),
];

export const recapDeck = (cards: WrappedCard[], extra: Partial<WrappedDeck> = {}): WrappedDeck => ({ kind: "real", partial: false, season_label: "2026 season", team_name: "Gridiron Ghosts", cards, ...extra });
