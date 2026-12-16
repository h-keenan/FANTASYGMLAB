import { findTeam } from "./onboardingFlow";

/**
 * The favorite NFL team picked in onboarding. Local only (this browser): no backend, no account field. Mobile twin:
 * mobile/src/lib/favoriteTeam.ts (AsyncStorage). The stored value is a team code from the shared team list; anything
 * else reads as "none".
 */
export const FAVORITE_TEAM_KEY = "fgl:favorite-team:v1";

export function readFavoriteTeam(): string | null {
  try {
    return findTeam(window.localStorage.getItem(FAVORITE_TEAM_KEY))?.code ?? null;
  } catch {
    return null;
  }
}

export function writeFavoriteTeam(code: string | null): void {
  try {
    const team = findTeam(code);
    if (team) window.localStorage.setItem(FAVORITE_TEAM_KEY, team.code);
    else window.localStorage.removeItem(FAVORITE_TEAM_KEY);
  } catch {
    // Best effort: storage can be blocked.
  }
}
