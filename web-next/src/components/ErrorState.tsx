"use client";

import { useEffect, useRef } from "react";

import { AccentCard } from "@/components/AccentCard";
import { Button } from "@/components/Button";
import { HelpLink } from "@/components/HelpLink";
import { EmptyStateGlyph, StateIconRing } from "@/components/EmptyState";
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

/**
 * Shared "couldn't load" state with a real way back — coridian_, 2026-10-18,
 * screenshot: backgrounding Safari and returning to the app left a bare
 * "The request timed out" message with no recovery, just a dead page (the
 * 30s client-side AbortController in lib/api.ts's fetchJson fires almost
 * immediately on resume, since Safari suspends an in-flight fetch's timer
 * while backgrounded — the elapsed wall-clock time is already past 30s by
 * the time the tab wakes back up). Every page that fetches its own data
 * had its own copy of a bare `<p role="alert">{error}</p>` with no retry
 * affordance at all — this is that block, with a real "Try again" button.
 *
 * A warning-railed AccentCard with the shared icon ring. Messages written for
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
}: {
  message: string;
  onRetry?: () => void;
  /** Render as a section inside a page that already has its own <main>. */
  bare?: boolean;
  /** One inline row (the message, or "Couldn't load this" for a raw exception, plus Try again) for a single failed module on a page that is otherwise fine. */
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
  // When the server comes back (offline banner / unreachable page), a failed read is tried again by itself.
  const retryRef = useRef(onRetry);
  useEffect(() => {
    retryRef.current = onRetry;
  });
  const loginPlatform = loginNeededFor(message);
  const retriesItself = Boolean(onRetry) && !leagueLocked && !loginPlatform && kind !== "session" && kind !== "league_gone";
  useEffect(() => {
    if (!retriesItself) return undefined;
    return onDataRefresh(() => retryRef.current?.());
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
  // A saved Yahoo / private ESPN league whose login ended: "Try again" cannot fix it, so offer the connect step itself.
  // The connect flow ends by opening the league again, which loads it fresh.
  if (loginPlatform) {
    const copy = LOGIN_NEEDED_COPY[loginPlatform];
    return (
      <Wrapper className={bare || compact ? "flex flex-col" : "flex-1 flex flex-col justify-center px-4 py-8 max-w-3xl w-full mx-auto"}>
        <AccentCard accent="var(--color-warning)" as="div">
          <div className="flex items-start gap-3" data-testid={`error-state-login-${loginPlatform}`}>
            <StateIconRing accent="var(--color-warning)">
              <EmptyStateGlyph name="alert" />
            </StateIconRing>
            <div className="flex min-w-0 flex-1 flex-col gap-1 items-start">
              <p className="text-sm font-bold" style={{ color: "var(--color-text-primary)" }}>
                {copy.title}
              </p>
              <p role="alert" className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
                {copy.body}
              </p>
              <Button size="sm" onClick={() => window.location.assign(`/connect-league?platform=${loginPlatform}`)} className="mt-2">
                {copy.action}
              </Button>
            </div>
          </div>
        </AccentCard>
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
      <Wrapper className={bare || compact ? "flex flex-col" : "flex-1 flex flex-col justify-center px-4 py-8 max-w-3xl w-full mx-auto"}>
        <AccentCard accent="var(--color-warning)" as="div">
          <div className="flex items-start gap-3" data-testid={session ? "error-state-session" : "error-state-league-gone"}>
            <StateIconRing accent="var(--color-warning)">
              <EmptyStateGlyph name="alert" />
            </StateIconRing>
            <div className="flex min-w-0 flex-1 flex-col gap-1 items-start">
              <p className="text-sm font-bold" style={{ color: "var(--color-text-primary)" }}>
                {session ? SESSION_EXPIRED_TITLE : LEAGUE_GONE_TITLE}
              </p>
              <p role="alert" className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
                {session ? SESSION_EXPIRED_BODY : LEAGUE_GONE_BODY}
              </p>
              <Button size="sm" onClick={goBack} className="mt-2">
                {session ? SESSION_EXPIRED_ACTION : LEAGUE_GONE_ACTION}
              </Button>
            </div>
          </div>
        </AccentCard>
      </Wrapper>
    );
  }
  if (compact) {
    return (
      <section>
        <AccentCard accent="var(--color-warning)" as="div">
          <div className="flex items-center gap-3" data-testid="error-state-compact">
            <StateIconRing accent="var(--color-warning)">
              <EmptyStateGlyph name="alert" />
            </StateIconRing>
            <p role="alert" className="min-w-0 flex-1 text-sm font-bold" style={{ color: "var(--color-text-primary)" }}>
              {technical ? "Couldn't load this" : message}
            </p>
            {onRetry ? (
              <Button size="sm" onClick={onRetry}>
                Try again
              </Button>
            ) : null}
          </div>
        </AccentCard>
      </section>
    );
  }
  return (
    <Wrapper className={bare ? "flex flex-col" : "flex-1 flex flex-col justify-center px-4 py-8 max-w-3xl w-full mx-auto"}>
      <AccentCard accent="var(--color-warning)" as="div">
        <div className="flex items-start gap-3" data-testid="error-state">
          <StateIconRing accent="var(--color-warning)">
            <EmptyStateGlyph name="alert" />
          </StateIconRing>
          <div className="flex min-w-0 flex-1 flex-col gap-1 items-start">
            <p className="text-sm font-bold" style={{ color: "var(--color-text-primary)" }}>
              Something went wrong
            </p>
            <p role="alert" className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
              {technical ? "We couldn't load this. Try again in a moment." : message}
            </p>
            {technical ? (
              <details className="text-xs w-full" style={{ color: "var(--color-text-muted)" }}>
                <summary className="cursor-pointer font-semibold">Details</summary>
                <p className="mt-1 break-words" data-testid="error-details">
                  {message}
                </p>
              </details>
            ) : null}
            {onRetry ? (
              <Button size="sm" onClick={onRetry} className="mt-2">
                Try again
              </Button>
            ) : null}
            <HelpLink context={{ topic: "error_state", detail: technical ? null : message }} className="mt-1" />
          </div>
        </div>
      </AccentCard>
    </Wrapper>
  );
}

/** Full-page retry for a fetch-error ErrorState: re-runs auth restore and
 * every fetch the page makes on mount. */
export function reloadPage(): void {
  window.location.reload();
}
