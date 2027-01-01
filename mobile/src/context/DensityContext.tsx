import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

import { api } from '../lib/api';
import { reconcileChoice, saveChoice, type ChoiceStore } from '../lib/pendingChoice';
import { userStorage } from '../lib/userStorage';

export type UiDensity = 'guided' | 'compact';

const KEY = 'fgl:ui-density';
const DEFAULT_DENSITY: UiDensity = 'guided';
// A choice that did not reach the server stays here, under this account, until it is saved (see lib/pendingChoice.ts).
const PENDING_KEY = 'fgl:ui-density:not-saved';

function asDensity(raw: string | null): UiDensity | null {
  return raw === 'guided' || raw === 'compact' ? raw : null;
}

const densityStore: ChoiceStore<UiDensity> = {
  readPending: async () => asDensity(await userStorage.get(PENDING_KEY)),
  writePending: (value) => userStorage.set(PENDING_KEY, value),
  clearPending: () => userStorage.remove(PENDING_KEY),
  save: (value) => api.updateDevicePreferences({ uiDensity: value }),
};

interface DensityContextValue {
  density: UiDensity;
  setDensity: (density: UiDensity) => void;
  /** Convenience: true when "why"/explanation copy should render. */
  showExplanations: boolean;
  /**
   * For AuthContext only: apply a value fetched from the durable
   * /v1/preferences store without re-writing it back (avoids a redundant
   * round trip and can't loop). A choice that is not saved yet wins over the
   * server's older answer and is saved now. Local-only signed-out use never calls this.
   */
  syncDensityFromServer: (density: UiDensity | null) => Promise<void>;
}

const DensityContext = createContext<DensityContextValue | undefined>(undefined);

/**
 * Beginner ("guided") vs. power-user ("compact") density — the web app's
 * own answer to "someone new to fantasy football and a power user both
 * need this to work" is showing "why"/confidence-reasoning copy by default
 * and letting it be collapsed (e.g. "How this board is ranked" expanders in
 * modules/trade_hub_ui.py). Mobile didn't have an equivalent toggle; this
 * is a per-device preference cached in AsyncStorage for instant reads, and
 * also synced to the durable /v1/preferences store (the same user_settings
 * blob push-category preferences already use) so it survives a reinstall
 * or carries to a second device — AuthContext calls syncDensityFromServer
 * once a session is established. Applied to the Dashboard's reason text as
 * the first concrete usage; other screens can adopt the same
 * `showExplanations` flag as a follow-up.
 */
export function DensityProvider({ children }: { children: React.ReactNode }) {
  const [density, setDensityState] = useState<UiDensity>(DEFAULT_DENSITY);

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (cancelled) return;
        if (raw === 'guided' || raw === 'compact') setDensityState(raw);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const setDensity = (next: UiDensity) => {
    setDensityState(next);
    AsyncStorage.setItem(KEY, next).catch(() => {});
    // A failed save keeps the "not saved yet" mark, so it is sent again at the next sign-in or start.
    void saveChoice(densityStore, next);
  };

  const syncDensityFromServer = async (server: UiDensity | null) => {
    const shown = await reconcileChoice(densityStore, server);
    if (shown) {
      setDensityState(shown);
      AsyncStorage.setItem(KEY, shown).catch(() => {});
    }
  };

  const value = useMemo<DensityContextValue>(
    () => ({ density, setDensity, showExplanations: density === 'guided', syncDensityFromServer }),
    [density],
  );

  return <DensityContext.Provider value={value}>{children}</DensityContext.Provider>;
}

export function useDensity(): DensityContextValue {
  const context = useContext(DensityContext);
  if (!context) {
    throw new Error('useDensity must be used within a DensityProvider');
  }
  return context;
}
