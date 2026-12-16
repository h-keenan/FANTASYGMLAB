import { userStorage } from './userStorage';
import { SWITCH_DISMISSED_KEY, SWITCH_OFFER_KEY } from './beginnerBridge';

/**
 * Device storage (user-scoped, so it follows the account and is purged on sign-out) for the "Switch to the full tools?" offer (rules live in lib/beginnerBridge.ts; web twin is
 * lib/bridgeOffer.ts with localStorage). A real league connect leaves a timestamp; the prompt on Today reads it. Best
 * effort throughout: when storage fails the prompt simply does not appear.
 */
export async function noteRealLeagueConnected(now: number = Date.now()): Promise<void> {
  try {
    if ((await userStorage.get(SWITCH_DISMISSED_KEY)) === '1') return;
    await userStorage.set(SWITCH_OFFER_KEY, String(now));
  } catch {
    // Storage unavailable: no offer.
  }
}

export async function readSwitchOffer(): Promise<{ stamp: string | null; dismissed: boolean }> {
  try {
    const [stamp, dismissed] = await Promise.all([userStorage.get(SWITCH_OFFER_KEY), userStorage.get(SWITCH_DISMISSED_KEY)]);
    return { stamp, dismissed: dismissed === '1' };
  } catch {
    return { stamp: null, dismissed: true };
  }
}

/** Answered either way: the offer is spent. Dismissing is remembered so it is never asked again. */
export async function settleSwitchOffer(dismissed: boolean): Promise<void> {
  try {
    await userStorage.remove(SWITCH_OFFER_KEY);
    if (dismissed) await userStorage.set(SWITCH_DISMISSED_KEY, '1');
  } catch {
    // Best effort.
  }
}
