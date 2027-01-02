import { planHistorySync, type OverlayStack } from "@/lib/overlayStack";

/**
 * Browser-history integration for the overlay stack (web). One history entry per open overlay, so the phone back
 * gesture / browser Back closes exactly the newest pop-up (the one below returns with its scroll and selections,
 * because hidden overlays stay mounted) instead of leaving the page.
 *
 * - A newly opened overlay pushes an entry (state carries the page's own history state, so the Next router's
 *   bookkeeping survives).
 * - A user Back (popstate) dismisses the newest overlay.
 * - Closing overlays in code (X, Back button, Escape) pops the entries it added, once per batch, and the resulting
 *   popstate is swallowed.
 * - `reset()` forgets our entries without touching history: used on a route change, where going back would leave
 *   the new page.
 * - While any of our entries exist, `history.scrollRestoration` is "manual": the page below a pop-up does not move
 *   (lib/scrollLock.ts), so the browser has nothing to restore when our entry goes. The page's own setting returns a moment
 *   AFTER the Back has finished, never inside its popstate: WebKit reads the setting when it gets round to restoring.
 * - A tap on an in-app link (or `markNavigating()`, for router.push) means the page is about to change. Closing the
 *   pop-up for that tap must NOT go back in history, or the Back undoes the navigation the tap just started (the
 *   "tapping a More-menu row does nothing" bug). The entries are forgotten instead; the route change closes the rest.
 */
export function isInAppNavigationClick(event: MouseEvent, origin: string): boolean {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  const target = event.target as Element | null;
  const anchor = target && typeof target.closest === "function" ? (target.closest("a[href]") as HTMLAnchorElement | null) : null;
  if (!anchor || (anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download")) return false;
  try {
    const url = new URL(anchor.href, origin);
    return url.origin === origin;
  } catch {
    return false;
  }
}

/** How long a tap on a link / markNavigating() keeps history Back suppressed (covers a slow route transition). */
const NAVIGATING_WINDOW_MS = 4000;

/** How long after a Back the page's own scroll-restoration setting stays off. */
const RESTORATION_RELEASE_MS = 600;

let activeMarkNavigating: (() => void) | null = null;

/**
 * Call right before closing a pop-up AND calling router.push/replace from a non-link control (a button row). Same effect as tapping an
 * in-app `<a>`: closing the pop-up must not history.go(-1) over the navigation (the "cannot change leagues from the switcher" bug).
 */
export function markOverlayNavigating(): void {
  activeMarkNavigating?.();
}

export function installOverlayHistory(stack: OverlayStack, win: Window = window): { dispose: () => void; reset: () => void; markNavigating: () => void } {
  let pushed = 0;
  let ignorePops = 0;
  let scheduled = false;
  let navigatingUntil = 0;
  const markNavigating = () => {
    navigatingUntil = Date.now() + NAVIGATING_WINDOW_MS;
  };
  const onClickCapture = (event: MouseEvent) => {
    if (stack.size() > 0 && isInAppNavigationClick(event, win.location.origin)) markNavigating();
  };
  win.document.addEventListener("click", onClickCapture, true);
  activeMarkNavigating = markNavigating;

  // Our own entries must never be scroll-restored by the browser (see the doc above); put the page's setting back after.
  let savedRestoration: ScrollRestoration | null = null;
  let releaseTimer: number | null = null;
  const holdRestoration = () => {
    if (releaseTimer !== null) win.clearTimeout(releaseTimer);
    releaseTimer = null;
    if (savedRestoration !== null || !("scrollRestoration" in win.history)) return;
    savedRestoration = win.history.scrollRestoration;
    win.history.scrollRestoration = "manual";
  };
  const releaseSoon = () => {
    if (releaseTimer !== null) win.clearTimeout(releaseTimer);
    releaseTimer = win.setTimeout(releaseRestoration, RESTORATION_RELEASE_MS);
  };
  const releaseRestoration = () => {
    if (releaseTimer !== null) win.clearTimeout(releaseTimer);
    releaseTimer = null;
    if (savedRestoration === null) return;
    win.history.scrollRestoration = savedRestoration;
    savedRestoration = null;
  };

  const sync = () => {
    scheduled = false;
    const plan = planHistorySync(pushed, stack.size());
    if (plan.push > 0) holdRestoration();
    for (let i = 0; i < plan.push; i += 1) {
      pushed += 1;
      win.history.pushState({ ...(win.history.state ?? {}), fgOverlay: pushed }, "", win.location.href);
    }
    if (plan.pop > 0) {
      pushed -= plan.pop;
      if (Date.now() < navigatingUntil) { // leaving the page: do not walk history back over the navigation
        if (pushed === 0) releaseRestoration();
        return;
      }
      ignorePops += 1;
      win.history.go(-plan.pop);
    }
  };
  // Batch: closing several overlays in one commit must produce one go(-n), hence one popstate to swallow.
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(sync);
  };
  const unsubscribe = stack.subscribe(schedule);

  const onPopState = () => {
    if (ignorePops > 0) {
      ignorePops -= 1;
      if (ignorePops === 0 && pushed === 0) releaseSoon();
      return;
    }
    if (pushed > 0) {
      pushed -= 1;
      stack.back();
      if (pushed === 0) releaseSoon();
    }
  };
  win.addEventListener("popstate", onPopState);

  return {
    dispose() {
      unsubscribe();
      win.removeEventListener("popstate", onPopState);
      win.document.removeEventListener("click", onClickCapture, true);
      if (activeMarkNavigating === markNavigating) activeMarkNavigating = null;
      releaseRestoration();
    },
    reset() {
      pushed = 0;
      ignorePops = 0;
      releaseRestoration();
      navigatingUntil = 0;
    },
    markNavigating,
  };
}
