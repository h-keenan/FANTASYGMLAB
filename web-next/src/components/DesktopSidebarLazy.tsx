"use client";

import dynamic from "next/dynamic";
import { useSyncExternalStore } from "react";

import { useHydrated } from "@/lib/useHydrated";
import { loadWithRetry } from "@/lib/lazyChunk";

// The side menu is `hidden md:flex`, so a phone never shows it, yet its code (destination list, glyphs, sample-league tabs) used to ship
// in every route's first-load JS. It now downloads only at 768px and wider, right after hydration (the component itself already rendered
// nothing until then). A failed download is asked for again once, then the page's error screen offers "Try again".
const loadSidebar = loadWithRetry(() => import("@/components/DesktopSidebar"));
const DesktopSidebar = dynamic(() => loadSidebar().then((m) => m.DesktopSidebar), { ssr: false });

const WIDE = "(min-width: 768px)";

function subscribe(onChange: () => void) {
  if (typeof window.matchMedia !== "function") return () => undefined;
  const mq = window.matchMedia(WIDE);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

const wideNow = () => typeof window.matchMedia !== "function" || window.matchMedia(WIDE).matches;

export function LazyDesktopSidebar() {
  const hydrated = useHydrated();
  const wide = useSyncExternalStore(subscribe, wideNow, () => false);
  if (!hydrated || !wide) return null;
  return <DesktopSidebar />;
}
