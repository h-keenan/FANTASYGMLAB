/**
 * "Start your first league" guide: the ONE source of truth for its steps, copy, defaults and source links.
 *
 * Byte-identical on web (web-next/src/lib) and mobile (mobile/src/lib); scripts/check_lib_twins.mjs and
 * scripts/check_first_league_guide.mjs fail CI when the copies differ or the copy breaks a house rule. Pure data and
 * pure helpers, no imports. Rendering stays per platform (web: components/FirstLeagueGuide.tsx, app:
 * screens/FirstLeagueGuideScreen.tsx), both built from the shared ExpandRow.
 *
 * Publishing rule: an instruction stays in only when it is tied to the platform's OWN help page, read on 2026-12-19.
 * Every step lists the pages it leans on (`links`), and the page shows each URL. Never write a menu or button name
 * that no cited page names. What could not be checked is listed in UNVERIFIED_NOTES, never written as instruction.
 */

export type GuideStepKey = "place" | "redraft" | "create" | "people" | "connect";
export type GuidePlatform = "sleeper" | "espn" | "yahoo";

export interface GuideSource {
  label: string;
  /** The platform's own help page. Always https. */
  url: string;
}

export interface GuidePlatformChoice {
  key: GuidePlatform;
  name: string;
  text: string;
  links: readonly GuideSource[];
}

export interface GuideDefault {
  label: string;
  value: string;
}

export interface GuideStep {
  key: GuideStepKey;
  title: string;
  /** The collapsed second line. Starts with "Step n of 5." */
  summary: string;
  /** Paragraphs shown when the step is open (before any extras below). */
  paragraphs: readonly string[];
  /** Step 1 only: one block per site, picked with tabs. */
  platforms?: readonly GuidePlatformChoice[];
  /** Step 3 only: the suggested-settings card. */
  defaults?: readonly GuideDefault[];
  defaultsNote?: string;
  /** Help pages this step cites. Empty for a step that cites nothing. */
  links: readonly GuideSource[];
}

export const SLEEPER_INTRO_URL = "https://support.sleeper.com/en/articles/1876010-intro-to-sleeper-fantasy-football";
export const SLEEPER_TYPES_URL = "https://support.sleeper.com/en/articles/3537396-league-types-formats";
export const SLEEPER_DRAFT_URL = "https://support.sleeper.com/en/articles/1876072-what-draft-types-are-supported";
export const SLEEPER_INVITE_URL = "https://support.sleeper.com/en/articles/3995033-how-do-i-invite-friends-to-join-my-league";
export const SLEEPER_MATCHMAKING_URL = "https://support.sleeper.com/en/articles/5473470-matchmaking-on-sleeper";
export const ESPN_CREATE_URL = "https://support.espn.com/hc/en-us/articles/115003914992-Create-a-League";
export const YAHOO_CREATE_URL = "https://help.yahoo.com/kb/SLN25711.html";

export const GUIDE_COPY = {
  eyebrow: "Start your first league",
  title: "From picking a team to playing a real league",
  intro: "You set the league up on Sleeper, then connect it here by username. Five steps.",
  sourceLead: "Source",
  signIn: "Sign in",
  /** Under each help link instead of the raw address (a long address broke mid-word on a phone). */
  linkNote: "Opens in your browser",
  connectEyebrow: "When your league exists",
  connectBody: "Type your Sleeper username and your leagues show up. We can read leagues but cannot create them.",
  connectCta: "Connect my league",
  practiceCta: "Try the practice season first",
  practiceNote: "The practice season is a full simulated league with no risk and no invite needed.",
  title_web: "Start your first league | FantasyDesk",
} as const;

