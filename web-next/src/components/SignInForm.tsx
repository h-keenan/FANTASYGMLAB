"use client";

import { useEffect, useState } from "react";

import { useAuth } from "@/context/AuthContext";
import { useFieldError } from "@/lib/fieldError";
import { AgeGate } from "./AgeGate";
import { hasPassedAgeGate, setPassedAgeGate } from "@/lib/ageGateStorage";
import { Button } from "@/components/Button";
import { Input, PasswordInput } from "@/components/Input";
import { OAuthButton } from "@/components/OAuthButton";
import { SESSION_ENDED_NOTICE } from "@/lib/sessionEnded";
import { ACCOUNT_QUESTION, AUTH_OFFLINE_MESSAGE, continueWithEmail, CREATE_ACCOUNT, NEW_HERE, plainAuthError, NO_MATCH_MESSAGE, PASSWORD_HINT, PASSWORD_MIN_LENGTH, RESET_MY_PASSWORD, TRY_PASSWORD_AGAIN, WRONG_PASSWORD_MESSAGE } from "@/lib/emailSignIn";

/**
 * Ports modules/account_ui.py's render_mobile_auth_entry sign-in/create-
 * account forms, using Supabase JS directly like mobile/src/context/
 * AuthContext.tsx does. Every signIn/signUp call and the email-confirm
 * handling below is unchanged from the original single-step version — only
 * the UI flow and visual treatment changed.
 *
 * Rebuilt 2026-10-18 (coridian_: "Redo the entire auth create account
 * page. It sucks rn. Just an email to get started" — sent right after the
 * day's one real, severe bug: an unrelated background layer silently
 * blocking every click on this exact page). Step 1 asks for only an
 * email, matching that instruction literally; step 2 (password, the age
 * gate for a new account, and the sign-in/create-account toggle) is
 * exactly the previous single-step form's own content, just gated behind
 * having entered an email first — no new auth capability, no guessing
 * whether an email already has an account (Supabase's client SDK has no
 * safe way to check that before an actual attempt), just a cleaner
 * sequence through the same calls. Glass-card treatment matches
 * OnboardingCarousel's already-approved liquid-glass language (this form
 * only ever renders inside the landing page's forced-dark .fd-landing-dark
 * wrapper, so the dark-only glass tokens are always correct here).
 *
 * `signUp` succeeding is not automatically the same thing as being signed
 * in: when the Supabase project requires email confirmation, a successful
 * signUp call returns no error but also creates no session yet. This
 * project currently has email auto-confirm ON (signUp returns an active
 * session immediately), so `AuthContext.signUp`'s `signedIn` flag is
 * checked here rather than assumed either way — covers both configurations
 * without guessing. Calling onSignedIn() when no session actually exists
 * would fall through to SleeperImportForm with useAuth().session still
 * null, which silently creates a disposable anonymous guest session
 * instead (SleeperImportForm's own `if (!session) signInAsGuest()` guard,
 * written for the deliberate "Try without an account" tab) — the user
 * would believe they'd created a real account and continued the flow, but
 * every league they saved would belong to that throwaway anonymous
 * identity, never to the email+password account actually sitting in
 * Supabase.
 *
 * Rebuilt again, same day (Zach, all caps, after the segmented-control
 * version above shipped): "EMAIL AUTH STILL FUCKING BROKEN, I PUT THE
 * EMAIL IN, THEN IT ASKS ME TO SIGN IN OR CREATE ACCOUNT WHEN THAT SHOULD
 * BE AUTOMATICALLY DONE." The explicit Sign in/Create account tabs above
 * were themselves a deliberate fix for a real, separate complaint earlier
 * today (coridian_: the old buried text link was too easy to miss) — this
 * isn't reverting that fix, it's removing the need for ANY pre-choice at
 * all. Step 2 is now just password + one Continue button: attempt
 * signIn first, and only on failure attempt signUp — reusing the exact
 * identities-array signal the "already exists" root-cause fix above
 * already computes to tell "wrong password on a real account" apart from
 * "no account yet" (Supabase's sign-in error is identical generic text
 * for both, same anti-enumeration behavior as signUp). Neither stakeholder
 * ask is actually in conflict: there's no hidden link to miss (coridian_'s
 * original complaint) because there's nothing to choose at all, and it
 * resolves automatically either way (Zach's ask).
 */
