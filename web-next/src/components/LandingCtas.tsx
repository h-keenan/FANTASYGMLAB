"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ButtonLink } from "@/components/Button";
import { OnboardingCarousel } from "@/components/OnboardingCarousel";
import { trackFeatureUse } from "@/lib/analytics";
import { LANDING_CONNECT_EVENT } from "@/lib/landingSample";
import { DEVICE_PROGRESS_ID, hasCompletedOnboardingStep, markOnboardingStepCompleted } from "@/lib/onboardingProgress";
import { SAMPLE_ROUTE, SAMPLE_TRY_LABEL } from "@/lib/sampleLeague";

type Path = "sample" | "connect";

function quizSeen(): boolean {
  return hasCompletedOnboardingStep(DEVICE_PROGRESS_ID, "carousel");
}

function scrollToConnect() {
  window.dispatchEvent(new Event(LANDING_CONNECT_EVENT));
  document.getElementById("get-started")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/**
 * The landing's two paths. The 2-step onboarding quiz (level, value; analytics unchanged) now runs AFTER the visitor
 * picks one: "Try a sample league" opens the quiz and then the sample, "Connect my Sleeper league" opens it and then
 * scrolls to the connect form. A visitor who already did or skipped the quiz on this device goes straight through.
 * Both CTAs stay real links (sample -> /sample-league, connect -> #get-started), so no-JS and crawlers still work.
 */
export function LandingCtas() {
  const router = useRouter();
  const [quizFor, setQuizFor] = useState<Path | null>(null);

  const choose = (path: Path) => (event: React.MouseEvent) => {
    if (path === "sample") trackFeatureUse("sample_league_cta_clicked", { dedupe: false, props: { source_surface: "landing_hero" } });
    if (quizSeen()) {
      if (path === "connect") {
        event.preventDefault();
        scrollToConnect();
      }
      return;
    }
    event.preventDefault();
    setQuizFor(path);
  };

  const finish = () => {
    markOnboardingStepCompleted(DEVICE_PROGRESS_ID, "carousel");
    const path = quizFor;
    setQuizFor(null);
    if (path === "sample") router.push(SAMPLE_ROUTE);
    else if (path === "connect") window.setTimeout(scrollToConnect, 0);
  };

  return (
    <>
      <div className="lp-cta">
        <ButtonLink href={SAMPLE_ROUTE} variant="primary" fullWidth data-testid="sample-league-button" onClick={choose("sample")}>
          {SAMPLE_TRY_LABEL}
        </ButtonLink>
        <ButtonLink href="#get-started" variant="secondary" fullWidth className="lp-cta-secondary" data-testid="landing-connect-button" onClick={choose("connect")}>
          Connect my Sleeper league
        </ButtonLink>
      </div>
      {quizFor ? <OnboardingCarousel onDone={finish} /> : null}
    </>
  );
}
