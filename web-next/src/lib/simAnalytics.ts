import { trackUse } from './analytics';
import { createSimAnalytics } from './simAnalyticsCore';

export type { SimStartSource } from './simAnalyticsCore';

const sim = createSimAnalytics(trackUse);

export const noteSimStartSource = sim.noteSimStartSource;
export const takeSimStartSource = sim.takeSimStartSource;
export const trackSimStarted = sim.trackSimStarted;
export const trackSimWeekAdvanced = sim.trackSimWeekAdvanced;
export const trackSimSeasonFinishedOnce = sim.trackSimSeasonFinishedOnce;
export const resetSimAnalytics = sim.reset;
