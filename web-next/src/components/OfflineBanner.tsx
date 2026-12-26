"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { checkApiReachable } from "@/components/ServerUnreachableGate";
import { BACK_ONLINE_TEXT, OFFLINE_BANNER_RETRY_LABEL, OFFLINE_BANNER_TEXT } from "@/lib/badDayCopy";
import { getTodayShownAt, lastUpdatedText, subscribeTodayShownAt } from "@/lib/offlineToday";

/**
 * The one offline banner (web). Driven by navigator.onLine and the window online/offline events; mounted once in the root layout. In flow and sticky (opaque) so it never covers the app header.
 * Offline: a persistent notice. Back online: "Back online" for a moment, then gone. It never blocks the page, so cached content stays
 * usable. Mobile twin: components/OfflineBanner.tsx (no NetInfo dependency yet, see lib/connectivity.ts).
 */
function subscribeOnline(notify: () => void): () => void {
  window.addEventListener("offline", notify);
  window.addEventListener("online", notify);
  return () => {
    window.removeEventListener("offline", notify);
    window.removeEventListener("online", notify);
  };
}

export function OfflineBanner() {
  // Server snapshot is "online" so the first client render matches the server HTML.
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  // When the Today on screen was loaded (lib/offlineToday.ts); the age line shows only while offline and only when there is one.
  const shownAt = useSyncExternalStore(subscribeTodayShownAt, getTodayShownAt, () => null);
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    if (online || shownAt === null) return undefined;
    const timer = setInterval(() => setTick(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [online, shownAt]);
  const [recovered, setRecovered] = useState(false);
  const wasOnline = useRef(online);
  useEffect(() => {
    if (wasOnline.current === online) return undefined;
    wasOnline.current = online;
    if (!online) {
      const clear = setTimeout(() => setRecovered(false), 0);
      return () => clearTimeout(clear);
    }
    const show = setTimeout(() => setRecovered(true), 0);
    const hide = setTimeout(() => setRecovered(false), 3000);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [online]);
  // "Retry" asks the server directly (the browser's online flag can lag); an answer reloads so every screen refetches.
  const retry = () => {
    void checkApiReachable().then((ok) => {
      if (ok) window.location.reload();
    });
  };
  if (online && !recovered) return null;
  return (
    <div
      role="status"
      data-testid="offline-banner"
      data-state={online ? "online" : "offline"}
      className="sticky top-0 z-[60] px-4 py-1.5 text-center text-xs font-semibold"
      style={{
        background: "var(--color-surface-primary)",
        color: online ? "var(--color-success)" : "var(--color-warning)",
        borderBottom: `1px solid ${online ? "var(--color-success)" : "var(--color-warning)"}`,
      }}
    >
      {online ? BACK_ONLINE_TEXT : OFFLINE_BANNER_TEXT}
      {!online ? (
        <button type="button" onClick={retry} data-testid="offline-banner-retry" className="ml-3 font-bold underline" style={{ color: "var(--color-accent)" }}>
          {OFFLINE_BANNER_RETRY_LABEL}
        </button>
      ) : null}
      {!online && shownAt !== null ? (
        <span data-testid="offline-last-updated" className="block text-xs font-normal" style={{ color: "var(--color-text-muted)" }}>
          {lastUpdatedText(shownAt, Math.max(tick, shownAt))}
        </span>
      ) : null}
    </div>
  );
}
