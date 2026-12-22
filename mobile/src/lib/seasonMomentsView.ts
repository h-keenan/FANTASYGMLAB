// Season moments: the few times a season the app stops to say where the season stands (halfway, one week before the trade
// deadline, regular season done, playoffs start, season over). One definition for web and app (byte-identical lib twin,
// scripts/check_lib_twins.mjs). Pure and platform-free: the server hands over the real league calendar (weeks only, Sleeper
// gives no dates; modules/direction_checkin.py calendar_block) and the answers already given; everything here decides which
// moment is due, what it says and the key that remembers it. A missing fact is left out, never invented. Colour rule:
// positive is green, the deadline eyebrow is amber, nothing is red. Sentence case, middle dots, no em-dashes.
import { OPEN_HEADLINE } from "./gmPlanView.ts";
import { readPlayoffBracket, type PlayoffBracketStatus } from "./playoffBracket.ts";
import { tradeGainLabel, type TodayTradeIdea } from "./todayView.ts";
import { normalizeWrappedDeck, wrappedShortName } from "./wrapped.ts";

export type SeasonMomentKind = "halfway" | "deadline_card" | "regular_season_end" | "playoffs_start" | "season_over";

/** Splashes are overlays; the deadline card is an inline Today module. */
export type SeasonSplashKind = Exclude<SeasonMomentKind, "deadline_card">;

/** The id each moment is stored under (user_settings.settings.direction_checkin; halfway is the existing "midseason"). */
export const SEASON_MOMENT_SERVER_ID: Record<SeasonMomentKind, string> = {
  halfway: "midseason",
  deadline_card: "deadline_card",
  regular_season_end: "regular_season_end",
  playoffs_start: "playoffs_start",
  season_over: "season_over",
};

/** GET /v1/leagues/{id}/direction-checkin `calendar`: real league facts, weeks only. */
export interface SeasonCalendar {
  season: number | null;
  status: string;
  week: number | null;
  playoff_week_start: number | null;
  playoff_teams: number | null;
  /** The last week trades are allowed; null when the league has none (Sleeper's 99). */
  trade_deadline: number | null;
  /** True only in the weeks right after the fantasy season ends (a league that sat "complete" all offseason is false). */
  season_over_window_open: boolean;
  /** Stored moment keys ("2026:season_over") already answered or dismissed. */
  handled: string[];
  /** The asker's real playoff bracket status (lib/playoffBracket); absent or "unknown" when it could not be read. */
  bracket?: PlayoffBracketStatus;
}

const IN_SEASON = new Set(["in_season", "post_season"]);
const NO_DEADLINE_WEEK = 18;

function int(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

/** Defensive read of the response's calendar block; null when it is missing or has no season. */
export function seasonCalendar(raw: unknown): SeasonCalendar | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Record<string, unknown>;
  const season = int(c.season);
  if (season === null) return null;
  const deadline = int(c.trade_deadline);
  return {
    season,
    status: typeof c.status === "string" ? c.status.trim().toLowerCase() : "",
    week: int(c.week),
    playoff_week_start: int(c.playoff_week_start),
    playoff_teams: int(c.playoff_teams),
    trade_deadline: deadline !== null && deadline < NO_DEADLINE_WEEK ? deadline : null,
    season_over_window_open: c.season_over_window_open === true,
    handled: Array.isArray(c.handled) ? c.handled.filter((k): k is string => typeof k === "string") : [],
    bracket: readPlayoffBracket(c.playoff_bracket).status,
  };
}

/** "2026:season_over": always carries the season year, so last season's answer never silences this one. */
export function seasonMomentKey(season: number, kind: SeasonMomentKind): string {
  return `${season}:${SEASON_MOMENT_SERVER_ID[kind]}`;
}

function handled(cal: SeasonCalendar, kind: SeasonMomentKind): boolean {
  return cal.season === null || cal.handled.includes(seasonMomentKey(cal.season, kind));
}

