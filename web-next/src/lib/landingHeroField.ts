import { motionSafeScrollBehavior } from "@/lib/scrollBehavior";

/**
 * The front page's Sleeper username field. One id on every stage the field passes through (the server-rendered card, the card that
 * waits for sign-in state, and the real connect form), so:
 *  - text typed before the page finished loading is carried into the next stage instead of lost (readLandingDraft), and
 *  - a link, the sticky button or a #get-started arrival can put the cursor in it (focusLandingField) whichever stage is on screen.
 */
export const LANDING_USERNAME_ID = "landing-username";
export const LANDING_USERNAME_HELP_ID = "landing-username-help";

function field(): HTMLInputElement | null {
  if (typeof document === "undefined") return null;
  const el = document.getElementById(LANDING_USERNAME_ID);
  return el instanceof HTMLInputElement ? el : null;
}

/** What the visitor already typed into the field on screen, and whether the cursor is in it. Read while rendering the next stage, before the old one leaves. */
export function readLandingDraft(): { value: string; focused: boolean } {
  const el = field();
  if (!el) return { value: "", focused: false };
  return { value: el.value, focused: document.activeElement === el };
}

/** Bring the form into view and put the cursor in the field. The field is at the top of the page, so this is a short move. */
export function focusLandingField(): void {
  const el = field();
  if (!el) return;
  el.closest("[data-landing-connect]")?.scrollIntoView?.({ behavior: motionSafeScrollBehavior(), block: "nearest" });
  el.focus({ preventScroll: true });
}
