/**
 * Static SAMPLE league shown to users with no league connected yet
 * (route /sample-league; mobile twin: mobile/src/lib/sampleLeague.ts, kept
 * identical in content -- sampleLeague.test.ts enforces it).
 *
 * Hard rules: everything here is fictional and always presented with a
 * "Sample league" label. No real user, league or roster data, no network
 * calls, no writes, no analytics (the route is on the analytics deny-list).
 * Names are deliberately obvious placeholders, not real NFL players.
 */

import { formatMoneyRange } from "./money.ts";
import type { TabIconName } from "./tabIcons";

export const SAMPLE_ROUTE = "/sample-league";
export const SAMPLE_LEAGUE_NAME = "Sample Dynasty League";
export const SAMPLE_TEAM_NAME = "Demo Squad";
export const SAMPLE_BANNER_TITLE = "Sample league";
export const SAMPLE_BANNER_BODY = "Made-up data";
export const SAMPLE_CONNECT_TITLE = "Connect your league to see yours";
export const SAMPLE_CONNECT_BODY = "Real rosters, real values and verdicts that weigh your needs. Sleeper import takes about a minute.";
export const SAMPLE_CTA_LABEL = "Connect your league";
/** Where the CTA goes: the existing Add-a-league flow. */
export const SAMPLE_CONNECT_ROUTE = "/connect-league";
export const SAMPLE_ENTRY_LABEL = "Explore a sample league first";
/** Prominent button label on the landing page and the connect step / error states. */
export const SAMPLE_TRY_LABEL = "Try a sample league";
/** The one-line promise above the sign-in form (app LoginScreen), so a first-time visitor sees the value before an account wall. */
export const AUTH_PROMISE_LINE = "Fantasy football advice for your exact roster.";

/**
 * The sample's views. The values are stable ids (saved tabs and deep links use them): the four first ones predate Matchup and
 * Waivers, so "game_plan" still names the Top moves view. Roster, Waivers, Matchup follow the order of the real Team pages
 * (lib/pageFamilies.ts "team"), then the two advice views.
 */
export type SampleTab = "dashboard" | "roster" | "waivers" | "matchup" | "game_plan" | "trade";
export const SAMPLE_TABS: { value: SampleTab; label: string; glyph: TabIconName }[] = [
  { value: "dashboard", label: "Today", glyph: "home" },
  { value: "roster", label: "Roster", glyph: "roster" },
  { value: "waivers", label: "Waivers", glyph: "addDrop" },
  { value: "matchup", label: "Matchup", glyph: "scores" },
  { value: "game_plan", label: "Top moves", glyph: "today" },
  { value: "trade", label: "Trade", glyph: "trades" },
];

/** A saved or linked tab value from before Matchup and Waivers (or any unknown text) resolves to a tab that exists. */
export function sampleTabFrom(value: string | null | undefined): SampleTab {
  return SAMPLE_TABS.find((t) => t.value === value)?.value ?? "dashboard";
}

export interface SamplePlayer {
  id: string;
  name: string;
  position: "QB" | "RB" | "WR" | "TE";
  age: number;
  /** Illustrative 0-100 dynasty score, not a real valuation. */
  value: number;
  note: string;
}

export const SAMPLE_ROSTER: SamplePlayer[] = [
  { id: "s1", name: "Alex Sampleton", position: "QB", age: 24, value: 88, note: "Young franchise QB, long window" },
  { id: "s2", name: "Riley Demoway", position: "RB", age: 23, value: 82, note: "Workhorse role, rising" },
  { id: "s3", name: "Casey Placeholder", position: "RB", age: 29, value: 54, note: "Aging, value falling" },
  { id: "s4", name: "Jordan Mockford", position: "WR", age: 25, value: 79, note: "Target leader on his team" },
  { id: "s5", name: "Taylor Exampleton", position: "WR", age: 22, value: 71, note: "Breakout candidate" },
  { id: "s6", name: "Morgan Testwell", position: "WR", age: 31, value: 38, note: "Sell window closing" },
  { id: "s7", name: "Drew Fakerson", position: "TE", age: 26, value: 66, note: "Top-8 tight end" },
  { id: "s8", name: "Sam Dummings", position: "QB", age: 33, value: 41, note: "Veteran backup" },
];

export interface SampleGamePlanItem {
  kicker: string;
  /** The roster player (SAMPLE_ROSTER id) this move is about; it drives the avatar row in the shared StatusHeader. */
  playerId: string;
  headline: string;
  reason: string;
  cta: "roster" | "trade";
  /** The Dashboard card this move becomes (the Dashboard tab is derived from this one list, so the two tabs never disagree). */
  category: "top_priority" | "watch" | "waiver_opportunity";
}

