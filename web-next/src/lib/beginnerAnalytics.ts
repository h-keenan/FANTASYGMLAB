import { trackUse } from './analytics';
import { createBeginnerAnalytics } from './beginnerWeeklyAnalytics';

const beginner = createBeginnerAnalytics((feature, action, options) => trackUse(feature, action, options));

export const trackWeeklyViewed = beginner.trackWeeklyViewed;
export const trackWeeklyItemTapped = beginner.trackWeeklyItemTapped;
export const trackTermHelpOpened = beginner.trackTermHelpOpened;
export const resetBeginnerAnalytics = beginner.reset;
