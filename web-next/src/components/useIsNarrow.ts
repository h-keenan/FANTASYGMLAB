"use client";

import { useSyncExternalStore } from "react";

import { SCORE_CARD } from "@/lib/scoreCard";

const QUERY = `(max-width: ${SCORE_CARD.narrowBelow - 1}px)`;

/** True on a phone narrower than 360 px (the 320 iPhone SE class). False where matchMedia is missing (tests, SSR). */
export function useIsNarrow(): boolean {
  return useSyncExternalStore(
    (notify) => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
      const media = window.matchMedia(QUERY);
      media.addEventListener("change", notify);
      return () => media.removeEventListener("change", notify);
    },
    () => (typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(QUERY).matches : false),
    () => false,
  );
}
