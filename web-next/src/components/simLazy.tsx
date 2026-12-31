"use client";

import dynamic from "next/dynamic";
import { useEffect } from "react";

import { SkeletonCard } from "@/components/Skeleton";

// Perf pass 2026-11: Fantasy Sim opens on the Home tab, but SimGameContent used
// to statically pull in every stage and tab (draft, recaps, final, offseason,
// team/players/trades/league). Those only render after a tap or a stage change,
// so each is its own chunk. Chunks are warmed on idle (see useSimWarmChunks) so
// switching tabs stays instant instead of waiting on the network on a phone.
const loading = () => <SkeletonCard lines={4} />;

const loaders = {
  draft: () => import("@/components/SimGameDraft"),
  recap: () => import("@/components/SimRecapStory"),
  final: () => import("@/components/SimGameRecap"),
  offseason: () => import("@/components/SimGameOffseason"),
  team: () => import("@/components/SimGameTeam"),
  trades: () => import("@/components/SimGameTrades"),
  league: () => import("@/components/SimGameLeague"),
  simTo: () => import("@/components/SimToControl"),
  players: () => import("@/components/SimGamePlayers"),
  pick: () => import("@/components/SimPickSheet"),
  teamSheet: () => import("@/components/SimGameTeamSheet"),
  watch: () => import("@/components/SimWatch"),
  realism: () => import("@/components/SimRealism"),
  block: () => import("@/components/SimTradeBlock"),
  people: () => import("@/components/SimTrades"),
  offBar: () => import("@/components/SimOffseasonBar"),
};

export const SimGameDraft = dynamic(() => loaders.draft().then((m) => m.SimGameDraft), { loading });
export const SimDraftRecapView = dynamic(() => loaders.draft().then((m) => m.SimDraftRecapView), { loading });
export const SimWeekRecapStory = dynamic(() => loaders.recap().then((m) => m.SimWeekRecapStory), { loading });
export const SimFinalView = dynamic(() => loaders.final().then((m) => m.SimFinalView), { loading });
export const SimGameOffseason = dynamic(() => loaders.offseason().then((m) => m.SimGameOffseason), { loading });
export const SimTeamTab = dynamic(() => loaders.team().then((m) => m.SimTeamTab), { loading });
export const ClaimSheet = dynamic(() => loaders.team().then((m) => m.ClaimSheet), { loading: () => null });
export const SimPlayersTab = dynamic(() => loaders.team().then((m) => m.SimPlayersTab), { loading });
export const SimTradesTab = dynamic(() => loaders.trades().then((m) => m.SimTradesTab), { loading });
export const SimLeagueTradesPeople = dynamic(() => loaders.people().then((m) => m.SimLeagueTradesPeople), { loading });
export const SimLeagueTab = dynamic(() => loaders.league().then((m) => m.SimLeagueTab), { loading });
export const SimToResultView = dynamic(() => loaders.simTo().then((m) => m.SimToResultView), { loading });
export const SimToResultBar = dynamic(() => loaders.simTo().then((m) => m.SimToResultBar), { loading: () => null });
export const SimToSheet = dynamic(() => loaders.simTo().then((m) => m.SimToSheet), { loading: () => null });
// Sheets only mount after a tap, so they render nothing while their chunk loads.
const none = () => null;
export const SimPlayerSheet = dynamic(() => loaders.players().then((m) => m.SimPlayerSheet), { loading: none });
export const SimPickSheet = dynamic(() => loaders.pick().then((m) => m.SimPickSheet), { loading: none });
export const SimTeamSheet = dynamic(() => loaders.teamSheet().then((m) => m.SimTeamSheet), { loading: none });
export const SimBlockToggle = dynamic(() => loaders.block().then((m) => m.SimBlockToggle), { loading: none });
export const SimWatchSliders = dynamic(() => loaders.watch().then((m) => m.SimWatchSliders), { loading: none });
export const SimWatchPlayback = dynamic(() => loaders.watch().then((m) => m.SimWatchPlayback), { loading });
export const SimWatchReportCard = dynamic(() => loaders.watch().then((m) => m.SimWatchReportCard), { loading });
export const SimRealismModule = dynamic(() => loaders.realism().then((m) => m.SimRealismModule), { loading: none });
export const SimOffseasonBar = dynamic(() => loaders.offBar().then((m) => m.SimOffseasonBar), { loading: none });

/** Warm the lazy chunks once the browser is idle (no behavior change). */
export function useSimWarmChunks(): void {
  useEffect(() => {
    const warm = () => {
      // Rare stages (draft, final) stay cold: they cost bytes for most sessions.
      for (const load of [loaders.team, loaders.trades, loaders.league, loaders.recap, loaders.offseason, loaders.simTo, loaders.players, loaders.teamSheet]) void load().catch(() => undefined);
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number; cancelIdleCallback?: (id: number) => void };
    // Never compete with the first paint's own requests: wait a beat after mount, then use an idle slot.
    let idle: number | undefined;
    const t = window.setTimeout(() => {
      if (w.requestIdleCallback) idle = w.requestIdleCallback(warm);
      else warm();
    }, 2500);
    return () => {
      window.clearTimeout(t);
      if (idle !== undefined) w.cancelIdleCallback?.(idle);
    };
  }, []);
}
