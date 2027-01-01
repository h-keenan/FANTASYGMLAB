"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useSyncExternalStore, type MouseEvent } from "react";

import { backTargetFor, recordVisit, type BackTarget, type TrailEntry } from "@/lib/backTrail";
import { overlayStack } from "@/lib/overlayStack";
import { useRouter } from "@/lib/useAppRouter";

/**
 * The browser side of lib/backTrail.ts. `installPositions` stamps every history entry the app makes with a position (`fgPos`); it wraps
 * pushState and replaceState once (pop-up entries from overlayHistory go through it too, and are gone before a header Back can be pressed).
 * `useBackTrailTracker` (mounted once, in AppHeader) records each page; `useBackLink` is what a Back control renders.
 */
let trail: TrailEntry[] = [];
let version = 0;
const listeners = new Set<() => void>();
const emit = () => {
  version += 1;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

function positionOf(state: unknown): number {
  const n = state && typeof state === "object" ? (state as { fgPos?: unknown }).fgPos : 0;
  return typeof n === "number" && Number.isFinite(n) ? n : 0;
}

let installed = false;
function installPositions(win: Window = window) {
  if (installed) return;
  installed = true;
  const { pushState, replaceState } = win.history;
  const stamp = (state: unknown, pos: number) => ({ ...(state && typeof state === "object" ? (state as object) : {}), fgPos: pos });
  win.history.pushState = function patchedPush(state, unused, url) {
    return pushState.call(this, stamp(state, positionOf(win.history.state) + 1), unused, url);
  };
  win.history.replaceState = function patchedReplace(state, unused, url) {
    return replaceState.call(this, stamp(state, positionOf(win.history.state)), unused, url);
  };
}

/** Mount once. Records the page on every route change; draws nothing. */
export function useBackTrailTracker(): void {
  const pathname = usePathname();
  useEffect(() => {
    installPositions();
  }, []);
  useEffect(() => {
    if (!pathname) return;
    installPositions();
    const href = `${window.location.pathname}${window.location.search}`;
    trail = recordVisit(trail, { path: pathname, href, pos: positionOf(window.history.state) });
    emit();
  }, [pathname]);
}

function useBackTarget(): BackTarget | null {
  const pathname = usePathname();
  const seen = useSyncExternalStore(subscribe, () => version, () => 0);
  return useMemo(() => {
    if (seen === 0 || typeof window === "undefined" || !pathname) return null;
    return backTargetFor(trail, { path: pathname, pos: positionOf(window.history.state) });
    // `seen` is the trail's version: a new visit recomputes.
     
  }, [seen, pathname]);
}

function useStepBack(skip?: (path: string) => boolean) {
  const router = useRouter();
  return useCallback(() => {
    // Read where we are NOW: a filter or tab on this page may have added history entries since it opened, and each one is a step more.
    const from = window.location.pathname;
    const target = backTargetFor(trail, { path: from, pos: positionOf(window.history.state) }, { skip });
    if (!target) return false;
    window.history.go(-target.steps);
    window.setTimeout(() => {
      if (window.location.pathname === from) router.push(target.href);
    }, 450);
    return true;
    // `skip` is a module-level function at every call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);
}

export type BackLinkProps = { href: string; label: string; onClick: (event: MouseEvent<HTMLAnchorElement>) => void };

/**
 * What a Back control renders. `href` is the page we came from when there is one, else `fallback` (the page's parent), so middle-click,
 * a new tab and no-JS still go somewhere real. A plain click steps back in history by the exact distance (keeping the scroll the page had),
 * and if the page did not change it goes to the same address instead, so Back never appears to do nothing.
 */
export function useBackLink(fallback: { href: string; label: string }): BackLinkProps {
  const target = useBackTarget();
  const stepBack = useStepBack();
  const onClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      if (!target || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (overlayStack.size() > 0) return; // a pop-up holds history entries of its own: go by address
      if (stepBack()) event.preventDefault();
    },
    [target, stepBack],
  );
  return { href: target?.href ?? fallback.href, label: target?.label ?? fallback.label, onClick };
}

/** The same Back as a function, for a button that leaves a flow (a lesson's last step): back to the page before the flow, else `fallbackHref`. */
export function useGoBack(fallbackHref: string, skip?: (path: string) => boolean): () => void {
  const router = useRouter();
  const stepBack = useStepBack(skip);
  return useCallback(() => {
    if (!stepBack()) router.push(fallbackHref);
  }, [stepBack, router, fallbackHref]);
}
