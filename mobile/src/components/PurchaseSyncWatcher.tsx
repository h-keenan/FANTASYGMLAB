import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { api } from '../lib/api';
import { announcePlanChanged, onPlanChanged } from '../lib/planChange';
import { syncPurchasesIfStoreSaysPro } from '../lib/revenuecat';

/**
 * Mounted once at the root for a signed-in account. On app start and every return to the foreground: if the store says
 * Pro but the server still says Free (a late or missing webhook, a sandbox purchase, a transfer between accounts), ask the
 * server to re-read this account's purchases (lib/revenuecat.ts syncPurchasesNow). The server decides; a failed read never
 * downgrades. Renders nothing. At most one check at a time, and at most one per 30 seconds.
 */
const MIN_GAP_MS = 30_000;

export default function PurchaseSyncWatcher() {
  const queryClient = useQueryClient();
  const running = useRef(false);
  const lastRun = useRef(0);

  // The one answer to "the plan changed" (a purchase, a restore, a late store callback, a server sync): every cached
  // read was fetched under the old plan, so drop them all. Screens with their own plan state follow usePlanVersion().
  useEffect(() => onPlanChanged(() => void queryClient.invalidateQueries()), [queryClient]);

  useEffect(() => {
    const check = async () => {
      if (running.current || Date.now() - lastRun.current < MIN_GAP_MS) return;
      running.current = true;
      lastRun.current = Date.now();
      try {
        const me = await api.getMe();
        const changed = await syncPurchasesIfStoreSaysPro(me.user.profile_status === 'ok' ? me.user.entitlement : 'unknown');
        if (changed) announcePlanChanged();
      } catch {
        // Silent: this is a repair path, never something to interrupt the app for.
      } finally {
        running.current = false;
      }
    };
    void check();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    return () => subscription.remove();
  }, [queryClient]);

  return null;
}
