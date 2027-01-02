import { trackUse } from "./analytics";
import type { ImportProvider } from "./importAnalytics";

/**
 * Where people meet the connect form and what they do with it (2027-01-01): `feature_use` feature=connect_funnel.
 * Fixed tokens only, never a username, a name or a league id. The server treats this feature as "not engagement"
 * (modules/analytics_metrics.NON_ENGAGEMENT_FEATURES): it describes the way to connecting, not use of the product.
 *
 *   cta_clicked        source_surface = hero (Show me my team) | sticky | platform_link | header | public_page | plans (the button under the Free/Pro table)
 *   platform_selected  provider       = sleeper | espn | yahoo | mfl | fleaflicker
 *   leagues_found      result         = 0 | 1 | 2_3 | 4_plus   (how many leagues the username had)
 *
 * League lookups that found none also log league_import_failed reason=no_leagues, as the app does.
 */
export type ConnectCtaSurface = "hero" | "sticky" | "platform_link" | "header" | "public_page" | "plans";

export function trackConnectCta(surface: ConnectCtaSurface): void {
  trackUse("connect_funnel", "cta_clicked", { props: { source_surface: surface } });
}

export function trackConnectPlatform(provider: ImportProvider): void {
  trackUse("connect_funnel", "platform_selected", { props: { provider } });
}

export type LeagueCountBucket = "0" | "1" | "2_3" | "4_plus";

export function leagueCountBucket(count: number): LeagueCountBucket {
  if (!(count >= 1)) return "0";
  if (count === 1) return "1";
  return count <= 3 ? "2_3" : "4_plus";
}

export function trackLeaguesFound(count: number): void {
  trackUse("connect_funnel", "leagues_found", { props: { result: leagueCountBucket(count), provider: "sleeper" } });
}

/** Where a tracked public link to the connect form sat: the header's "Start free" is `public_header`, every page block is a public page. */
export function connectSurfaceOf(surface: string): ConnectCtaSurface {
  return surface === "public_header" ? "header" : "public_page";
}
