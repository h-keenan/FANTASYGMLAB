import { trackUse } from './analytics';
import { createBeginnerAnalytics } from './beginnerWeeklyAnalytics';
import { createBridgeAnalytics } from './beginnerBridgeAnalytics';

const beginner = createBeginnerAnalytics((feature, action, options) => trackUse(feature, action, options));

export const trackWeeklyViewed = beginner.trackWeeklyViewed;
export const trackWeeklyItemTapped = beginner.trackWeeklyItemTapped;
export const trackTermHelpOpened = beginner.trackTermHelpOpened;
export const resetBeginnerAnalytics = beginner.reset;

const bridge = createBridgeAnalytics((feature, action, options) => trackUse(feature, action, options));

export const trackBridgeCardViewed = bridge.trackBridgeCardViewed;
export const trackBridgeCardTapped = bridge.trackBridgeCardTapped;
export const trackSwitchOffered = bridge.trackSwitchOffered;
export const trackSwitchAccepted = bridge.trackSwitchAccepted;
export const trackSwitchDismissed = bridge.trackSwitchDismissed;
