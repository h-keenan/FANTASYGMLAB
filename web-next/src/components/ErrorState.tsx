"use client";

import { useEffect, useRef } from "react";

import { ErrorCard } from "@/components/ErrorCard";
import { trackClientError } from "@/lib/analytics";
import { onDataRefresh } from "@/lib/dataRefresh";
import { PremiumUpsellCard } from "@/components/PremiumUpsellCard";
import { FREE_LEAGUE_CAP_MESSAGE } from "@/lib/freeLeagueCap";
import { signOutHere } from "@/lib/supabase";
import {
  LEAGUE_GONE_ACTION,
  LEAGUE_GONE_BODY,
  LEAGUE_GONE_TITLE,
  SESSION_EXPIRED_ACTION,
  SESSION_EXPIRED_BODY,
  SESSION_EXPIRED_TITLE,
  LOGIN_NEEDED_COPY,
  classifyErrorMessage,
  loginNeededFor,
} from "@/lib/badDayCopy";

/** True for a raw exception string (not a sentence written for the user). */
export function looksTechnical(message: string): boolean {
  return (
    /\b(TypeError|ReferenceError|SyntaxError|RangeError|undefined|is not (iterable|a function|defined)|cannot read|unexpected token|JSON|NaN)\b/i.test(message) ||
    /\b\w+(\.\w+)+ is\b/.test(message) ||
    message.length > 200
  );
}

/** The catch-all cause lines ("Check your connection and try again.", "Try again in a moment."): true for a line that adds nothing to a one-row error. */
function isGenericCause(text: string): boolean {
  return classifyErrorMessage(text) === "offline" || /^(check your connection and )?try again( in a moment)?\.?$/i.test(text.trim()) || /check your connection/i.test(text);
}

/**
 * Shared "didn't load" state with a real way back. coridian_, 2026-10-18,
 * screenshot: backgrounding Safari and returning to the app left a bare
 * "The request timed out" message with no recovery, just a dead page (the
 * 30s client-side AbortController in lib/api.ts's fetchJson fires almost
 * immediately on resume, since Safari suspends an in-flight fetch's timer
 * while backgrounded — the elapsed wall-clock time is already past 30s by
 * the time the tab wakes back up). Every page that fetches its own data
 * had its own copy of a bare `<p role="alert">{error}</p>` with no retry
 * affordance at all — this is that block, with a real "Try again" button.
 *
 * One layout (ErrorCard): the same glass card as EmptyState, no icon. Messages written for
 * the user show as is; a raw exception string ("x.players is not iterable")
 * is replaced by friendly copy and kept behind a "Details" disclosure.
 *
 * `onRetry` is optional only for messages that no retry can fix (e.g.
 * Player Compare's "No player selected to compare."). A page whose own
 * fetch effect has no retry token can pass `reloadPage`.
 */
