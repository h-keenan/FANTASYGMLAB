/**
 * The one-field connect flow (UI pass 3, sheet 1 topic 2 V1): a Sleeper username and one "Connect" button, an instant
 * league list with avatars and checkboxes, then optional steps. Add-a-league is now one screen of five equal platform tiles
 * (Sleeper, Yahoo, ESPN, Fleaflicker, MFL); tapping a tile shows only that platform's step. Pure and import-free; byte-identical twin of
 * mobile/src/lib/connectFlow.ts so web and the app never disagree on copy, defaults or what a save outcome means.
 */

/** Step wording, the same on every platform's steps (web and app): Continue moves forward until the last step, which names the action. Back goes one step back; the X closes. */
export const CONNECT_CONTINUE_LABEL = "Continue";
export const CONNECT_STEP_BACK_LABEL = "Back";
export const CONNECT_ADD_LABEL = "Add league";
export const CONNECT_PRIMARY_LABEL = CONNECT_CONTINUE_LABEL;
export const CONNECT_FIELD_LABEL = "Sleeper username";
export const CONNECT_PLACEHOLDER = "e.g. gridiron_gm";
/** The one trust line (the longer explanation stays one tap away under "What is Sleeper?"). */
export const CONNECT_TRUST_LINE = "Read-only. We never ask for your Sleeper password or change your lineup.";
export const CONNECT_WHAT_IS_SLEEPER =
  "FantasyDesk connects to your existing Sleeper fantasy league: it reads your real roster, matchups and league settings to build recommendations. Sleeper is a free app and website for running a fantasy league.";

/** Where the username lives. Shown under "What is Sleeper?" (web) and under the trust line in the app's add-league sheet. */
export const CONNECT_FIND_USERNAME = "Find it in the Sleeper app: profile > your username, not your email.";

/** The same help as one plain line, shown right under the username field (front page hero and the app's add-league sheet). It says what CONNECT_FIND_USERNAME says. */
export const CONNECT_USERNAME_HELP = "Your Sleeper username, not your email. Find it in the Sleeper app under your profile.";

/** Up-front limit for a non-Sleeper platform. Same sentence the server sends as `platform_notice` on Today (services/mobile_api_service.py). */
export function connectPlatformNotice(platformLabel: string): string {
  return `Waiver and trade suggestions aren't available for ${platformLabel} leagues, so you'll only see what your imported roster can support.`;
}

export type ConnectPlatformKey = "sleeper" | "yahoo" | "espn" | "fleaflicker" | "mfl";

export interface ConnectPlatform {
  key: ConnectPlatformKey;
  label: string;
  /** One word under the name on the tile. */
  hint: string;
}

/** The five equal tiles of Add a league (grid order). */
export const CONNECT_PLATFORMS: ReadonlyArray<ConnectPlatform> = [
  { key: "sleeper", label: "Sleeper", hint: "Username" },
  { key: "yahoo", label: "Yahoo", hint: "Sign in" },
  { key: "espn", label: "ESPN", hint: "League ID" },
  { key: "fleaflicker", label: "Fleaflicker", hint: "League ID" },
  { key: "mfl", label: "MFL", hint: "League ID" },
];

export const CONNECT_ACCOUNT_LABEL = "Sign in or create an account";
export const CONNECT_SAMPLE_LABEL = "Try a sample league";
export const CONNECT_BACK_LABEL = "All platforms";

export function connectPlatformLabel(key: ConnectPlatformKey): string {
  return CONNECT_PLATFORMS.find((p) => p.key === key)?.label ?? key;
}

/** The steps of the ID-based platforms (ESPN / Fleaflicker / MFL): one input per step, then the team pick. */
export type ImportStepKey = "id" | "season" | "team";
export const IMPORT_STEP_ORDER: ReadonlyArray<ImportStepKey> = ["id", "season", "team"];
export function importStepTitle(step: ImportStepKey, label: string): string {
  if (step === "id") return `${label} league ID`;
  if (step === "season") return "Season";
  return "Which team is yours?";
}
export function importStepProgress(step: ImportStepKey): string {
  return `Step ${IMPORT_STEP_ORDER.indexOf(step) + 1} of ${IMPORT_STEP_ORDER.length}`;
}

export interface ConnectLeague {
  league_id: string;
  name: string;
  season: string;
  total_rosters: number;
  avatar_url?: string | null;
}

/** Newest season first (a rolled-over dynasty league has one id per season, so the year must be visible). */
export function groupLeaguesBySeason<T extends ConnectLeague>(leagues: ReadonlyArray<T>): { season: string; leagues: T[] }[] {
  const seasons = Array.from(new Set(leagues.map((l) => l.season))).sort((a, b) => Number(b) - Number(a));
  return seasons.map((season) => ({ season, leagues: leagues.filter((l) => l.season === season) }));
}