/**
 * The week the regular season has just finished and the playoffs begin. The fantasy week rolls over once, so the last
 * regular-season week completing and the playoffs starting are the same instant: this is that week, and only that week.
 */
export function isPlayoffWeek(cal: SeasonCalendar): boolean {
  return IN_SEASON.has(cal.status) && cal.playoff_week_start !== null && cal.week === cal.playoff_week_start;
}

/** In the bracket (alive, bye) / out of it (eliminated, consolation) per the real bracket; null when unknown or the champion. */
function bracketField(cal: SeasonCalendar): boolean | null {
  if (cal.bracket === "alive" || cal.bracket === "bye") return true;
  if (cal.bracket === "eliminated" || cal.bracket === "consolation") return false;
  return null;
}

/** True when the standings are needed to decide the playoffs-start / regular-season-end splash (so a host fetches them only then). */
export function needsStandings(cal: SeasonCalendar): boolean {
  return isPlayoffWeek(cal) && !(handled(cal, "playoffs_start") && handled(cal, "regular_season_end"));
}

export interface SplashInput {
  calendar: SeasonCalendar;
  /** The server said to ask the midseason direction question (it already holds the once-per-season rule). */
  halfwayDue: boolean;
  /**
   * Whether the user's team is in the playoff field (a seed within playoff_teams). null = the standings did not load:
   * then neither playoff splash is shown (never guessed).
   */
  inPlayoffField: boolean | null;
}

/**
 * The ONE splash to show, or null. Several can be due at once; only the most recent moment wins:
 * season over > playoffs start > regular season end > halfway. Playoffs start is for a team in the field; a team outside it
 * gets the regular-season-complete recap instead (same week, so one splash either way).
 */
export function detectSeasonSplash(input: SplashInput): SeasonSplashKind | null {
  const { calendar: cal, halfwayDue } = input;
  // The league's real bracket outranks a seed guessed from the standings: out teams never get the playoffs-start splash.
  const fromBracket = bracketField(cal);
  const inPlayoffField = input.inPlayoffField !== null && fromBracket !== null ? fromBracket : input.inPlayoffField;
  if (cal.status === "complete" && cal.season_over_window_open && !handled(cal, "season_over")) return "season_over";
  if (isPlayoffWeek(cal) && inPlayoffField !== null) {
    if (inPlayoffField && !handled(cal, "playoffs_start")) return "playoffs_start";
    if (!inPlayoffField && !handled(cal, "regular_season_end")) return "regular_season_end";
  }
  if (halfwayDue) return "halfway";
  return null;
}

/** The inline Today card one week before the trade deadline: real deadline week only, never the "no deadline" sentinel. */
export function deadlineCardDue(cal: SeasonCalendar): boolean {
  if (!IN_SEASON.has(cal.status) || cal.trade_deadline === null || cal.week === null) return false;
  return cal.week === cal.trade_deadline - 1 && !handled(cal, "deadline_card");
}

// ----------------------------------------------------------------- halfway

export type StanceValue = "competing" | "balanced" | "rebuilding";

export interface StanceChoice {
  value: StanceValue;
  /** The GM Plan stance picker's own label (TEAM_STANCE_OPTIONS), word for word. */
  label: string;
  /** The GM Plan stance picker's own tagline. */
  tagline: string;
  /** What this changes in the plan: the GM Plan's real headline for this stance. */
  changes: string;
}

/** Same order, labels and taglines as the GM Plan's Team situation picker; the headline is the GM Plan hero's own copy. */
export const STANCE_CHOICES: readonly StanceChoice[] = [
  { value: "competing", label: "Competing", tagline: "Win now", changes: OPEN_HEADLINE.competing },
  { value: "balanced", label: "Balanced", tagline: "Both ways", changes: OPEN_HEADLINE.balanced },
  { value: "rebuilding", label: "Rebuilding", tagline: "Youth + picks", changes: OPEN_HEADLINE.rebuilding },
];

