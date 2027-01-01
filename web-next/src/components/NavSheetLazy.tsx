"use client";

import dynamic from "next/dynamic";
import { useEffect, useState, type ComponentProps } from "react";

import { loadWithRetry, warmChunks, warmNow } from "@/lib/lazyChunk";

// The navigation sheet (its destination list, player search and glyphs) only exists once someone opens it, so it is not part of every
// route's first-load JS. It is fetched when the browser is idle after first paint, and again on the first touch of the orb / More
// button (`warmNavSheet`), so the tap opens it at once. A failed download is asked for again once, then the page's error screen
// offers "Try again" (lib/lazyChunk.ts).
const loadNavSheet = loadWithRetry(() => import("@/components/NavSheet"));
const NavSheet = dynamic(() => loadNavSheet().then((m) => m.NavSheet), { ssr: false });

export function warmNavSheet(): void {
  warmNow(loadNavSheet);
}

type Props = ComponentProps<typeof NavSheet>;

/** Mounts the real NavSheet on its first open and keeps it mounted after (so it closes with its own exit motion). */
export function LazyNavSheet(props: Props) {
  const [seen, setSeen] = useState(props.open);
  if (props.open && !seen) setSeen(true);
  useEffect(() => warmChunks(loadNavSheet), []);
  return seen ? <NavSheet {...props} /> : null;
}
