/**
 * The swipeable-card onboarding: the ONE source of truth for its steps and copy.
 *
 * Byte-identical on web (web-next/src/lib) and mobile (mobile/src/lib); scripts/check_lib_twins.mjs fails CI when the
 * two copies differ, so the platforms cannot drift. Pure data and pure helpers, no imports. Rendering stays
 * per platform (web: components/OnboardingCards.tsx, app: screens/OnboardingScreen.tsx).
 *
 * The first screen (welcome) is a sample lineup, one headline, one line, "Get started" and, when signing in applies, a plain
 * "I already have an account" link. Order: welcome, level (Beginner or Advanced). A beginner then picks a team, sees one game
 * turn into points (how), then plans, then "Where do you want to start" (connect a league, or a practice season); "Connect my
 * league" opens the existing connect card, which is a sub-step of start and not counted in the progress bar. An advanced user
 * skips the team and the teaching and goes welcome, level, plans, connect. A plain Skip is reachable on every step after the
 * first and skipping plans never blocks anyone. The favorite team can be set any time in Settings.
 *
 * The level answer maps to the EXISTING experience_level values (never a new one): Beginner is "new_to_fantasy" (what the
 * old "I am new to this" answer wrote, so the new-to-fantasy path and its beginner help keep working) and Advanced is
 * "advanced". The middle "beginner" level is still set from Settings. Skip leaves the level unanswered (null).
 */

export type OnboardingPath = "beginner" | "advanced";
export type OnboardingLevel = "new_to_fantasy" | "beginner" | "advanced";

export type OnboardingStepKey =
  | "welcome"
  | "level"
  | "team"
  | "how"
  | "plans"
  | "start"
  | "connect";

/** Steps before the level answer is known: nothing past the level question can be swiped to. */
export const PRE_LEVEL_STEPS: readonly OnboardingStepKey[] = ["welcome", "level"];
export const BEGINNER_STEPS: readonly OnboardingStepKey[] = ["welcome", "level", "team", "how", "plans", "start", "connect"];
export const ADVANCED_STEPS: readonly OnboardingStepKey[] = ["welcome", "level", "plans", "connect"];

/**
 * Where a place saved by an older build lands now. The sports, positions and practice cards are gone, and an advanced
 * person no longer picks a team, so a saved step that no longer exists moves to the card that took its place.
 */
const LEGACY_STEP_ALIAS: Record<string, OnboardingStepKey> = { sports: "team", roles: "how", practice: "start" };
export function resumeStepAlias(path: OnboardingPath | null, step: string): string {
  if (path === "advanced" && step === "team") return "plans";
  return LEGACY_STEP_ALIAS[step] ?? step;
}

/** The cards for the chosen path. Before a choice only the cards up to the level question exist. */
export function stepsForPath(path: OnboardingPath | null): readonly OnboardingStepKey[] {
  if (path === "beginner") return BEGINNER_STEPS;
  if (path === "advanced") return ADVANCED_STEPS;
  return PRE_LEVEL_STEPS;
}

/** The level card's answer as the existing experience_level value. */
export function levelForPath(path: OnboardingPath): OnboardingLevel {
  return path === "beginner" ? "new_to_fantasy" : "advanced";
}

/** Funnel bucket for analytics (same split as experienceBucket in onboardingAnalytics). */
export function bucketForPath(path: OnboardingPath): "new" | "expert" {
  return path === "beginner" ? "new" : "expert";
}

export interface OnboardingCard {
  eyebrow: string;
  title: string;
  body: string;
}

export const ONBOARDING_CARDS: Record<OnboardingStepKey, OnboardingCard> = {
  welcome: {
    eyebrow: "Welcome",
    title: "Know who to start every Sunday.",
    body: "Advice for your exact team, every week.",
  },
  level: {
    eyebrow: "About you",
    title: "How much do you know about fantasy?",
    body: "This only changes how much we explain.",
  },
  team: {
    eyebrow: "Your team",
    title: "Pick a team you like",
    body: "A place to start. You can change it later in Settings.",
  },
  how: {
    eyebrow: "How fantasy works",
    title: "One game becomes your points",
    body: "Most leagues give 1 point per 10 yards and 6 per touchdown.",
  },
  plans: {
    eyebrow: "Plans",
    title: "Pick your plan",
    body: "You can stay on Free. Pro removes the limits.",
  },
  start: {
    eyebrow: "Start",
    title: "Where do you want to start?",
    body: "",
  },
  connect: {
    eyebrow: "Connect",
    title: "Connect your league",
    body: "Read only. We never post for you.",
  },
};

