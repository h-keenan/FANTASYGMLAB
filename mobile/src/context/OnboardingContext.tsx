import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ConnectPlatformKey } from '../lib/connectFlow';
import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { useAuth } from './AuthContext';
import {
  SAVED_LEAGUES_CHECK_MS,
  completeWhenLeagueCheckUnknown,
  decideOnboardingComplete,
  interpretSavedLeaguesCheck,
  withinDeadline,
  type SavedLeaguesCheck,
} from '../lib/onboardingGate';
import { supabase } from '../lib/supabase';
import { userStorage } from '../lib/userStorage';

/** Per-account flag (stored as `u:<userId>:fgl:onboarding-complete`, kept across sign-out; lib/accountScope.ts). */
const KEY = 'fgl:onboarding-complete';
// Armed when a genuine first run finishes; shown as a dismissible card under
// the first league's Today view (DashboardScreen) and resolved once the person
// dismisses it or opens the Pro screen. It used to open the Paywall as a
// full screen right after connect. Persisted so an app kill between
// onboarding and connect does not silently drop the offer.
/** The pre-2026-12 device-wide flag: only read, to spare accounts that predate the per-account flag (lib/onboardingGate.ts). */
const LEGACY_DEVICE_KEY = 'fgl:onboarding-complete';
const TRIAL_OFFER_KEY = 'fgl:trial-offer-pending';

/** What the connect step passes on: which platform tile was picked and, for Sleeper, the typed username. */
export type AddLeagueHandoff = { platform: ConnectPlatformKey; username?: string };

interface OnboardingContextValue {
  /**
   * `null` until the persisted flag has been read from storage, then
   * `true`/`false`. RootNavigator treats `null` as "still loading" (shows
   * LoadingScreen) rather than defaulting to `false` — otherwise every
   * cold start would flash the intro tutorial for an instant before the
   * AsyncStorage read resolves, even for a user who already completed it.
   */
  onboardingComplete: boolean | null;
  /** Marks the tutorial as seen (Skip or the final "Get Started" both call this). Idempotent. */
  completeOnboarding: () => void;
  /**
   * Same effect as `completeOnboarding`, but additionally arms a one-shot
   * "route into Team Situation after the first league is added" signal —
   * ONLY when this call is a genuine first run (`onboardingComplete` was
   * still `false` right before this call). A tutorial replay from
   * More > "Replay intro tutorial" always starts with `onboardingComplete`
   * already `true`, so calling this there never arms anything — it behaves
   * exactly like plain `completeOnboarding`. See OnboardingScreen's final
   * "Get Started" button and HomeScreen's `saveLeague` (Fix 1, welcome/
   * signup audit).
   */
  completeOnboardingViaGetStarted: () => void;
  /**
   * The same as `completeOnboardingViaGetStarted`, and Home opens its Add League sheet on arrival (the "Connect my league" button
   * on the last step). A route param cannot carry this: finishing flips the flag and the stack remounts.
   */
  completeOnboardingToAddLeague: (handoff?: AddLeagueHandoff) => void;
  /** One-shot: the platform (and the Sleeper username) picked on the connect step, for the Add League sheet to open on. */
  consumeAddLeagueHandoff: () => AddLeagueHandoff | null;
  /** One-shot: true the first time Home asks after `completeOnboardingToAddLeague`, false after. */
  consumeAddLeagueAfterOnboarding: () => boolean;
  /** The signed-out sample's "Connect": remember it, so Home opens the Add League sheet once the person has signed in. */
  requestAddLeagueAfterSignIn: () => void;
  /** True while that request is waiting (the sign-in screen says why it is asking). */
  addLeagueRequested: () => boolean;
  /**
   * One-shot consume: true (and clears the signal) the first time this is
   * called after a genuine-first-run `completeOnboardingViaGetStarted`;
   * false otherwise (including every call after the first, or when Skip or
   * a replay completed onboarding instead).
   */
  consumeFirstLeagueTeamStanceRouting: () => boolean;
  /**
   * True from a genuine-first-run onboarding until the person resolves the
   * trial offer card shown under the first league's Today view (paywall after
   * connect, 2026-11). Persisted, so an app kill never drops the offer.
   */
  trialOfferArmed: boolean;
  /** Resolves the offer for good ("Continue free" or opening the Pro screen). */
  resolveTrialOffer: () => void;
  /**
   * The onboarding plans step was shown (with the store's real price and any trial). Finishing or skipping after that
   * never arms the first-league offer card, so the same person is not offered the trial twice.
   */
  markPlansSeen: () => void;
}

const OnboardingContext = createContext<OnboardingContextValue | undefined>(undefined);

/**
 * First-launch intro tutorial gate — shaped like ShowcaseModeContext/
 * DensityContext: a single AsyncStorage-backed flag read once on mount.
 * Stored per account on this device (not synced): a brand-new account
 * always gets the tutorial on its first sign-in, even on a phone where
 * another account already finished it, and never sees it again after
 * completing it. Must sit inside AuthProvider.
 *
 * Re-triggering the tutorial (More screen's "Replay intro tutorial") does
 * NOT go through this context at all — it just pushes the Onboarding
 * screen back onto the stack. This flag only decides what the *first*
 * screen after sign-in is.
 */
