import { trackEvent } from './analytics';
import { createMilestoneAnalytics } from './milestoneAnalyticsCore';

export { checkoutIntervalOf } from './milestoneAnalyticsCore';
export type { CheckoutInterval, PaywallTier } from './milestoneAnalyticsCore';

const milestones = createMilestoneAnalytics(trackEvent);

export const trackSignupStarted = milestones.trackSignupStarted;
export const trackLoginCompleted = milestones.trackLoginCompleted;
export const trackPremiumViewed = milestones.trackPremiumViewed;
export const trackPremiumCtaClicked = milestones.trackPremiumCtaClicked;
export const trackCheckoutStarted = milestones.trackCheckoutStarted;
export const trackCheckoutCompleted = milestones.trackCheckoutCompleted;
export const trackCheckoutCancelled = milestones.trackCheckoutCancelled;