/** `icon` is a semantic key; each platform draws its own glyph for it (app: Ionicons, web: inline SVG). */
export type LevelChoiceIcon = "sprout" | "bars";

export const LEVEL_CHOICES: readonly { path: OnboardingPath; title: string; body: string; icon: LevelChoiceIcon }[] = [
  { path: "beginner", title: "Beginner", body: "Explain things as we go.", icon: "sprout" },
  { path: "advanced", title: "Advanced", body: "Skip the basics. Show me the numbers.", icon: "bars" },
];

/** The one sentence under a sample, so nobody mistakes a made-up player for their own. */
export const SAMPLE_LABEL = "Sample";

/** First card: a made-up lineup. No real players, no league logos; the helmets are ours (TeamHelmet). */
export const WELCOME_SAMPLE_LABEL = "Sample lineup";
export const WELCOME_SAMPLE: readonly { name: string; position: string; team: string; points: string; status: "Start" | "Bench" }[] = [
  { name: "Cole Hart", position: "WR", team: "DET", points: "15.6", status: "Start" },
  { name: "Miles Dorsey", position: "RB", team: "KC", points: "14.1", status: "Start" },
  { name: "Tate Brennan", position: "WR", team: "SEA", points: "8.2", status: "Bench" },
];

/** "One game becomes your points": one made-up player, his Sunday, and what it is worth. `team` is replaced by the chosen team. */
export const HOW_SAMPLE = {
  name: "Cole Hart",
  position: "WR",
  defaultTeam: "DET",
  badge: "Your WR",
  day: "Sunday",
  lines: [
    { label: "96 receiving yards", points: "+9.6" },
    { label: "1 touchdown", points: "+6.0" },
  ],
  total: "15.6",
  totalLabel: "His game is worth",
  totalNote: "Your lineup adds up every player.",
  spotsLabel: "Lineup spots",
  spots: ["QB", "RB", "WR", "TE"],
} as const;

/** "Where do you want to start?": one made-up piece of advice, so the choice below it shows what a league gets you. */
export const START_SAMPLE = {
  label: "Sample advice",
  question: "Who should I start at WR?",
  answer: "Start Cole Hart",
  players: [
    { name: "Cole Hart", position: "WR", team: "DET", points: "15.6", status: "Start", pick: true },
    { name: "Tate Brennan", position: "WR", team: "SEA", points: "8.2", status: "Bench", pick: false },
  ],
  reason: "He is projected for 7.4 more points this week.",
} as const;

/** One consistent label everywhere. Card 0 keeps its own "Decide later" meaning in the funnel but reads "Skip". */
export const SKIP_LABEL = "Skip";
/** First screen: the one button and the plain link under it (the link is shown only where signing in makes sense). */
export const WELCOME_CTA = "Get started";
export const HAVE_ACCOUNT_LABEL = "I already have an account";
export const SIGN_IN_LABEL = "Sign in";
export const BACK_LABEL = "Back";
export const NEXT_LABEL = "Next";
export const FINISH_LABEL = "Finish";
export const SIM_LABEL = "Fantasy Sim";
/** Landing hero button: opens the short quiz first, so it must not promise an account form. */
export const GET_STARTED_LABEL = "Get started free";
/** Row for people with no league (connect card, how card). Goes to PRACTICE_WEB_PATH / PRACTICE_APP_URL. */
export const NO_LEAGUE_PRACTICE_LABEL = "No league yet? Try a practice season";
export const CONNECT_CTA = "Connect my league";
/** "Where do you want to start?": the second way in. */
export const START_PRACTICE_LABEL = "Start a practice season";

/** Plans card copy shared by web and app. Prices, periods and any trial are NEVER typed here: web reads the server's plans, the app reads the store. */
export const PLANS_FREE_TITLE = "Free";
export const PLANS_PRO_TITLE = "Pro";
export const PLANS_CONTINUE_FREE = "Continue with Free";
export const PLANS_SUBSCRIBE_CTA = "Subscribe to Pro";
export const PLANS_LOAD_ERROR = "Pro plans didn't load. Free works without them.";
export const PLANS_RETRY_LABEL = "Try again";
export const PLANS_RESTORE_LABEL = "Restore purchases";
export const PLANS_BEST_VALUE = "Best value";

