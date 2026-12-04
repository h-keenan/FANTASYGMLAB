"use client";

import { PlayerTrendLive } from "@/components/player/PlayerTrendLive";

/**
 * "Value history" on Player Quick View: the player's 0-99 overall rating across the real stored daily snapshots, as the
 * shared value trend (30 / 90 / 1Y, delta, honest short-history note; components/player/PlayerTrendCard). Mirrors mobile's
 * PlayerValueHistory. `bare` drops the section and its heading, for use inside the tap-the-value popover (TapForWhy chart
 * slot), which already has its own title.
 */
export function PlayerValueHistory({ playerId, bare = false, name = "Player" }: { playerId: string; bare?: boolean; name?: string }) {
  if (bare) return <PlayerTrendLive playerId={playerId} name={name} bare hideWhenUnavailable />;
  return (
    <section className="pqv-model-row" aria-label="Value history" data-testid="player-value-history">
      <h3>Value history</h3>
      <PlayerTrendLive playerId={playerId} name={name} bare hideWhenUnavailable />
    </section>
  );
}
