import type { Session } from '@supabase/supabase-js';
import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { resetAnalyticsIdentity, trackEvent } from '../lib/analytics';
import { trackLoginCompleted, trackSignupStarted } from '../lib/milestoneAnalytics';
import { api } from '../lib/api';
import { detectAccountEvent } from '../lib/accountEvents';
import { hasAppleIdentity, requestAccountDeletion } from '../lib/accountDeletion';
import { getAppleAuthorizationCodeForRevocation } from '../lib/appleAuth';
import { env } from '../lib/env';
import {
  didAuthenticatedUserChange,
  readStoredAuthScopeUserId,
  setCurrentAuthScopeUserId,
  writeStoredAuthScopeUserId,
} from '../lib/authScope';
import {
  canConvertGuestToAccount,
  classifyGuestLinkError,
  guestLinkFailureMessage,
  validateGuestConversionInput,
  type AuthResult,
} from '../lib/guestConversion';
import { clearAuthenticatedQueryCache } from '../lib/queryClient';
import { EXISTING_ACCOUNT_MESSAGE, normalizeEmail } from '../lib/emailSignIn';
import { purgeAccountStorage, userStorage } from '../lib/userStorage';
import { isForcedSignOut } from '../lib/sessionEnded';
import { identifyRevenueCatUser, signOutRevenueCatUser } from '../lib/revenuecat';
import { syncLastLeagueFromServer } from '../lib/lastLeague';
import { forgetPushTokenForUserChange, syncPushToken, unregisterCurrentPushToken } from '../lib/pushNotifications';
import { unregisterThenDropSession } from '../lib/pushHandoffCore';
import { sessionToKeep } from '../lib/sessionLookup';
import { readFirstSession } from '../lib/firstSessionRead';
import { redeemWaitingReferral } from '../lib/referralRedeemApp';
import { readStoredSession, signOutHere, supabase } from '../lib/supabase';
import { useDensity } from './DensityContext';
import { useExperienceLevel } from './ExperienceLevelContext';
import { normalizeExperienceLevel } from '../lib/experienceCopy';
import { useThemeMode } from './ThemeModeContext';