/** Where Start practice season goes. Web path and app deep link both open a Quick game with no league. */
export const PRACTICE_WEB_PATH = "/gm-game?quickstart=1";
export const PRACTICE_APP_URL = "fantasygmlab://gm-game?quickstart=1";

export interface OnboardingTeam {
  code: string;
  name: string;
}

/** The 32 NFL teams, Sleeper codes (modules/nfl_teams.py NFL_TEAM_CODES). The mark is our own helmet (lib/teamHelmet.ts). */
export const NFL_TEAMS: readonly OnboardingTeam[] = [
  { code: "ARI", name: "Arizona Cardinals" },
  { code: "ATL", name: "Atlanta Falcons" },
  { code: "BAL", name: "Baltimore Ravens" },
  { code: "BUF", name: "Buffalo Bills" },
  { code: "CAR", name: "Carolina Panthers" },
  { code: "CHI", name: "Chicago Bears" },
  { code: "CIN", name: "Cincinnati Bengals" },
  { code: "CLE", name: "Cleveland Browns" },
  { code: "DAL", name: "Dallas Cowboys" },
  { code: "DEN", name: "Denver Broncos" },
  { code: "DET", name: "Detroit Lions" },
  { code: "GB", name: "Green Bay Packers" },
  { code: "HOU", name: "Houston Texans" },
  { code: "IND", name: "Indianapolis Colts" },
  { code: "JAX", name: "Jacksonville Jaguars" },
  { code: "KC", name: "Kansas City Chiefs" },
  { code: "LAC", name: "Los Angeles Chargers" },
  { code: "LAR", name: "Los Angeles Rams" },
  { code: "LV", name: "Las Vegas Raiders" },
  { code: "MIA", name: "Miami Dolphins" },
  { code: "MIN", name: "Minnesota Vikings" },
  { code: "NE", name: "New England Patriots" },
  { code: "NO", name: "New Orleans Saints" },
  { code: "NYG", name: "New York Giants" },
  { code: "NYJ", name: "New York Jets" },
  { code: "PHI", name: "Philadelphia Eagles" },
  { code: "PIT", name: "Pittsburgh Steelers" },
  { code: "SEA", name: "Seattle Seahawks" },
  { code: "SF", name: "San Francisco 49ers" },
  { code: "TB", name: "Tampa Bay Buccaneers" },
  { code: "TEN", name: "Tennessee Titans" },
  { code: "WAS", name: "Washington Commanders" },
];

export function findTeam(code: string | null | undefined): OnboardingTeam | null {
  const wanted = (code ?? "").trim().toUpperCase();
  return NFL_TEAMS.find((t) => t.code === wanted) ?? null;
}

/** Every NFL nickname is the last word ("Kansas City Chiefs" -> "Chiefs", "San Francisco 49ers" -> "49ers"). */
export function teamNickname(team: OnboardingTeam): string {
  return team.name.split(" ").pop() ?? team.name;
}

export function continueWithTeamLabel(code: string | null | undefined): string {
  const team = findTeam(code);
  return team ? `Continue with ${teamNickname(team)}` : "Continue";
}

/**
 * The one sentence-case anchor line beside Skip: "Step 2 of 8". `total` is null until the length of the flow is known
 * (before the level answer picks the path): then it is just "Step 1", never a made-up total.
 */
export function stepAnchor(index: number, total: number | null): string {
  return total === null ? `Step ${index + 1}` : `Step ${index + 1} of ${total}`;
}

/**
 * Position in the progress bar. "Connect" after "Where do you want to start" is a sub-step of it for a beginner (Connect my
 * league opens it), so it does not add a step; for an advanced person it is the last step.
 */
export function progressFor(
  path: OnboardingPath | null,
  steps: readonly OnboardingStepKey[],
  index: number,
): { value: number; total: number | null } {
  if (!path) return { value: index + 1, total: null };
  const counted = path === "beginner" ? steps.filter((k) => k !== "connect") : steps;
  return { value: Math.min(index + 1, counted.length), total: counted.length };
}

/** Replay-tour anchor: the feature name, then its place: "Matchup, 3 of 8". */
export function featureAnchor(title: string, index: number, total: number): string {
  return `${title}, ${index + 1} of ${total}`;
}

