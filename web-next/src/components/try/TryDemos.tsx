"use client";

import dynamic from "next/dynamic";

import type { RealStartSit, RealWaiverAdd } from "@/lib/tryExamples";

// One /try/<topic> page shows one demo, so each demo's code (the matchup module, the waiver board, the trade analyzer) is its
// own chunk instead of all three landing in every topic's first-load JS. Still server-rendered: the dynamic import keeps SSR, so
// the demo is in the HTML and only the chunk of the demo on the page is preloaded.
const StartSit = dynamic(() => import("@/components/try/TryStartSitDemo"));
const Waivers = dynamic(() => import("@/components/try/TryWaiversDemo"));
const Trade = dynamic(() => import("@/components/try/TryTradeDemo"));

export function StartSitDemo({ real }: { real?: RealStartSit | null }) {
  return <StartSit real={real} />;
}

export function WaiversDemo({ real }: { real?: RealWaiverAdd[] | null }) {
  return <Waivers real={real} />;
}

export function TradeDemo() {
  return <Trade />;
}