export function ErrorState({
  message,
  onRetry,
  bare = false,
  compact = false,
  title,
}: {
  message: string;
  /** Plain words for what could not be loaded ("Your players didn't load"); without it the message is the headline. */
  title?: string;
  onRetry?: () => void;
  /** Render as a section inside a page that already has its own <main>. */
  bare?: boolean;
  /** One inline row (the message, or "This didn't load" for a raw exception, plus Try again) for a single failed module on a page that is otherwise fine. */
  compact?: boolean;
}) {
  const leagueLocked = message === FREE_LEAGUE_CAP_MESSAGE;
  const kind = classifyErrorMessage(message);
  const technical = looksTechnical(message);
  const Wrapper = bare || compact ? "section" : "main";
  // Team-visible error signal (route_error): only a coarse class derived from
  // the message, never the message itself. Rate limited in trackClientError.
  useEffect(() => {
    trackClientError("route_error", null, { status: /timed out|could not reach/i.test(message) ? 0 : undefined });
  }, [message]);
  // When the server comes back (offline banner / unreachable page), the signal returns, or the person comes back to
  // the page, a failed read is tried again by itself.
  const retryRef = useRef(onRetry);
  useEffect(() => {
    retryRef.current = onRetry;
  });
  const loginPlatform = loginNeededFor(message);
  const retriesItself = Boolean(onRetry) && !leagueLocked && !loginPlatform && kind !== "session" && kind !== "league_gone";
  useEffect(() => {
    if (!retriesItself) return undefined;
    const again = () => {
      if (document.visibilityState !== "hidden") retryRef.current?.();
    };
    const stop = onDataRefresh(again);
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      stop();
      window.removeEventListener("online", again);
      document.removeEventListener("visibilitychange", again);
    };
  }, [retriesItself]);
  if (leagueLocked) {
    return (
      <PremiumUpsellCard
        kicker="Free plan"
        upsell={null}
        fallbackTitle="Your Free plan includes one league"
        fallbackBody={message}
      />
    );
  }
  const pageClass = bare || compact ? "flex flex-col" : "flex-1 flex flex-col justify-center px-4 py-8 max-w-3xl w-full mx-auto";
  // A saved Yahoo / private ESPN league whose login ended: "Try again" cannot fix it, so offer the connect step itself.
  // The connect flow ends by opening the league again, which loads it fresh.
  if (loginPlatform) {
    const copy = LOGIN_NEEDED_COPY[loginPlatform];
    return (
      <Wrapper className={pageClass}>
        <ErrorCard
          testId={`error-state-login-${loginPlatform}`}
          title={copy.title}
          body={copy.body}
          actionLabel={copy.action}
          actionVariant="primary"
          onAction={() => window.location.assign(`/connect-league?platform=${loginPlatform}`)}
        />
      </Wrapper>
    );
  }
  // Bad days with a better next step than "Try again": the session ended (clean re-login) or the league is gone (pick another).
  if (kind === "session" || kind === "league_gone") {
    const session = kind === "session";
    const goBack = () => {
      if (session) {
        void signOutHere().finally(() => window.location.assign("/"));
      } else {
        window.location.assign("/leagues");
      }
    };
    return (
      <Wrapper className={pageClass}>
        <ErrorCard
          testId={session ? "error-state-session" : "error-state-league-gone"}
          title={session ? SESSION_EXPIRED_TITLE : LEAGUE_GONE_TITLE}
          body={session ? SESSION_EXPIRED_BODY : LEAGUE_GONE_BODY}
          actionLabel={session ? SESSION_EXPIRED_ACTION : LEAGUE_GONE_ACTION}
          actionVariant="primary"
          onAction={goBack}
        />
      </Wrapper>
    );
  }
  // The one layout: what could not be loaded (the page's own words; a raw exception becomes "This didn't load" with the
  // exception behind Details), then Try again, then the Tell us link where the page has one (not on a small inline module).
  // A message that ends in "Try again." as its own sentence drops it when the card has the button for it.
  const unretried = onRetry && !title ? message.replace(/\s*Try again( in a moment| soon)?\.?$/i, "").trim() : message;
  const headline = title ?? (technical ? "This didn't load" : unretried || message);
  const cause = title ? (technical ? "Try again in a moment." : message) : technical ? "Try again in a moment." : null;
  // A one-row module keeps a cause only when it says something (the generic connection line is already implied by "Try again").
  const shownCause = compact && cause && isGenericCause(cause) ? null : cause;
  return (
    <Wrapper className={pageClass}>
      <ErrorCard
        testId={compact ? "error-state-compact" : "error-state"}
        title={headline}
        body={shownCause}
        compact={compact}
        extra={
          technical && !compact ? (
            <details className="text-xs w-full" style={{ color: "var(--color-text-muted)" }}>
              <summary className="cursor-pointer font-semibold">Details</summary>
              <p className="mt-1 break-words" data-testid="error-details">
                {message}
              </p>
            </details>
          ) : null
        }
        actionLabel={onRetry ? "Try again" : undefined}
        onAction={onRetry}
        help={compact ? undefined : { topic: "error_state", detail: technical ? null : message }}
      />
    </Wrapper>
  );
}

/** Full-page retry for a fetch-error ErrorState: re-runs auth restore and
 * every fetch the page makes on mount. */
export function reloadPage(): void {
  window.location.reload();
}