/** What the screen is called, one title per screen. `description` is the one line under it. */
export interface SignInHeading {
  title: string;
  description?: string;
}
/** A guest making an account: the age check alone. */
const AGE_HEADING: SignInHeading = { title: "One quick check", description: "Asked before your account is created." };
const ACCOUNT_HEADING: SignInHeading = { title: ACCOUNT_QUESTION, description: NO_MATCH_MESSAGE };
const AGE_HEADING_OAUTH: SignInHeading = { title: "One quick check", description: "Asked before you continue." };

export function SignInForm({
  onSignedIn,
  embedded = false,
  onHeading,
}: {
  onSignedIn: () => void;
  /** Inside a pop-up that already has a frame and a title: no second card and no second heading. */
  embedded?: boolean;
  /**
   * Embedded only: the pop-up owns the one title, so the form tells it what the screen is called (null on the first screen, where the pop-up's
   * own "Log in" stands). Without it an embedded form draws no heading at all.
   */
  onHeading?: (heading: SignInHeading | null) => void;
}) {
  const { signIn, signUp, signInWithOAuth, upgradeGuestWithEmail, isGuest, callbackNotice, resetPassword, sessionEnded } = useAuth();
  // Guest (anonymous) sessions are upgraded in place so the user id and saved
  // data are kept; the notice explains the rare cases where that is impossible.
  const [localNotice, setNotice] = useState<string | null>(null);
  const notice = localNotice ?? callbackNotice?.message ?? (sessionEnded ? SESSION_ENDED_NOTICE : null);
  // Set once linking failed and the user must opt in to a plain sign-in.
  const [plainOAuthChosen, setPlainOAuth] = useState(false);
  const plainOAuth = plainOAuthChosen || (Boolean(callbackNotice) && callbackNotice?.fallback !== "link-failed");
  const [step, setStep] = useState<"email" | "password" | "check-email">("email");
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  // Provider waiting on the age gate (Google/Apple skip the password step, so
  // they get the same date-of-birth gate before redirecting; parity with the
  // mobile LoginScreen, which gates every auth path).
  const [oauthAgePending, setOauthAgePending] = useState<"google" | "apple" | null>(null);
  // "Forgot password?" (P0 UX audit, 2026-10-27): a real password-auth user
  // with no way to recover a forgotten password was a hard lockout on both
  // platforms. Mirrors mobile's LoginScreen resetMode toggle exactly, same
  // enumeration-safe notice copy, same supabase.auth.resetPasswordForEmail
  // call (via AuthContext.resetPassword) — only the completion step differs
  // (see PasswordRecoveryGate, mounted at the root layout).
  const [resetMode, setResetMode] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  // Once a link was sent the button waits for an explicit "Send again", so a double tap cannot spam the inbox.
  const [resetSent, setResetSent] = useState(false);
  // Set only once signIn has actually failed and this turned out to need
  // the signUp fallback — an existing user who signs in correctly never
  // sees this at all.
  const [needsAgeGate, setNeedsAgeGate] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  // The error is about the field on the step being shown (email, then password): aria-invalid + aria-describedby on it.
  const fieldError = useFieldError(error);
  const [busy, setBusy] = useState(false);
  const [oauthBusy, setOauthBusy] = useState<"google" | "apple" | null>(null);

  // Google/Apple both enabled and verified working in Supabase, 2026-10-18.
  // signInWithOAuth redirects away from this page entirely, so the age gate
  // runs BEFORE it (UX audit 2026-10-27: OAuth used to skip it). A browser
  // that already cleared the gate once is not asked again.
  const handleOAuth = async (provider: "google" | "apple") => {
    if (!ageConfirmed && !hasPassedAgeGate()) {
      setError(null);
      setOauthAgePending(provider);
      return;
    }
    await handleOAuthConfirmed(provider);
  };

  const handleOAuthConfirmed = async (provider: "google" | "apple") => {
    setOauthBusy(provider);
    const result = plainOAuth ? await signInWithOAuth(provider, { plain: true }) : await signInWithOAuth(provider);
    if (result.fallback) {
      // Linking to the guest session is not possible; do NOT silently drop
      // the guest's data: ask first. Next click proceeds with plain sign-in.
      setOauthBusy(null);
      setPlainOAuth(true);
      setNotice(result.notice ?? null);
      return;
    }
    if (result.error) {
      setOauthBusy(null);
      setError(plainAuthError(result.error));
    }
    // On success the browser navigates away to the provider; nothing left
    // to do here.
  };

  // Cancelling at Apple/Google (or pressing Back) returns here from the
  // browser's back/forward cache with oauthBusy still set, which left both
  // buttons disabled and grayed out. Clear it whenever the page comes back.
  useEffect(() => {
    const reset = () => setOauthBusy(null);
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) reset();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") reset();
    };
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const handleEmailContinue = (event: React.FormEvent) => {
    event.preventDefault();
    if (!email) return;
    setStep("password");
  };

  const finishGuestUpgrade = async () => {
    const result = await upgradeGuestWithEmail(email, password);
    if (result.outcome === "converted") {
      setBusy(false);
      onSignedIn();
      return;
    }
    if (result.outcome === "confirm-email") {
      setBusy(false);
      setStep("check-email");
      return;
    }
    if (result.outcome === "email-exists") {
      // The email belongs to an existing account: keep the old behavior
      // (plain sign-in) after telling the user the guest data is not merged.
      setNotice(result.error);
      const signInResult = await signIn(email, password);
      setBusy(false);
      if (!signInResult.error) {
        onSignedIn();
        return;
      }
      // Offline says nothing about the password.
      setError(plainAuthError(signInResult.error) === AUTH_OFFLINE_MESSAGE ? AUTH_OFFLINE_MESSAGE : WRONG_PASSWORD_MESSAGE);
      return;
    }
    setBusy(false);
    setError(plainAuthError(result.error));
  };

  /**
   * The one sequence the app shares (lib/emailSignIn): sign in; only when that fails for a reason other than being offline,
   * ask whether they are new, confirm age, and only then create the account. `isNew` is true right after they said so on this form.
   */
  const runEmailSignIn = async (isNew: boolean) => {
    const outcome = await continueWithEmail({
      email,
      password,
      signIn,
      signUp,
      confirmNewAccount: () => isNew,
    }).catch((): Awaited<ReturnType<typeof continueWithEmail>> => ({ kind: "error", message: AUTH_OFFLINE_MESSAGE }));
    setBusy(false);
    if (outcome.kind === "signed-in") {
      onSignedIn();
      return;
    }
    if (outcome.kind === "confirm-new-account") {
      // Asked before any account exists, every time: an old password or a mistyped email must never make a second account.
      setNeedsAgeGate(true);
      return;
    }
    if (outcome.kind === "error") {
      setError(outcome.message);
      return;
    }
    // coridian_, 2026-10-18: "I create an account. It doesn't say anything..." A full dedicated screen can't be scrolled
    // past unread, so a new account that needs confirming gets its own step.
    setStep("check-email");
  };

  const handleResetPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setResetBusy(true);
    setError(null);
    const result = await resetPassword(email);
    setResetBusy(false);
    if (result.error) {
      setError(plainAuthError(result.error));
      return;
    }
    setResetSent(true);
    // Enumeration-safe: identical copy whether or not an account exists for
    // this email (mirrors mobile's LoginScreen and Supabase's own /recover
    // response).
    setNotice("If an account exists for that email, a password reset link has been sent. Check your inbox and spam folder.");
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    if (isGuest) {
      // Skip the sign-in-first attempt: signing in would replace the guest
      // session (new user id). Upgrade in place; fall back inside.
      if (!ageConfirmed && !hasPassedAgeGate()) {
        setBusy(false);
        setNeedsAgeGate(true);
        return;
      }
      await finishGuestUpgrade();
      return;
    }
    await runEmailSignIn(false);
  };

  /** They said they are new, and the age check is behind them: only now may an account be created. */
  const createAccount = () => {
    setAgeConfirmed(true);
    setPassedAgeGate();
    setNeedsAgeGate(false);
    setBusy(true);
    void (isGuest ? finishGuestUpgrade() : runEmailSignIn(true));
  };

  const ageAsked = needsAgeGate;
  const heading: SignInHeading | null = resetMode
    ? { title: "Reset your password", description: "We'll email you a reset link." }
    : step === "check-email"
      ? { title: "Check your email" }
      : step === "email"
        ? oauthAgePending
          ? AGE_HEADING_OAUTH
          : null
        : ageAsked
          ? isGuest
            ? AGE_HEADING
            : ACCOUNT_HEADING
          : { title: "Enter your password" };
  const headingTitle = heading?.title ?? null;
  const headingDescription = heading?.description;
  useEffect(() => {
    if (!embedded) return;
    onHeading?.(headingTitle ? { title: headingTitle, description: headingDescription } : null);
  }, [embedded, onHeading, headingTitle, headingDescription]);
  // Standalone (its own card): the form names its own screen. Embedded: the pop-up does.
  const ownHeading = !embedded && (heading ?? { title: "Get started" });
  const headingBlock = ownHeading ? (
    <div className="flex flex-col gap-1">
      <h2 className="text-lg font-extrabold" style={{ color: "var(--color-text-primary)" }}>
        {ownHeading.title}
      </h2>
      {ownHeading.description ? (
        <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
          {ownHeading.description}
        </p>
      ) : null}
    </div>
  ) : null;

  if (step === "check-email") {
    return (
      <div className="glass-surface flex flex-col gap-3 p-6 text-center items-center">
        {ownHeading ? (
          <h2 className="text-lg font-extrabold" style={{ color: "var(--color-text-primary)" }}>
            {ownHeading.title}
          </h2>
        ) : null}
        <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
          Confirmation link sent to <strong style={{ color: "var(--color-text-primary)" }}>{email}</strong>.
          {isGuest ? " Confirm it to finish; everything as a guest stays with it." : " Confirm it, then sign in."}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            setStep("password");
            setNeedsAgeGate(false);
            setError(null);
          }}
        >
          Back to sign in
        </Button>
      </div>
    );
  }

  if (step === "email" && oauthAgePending) {
    const provider = oauthAgePending;
    return (
      <div className={embedded ? "flex flex-col gap-3" : "glass-surface flex flex-col gap-3 p-4"}>
        {headingBlock}
        <AgeGate
          onConfirmed={() => {
            setAgeConfirmed(true);
            setPassedAgeGate();
            setOauthAgePending(null);
            void handleOAuthConfirmed(provider);
          }}
        />
        <button
          type="button"
          onClick={() => setOauthAgePending(null)}
          className="self-start text-xs inline-flex items-center min-h-[var(--touch-target-min)]"
          style={{ color: "var(--color-text-secondary)" }}
        >
          Back
        </button>
      </div>
    );
  }

  if (step === "email") {
    const oauthButton = (provider: "google" | "apple", name: string) => (
      <OAuthButton
        provider={provider}
        busy={oauthBusy === provider}
        aria-label={oauthBusy === provider ? undefined : `Continue with ${name}`}
        onClick={() => handleOAuth(provider)}
        disabled={oauthBusy !== null}
      >
        {oauthBusy === provider ? `Redirecting to ${name}…` : `Continue with ${name}`}
      </OAuthButton>
    );
    return (
      <div className={embedded ? "flex flex-col gap-3" : "glass-surface flex flex-col gap-3 p-4"}>
        {headingBlock}
        <div className="flex flex-col gap-2">
          {oauthButton("apple", "Apple")}
          {oauthButton("google", "Google")}
        </div>

        <div className="flex items-center gap-3">
          <div className="flex-1" style={{ height: "1px", background: "var(--color-border)" }} />
          <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
            or
          </span>
          <div className="flex-1" style={{ height: "1px", background: "var(--color-border)" }} />
        </div>

        <form onSubmit={handleEmailContinue} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm" style={{ color: "var(--color-text-secondary)" }}>
            Email
            <Input
              type="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              {...fieldError.field}
            />
          </label>
          {notice ? (
            <p role="status" className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
              {notice}
            </p>
          ) : null}
          {error ? (
            <p {...fieldError.error} className="text-xs" style={{ color: "var(--color-warning)" }}>
              {error}
            </p>
          ) : null}
          <Button type="submit" fullWidth>
            Continue
          </Button>
        </form>
      </div>
    );
  }

  return (
    <div className={embedded ? "flex flex-col gap-4" : "glass-surface flex flex-col gap-4 p-6"}>
      {headingBlock}
      {ageAsked && isGuest ? null : (
      <div className="signin-email">
        <span className="signin-email-chip" title={email}>
          {email}
        </span>
        <button
          type="button"
          onClick={() => {
            setStep("email");
            setNeedsAgeGate(false);
            setResetMode(false);
            setResetSent(false);
            setError(null);
          }}
          className="signin-link"
        >
          Change
        </button>
      </div>
      )}

      {resetMode ? (
        <form onSubmit={handleResetPassword} className="flex flex-col gap-3">
          {notice ? (
            <p role="status" className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
              {notice}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="text-xs" style={{ color: "var(--color-warning)" }}>
              {error}
            </p>
          ) : null}
          <Button type="submit" fullWidth loading={resetBusy} disabled={resetSent}>
            {resetBusy ? "Sending…" : resetSent ? "Link sent" : "Send reset link"}
          </Button>
          {resetSent ? (
            <button type="button" onClick={() => setResetSent(false)} className="tap-link self-start text-xs" style={{ color: "var(--color-text-secondary)" }}>
              Send again
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setResetMode(false);
              setResetSent(false);
              setError(null);
              setNotice(null);
            }}
            className="tap-link self-start text-xs"
            style={{ color: "var(--color-text-secondary)" }}
          >
            Back to sign in
          </button>
        </form>
      ) : ageAsked ? (
        <div className="flex flex-col gap-3">
          {/* The sign-in just failed and the server does not say why. Getting back in comes first, so nobody makes a second account by mistake. */}
          {!isGuest ? (
            <>
              <span role="alert" className="sr-only">
                {`${ACCOUNT_QUESTION} ${NO_MATCH_MESSAGE}`}
              </span>
              <Button type="button" fullWidth onClick={() => setNeedsAgeGate(false)}>
                {TRY_PASSWORD_AGAIN}
              </Button>
              <Button
                type="button"
                variant="secondary"
                fullWidth
                onClick={() => {
                  setNeedsAgeGate(false);
                  setResetMode(true);
                  setError(null);
                  setNotice(null);
                }}
              >
                {RESET_MY_PASSWORD}
              </Button>
              <p className="signin-new">{NEW_HERE}</p>
            </>
          ) : null}
          {!isGuest && (ageConfirmed || hasPassedAgeGate()) ? (
            <Button type="button" variant="secondary" fullWidth onClick={createAccount}>
              {CREATE_ACCOUNT}
            </Button>
          ) : (
            <AgeGate onConfirmed={createAccount} {...(isGuest ? null : { buttonLabel: CREATE_ACCOUNT, buttonVariant: "secondary" as const, fullWidth: true })} />
          )}
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm" style={{ color: "var(--color-text-secondary)" }}>
            Password
            <PasswordInput
              label="Password"
              required
              autoFocus
              minLength={PASSWORD_MIN_LENGTH}
              autoComplete={isGuest ? "new-password" : "current-password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              {...fieldError.field}
            />
          </label>
          {!isGuest ? (
            <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
              {PASSWORD_HINT}
            </p>
          ) : null}

          {notice ? (
            <p role="status" className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
              {notice}
            </p>
          ) : null}
          {error ? (
            <p {...fieldError.error} className="text-xs" style={{ color: "var(--color-warning)" }}>
              {error}
            </p>
          ) : null}
          <Button type="submit" fullWidth loading={busy}>
            {busy ? "Continuing…" : "Continue"}
          </Button>
          {!isGuest ? (
            <button
              type="button"
              onClick={() => {
                setResetMode(true);
                setError(null);
                setNotice(null);
              }}
              className="signin-link self-center"
            >
              Forgot password?
            </button>
          ) : null}
        </form>
      )}
    </div>
  );
}
