"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button, ButtonLink } from "@/components/Button";
import { Input } from "@/components/Input";
import {
  JOIN_FIND_LABEL,
  MODE_HAVE_LEAGUE,
  MODE_JOIN,
  MODE_LEAGUE,
  MODE_PRACTICE,
  friendCodeReady,
  friendNormalizeCode,
} from "@/lib/friendLeagues";
import { PRACTICE_WEB_PATH } from "@/lib/onboardingFlow";
import { PracticeNote } from "./FriendParts";

/**
 * Step 3 of the beginner path ("How do you want to play?"), shown in place of the practice card only when the server says friends
 * leagues are on. Three ways in, the practice note, and a small "I already have a league" link that goes on to the connect card.
 * Mobile twin: the same block inside mobile/src/screens/OnboardingScreen.tsx (mobile/src/components/friends/ModeChoice.tsx).
 */
export function ModeChoice({ onLeave, onPractice, onHaveLeague }: { onLeave: () => void; onPractice: () => void; onHaveLeague: () => void }) {
  const router = useRouter();
  const [joining, setJoining] = useState(false);
  const [code, setCode] = useState("");

  return (
    <>
      <div className="ob-list" data-testid="onboarding-mode">
        <div className="ob-row" style={{ flexDirection: "column", alignItems: "stretch" }}>
          <span className="ob-row-text">
            <span className="ob-row-title">{MODE_LEAGUE.title}</span>
            <span className="ob-row-body">{MODE_LEAGUE.body}</span>
          </span>
          <ButtonLink href="/friends/new" variant="primary" fullWidth onClick={onLeave} data-testid="onboarding-mode-league">
            {MODE_LEAGUE.cta}
          </ButtonLink>
        </div>
        <button type="button" className="ob-row" aria-expanded={joining} onClick={() => setJoining((v) => !v)} data-testid="onboarding-mode-join">
          <span className="ob-row-text">
            <span className="ob-row-title">{MODE_JOIN.title}</span>
            <span className="ob-row-body">{MODE_JOIN.body}</span>
          </span>
        </button>
        {joining ? (
          <form
            className="ob-row"
            onSubmit={(event) => {
              event.preventDefault();
              if (!friendCodeReady(code)) return;
              onLeave();
              router.push(`/join/${friendNormalizeCode(code)}`);
            }}
          >
            <Input aria-label="League code" className="flex-1 min-w-0" value={code} maxLength={12} autoCapitalize="characters" autoComplete="off" placeholder="K7M2QX" onChange={(e) => setCode(friendNormalizeCode(e.target.value))} />
            <Button type="submit" variant="secondary" disabled={!friendCodeReady(code)}>{JOIN_FIND_LABEL}</Button>
          </form>
        ) : null}
        <a href={PRACTICE_WEB_PATH} className="ob-row" onClick={onPractice} data-testid="onboarding-mode-practice">
          <span className="ob-row-text">
            <span className="ob-row-title">{MODE_PRACTICE.title}</span>
            <span className="ob-row-body">{MODE_PRACTICE.body}</span>
          </span>
        </a>
      </div>
      <div style={{ marginTop: "var(--space-md)" }}>
        <PracticeNote />
      </div>
      <button type="button" onClick={onHaveLeague} className="onboarding-link" data-testid="onboarding-mode-have-league">
        {MODE_HAVE_LEAGUE.label}
      </button>
      <p className="onboarding-body" style={{ textAlign: "center" }}>{MODE_HAVE_LEAGUE.note}</p>
    </>
  );
}
