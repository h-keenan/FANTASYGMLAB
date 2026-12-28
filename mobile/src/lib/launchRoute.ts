/**
 * Which screen the signed-in stack opens on at cold start.
 *
 * The app opens on The Desk (the Desk draws from its saved read, so it needs none of Home's requests first). Leagues, the old
 * Home page, is the Leagues tab. Pure (no react-native imports) so it runs under node --test.
 */

export type LaunchRoute =
  | { name: 'Desk' }
  | { name: 'Home' }
  | { name: 'Onboarding' };

export interface LaunchRouteInput {
  signedIn: boolean;
  /** null while the flag is still being read. */
  onboardingComplete: boolean | null;
  /** A lapsed trial whose "your trial ended" page has not been shown yet: Home owns that redirect, so it must run first. */
  trialLapseUnseen: boolean;
  /** A tapped push is waiting or was just routed: it opens its own target, never this default. */
  pendingPushTap: boolean;
  /** Showcase / privacy mode keeps today's behaviour. */
  showcaseMode: boolean;
}

export function decideLaunchRoute(input: LaunchRouteInput): LaunchRoute {
  if (input.signedIn && input.onboardingComplete === false) return { name: 'Onboarding' };
  if (!input.signedIn || input.onboardingComplete !== true) return { name: 'Home' };
  // A lapsed trial's page, a tapped push and Showcase mode keep opening through Home (it owns those redirects).
  if (input.showcaseMode || input.trialLapseUnseen || input.pendingPushTap) return { name: 'Home' };
  // Everyone else, with or without leagues, opens The Desk.
  return { name: 'Desk' };
}

/** The Dashboard says this league is gone or not the user's (404 / 403 / 410): treat the stored last league as stale. */
export function isStaleLeagueError(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return status === 404 || status === 403 || status === 410;
}
