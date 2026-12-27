import { useCallback, useEffect, useRef, useState } from 'react';

import { api } from './api';
import { readSavedLeagues, savedLeagueColumns } from './archivedLeagues';
import { isOffline, subscribeConnectivity } from './connectivity';
import { deskScreenState, withSavedLeagues, type DeskScreenState, type GlanceLike } from './desk';
import { cacheGlance, readCachedGlance, readLocalLayout, reconcileLayout, saveLayoutChange, type DeskKeyValueStore } from './deskSync';
import { defaultDeskLayout, type DeskLayout } from './deskSections';
import { supabase } from './supabase';
import { userStorage } from './userStorage';
import { useAuth } from '../context/AuthContext';

const store: DeskKeyValueStore = { get: (k) => userStorage.get(k), set: (k, v) => userStorage.set(k, v) };

export interface DeskData {
  state: DeskScreenState;
  glance: GlanceLike | null;
  layout: DeskLayout;
  /** True while showing the last read because this one failed (offline or the server is down). */
  stale: boolean;
  saveLayout: (next: DeskLayout | 'reset') => void;
  reload: () => void;
  /** Re-read just the glance (no spinner, nothing else): what live polling calls. */
  refresh: () => void;
}

/**
 * Everything the Desk needs (twin of web's useDesk): the glance read with the last good one kept for offline, the saved leagues
 * (a league the server did not return still has a row, and "no league" is certain) and the saved layout. Every new server field
 * is optional, so an older server just shows record rows.
 */
export function useDesk(): DeskData {
  const { session } = useAuth();
  const uid = session?.user?.id ?? '';
  const [glance, setGlance] = useState<GlanceLike | null>(null);
  const [saved, setSaved] = useState<Array<{ league_id: string; league_name: string | null }> | null>(null);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(isOffline());
  const [stale, setStale] = useState(false);
  const [layout, setLayout] = useState<DeskLayout>(defaultDeskLayout);
  const [token, setToken] = useState(0);
  const layoutTouched = useRef(false);

  useEffect(() => subscribeConnectivity(setOffline), []);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    layoutTouched.current = false;
    readCachedGlance<GlanceLike>(store).then((cached) => {
      if (!cancelled && cached) setGlance((current) => current ?? cached);
    });
    readLocalLayout(store).then((local) => {
      if (!cancelled && local && !layoutTouched.current) setLayout(local);
    });

    readSavedLeagues<{ league_id: string; league_name: string | null }>((withArchivedAt) =>
      Promise.resolve(supabase.from('saved_leagues').select(savedLeagueColumns('league_id, league_name', withArchivedAt))),
    ).then(
      ({ data }) => {
        if (!cancelled) setSaved(data ?? []);
      },
      () => {
        if (!cancelled) setSaved((prev) => prev ?? []);
      },
    );

    api.getLeaguesGlance().then(
      (result) => {
        if (cancelled) return;
        const read = result as unknown as GlanceLike;
        setGlance(read);
        setStale(false);
        setLoading(false);
        void cacheGlance(store, read, Date.now());
      },
      () => {
        if (cancelled) return;
        setStale(true);
        setLoading(false);
      },
    );

    api.getDevicePreferences().then(
      async (prefs) => {
        if (cancelled || !prefs.ok) return;
        const winner = await reconcileLayout({ store, remote: prefs.desk_layout, upload: (l) => api.saveDeskLayout(l) });
        if (!cancelled && !layoutTouched.current) setLayout(winner);
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [uid, token]);

  const saveLayout = useCallback(
    (next: DeskLayout | 'reset') => {
      if (!uid) return;
      layoutTouched.current = true;
      const now = Date.now();
      // The screen updates at once; the device copy and the account follow.
      setLayout(next === 'reset' ? { ...defaultDeskLayout(), updated_at: now } : { ...next, updated_at: next.updated_at ?? now });
      void saveLayoutChange({ store, next, now, upload: (l) => api.saveDeskLayout(l) });
    },
    [uid],
  );

  const merged = saved === null ? glance : withSavedLeagues(glance, saved);
  const state = deskScreenState({ glance: merged, loading: loading && !glance, offline: offline && stale, savedLeagueCount: saved === null ? null : saved.length });
  const refresh = useCallback(() => {
    if (!uid) return;
    api.getLeaguesGlance().then(
      (result) => {
        const read = result as unknown as GlanceLike;
        setGlance(read);
        setStale(false);
        void cacheGlance(store, read, Date.now());
      },
      () => setStale(true),
    );
  }, [uid]);
  return { state, glance: merged, layout, stale, saveLayout, reload: () => setToken((t) => t + 1), refresh };
}
