import { leagueHomePath } from "@/lib/leaguePlatform";
import { leagueSegmentHref } from "@/lib/retiredRoutes";
import type { DeskPanelTarget } from "@/lib/deskPanels";

const SEGMENT = { matchup: "matchup", waivers: "waivers", trade_hub: "trade-hub", news: "dashboard" } as const;

/** The existing full page a panel opens. Never a pop-up. */
export function deskHref(t: DeskPanelTarget): string {
  return t.kind === "home" ? leagueHomePath(t.leagueId, t.leagueName) : leagueSegmentHref(SEGMENT[t.kind], t.leagueId, t.leagueName);
}
