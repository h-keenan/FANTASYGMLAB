/**
 * Free-trial length for a store product, read from what RevenueCat actually
 * returns for it (never hardcoded), so the paywall only promises a trial the
 * store will really grant. Structurally typed against react-native-purchases'
 * `PurchasesStoreProduct` so this file stays free of react-native imports and
 * runs under the plain `node --test` convention (see entitlementTier.ts).
 *
 * - App Store: a free trial is an `introPrice` with price 0.
 * - Google Play: a free trial is the default subscription option's
 *   `freePhase` (Play's introPrice can be null even when a trial exists).
 */
export interface TrialSourceProduct {
  introPrice?: { price: number; periodUnit: string; periodNumberOfUnits: number } | null;
  defaultOption?: { freePhase?: { billingPeriod: { unit: string; value: number } } | null } | null;
}

export interface FreeTrial {
  /** e.g. "3-day" — ready for "Start 3-day free trial". */
  lengthLabel: string;
}

const UNIT_LABELS: Record<string, string> = {
  DAY: 'day',
  WEEK: 'week',
  MONTH: 'month',
  YEAR: 'year',
};

function label(unit: string, count: number): string | null {
  const word = UNIT_LABELS[unit];
  if (!word || !Number.isFinite(count) || count <= 0) return null;
  return `${count}-${word}`;
}

export function freeTrialFor(product: TrialSourceProduct | null | undefined): FreeTrial | null {
  if (!product) return null;
  const intro = product.introPrice;
  if (intro && intro.price === 0) {
    const l = label(intro.periodUnit, intro.periodNumberOfUnits);
    if (l) return { lengthLabel: l };
  }
  const free = product.defaultOption?.freePhase;
  if (free) {
    const l = label(free.billingPeriod.unit, free.billingPeriod.value);
    if (l) return { lengthLabel: l };
  }
  return null;
}

/**
 * Mirrors RevenueCat's INTRO_ELIGIBILITY_STATUS without importing it (this file stays node-testable):
 *   eligible    ELIGIBLE: this store account can still use the free trial.
 *   ineligible  INELIGIBLE: the store account already used it (iOS gives one trial per Apple ID).
 *   no_offer    NO_INTRO_OFFER_EXISTS: the product has no intro offer at all, so there is nothing to say.
 *   unknown     UNKNOWN / no answer.
 */
export type IntroEligibility = 'eligible' | 'ineligible' | 'no_offer' | 'unknown';

/**
 * The trial to advertise to THIS user, or null. A store product can carry a free
 * intro offer the user already used, so product data alone is not enough:
 * - iOS: `introPrice` is present whether or not the Apple ID is still eligible,
 *   so require RevenueCat to report 'eligible' (unknown/ineligible show no trial).
 * - Android: Play already resolves `defaultOption` to the best offer this account
 *   is eligible for, and the SDK reports eligibility as unknown, so trust the
 *   free phase unless eligibility is explicitly 'ineligible'.
 */
export function freeTrialForUser(
  product: TrialSourceProduct | null | undefined,
  eligibility: IntroEligibility | undefined,
  platform: string,
): FreeTrial | null {
  const trial = freeTrialFor(product);
  if (!trial) return null;
  if (eligibility === 'ineligible' || eligibility === 'no_offer') return null;
  if (platform === 'ios') return eligibility === 'eligible' ? trial : null;
  return trial;
}

/**
 * What to tell the person about a trial, kept apart so no state is ever shown as another:
 *   offer   they can have it: show the length and the price after it.
 *   used    the store says this account already used it: say so plainly.
 *   check   the product has a trial but the store would not say if this account can have it: never promise it.
 *   none    no trial to talk about.
 */
export type TrialStatus =
  | { kind: 'offer'; trial: FreeTrial }
  | { kind: 'used' }
  | { kind: 'check' }
  | { kind: 'none' };

export function trialStatusFor(
  product: TrialSourceProduct | null | undefined,
  eligibility: IntroEligibility | undefined,
  platform: string,
): TrialStatus {
  const listed = freeTrialFor(product);
  if (!listed) return { kind: 'none' };
  const offer = freeTrialForUser(product, eligibility, platform);
  if (offer) return { kind: 'offer', trial: offer };
  if (eligibility === 'ineligible') return { kind: 'used' };
  if (eligibility === 'no_offer') return { kind: 'none' };
  return { kind: 'check' };
}

/** "7 days free, then $19.99/yr". Length and price come from the store product, never typed here. */
export function trialOfferLine(trial: FreeTrial, priceString: string, priceSuffix: string): string {
  const m = /^(\d+)-(day|week|month|year)$/.exec(trial.lengthLabel);
  const length = m ? `${Number(m[1])} ${m[2]}${Number(m[1]) === 1 ? '' : 's'}` : trial.lengthLabel;
  return `${length} free, then ${priceString}${priceSuffix}`;
}

/** The store account the trial is tied to, as people name it. */
function accountWord(platform: string): string {
  return platform === 'ios' ? 'Apple ID' : 'Google account';
}

/** The plain line for the used and check states; '' when there is nothing to say. */
export function trialStatusNote(status: TrialStatus, platform: string): string {
  if (status.kind === 'used') return `You've already used the free trial on this ${accountWord(platform)}.`;
  if (status.kind === 'check') return `${platform === 'ios' ? 'The App Store' : 'Google Play'} will show if a free trial applies when you subscribe.`;
  return '';
}

/** "Start 3-day free trial" */
export function trialCtaLabel(trial: FreeTrial): string {
  return `Start ${trial.lengthLabel} free trial`;
}

/** "Then $19.99/yr. Cancel anytime." using the store's own price string. */
export function thenPriceLine(priceString: string, suffix: string): string {
  return `Then ${priceString}${suffix}. Cancel anytime.`;
}

/** "Trial ends Oct 25" for a still-future ISO date, else "". */
export function trialEndLabel(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return '';
  const end = new Date(iso);
  if (Number.isNaN(end.getTime()) || end.getTime() <= now.getTime()) return '';
  return `Trial ends ${end.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
}

/** Reads eligibility; any product the store answered "unknown" for (or a failed read) gets one more try after a pause. */
export async function resolveEligibility(
  read: () => Promise<Record<string, IntroEligibility>>,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<Record<string, IntroEligibility>> {
  let first: Record<string, IntroEligibility> = {};
  try {
    first = await read();
  } catch {
    first = {};
  }
  const entries = Object.values(first);
  if (entries.length > 0 && entries.every((value) => value !== 'unknown')) return first;
  await wait(1200);
  try {
    const second = await read();
    // Keep a definite first answer over an unknown second one.
    return { ...second, ...Object.fromEntries(Object.entries(first).filter(([, v]) => v !== 'unknown')) };
  } catch {
    return first;
  }
}
