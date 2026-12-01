"use client";

import { useSyncExternalStore } from "react";

const QUERY = "(min-width: 1024px)";

/** True from 1024 px (the desktop system's two-column tier). False where matchMedia is missing (tests, SSR), so the phone composition is the default. */
export function useIsDesktop(): boolean {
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
