"use client";

import Link from "next/link";
import { useState } from "react";

import { Button, ButtonLink } from "@/components/Button";
import { Input } from "@/components/Input";
import { Icon } from "@/components/ui/Icon";
import { GlyphWell } from "./FriendGlyph";
import {
  JOIN_FIND_LABEL,
  MODE_HAVE_LEAGUE,
  MODE_JOIN,
  MODE_LEAGUE,
  MODE_PRACTICE,
  FRIEND_CREATE_WEB_PATH,
  friendCodeReady,
  friendNormalizeCode,
} from "@/lib/friendLeagues";
import { PRACTICE_WEB_PATH } from "@/lib/onboardingFlow";
import { useRouter } from "@/lib/useAppRouter";
import { PracticeNote } from "./FriendParts";

/**
 * Step 3 of the beginner path ("How do you want to play?"), shown in place of the practice card only when the Fantasy Sim lobbies are
 * available (useFriendLeaguesOn). Start opens the real create page (a signed-out person is asked to sign in there and comes back to it), Join
 * goes to the real invite page /join/CODE, and a small "I already have a league" link goes on to the connect card.
 * Mobile twin: the same block inside mobile/src/screens/OnboardingScreen.tsx (mobile/src/components/friends/ModeChoice.tsx).
 */
export function ModeChoice({ onLeave, onPractice, onHaveLeague }: { onLeave: () => void; onPractice: () => void; onHaveLeague: () => void }) {
  const router = useRouter();
  const [joining, setJoining] = useState(false);
  const [code, setCode] = useState("");

  return (
    <>
      <div className="ob-choices" data-testid="onboarding-mode">
        <div className="ob-choice" data-selected="true" style={{ flexDirection: "column", alignItems: "stretch" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "var(--space-md)" }}>
            <GlyphWell name="people" tone="accent" />
            <span className="ob-row-text">
              <span className="ob-row-title">{MODE_LEAGUE.title}</span>
              <span className="ob-row-body">{MODE_LEAGUE.body}</span>
            </span>
          </div>
          <ButtonLink href={FRIEND_CREATE_WEB_PATH} variant="primary" fullWidth onClick={onLeave} data-testid="onboarding-mode-league">
            {MODE_LEAGUE.cta}
          </ButtonLink>
        </div>
        <button type="button" className="ob-choice" aria-expanded={joining} onClick={() => setJoining((v) => !v)} data-testid="onboarding-mode-join">
          <GlyphWell name="ticket" />
          <span className="ob-row-text">
            <span className="ob-row-title">{MODE_JOIN.title}</span>
            <span className="ob-row-body">{MODE_JOIN.body}</span>
          </span>
          <Icon name="chevron-right" />
        </button>
        {joining ? (
          <form
            className="ob-choice"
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
        <Link href={PRACTICE_WEB_PATH} className="ob-choice" onClick={onPractice} data-testid="onboarding-mode-practice">
          <GlyphWell name="practice" />
          <span className="ob-row-text">
            <span className="ob-row-title">{MODE_PRACTICE.title}</span>
            <span className="ob-row-body">{MODE_PRACTICE.body}</span>
          </span>
          <Icon name="chevron-right" />
        </Link>
      </div>
      <div style={{ marginTop: "var(--space-md)" }}>
        <PracticeNote />
      </div>
      <button type="button" onClick={onHaveLeague} className="onboarding-link" style={{ marginTop: "var(--space-xl, 1.5rem)" }} data-testid="onboarding-mode-have-league">
        {MODE_HAVE_LEAGUE.label}
      </button>
      <p className="onboarding-body" style={{ textAlign: "center" }}>{MODE_HAVE_LEAGUE.note}</p>
    </>
  );
}
