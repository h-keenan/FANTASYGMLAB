"use client";

import { AlertsFeed } from "@/components/AlertsContent";
import { WatchListCard } from "@/components/WatchListCard";
import type { AlertsResponse, BriefingItem } from "@/lib/api";

/** The URL fragment that targets the News row (`/dashboard/<id>#alerts`; the retired /alerts route and the header bell link here). */
export const ALERTS_SECTION_HASH = "alerts";

/**
 * The full roster-news feed behind Today's News row (the row shows the newest item; this is "all alerts"): the watchlist
 * items folded in first, then every alert about YOUR rostered players. It no longer fetches: the page reads the feed once
 * (lib/useTodayAlerts.ts) for both the row and this panel. Mobile twin: components/AlertsSection.tsx.
 */
export function DashboardAlerts({ leagueId, leagueName, data, userId, watchItems = [] }: { leagueId: string; leagueName: string; data: AlertsResponse; userId: string; /** The Dashboard's watchlist items: folded in (one place for "things to keep an eye on"). */ watchItems?: BriefingItem[] }) {
  return (
    <div className="flex flex-col gap-2" data-testid="dashboard-alerts">
      {watchItems.length > 0 ? <WatchListCard items={watchItems} leagueId={leagueId} leagueName={leagueName} /> : null}
      <AlertsFeed leagueId={leagueId} leagueName={leagueName} data={data} userId={userId} />
    </div>
  );
}
