/**
 * The swipeable-card onboarding: the ONE source of truth for its steps and copy.
 *
 * Byte-identical on web (web-next/src/lib) and mobile (mobile/src/lib); scripts/check_lib_twins.mjs fails CI when the
 * two copies differ, so the platforms cannot drift. Pure data and pure helpers, no imports. Rendering stays
 * per platform (web: components/OnboardingCards.tsx, app: screens/OnboardingScreen.tsx).
 *
 * The first screen (welcome) is a large visual, one headline, one line, "Get started" and, when signing in applies, a plain
 * "I already have an account" link: nothing at the top. Order: welcome (what we do), level
 * (Beginner or Advanced). A beginner then sees sports (only sports that work are shown, today just Football), team and the
 * teaching cards (roles, how fantasy works, practice season);
 * an advanced user picks a team and goes straight on. Both then see plans, then connect a league. A plain Skip is reachable on every step after the first
 * and skipping plans never blocks anyone.
 *
 * The level answer maps to the EXISTING experience_level values (never a new one): Beginner is "new_to_fantasy" (what the
 * old "I am new to this" answer wrote, so the new-to-fantasy path and its beginner help keep working) and Advanced is
 * "advanced". The middle "beginner" level is still set from Settings. Skip leaves the level unanswered (null).
 */

export type OnboardingPath = "beginner" | "advanced";
export type OnboardingLevel = "new_to_fantasy" | "beginner" | "advanced";

export type OnboardingStepKey =
  | "welcome"
  | "sports"
  | "level"
  | "team"
  | "roles"
  | "how"
  | "practice"
  | "plans"
  | "connect";

/** Steps before the level answer is known: nothing past the level question can be swiped to. */
export const PRE_LEVEL_STEPS: readonly OnboardingStepKey[] = ["welcome", "level"];
export const BEGINNER_STEPS: readonly OnboardingStepKey[] = [
  "welcome",
  "level",
  "sports",
  "team",
  "roles",
  "how",
  "practice",
  "plans",
  "connect",
];
export const ADVANCED_STEPS: readonly OnboardingStepKey[] = ["welcome", "level", "team", "plans", "connect"];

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
    body: "FantasyDesk reads your league and gives you the lineup, trade and waiver moves that help your team.",
  },
  sports: {
    eyebrow: "Your sports",
    // Football is the only live sport, so this card is information, not a choice (see the guard in onboardingFlow.test).
    title: "Football is ready",
    body: "Fantasy football, the NFL game.",
  },
  level: {
    eyebrow: "About you",
    title: "How much do you know about fantasy?",
    body: "No wrong answer. This only changes how much we explain.",
  },
  team: {
    eyebrow: "Your team",
    title: "Pick a team you like",
    body: "A place to start. You can change it later.",
  },
  roles: {
    eyebrow: "Meet your players",
    title: "Every team has the same roles",
    body: "Here are the positions you will pick.",
  },
  how: {
    eyebrow: "How fantasy works",
    title: "How fantasy works",
    body: "Three ideas are all you need to start.",
  },
  practice: {
    eyebrow: "Practice season",
    title: "Try a practice season",
    body: "Draft a team and play a short season in Fantasy Sim, our practice game. No real league needed.",
  },
  plans: {
    eyebrow: "Plans",
    title: "Pick your plan",
    body: "Free keeps working. Pro removes the limits.",
  },
  connect: {
    eyebrow: "Connect",
    title: "Bring in your league",
    body: "Read only. We never post for you.",
  },
};

/** Sports. Only the ones flagged `live` are shown (today Football); flip `live` to bring another back. Nothing about the others is stored. */
export const SPORT_CHOICES: readonly { key: string; title: string; body: string; live: boolean }[] = [
  { key: "football", title: "Football", body: "NFL fantasy", live: true },
  { key: "basketball", title: "Basketball", body: "", live: false },
  { key: "baseball", title: "Baseball", body: "", live: false },
  { key: "hockey", title: "Hockey", body: "", live: false },
];
/** What the sports step shows: working sports only, so a reviewer never sees an unfinished option. */
export const SPORTS_SHOWN = SPORT_CHOICES.filter((c) => c.live);

/** `icon` is a semantic key; each platform draws its own glyph for it (app: Ionicons, web: inline SVG). */
export type LevelChoiceIcon = "sprout" | "people";

export const LEVEL_CHOICES: readonly { path: OnboardingPath; title: string; body: string; icon: LevelChoiceIcon }[] = [
  { path: "beginner", title: "Beginner", body: "Explain things as we go.", icon: "sprout" },
  { path: "advanced", title: "Advanced", body: "Skip the basics. Show me the numbers.", icon: "people" },
];

