"use client";

import { useEffect, type ComponentProps } from "react";

import type { NavSheet } from "@/components/NavSheet";
import { lazyOverlay } from "@/components/lazyOverlay";
import { loadWithRetry, warmChunks, warmNow } from "@/lib/lazyChunk";

// The navigation sheet (its destination list, player search and glyphs) only exists once someone opens it, so it is not part of every
// route's first-load JS. It is fetched when the browser is idle after first paint, and again on the first touch of the orb / More
// button (`warmNavSheet`), so the tap opens it at once.
const loadNavSheet = loadWithRetry(() => import("@/components/NavSheet").then((m) => m.NavSheet));
const Overlay = lazyOverlay<ComponentProps<typeof NavSheet>>(loadNavSheet, (p) => p.onClose());

export function warmNavSheet(): void {
  warmNow(loadNavSheet);
}

export function LazyNavSheet(props: ComponentProps<typeof NavSheet>) {
  useEffect(() => warmChunks(loadNavSheet), []);
  return <Overlay {...props} />;
}