export function stanceChoice(value: string | null | undefined): StanceChoice | null {
  return STANCE_CHOICES.find((c) => c.value === value) ?? null;
}

export const SEASON_MOMENT_COPY = {
  notNow: "Not now",
  close: "Close",
  halfwayTitle: "How do you feel about your team?",
  halfwaySub: "Pick one. Your GM Plan changes right away.",
  halfwayPickFirst: "Pick one to see what changes.",
  changesLabel: "What this changes in your plan",
  halfwayPrimary: "Open my GM Plan",
  halfwayFoot: "You can change this any time in your GM Plan.",
  halfwaySaveError: "Could not save that. Try again.",
  deadlineEyebrow: "Trade deadline",
  deadlinePrimaryNone: "Open trade ideas",
  deadlineIdeasLabel: "Top trade ideas",
  deadlineDismiss: "Close trade deadline reminder",
  regularEndEyebrow: "Regular season complete",
  regularEndPrimary: "See the standings",
  playoffsPrimary: "Check my lineup",
  playoffsKickoffLabel: "Before kickoff",
  playoffsKickoff: "Check your lineup. Every start matters from here.",
  seasonOverPrimary: "See your season recap",
  seasonOverTitle: "Your season in short",
  seasonOverMvpLabel: "Your MVP",
} as const;

/** "Halfway · Week 7 of 14". regularSeasonEnd is the last regular-season week (playoff start minus one), or null when unknown. */
export function halfwayEyebrow(week: number | null, playoffWeekStart: number | null): string {
  if (week === null) return "Halfway";
  const end = playoffWeekStart !== null && playoffWeekStart > 1 ? playoffWeekStart - 1 : null;
  return end !== null && week <= end ? `Halfway · Week ${week} of ${end}` : `Halfway · Week ${week}`;
}

// ---------------------------------------------------------- deadline card

export interface DeadlineIdeaRow {
  /** Player the idea brings in (photo + "J. Surname"); null for a pick-only side. */
  playerId: string | null;
  name: string;
  position: string | null;
  team: string | null;
  tier: string | null;
  /** The idea's own one-line reason; empty when there is none (never invented). */
  sub: string;
  /** The idea's real trade-value gain ("+450", lib/todayView tradeGainLabel); null when it has no positive figure. */
  gain: string | null;
}

export interface DeadlineCardView {
  eyebrow: string;
  title: string;
  sub: string;
  ideas: DeadlineIdeaRow[];
  /** "See 3 trade ideas" with the real count; the generic label when no ideas are loaded. */
  primary: string;
}

export const DEADLINE_IDEA_ROWS = 2;

/** One row per real idea that brings a player in (photo, "J. Surname", the idea's own title, its real gain); pick-only ideas are skipped. */
export function deadlineIdeaRows(ideas: readonly (TodayTradeIdea | null | undefined)[]): DeadlineIdeaRow[] {
  const rows: DeadlineIdeaRow[] = [];
  for (const idea of ideas) {
    const lead = idea?.receive.find((a) => !a.isPick);
    if (!idea || !lead) continue;
    rows.push({ playerId: lead.id, name: wrappedShortName(lead.name), position: lead.position, team: lead.team, tier: lead.tier, sub: idea.title, gain: tradeGainLabel(idea) });
  }
  return rows;
}

/** Week-based copy only (Sleeper gives weeks, not dates). `ideas` are the real, already-built idea rows (may be empty). */
export function deadlineCardView(cal: SeasonCalendar, ideas: readonly DeadlineIdeaRow[], totalIdeas: number): DeadlineCardView | null {
  if (!deadlineCardDue(cal) || cal.trade_deadline === null || cal.week === null) return null;
  const left = cal.trade_deadline - cal.week;
  return {
    eyebrow: `${SEASON_MOMENT_COPY.deadlineEyebrow} · ${left} week left`,
    title: `Trades close after Week ${cal.trade_deadline}`,
    sub: `This is Week ${cal.week}. You have this week and next to make a deal.`,
    ideas: ideas.slice(0, DEADLINE_IDEA_ROWS),
    primary: totalIdeas > 0 ? `See ${totalIdeas} trade idea${totalIdeas === 1 ? "" : "s"}` : SEASON_MOMENT_COPY.deadlinePrimaryNone,
  };
}

