"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";

import { usePortalRoot } from "@/components/OnboardingShell";
import { Button } from "@/components/Button";
import { ONBOARDING_FEATURES } from "@/lib/onboardingFeatures";
import { BACK_LABEL, NEXT_LABEL, SKIP_LABEL } from "@/lib/onboardingFlow";

/**
 * The feature tour, replay only (Account > "Replay the tour"). Signup no longer uses this: it is the swipeable card
 * flow in components/OnboardingCards.tsx (steps and copy in lib/onboardingFlow.ts). The tour is 8 real screenshots
 * (public/onboarding/*.webp, mirrored in mobile/assets/onboarding/) captured against a generic sample league. It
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
  const nextFeature = step + 1 < featureCount ? ONBOARDING_FEATURES[step + 1] : null;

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

  if (!portalRoot) return null;
  return createPortal(
    <div className="onboarding-shell" role="region" aria-label="Welcome tour">
      <div className="onboarding-aurora" aria-hidden="true" />
      <div className="onboarding-field" aria-hidden="true" />
      <div className="onboarding-sweep" aria-hidden="true" />

      <div
        className="onboarding-content"
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0]?.clientX ?? null;
          touchStartY.current = e.touches[0]?.clientY ?? null;
        }}
        onTouchEnd={(e) => onTouchEnd(e.changedTouches[0]?.clientX ?? 0, e.changedTouches[0]?.clientY ?? 0)}
      >
        <div className="onboarding-topbar">
          <div className="onboarding-dots" role="img" aria-label={`Step ${step + 1} of ${featureCount}`}>
            {ONBOARDING_FEATURES.map((f, i) => (
              <span key={f.key} aria-hidden="true" className={`onboarding-dot${i === step ? " onboarding-dot--active" : ""}`} />
            ))}
          </div>
          <button type="button" onClick={onDone} className="onboarding-skip">
            {SKIP_LABEL}
          </button>
        </div>

        <div className="onboarding-scroll">
          <div key={step} className={`onboarding-section onboarding-section--center onboarding-feature onboarding-slide onboarding-slide--${direction}`}>
            <span className="onboarding-eyebrow">{feature.title}</span>
            <div className="onboarding-phone">
              <Image
                src={`/onboarding/onboarding-${feature.key}.webp`}
                alt={`${feature.title} screen, shown with sample league data`}
                width={600}
                height={1298}
                priority={step === 0}
                className="onboarding-phone-img"
              />
            </div>
            <p className="onboarding-benefit">{feature.benefit}</p>
          </div>
          {nextFeature ? (
            // Warms the next slide's screenshot so swiping never shows a blank frame.
            <div aria-hidden="true" className="onboarding-preload">
              <Image src={`/onboarding/onboarding-${nextFeature.key}.webp`} alt="" width={600} height={1298} loading="eager" />
            </div>
          ) : null}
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