export function OnboardingProvider({ children }: { children: React.ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user?.id ?? null;
  const createdAt = session?.user?.created_at;
  // The flag is read per signed-in account. `resolved` records whose answer `completeFlag` holds, so a stale answer
  // from the previous account is never shown to the next one (it reads as null = still loading until resolved).
  const [resolved, setResolved] = useState<{ userId: string | null; complete: boolean }>({ userId: null, complete: false });
  const onboardingComplete: boolean | null = userId === null ? true : resolved.userId === userId ? resolved.complete : null;
  const [trialOfferArmed, setTrialOfferArmed] = useState(false);
  // Ref, not state: purely an in-memory, single-use signal consumed within
  // the same app session (never persisted) — no screen needs a re-render
  // when this flips, only a later imperative read.
  const firstLeagueRoutingRef = useRef(false);
  const addLeagueAfterRef = useRef(false);
  const addLeagueHandoffRef = useRef<AddLeagueHandoff | null>(null);
  const plansSeenRef = useRef(false);

  // The offer is armed per account (userStorage, cleared at sign-out), never for whoever picks the phone up next.
  useEffect(() => {
    setTrialOfferArmed(false);
    if (!userId) return;
    let cancelled = false;
    userStorage
      .get(TRIAL_OFFER_KEY)
      .then((raw) => {
        if (!cancelled) setTrialOfferArmed(raw === '1');
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      let complete: boolean;
      try {
        const scoped = await userStorage.get(KEY);
        const legacy = scoped === '1' ? null : await AsyncStorage.getItem(LEGACY_DEVICE_KEY);
        complete = decideOnboardingComplete({ scoped, legacy, accountCreatedAt: createdAt, now: Date.now() });
        // An older account adopts the device flag once, so it never repeats the tutorial.
        if (complete && scoped !== '1') void userStorage.set(KEY, '1');
        // A reinstall or a new phone has no flag, but an account that already has saved leagues is not a first run:
        // skip the tutorial (best-effort; a failed read leaves the normal first run).
        if (!complete) {
          let check: SavedLeaguesCheck = 'unknown';
          try {
            // A deadline, so a bad connection cannot hold the app on the loading screen.
            check = interpretSavedLeaguesCheck(await withinDeadline(supabase.from('saved_leagues').select('id').limit(1), SAVED_LEAGUES_CHECK_MS));
          } catch {
            check = 'unknown';
          }
          if (check === 'has_leagues') {
            complete = true;
            void userStorage.set(KEY, '1');
          } else if (check === 'unknown') {
            // Could not tell. A long-standing account skips the tutorial (not saved, so the next launch checks again); a brand-new
            // one keeps its first run (lib/onboardingGate.ts has the reasoning).
            complete = completeWhenLeagueCheckUnknown(createdAt, Date.now());
          }
        }
      } catch {
        // Fail open: a broken read should never trap a user behind a tutorial gate that can't resolve.
        complete = true;
      }
      if (!cancelled) setResolved({ userId, complete });
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per account
  }, [userId]);

  const completeOnboarding = () => {
    // Only a genuine first run arms the trial offer (a replay observes true), and not after the plans step already
    // showed it (never offer the trial twice).
    if (onboardingComplete === false && !plansSeenRef.current) {
      void userStorage.set(TRIAL_OFFER_KEY, '1');
      setTrialOfferArmed(true);
    }
    if (userId) setResolved({ userId, complete: true });
    void userStorage.set(KEY, '1');
  };

  const completeOnboardingViaGetStarted = () => {
    // Capture BEFORE completeOnboarding flips the flag: a genuine first run
    // is exactly the case where this read is still false. A replay always
    // observes `true` here already, so it's a no-op (matches
    // completeOnboarding's own existing idempotent-replay behavior).
    if (onboardingComplete === false) {
      firstLeagueRoutingRef.current = true;
    }
    completeOnboarding();
  };

  const completeOnboardingToAddLeague = (handoff?: AddLeagueHandoff) => {
    addLeagueAfterRef.current = true;
    addLeagueHandoffRef.current = handoff ?? null;
    completeOnboardingViaGetStarted();
  };

  const requestAddLeagueAfterSignIn = () => {
    addLeagueAfterRef.current = true;
  };
  const addLeagueRequested = () => addLeagueAfterRef.current;

  const consumeAddLeagueAfterOnboarding = () => {
    if (!addLeagueAfterRef.current) return false;
    addLeagueAfterRef.current = false;
    return true;
  };

  const consumeAddLeagueHandoff = () => {
    const handoff = addLeagueHandoffRef.current;
    addLeagueHandoffRef.current = null;
    return handoff;
  };

  const consumeFirstLeagueTeamStanceRouting = () => {
    if (!firstLeagueRoutingRef.current) return false;
    firstLeagueRoutingRef.current = false;
    return true;
  };

  const markPlansSeen = () => {
    plansSeenRef.current = true;
    // A stale armed offer (app killed mid-onboarding on an older build) is resolved too.
    setTrialOfferArmed(false);
    void userStorage.remove(TRIAL_OFFER_KEY);
  };

  const resolveTrialOffer = () => {
    setTrialOfferArmed(false);
    void userStorage.remove(TRIAL_OFFER_KEY);
  };

  const value = useMemo<OnboardingContextValue>(
    () => ({
      onboardingComplete,
      completeOnboarding,
      completeOnboardingViaGetStarted,
      completeOnboardingToAddLeague,
      consumeAddLeagueAfterOnboarding,
      consumeAddLeagueHandoff,
      requestAddLeagueAfterSignIn,
      addLeagueRequested,
      consumeFirstLeagueTeamStanceRouting,
      trialOfferArmed,
      resolveTrialOffer,
      markPlansSeen,
    }),
    [onboardingComplete, trialOfferArmed],
  );

  return <OnboardingContext.Provider value={value}>{children}</OnboardingContext.Provider>;
}

export function useOnboarding(): OnboardingContextValue {
  const context = useContext(OnboardingContext);
  if (!context) {
    throw new Error('useOnboarding must be used within an OnboardingProvider');
  }
  return context;
}
