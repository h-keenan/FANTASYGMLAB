"use client";

import { readSavedLeagues, savedLeagueColumns } from "@/lib/archivedLeagues";
import dynamic from "next/dynamic";
import { useSearchParams } from "@/lib/useSearchParams";
import { loadWithRetry, openChunk, warmChunks } from "@/lib/lazyChunk";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { useAuth } from "@/context/AuthContext";
import { ErrorState } from "@/components/ErrorState";
import { ConnectModeTabs } from "@/components/ConnectModeTabs";
import { HeroConnectPlaceholder } from "@/components/LandingHeroCard";
import { OnboardingShell } from "@/components/OnboardingShell";
import { Sheet } from "@/components/ui/Sheet";
import { trackFeatureUse, trackUse } from "@/lib/analytics";
import { setLandingPending, setLandingSignedIn } from "@/lib/landingPending";
import { leagueHomePath } from "@/lib/leaguePlatform";
import { analyzerBridgePath, bridgePickerPath, consumePendingBridge, pathAfterLeagueChosen } from "@/lib/tradeBridge";
import {
  consumeProtectedReturnPath,
  consumeProtectedReturnPathForNewAccount,
  discardProtectedReturnPath,
  returnPathIsNotTheirs,
} from "@/lib/protectedRouteReturn";
import { api } from "@/lib/api";
import { hasPendingLandingOverride, readLastLeague } from "@/lib/lastLeagueHint";
import { supabase } from "@/lib/supabase";
import { DEVICE_PROGRESS_ID, hasCompletedOnboardingStep, markOnboardingStepCompleted, trialOfferState } from "@/lib/onboardingProgress";
import { armTrialOffer, firstRunStage, funnelStepIndex } from "@/lib/firstRunFlow";
import { trackOnboarding, trackOnboardingStepViewed } from "@/lib/onboardingAnalytics";
import type { SignInHeading } from "@/components/SignInForm";
import { maskSavedLeagueRows } from "@/lib/privacy";
import { LANDING_FRONT_DOOR } from "@/lib/landingFrontDoor";
import { LANDING_CONNECT_EVENT, LANDING_SIGNIN_EVENT } from "@/lib/landingSample";
import { landingEntryFromHash } from "@/lib/landingEntry";
import { focusLandingField } from "@/lib/landingHeroField";
import { useRouter } from "@/lib/useAppRouter";

/**
 * Reserves the sign-in card's slot while auth is still resolving (and as
 * this island's Suspense fallback during static prerender), so the
 * server-rendered hero/app-store content around it doesn't jump when the
 * real form arrives. Deliberately has no "Loading…" text: crawlers see the
 * marketing copy, not a loading state.
 */
/**
 * Both values are ours: the server builds the checkout return URLs (hosted
 * success_url and embedded return_url). The embedded flow used to return
 * "complete", which this page didn't recognize, so a paying user was
 * dropped back on the first onboarding step.
 */
export function isBillingReturn(value: string | null | undefined): boolean {
  return value === "success" || value === "complete";
}

function subscribeHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}
/** Drop #sign-in once the log in pop-up is closed, so it stays closed and a later link to it opens it again. */
function clearSignInHash() {
  if (landingEntryFromHash(window.location.hash) !== "signin") return;
  window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  window.dispatchEvent(new Event("hashchange"));
}
const readLandingEntry = () => landingEntryFromHash(window.location.hash) ?? "";

// The connect form (Sleeper / ESPN / Yahoo), the onboarding cards and the sign-in form are the bulk of this island's code, and a visitor
// only meets them after scrolling to "Connect your league", tapping Log in, or once signed in. They download on their own chunks (fetched
// when the browser is idle, so they are usually there by then) and show the same reserved slot meanwhile. A failed download is asked for
// again once, then the page's error screen offers "Try again".
const loadOnboardingCards = loadWithRetry(() => import("@/components/OnboardingCards"));
const loadSleeperForm = loadWithRetry(() => import("@/components/SleeperImportForm"));
const loadSignInForm = loadWithRetry(() => import("@/components/SignInForm"));
const slot = () => <LandingAuthSlotPlaceholder />;
// The hero form waits on the same card the server drew, so the page does not change shape when it arrives.
const heroSlot = () => <HeroConnectPlaceholder />;
const OnboardingCards = dynamic(() => openChunk(loadOnboardingCards).then((m) => m.OnboardingCards), { ssr: false, loading: slot });
const SleeperImportForm = dynamic(() => openChunk(loadSleeperForm).then((m) => m.SleeperImportForm), { ssr: false, loading: heroSlot });
const SignInForm = dynamic(() => openChunk(loadSignInForm).then((m) => m.SignInForm), { ssr: false, loading: slot });