export const GUIDE_STEPS: readonly GuideStep[] = [
  {
    key: "place",
    title: "Pick a place to play",
    summary: "Step 1 of 5. Sleeper is the one we connect to",
    paragraphs: [],
    platforms: [
      {
        key: "sleeper",
        name: "Sleeper",
        text: "Sleeper is the one we connect to by username. Its help center covers getting started and league setup.",
        links: [{ label: "Sleeper help: Intro to Sleeper Fantasy Football", url: SLEEPER_INTRO_URL }],
      },
      {
        key: "espn",
        name: "ESPN",
        text: "ESPN also runs fantasy football leagues, and its help page walks you through creating one.",
        links: [{ label: "ESPN help: Create a League", url: ESPN_CREATE_URL }],
      },
      {
        key: "yahoo",
        name: "Yahoo",
        text: "Yahoo also runs fantasy leagues, and its help page walks you through creating a private one.",
        links: [{ label: "Yahoo help: Create and customize a Private League", url: YAHOO_CREATE_URL }],
      },
    ],
    links: [],
  },
  {
    key: "redraft",
    title: "Choose redraft",
    summary: "Step 2 of 5. Everyone starts fresh each season",
    paragraphs: [
      "Sleeper describes redraft this way: all teams start fresh each season with empty rosters and a full set of draft picks. It is the simplest format and a short commitment.",
    ],
    links: [{ label: "Sleeper help: League Types and Formats", url: SLEEPER_TYPES_URL }],
  },
  {
    key: "create",
    title: "Create the league",
    summary: "Step 3 of 5. Set the rules before you invite anyone",
    paragraphs: [
      "Make a Sleeper account, then use the Create a league button. Settle the rules with your group before you send any invites.",
    ],
    defaults: [
      { label: "Type", value: "Redraft" },
      { label: "Draft", value: "Snake" },
      { label: "Teams", value: "Your group's size" },
      { label: "Scoring", value: "What your group wants" },
    ],
    defaultsNote:
      "Our suggestion for a first league. Pick the scoring your group wants; PPR, a point for every catch, is the most common. Dynasty teams keep their entire roster every season, so try it after one redraft season.",
    links: [
      { label: "Sleeper help: Intro to Sleeper Fantasy Football", url: SLEEPER_INTRO_URL },
      { label: "Sleeper help: What draft types are supported", url: SLEEPER_DRAFT_URL },
    ],
  },
  {
    key: "people",
    title: "Get people in",
    summary: "Step 4 of 5. Invite friends or find open leagues",
    paragraphs: [
      "Your league has an invite link on its homepage and in League Settings. Send it by text or email, and anyone who opens it lands in your league.",
      "No friends yet? Matchmaking in the Sleeper mobile app lists open leagues. Some show Join and others show Request, and the commissioner decides which.",
    ],
    links: [
      { label: "Sleeper help: How do I invite friends", url: SLEEPER_INVITE_URL },
      { label: "Sleeper help: Matchmaking on Sleeper", url: SLEEPER_MATCHMAKING_URL },
    ],
  },
  {
    key: "connect",
    title: "Connect it here",
    summary: "Step 5 of 5. Type your Sleeper username",
    paragraphs: ["Once your league exists, type your Sleeper username here and your leagues show up. Connecting is read only."],
    links: [],
  },
];

/** Steps and claims we could NOT verify against an official page. Never shown to users as instructions. */
export const UNVERIFIED_NOTES: readonly string[] = [
  "Sleeper: team-count and scoring choices at league creation (no official article states them)",
  "Sleeper: how long setup takes",
  "Sleeper: the exact create-league screen and button path (only the Create a league button is named, on the intro page)",
  "Sleeper: whether it is free",
];

/** First step shown open. */
export const DEFAULT_OPEN_STEP: GuideStepKey = "place";

export function guideStepIndex(key: GuideStepKey): number {
  return GUIDE_STEPS.findIndex((s) => s.key === key);
}

/** Every outbound link the guide can show. Used by the drift check and tests. */
export function allGuideSourceUrls(): string[] {
  const urls: string[] = [];
  for (const s of GUIDE_STEPS) {
    for (const l of s.links) urls.push(l.url);
    for (const p of s.platforms ?? []) for (const l of p.links) urls.push(l.url);
  }
  return urls;
}

/** Every user-facing string, in one list, for the copy checks. */
export function allGuideStrings(): string[] {
  const out: string[] = [...Object.values(GUIDE_COPY)];
  for (const s of GUIDE_STEPS) {
    out.push(s.title, s.summary, ...s.paragraphs, s.defaultsNote ?? "");
    for (const l of s.links) out.push(l.label);
    for (const d of s.defaults ?? []) out.push(d.label, d.value);
    for (const p of s.platforms ?? []) {
      out.push(p.name, p.text);
      for (const l of p.links) out.push(l.label);
    }
  }
  return out;
}

/** The URL minus its scheme, shown under each link so the reader sees where it goes. */
export function displayUrl(url: string): string {
  return url.replace(/^https?:\/\//, "");
}

/** Analytics event names (allowlisted in modules/launch_analytics.py TRACKED_EVENTS). Props: `step` only. */
export const GUIDE_EVENTS = {
  viewed: "guide_viewed",
  stepOpened: "guide_step_opened",
  connectClicked: "guide_connect_clicked",
  practiceClicked: "guide_practice_clicked",
} as const;

/** Web path of the guide page and the app route name, so every entry point agrees. */
export const GUIDE_WEB_PATH = "/start-your-first-league";
export const GUIDE_APP_ROUTE = "FirstLeagueGuide";
export const GUIDE_CARD_CTA = "Open the guide";