/** Preselect a league only when exactly one was found. With several, nothing is ticked: a league the person never chose must not be saved. */
export function defaultLeagueSelection(leagues: ReadonlyArray<ConnectLeague>): string[] {
  return leagues.length === 1 ? [leagues[0].league_id] : [];
}

export function toggleLeague(selected: ReadonlyArray<string>, id: string): string[] {
  return selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id];
}

export function connectCtaLabel(count: number): string {
  if (count <= 0) return "Pick a league";
  return count === 1 ? "Add 1 league" : `Add ${count} leagues`;
}

export function leagueMeta(l: Pick<ConnectLeague, "season" | "total_rosters">): string {
  return [l.season, l.total_rosters ? `${l.total_rosters} teams` : ""].filter(Boolean).join(" · ");
}

/** Save order: newest season first, the first one becomes the default league. */
export function planSaves<T extends ConnectLeague>(selected: ReadonlyArray<string>, leagues: ReadonlyArray<T>): { league: T; makeDefault: boolean }[] {
  const picked = groupLeaguesBySeason(leagues.filter((l) => selected.includes(l.league_id))).flatMap((g) => g.leagues);
  return picked.map((league, i) => ({ league, makeDefault: i === 0 }));
}

export interface SaveOutcome {
  leagueId: string;
  leagueName: string;
  ok: boolean;
  /** Server reason on failure: "at_cap", "league_not_found", ... */
  reason?: string | null;
  warming?: boolean;
}

export interface SaveSummary {
  /** The league to open (the first that saved). */
  open: { leagueId: string; leagueName: string; warming: boolean } | null;
  savedCount: number;
  /** The plan's league cap stopped at least one save: show the Pro note, but never block the ones that saved. */
  atCap: boolean;
  /** Failures that are not the cap (the user is told, the rest still open). */
  failedReason: string | null;
}

export function summarizeSaves(outcomes: ReadonlyArray<SaveOutcome>): SaveSummary {
  const saved = outcomes.filter((o) => o.ok);
  const failed = outcomes.filter((o) => !o.ok);
  const first = saved[0];
  return {
    open: first ? { leagueId: first.leagueId, leagueName: first.leagueName, warming: Boolean(first.warming) } : null,
    savedCount: saved.length,
    atCap: failed.some((o) => o.reason === "at_cap"),
    failedReason: failed.find((o) => o.reason !== "at_cap")?.reason ?? null,
  };
}

/** Saves that failed for a reason other than the plan cap: the ones "Try again" sends once more (the cap is not fixed by asking again). */
export function retryableFailures<T extends Pick<SaveOutcome, "ok" | "reason">>(outcomes: ReadonlyArray<T>): T[] {
  return outcomes.filter((o) => !o.ok && o.reason !== "at_cap");
}

/** "Connected 2 of 3." The line above the list of leagues that were not saved. */
export function partialSaveLine(saved: number, total: number): string {
  return `Connected ${saved} of ${total}.`;
}

/** Puts a second try's outcomes in place of the first try's, league by league. */
export function mergeOutcomes<T extends Pick<SaveOutcome, "leagueId">>(before: ReadonlyArray<T>, again: ReadonlyArray<T>): T[] {
  return before.map((o) => again.find((a) => a.leagueId === o.leagueId) ?? o);
}

export type ConnectMode = "connect" | "sample" | "sim";

/** The connect step's three ways in (segments/tabs on web and in the app). Sim needs no league. */
export const CONNECT_MODES: ReadonlyArray<{ key: ConnectMode; label: string; blurb: string; action: string }> = [
  { key: "connect", label: "Connect my league", blurb: "", action: "Connect" },
  { key: "sample", label: "Try a sample league", blurb: "Look around a ready-made league. No sign-up, 20 seconds.", action: "Try a sample league" },
  { key: "sim", label: "Play Fantasy Sim", blurb: "Draft a team and play a season against AI managers. No league needed. Your first season is free.", action: "Start a quick game" },
];

/** Short tab labels (the segmented row is narrow on a phone: full wording truncates). The full wording stays in CONNECT_MODES.action / blurb. */
export const CONNECT_TAB_LABELS: Record<ConnectMode, string> = { connect: "Connect", sample: "Sample", sim: "Fantasy Sim" };

/** Web deep link into a Quick Fantasy Sim game (ads, onboarding). The app twin is fantasygmlab://gm-game?quickstart=1. */
export const SIM_QUICKSTART_PATH = "/gm-game?quickstart=1";
