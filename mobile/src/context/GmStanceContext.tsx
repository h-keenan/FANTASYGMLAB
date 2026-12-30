import React, { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { useNotice } from '../components/NoticeToast';
import { createStanceStore, type StanceStore } from '../lib/gmStanceStore';
import { api, teamStrategyForStance, type TeamStance, type TeamStrategy } from '../lib/api';

/** What the app shows while nothing has been declared — teamStrategyForStance('')'s
 * own fallback, and what every pre-merge caller of this context already
 * expected as the "nothing chosen" default. */
export const AUTO_STRATEGY: TeamStrategy = 'retool';

type Store = StanceStore<TeamStance, TeamStrategy>;

const GmStanceContext = createContext<Store | undefined>(undefined);

/**
 * GM Stance / Team Situation merge (product decision, 2026-09-26): this
 * context used to read/write a SEPARATE, five-state GM Stance value
 * ("evaluation lens" in coridian_'s words) via getGmStance/updateGmStance,
 * backed by its own now-retired storage. It now reads/writes Team
 * Situation directly (getTeamStance/setTeamStance — the SAME store
 * TeamStanceScreen's "Team Situation" screen uses) and derives the
 * `strategy` value every pre-merge screen already expects via
 * teamStrategyForStance, so those screens don't need to change at all.
 *
 * Team Situation has no "unset"/"Reset to Auto" concept (unlike the old GM
 * Stance control) — a league with nothing declared just reports
 * isSet=false and the default-fallback `strategy`, same as before.
 *
 * Lifted into one shared, per-league cache (rather than one local
 * `useState` per screen) because React Navigation reuses an
 * already-mounted screen instance rather than remounting it on revisit —
 * changing stance on one screen would otherwise leave every other
 * already-visited screen holding a stale copy: "it doesn't know what the
 * current lens is... conflict between two different pages" (coridian_).
 */
export function GmStanceProvider({ children }: { children: React.ReactNode }) {
  // One store for the app's life. The context value is the store itself (never changes); consumers subscribe to their
  // own league's entry with useSyncExternalStore, so a stance loading or changing re-renders exactly the screens reading it.
  const [store] = useState<Store>(() =>
    createStanceStore<TeamStance, TeamStrategy>({
      read: (leagueId) => api.getTeamStance(leagueId),
      write: (leagueId, stance) => api.setTeamStance(leagueId, stance),
      strategyFor: teamStrategyForStance,
    }),
  );

  // A read that failed is retried when the app comes back to the foreground (the store rate-limits it).
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') store.retryFailed();
    });
    return () => subscription.remove();
  }, [store]);

  return <GmStanceContext.Provider value={store}>{children}</GmStanceContext.Provider>;
}

/** Mounted inside NoticeProvider: a Team Situation save that did not go through says so (the store has already put the old value back). */
export function GmStanceSaveNotice() {
  const store = useGmStanceStore();
  const notify = useNotice();
  useEffect(
    () => store.onSaveFailed(() => notify.alert('Could not save your team direction', 'It was put back. Please try again.')),
    [store, notify],
  );
  return null;
}

function useGmStanceStore(): Store {
  const context = useContext(GmStanceContext);
  if (!context) {
    throw new Error('useGmStance must be used within a GmStanceProvider');
  }
  return context;
}

/** One league's stance, kicking off a load on first use and re-rendering this screen whenever that league's stance changes
 * on any screen. `loadFailed` is true when the read failed: the stance is then unknown, not "not set". */
export function useGmStance(leagueId: string) {
  const store = useGmStanceStore();
  const entry = useSyncExternalStore(
    store.subscribe,
    () => store.getEntry(leagueId),
    () => store.getEntry(leagueId),
  );
  const loadFailed = useSyncExternalStore(
    store.subscribe,
    () => store.hasLoadFailed(leagueId),
    () => store.hasLoadFailed(leagueId),
  );

  // Runs on mount and when the league changes only: a failure re-renders but never re-runs this, so it cannot loop.
  useEffect(() => {
    void store.load(leagueId);
  }, [store, leagueId]);

  const setStance = useCallback((next: TeamStance) => store.set(leagueId, next), [store, leagueId]);
  const retry = useCallback(() => void store.load(leagueId, { force: true }), [store, leagueId]);

  return {
    stance: entry?.stance ?? '',
    strategy: entry?.strategy ?? AUTO_STRATEGY,
    // Unknown (still loading, or the read failed) is never reported as "no stance declared".
    isSet: entry?.isSet ?? true,
    loaded: entry !== undefined,
    loadFailed,
    setStance,
    retry,
  };
}
