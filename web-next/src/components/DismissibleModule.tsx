"use client";

import { useRef, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

import { Presence } from "@/components/ui/Presence";
import { MOTION_MS, easeCss } from "@/lib/motion";
import { SWIPE_EDGE_GUARD, lockSwipeAxis, swipeMayStart, type SwipeAxis } from "@/lib/swipeTabs";
import { TODAY_DISMISS_COPY, decideDismiss, dismissDrag, dismissModule, dismissedIds, restoreDismissed, restoreLabel, subscribeDismissed } from "@/lib/todayDismiss";

/** The dismissed module ids for a league (in-memory per session, lib/todayDismiss.ts). */
function useDismissed(leagueId: string): readonly string[] {
  return useSyncExternalStore(subscribeDismissed, () => dismissedIds(leagueId), () => dismissedIds(leagueId));
}

function reduced(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** True when the touch began inside something that scrolls sideways or opts out: never hijack it. */
function inSideScroller(target: EventTarget | null, root: HTMLElement): boolean {
  let el = target instanceof Element ? target : null;
  while (el && el !== root) {
    if (el instanceof HTMLElement) {
      if (el.hasAttribute("data-no-swipe") || el.getAttribute("role") === "tablist") return true;
      const ox = getComputedStyle(el).overflowX;
      if ((ox === "auto" || ox === "scroll") && el.scrollWidth > el.clientWidth + 1) return true;
    }
    el = el.parentElement;
  }
  return false;
}

/**
 * A Today module the person can swipe left to dismiss, for this visit only (nothing is stored: a reload brings it back).
 * Touch and mouse share one pointer gesture; `touch-action: pan-y` leaves vertical scrolling to the browser, and only a
 * clearly horizontal drag (lib/swipeTabs axis lock) moves the card. A visible-on-focus Dismiss button covers keyboard and
 * screen-reader use. Leaving plays the shared Presence collapse (instant under reduced motion).
 */
export function DismissibleModule({ leagueId, id, label, children }: { leagueId: string; id: string; label: string; children: ReactNode }) {
  const dismissed = useDismissed(leagueId).includes(id);
  const bodyRef = useRef<HTMLDivElement>(null);
  const g = useRef<{ pointerId: number; x: number; y: number; t: number; axis: SwipeAxis; dx: number; dy: number; v: number } | null>(null);
  const swallowClick = useRef(false);

  function settle() {
    const el = bodyRef.current;
    if (!el) return;
    el.style.transition = reduced() ? "none" : `transform ${MOTION_MS.fast}ms ${easeCss("out")}`;
    el.style.transform = "";
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    g.current = null;
    if (!e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) return;
    const root = e.currentTarget;
    if (e.pointerType !== "mouse" && !swipeMayStart({ startX: e.clientX, viewportWidth: window.innerWidth, inHorizontalScroller: inSideScroller(e.target, root), edgeGuard: SWIPE_EDGE_GUARD })) return;
    if (e.pointerType === "mouse" && inSideScroller(e.target, root)) return;
    g.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, axis: "undecided", dx: 0, dy: 0, v: 0 };
    swallowClick.current = false;
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const s = g.current;
    if (!s || e.pointerId !== s.pointerId) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    const dt = Math.max(1, e.timeStamp - s.t);
    s.v = (dx - s.dx) / dt;
    s.dx = dx;
    s.dy = dy;
    s.t = e.timeStamp;
    if (s.axis === "undecided") s.axis = lockSwipeAxis(dx, dy);
    if (s.axis === "vertical") {
      g.current = null;
      return;
    }
    if (s.axis !== "horizontal") return;
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.setPointerCapture(e.pointerId);
    swallowClick.current = true;
    const el = bodyRef.current;
    if (el) {
      el.style.transition = "none";
      el.style.transform = `translateX(${dismissDrag(dx)}px)`;
    }
  }

  function onPointerUp() {
    const s = g.current;
    g.current = null;
    if (!s || s.axis !== "horizontal") return;
    if (decideDismiss(s.dx, s.dy, s.v)) dismissModule(leagueId, id);
    else settle();
  }

  function onPointerCancel() {
    if (g.current?.axis === "horizontal") settle();
    g.current = null;
  }

  return (
    <Presence show={!dismissed} variant="collapse" testId={`today-module-${id}`}>
      <div
        ref={bodyRef}
        className="relative"
        style={{ touchAction: "pan-y" }}
        data-dismissible={id}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onClickCapture={(e) => {
          if (swallowClick.current) {
            swallowClick.current = false;
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        <button
          type="button"
          className="sr-only focus:not-sr-only focus:absolute focus:right-2 focus:top-2 focus:z-10 text-xs font-bold"
          style={{ background: "var(--color-surface-raised)", color: "var(--color-text-primary)", border: "1px solid var(--color-border)", borderRadius: "var(--radius-pill)", padding: "6px 12px" }}
          aria-label={`${TODAY_DISMISS_COPY.action} ${label}`}
          data-testid={`today-dismiss-${id}`}
          onClick={() => dismissModule(leagueId, id)}
        >
          {TODAY_DISMISS_COPY.action}
        </button>
        {children}
      </div>
    </Presence>
  );
}

/** The quiet line at the bottom of Today: "Show N dismissed". Renders nothing while everything is showing. */
export function TodayRestoreLine({ leagueId }: { leagueId: string }) {
  const label = restoreLabel(useDismissed(leagueId).length);
  if (!label) return null;
  return (
    <button
      type="button"
      className="mx-auto bg-transparent py-2 text-xs underline"
      style={{ color: "var(--color-text-muted)" }}
      data-testid="today-restore-dismissed"
      onClick={() => restoreDismissed(leagueId)}
    >
      {label}
    </button>
  );
}
