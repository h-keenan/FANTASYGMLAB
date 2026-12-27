import type { BottomTab } from "@/lib/bottomNav";
import { pathOwnsBottomStack, pathOwnsPhoneChrome } from "@/lib/bottomNav";
import { PAGE_TITLE_BY_SEGMENT } from "@/lib/navDestinations";
import { DESK_PATH, LEARN_PATH } from "@/lib/retiredRoutes";

/**
 * Pure logic for the site-wide phone shell (Phase B of docs/mobile-ux-plan-2026-11.md):
 * the feature flag, the tab lists, route -> tab mapping and the standard
 * header's back target. Rendered by components/AppShellBar.tsx and
 * components/ShellHeader.tsx.
 */

export const SHELL_NAV_STORAGE_KEY = "fgl:nav";

/**
 * Rollout flag. Order of precedence:
 *  1. env NEXT_PUBLIC_BOTTOM_NAV=off is the kill switch: off for everyone, no override.
 *  2. ?nav=bottom turns it on, ?nav=off turns it off; either is remembered (localStorage "fgl:nav").
 *  3. a remembered choice.
 *  4. otherwise ON for every signed-in user (coridian_ 2026-11-14, UI pass 5 D4: the shell is the phone header + pill for
 *     everyone; the legacy header wrapped its icons onto a second row on Trade Hub and League Rankings). The old staged
 *     rollout is still available as NEXT_PUBLIC_BOTTOM_NAV=founder (founder/owner account only).
 *  The legacy header + orb are reachable only through the switch: env off (everyone), or ?nav=off (that browser).
 */
export function shellNavEnabled(opts: { env?: string | null; queryNav?: string | null; stored?: string | null; isFounder: boolean }): boolean {
  const env = (opts.env ?? "on").toLowerCase();
  if (env === "off" || env === "0" || env === "false") return false;
  if (opts.queryNav === "bottom") return true;
  if (opts.queryNav === "off") return false;
  if (opts.stored === "bottom") return true;
  if (opts.stored === "off") return false;
  if (env === "founder") return opts.isFounder;
  return true;
}

/** Whether a query value should be remembered (only the two real choices). */
export function shellNavQueryToStore(queryNav: string | null | undefined): "bottom" | "off" | null {
  return queryNav === "bottom" || queryNav === "off" ? queryNav : null;
}

export type ShellContext = { leagueId: string | null; leagueName: string };

/**
 * The league the shell should treat as current. League pages carry it in the path (`/x/[leagueId]`); the
 * few account-wide pages reached from inside a league (Trade History) carry it as `?league=` so the bar,
 * title and back target stay in the league instead of silently switching to the outside-league tabs.
 */
export function shellLeagueContext(pathLeagueId: string | null | undefined, search: { get(key: string): string | null }, unnamed: string): ShellContext {
  const leagueId = pathLeagueId || search.get("league") || null;
  return { leagueId, leagueName: search.get("name") || (leagueId ? unnamed : "") };
}

export type ShellCurrentLeague = { id: string; name: string } | null;
export type ShellTabOptions = {
  /** The league Team / Trades / Players act on: the one in the path, else the last one opened. Null with no league. */
  current?: ShellCurrentLeague;
  /** The Beginner Desk: Desk, My team, Learn, More. Everything else stays reachable through More. */
  beginner?: boolean;
};

/** The league's own page of a section, or the bare section route (which resolves the league, or shows the connect state). */
export function sectionHref(segment: "my-team" | "trade-hub" | "players", current: ShellCurrentLeague | undefined): string {
  if (!current) return `/${segment}`;
  return `/${segment}/${encodeURIComponent(current.id)}?name=${encodeURIComponent(current.name || current.id)}`;
}

/**
 * THE bottom bar, the same on every screen (founder, 2026-12-27): Desk, Team, Trades, Players, More. Team, Trades and
 * Players act on the current league; with none they open the connect state. The Beginner Desk has Desk, My team, Learn, More.
 */
export function shellTabs(ctx: ShellContext, opts: ShellTabOptions = {}): BottomTab[] {
  const current: ShellCurrentLeague = ctx.leagueId ? { id: ctx.leagueId, name: ctx.leagueName } : (opts.current ?? null);
  if (opts.beginner) {
    return [
      { key: "desk", label: "Desk", glyph: "home", href: DESK_PATH },
      { key: "team", label: "My team", glyph: "team", href: sectionHref("my-team", current) },
      { key: "learn", label: "Learn", glyph: "news", href: LEARN_PATH },
      { key: "more", label: "More", glyph: "more" },
    ];
  }
  return [
    { key: "desk", label: "Desk", glyph: "home", href: DESK_PATH },
    { key: "team", label: "Team", glyph: "team", href: sectionHref("my-team", current) },
    { key: "trades", label: "Trades", glyph: "trades", href: sectionHref("trade-hub", current) },
    { key: "players", label: "Players", glyph: "players", href: sectionHref("players", current) },
    { key: "more", label: "More", glyph: "more" },
  ];
}

