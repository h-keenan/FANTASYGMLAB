/**
 * An under-13 answer to the date-of-birth question holds on that device, so closing the app or reloading the page and typing another
 * birthday does not get past it. Only the time of the answer is kept, never the date of birth. It ends after a day: a mistyped year must
 * not lock a grown-up (or a shared family phone) out for good, and trying again and again right away is what this stops.
 * Same file on app and web.
 */
export const AGE_BLOCK_KEY = "fgl:age-gate-blocked-at";
export const AGE_BLOCK_MS = 24 * 60 * 60 * 1000;

export function ageBlockActive(stored: string | null | undefined, now: number): boolean {
  const at = Number(stored);
  if (!stored || !Number.isFinite(at)) return false;
  // A clock set back (the answer lies in the future) keeps the block instead of ending it.
  return now - at < AGE_BLOCK_MS;
}

export const AGE_BLOCKED_MESSAGE = "You must be at least 13 years old to use FantasyDesk. Your date of birth was not saved.";
