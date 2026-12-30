/**
 * Whether the Paywall may show its plans and buy button. A signed-in person whose plan has not been read yet might already be
 * Pro (a web subscriber), and a second store subscription would charge them twice, so while the plan is unknown there is no
 * buy button: a failed read shows Try again instead. But a person who really is Free must always be able to reach the plans (the
 * store review depends on it), so a read that keeps failing never traps them: after FAILED_READS_BEFORE_PLANS misses the plans
 * show anyway, with a plain note that the plan could not be checked.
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

export const PLAN_UNCONFIRMED_NOTE = "We could not check your current plan. If you already subscribe on the website, you do not need to buy again here.";
export const PLAN_RETRY_TEXT = "We could not check your plan, so plans are held back for a moment.";
