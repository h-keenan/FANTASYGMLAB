import { parsePlayoffSos, type PlayoffSos } from "@/lib/playoffSosView";

import { apiBases } from "./publicValues";

/**
 * Server-side client for GET /v1/public/playoff-sos: anonymous fantasy-playoff strength of
 * schedule (modules/public_playoff_sos.py, a public projection of the Phase 2 external endpoint).
 * Built from the nflverse schedule and recency-weighted points allowed by position. Never league data.
 */
export { SOS_POSITIONS, hasUsableSos, parsePlayoffSos, rankedAt, scheduleLine } from "@/lib/playoffSosView";
export type { PlayoffSos, SosOpponent, SosPosition, SosPositionRow, SosTeam } from "@/lib/playoffSosView";

/** Null on any transport failure so a page can render its honest "not available" state. */
export async function fetchPlayoffSos(): Promise<PlayoffSos | null> {
  for (const base of apiBases()) {
    try {
      const response = await fetch(`${base}/v1/public/playoff-sos`, {
        next: { revalidate: 3600 },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) continue;
      const parsed = parsePlayoffSos(await response.json());
      if (parsed) return parsed;
    } catch {
      // try the next base
    }
  }
  return null;
}
