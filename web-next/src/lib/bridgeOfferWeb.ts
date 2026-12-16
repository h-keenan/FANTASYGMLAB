import { userGet, userRemove, userSet } from "./userStorage";
import { SWITCH_DISMISSED_KEY, SWITCH_OFFER_KEY } from "./beginnerBridge";

/**
 * Browser storage (user-scoped, so it follows the account and is purged on sign-out) for the "Switch to the full tools?" offer (rules live in lib/beginnerBridge.ts; mobile twin is
 * lib/bridgeOffer.ts with AsyncStorage). A real league connect leaves a timestamp; the prompt on Today reads it. Best
 * effort throughout: storage can be blocked, and then the prompt simply does not appear.
 */
export function noteRealLeagueConnected(now: number = Date.now()): void {
  try {
    if (userGet(SWITCH_DISMISSED_KEY) === "1") return;
    userSet(SWITCH_OFFER_KEY, String(now));
  } catch {
    // Storage unavailable: no offer.
  }
}

export function readSwitchOffer(): { stamp: string | null; dismissed: boolean } {
  try {
    return { stamp: userGet(SWITCH_OFFER_KEY), dismissed: userGet(SWITCH_DISMISSED_KEY) === "1" };
  } catch {
    return { stamp: null, dismissed: true };
  }
}

/** Answered either way: the offer is spent. Dismissing is remembered so it is never asked again. */
export function settleSwitchOffer(dismissed: boolean): void {
  try {
    userRemove(SWITCH_OFFER_KEY);
    if (dismissed) userSet(SWITCH_DISMISSED_KEY, "1");
  } catch {
    // Best effort.
  }
}
