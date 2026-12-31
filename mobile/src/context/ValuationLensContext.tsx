import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { type ValuationLens } from '../lib/api';
import { registerAccountCacheReset } from '../lib/accountCaches';
import { markLensConfirmed, markLensGuessed } from '../lib/lensGuess';
import { detectLeagueLens, readStoredLens } from '../lib/lensStore';

/** Longest a screen waits for the league's own format before it reads with the default lens (a failed league read must not hold a page forever). */
const LENS_DETECTION_MAX_WAIT_MS = 4000;

const LENS_RETRY_BASE_MS = 1000;
const LENS_RETRY_MAX_MS = 15000;
const LENS_DETECTION_MAX_RETRIES = 6;

export const DEFAULT_LENS: ValuationLens = 'Dynasty';

interface ValuationLensContextValue {
  getLens: (leagueId: string) => ValuationLens;
  setLens: (leagueId: string, lens: ValuationLens) => void;
  /** True once the league's lens is known (chosen, detected, remembered) or detection gave up; reads wait for it so no wrong-lens numbers paint. */
  isLensReady: (leagueId: string) => boolean;
  /** Fetch the league once and seed its default lens from the server. */
  ensureDetectedDefault: (leagueId: string) => void;
  /** Read the league's type again (its settings changed): the detected lens may now be different. */
  redetectDefault: (leagueId: string) => void;
}

const ValuationLensContext = createContext<ValuationLensContextValue | undefined>(undefined);

/**
 * One shared, per-league evaluation lens (Dynasty / Rebuild / Redraft) —
 * same "one control, every screen sees the same value" shape as
 * GmStanceContext, and for the same reason: this used to be independent
 * local useState in whichever screen happened to expose a lens picker
 * (TradeHubScreen's own pill row, PlayersScreen's own pill row), so picking
 * "Rebuild" on one screen left every other screen either stuck on its own
 * default or asking again from scratch. modules/*'s lens param is already
 * accepted on most league read endpoints (rankings, waivers, matchup, my
 * team, draft center, draft picks, player rank) — this context is what
 * finally lets every screen agree on the same chosen value for it.
 *
 * An explicit choice (setLens) is client-only and resets on a fresh launch.
 * The DEFAULT is not a blind 'Dynasty' any more: a redraft league defaulting
 * to a Dynasty-weighted lens was wrong (audit C6; web already detected it).
 * `ensureDetectedDefault` reads the server's `default_lens` from the league
 * payload (modules.league_value_settings.default_lens_for_league, the same
 * decision web and the push alerts use) once per league; best-effort, a
 * failed fetch just leaves DEFAULT_LENS.
 */
