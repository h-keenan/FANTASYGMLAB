"use client";

import { useState } from "react";

import { buttonLook, type ButtonVariant } from "@/components/Button";
import { OnboardingCards } from "@/components/OnboardingCards";
import { LANDING_CONNECT_EVENT, LANDING_SIGNIN_EVENT } from "@/lib/landingSample";
import { DEVICE_PROGRESS_ID, hasCompletedOnboardingStep, markOnboardingStepCompleted } from "@/lib/onboardingProgress";
import { motionSafeScrollBehavior } from "@/lib/scrollBehavior";

function scrollToConnect() {
  // The island opens the collapsed connect section (and scrolls to it again once rendered); the email front door has no
  // collapsed section, so this scroll is what lands there.
  window.dispatchEvent(new Event(LANDING_CONNECT_EVENT));
  document.getElementById("get-started")?.scrollIntoView({ behavior: motionSafeScrollBehavior(), block: "start" });
}

/**
 * A link into the existing connect / sign-in flow (the LandingAuthIsland form in #get-started). Same behavior the
 * old "Connect my Sleeper league" CTA had: a visitor who has not seen the onboarding cards on this device sees it
 * first, then lands on the form; otherwise it scrolls straight there. It stays a real `#get-started` anchor, so
 * no-JS and crawlers still work. No new auth path.
 */
export function LandingConnectLink({
  className,
  variant,
  fullWidth,
  children,
  "data-testid": testId,
}: {
  className?: string;
  /** Renders the link as the shared Button of this variant (the landing CTAs). Omit for a plain link. */
  variant?: ButtonVariant;
  fullWidth?: boolean;
  children: React.ReactNode;
  "data-testid"?: string;
}) {
  const [quiz, setQuiz] = useState(false);

  const onClick = (event: React.MouseEvent) => {
    event.preventDefault();
    if (hasCompletedOnboardingStep(DEVICE_PROGRESS_ID, "carousel")) scrollToConnect();
    else setQuiz(true);
  };

  const finish = () => {
    markOnboardingStepCompleted(DEVICE_PROGRESS_ID, "carousel");
    setQuiz(false);
    window.setTimeout(scrollToConnect, 0);
  };

  return (
    <>
      <a href="#get-started" {...(variant ? buttonLook({ variant, fullWidth }, false, className ?? "") : { className })} data-testid={testId} onClick={onClick}>
        {children}
      </a>
      {quiz ? (
        <OnboardingCards
          onDone={finish}
          // Sign in is pinned on every card: it closes the cards and opens the log in pop-up.
          onSignIn={() => {
            setQuiz(false);
            window.setTimeout(() => window.dispatchEvent(new Event(LANDING_SIGNIN_EVENT)), 0);
          }}
        />
      ) : null}
    </>
  );
}