export const SAMPLE_GAME_PLAN: SampleGamePlanItem[] = [
  {
    kicker: "Top priority",
    playerId: "s3",
    headline: "Sell Casey Placeholder before his value drops further",
    reason:
      "Sample reasoning: he is 29 with a falling role, and contenders still pay for him. Weighing age, your RB depth and how many teams need a back.",
    cta: "trade",
    category: "top_priority",
  },
  {
    kicker: "Watch",
    playerId: "s5",
    headline: "Taylor Exampleton is trending up",
    reason: "Sample reasoning: snap share is climbing. Hold unless an offer clears his current value.",
    cta: "roster",
    category: "watch",
  },
  {
    kicker: "Watch",
    playerId: "s6",
    headline: "Morgan Testwell is losing usage",
    reason: "Sample reasoning: usage down 31% (sample figure) over three weeks; his sell window is closing.",
    cta: "roster",
    category: "watch",
  },
  {
    kicker: "Waiver opportunity",
    playerId: "s2",
    headline: "Add a handcuff for Riley Demoway",
    reason: "Sample reasoning: your RB1 carries most of the workload and the backup is unrostered.",
    cta: "roster",
    category: "waiver_opportunity",
  },
];

export interface SampleTrade {
  partner: string;
  give: SamplePlayer[];
  get: SamplePlayer[];
}

export const SAMPLE_TRADE: SampleTrade = {
  partner: "Team Placeholder",
  give: [SAMPLE_ROSTER[2], SAMPLE_ROSTER[5]],
  get: [{ id: "p1", name: "Quinn Stubbs", position: "WR", age: 24, value: 90, note: "Partner's depth WR" }],
};

export type SampleVerdictTone = "success" | "warning" | "danger";
export interface SampleVerdict {
  label: string;
  tone: SampleVerdictTone;
  giveTotal: number;
  getTotal: number;
  gap: number;
}

/** Sample trade verdict: compares summed illustrative values. */
export function sampleTradeVerdict(trade: SampleTrade): SampleVerdict {
  const giveTotal = trade.give.reduce((sum, p) => sum + p.value, 0);
  const getTotal = trade.get.reduce((sum, p) => sum + p.value, 0);
  const gap = getTotal - giveTotal;
  if (gap >= 5) return { label: "Favors you", tone: "success", giveTotal, getTotal, gap };
  if (gap <= -5) return { label: "Favors them", tone: "danger", giveTotal, getTotal, gap };
  return { label: "Fair", tone: "warning", giveTotal, getTotal, gap };
}

// ---------------------------------------------------------------------------
// Sample Today: fictional inputs for the REAL Dashboard modules (Today
// hero, rank strip, Alerts, League Activity, Team Snapshot). Each
// platform maps these to its own API shapes (lib/sampleDashboard.ts on web and
// mobile); nothing here is fetched or stored. Player ids are left empty on
// purpose so no avatar or player lookup is ever made.
// ---------------------------------------------------------------------------

export const SAMPLE_DASHBOARD_WEEK = 6;
export const SAMPLE_DASHBOARD_NOTE = "Sample Today: every card and number is made up.";
export const SAMPLE_BLOCKED_MESSAGE = "Connect your league to use this.";

export interface SampleThisWeekRow {
  key: "lineup" | "waiver" | "trade";
  status: string;
  tone: "positive" | "risk" | "waiver" | "trade" | "neutral";
  headline: string;
  why: string;
  cta_label: string;
  route: "matchup" | "waivers" | "trade_hub";
}

export const SAMPLE_THIS_WEEK_ROWS: SampleThisWeekRow[] = [
  {
    key: "lineup",
    status: "One swap",
    tone: "positive",
    headline: "One sample swap helps your lineup",
    why: "Sample reasoning: Morgan Testwell is Questionable and Taylor Exampleton projects 4.2 points higher.",
    cta_label: "Review lineup",
    route: "matchup",
  },
  {
    key: "waiver",
    status: "Add",
    tone: "waiver",
    headline: "A sample handcuff is available",
    why: "Sample reasoning: Riley Demoway carries most of the RB workload and his backup is unrostered.",
    cta_label: "Open waivers",
    route: "waivers",
  },
];

export interface SampleDashboardItem {
  category: "top_priority" | "watch" | "waiver_opportunity";
  headline: string;
  reason: string;
  destination: "trade_hub" | "waivers" | "my_team";
  tier_label: string;
}