interface AuthContextValue {
  session: Session | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (email: string, password: string) => Promise<{ error: string | null; signedIn?: boolean }>;
  /**
   * Requests a Supabase password-recovery email. No redirectTo override is
   * passed, so the recovery link uses the project's default Site URL — the
   * web app, which has the "set a new password" completion UI (see
   * modules/account_ui.py's `reset_password` launch form and
   * render_durable_auth_bridge's recovery handling). This app has no
   * deep-link handler for recovery tokens, so finishing the reset happens
   * in the device's browser after tapping the email link, the same place
   * this app's email-confirmation links already land. Like Supabase's own
   * endpoint, this resolves without an error regardless of whether the
   * email has an account (anti user-enumeration) — never surface a
   * "no account found" message from the result.
   */
  resetPassword: (email: string) => Promise<{ error: string | null }>;
  signInAsGuest: () => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<{ error: string | null }>;
  /** True for a currently-signed-in guest (anonymous) session — see
   * lib/guestConversion.ts for why this is a materially different state
   * from a signed-out session. */
  isGuest: boolean;
  /** True after a sign-out the user did not ask for (revoked on another device, account removed): the login screen says why. */
  sessionEnded?: boolean;
  /**
   * Fix 3 (welcome/signup audit): upgrades the CURRENT guest session into a
   * real account in place via Supabase's own anonymous -> permanent
   * identity upgrade, rather than signing out and signing up as a
   * brand-new, unrelated user. Because `session.user.id` never changes,
   * every saved league/roster/preference already scoped to this guest's
   * id (saved_leagues, Watchlist, etc. — all RLS-scoped to
   * `auth.uid() = user_id`) stays reachable automatically; there is
   * nothing to snapshot or restore. No-op error when called outside a
   * guest session.
   */
  convertGuestToAccount: (email: string, password: string) => Promise<AuthResult>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

let guestSessionInFlight: Promise<{ error: string | null }> | null = null;

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionEnded, setSessionEnded] = useState(false);
  const sessionRef = useRef<Session | null>(null);
  // Set while the user's own sign-out / account deletion runs, so it is not reported as "your session ended".
  const userSignOutRef = useRef(false);
  const { syncDensityFromServer } = useDensity();
  const { syncLevelFromServer, flushPendingLevel } = useExperienceLevel();
  const { syncModeFromServer } = useThemeMode();
  // Requirement 5 (auth session change hardening): the last authenticated
  // user id this provider has actually acted on, primed from AsyncStorage
  // below so a cross-restart user swap (not just a same-session one) is
  // caught too. Compared via `didAuthenticatedUserChange`, which is a
  // no-op for an ordinary token refresh of the SAME user — only a genuine
  // user-id change triggers a cache clear.
  const lastHandledUserIdRef = useRef<string | null>(null);

  // A real (not guest) account with an invite code waiting: ask the server to credit the inviter. On sign-in and at start; the code is
  // only forgotten once the server says it is settled (lib/referralRedeem.ts). The server decides whether the friend counts.
  const accountId = session?.user?.id ?? null;
  const accountIsGuest = canConvertGuestToAccount(session);
  useEffect(() => {
    if (loading || !accountId) return;
    void redeemWaitingReferral(accountIsGuest);
  }, [loading, accountId, accountIsGuest]);

  useEffect(() => {
    let isMounted = true;
    // Set by the first auth event: from then on the event stream, not the late first read, decides the session.
    let authEventSeen = false;

    // Cross-device display density + last-viewed league (see
    // docs/roadmap notes on cross-platform persistence): fetched once per
    // sign-in, applied to this device's local caches. Best-effort — a
    // failure here just means this device keeps whatever it already had
    // locally, never a crash or a blocked sign-in.
    const syncDevicePreferences = async () => {
      try {
        const result = await api.getDevicePreferences();
        if (!result.ok) return;
        await syncDensityFromServer(result.ui_density);
        // Always applied, including null (unanswered), so a different
        // account signing in on this device never inherits the last one's
        // cached experience level.
        const serverLevel = normalizeExperienceLevel(result.experience_level);
        syncLevelFromServer(serverLevel);
        await flushPendingLevel(serverLevel);
        // Only a theme the account really picked is adopted: an account that never chose reports a fallback, which
        // must not be stored here as if it were a choice (the default is Auto, the device's own setting).
        await syncModeFromServer(result.theme_mode_set === true ? result.theme_mode : null);
        if (result.last_league) {
          await syncLastLeagueFromServer({
            leagueId: result.last_league.league_id,
            leagueName: result.last_league.league_name,
          });
        }
      } catch {
        // Best-effort.
      }
    };

    // Requirement 5: if the authenticated user differs from whoever the
    // persisted query cache was last confirmed to belong to, clear it
    // *before* letting the rest of this effect proceed to sync/fetch that
    // user's private data. Also keeps queryKeys.ts's per-user key scoping
    // (authScope.ts) and the cross-restart marker in sync going forward.
    const handleAuthenticatedUserId = async (nextUserId: string | null) => {
      if (didAuthenticatedUserChange(lastHandledUserIdRef.current, nextUserId)) {
        await clearAuthenticatedQueryCache();
        // Same trigger, same guarantee for the user-scoped local state (lib/accountScope.ts).
        await purgeAccountStorage();
        // Same trigger for the push token: the in-memory token belonged to the previous user. The session
        // effects below re-register it for the new user, and the backend moves it (one owner per token).
        forgetPushTokenForUserChange();
      }
      lastHandledUserIdRef.current = nextUserId;
      setCurrentAuthScopeUserId(nextUserId);
      await writeStoredAuthScopeUserId(AsyncStorage, nextUserId);
      // Scopes local state to this user; the first sign-in after the upgrade adopts the old plain keys.
      await userStorage.applyUser(nextUserId);
    };

    void (async () => {
      lastHandledUserIdRef.current = await readStoredAuthScopeUserId(AsyncStorage);
      if (!isMounted) return;

      // A failed or slow read is never an endless loading state, and never a sign-out while the saved sign-in is still there
      // (lib/sessionLookup.ts, lib/firstSessionRead.ts). An answer that arrives after the deadline is taken over below.
      const first = await readFirstSession<Session>({
        getSession: () => supabase.auth.getSession(),
        readStored: readStoredSession,
      });
      if (!isMounted) return;
      const adopt = async (next: Session | null) => {
        await handleAuthenticatedUserId(next?.user?.id ?? null);
        if (!isMounted) return;
        sessionRef.current = next;
        setSession(next);
        setLoading(false);
        if (next) {
          void identifyRevenueCatUser(next.user.id);
          void syncPushToken({ requestPermission: false });
          void syncDevicePreferences();
        }
      };
      await adopt(first.session);
      if (first.late) {
        void first.late.then(async (found) => {
          // An auth event that came in meanwhile is newer than this answer (a sign-out must stay a sign-out); an unchanged
          // session needs nothing. A different account goes through handleAuthenticatedUserId, which clears the old one's data.
          if (!isMounted || !found || authEventSeen) return;
          if (sessionRef.current?.user?.id === found.user.id) {
            sessionRef.current = found;
            setSession(found);
            return;
          }
          await adopt(found);
        });
      }
    })();

    const { data: subscription } = supabase.auth.onAuthStateChange(
      (event, eventSession) => {
        authEventSeen = true;
        void (async () => {
          const nextSession = sessionToKeep({
            event,
            found: eventSession,
            stored: eventSession || event === 'SIGNED_OUT' ? null : await readStoredSession(),
          });
          const nextUserId = nextSession?.user?.id ?? null;
          if (!isMounted) return;
          await handleAuthenticatedUserId(nextUserId);
          if (!isMounted) return;

          if (isForcedSignOut({ event, hadSession: Boolean(sessionRef.current), userInitiated: userSignOutRef.current })) {
            setSessionEnded(true);
          } else if (nextSession) {
            setSessionEnded(false);
          }
          if (event === 'SIGNED_OUT') userSignOutRef.current = false;
          sessionRef.current = nextSession;
          setSession(nextSession);
          // signup_completed / guest_session_started for every sign-up path, once per account (no-op while
          // analytics is off). See lib/accountEvents.ts.
          if (nextSession) {
            void detectAccountEvent(nextSession.user, AsyncStorage).then((accountEvent) => {
              if (!accountEvent) return;
              if (accountEvent.event === 'signup_completed') {
                trackEvent('signup_completed', { signup_method: accountEvent.method });
              } else {
                trackEvent('guest_session_started');
              }
            });
          }
          // Signed out: drop the cached experience level so beginner copy
          // never carries over to whoever signs in next.
          if (!nextSession) {
            syncLevelFromServer(null);
          }
          if (nextSession) {
            void identifyRevenueCatUser(nextSession.user.id);
            void syncPushToken({ requestPermission: false });
            // Only re-pull device preferences (density/theme/last-league)
            // on a session actually being established (a real sign-in, or
            // this listener's own initial emission) — never on a plain
            // TOKEN_REFRESHED, which Supabase fires routinely whenever the
            // app comes back to the foreground with a near-expiry token,
            // completely unrelated to the user changing anything. Syncing
            // there re-fetched the server's copy and overwrote whatever
            // was set locally; if that local change's own write to the
            // server hadn't landed yet (e.g. the user backgrounded the
            // app right after flipping Guided/Compact in Settings — a
            // routine mobile interaction, not an edge case), the next
            // foreground silently reverted the toggle back to its old
            // value, which is exactly what made it look like switching
            // modes "didn't do anything".
            if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN') {
              void syncDevicePreferences();
            }
          }
        })();
      },
    );

    return () => {
      isMounted = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      loading,
      signIn: async (rawEmail, password) => {
        const email = normalizeEmail(rawEmail);
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        // Same login_completed as web's signIn (password sign-ins only; no-op while analytics is off).
        if (!error) trackLoginCompleted();
        return { error: error?.message ?? null };
      },
      signUp: async (rawEmail, password) => {
        const email = normalizeEmail(rawEmail);
        // Without this, Supabase's confirmation link falls back to the
        // project's Site URL — the web app — which is a confusing surface
        // switch for someone who started signing up on mobile. This at
        // least opens back into this app; Apple/Google sign-in (no email
        // confirmation step at all) is the real fix for that flow.
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: 'fantasygmlab://' },
        });
        // Same as web's signUp: a confirmation email pending is signup_started (an auto-confirmed session reports
        // signup_completed through detectAccountEvent), and Supabase's empty-identities reply means the account
        // already existed, which is not a new signup.
        const alreadyExists = Boolean(data?.user && data.user.identities && data.user.identities.length === 0);
        if (!error && !data.session && !alreadyExists) {
          trackSignupStarted();
        }
        // An existing account answers with no error, no session and no email: say so (web's wording) instead of "check your email".
        if (alreadyExists) return { error: EXISTING_ACCOUNT_MESSAGE, signedIn: false };
        return { error: error?.message ?? null, signedIn: Boolean(data?.session) };
      },
      resetPassword: async (rawEmail) => {
        const { error } = await supabase.auth.resetPasswordForEmail(normalizeEmail(rawEmail));
        return { error: error?.message ?? null };
      },
      isGuest: canConvertGuestToAccount(session),
      sessionEnded,
      convertGuestToAccount: async (email, password) => {
        const validationError = validateGuestConversionInput(email, password);
        if (validationError) return { error: validationError };
        if (!canConvertGuestToAccount(session)) {
          return { error: 'Only a guest session can be converted to an account.' };
        }
        const { error } = await supabase.auth.updateUser({ email, password });
        if (!error) return { error: null };
        const failure = classifyGuestLinkError(error);
        return { error: guestLinkFailureMessage(failure, error.message), failure };
      },
      signInAsGuest: async () => {
        // Requires "Allow anonymous sign-ins" enabled in the Supabase
        // dashboard (Authentication -> Settings) — a project config toggle,
        // not something this call can turn on itself. Everything
        // downstream (saved leagues, Sleeper linking, entitlement) keys off
        // the session's user id, never email, so an anonymous session works
        // transparently through the rest of the app.
        // Reuse a persisted session and share one in-flight request: guarding on the React `session` value alone minted a
        // new anonymous user per call (double tap, session still loading).
        if (guestSessionInFlight) return guestSessionInFlight;
        const run = (async () => {
          try {
            const { data } = await supabase.auth.getSession();
            if (data?.session) return { error: null };
          } catch {
            // unreadable stored session: a new guest is the only way forward
          }
          const { error } = await supabase.auth.signInAnonymously();
          return { error: error?.message ?? null };
        })();
        guestSessionInFlight = run;
        const clear = () => {
          if (guestSessionInFlight === run) guestSessionInFlight = null;
        };
        void run.then(clear, clear);
        return run;
      },
      // This device only: signing out on the phone must not end the sign-in on the website, or the other way round.
      signOut: async () => {
        userSignOutRef.current = true;
        // Push-token unregistering needs the still-active session/access
        // token to call the backend, so it must run before anything below
        // invalidates it.
        await unregisterThenDropSession({
          unregisterPush: unregisterCurrentPushToken,
          dropSession: async () => {
        try {
          await signOutHere();
          sessionRef.current = null;
          setSession(null);
          await signOutRevenueCatUser();
        } finally {
          // Requirement 1: always clear authenticated/persisted query
          // state on sign-out, even if supabase/RevenueCat sign-out above
          // threw — a cache-clear (or anything else here) failure must
          // never leave the user stuck unable to sign out, and stale
          // authenticated data must never survive to the next session
          // regardless of how sign-out got here. clearAuthenticatedQueryCache
          // itself never throws (see its own doc comment).
          await clearAuthenticatedQueryCache();
          await purgeAccountStorage();
          await userStorage.applyUser(null);
          lastHandledUserIdRef.current = null;
          setCurrentAuthScopeUserId(null);
          await writeStoredAuthScopeUserId(AsyncStorage, null);
        }
          },
        });
      },
      deleteAccount: async () => {
        // The `delete-account` edge function (supabase/functions/delete-account)
        // cancels any Stripe subscription FIRST, revokes Sign in with Apple
        // (when configured server-side), then deletes auth.users, which
        // cascades to every app table. If billing can't be cancelled it
        // refuses and nothing is deleted. App Store / Play subscriptions are
        // managed by the store and are not cancellable from here.
        const { data } = await supabase.auth.getSession();
        const accessToken = data.session?.access_token;
        if (!accessToken) return { error: 'Sign in again to delete your account.' };
        const { error } = await requestAccountDeletion({
          supabaseUrl: env.supabaseUrl,
          anonKey: env.supabaseAnonKey,
          accessToken,
          fetchFn: (url, init) => fetch(url, init),
          getAppleAuthorizationCode: hasAppleIdentity(data.session?.user)
            ? getAppleAuthorizationCodeForRevocation
            : undefined,
        });
        if (error) return { error };
        // Same ordering/guarantee as signOut above: push-token unregister
        // first (needs the still-live session), then best-effort
        // sign-out/cache-teardown that always completes via `finally`.
        await resetAnalyticsIdentity(); // the device id and queued events go with the account
        userSignOutRef.current = true;
        await unregisterThenDropSession({
          unregisterPush: unregisterCurrentPushToken,
          dropSession: async () => {
        try {
          await signOutHere();
          sessionRef.current = null;
          setSession(null);
          await signOutRevenueCatUser();
        } finally {
          await clearAuthenticatedQueryCache();
          await purgeAccountStorage();
          await userStorage.applyUser(null);
          lastHandledUserIdRef.current = null;
          setCurrentAuthScopeUserId(null);
          await writeStoredAuthScopeUserId(AsyncStorage, null);
        }
          },
        });
        return { error: null };
      },
    }),
    [session, loading, sessionEnded],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

/** Like useAuth, but undefined outside a provider (shared states that must also render in isolation, e.g. ErrorState). */
export function useOptionalAuth(): AuthContextValue | undefined {
  return useContext(AuthContext);
}
