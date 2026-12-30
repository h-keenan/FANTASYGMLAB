import { useIsRestoring, useQuery } from '@tanstack/react-query';

import { api } from './api';
import { alertReadSync, currentAlertReadUserId } from './alertReads';
import { unreadReadAllowed } from './unreadAlertsRule';
import { queryKeys } from './queryKeys';

/** How long the unread count is trusted before a focused page asks again. */
export const UNREAD_ALERTS_STALE_MS = 60 * 1000;

/**
 * The league's unread alerts count: ONE read for the header bell and the app menu (same key, same function). It counts what the Today
 * Alerts section shows: the server's read state plus reads tapped on this phone that have not synced yet. Marking alerts read
 * invalidates this key (lib/useRosterAlerts.ts), so the next observer asks again.
 *
 * `active` says whether this caller may cause a read: only the focused page's header, or the open menu. Never for an imported league
 * (it has no alerts feed), and never while the saved cache is still being restored (the restored value is shown instead).
 */
export function useUnreadAlerts(leagueId: string | null | undefined, active: boolean): number {
  const isRestoring = useIsRestoring();
  const id = leagueId ?? '';
  const query = useQuery<number>({
    queryKey: queryKeys.orbAlerts(id),
    queryFn: async () => {
      const result = await api.getLeagueAlerts(id, 12);
      const userId = await currentAlertReadUserId();
      return (await alertReadSync.overlayPending(userId, id, result.items)).filter((item) => !item.read).length;
    },
    enabled: unreadReadAllowed({ restoring: isRestoring, active, leagueId: id }),
    staleTime: UNREAD_ALERTS_STALE_MS,
  });
  return query.data ?? 0;
}
