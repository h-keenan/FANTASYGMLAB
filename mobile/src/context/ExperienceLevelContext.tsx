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
import {
  flushPendingExperienceLevel,
  parsePendingExperienceLevel,
  PENDING_EXPERIENCE_KEY,
  saveSetupExperienceLevel,
  UNSAVED_EXPERIENCE_KEY,
} from '../lib/pendingExperienceLevel';
import { userStorage } from '../lib/userStorage';

const KEY = 'fgl:experience-level';

interface SetLevelOptions {
  /** First-time setup: when the save fails the chosen level stays applied and is kept for this account to be saved on its next
   * start or sign-in, instead of being put back and rejected. */
  setup?: boolean;
}

interface ExperienceLevelContextValue {
  level: ExperienceLevelSetting;
  /** Applies immediately, caches locally, and saves to /v1/preferences. Rejects
   * (and restores the previous value and cache) when the write fails, same as web, except in setup (see SetLevelOptions). */
  setLevel: (level: ExperienceLevel, options?: SetLevelOptions) => Promise<void>;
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

  const setLevel = async (next: ExperienceLevel, options?: SetLevelOptions) => {
    const previous = level;
    setLevelState(next);
    writeCache(next);
    if (options?.setup) {
      // A failed save keeps the choice applied and stored for this account only (userStorage is scoped to the signed-in
      // user), pushed on the next start or sign-in. Never thrown.
      await saveSetupExperienceLevel(next, {
        save: (level) => api.setExperienceLevel(level),
        keep: (level) => userStorage.set(UNSAVED_EXPERIENCE_KEY, level),
        forget: () => userStorage.remove(UNSAVED_EXPERIENCE_KEY),
      });
      return;
    }
    try {
      await api.setExperienceLevel(next);
      await userStorage.remove(UNSAVED_EXPERIENCE_KEY);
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
    const unsaved = await userStorage.get(UNSAVED_EXPERIENCE_KEY);
    const unsavedLevel = serverLevel ? null : parsePendingExperienceLevel(unsaved);
    if (unsavedLevel) {
      // Still applies while it waits to be saved, so a failed save is not forgotten.
      setLevelState(unsavedLevel);
      writeCache(unsavedLevel);
    }
    const outcome = await flushPendingExperienceLevel({
      serverLevel,
      read: async () => unsaved ?? (await AsyncStorage.getItem(PENDING_EXPERIENCE_KEY)),
      clear: async () => {
        await AsyncStorage.removeItem(PENDING_EXPERIENCE_KEY);
        await userStorage.remove(UNSAVED_EXPERIENCE_KEY);
      },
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
