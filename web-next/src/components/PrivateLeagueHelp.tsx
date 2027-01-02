"use client";

import type { ReactNode } from "react";

import { Button } from "@/components/Button";
import { ErrorCard } from "@/components/ErrorCard";
import { SampleLeagueButton } from "@/components/SampleLeagueBanner";
import {
  PRIVATE_LEAGUE_BODY,
  PRIVATE_LEAGUE_STEPS_LABEL,
  PRIVATE_LEAGUE_TITLE,
  PRIVATE_LEAGUE_TRY_AGAIN,
  PRIVATE_LEAGUE_USE_SLEEPER,
} from "@/lib/privateLeagueHelp";

/**
 * A private ESPN, Fleaflicker or MFL league that could not be read. The first things offered work on a phone right away (a
 * sample league, or Sleeper); the technical steps stay one tap below, in a collapsed disclosure (`children`). Mobile twin:
 * components/PrivateLeagueHelp.tsx. Words: lib/privateLeagueHelp.ts.
 */
export function PrivateLeagueHelp({
  onUseSleeper,
  onTryAgain,
  tryAgainDisabled = false,
  stepsOpen = false,
  children,
}: {
  onUseSleeper?: () => void;
  onTryAgain?: () => void;
  tryAgainDisabled?: boolean;
  /** Open the steps at once (a saved login that was refused needs its form in view). */
  stepsOpen?: boolean;
  /** The existing technical steps or login form, kept whole. */
  children?: ReactNode;
}) {
  return (
    <ErrorCard
      title={PRIVATE_LEAGUE_TITLE}
      body={PRIVATE_LEAGUE_BODY}
      testId="private-league-help"
      extra={
        <div className="mt-2 flex w-full flex-col gap-2">
          <SampleLeagueButton surface="connect_error" variant="primary" />
          {onUseSleeper ? (
            <Button variant="secondary" fullWidth onClick={onUseSleeper} data-testid="use-sleeper-instead">
              {PRIVATE_LEAGUE_USE_SLEEPER}
            </Button>
          ) : null}
          {onTryAgain ? (
            <Button variant="ghost" size="sm" onClick={onTryAgain} disabled={tryAgainDisabled} className="self-start">
              {PRIVATE_LEAGUE_TRY_AGAIN}
            </Button>
          ) : null}
          {children ? (
            <details className="w-full text-xs" style={{ color: "var(--color-text-secondary)" }} open={stepsOpen} data-testid="private-league-steps">
              <summary className="min-h-11 cursor-pointer py-3 font-semibold" style={{ color: "var(--color-accent)" }}>
                {PRIVATE_LEAGUE_STEPS_LABEL}
              </summary>
              <div className="flex flex-col gap-3 pb-1">{children}</div>
            </details>
          ) : null}
        </div>
      }
    />
  );
}
