import { formatRank } from "./leagueRankingsPresentation";
import type { PortfolioSnapshot } from "./portfolioSnapshot";
import type { SwitcherStanding } from "./placeSwitcher.ts";

/**
 * The league switcher's record and place per league, read ONLY from the Your leagues snapshot the site already keeps on this device
 * (lib/portfolioSnapshot.ts, written by the Your leagues page for Pro accounts): "7-3" and "roster power #2". Nothing here reads the
 * network, and a league the snapshot has no row for (or a snapshot that is missing) gets no entry, so its row keeps its old line.
 * The snapshot has no league standing, so the place is the roster power rank it does have, said as exactly that.
 */
export function standingsFromSnapshot(snapshot: PortfolioSnapshot | null): Record<string, SwitcherStanding> {
  const out: Record<string, SwitcherStanding> = {};
  for (const [leagueId, row] of Object.entries(snapshot?.rows ?? {})) {
    const l = row.data.league;
    if (!l) continue;
    const record = l.wins != null && l.losses != null ? `${l.wins}-${l.losses}${l.ties ? `-${l.ties}` : ""}` : null;
    const place = l.power_rank != null && l.power_rank > 0 ? `roster power ${formatRank(l.power_rank, l.power_rank_tied)}` : null;
    if (record || place) out[leagueId] = { record, place };
  }
  return out;
}