const DASHBOARD_DESTINATION: Record<SampleGamePlanItem["category"], SampleDashboardItem["destination"]> = {
  top_priority: "trade_hub",
  watch: "my_team",
  waiver_opportunity: "waivers",
};

/** The Dashboard's cards are the Game Plan's moves, same order and wording, so the two sample tabs always agree. */
export const SAMPLE_DASHBOARD_ITEMS: SampleDashboardItem[] = SAMPLE_GAME_PLAN.map((item) => ({
  category: item.category,
  headline: item.headline,
  reason: item.reason,
  destination: DASHBOARD_DESTINATION[item.category],
  tier_label: item.category === "top_priority" ? "Priority" : "",
}));

export const SAMPLE_SNAPSHOT = {
  wins: 4,
  losses: 2,
  powerRank: 3,
  franchiseRank: 2,
  averageAge: 25.8,
  starterRank: 4,
  benchRank: 7,
  injuredStarters: 0,
};

export interface SamplePulseTeam {
  team_name: string;
  transaction_activity_count: number;
  current_streak: number;
}

export const SAMPLE_PULSE_TEAMS: SamplePulseTeam[] = [
  { team_name: "Team Placeholder", transaction_activity_count: 14, current_streak: 1 },
  { team_name: "Mock Mavericks", transaction_activity_count: 6, current_streak: 4 },
  { team_name: "Example Eagles", transaction_activity_count: 3, current_streak: -3 },
  { team_name: SAMPLE_TEAM_NAME, transaction_activity_count: 5, current_streak: 2 },
];

// ---------------------------------------------------------------------------
// Sample Matchup: the week's head-to-head with Example Eagles. ONE source for
// every view of it (Today's matchup hero and lineup list, the Matchup tab),
// so the numbers cannot drift: the team totals are sums of the starters'
// numbers (points once his game is on, else his projection, like the real
// lineup comparison), and the suggested swap is the difference between the
// two players. lib/sampleMatchup.ts maps this onto the real API shapes.
// Teams are made up (never a real NFL team); names are placeholders.
// ---------------------------------------------------------------------------

export type SampleSlot = "QB" | "RB" | "WR" | "TE" | "FLEX";

export interface SampleMatchupPlayer {
  id: string;
  name: string;
  position: SamplePlayer["position"];
  slot: SampleSlot;
  /** A made-up team code from SAMPLE_GAMES. */
  team: string;
  /** Fantasy points so far; null while his game has not kicked off. */
  points: number | null;
  /** The week's projection for the whole game. */
  projection: number;
  /** Only ever "Questionable" here (yellow, never red). */
  injury: "Questionable" | null;
}

/** The two made-up games of this Sunday: what a player's row says about his game, and whether it is on now. */
export const SAMPLE_GAMES: Record<string, { text: string; live: boolean }> = {
  HBR: { text: "vs RDG, Q4 2:11", live: true },
  RDG: { text: "at HBR, Q4 2:11", live: true },
  SMT: { text: "at CNY, 4:25 PM", live: false },
  CNY: { text: "vs SMT, 4:25 PM", live: false },
};

export const SAMPLE_OPPONENT_NAME = "Example Eagles";

/** Your lineup as set (roster ids). The FLEX and WR2 slots are where the swap is. */
export const SAMPLE_MY_LINEUP: SampleMatchupPlayer[] = [
  { id: "s1", name: "Alex Sampleton", position: "QB", slot: "QB", team: "HBR", points: 21.8, projection: 23.1, injury: null },
  { id: "s2", name: "Riley Demoway", position: "RB", slot: "RB", team: "HBR", points: 16.1, projection: 17.4, injury: null },
  { id: "s4", name: "Jordan Mockford", position: "WR", slot: "WR", team: "RDG", points: 12.4, projection: 13.9, injury: null },
  { id: "s6", name: "Morgan Testwell", position: "WR", slot: "WR", team: "SMT", points: null, projection: 7.4, injury: "Questionable" },
  { id: "s7", name: "Drew Fakerson", position: "TE", slot: "TE", team: "RDG", points: 7.4, projection: 8.6, injury: null },
  { id: "s3", name: "Casey Placeholder", position: "RB", slot: "FLEX", team: "CNY", points: null, projection: 8.8, injury: null },
];

/** The bench player the best swap starts (his game is not on yet, so the swap is still open). */
export const SAMPLE_BENCH_MOVER: SampleMatchupPlayer = { id: "s5", name: "Taylor Exampleton", position: "WR", slot: "WR", team: "SMT", points: null, projection: 11.6, injury: null };

