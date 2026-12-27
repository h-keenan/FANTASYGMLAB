import { freeTrialForUser, trialCtaLabel, type FreeTrial, type IntroEligibility, type TrialSourceProduct } from './freeTrial.ts';
import { PLANS_SUBSCRIBE_CTA } from './onboardingFlow.ts';

/**
 * Copy logic for the onboarding plans step (app). Pure, no react-native imports, so `node --test` covers it.
 * Nothing here knows a price, a period or a trial length: the caller passes what the store reports
 * (RevenueCat package, its price string, `freeTrialForUser`). A trial is mentioned only when the store says
 * this user can really have one (see lib/freeTrial.ts).
 */

const RENEWS: Record<string, string> = {
  '/yr': 'every year',
  '/mo': 'every month',
  '/wk': 'every week',
  '/2mo': 'every 2 months',
  '/3mo': 'every 3 months',
  '/6mo': 'every 6 months',
};

/** "every year" for the price suffix the paywall already derives from the package type ('' when unknown). */
export function renewsPhrase(priceSuffix: string): string {
  return RENEWS[priceSuffix] ?? '';
}

/** "7-day" -> "7 days", "1-month" -> "1 month". Falls back to the label as given. */
export function trialLengthPhrase(lengthLabel: string): string {
  const m = /^(\d+)-(day|week|month|year)$/.exec(lengthLabel);
  if (!m) return lengthLabel;
  const n = Number(m[1]);
  return `${n} ${m[2]}${n === 1 ? '' : 's'}`;
}

/** Where a subscriber cancels, by platform. */
export function manageSubscriptionPlace(platform: string): string {
  return platform === 'ios' ? 'your Apple ID settings' : 'Google Play';
}

/** The trial to advertise for this package and user, or null. Same rule as the Paywall screen. */
export function trialFor(
  product: TrialSourceProduct | null | undefined,
  eligibility: IntroEligibility | undefined,
  platform: string,
): FreeTrial | null {
  return freeTrialForUser(product, eligibility, platform);
}

/** Heading: names the trial only when there is one. */
export function plansTitle(trial: FreeTrial | null, fallback: string): string {
  return trial ? `Try Pro free for ${trialLengthPhrase(trial.lengthLabel)}` : fallback;
}

export function planCtaLabel(trial: FreeTrial | null): string {
  return trial ? trialCtaLabel(trial) : PLANS_SUBSCRIBE_CTA;
}

/**
 * The line under the button: the price and renewal after any trial, plus where to cancel.
 * "Free for 7 days, then $19.99/yr. Renews every year until you cancel. Cancel anytime in your Apple ID settings."
 */
export function termsLine(input: { priceString: string; priceSuffix: string; trial: FreeTrial | null; platform: string }): string {
  const price = `${input.priceString}${input.priceSuffix}`;
  const renews = renewsPhrase(input.priceSuffix);
  const lead = input.trial ? `Free for ${trialLengthPhrase(input.trial.lengthLabel)}, then ${price}.` : `${price}.`;
  const renewal = renews ? ` Renews ${renews} until you cancel.` : ' Renews until you cancel.';
  return `${lead}${renewal} Cancel anytime in ${manageSubscriptionPlace(input.platform)}.`;
}
