import AsyncStorage from '@react-native-async-storage/async-storage';

import { findTeam } from './onboardingFlow';

/**
 * The favorite NFL team picked in onboarding. Local only (this install): no backend, no account field. Web twin:
 * web-next/src/lib/favoriteTeam.ts (localStorage). The stored value is a team code from the shared team list.
 */
export const FAVORITE_TEAM_KEY = 'fgl:favorite-team:v1';

export async function readFavoriteTeam(): Promise<string | null> {
  try {
    return findTeam(await AsyncStorage.getItem(FAVORITE_TEAM_KEY))?.code ?? null;
  } catch {
    return null;
  }
}

export async function writeFavoriteTeam(code: string | null): Promise<void> {
  try {
    const team = findTeam(code);
    if (team) await AsyncStorage.setItem(FAVORITE_TEAM_KEY, team.code);
    else await AsyncStorage.removeItem(FAVORITE_TEAM_KEY);
  } catch {
    // Best effort: storage can be blocked.
  }
}
