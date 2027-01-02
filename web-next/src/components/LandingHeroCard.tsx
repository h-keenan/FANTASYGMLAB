"use client";

import { CONNECT_CHECKING_LABEL } from "@/lib/connectChecking";
import Link from "next/link";
import { useLayoutEffect, useRef, useState, type FormEventHandler, type ReactNode } from "react";

import { Button } from "@/components/Button";
import { Input } from "@/components/Input";
import { CONNECT_ACCOUNT_LABEL, CONNECT_FIELD_LABEL, CONNECT_USERNAME_HELP, SIM_QUICKSTART_PATH, type ConnectPlatformKey } from "@/lib/connectFlow";
import {
  LANDING_CONNECT_BUTTON,
  LANDING_CONNECT_FREE_LINE,
  LANDING_CONNECT_TITLE,
  LANDING_OTHER_PLATFORMS,
  LANDING_PLATFORM_NOTE,
} from "@/lib/landingContent";
import { LANDING_USERNAME_HELP_ID, LANDING_USERNAME_ID, readLandingDraft } from "@/lib/landingHeroField";
import { SAMPLE_ROUTE } from "@/lib/sampleLeague";

/**
 * The front page's connect card, drawn ONE way for every stage it passes through: the server-rendered card (what crawlers and
 * the first paint show), the card that waits for the sign-in state, and the real form (SleeperImportForm variant="hero"). The
 * stages share this markup and its CSS (.lv4-*), so nothing moves when the form takes over, and typed text is carried across
 * (lib/landingHeroField.ts).
 */
export function HeroCard({ title = LANDING_CONNECT_TITLE, children }: { title?: string | null; children: ReactNode }) {
  return (
    <div className="lv4-card onboarding-glass" data-testid="landing-connect-card">
      {title ? <h2 className="lv4-title">{title}</h2> : null}
      {children}
    </div>
  );
}

export function HeroUsernameForm({
  value,
  onChange,
  onSubmit,
  loading = false,
  invalid = false,
  describedBy,
  status,
  children,
}: {
  /** Controlled by the real form; left out, the field keeps what was typed (and carries it to the next stage). */
  value?: string;
  onChange?: (next: string) => void;
  onSubmit?: FormEventHandler<HTMLFormElement>;
  loading?: boolean;
  invalid?: boolean;
  /** The id of the error text, when there is one (the help line is always described). */
  describedBy?: string;
  /** The polite status lines ("Checking Sleeper…"). The region itself is always in the page so a screen reader hears the change. */
  status?: readonly string[];
  /** Errors and their ways out, under the button. */
  children?: ReactNode;
}) {
  // Read while this stage renders, before the stage it replaces leaves the page.
  const [seed] = useState(readLandingDraft);
  const input = useRef<HTMLInputElement | null>(null);
  useLayoutEffect(() => {
    const el = input.current;
    if (!el || !seed.focused) return;
    el.focus({ preventScroll: true });
    const end = el.value.length;
    el.setSelectionRange?.(end, end);
  }, [seed]);
  const controlled = value !== undefined;
  return (
    <form className="lv4-form" onSubmit={onSubmit ?? ((event) => event.preventDefault())} data-testid="landing-connect-form">
      <label htmlFor={LANDING_USERNAME_ID} className="sr-only">
        {CONNECT_FIELD_LABEL}
      </label>
      {/* No name on purpose: a submit before the page has loaded would otherwise put the username in the web address. */}
      <Input
        ref={input}
        id={LANDING_USERNAME_ID}
        type="text"
        inputMode="text"
        enterKeyHint="go"
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        placeholder={CONNECT_FIELD_LABEL}
        aria-describedby={describedBy ? `${LANDING_USERNAME_HELP_ID} ${describedBy}` : LANDING_USERNAME_HELP_ID}
        invalid={invalid}
        className="lv4-input"
        style={{ minHeight: "3.25rem" }}
        {...(controlled ? { value, onChange: (event: React.ChangeEvent<HTMLInputElement>) => onChange?.(event.target.value) } : { defaultValue: seed.value })}
      />
      <p id={LANDING_USERNAME_HELP_ID} className="lv4-help">
        {CONNECT_USERNAME_HELP}
      </p>
      <Button type="submit" fullWidth loading={loading} loadingLabel={CONNECT_CHECKING_LABEL} className="lv4-button">
        {LANDING_CONNECT_BUTTON}
      </Button>
      <p className="lv4-free">{LANDING_CONNECT_FREE_LINE}</p>
      <div role="status" aria-live="polite" className="lv4-status" data-testid="connect-status">
        {(status ?? []).map((line) => (
          // The button itself shows the first line; here it is for screen readers only.
          <p key={line} className={line === CONNECT_CHECKING_LABEL ? "sr-only" : undefined}>{line}</p>
        ))}
      </div>
      {children}
    </form>
  );
}

/**
 * Under the card: the other platforms, the no-league ways in, and the way to an account. With `onPlatform` each platform name opens
 * that platform's step in place; without it (the server-rendered card) they are plain links that work once the page has loaded.
 */
export function HeroLinks({ onPlatform, onSignIn }: { onPlatform?: (key: ConnectPlatformKey) => void; onSignIn?: () => void }) {
  return (
    <div className="lv4-links" data-testid="landing-platform-status">
      <p className="lv4-other">
        Use{" "}
        {LANDING_OTHER_PLATFORMS.map((name, index) => {
          const key = name.toLowerCase() as ConnectPlatformKey;
          const last = LANDING_OTHER_PLATFORMS.length - 1;
          return (
            <span key={name}>
              {onPlatform ? (
                <button type="button" className="lv4-link" onClick={() => onPlatform(key)} data-testid={`hero-platform-${key}`}>
                  {name}
                </button>
              ) : (
                <a className="lv4-link" href="#get-started">
                  {name}
                </a>
              )}
              {index < last - 1 ? ", " : index === last - 1 ? " or " : ""}
            </span>
          );
        })}{" "}
        instead
      </p>
      <p className="lv4-note">{LANDING_PLATFORM_NOTE}</p>
      <p className="lv4-other">
        No league yet?{" "}
        <Link href={SIM_QUICKSTART_PATH} className="lv4-link" data-testid="practice-season-link">
          Practice for free
        </Link>{" "}
        or{" "}
        <Link href={SAMPLE_ROUTE} className="lv4-link" data-testid="sample-league-link">
          see a sample
        </Link>
      </p>
      {onSignIn ? (
        <button type="button" className="lv4-link lv4-account" onClick={onSignIn}>
          {CONNECT_ACCOUNT_LABEL}
        </button>
      ) : (
        <a className="lv4-link lv4-account" href="#sign-in">
          {CONNECT_ACCOUNT_LABEL}
        </a>
      )}
    </div>
  );
}

/** The card before the real form is ready: same markup, the field keeps typed text, the button is there but the form has nothing to send to yet. */
export function HeroConnectPlaceholder() {
  return (
    <div data-landing-connect="">
      <HeroCard>
        <HeroUsernameForm />
      </HeroCard>
      <HeroLinks />
    </div>
  );
}
