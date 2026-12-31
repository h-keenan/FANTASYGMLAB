/**
 * A purchase can finish outside the Paywall: a parent approves an Ask to Buy request hours later, or a purchase is made on
 * another device. RevenueCat then reports new customer info, and this watcher turns "Free before, Pro now" into one step: ask
 * the server to confirm the plan (so the account unlocks without waiting for a webhook), then announce the plan change so every
 * screen reloads. No restart is needed. Pure (no react-native) so `node --test` covers it; lib/revenuecat.ts binds it to the SDK.
 */
import { PRO, isAtLeast, type EntitlementTier } from './entitlementTier.ts';

export interface LatePlanDeps {
  /** Ask the server to read this account's purchases. May fail; never blocks the announcement. */
  sync: () => Promise<unknown>;
  /** The shared "plan changed" step (lib/planChange.ts). */
  announce: () => void;
}

export function createLatePlanWatcher(deps: LatePlanDeps) {
  let last: EntitlementTier | null = null;
  return {
    /** The tier at start-up: the first value seen, never announced. */
    seed(tier: EntitlementTier): void {
      if (last === null) last = tier;
    },
    /** A purchase or restore helper already handled this tier itself, so a listener call for it is not "late". */
    record(tier: EntitlementTier): void {
      last = tier;
    },
    /** The SDK's customer-info listener. Returns true when it announced a late Pro. */
    async onTier(tier: EntitlementTier): Promise<boolean> {
      const before = last;
      last = tier;
      if (before === null || isAtLeast(before, PRO) || !isAtLeast(tier, PRO)) return false;
      try {
        await deps.sync();
      } catch {
        // The server could not be reached now: the app-start / foreground check (syncPurchasesIfStoreSaysPro) tries again.
      }
      deps.announce();
      return true;
    },
  };
}