/** The other side. Made-up managers' players, made-up names. */
export const SAMPLE_OPPONENT_LINEUP: SampleMatchupPlayer[] = [
  { id: "o1", name: "Devon Counterly", position: "QB", slot: "QB", team: "RDG", points: 19.4, projection: 21.0, injury: null },
  { id: "o2", name: "Jesse Rivalson", position: "RB", slot: "RB", team: "HBR", points: 14.3, projection: 15.8, injury: null },
  { id: "o3", name: "Parker Opposby", position: "WR", slot: "WR", team: "RDG", points: 15.3, projection: 16.5, injury: null },
  { id: "o4", name: "Marlow Vantage", position: "WR", slot: "WR", team: "SMT", points: null, projection: 8.3, injury: null },
  { id: "o5", name: "Nico Counterpart", position: "TE", slot: "TE", team: "CNY", points: null, projection: 5.9, injury: null },
  { id: "o6", name: "Ellis Challenger", position: "RB", slot: "FLEX", team: "SMT", points: null, projection: 7.7, injury: null },
];

const oneDecimal = (n: number) => Math.round(n * 10) / 10;

/** What a lineup row counts for: his points once his game is on, else his projection (the real lineup comparison's rule). */
export function sampleRowNumber(player: SampleMatchupPlayer): number {
  return player.points ?? player.projection;
}

/** Team total: the sum of the numbers in the rows, to one decimal. */
export function sampleLineupTotal(lineup: readonly SampleMatchupPlayer[]): number {
  return oneDecimal(lineup.reduce((sum, p) => sum + sampleRowNumber(p), 0));
}

/** Points scored so far: only rows whose game is on. */
export function sampleLivePoints(lineup: readonly SampleMatchupPlayer[]): number {
  return oneDecimal(lineup.reduce((sum, p) => sum + (p.points ?? 0), 0));
}

/** The best swap: start the bench player over the WR2 (Morgan). The gain is the difference between their projections. */
export const SAMPLE_SWAP = { startId: "s5", sitId: "s6", slot: "WR" } as const;

export function sampleSwapGain(): number {
  const sit = SAMPLE_MY_LINEUP.find((p) => p.id === SAMPLE_SWAP.sitId) as SampleMatchupPlayer;
  return oneDecimal(SAMPLE_BENCH_MOVER.projection - sit.projection);
}

/** Your lineup with the swap made (the "Suggested" lineup). */
export function sampleSuggestedLineup(): SampleMatchupPlayer[] {
  return SAMPLE_MY_LINEUP.map((p) => (p.id === SAMPLE_SWAP.sitId ? { ...SAMPLE_BENCH_MOVER, slot: p.slot } : p));
}

export const SAMPLE_MATCHUP = {
  week: SAMPLE_DASHBOARD_WEEK,
  opponent: { name: SAMPLE_OPPONENT_NAME, wins: 3, losses: 3 },
  winPercent: 62,
  myTotal: sampleLineupTotal(SAMPLE_MY_LINEUP),
  opponentTotal: sampleLineupTotal(SAMPLE_OPPONENT_LINEUP),
  myLive: sampleLivePoints(SAMPLE_MY_LINEUP),
  opponentLive: sampleLivePoints(SAMPLE_OPPONENT_LINEUP),
} as const;

// ---------------------------------------------------------------------------
// Sample Waivers: made-up free agents for THIS roster. Every cut is on
// SAMPLE_ROSTER and no free agent is (the tests check it). Sam Dummings is the
// one true cut: the others are starters, in the sample trade, or the RB1.
// ---------------------------------------------------------------------------

export interface SampleWaiverAdd {
  id: string;
  name: string;
  position: SamplePlayer["position"];
  /** A made-up team code (SAMPLE_GAMES). */
  team: string;
  age: number;
  /** The 0-100 rating ring on the row. */
  rating: number;
  tag: "Add" | "Stash";
  /** Suggested FAAB bid range, whole dollars. */
  bidLow: number;
  bidHigh: number;
  /** The roster player (SAMPLE_ROSTER id) to cut for him. */
  dropId: string;
  /** The roster player he backs up or covers for, when there is one. */
  coversId: string | null;
  opportunity: string;
  /** Why he helps THIS roster, in a sentence or two. */
  reason: string;
}

