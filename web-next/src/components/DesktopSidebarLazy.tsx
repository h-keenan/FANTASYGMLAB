"use client";

import { useEffect, useState, useSyncExternalStore, type ComponentType } from "react";

import { loadWithRetry, openChunk, warmNow } from "@/lib/lazyChunk";

// The side menu is `hidden md:flex`, so a phone never shows it, yet its code (destination list, glyphs, sample-league tabs) used to ship
// in every route's first-load JS. It now downloads only at 768px and wider.
const loadSidebar = loadWithRetry(() => import("@/components/DesktopSidebar").then((m) => m.DesktopSidebar));

const WIDE = "(min-width: 768px)";

function subscribe(onChange: () => void) {
  if (typeof window.matchMedia !== "function") return () => undefined;
  const mq = window.matchMedia(WIDE);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

const wideNow = () => typeof window.matchMedia !== "function" || window.matchMedia(WIDE).matches;

// A computer asks for it while the page is still starting up, so it is usually there by the time the menu may be drawn.
if (typeof window !== "undefined" && wideNow()) warmNow(loadSidebar);

export function LazyDesktopSidebar() {
  const wide = useSyncExternalStore(subscribe, wideNow, () => false);
  const [Sidebar, setSidebar] = useState<ComponentType | null>(null);
  useEffect(() => {
    if (!wide || Sidebar) return;
    let live = true;
    // Without it the page still works (the header menu lists the same places), so a failed download must not take the page down.
    openChunk(loadSidebar).then(
      (component) => {
        if (live) setSidebar(() => component);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [wide, Sidebar]);
  return wide && Sidebar ? <Sidebar /> : null;
}