// ------------------------------------------------------ standings splashes

export interface StandingTeam {
  rosterId: string;
  name: string;
  avatarId: string | null;
  wins: number | null;
  losses: number | null;
  ties: number | null;
  recordLabel: string | null;
  pointsFor: number | null;
  /** Standings place, 1 = best; null until the league has standings. */
  standingRank: number | null;
}

export interface StandingsFacts {
  teams: readonly StandingTeam[];
  myRosterId: string | null;
  /** The league's opponent this week (rosterId), or null (a bye, or not known). */
  opponentRosterId: string | null;
  playoffTeams: number | null;
}

export interface SplashTile {
  value: string;
  label: string;
  tone?: "positive";
}

export interface SplashTeamRow {
  rosterId: string;
  name: string;
  avatarId: string | null;
  sub: string;
  tag: string;
  tagTone: "accent" | "neutral";
}

export interface SplashPlayer {
  playerId: string | null;
  name: string;
  position: string | null;
  team: string | null;
}

export interface SplashView {
  kind: SeasonSplashKind;
  eyebrow: string;
  title: string;
  sub: string;
  tiles: SplashTile[];
  teams: SplashTeamRow[];
  player: SplashPlayer | null;
  noteLabel: string | null;
  note: string | null;
  primary: string;
  foot: string | null;
}

