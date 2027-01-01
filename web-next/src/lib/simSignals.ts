// Twin file: web-next/src/lib/simSignals.ts and mobile/src/lib/simSignals.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// What the Fantasy Sim home already learned about your leagues (trade offers waiting, by league id), kept for the header switcher so its
// "needs you" dots reuse that answer instead of reading every league again. Empty until the home has read; module level on purpose (the home
// and the header live in different branches of the tree).
import { registerAccountCacheReset } from "./accountCaches.ts";

let offers: Record<string, number> = {};

/** The Sim home calls this each time its reads answer. */
export function publishHomeOffers(next: Record<string, number>): void {
  offers = next;
}

export function homeOffers(): Record<string, number> {
  return offers;
}

// The offers belong to one account: they are emptied when the signed-in account changes.
registerAccountCacheReset(() => {
  offers = {};
});
