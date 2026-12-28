import { registerAccountCacheReset } from './accountCaches';
import { api } from './api';
import { createDeskStore } from './deskStore';
import type { DeskGlance } from './deskTypes';
import { userStorage } from './userStorage';

/** The app's one Desk store: the Desk screen, the Moves tab and the Desk's pages all read it, so a check-off shows everywhere at once. */
export const deskStore = createDeskStore({
  fetchGlance: () => api.getLeaguesGlance() as unknown as Promise<DeskGlance>,
  fetchMoves: () => api.getDeskMoves(),
  fetchLive: () => api.getDeskLive(),
  postDone: (id, done) => api.setDeskMoveDone(id, done),
  storage: { get: (k) => userStorage.get(k), set: (k, v) => userStorage.set(k, v) },
});

registerAccountCacheReset(() => deskStore.reset());
