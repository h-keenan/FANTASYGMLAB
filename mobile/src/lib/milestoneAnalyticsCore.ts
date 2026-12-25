/**
 * Account and checkout milestone events, the same event names and prop shapes web-next sends (see
 * web-next/src/context/AuthContext.tsx and components/PremiumContent.tsx) so the Founder Analytics report can split
 * them by `platform`. Props are fixed tokens only (tier, interval, signup_method, source_surface): never an email,
 * name, token, price, product id or store receipt.
 *
 * What the app can truthfully report: checkout runs through the App Store / Play Store sheet (RevenueCat), not
 * Stripe. `checkout_started` means the store sheet is being opened; `checkout_completed` means the store reported the
 * purchase as done on this device (client-observed; web's checkout_completed is derived from the Stripe webhook);
 * `premium_checkout_cancelled` is the user closing the store sheet (web has no equivalent signal for embedded Stripe).
 * Pure factory (no React Native imports) so `node --test` can cover it; analytics.ts binds it to trackEvent.
 */
export type MilestoneTrack = (event: string, props?: Record<string, unknown>) => void;

export type CheckoutTier = 'pro' | 'front_office';
export type CheckoutInterval = 'monthly' | 'annual' | 'unspecified';
export type PaywallTier = 'free' | 'pro';

/** Store-purchase surface marker so store checkouts are distinguishable from web Stripe checkouts. */
export const STORE_CHECKOUT_SURFACE = 'store_purchase';

/** RevenueCat package type / identifier to the interval token web uses ("monthly" | "annual"). */
export function checkoutIntervalOf(packageType: string | null | undefined, identifier?: string | null): CheckoutInterval {
  const type = String(packageType ?? '').toUpperCase();
  const id = String(identifier ?? '').toLowerCase();
  if (type === 'ANNUAL' || id === 'annual' || id === '$rc_annual') return 'annual';
  if (type === 'MONTHLY' || id === 'monthly' || id === '$rc_monthly') return 'monthly';
  return 'unspecified';
}

export function createMilestoneAnalytics(track: MilestoneTrack) {
  const checkoutProps = (interval: CheckoutInterval, tier: CheckoutTier) => ({
    tier,
    interval,
    source_surface: STORE_CHECKOUT_SURFACE,
  });
  return {
    /** Email sign-up submitted and a confirmation email is pending (web: signUp without a session). */
    trackSignupStarted(): void {
      track('signup_started', { signup_method: 'email' });
    },
    /** Successful email + password sign-in (web: signIn). */
    trackLoginCompleted(): void {
      track('login_completed');
    },
    /** Pro page / paywall opened; tier is the viewer's CURRENT plan, as on web. */
    trackPremiumViewed(tier: PaywallTier): void {
      track('premium_viewed', { tier });
    },
    /** Plan purchase button tapped (web: premium_cta_clicked). */
    trackPremiumCtaClicked(interval: CheckoutInterval, tier: CheckoutTier = 'pro'): void {
      track('premium_cta_clicked', checkoutProps(interval, tier));
    },
    /** Store purchase sheet about to open (web: checkout_started once the Stripe session exists). */
    trackCheckoutStarted(interval: CheckoutInterval, tier: CheckoutTier = 'pro'): void {
      track('checkout_started', checkoutProps(interval, tier));
    },
    /** Store reported the purchase as completed on this device. */
    trackCheckoutCompleted(interval: CheckoutInterval, tier: CheckoutTier = 'pro'): void {
      track('checkout_completed', checkoutProps(interval, tier));
    },
    /** User closed the store purchase sheet without buying. */
    trackCheckoutCancelled(interval: CheckoutInterval, tier: CheckoutTier = 'pro'): void {
      track('premium_checkout_cancelled', checkoutProps(interval, tier));
    },
  };
}