/** Label under the live example cards on feature slides: they are never a real league. */
export const SAMPLE_DATA_LABEL = "Sample data, not your league";

export type FeatureKey = "gameplan" | "tradehub" | "matchup" | "planner" | "pqv" | "playoff" | "tendencies" | "waivers";

export interface SampleRow {
  title: string;
  sub: string;
  /** Player rows show a headshot slot (initials until a real player id exists); crest rows show a letter badge. */
  position?: string;
  crest?: string;
  value?: string;
  valueLabel?: string;
  money?: boolean;
}

export interface FeatureSample {
  hero?: {
    kicker?: string;
    title: string;
    subtitle?: string;
    stats?: { value: string; label: string; money?: boolean }[];
  };
  rows: readonly SampleRow[];
}

/**
 * Replay-tour example cards, drawn live from the shared HeroCard and PhotoRow on both platforms (they replace the old
 * static screenshots, which went stale as screens changed). Names and numbers are placeholders, labeled as sample data.
 */
export const FEATURE_SAMPLES: Record<FeatureKey, FeatureSample> = {
  gameplan: {
    hero: { kicker: "Top priority", title: "Start A. Receiver", subtitle: "Over T. Runner this week", stats: [{ value: "+2.4", label: "Projected gain" }] },
    rows: [
      { title: "A. Receiver", position: "WR", sub: "WR, on your bench", value: "14.2", valueLabel: "Projected" },
      { title: "T. Runner", position: "RB", sub: "RB, in your lineup", value: "11.8", valueLabel: "Projected" },
    ],
  },
  tradehub: {
    hero: { kicker: "Trade idea", title: "T. Runner for P. Tightend", stats: [{ value: "72%", label: "Accept chance" }] },
    rows: [
      { title: "T. Runner", position: "RB", sub: "You send" },
      { title: "P. Tightend", position: "TE", sub: "You get" },
    ],
  },
  matchup: {
    hero: { kicker: "This week", title: "Your team vs Opponent", stats: [{ value: "62%", label: "Win odds" }] },
    rows: [
      { title: "A. Receiver", position: "WR", sub: "WR, your lineup", value: "14.2", valueLabel: "Projected" },
      { title: "T. Runner", position: "RB", sub: "RB, your lineup", value: "11.8", valueLabel: "Projected" },
    ],
  },
  planner: {
    hero: { kicker: "If you swap", title: "A. Receiver for T. Runner", stats: [{ value: "+3%", label: "Win odds" }] },
    rows: [
      { title: "A. Receiver", position: "WR", sub: "Moves in", value: "14.2", valueLabel: "Projected" },
      { title: "T. Runner", position: "RB", sub: "Moves out", value: "11.8", valueLabel: "Projected" },
    ],
  },
  pqv: {
    hero: {
      kicker: "One tap",
      title: "Value, usage and fit",
      stats: [
        { value: "84", label: "Value" },
        { value: "78%", label: "Snap share" },
      ],
    },
    rows: [{ title: "A. Receiver", position: "WR", sub: "WR, sample team" }],
  },
  playoff: {
    hero: { kicker: "Your team", title: "Playoff odds", stats: [{ value: "71%", label: "Make the playoffs" }] },
    rows: [
      { title: "Your team", crest: "YT", sub: "7-3", value: "71%", valueLabel: "Playoffs" },
      { title: "Team B", crest: "B", sub: "6-4", value: "48%", valueLabel: "Playoffs" },
      { title: "Team C", crest: "C", sub: "4-6", value: "22%", valueLabel: "Playoffs" },
    ],
  },
  tendencies: {
    rows: [
      { title: "Manager A", crest: "A", sub: "Trades often and likes draft picks" },
      { title: "Manager B", crest: "B", sub: "Rarely trades and holds stars" },
    ],
  },
  waivers: {
    rows: [
      { title: "A. Receiver", position: "WR", sub: "Priority Add for your roster", value: "8-12", valueLabel: "FAAB range", money: true },
      { title: "T. Runner", position: "RB", sub: "Priority Add for your roster", value: "4-6", valueLabel: "FAAB range", money: true },
    ],
  },
};

/** Funnel `step_index` for a card: its position in the path (card 0 is always 0). */
export function stepIndexFor(path: OnboardingPath | null, key: OnboardingStepKey): number {
  return Math.max(0, stepsForPath(path).indexOf(key));
}
