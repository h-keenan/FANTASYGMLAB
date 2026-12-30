/**
 * What Draft Center says when the server answers with a `reason` instead of the board (rankings or player data
 * not built yet). One rule for the website and the app, so both show the same note and the same Try again.
 */
export const DRAFT_CENTER_NOT_READY_TITLE = "Draft Center isn't ready yet";
export const DRAFT_CENTER_NOT_READY_SUBTITLE = "Try again in a bit.";
export const DRAFT_CENTER_NOT_READY_ACTION = "Try again";

/** True when the answer carries a reason and is not the Pro lock (the lock has its own card). */
export function draftCenterNotReady(answer: { reason?: string | null; is_premium?: boolean | null }): boolean {
  return Boolean(answer.reason) && answer.is_premium !== false;
}
