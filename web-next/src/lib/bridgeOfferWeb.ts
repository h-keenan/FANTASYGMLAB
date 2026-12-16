import { SWITCH_DISMISSED_KEY, SWITCH_OFFER_KEY } from "./beginnerBridge";

/**
 * Browser storage for the "Switch to the full tools?" offer (rules live in lib/beginnerBridge.ts; mobile twin is
 * lib/bridgeOffer.ts with AsyncStorage). A real league connect leaves a timestamp; the prompt on Today reads it. Best
 * effort throughout: storage can be blocked, and then the prompt simply does not appear.
 */
export function noteRealLeagueConnected(now: number = Date.now()): void {
  try {
    if (window.localStorage.getItem(SWITCH_DISMISSED_KEY) === "1") return;
    window.localStorage.setItem(SWITCH_OFFER_KEY, String(now));
  } catch {
    // Storage unavailable: no offer.
  }
}

export function readSwitchOffer(): { stamp: string | null; dismissed: boolean } {
  try {
    return { stamp: window.localStorage.getItem(SWITCH_OFFER_KEY), dismissed: window.localStorage.getItem(SWITCH_DISMISSED_KEY) === "1" };
  } catch {
    return { stamp: null, dismissed: true };
  }
}

/** Answered either way: the offer is spent. Dismissing is remembered so it is never asked again. */
export function settleSwitchOffer(dismissed: boolean): void {
  try {
    window.localStorage.removeItem(SWITCH_OFFER_KEY);
    if (dismissed) window.localStorage.setItem(SWITCH_DISMISSED_KEY, "1");
  } catch {
    // Best effort.
  }
}
