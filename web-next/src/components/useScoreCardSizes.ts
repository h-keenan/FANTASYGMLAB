"use client";

import { useSyncExternalStore } from "react";

import { SCORE_CARD, scoreCardSizes } from "@/lib/scoreCard";

const queries = () =>
  typeof window === "undefined" || typeof window.matchMedia !== "function" ? [] : SCORE_CARD.steps.map((step) => window.matchMedia(`(max-width: ${step.below - 1}px)`));

function subscribe(notify: () => void) {
  const media = queries();
  media.forEach((m) => m.addEventListener("change", notify));
  return () => media.forEach((m) => m.removeEventListener("change", notify));
}

/** The index of the matching step, or -1 for the full size. Full size where matchMedia is missing (tests, SSR). */
const stepNow = () => queries().findIndex((m) => m.matches);

/** The score card's crest and score size for this screen (lib/scoreCard.ts `steps`). */
export function useScoreCardSizes(): { crest: number; score: number } {
  const step = useSyncExternalStore(subscribe, stepNow, () => -1);
  return step < 0 ? scoreCardSizes(Infinity) : SCORE_CARD.steps[step];
}
