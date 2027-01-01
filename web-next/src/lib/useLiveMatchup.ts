"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { announce } from "@/lib/announcer";
import { api, type MatchupResponse } from "@/lib/api";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { feedKey, liveFeedStore } from "@/lib/liveFeed";
import { dataAgeSeconds, nextPollDelayMs, shouldPoll } from "@/lib/liveScores";
import { useLatestGate } from "@/lib/useLatestGate";

/**
 * Loads the Matchup payload and, only while the server says NFL games are live
 * (`live` / `poll_after_seconds`), keeps it fresh: refresh every 30-60 s while
 * the tab is visible and online, pause when hidden/offline (and catch up the
 * moment it is visible again), back off exponentially on errors, and expose a
 * manual refresh. A failed refresh keeps the last good data on screen.
 */
export function useLiveMatchup(leagueId: string, lens: string, enabled: boolean) {
  const [matchup, setMatchup] = useState<MatchupResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // A refresh failed while the last good matchup stays on screen: the page shows the shared "could not refresh, Retry" strip.
  const [refreshFailed, setRefreshFailed] = useState(false);
  // The "Updated 5s ago" text is not a live region (it changes every few seconds). What is spoken is the real change: the live
  // scores stop updating while the last good matchup stays on screen.
  useEffect(() => {
    if (refreshFailed) announce("Live scores could not update. You are seeing the last update.", "assertive");
  }, [refreshFailed]);
  const [receivedAt, setReceivedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const failures = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<MatchupResponse | null>(null);
  const inFlight = useRef(false);
  const cancelled = useRef(false);
  // One ticket per request: a lens or league change retires the old effect's request so its answer cannot be applied.
  const gate = useLatestGate();

  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  const visibleAndOnline = () =>
    (typeof document === "undefined" || document.visibilityState !== "hidden") &&
    (typeof navigator === "undefined" || navigator.onLine !== false);

  const schedule = useCallback((load: () => void, retryAfter?: number) => {
    clearTimer();
    const current = latest.current;
    if (cancelled.current || !current) return;
    if (!shouldPoll({ live: current.live === true, pollAfterSeconds: current.poll_after_seconds, visible: visibleAndOnline(), online: true })) {
      return; // resumed by the visibility/online listeners below
    }
    timer.current = setTimeout(load, nextPollDelayMs(current.poll_after_seconds, failures.current, retryAfter));
  }, []);

  const load = useCallback(
    async (manual = false) => {
      if (inFlight.current) return;
      inFlight.current = true;
      const isCurrent = gate.begin();
      if (manual) {
        setRefreshing(true);
        setRefreshFailed(false);
        if (!latest.current) setError(null);
      }
      let retryAfter: number | undefined;
      try {
        const result = await api.getLeagueMatchup(leagueId, lens, { fresh: manual || latest.current !== null });
        if (cancelled.current || !isCurrent()) return;
        failures.current = 0;
        latest.current = result;
        liveFeedStore.ingest(feedKey(leagueId, result.week), result, Date.now());
        setMatchup(result);
        setReceivedAt(Date.now());
        setError(null);
        setRefreshFailed(false);
      } catch (err) {
        if (cancelled.current || !isCurrent()) return;
        failures.current += 1;
        retryAfter = (err as { retryAfterSeconds?: number } | null)?.retryAfterSeconds;
        // Keep showing the last good payload; only a first-load failure is an error screen.
        if (!latest.current) setError(toUserErrorMessage(err, "Couldn't load this week's matchup. Try again."));
        else setRefreshFailed(true);
      } finally {
        if (isCurrent()) inFlight.current = false;
        if (!cancelled.current && isCurrent()) {
          setRefreshing(false);
          schedule(() => void load(), retryAfter);
        }
      }
    },
    [gate, leagueId, lens, schedule],
  );

  useEffect(() => {
    if (!enabled) return;
    cancelled.current = false;
    failures.current = 0;
    latest.current = null;
    inFlight.current = false;
    void load();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") return clearTimer();
      const current = latest.current;
      if (current?.live === true) void load(); // catch up right away
    };
    const onOnline = () => {
      if (latest.current?.live === true) void load();
    };
    const onOffline = () => clearTimer();
    const tick = setInterval(() => setNow(Date.now()), 5_000);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      cancelled.current = true;
      gate.cancel();
      inFlight.current = false;
      clearTimer();
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [enabled, gate, load]);

  const ageSeconds =
    matchup && receivedAt != null && matchup.as_of_age_seconds != null
      ? dataAgeSeconds(matchup.as_of_age_seconds, receivedAt, now)
      : null;

  return { matchup, error, refreshing, refreshFailed, ageSeconds, refresh: () => void load(true) };
}
