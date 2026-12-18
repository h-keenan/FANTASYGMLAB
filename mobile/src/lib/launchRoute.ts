/**
 * Which screen the signed-in stack opens on at cold start.
 *
 * Home used to be the only answer, so Today's requests waited for Home's /v1/me + saved_leagues round trips and its
 * auto-jump. A returning user now opens the last league's Dashboard directly (the id is known from device storage);
 * Home stays reachable from the Dashboard header. Pure (no react-native imports) so it runs under node --test.
 */

export type LaunchRoute =
  | { name: 'Home' }
  | { name: 'Onboarding' }
  | { name: 'Dashboard'; params: { leagueId: string; leagueName: string; fromLaunch: true } };

export interface LaunchRouteInput {
  signedIn: boolean;
  /** null while the flag is still being read. */
  onboardingComplete: boolean | null;
  /** The stored last league, as read from storage (any shape: it is validated here). */
  lastLeague: unknown;
  /** A lapsed trial whose "your trial ended" page has not been shown yet: Home owns that redirect, so it must run first. */
  trialLapseUnseen: boolean;
  /** A tapped push is waiting or was just routed: it opens its own target, never this default. */
  pendingPushTap: boolean;
  /** Showcase / privacy mode keeps today's behaviour. */
  showcaseMode: boolean;
}

function validLastLeague(value: unknown): { leagueId: string; leagueName: string } | null {
  if (!value || typeof value !== 'object') return null;
  const { leagueId, leagueName } = value as { leagueId?: unknown; leagueName?: unknown };
  if (typeof leagueId !== 'string' || leagueId.trim() === '') return null;
  return { leagueId, leagueName: typeof leagueName === 'string' && leagueName.trim() !== '' ? leagueName : 'League' };
}

export function decideLaunchRoute(input: LaunchRouteInput): LaunchRoute {
  if (input.signedIn && input.onboardingComplete === false) return { name: 'Onboarding' };
  if (!input.signedIn || input.onboardingComplete !== true) return { name: 'Home' };
  if (input.showcaseMode || input.trialLapseUnseen || input.pendingPushTap) return { name: 'Home' };
  const last = validLastLeague(input.lastLeague);
  if (!last) return { name: 'Home' };
  return { name: 'Dashboard', params: { ...last, fromLaunch: true } };
}

/** The Dashboard says this league is gone or not the user's (404 / 403 / 410): treat the stored last league as stale. */
export function isStaleLeagueError(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return status === 404 || status === 403 || status === 410;
}