export const SAMPLE_WAIVER_ADDS: SampleWaiverAdd[] = [
  {
    id: "w1",
    name: "Pat Handcuffer",
    position: "RB",
    team: "HBR",
    age: 24,
    rating: 49,
    tag: "Add",
    bidLow: 3,
    bidHigh: 6,
    dropId: "s8",
    coversId: "s2",
    opportunity: "Handcuff value",
    reason: "Riley Demoway carries most of the RB workload and his backup is unrostered. Pat is that backup, and your RB depth gets thin if you sell Casey Placeholder.",
  },
  {
    id: "w2",
    name: "Reese Wirewell",
    position: "WR",
    team: "RDG",
    age: 25,
    rating: 52,
    tag: "Add",
    bidLow: 2,
    bidHigh: 4,
    dropId: "s8",
    coversId: "s6",
    opportunity: "Depth with upside",
    reason: "Your WR3 is Morgan Testwell, who is Questionable and losing usage. Reese is the best wide receiver on the wire and costs a small bid.",
  },
  {
    id: "w3",
    name: "Lee Coverwell",
    position: "TE",
    team: "CNY",
    age: 27,
    rating: 46,
    tag: "Stash",
    bidLow: 1,
    bidHigh: 2,
    dropId: "s8",
    coversId: "s7",
    opportunity: "Bye cover",
    reason: "Drew Fakerson is on a bye in week 7 and you have no other tight end. Lee covers the week for the minimum.",
  },
];

export const SAMPLE_WAIVER_STATS = { available: 41, faabRemaining: 87, faabInitial: 100, neededPositions: ["RB"] } as const;

// ---------------------------------------------------------------------------
// Sample Today, the bento model (matchup hero + the six tiles). Fictional
// inputs only; lib/sampleDashboard.ts feeds them through the REAL
// buildTodayOverview / buildTeamStatusMatchup, so the demo exercises the same
// presentation as a connected league. Players come from SAMPLE_ROSTER ids.
// ---------------------------------------------------------------------------

export const SAMPLE_TODAY = {
  opponent: { name: SAMPLE_OPPONENT_NAME, record: "3-3" },
  winPercent: SAMPLE_MATCHUP.winPercent,
  myProjected: SAMPLE_MATCHUP.myTotal,
  opponentProjected: SAMPLE_MATCHUP.opponentTotal,
  /** Sample starters (SAMPLE_ROSTER ids), drawn as the lineup face stack. */
  starterIds: SAMPLE_MY_LINEUP.map((p) => p.id),
  move: { startId: SAMPLE_SWAP.startId, sitId: SAMPLE_SWAP.sitId, gain: sampleSwapGain() },
  standing: { place: "3rd of 12", odds: "78%", projectedRecord: "10-4" },
  waiver: {
    add: { id: SAMPLE_WAIVER_ADDS[0].id, name: SAMPLE_WAIVER_ADDS[0].name, position: SAMPLE_WAIVER_ADDS[0].position, team: SAMPLE_WAIVER_ADDS[0].team },
    dropId: SAMPLE_WAIVER_ADDS[0].dropId,
    bid: `Bid ${formatMoneyRange(SAMPLE_WAIVER_ADDS[0].bidLow, SAMPLE_WAIVER_ADDS[0].bidHigh)}`,
    reason: "Sample: Riley Demoway's backup",
  },
  trade: { gain: 14 },
  news: { title: "Snap share climbing (sample)", playerId: "s5", publishedAgoSeconds: 7200 },
  bye: { week: SAMPLE_DASHBOARD_WEEK + 1, playerId: "s7", slot: "TE" },
} as const;

/**
 * The sample Today's game day: made-up teams (never a real NFL team, so the strip draws no crest) and the lineup rows the live
 * matchup read would send. Two games are on: Harbor at Ridge is live, Summit at Canyon kicks off later. Points are what the
 * live lineup would show; the live totals are the sums of these rows (SAMPLE_MATCHUP).
 */
export const SAMPLE_DAY = {
  live: { mine: SAMPLE_MATCHUP.myLive, opponent: SAMPLE_MATCHUP.opponentLive },
  games: [
    { key: "HBR-RDG", away: { code: "HBR", score: 24 }, home: { code: "RDG", score: 17 }, status: "Q4 2:11", state: "live" },
    { key: "CNY-SMT", away: { code: "SMT", score: null }, home: { code: "CNY", score: null }, status: "4:25 PM", state: "upcoming" },
  ],
  lineup: SAMPLE_MY_LINEUP.map((p) => ({
    id: p.id,
    slot: p.slot,
    team: p.team,
    game: SAMPLE_GAMES[p.team].text,
    value: sampleRowNumber(p).toFixed(1),
    kind: p.points != null ? ("points" as const) : ("projected" as const),
    injury: p.injury,
  })),
} as const;

/** The sample lead story sits on a made-up team colour (Harbor), so the team-colour look shows without a real team or photo. */
export const SAMPLE_BLOCK_COLOR = "#0a4a8f";