export function ordinal(n: number): string {
  const v = n % 100;
  const s = v >= 11 && v <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${s}`;
}

function recordOf(t: StandingTeam): string | null {
  if (t.recordLabel) return t.recordLabel;
  if (t.wins === null || t.losses === null) return null;
  return `${t.wins}-${t.losses}${t.ties ? `-${t.ties}` : ""}`;
}

/** Points-for place among the teams that have a points figure (1 = most); null when this team has none. */
export function pointsForRank(teams: readonly StandingTeam[], mine: StandingTeam): number | null {
  if (mine.pointsFor === null) return null;
  const scored = teams.filter((t) => t.pointsFor !== null);
  return scored.filter((t) => (t.pointsFor as number) > (mine.pointsFor as number)).length + 1;
}

/** My team and whether it is in the playoff field (standing within playoff_teams); null when either is unknown. */
export function playoffField(facts: StandingsFacts): { mine: StandingTeam; inField: boolean } | null {
  const mine = facts.teams.find((t) => t.rosterId === facts.myRosterId);
  if (!mine || mine.standingRank === null || facts.playoffTeams === null) return null;
  return { mine, inField: mine.standingRank <= facts.playoffTeams };
}

function standingTiles(facts: StandingsFacts, mine: StandingTeam, seedLabel: string): SplashTile[] {
  const tiles: SplashTile[] = [];
  const record = recordOf(mine);
  if (record) tiles.push({ value: record, label: "Final record" });
  if (mine.standingRank !== null) {
    tiles.push({ value: ordinal(mine.standingRank), label: `${seedLabel}, of ${facts.teams.length} teams`, ...(facts.playoffTeams !== null && mine.standingRank <= facts.playoffTeams ? { tone: "positive" as const } : {}) });
  }
  const pf = pointsForRank(facts.teams, mine);
  if (pf !== null) tiles.push({ value: ordinal(pf), label: "Points for" });
  return tiles;
}

/** Regular season complete: record, standing and points-for place from the real standings (a tile with no data is left out). */
export function regularSeasonEndView(cal: SeasonCalendar, facts: StandingsFacts): SplashView | null {
  const field = playoffField(facts);
  if (!field || cal.playoff_week_start === null) return null;
  const { mine, inField } = field;
  return {
    kind: "regular_season_end",
    eyebrow: SEASON_MOMENT_COPY.regularEndEyebrow,
    title: `Week ${cal.playoff_week_start - 1} is in the books`,
    sub: inField ? "You finished in the playoff field." : "The regular season is done.",
    tiles: standingTiles(facts, mine, inField ? "Seed" : "Standing"),
    teams: [],
    player: null,
    noteLabel: "Next",
    note: `The playoffs start in Week ${cal.playoff_week_start}. ${inField ? "Set your lineup before kickoff." : "Follow the bracket and plan for next season."}`,
    primary: SEASON_MOMENT_COPY.regularEndPrimary,
    foot: null,
  };
}

/** Playoffs start: my seed and, when I play this week, the opponent and their seed. A bye shows no opponent row. */
export function playoffsStartView(cal: SeasonCalendar, facts: StandingsFacts): SplashView | null {
  const field = playoffField(facts);
  if (!field || !field.inField || cal.week === null || field.mine.standingRank === null) return null;
  const { mine } = field;
  const opp = facts.opponentRosterId ? facts.teams.find((t) => t.rosterId === facts.opponentRosterId) ?? null : null;
  const teams: SplashTeamRow[] = [
    { rosterId: mine.rosterId, name: mine.name, avatarId: mine.avatarId, sub: "You", tag: `${mine.standingRank} seed`, tagTone: "accent" },
  ];
  if (opp) teams.push({ rosterId: opp.rosterId, name: opp.name, avatarId: opp.avatarId, sub: "Your opponent", tag: opp.standingRank !== null ? `${opp.standingRank} seed` : "Playoff team", tagTone: "neutral" });
  return {
    kind: "playoffs_start",
    eyebrow: `Playoffs · Week ${cal.week}`,
    title: opp ? "Round one starts now" : "The playoffs start now",
    sub: opp ? `You are the ${mine.standingRank} seed. Win and you move on.` : `You are the ${mine.standingRank} seed.`,
    tiles: [],
    teams,
    player: null,
    noteLabel: SEASON_MOMENT_COPY.playoffsKickoffLabel,
    note: SEASON_MOMENT_COPY.playoffsKickoff,
    primary: SEASON_MOMENT_COPY.playoffsPrimary,
    foot: null,
  };
}

// ------------------------------------------------------------- season over

/** Season over: the final record and MVP from the real Season Wrapped deck. "How far you went" has no source, so it is omitted. */
export function seasonOverView(cal: SeasonCalendar, rawWrapped: unknown): SplashView | null {
  if (cal.season === null) return null;
  const deck = normalizeWrappedDeck(rawWrapped);
  if (!deck || deck.partial) return null;
  const tiles: SplashTile[] = [];
  const intro = deck.cards.find((c) => c.id === "intro");
  const record = intro?.data && typeof intro.data.record === "string" && intro.data.record ? intro.data.record : null;
  if (record) tiles.push({ value: record, label: "Final record" });
  const mvpCard = deck.cards.find((c) => c.id === "mvp");
  const p = mvpCard?.data && typeof mvpCard.data === "object" ? (mvpCard.data.player as Record<string, unknown> | undefined) : undefined;
  const player: SplashPlayer | null =
    p && typeof p.name === "string" && p.name
      ? {
          playerId: typeof p.headshot_id === "string" && p.headshot_id ? p.headshot_id : typeof p.id === "string" ? p.id : null,
          name: wrappedShortName(p.name),
          position: typeof p.pos === "string" && p.pos ? p.pos : null,
          team: typeof p.team === "string" && p.team ? p.team : null,
        }
      : null;
  if (tiles.length === 0 && !player) return null;
  return {
    kind: "season_over",
    eyebrow: `Season over · ${cal.season}`,
    title: SEASON_MOMENT_COPY.seasonOverTitle,
    sub: "",
    tiles,
    teams: [],
    player,
    noteLabel: null,
    note: null,
    primary: SEASON_MOMENT_COPY.seasonOverPrimary,
    foot: `Opens your Season Wrapped for ${cal.season}.`,
  };
}
