"use client";

import Image from "next/image";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { Button } from "@/components/Button";
import { OverlayPortal } from "@/components/ui/OverlayPortal";
import { BRAND_NAME } from "@/lib/brand";
import {
  UNREACHABLE_AUTO_NOTE,
  UNREACHABLE_BODY,
  UNREACHABLE_RETRY_LABEL,
  UNREACHABLE_STILL_DOWN,
  UNREACHABLE_TITLE,
} from "@/lib/badDayCopy";
import { usePathname } from "next/navigation";

import { pageNeedsNoApi } from "@/lib/apiFreePages";
import { requestDataRefresh } from "@/lib/dataRefresh";
import { env } from "@/lib/env";
import { getTodayShownAt, subscribeTodayShownAt } from "@/lib/offlineToday";
import {
  isServerUnreachable,
  recordServerOutcome,
  subscribeServerReachability,
  UNREACHABLE_RECHECK_MS,
} from "@/lib/serverReachability";

/** True when the API answers GET /health at all (any status): the same "reached it" rule api.ts uses. */
export async function checkApiReachable(
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    await fetchImpl(`${env.apiBaseUrl}/health`, {
      method: "GET",
      signal: controller.signal,
      cache: "no-store",
    });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The web "can't reach the server" page (docs: queue item 18). Shown over the app once several requests in a row never got an
 * answer (lib/serverReachability.ts) while the browser itself is online; a browser that is offline keeps the slim
 * OfflineBanner and its cached page. Plain wording, one cyan "Try again", and it checks again on its own. When the server
 * answers, the page is NOT reloaded: failed reads try again (lib/dataRefresh.ts) and typed text survives. App twin: mobile ServerUnreachableScreen.
 */
export function ServerUnreachableGate() {
  const unreachable = useSyncExternalStore(
    subscribeServerReachability,
    isServerUnreachable,
    () => false,
  );
  const browserOnline = useSyncExternalStore(
    (notify) => {
      window.addEventListener("online", notify);
      window.addEventListener("offline", notify);
      return () => {
        window.removeEventListener("online", notify);
        window.removeEventListener("offline", notify);
      };
    },
    () => navigator.onLine,
    () => true,
  );
  const [checking, setChecking] = useState(false);
  const [stillDown, setStillDown] = useState(false);
  const pathname = usePathname();
  // Never over a page that needs no data (terms, support) or over data already on screen (the cached Today, which has its own
  // "updating" pill): only a screen that has nothing to show is taken over.
  const cachedShown = useSyncExternalStore(subscribeTodayShownAt, () => getTodayShownAt() !== null, () => false);
  const show = unreachable && browserOnline && !pageNeedsNoApi(pathname) && !cachedShown;

  const check = useCallback(async () => {
    setChecking(true);
    const ok = await checkApiReachable();
    setChecking(false);
    if (ok) {
      // No reload: the page under the takeover keeps whatever was typed; failed reads try again on their own.
      recordServerOutcome(true);
      requestDataRefresh();
    } else {
      setStillDown(true);
    }
  }, []);

  useEffect(() => {
    if (!show) return undefined;
    const timer = setInterval(() => void check(), UNREACHABLE_RECHECK_MS);
    return () => clearInterval(timer);
  }, [show, check]);

  if (!show) return null;
  return (
    <OverlayPortal lockScroll>
      <main
        role="alert"
        data-testid="server-unreachable"
        className="fixed inset-0 flex flex-col items-center justify-center gap-4 px-6 text-center"
        style={{
          background: "var(--color-bg)",
          zIndex: "var(--z-overlay-dialog, 90)",
        }}
      >
        <Image
          src="/brand-mark.png"
          alt=""
          width={100}
          height={100}
          className="brand-mark-icon"
        />
        <p
          className="text-xs font-semibold"
          style={{ color: "var(--color-text-muted)" }}
        >
          {BRAND_NAME}
        </p>
        <h1
          className="text-xl font-bold"
          style={{ color: "var(--color-text-primary)" }}
        >
          {UNREACHABLE_TITLE}
        </h1>
        <p
          className="max-w-sm text-sm"
          style={{ color: "var(--color-text-secondary)" }}
        >
          {UNREACHABLE_BODY}
        </p>
        <Button
          type="button"
          loading={checking}
          disabled={checking}
          onClick={() => void check()}
          style={{ alignSelf: "auto" }}
        >
          {UNREACHABLE_RETRY_LABEL}
        </Button>
        <p
          className="text-xs"
          style={{ color: "var(--color-text-muted)" }}
          data-testid="server-unreachable-note"
        >
          {stillDown && !checking
            ? UNREACHABLE_STILL_DOWN
            : UNREACHABLE_AUTO_NOTE}
        </p>
      </main>
    </OverlayPortal>
  );
}
