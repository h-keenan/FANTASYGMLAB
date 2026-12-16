import { errorClassOf, trackFeatureUse } from "./analytics";
import { noteRealLeagueConnected } from "./bridgeOfferWeb";

/**
 * League-import funnel events (league_import_started / _completed / _failed), one place for every provider.
 *
 * Why this exists (2026-12 reconciliation): the ESPN/Yahoo forms put the LEAGUE PROVIDER in the `platform` prop, which is the
 * device-platform field (web | ios | android) and is coerced to "web" by the server, so the provider was lost; Sleeper sent no
 * provider at all; a failed anonymous sign-in and every thrown error left no cause behind. Now every event carries
 * `provider` (sleeper | espn | yahoo | mfl | fleaflicker), failures carry a stable `reason` code plus an `error_class`
 * (http_401, network, ...) for thrown errors. Only fixed tokens leave the browser: never a username, league id, or message text.
 */

export type ImportProvider = "sleeper" | "espn" | "yahoo" | "mfl" | "fleaflicker";

const PROVIDERS: ReadonlySet<string> = new Set(["sleeper", "espn", "yahoo", "mfl", "fleaflicker"]);

export function importProviderOf(value: string | null | undefined): ImportProvider {
  const v = String(value ?? "").trim().toLowerCase();
  return (PROVIDERS.has(v) ? v : "sleeper") as ImportProvider;
}

/** Server reason codes are snake_case tokens; anything else (free text, a message) collapses to "other". */
export function sanitizeImportReason(reason: unknown): string {
  const r = String(reason ?? "").trim().toLowerCase();
  return /^[a-z0-9_]{1,40}$/.test(r) ? r : r ? "other" : "unavailable";
}

export function trackImportStarted(provider: ImportProvider): void {
  trackFeatureUse("league_import_started", { dedupe: false, props: { provider } });
}

export function trackImportFailed(provider: ImportProvider, reason: unknown, error?: unknown): void {
  trackFeatureUse("league_import_failed", {
    dedupe: false,
    props: {
      provider,
      reason: sanitizeImportReason(reason),
      ...(error !== undefined ? { error_class: errorClassOf(error) } : {}),
    },
  });
}

export function trackImportCompleted(provider: ImportProvider, leagueId: string): void {
  trackFeatureUse("league_import_completed", { leagueId, props: { provider } });
  // A real league is now connected: a beginner is offered the full tools once (components/SwitchToFullToolsPrompt.tsx).
  noteRealLeagueConnected();
}
