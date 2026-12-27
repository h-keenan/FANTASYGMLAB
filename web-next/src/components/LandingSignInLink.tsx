"use client";

import { LANDING_SIGNIN_EVENT } from "@/lib/landingSample";
import { HAVE_ACCOUNT_LABEL } from "@/lib/onboardingFlow";
import { motionSafeScrollBehavior } from "@/lib/scrollBehavior";

/** The plain "I already have an account" link under the landing's one button: opens the connect section with the sign-in form expanded (same event as the header's Sign in). */
export function LandingSignInLink() {
  return (
    <a
      href="#get-started"
      className="lv2-account-link"
      data-testid="landing-have-account"
      onClick={(event) => {
        event.preventDefault();
        window.dispatchEvent(new Event(LANDING_SIGNIN_EVENT));
        document.getElementById("get-started")?.scrollIntoView({ behavior: motionSafeScrollBehavior(), block: "start" });
      }}
    >
      {HAVE_ACCOUNT_LABEL}
    </a>
  );
}
