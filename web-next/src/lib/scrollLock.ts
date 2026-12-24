// Body scroll lock for pop-ups, safe on iOS Safari. `overflow: hidden` on <body> does not stop iOS from scrolling the page
// behind a sheet (and a page scrolled before opening drifts the layout viewport from the visible one). The reliable
// technique is to pin the body with `position: fixed; top: -scrollY`, then restore the exact scroll position on release.
// Reference counted so nested locks compose; the first lock saves, the last unlock restores.

type Saved = { scrollY: number; style: Record<string, string> };

const PROPS = ["position", "top", "left", "right", "width", "overflow"] as const;
let depth = 0;
let saved: Saved | null = null;
const listeners = new Set<() => void>();

/** Is the page pinned by a pop-up right now? (Pop-ups that lock the scroll without joining the overlay stack count too.) */
export function isScrollLocked(): boolean {
  return depth > 0;
}

export function subscribeScrollLock(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify(): void {
  listeners.forEach((listener) => listener());
}

export function lockScroll(doc: Document = document): void {
  depth += 1;
  if (depth > 1) return;
  const win = doc.defaultView;
  const body = doc.body;
  const scrollY = win?.scrollY ?? 0;
  saved = { scrollY, style: {} };
  for (const prop of PROPS) saved.style[prop] = body.style[prop];
  body.style.position = "fixed";
  body.style.top = `-${scrollY}px`;
  body.style.left = "0";
  body.style.right = "0";
  body.style.width = "100%";
  body.style.overflow = "hidden";
  body.setAttribute("data-overlay-open", "");
  notify();
}

/**
 * The page under the pop-up just became a DIFFERENT page (the player picked another Fantasy Sim page from the navigator
 * menu, which is itself a pop-up): the offset the lock will restore belongs to the page they left. Re-aim it, so the
 * release lands the new page at `top` instead of at the old page's offset. Returns false when nothing is locked (the
 * caller's own `window.scrollTo` already did the job).
 */
export function retargetLockedScroll(top = 0, doc: Document = document): boolean {
  if (depth === 0 || !saved) return false;
  saved.scrollY = Math.max(0, top);
  doc.body.style.top = `${-saved.scrollY}px`;
  return true;
}

export function unlockScroll(doc: Document = document): void {
  if (depth === 0) return;
  depth -= 1;
  if (depth > 0 || !saved) return;
  const body = doc.body;
  const { scrollY, style } = saved;
  saved = null;
  for (const prop of PROPS) body.style[prop] = style[prop];
  body.removeAttribute("data-overlay-open");
  notify();
  // Instant, not smooth: a `scroll-behavior: smooth` page would otherwise animate back from the top.
  const win = doc.defaultView;
  if (!win) return;
  const restore = () => win.scrollTo({ top: scrollY, left: 0, behavior: "instant" as ScrollBehavior });
  restore();
  holdPosition(win, scrollY, restore);
}

/**
 * Closing the last pop-up also pops its browser-history entry (lib/overlayHistory.ts), and WebKit may restore a scroll
 * position for that traversal asynchronously, using the offset it recorded while the body was pinned (window.scrollY is 0
 * then): the page jumped to the top after a close that ran outside a tap (a swipe-dismiss timer). So for a short window
 * after release, any drift from the saved offset (a popstate, the next frames) is corrected. A user scroll ends the hold.
 */
function holdPosition(win: Window, target: number, restore: () => void): void {
  if (typeof win.addEventListener !== "function") return;
  let done = false;
  let frames = 0;
  const check = () => {
    if (!done && Math.abs((win.scrollY ?? 0) - target) > 1) restore();
  };
  const stop = () => {
    if (done) return;
    done = true;
    win.removeEventListener("popstate", onPop);
    win.removeEventListener("scroll", check);
    win.removeEventListener("touchstart", stop);
    win.removeEventListener("wheel", stop);
    win.clearTimeout(timer);
  };
  const onPop = () => {
    check();
    win.setTimeout(check, 0);
    win.setTimeout(check, 120);
  };
  const tick = () => {
    if (done || frames++ >= 6) return;
    check();
    win.requestAnimationFrame?.(tick);
  };
  win.addEventListener("popstate", onPop);
  // A scroll event is dispatched in the rendering step BEFORE the frame paints, so a drift (WebKit's late traversal restore) is put
  // back before it can be seen; the popstate / frame checks alone can run a frame after the browser already painted the top.
  win.addEventListener("scroll", check, { passive: true });
  win.addEventListener("touchstart", stop, { passive: true });
  win.addEventListener("wheel", stop, { passive: true });
  const timer = win.setTimeout(stop, 700);
  win.requestAnimationFrame?.(tick);
}

/** Test hook: forget all state. */
export function __resetScrollLock(): void {
  depth = 0;
  saved = null;
}
