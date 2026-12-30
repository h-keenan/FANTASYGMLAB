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

export type SampleTab = "dashboard" | "roster" | "game_plan" | "trade";
export const SAMPLE_TABS: { value: SampleTab; label: string; glyph: TabIconName }[] = [
  { value: "dashboard", label: "Today", glyph: "dashboard" },
  { value: "roster", label: "Roster", glyph: "roster" },
  { value: "game_plan", label: "Top moves", glyph: "today" },
  { value: "trade", label: "Trade", glyph: "trades" },
];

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
    status: "Set",
    tone: "positive",
    headline: "Your sample lineup looks ready",
    why: "Sample reasoning: all eight starters are healthy and none is on a bye.",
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
// Sample Today, the bento model (matchup hero + the six tiles). Fictional
// inputs only; lib/sampleDashboard.ts feeds them through the REAL
// buildTodayOverview / buildTeamStatusMatchup, so the demo exercises the same
// presentation as a connected league. Players come from SAMPLE_ROSTER ids.
// ---------------------------------------------------------------------------

export const SAMPLE_TODAY = {
  opponent: { name: "Example Eagles", record: "3-3" },
  winPercent: 62,
  myProjected: 118.4,
  opponentProjected: 109.7,
  /** Sample starters (SAMPLE_ROSTER ids), drawn as the lineup face stack. */
  starterIds: ["s1", "s2", "s4", "s5", "s7", "s3"],
  move: { startId: "s5", sitId: "s6", gain: 4.2 },
  standing: { place: "3rd of 12", odds: "78%", projectedRecord: "10-4" },
  waiver: {
    add: { id: "w1", name: "Pat Handcuffer", position: "RB", team: "SMP" },
    dropId: "s6",
    bid: "Bid $3\u2013$6",
    reason: "Sample: Riley Demoway's backup",
  },
  trade: { gain: 14 },
  news: { title: "Snap share climbing (sample)", playerId: "s5", publishedAgoSeconds: 7200 },
  bye: { week: SAMPLE_DASHBOARD_WEEK + 1, playerId: "s7", slot: "TE" },
} as const;

/**
 * The sample Today's game day: made-up teams (never a real NFL team, so the strip draws no crest) and the lineup rows the live
 * matchup read would send. Two games are on: Harbor at Ridge is live, Summit at Canyon kicks off later. Points are what the
 * live lineup would show; the sample totals (live 57.7 vs 49.0) are the sum of these rows.
 */
export const SAMPLE_DAY = {
  live: { mine: 57.7, opponent: 49.0 },
  games: [
    { key: "HBR-RDG", away: { code: "HBR", score: 24 }, home: { code: "RDG", score: 17 }, status: "Q4 2:11", state: "live" },
    { key: "CNY-SMT", away: { code: "SMT", score: null }, home: { code: "CNY", score: null }, status: "4:25 PM", state: "upcoming" },
  ],
  lineup: [
    { id: "s1", slot: "QB", team: "HBR", game: "vs RDG, Q4 2:11", value: "21.8", kind: "points" },
    { id: "s2", slot: "RB", team: "HBR", game: "vs RDG, Q4 2:11", value: "16.1", kind: "points" },
    { id: "s4", slot: "WR", team: "RDG", game: "at HBR, Q4 2:11", value: "12.4", kind: "points" },
    { id: "s5", slot: "WR", team: "RDG", game: "at HBR, Q4 2:11", value: "7.4", kind: "points" },
    { id: "s7", slot: "TE", team: "SMT", game: "at CNY, 4:25 PM", value: "9.2", kind: "projected" },
    { id: "s3", slot: "FLEX", team: "CNY", game: "vs SMT, 4:25 PM", value: "8.8", kind: "projected" },
  ],
} as const;

/** The sample lead story sits on a made-up team colour (Harbor), so the team-colour look shows without a real team or photo. */
export const SAMPLE_BLOCK_COLOR = "#0a4a8f";
