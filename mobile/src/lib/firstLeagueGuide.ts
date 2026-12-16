/**
 * "Start your first league" guide: the ONE source of truth for its steps, copy and links.
 *
 * Byte-identical on web (web-next/src/lib) and mobile (mobile/src/lib); scripts/check_lib_twins.mjs fails CI when the
 * two copies differ. Pure data and pure helpers, no imports. Rendering stays per platform
 * (web: app/start-your-first-league/page.tsx + components/FirstLeagueGuide.tsx, app: screens/FirstLeagueGuideScreen.tsx).
 *
 * Publishing rule: a platform step stays out unless it is tied to that platform's OWN help page, checked against the
 * page text on 2026-12-16. Steps we could not check are listed in UNVERIFIED_NOTES, never written as instructions.
 * Do not add menu names or screens that no cited page names.
 */

export type GuidePlatform = "sleeper" | "espn" | "yahoo";

export interface GuideSource {
  label: string;
  /** The platform's own help page. Always https. */
  url: string;
}

export interface GuideStep {
  title: string;
  body: string;
  source: GuideSource;
}

export interface GuidePlatformContent {
  key: GuidePlatform;
  name: string;
  /** One honest line shown under the picker. */
  summary: string;
  steps: readonly GuideStep[];
  /** Shown under the steps when part of the path is not covered yet. */
  note?: string;
}

export const GUIDE_PLATFORMS: readonly GuidePlatform[] = ["sleeper", "espn", "yahoo"];
export const DEFAULT_GUIDE_PLATFORM: GuidePlatform = "sleeper";

export const GUIDE_COPY = {
  eyebrow: "Start your first league",
  title: "Join your first real league",
  intro:
    "A league is a group of friends who each pick real players and compete week by week. You set it up on a fantasy site, then come back here for help once you are in.",
  pickerLabel: "Pick the site your league will use",
  stepsHeading: "Steps",
  sourceLead: "From",
  settingsEyebrow: "A suggestion",
  settingsTitle: "Good settings for a first league",
  settingsNote: "This is a suggestion, not a rule. Your league sets its own.",
  inviteTitle: "Invite message",
  inviteIntro: "Copy this and send it to friends.",
  copyLabel: "Copy message",
  copiedLabel: "Copied",
  safetyTitle: "Stay safe",
  safetyBody: "Only join a league run by someone you know and trust. Do not send money to people you have not met.",
  connectTitle: "Come back and connect your league",
  connectBody:
    "Once you are in a league, connect it here. Connected users see the regular advanced tools, with lineup, trade and waiver help for your real team.",
  connectCta: "Connect my league",
  backLabel: "Back",
  title_web: "Start your first league | FantasyDesk",
} as const;

export const SLEEPER_INVITE_URL = "https://support.sleeper.com/en/articles/4027722-how-can-i-join-a-public-league";
export const SLEEPER_MATCHMAKING_URL = "https://support.sleeper.com/en/articles/5473470-matchmaking-on-sleeper";
export const ESPN_JOIN_URL = "https://www.espn.com/nfl/story/_/id/19540763";
export const YAHOO_DRAFT_URL = "https://help.yahoo.com/kb/SLN6225.html";