const SEGMENT_TAB: Record<string, string> = {
  desk: "desk",
  leagues: "desk", // Manage leagues and Exposure belong to the Desk
  portfolio: "desk", // retired route: redirects to /leagues#standing
  dashboard: "desk", // a league's own Today opens from the Desk
  alerts: "desk",
  "my-team": "team",
  matchup: "team",
  waivers: "team",
  "gm-plan": "team",
  "fantasy-sim": "team",
  "gm-targets": "team",
  "team-situation": "team",
  "draft-center": "team",
  "live-draft": "team",
  players: "players",
  "player-compare": "players",
  "college-scouting": "players",
  "trade-hub": "trades",
  "trade-finder": "trades",
  "trade-analyzer": "trades",
  "trade-offer": "trades",
  "trade-history": "trades",
  learn: "learn",
};

/** The lit tab for a path. Anything that is not a tab's own section lights More. */
export function shellActiveTab(pathname: string | null | undefined, _inLeague?: boolean, beginner = false): string {
  const segment = (pathname || "").split("/").filter(Boolean)[0] ?? "";
  if (segment === "") return "desk";
  const tab = SEGMENT_TAB[segment] ?? "more";
  if (beginner && (tab === "trades" || tab === "players")) return "more"; // those pages are in More for the Beginner Desk
  return tab;
}

/** Paths where the shell bar can render: signed in, not the onboarding "/" flow... except outside a league "/" is Home. */
export function shellBarVisible(opts: { enabled: boolean; signedIn: boolean; pathname: string | null | undefined; gameStackShown?: boolean }): boolean {
  if (!opts.enabled || !opts.signedIn) return false;
  const p = opts.pathname || "";
  if (pathOwnsBottomStack(p, opts.gameStackShown ?? true)) return false; // the game has its own orb and bar
  if (p === "/") return false; // sign-in / onboarding / paywall / import flow
  return true;
}

const TAB_ROOT_SEGMENTS = new Set(["desk", "learn", "dashboard", "my-team", "trade-hub", "players", "league-rankings", "news", "leagues"]);
const PARENT_SEGMENT: Record<string, string> = {
  "trade-finder": "trade-hub",
  "trade-analyzer": "trade-hub",
  "trade-offer": "trade-hub",
  "fantasy-sim": "gm-plan",
  "player-compare": "players",
  "trade-history": "trade-hub",
};

/** The standard header's back target: the parent page's name, so "Players" is said on a player page. Null on a tab root. */
export function shellParent(pathname: string | null | undefined, ctx: ShellContext): { label: string; href: string } | null {
  const segment = (pathname || "").split("/").filter(Boolean)[0] ?? "";
  const parts = (pathname || "").split("/").filter(Boolean);
  const playerPage = segment === "players" && parts.length > 2; // /players/{league}/{player}: Players is its parent
  if (!segment || (TAB_ROOT_SEGMENTS.has(segment) && !playerPage) || pathOwnsPhoneChrome(pathname)) return null;
  const q = ctx.leagueId ? `?name=${encodeURIComponent(ctx.leagueName || ctx.leagueId)}` : "";
  const id = ctx.leagueId ? encodeURIComponent(ctx.leagueId) : "";
  if (playerPage && ctx.leagueId) return { label: PAGE_TITLE_BY_SEGMENT.players ?? "Players", href: `/players/${id}${q}` };
  const parentSeg = PARENT_SEGMENT[segment];
  if (parentSeg && ctx.leagueId) {
    return { label: PAGE_TITLE_BY_SEGMENT[parentSeg] ?? "Back", href: `/${parentSeg}/${id}${q}` };
  }
  if (ctx.leagueId) return { label: PAGE_TITLE_BY_SEGMENT.dashboard ?? "Today", href: `/dashboard/${id}${q}` };
  return { label: "The Desk", href: DESK_PATH };
}

/** DOM id of the page-aware action strip slot that sits above the tab bar. */
export const SHELL_ACTION_SLOT_ID = "shell-action-slot";
