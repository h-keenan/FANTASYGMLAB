"use client";

import { useFullScreenOverlay } from "@/lib/useFullScreenOverlay";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";

import { OnboardingFeatureCard } from "@/components/OnboardingFeatureCard";
import { usePortalRoot } from "@/components/OnboardingShell";
import { Button } from "@/components/Button";
import { ONBOARDING_FEATURES } from "@/lib/onboardingFeatures";
import { BACK_LABEL, NEXT_LABEL, SKIP_LABEL, featureAnchor } from "@/lib/onboardingFlow";
import { useAnnounceChange } from "@/lib/useAnnounceChange";

/**
 * The feature tour, replay only (Account > "Replay the tour"). Signup no longer uses this: it is the swipeable card
 * flow in components/OnboardingCards.tsx (steps and copy in lib/onboardingFlow.ts). The tour is 8 live example cards
 * (shared HeroCard and PhotoRow filled from FEATURE_SAMPLES in lib/onboardingFlow.ts, labeled as sample data). It
 * saves nothing and fires no funnel events, so the signup funnel stays clean.
 */
export { ONBOARDING_FEATURES };

const SWIPE_THRESHOLD_PX = 50;

export function OnboardingCarousel({ onDone }: { onDone: () => void; replay?: boolean }) {
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState<"next" | "back">("next");
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);
  const portalRoot = usePortalRoot();

  const featureCount = ONBOARDING_FEATURES.length;
  const lastStep = featureCount - 1;
  const feature = ONBOARDING_FEATURES[step];
  // Focus stays on Next while the heading changes: say which step it is (the first step is not announced).
  useAnnounceChange(`Step ${step + 1} of ${featureCount}: ${feature.benefit}`);

  const next = () => {
    if (step === lastStep) {
      onDone();
      return;
    }
    setDirection("next");
    setStep((s) => s + 1);
  };
  const back = () => {
    setDirection("back");
    setStep((s) => Math.max(0, s - 1));
  };

  const onTouchEnd = (clientX: number, clientY: number) => {
    const start = touchStartX.current;
    const startY = touchStartY.current;
    touchStartX.current = null;
    touchStartY.current = null;
    if (start === null) return;
    const dx = clientX - start;
    if (startY !== null && Math.abs(clientY - startY) > Math.abs(dx)) return;
    if (dx <= -SWIPE_THRESHOLD_PX && step < lastStep) next();
    else if (dx >= SWIPE_THRESHOLD_PX) back();
  };

  const { ref: overlayRef, onKeyDown: overlayKeyDown } = useFullScreenOverlay<HTMLDivElement>(onDone, Boolean(portalRoot));
  if (!portalRoot) return null;
  return createPortal(
    <div ref={overlayRef} tabIndex={-1} style={{ outline: "none" }} onKeyDown={overlayKeyDown} className="onboarding-shell" role="region" aria-label="Welcome tour">

      <div
        className="onboarding-content"
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0]?.clientX ?? null;
          touchStartY.current = e.touches[0]?.clientY ?? null;
        }}
        onTouchEnd={(e) => onTouchEnd(e.changedTouches[0]?.clientX ?? 0, e.changedTouches[0]?.clientY ?? 0)}
      >
        <div className="onboarding-topbar">
          <span className="onboarding-anchor">{featureAnchor(feature.title, step, featureCount)}</span>
          <button type="button" onClick={onDone} className="onboarding-skip">
            {SKIP_LABEL}
          </button>
        </div>
        <div className="onboarding-dots" aria-hidden="true">
          {ONBOARDING_FEATURES.map((f, i) => (
            <span key={f.key} className={`onboarding-dot${i <= step ? " onboarding-dot--active" : ""}`} />
          ))}
        </div>

        <div className="onboarding-scroll">
          <div key={step} className={`onboarding-section onboarding-feature onboarding-slide onboarding-slide--${direction}`}>
            <h1 className="onboarding-headline onboarding-headline--sm">{feature.benefit}</h1>
            <OnboardingFeatureCard featureKey={feature.key} />
          </div>
        </div>

        <div className="onboarding-footer">
          {step > 0 ? (
            <button type="button" onClick={back} className="onboarding-back">
              {BACK_LABEL}
            </button>
          ) : null}
          <Button onClick={next} className="flex-1" style={{ alignSelf: "auto" }}>
            {step === lastStep ? "Done" : NEXT_LABEL}
          </Button>
        </div>
      </div>
    </div>,
    portalRoot,
  );
}
