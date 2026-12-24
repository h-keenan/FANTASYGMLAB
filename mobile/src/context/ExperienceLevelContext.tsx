import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

import { api } from '../lib/api';
import {
  experienceCopy,
  normalizeExperienceLevel,
  type ExperienceCopy,
  type ExperienceLevel,
  type ExperienceLevelSetting,
} from '../lib/experienceCopy';
import { flushPendingExperienceLevel, PENDING_EXPERIENCE_KEY } from '../lib/pendingExperienceLevel';

const KEY = 'fgl:experience-level';

interface ExperienceLevelContextValue {
  level: ExperienceLevelSetting;
  /** Applies immediately, caches locally, and saves to /v1/preferences. Rejects
   * (and restores the previous value and cache) when the write fails, same as web. */
  setLevel: (level: ExperienceLevel) => Promise<void>;
  /** For AuthContext only: apply the durable /v1/preferences value (null
   * for an unanswered account, or after sign-out) without writing it back. */
  syncLevelFromServer: (level: ExperienceLevelSetting) => void;
  /** For AuthContext only: after a successful sign-in preferences read, push a pending answer that was never saved.
   * The app shows onboarding only behind login, so this is the shared safety net. Never overwrites a level the
   * account already has. */
  flushPendingLevel: (serverLevel: ExperienceLevelSetting) => Promise<void>;
}

const ExperienceLevelContext = createContext<ExperienceLevelContextValue | undefined>(undefined);

/**
 * The account's onboarding experience level ("new_to_fantasy" | "beginner" |
 * "advanced" | null) — mirrors web-next's
 * ExperienceLevelContext. Screens never branch on level directly; they call
 * useExperienceCopy(), which goes through the central copy map in
 * lib/experienceCopy.ts. Copy only, never features, and null behaves
 * exactly like "advanced" (today's copy). Independent of the existing
 * Guided/Compact density setting.
 */
export function ExperienceLevelProvider({ children }: { children: React.ReactNode }) {
  const [level, setLevelState] = useState<ExperienceLevelSetting>(null);

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (cancelled) return;
        const cached = normalizeExperienceLevel(raw);
        if (cached) setLevelState(cached);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const writeCache = (next: ExperienceLevelSetting) => {
    (next ? AsyncStorage.setItem(KEY, next) : AsyncStorage.removeItem(KEY)).catch(() => {});
  };

  const setLevel = async (next: ExperienceLevel) => {
    const previous = level;
    setLevelState(next);
    writeCache(next);
    try {
      await api.setExperienceLevel(next);
    } catch (error) {
      setLevelState(previous);
      writeCache(previous);
      throw error;
    }
  };

  const syncLevelFromServer = (next: ExperienceLevelSetting) => {
    setLevelState(next);
    writeCache(next);
  };

  const flushPendingLevel = async (serverLevel: ExperienceLevelSetting) => {
    const outcome = await flushPendingExperienceLevel({
      serverLevel,
      read: () => AsyncStorage.getItem(PENDING_EXPERIENCE_KEY),
      clear: () => AsyncStorage.removeItem(PENDING_EXPERIENCE_KEY),
      save: (pending) => api.setExperienceLevel(pending),
    });
    if (outcome.status === 'saved') {
      setLevelState(outcome.level);
      writeCache(outcome.level);
    }
  };

  const value = useMemo<ExperienceLevelContextValue>(
    () => ({ level, setLevel, syncLevelFromServer, flushPendingLevel }),
    [level],
  );

  return <ExperienceLevelContext.Provider value={value}>{children}</ExperienceLevelContext.Provider>;
}

/** Outside a provider this behaves as an unanswered account (today's copy). */
const FALLBACK: ExperienceLevelContextValue = {
  level: null,
  setLevel: async (next) => {
    await api.setExperienceLevel(next);
  },
  syncLevelFromServer: () => {},
  flushPendingLevel: async () => {},
};

export function useExperienceLevel(): ExperienceLevelContextValue {
  return useContext(ExperienceLevelContext) ?? FALLBACK;
}

/** Copy helpers for the current account's experience level. */
export function useExperienceCopy(): ExperienceCopy {
  const { level } = useExperienceLevel();
  return useMemo(() => experienceCopy(level), [level]);
}
