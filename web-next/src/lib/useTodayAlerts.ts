"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { api, type AlertItem, type AlertsResponse } from "@/lib/api";
import { overlayPendingAlertReads } from "@/lib/alertReadSync";
import { alertsReasonMessage } from "@/lib/alertsPresentation";
import { keepInRosterAlerts } from "@/lib/simAlerts";
import { notAvailableMessage, rosterNewsAvailable } from "@/lib/leaguePlatform";

/**
 * The roster-news feed Today's News row and its "all alerts" panel share: one fetch, re-read when the tab becomes visible
 * again (so a read made on the phone shows here). Only news tied to a player on this roster is returned; league-wide
 * headlines are not Today's business. `items` is null until the feed has loaded, or when it failed / has a reason
 * (`unavailable` then says why, in words). `userId` scopes this browser's not-yet-synced reads to the signed-in account. Mobile twin: the alerts query in components/AlertsSection.tsx.
 */
export function useTodayAlerts(leagueId: string, userId: string, enabled: boolean = true) {
  const [data, setData] = useState<AlertsResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const hasData = useRef(false);
  const hasFeed = rosterNewsAvailable(leagueId);

  const load = useCallback(() => {
    api
      .getLeagueAlerts(leagueId)
      .then((result) => {
        hasData.current = true;
        setFailed(false);
        setData(result);
      })
      .catch(() => {
        // A failed background refresh keeps the feed already on screen.
        if (!hasData.current) setFailed(true);
      });
  }, [leagueId]);

  useEffect(() => {
    if (!enabled || !hasFeed) return;
    load();
    const onVisibility = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [load, enabled, hasFeed]);

  const notice = data?.reason ? alertsReasonMessage(data.reason) : null;
  const all: AlertItem[] = data && !notice ? overlayPendingAlertReads(userId, leagueId, data.items) : [];
  const items = data && !notice ? all.filter(keepInRosterAlerts) : null;
  const unavailable = !hasFeed ? notAvailableMessage(leagueId) : failed ? "News could not load. Try again soon." : notice || null;
  return { data, items, unavailable, userId, reload: load, failed };
}
