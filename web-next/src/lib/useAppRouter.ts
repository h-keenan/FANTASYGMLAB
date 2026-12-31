"use client";

import { useRouter as useNextRouter } from "next/navigation";
import { useMemo } from "react";

import { markOverlayNavigating } from "@/lib/overlayHistory";
import { overlayStack } from "@/lib/overlayStack";

/**
 * THE router for our own buttons (lib/routerGuard.test.ts keeps next/navigation's out). A pop-up holds a browser history entry, and closing
 * it steps back over that entry. When a button closes its pop-up and opens a page in one tap, that step back used to cancel the page it had
 * just asked for: the pop-up closed and nothing else happened. push and replace say "leaving the page" first, whatever order the caller uses.
 */
export function useRouter(): ReturnType<typeof useNextRouter> {
  const router = useNextRouter();
  return useMemo(() => {
    const leaving = () => {
      if (overlayStack.size() > 0) markOverlayNavigating();
    };
    return {
      ...router,
      push: (...args: Parameters<typeof router.push>) => {
        leaving();
        router.push(...args);
      },
      replace: (...args: Parameters<typeof router.replace>) => {
        leaving();
        router.replace(...args);
      },
    };
  }, [router]);
}