export const GUIDE_CONTENT: Record<GuidePlatform, GuidePlatformContent> = {
  sleeper: {
    key: "sleeper",
    name: "Sleeper",
    summary: "Sleeper has no public list of leagues. You join with an invite link, or through Matchmaking in the mobile app.",
    steps: [
      {
        title: "Get an invite link from a friend",
        body: "Sleeper says the only way to join a league is to have its invite link. Ask the person running the league to send it, then open it.",
        source: { label: "Sleeper help: how can I join a league", url: SLEEPER_INVITE_URL },
      },
      {
        title: "No friends yet? Use Matchmaking in the Sleeper app",
        body: "In the Sleeper mobile app, tap the plus icon in your list of leagues, as if you were creating a league. Choose what you are looking for, then browse the list. Some leagues show Join and others show Request, and the commissioner decides on requests. Matchmaking works in the mobile app only.",
        source: { label: "Sleeper help: Matchmaking", url: SLEEPER_MATCHMAKING_URL },
      },
    ],
  },
  espn: {
    key: "espn",
    name: "ESPN",
    summary: "ESPN lets you join friends by invite, or hop into a public league.",
    steps: [
      {
        title: "Join friends with the invite",
        body: "ESPN says to click the unique link in your invite to join that league. If you need a new invite, ask your commissioner to resend it.",
        source: { label: "ESPN: how to join a fantasy football league", url: ESPN_JOIN_URL },
      },
      {
        title: "No friends yet? Join a public league",
        body: "ESPN points new players to its public leagues. Choose Join a Public League from ESPN's fantasy football welcome page.",
        source: { label: "ESPN: how to join a fantasy football league", url: ESPN_JOIN_URL },
      },
    ],
    note: "ESPN's page is older and its app has changed since. Labels may look a little different.",
  },
  yahoo: {
    key: "yahoo",
    name: "Yahoo",
    summary: "Yahoo's help page we checked covers draft day, so that is what we list here.",
    steps: [
      {
        title: "Know when the draft room opens",
        body: "Yahoo says its servers begin a pre-draft check about an hour before draft time, and the draft room opens about 30 minutes before. Join before then so you are not rushed.",
        source: { label: "Yahoo help: draft types and timing", url: YAHOO_DRAFT_URL },
      },
      {
        title: "Ask about an Autopick draft",
        body: "Yahoo describes an Autopick Draft where an automated system drafts every team, based on pre-draft rankings or Yahoo's default rankings. It takes the pressure off a first draft. Ask your commissioner whether your league uses it.",
        source: { label: "Yahoo help: draft types and timing", url: YAHOO_DRAFT_URL },
      },
    ],
    note: "We have not checked Yahoo's steps for finding or joining a league against a Yahoo help page yet, so we do not list them.",
  },
};

/** Steps the plan wanted that we could NOT verify against an official page. Not shown to users as instructions. */
export const UNVERIFIED_NOTES: readonly string[] = [
  "Yahoo: finding or joining a public league (no Yahoo help page found)",
  "Sleeper: auto-draft steps (no cited page)",
  "ESPN: auto-draft steps (no cited page)",
];

export interface GuideSetting {
  label: string;
  value: string;
  why: string;
}

/** Suggested first-league settings. Change them here and both web and the app follow. */
export const RECOMMENDED_SETTINGS: readonly GuideSetting[] = [
  { label: "Format", value: "Redraft", why: "A fresh draft every season. Dynasty, where you keep players year to year, is easier to learn later." },
  { label: "Teams", value: "10 to 12", why: "Enough people for a lively league, and good players stay available." },
  { label: "Scoring", value: "Standard or PPR", why: "Pick whichever your friends already know. Standard is the simplest." },
  { label: "Lineup", value: "One quarterback", why: "The usual setup, and the easiest to understand." },
];

export const INVITE_MESSAGE =
  "Hey! I am starting a fantasy football league for fun. It is free, and we will draft together before the season. Want in? I will send you the invite link.";

export function isGuidePlatform(value: unknown): value is GuidePlatform {
  return typeof value === "string" && (GUIDE_PLATFORMS as readonly string[]).includes(value);
}

export function guideContentFor(platform: GuidePlatform): GuidePlatformContent {
  return GUIDE_CONTENT[platform];
}

/** Every outbound link the guide can show. Used by tests to keep them all https. */
export function allGuideSourceUrls(): string[] {
  const urls: string[] = [];
  for (const p of GUIDE_PLATFORMS) for (const s of GUIDE_CONTENT[p].steps) urls.push(s.source.url);
  return urls;
}

/** Analytics: feature_use first_league_guide. The server maps prop `platform` to `provider`. */
export const GUIDE_FEATURE = "first_league_guide";
export const GUIDE_VIEWED_ACTION = "viewed";
export const GUIDE_PLATFORM_CLICKED_ACTION = "platform_clicked";

/** Web path of the guide page and the app route name, so both entry points agree. */
export const GUIDE_WEB_PATH = "/start-your-first-league";
export const GUIDE_APP_ROUTE = "FirstLeagueGuide";
export const GUIDE_CARD_CTA = "Open the guide";