/** The one "How fantasy works" card: three numbered ideas in one list (replaces three near-identical cards). */
export const HOW_POINTS: readonly { title: string; body: string }[] = [
  { title: "You pick real players", body: "You build your own team from players across the league. Your favorite team is just a place to start." },
  { title: "Their real games score points", body: "Yards and touchdowns turn into your points." },
  { title: "You compete with friends", body: "Whoever scores more that week wins." },
];

export const ROLES: readonly { tag: string; title: string; body: string }[] = [
  { tag: "QB", title: "Quarterback", body: "Throws the ball. Usually scores the most points." },
  { tag: "RB", title: "Running back", body: "Runs with the ball and catches short passes." },
  { tag: "WR", title: "Wide receiver", body: "Runs routes and catches passes downfield." },
];

export const PRACTICE_POINTS: readonly { title: string; body: string }[] = [
  { title: "Draft with help", body: "We suggest picks and explain them." },
  { title: "Play week by week", body: "See what a real season feels like." },
];

/**
 * Card visuals. Same drawn illustrations on web (public/landing/<key>.webp) and the app (assets/landing/<key>.webp), so
 * cards cannot drift. They are honest drawings of each screen (no real names or numbers), labeled as illustrations.
 */
export type LandingVisualKey =
  | "today"
  | "matchup"
  | "trade"
  | "waivers"
  | "odds"
  | "simdraft"
  | "simhome"
  | "simtrades"
  | "simscores"
  | "simcomplete";

export const LANDING_VISUAL_ALT: Record<LandingVisualKey, string> = {
  today: "Illustration of the Today screen: a top priority and the next moves",
  matchup: "Illustration of the matchup screen: both lineups and win chance",
  trade: "Illustration of the trade grader: what you give, what you get and a verdict",
  waivers: "Illustration of the waiver board: free agents ranked by fit",
  odds: "Illustration of playoff odds from simulated seasons",
  simdraft: "Illustration of a practice season draft with the best player left",
  simhome: "Illustration of a practice season week at a glance",
  simtrades: "Illustration of trade offers in a practice season",
  simscores: "Illustration of weekly results in a practice season",
  simcomplete: "Illustration of a season in review with a final grade",
};

/** Which illustration each card shows (cards not listed have none). The drawn phone screens are the retired look, so no step uses one now. */
export const ONBOARDING_VISUALS: Partial<Record<OnboardingStepKey, LandingVisualKey>> = {};

/** One consistent label everywhere. Card 0 keeps its own "Decide later" meaning in the funnel but reads "Skip". */
export const SKIP_LABEL = "Skip";
/** First screen: the one button and the plain link under it (the link is shown only where signing in makes sense). */
export const WELCOME_CTA = "Get started";
export const HAVE_ACCOUNT_LABEL = "I already have an account";
export const SIGN_IN_LABEL = "Sign in";
export const BACK_LABEL = "Back";
export const NEXT_LABEL = "Next";
export const FINISH_LABEL = "Finish";
export const PRACTICE_CTA = "Start practice season";
/** The Fantasy Sim game card button (landing section and practice card). */
export const PLAY_LABEL = "Play";
export const SIM_LABEL = "Fantasy Sim";
/** Landing hero button: opens the short quiz first, so it must not promise an account form. */
export const GET_STARTED_LABEL = "Get started free";
/** Row for people with no league (connect card, how card). Goes to PRACTICE_WEB_PATH / PRACTICE_APP_URL. */
export const NO_LEAGUE_PRACTICE_LABEL = "No league yet? Try a practice season";
export const CONNECT_CTA = "Connect my league";

/** Plans card copy shared by web and app. Prices, periods and any trial are NEVER typed here: web reads the server's plans, the app reads the store. */
export const PLANS_FREE_TITLE = "Free";
export const PLANS_PRO_TITLE = "Pro";
export const PLANS_CONTINUE_FREE = "Continue with Free";
export const PLANS_SUBSCRIBE_CTA = "Subscribe to Pro";
export const PLANS_LOAD_ERROR = "Pro plans could not load. Free works without them.";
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

export function rolesBody(code: string | null | undefined): string {
  const team = findTeam(code);
  return team ? `Here are the positions you will pick, shown for the ${team.name}.` : ONBOARDING_CARDS.roles.body;
}

/**
 * The one sentence-case anchor line beside Skip: "Step 2 of 8". `total` is null until the length of the flow is known
 * (before the level answer picks the path): then it is just "Step 1", never a made-up total.
 */
export function stepAnchor(index: number, total: number | null): string {
  return total === null ? `Step ${index + 1}` : `Step ${index + 1} of ${total}`;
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
