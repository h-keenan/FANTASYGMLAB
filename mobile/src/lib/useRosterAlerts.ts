import { leagueRecapAvailable, notAvailableMessage, rosterNewsAvailable } from './leaguePlatform';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, type AlertItem, type RoundupNotice } from './api';
import { alertReadSync, currentAlertReadUserId } from './alertReads';
import { toUserErrorMessage } from './errorMessages';
import { queryKeys } from './queryKeys';
import { keepInRosterAlerts } from './simAlerts';
import { NOT_READY_MESSAGES } from './notReadyPages';

/**
 * The roster-news feed Today's News row and its "all alerts" panel share: one fetch, read state synced through
 * lib/alertReads (server + device). Only news tied to a player on this roster is returned in `rostered`; league-wide
 * headlines are not Today's business. `items` is null until the feed has loaded, or when it failed / has a reason
 * (`unavailable` then says why, in words). Web twin: lib/useTodayAlerts.ts.
 */
export function useRosterAlerts(leagueId: string, options: { enabled?: boolean } = {}) {
  // `enabled: false` holds both reads (news feed, recap-ready flag) back, e.g. until Today's first paint.
  const enabled = options.enabled ?? true;
  const [items, setItems] = useState<AlertItem[]>([]);
  const [roundupNotice, setRoundupNotice] = useState<RoundupNotice | null>(null);
  const [notReadyReason, setNotReadyReason] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const isRestoring = useIsRestoring();
  const queryClient = useQueryClient();
  // Shares its cache entry with Dashboard/Recap/GmOrb's own recap fetches (queryKeys.recap).
  const recapQuery = useQuery({
    queryKey: queryKeys.recap(leagueId),
    queryFn: () => api.getLeagueRecap(leagueId),
    enabled: !isRestoring && enabled && leagueRecapAvailable(leagueId),
  });
  const recapReadyWeek = recapQuery.data?.recap && !recapQuery.data.recap.incomplete ? recapQuery.data.recap.week : null;

  const hasFeed = rosterNewsAvailable(leagueId);
  const load = useCallback(async () => {
    setError(null);
    setNotReadyReason(null);
    if (!hasFeed) {
      setItems([]);
      setLoading(false);
      return;
    }
    try {
      const result = await api.getLeagueAlerts(leagueId, 12);
      if (result.reason) {
        setNotReadyReason(result.reason);
      } else {
        // `read` is the server's cross-device state (shared with the web app), overlaid with any read tapped
        // here that hasn't synced yet.
        const userId = await currentAlertReadUserId();
        setItems(await alertReadSync.reconcile(userId, leagueId, result.items));
        setRoundupNotice(result.roundup_notice ?? null);
        // The menu's unread count reads the same feed under its own key: re-ask it so it never shows a count Today already cleared.
        void queryClient.invalidateQueries({ queryKey: queryKeys.orbAlerts(leagueId) });
      }
    } catch (err) {
      setError(toUserErrorMessage(err, 'Failed to load alerts.'));
    } finally {
      setLoading(false);
    }
  }, [hasFeed, leagueId, queryClient]);

  useEffect(() => {
    if (enabled) void load();
  }, [load, enabled]);

  const rostered = useMemo(() => items.filter(keepInRosterAlerts), [items]);
  const unread = useMemo(() => rostered.filter((item) => !item.read).length, [rostered]);

  /** Marks one alert read right away; the sync never blocks or errors the tap (retried on the next load if offline). */
  const markRead = useCallback(
    (alertKey: string) => {
      setItems((prev) => prev.map((row) => (row.alert_key === alertKey && !row.read ? { ...row, read: true } : row)));
      void currentAlertReadUserId()
        .then((userId) => alertReadSync.markRead(userId, leagueId, alertKey))
        .finally(() => void queryClient.invalidateQueries({ queryKey: queryKeys.orbAlerts(leagueId) }));
    },
    [leagueId, queryClient],
  );

  const ready = hasFeed && !loading && !error && !notReadyReason;
  const unavailable = !hasFeed ? notAvailableMessage(leagueId) : error ?? (notReadyReason ? NOT_READY_MESSAGES[notReadyReason] ?? "Couldn't load news right now." : null);
  return { rostered, unread, roundupNotice, recapReadyWeek, markRead, reload: load, loading, error, notReadyReason, items: ready ? rostered : null, unavailable };
}

export { NOT_READY_MESSAGES };
