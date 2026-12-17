import { registerAccountCacheReset } from './accountCaches';
import { api } from './api';
import { getCurrentAuthScopeUserId } from './authScope';
import { createGlanceCache } from './glanceCache';
import { userStorage } from './userStorage';

/** The app's single glance cache: shared by the launch-time warm-up and the My Leagues section. */
export const glanceCache = createGlanceCache({
  store: userStorage,
  fetchGlance: () => api.getLeaguesGlance(),
  getUserId: getCurrentAuthScopeUserId,
});

registerAccountCacheReset(() => glanceCache.reset());