export function LandingAuthSlotPlaceholder() {
  // 8.25rem = the measured height of the signed-out sign-in card at phone
  // width (131px). The old 15rem slot collapsed by ~110px when the real form
  // arrived and shoved the content below it up (landing CLS 0.11, 2026-10 audit).
  return <div aria-busy="true" className="w-full" style={{ minHeight: "8.25rem" }} />;
}

/**
 * The auth-dependent part of the landing page: the returning-user
 * redirect, sign-in form, onboarding cards, paywall, ?billing=success
 * handling, and `landing_viewed` analytics. Moved verbatim out of
 * app/page.tsx (which is now a server component rendering the static
 * marketing content around this island, so crawlers that don't run JS
 * still see it).
 *
 * The one behavioral difference is mechanical: where the old page returned
 * a full-page <LoadingScreen /> while `loading || checkingSavedLeagues`,
 * this island instead flags the landing root as pending (see
 * lib/landingPending.ts), which swaps the visible content for the same
 * server-rendered LoadingScreen via CSS. A returning user about to be
 * redirected still sees only the loading screen, never the marketing copy.
 */
export function LandingAuthIsland() {
  const { session, loading, callbackNotice } = useAuth();
  // A signed-out visitor is the one who meets these forms; a signed-in one is on their way to their league, so nothing is fetched for them.
  const signedOutKnown = !loading && !session;
  useEffect(() => (signedOutKnown ? warmChunks(loadSignInForm, loadSleeperForm, loadOnboardingCards) : undefined), [signedOutKnown]);
  // True once Connect started a disposable guest session on THIS page view: the connect form stays mounted (no carousel,
  // no saved-leagues redirect) so the one-field flow finishes in place. A returning guest still gets the redirect.
  const [guestFlow, setGuestFlow] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();
  const [accountReady, setAccountReady] = useState(false);
  // Returning from a completed checkout (?billing=success): they already have
  // Pro, so the intro is skipped and no trial offer is armed.
  const returnedFromCheckout = isBillingReturn(searchParams.get("billing"));
  const [carouselDoneState, setCarouselDone] = useState(() => returnedFromCheckout);
  const [checkingSavedLeagues, setCheckingSavedLeagues] = useState(false);
  // A failed saved-leagues read is not "zero leagues": it shows Retry and never the new-user connect flow.
  const [savedLeaguesFailed, setSavedLeaguesFailed] = useState(false);
  const [savedLeaguesRetry, setSavedLeaguesRetry] = useState(0);
  // UX audit 2026-10-27: a signed-in account with no saved league yet used to
  // replay the carousel and trial offer on every visit to "/". Steps already
  // completed/skipped on this browser for this account stay done.
  const userId = session?.user?.id ?? null;
  // The intro (level + value) is per device as well as per account. A signed-out visitor no longer meets it before the
  // landing: LandingCtas runs it AFTER they pick sample or connect, and marks the device so it never repeats.
  const carouselSeen = carouselDoneState || hasCompletedOnboardingStep(userId, "carousel") || hasCompletedOnboardingStep(DEVICE_PROGRESS_ID, "carousel");
  // Checkout completion is no longer recorded server-side as a client-visible
  // event (billing webhooks moved to Supabase edge functions), so the return
  // itself is counted: feature_use billing/checkout_return. Once per page load.
  const checkoutReturnTracked = useRef(false);
  useEffect(() => {
    if (!returnedFromCheckout || checkoutReturnTracked.current) return;
    checkoutReturnTracked.current = true;
    trackUse("billing", "checkout_return", { props: { result: "success", source_surface: "landing_hero" } });
  }, [returnedFromCheckout]);
  const skippedExistingSession = useRef(false);
  // Guards the one-time `landing_viewed` fire below -- see its own effect's
  // doc comment for why a plain `!loading && !checkingSavedLeagues` check
  // isn't safe here on its own.
  const welcomeViewTracked = useRef(false);
  // Distinguishes "the saved-leagues redirect check genuinely finished and
  // found nothing to redirect to" (safe to count as a real landing view)
  // from "checkingSavedLeagues just hasn't flipped true yet this tick"
  // (same false value, opposite meaning) -- see the effect below.
  const savedLeaguesCheck = useRef<"idle" | "pending" | "resolved">("idle");

  // Keeps the landing root's pending flag (LoadingScreen instead of the
  // marketing content) in sync with the real auth state, before paint.
  // While `loading`, leaves whatever the server HTML's inline script
  // decided alone: it already flagged a likely returning user, and
  // flipping a brand-new visitor's already-visible hero to a loader and
  // back would be a worse flash than either. Once auth resolves, the same
  // one-tick race the `landing_viewed` effect below documents applies
  // here: a session with a saved-leagues check that hasn't `"resolved"`
  // yet is still about to redirect (or about to start checking), so it
  // stays pending -- only a genuinely resolved, nothing-to-redirect-to
  // check (or no session at all) reveals the page.
  useLayoutEffect(() => {
    if (loading) return;
    // A guest connect in progress (guestFlow) is not a returning user about to be redirected: its form, errors and league list
    // must stay on screen while the lookup runs. Without this the page flipped to the loader the moment the guest session began.
    setLandingPending(checkingSavedLeagues || (!!session && !guestFlow && savedLeaguesCheck.current !== "resolved"));
  }, [loading, session, checkingSavedLeagues, guestFlow]);

  // A returning user (page refresh with a still-valid persisted Supabase
  // session) should land straight in their league, not be asked to sign in
  // again, and not have to pick a league back out of a list every time
  // either (coridian_, 2026-10-17: "the website needs to remember that
  // you've signed in, and whenever you open it, it needs to take you to
  // the dashboard"). Mirrors mobile's own HomeScreen auto-nav exactly:
  // one saved league jumps straight to its Today page; two or more reopen the
  // last-used league's Today (Home, the league list, only when none is remembered);
  // zero saved leagues falls through to the normal sign-in flow below.
  // Only applies once, on load — never re-triggers mid-flow.
  // Signed in => onboarding view: hide the marketing blocks (CSS keys off this).
  const signedIn = (!!session || accountReady) && !guestFlow;
  useLayoutEffect(() => {
    if (loading) return;
    setLandingSignedIn(signedIn);
  }, [loading, signedIn]);

  useEffect(() => {
    if (loading || !session || skippedExistingSession.current || guestFlow) return;
    skippedExistingSession.current = true;
    savedLeaguesCheck.current = "pending";
    setAccountReady(true);
    setCheckingSavedLeagues(true);
    // Fast path for the common returning visit: this device remembers the league this user last opened, and nothing
    // asks for a different landing (a trade handed over from the public analyzer, a protected page to return to). Go
    // straight there instead of waiting for saved_leagues (and, with several leagues, device preferences) first: that
    // is two serial round trips before the route's own chunk and data requests could even start. The inline early-fetch
    // script already has that league's Today request in flight. If the league is gone, Today clears the hint and the
    // normal path below runs on the next visit.
    const remembered = readLastLeague(session.user.id);
    if (remembered && !hasPendingLandingOverride()) {
      router.replace(leagueHomePath(remembered.id, remembered.name || remembered.id));
      return;
    }
    (async () => {
      try {
        const { data, error } = await readSavedLeagues<{ league_id: string; league_name: string | null }>((withArchivedAt) =>
          Promise.resolve(supabase.from("saved_leagues").select(savedLeagueColumns("league_id, league_name", withArchivedAt))),
        );
        if (error || !data) {
          console.error("Failed to load saved leagues after sign-in", error);
          savedLeaguesCheck.current = "resolved";
          setSavedLeaguesFailed(true);
          setCheckingSavedLeagues(false);
          return;
        }
        const leagues = maskSavedLeagueRows(data ?? []);
        if (leagues.length >= 1) {
          // Public Trade Analyzer bridge: a returning user who built a trade
          // there lands in it (their only league, or a league picker), not
          // on the generic home. Consumed once; see lib/tradeBridge.ts.
          const bridge = consumePendingBridge();
          if (bridge) {
            router.replace(
              leagues.length === 1
                ? analyzerBridgePath(leagues[0].league_id, leagues[0].league_name || leagues[0].league_id, bridge)
                : bridgePickerPath(bridge),
            );
            return;
          }
          // P0 UX audit, 2026-10-27: an existing account (already past
          // onboarding, which is exactly what "leagues.length >= 1" means
          // here) that got signed out of /premium or /connect-league used
          // to always land on Dashboard/Portfolio after signing back in,
          // losing whatever they actually clicked through for. Only
          // consumed here, never for a brand-new signup still going
          // through the carousel/paywall below (that branch never reaches
          // this far) -- see protectedRouteReturn.ts's own comment.
          // Read once and dropped either way. A friend's league link is not for someone who is not in that league.
          const returnPath = consumeProtectedReturnPath();
          if (returnPath && !returnPathIsNotTheirs(returnPath, leagues.map((row) => row.league_id))) {
            router.replace(returnPath);
            return;
          }
        }
        if (leagues.length === 1) {
          const only = leagues[0];
          router.replace(leagueHomePath(only.league_id, only.league_name || only.league_id));
          return;
        }
        if (leagues.length > 1) {
          // Today is the landing: reopen the league they used last (when still saved) instead of
          // sending them to the Pro-only Portfolio to pick again. Portfolio only when none is known.
          const last = await api.getDevicePreferences().then((p) => p.last_league, () => null);
          const match = last ? leagues.find((row) => row.league_id === last.league_id) : undefined;
          router.replace(match ? leagueHomePath(match.league_id, match.league_name || match.league_id) : "/leagues");
          return;
        }
        // No league of their own yet, but they came from an invite: open it now, setup can wait.
        const invitePath = consumeProtectedReturnPathForNewAccount();
        if (invitePath) {
          router.replace(invitePath);
          return;
        }
        savedLeaguesCheck.current = "resolved";
        setCheckingSavedLeagues(false);
      } catch (err) {
        // Previously silent — a failure here left zero trace anywhere,
        // the same invisible-failure gap found and fixed today in
        // services/stripe_webhook_service.py and
        // services/revenuecat_webhook_service.py. console.error at least
        // makes it visible in a browser's own dev tools during a future
        // repro, even without a telemetry pipeline wired up yet.
        console.error("Failed to load saved leagues after sign-in", err);
        savedLeaguesCheck.current = "resolved";
        setSavedLeaguesFailed(true);
        setCheckingSavedLeagues(false);
      }
    })();
  }, [loading, session, router, guestFlow, savedLeaguesRetry]);

  // Fires `landing_viewed` exactly once per visitor, only once we're sure
  // they're actually looking at the sign-in form / onboarding carousel /
  // paywall / Sleeper import form below -- never for a signed-in visitor
  // who's about to get auto-redirected straight to their Dashboard or
  // Portfolio by the effect above. The naive version of this check
  // (`!loading && !checkingSavedLeagues`) is NOT safe on its own: on the
  // very first render after a persisted session is found, this component
  // re-renders with `checkingSavedLeagues` still at its stale initial
  // `false` -- the effect above hasn't committed its own `setChecking
  // SavedLeagues(true)` yet, since that state update only lands on the
  // NEXT render, not this one. Without the `savedLeaguesCheck` ref, that
  // one-tick race would record a landing view for every returning user,
  // including ones who never actually see this page's content.
  useEffect(() => {
    if (welcomeViewTracked.current || loading) return;
    // A failed saved-leagues read shows Try again, not the landing: not a landing view.
    if (session && savedLeaguesFailed) return;
    if (!session) {
      // No session at all: definitely rendering the sign-in form, not
      // redirecting anywhere.
      welcomeViewTracked.current = true;
      trackFeatureUse("landing_viewed", { props: { source_surface: "landing_hero" } });
      return;
    }
    // A session exists -- only count this as a real view once the saved-
    // leagues redirect check has actually run to completion and found
    // nothing to redirect to (`"resolved"`). Still `"idle"` or `"pending"`
    // means either the check hasn't started yet this tick, or it's still
    // in flight / about to redirect away -- never a real view either way.
    if (savedLeaguesCheck.current === "resolved" && !checkingSavedLeagues) {
      welcomeViewTracked.current = true;
      trackFeatureUse("landing_viewed", { props: { source_surface: "landing_hero" } });
    }
  }, [loading, session, checkingSavedLeagues, savedLeaguesFailed]);

  const handleLeagueChosen = async (leagueId: string, leagueName: string) => {
    // A guest connect has no `userId` in this render's closure yet (the disposable session was created by Connect), and
    // the offer is armed per account: resolve the live session so first_league_view can fire for every first connect.
    let armUserId = userId;
    if (!armUserId) {
      try {
        armUserId = (await supabase.auth.getSession()).data.session?.user?.id ?? null;
      } catch {
        armUserId = null;
      }
    }
    // Dashboard for Sleeper, My Team for ESPN (no ESPN Dashboard yet).
    // A trade carried over from the public Trade Analyzer opens in this
    // league's analyzer; otherwise the usual league home.
    const destination = pathAfterLeagueChosen(leagueId, leagueName);
    // They have their own league now: a link remembered from before sign-in (a friend's league page) no longer applies.
    discardProtectedReturnPath();
    // Paywall AFTER connect AND after the first league view (owner decision
    // 2026-11): no wall here. Arm the dismissible trial-offer card that the
    // league's Today view shows (components/FirstValueOfferCard.tsx), once.
    // Returning from a completed checkout means they already have Pro.
    if (!returnedFromCheckout && armTrialOffer(trialOfferState(armUserId)) === "armed") {
      markOnboardingStepCompleted(armUserId, "offer_armed");
    }
    trackOnboarding("completed", { step: "connect", step_index: funnelStepIndex("connect") });
    router.push(destination);
  };

  // Funnel: the connect step was shown (connect rate = connect step_viewed -> league_import_completed -> first_league_view).
  const stage = firstRunStage({ signedIn: accountReady, introSeen: carouselSeen, leagueCount: 0 });
  // Signed out (or in the middle of the guest connect): the landing IS the one-field connect form, in the hero from the first
  // paint. The welcome tour is not a gate: "Practice for free" keeps its path, and a signed-in person with no league still gets
  // the tour below.
  const showHero = LANDING_FRONT_DOOR === "connect" && (!session || guestFlow);
  const connectViewed = stage === "connect" || showHero;
  // "Saw the form". 2027-01-01 CHANGE OF MEANING: until then the signed-out form sat collapsed at the bottom of the page and
  // this counted only visitors who asked for it (tapped Connect, or scrolled to it). The form is now in the hero, so the same
  // event counts visitors whose screen showed it, which is nearly everyone who stays for a moment. Numbers from before that date
  // and after are not comparable, so the event now also carries item_kind=hero_form (docs/analytics-coverage-2026-10.md).
  const [connectSeen, setConnectSeen] = useState(false);
  const hashEntry = useSyncExternalStore(subscribeHash, readLandingEntry, () => "");
  const hashAsked = hashEntry === "connect";
  // Log in is a pop-up over the page (header button or a #sign-in link), separate from the connect card.
  const [signInAsked, setSignInRequested] = useState(false);
  // Back from Apple, Google or an email link that did not finish: the pop-up opens by itself, because the form says why.
  const [noticeClosed, setNoticeClosed] = useState(false);
  // The pop-up owns its one title; the form names each of its screens through this ("Enter your password", "One quick check").
  const [signInHeading, setSignInHeading] = useState<SignInHeading | null>(null);
  const signInOpen = signInAsked || hashEntry === "signin" || (Boolean(callbackNotice) && !noticeClosed);
  const closeSignIn = () => {
    setSignInRequested(false);
    setNoticeClosed(true);
    clearSignInHash();
  };
  const heroRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!showHero) return;
    // The sticky button (and any other "connect" link on the page): back to the field, cursor in it.
    const open = () => {
      focusLandingField();
      setConnectSeen(true);
    };
    const openSignIn = () => setSignInRequested(true);
    window.addEventListener(LANDING_CONNECT_EVENT, open);
    window.addEventListener(LANDING_SIGNIN_EVENT, openSignIn);
    return () => {
      window.removeEventListener(LANDING_CONNECT_EVENT, open);
      window.removeEventListener(LANDING_SIGNIN_EVENT, openSignIn);
    };
  }, [showHero]);
  // A #get-started link from a public page or the header: the form is already at the top; put the cursor in it. Once per arrival.
  const hashFocused = useRef(false);
  useEffect(() => {
    if (!showHero || loading || checkingSavedLeagues) return;
    if (!hashAsked) {
      hashFocused.current = false;
      return;
    }
    if (hashFocused.current) return;
    hashFocused.current = true;
    focusLandingField();
  }, [showHero, loading, checkingSavedLeagues, hashAsked]);
  useEffect(() => {
    if (!showHero || loading || checkingSavedLeagues) return;
    const node = heroRef.current;
    if (!node) return;
    if (typeof IntersectionObserver === "undefined") {
      // No way to tell what is on screen (very old browsers): the form is in the hero, count it as seen.
      const timer = window.setTimeout(() => setConnectSeen(true), 0);
      return () => window.clearTimeout(timer);
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setConnectSeen(true);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [showHero, loading, checkingSavedLeagues]);
  useEffect(() => {
    if (showHero ? connectSeen : connectViewed) trackOnboardingStepViewed("connect", funnelStepIndex("connect"), showHero ? { item_kind: "hero_form" } : undefined);
  }, [showHero, connectSeen, connectViewed]);

  // Signed-out, auth still resolving: the same card the server drew (nothing moves when the real form takes over).
  if (loading && LANDING_FRONT_DOOR === "connect") {
    return <HeroConnectPlaceholder />;
  }
  if (loading || checkingSavedLeagues) {
    return <LandingAuthSlotPlaceholder />;
  }

  if (savedLeaguesFailed && session && !guestFlow) {
    return (
      <ErrorState
        bare
        message="Your leagues didn't load. Check your connection and try again."
        onRetry={() => {
          skippedExistingSession.current = false;
          // Back to "checking" in the same render that drops the strip: waiting for the effect to do it would paint one frame
          // of the signed-out landing/connect content for a signed-in person.
          savedLeaguesCheck.current = "pending";
          setLandingPending(true);
          setCheckingSavedLeagues(true);
          setSavedLeaguesFailed(false);
          setSavedLeaguesRetry((n) => n + 1);
        }}
      />
    );
  }

  const logInSheet =
    showHero && signInOpen ? (
      <Sheet
        open
        onClose={closeSignIn}
        title={signInHeading?.title ?? "Log in"}
        description={signInHeading ? signInHeading.description : "New here? The same steps create your free account."}
        size="sm"
        testId="log-in"
      >
        <SignInForm
          embedded
          onHeading={setSignInHeading}
          onSignedIn={() => {
            closeSignIn();
            setGuestFlow(false);
            setAccountReady(true);
          }}
        />
      </Sheet>
    ) : null;

  if (showHero) {
    return (
      <>
        {logInSheet}
        {/* The landing's one h1 is the hero headline above; the card's title is an h2. */}
        <div ref={heroRef} data-testid="connect-hero">
          <SleeperImportForm
            variant="hero"
            onLeagueChosen={handleLeagueChosen}
            onStartSession={() => {
              setGuestFlow(true);
            }}
            onSignInClick={() => setSignInRequested(true)}
          />
        </div>
      </>
    );
  }

  if (stage === "sign_in") return <SignInForm onSignedIn={() => setAccountReady(true)} />;

  return stage === "intro" ? (
    <OnboardingCards
      // Signed in already (this stage needs an account), so no Sign in button; Skip is pinned on every card.
      connectSlot={<SleeperImportForm variant="onboarding" submitLabel="Connect Sleeper" onLeagueChosen={handleLeagueChosen} />}
      onDone={() => {
        markOnboardingStepCompleted(userId, "carousel");
        markOnboardingStepCompleted(DEVICE_PROGRESS_ID, "carousel");
        setCarouselDone(true);
      }}
    />
  ) : (
    <OnboardingShell>
      <div className="onboarding-connect" data-testid="connect-first-heading">
        {returnedFromCheckout ? (
          <p role="status" className="text-sm font-bold text-center" style={{ color: "var(--color-success)" }}>
            {/* One umbrella completion message for the paid tier (the site says "Pro"
                everywhere, 2026-11-03); tier-agnostic by design. */}
            You&apos;re in. Pro is unlocked. Connect your league to get started.
          </p>
        ) : null}
        <header className="flex flex-col gap-1">
          <h1 className="onboarding-headline onboarding-headline--sm">Connect your league</h1>
          <p className="onboarding-body">Pick where your league lives. We read your real roster and build your first Today briefing.</p>
        </header>
        <ConnectModeTabs>
          <SleeperImportForm onLeagueChosen={handleLeagueChosen} />
        </ConnectModeTabs>
      </div>
    </OnboardingShell>
  );
}
