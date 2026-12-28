import { useSyncExternalStore } from 'react';

import { isOffline, subscribeConnectivity } from './connectivity';

/** True while the app believes it is offline (see lib/connectivity.ts). */
export function useOffline(): boolean {
  return useSyncExternalStore(
    (notify) => subscribeConnectivity(() => notify()),
    isOffline,
    isOffline,
  );
}