export function ValuationLensProvider({ children }: { children: React.ReactNode }) {
  const [lenses, setLenses] = useState<Record<string, ValuationLens>>({});
  const [detectedDefaults, setDetectedDefaults] = useState<Record<string, ValuationLens>>({});
  const [settled, setSettled] = useState<Record<string, true>>({});
  const attempted = useRef<Set<string>>(new Set());
  /** Leagues whose real lens is known (detected or remembered); read by the cap timer, which must not guess when it is. */
  const known = useRef<Set<string>>(new Set());
  const timers = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const epoch = useRef(0);

  const redetectDefault = useCallback(
    (leagueId: string) => {
      attempted.current.delete(leagueId);
      ensureDetectedDefault(leagueId);
    },
    [ensureDetectedDefault],
  );

  const getLens = useCallback(
    (leagueId: string) => lenses[leagueId] ?? detectedDefaults[leagueId] ?? DEFAULT_LENS,
    [lenses, detectedDefaults],
  );

  const isLensReady = useCallback(
    (leagueId: string) => !leagueId || Boolean(lenses[leagueId] || detectedDefaults[leagueId] || settled[leagueId]),
    [lenses, detectedDefaults, settled],
  );

  const later = useCallback((fn: () => void, ms: number) => {
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      fn();
    }, ms);
    timers.current.add(timer);
  }, []);

  // Sign-out and account switch: nothing chosen or detected for one account may be read by the next.
  useEffect(() => {
    const unregister = registerAccountCacheReset(() => {
      epoch.current += 1;
      timers.current.forEach(clearTimeout);
      timers.current.clear();
      attempted.current.clear();
      known.current.clear();
      setLenses({});
      setDetectedDefaults({});
      setSettled({});
    });
    return () => {
      unregister();
      timers.current.forEach(clearTimeout);
      timers.current.clear();
    };
  }, []);

  const ensureDetectedDefault = useCallback((leagueId: string) => {
    if (!leagueId || attempted.current.has(leagueId)) return;
    attempted.current.add(leagueId);
    const myEpoch = epoch.current;
    const live = () => epoch.current === myEpoch;
    // Reads wait at most this long for the real lens; after that they go out under the default, which is only a GUESS (never persisted).
    later(() => {
      if (!live()) return;
      if (!known.current.has(leagueId)) markLensGuessed(leagueId, DEFAULT_LENS);
      setSettled((prev) => (prev[leagueId] ? prev : { ...prev, [leagueId]: true }));
    }, LENS_DETECTION_MAX_WAIT_MS);
    // What an earlier visit detected is the right lens for this launch's first read; the league read below confirms it.
    void readStoredLens(leagueId).then((remembered) => {
      if (!remembered || !live()) return;
      known.current.add(leagueId);
      setDetectedDefaults((prev) => (prev[leagueId] ? prev : { ...prev, [leagueId]: remembered }));
    });
    // A failed league read retries with backoff while mounted; a late answer switches every reader to the real lens.
    const attempt = (n: number) => {
      detectLeagueLens(leagueId)
        .then((detected) => {
          if (!live()) return;
          known.current.add(leagueId);
          markLensConfirmed(leagueId, detected);
          setDetectedDefaults((prev) => (prev[leagueId] === detected ? prev : { ...prev, [leagueId]: detected }));
          setSettled((prev) => (prev[leagueId] ? prev : { ...prev, [leagueId]: true }));
        })
        .catch(() => {
          if (!live() || n >= LENS_DETECTION_MAX_RETRIES) {
            // Out of retries: allow a later screen to start over.
            if (live()) attempted.current.delete(leagueId);
            return;
          }
          later(() => attempt(n + 1), Math.min(LENS_RETRY_BASE_MS * 2 ** n, LENS_RETRY_MAX_MS));
        });
    };
    attempt(0);
  }, [later]);

  const setLens = useCallback((leagueId: string, lens: ValuationLens) => {
    setLenses((prev) => ({ ...prev, [leagueId]: lens }));
  }, []);

  const value = useMemo<ValuationLensContextValue>(() => ({ getLens, isLensReady, setLens, ensureDetectedDefault, redetectDefault }),
    [getLens, isLensReady, setLens, ensureDetectedDefault, redetectDefault],);

  return <ValuationLensContext.Provider value={value}>{children}</ValuationLensContext.Provider>;
}

function useValuationLensContext(): ValuationLensContextValue {
  const context = useContext(ValuationLensContext);
  if (!context) {
    throw new Error('useValuationLens must be used within a ValuationLensProvider');
  }
  return context;
}

/** One league's evaluation lens, shared across every screen reading it. */
export function useValuationLens(leagueId: string) {
  const context = useValuationLensContext();
  const lens = context.getLens(leagueId);
  const lensReady = context.isLensReady(leagueId);
  const { ensureDetectedDefault } = context;
  useEffect(() => {
    ensureDetectedDefault(leagueId);
  }, [ensureDetectedDefault, leagueId]);

  return {
    lens,
    /** False until the league's format is known; league reads that take a lens wait for it (web: lensReady). */
    lensReady,
    /** The league's settings changed: read its type again. */
    redetect: useCallback(() => context.redetectDefault(leagueId), [context, leagueId]),
    setLens: useCallback((next: ValuationLens) => context.setLens(leagueId, next), [context, leagueId]),
  };
}
