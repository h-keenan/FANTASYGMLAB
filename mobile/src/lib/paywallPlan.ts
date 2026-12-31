/**
 * The Paywall shows its plans and prices as soon as the store has answered. What it must never do is start a store purchase for
 * a signed-in person who might already be Pro (a web subscriber): a second subscription would charge them twice. So the plan
 * is checked when Buy is tapped (`buyCheckResult`): a known Free plan goes on, a known Pro plan stops (the screen turns into the
 * subscriber view), and a failed check asks again. A person who really is Free must always be able to buy (the store review
 * depends on it), so a check that keeps failing never traps them: after FAILED_READS_BEFORE_PLANS misses the purchase goes on,
 * and the Paywall says the plan could not be checked. That is the same rule as before: never a purchase for a plan that is
 * unread, except after two failed reads.
 */
export const FAILED_READS_BEFORE_PLANS = 2;

export type PaywallPlanRead = "pending" | "known" | "failed";

export type PaywallBuyState =
  | "plans" // plan known (or nobody to read it for): normal plans and buy button
  | "wait" // the first plan read is still running: no buy button yet
  | "retry" // the plan read failed: Try again, no buy button
  | "plans_unconfirmed"; // the read kept failing: plans show with a note, so a Free person is never stuck

export function paywallBuyState(input: { isGuest: boolean; read: PaywallPlanRead; failedReads: number }): PaywallBuyState {
  // A guest has no account to read a plan for; their buy button asks them to create one first.
  if (input.isGuest) return "plans";
  if (input.read === "known") return "plans";
  if (input.read === "pending") return "wait";
  return input.failedReads >= FAILED_READS_BEFORE_PLANS ? "plans_unconfirmed" : "retry";
}

export type BuyCheck =
  | "buy" // go on to the store
  | "already_pro" // the account is Pro: no purchase, show the subscriber view
  | "ask_again"; // the plan could not be read yet: say so, do not buy

/** The decision at the moment Buy is tapped, from a plan read that has just finished (not from older state). */
export function buyCheckResult(input: { isGuest: boolean; read: "known" | "failed"; isPro: boolean; failedReads: number }): BuyCheck {
  if (input.isGuest) return "buy";
  if (input.read === "known") return input.isPro ? "already_pro" : "buy";
  return input.failedReads >= FAILED_READS_BEFORE_PLANS ? "buy" : "ask_again";
}

/** How long Buy waits for the plan read before it counts as a failed read. */
export const PLAN_CHECK_TIMEOUT_MS = 8000;
export const PLAN_CHECKING_TEXT = "Checking your plan";
export const PLAN_CHECK_FAILED_TEXT = "We could not check your plan. Try again in a moment.";
export const PLAN_UNCONFIRMED_NOTE = "We could not check your current plan. If you already subscribe on the website, you do not need to buy again here.";
