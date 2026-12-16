import AsyncStorage from '@react-native-async-storage/async-storage';

import { SWITCH_DISMISSED_KEY, SWITCH_OFFER_KEY } from './beginnerBridge';

/**
 * Device storage for the "Switch to the full tools?" offer (rules live in lib/beginnerBridge.ts; web twin is
 * lib/bridgeOffer.ts with localStorage). A real league connect leaves a timestamp; the prompt on Today reads it. Best
 * effort throughout: when storage fails the prompt simply does not appear.
 */
export async function noteRealLeagueConnected(now: number = Date.now()): Promise<void> {
  try {
    if ((await AsyncStorage.getItem(SWITCH_DISMISSED_KEY)) === '1') return;
    await AsyncStorage.setItem(SWITCH_OFFER_KEY, String(now));
  } catch {
    // Storage unavailable: no offer.
  }
}

export async function readSwitchOffer(): Promise<{ stamp: string | null; dismissed: boolean }> {
  try {
    const [stamp, dismissed] = await Promise.all([AsyncStorage.getItem(SWITCH_OFFER_KEY), AsyncStorage.getItem(SWITCH_DISMISSED_KEY)]);
    return { stamp, dismissed: dismissed === '1' };
  } catch {
    return { stamp: null, dismissed: true };
  }
}

/** Answered either way: the offer is spent. Dismissing is remembered so it is never asked again. */
export async function settleSwitchOffer(dismissed: boolean): Promise<void> {
  try {
    await AsyncStorage.removeItem(SWITCH_OFFER_KEY);
    if (dismissed) await AsyncStorage.setItem(SWITCH_DISMISSED_KEY, '1');
  } catch {
    // Best effort.
  }
}
