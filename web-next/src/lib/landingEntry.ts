import { storeCurrentPathForReturnAfterSignIn } from "@/lib/protectedRouteReturn";

/**
 * The ONE way a signed-out visitor is sent from any page to the connect or sign-in step. The landing opens its connect section
 * (and the account form for sign-in) from these two hashes, scrolls to it, and an existing account returns to the stored page
 * after signing in (lib/protectedRouteReturn). Every public "Connect my league", "Create your account" and "Sign in" uses this.
 */
export const LANDING_CONNECT_PATH = "/#get-started";
export const LANDING_SIGNIN_PATH = "/#sign-in";

export type LandingEntry = "connect" | "signin";

export const landingEntryPath = (entry: LandingEntry): string => (entry === "signin" ? LANDING_SIGNIN_PATH : LANDING_CONNECT_PATH);

/** What the landing's location hash asks for, or null when it asks for nothing. */
export function landingEntryFromHash(hash: string): LandingEntry | null {
  if (hash === "#sign-in") return "signin";
  if (hash === "#get-started") return "connect";
  return null;
}

/** Remember where the person was going (default: this page) so signing in brings them back. Call just before navigating. */
export function rememberReturnPath(returnTo?: string): void {
  storeCurrentPathForReturnAfterSignIn(returnTo);
}

/**
 * A page that needs a session and finds none: remember where the visitor was going (default: this page), then send them to the
 * sign-in step. The one rule for the Sim lobby invite, Matchup, Draft, Rankings and every page that did a bare `replace("/")`.
 */
export function sendSignedOutVisitorToSignIn(router: { replace: (href: string) => void }, returnTo?: string): void {
  rememberReturnPath(returnTo);
  router.replace(LANDING_SIGNIN_PATH);
}
