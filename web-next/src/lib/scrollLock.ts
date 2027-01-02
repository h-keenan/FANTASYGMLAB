// Page scroll lock for pop-ups. The page NEVER MOVES while it is locked: `window.scrollY` stays what it was, so there is no
// position to put back when the pop-up closes.
//
// It used to pin <body> with `position: fixed; top: -scrollY`. That makes the page report scrollY 0 for as long as a pop-up
// is open, and everything after the close is a race to undo it: on an iPhone the browser's own history restore, a tap, or
// anything that read the offset in between could win, and the page landed at the top ("when I swipe out of a player it takes
// me to the top of the page"). Two parts replace it:
//   1. `overflow: hidden` on <html> stops wheel, keyboard and (iOS 16+) touch scrolling. Only on <html>: on <body> as well it
//      would make <body> the scroll container and break every sticky header.
//   2. iOS still pans the page when a touch has nothing of its own to scroll (a sheet already at its end, its header, the
//      backdrop). Those touch moves are cancelled; a touch a scroller inside the pop-up can use is left alone.
// Reference counted so nested locks compose; the first lock saves, the last unlock restores.

type Saved = { scrollY: number; overflow: string; release: () => void };

let depth = 0;
let saved: Saved | null = null;
const listeners = new Set<() => void>();

/** Is the page locked by a pop-up right now? (Pop-ups that lock the scroll without joining the overlay stack count too.) */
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

const SCROLLS = /^(auto|scroll|overlay)$/;
/** Controls that use a drag themselves (a slider, text selection). */
const DRAGS_ITSELF = "input, textarea, select, [contenteditable=true]";

/**
 * Can something between the finger and the page still scroll? Asked on a touch's FIRST move, which is a pixel or two in any
 * direction, so a sideways scroller counts whatever the angle. `dy` = how far the finger moved down (0 = not known yet).
 */
export function touchHasScroller(target: EventTarget | null, dy: number, doc: Document = document): boolean {
  let el = target instanceof Element ? target : null;
  if (el?.closest(DRAGS_ITSELF)) return true;
  for (; el && el !== doc.body && el !== doc.documentElement; el = el.parentElement) {
    const style = doc.defaultView?.getComputedStyle(el);
    if (!style) return false;
    if (el.scrollWidth - el.clientWidth > 1 && SCROLLS.test(style.overflowX)) return true;
    const room = el.scrollHeight - el.clientHeight;
    // Finger down = content scrolls up: needs something above. Finger up: needs something below.
    if (room > 1 && SCROLLS.test(style.overflowY) && (dy === 0 || (dy > 0 ? el.scrollTop > 0 : el.scrollTop < room - 1))) return true;
  }
  return false;
}

/** Cancels the touch moves that would pan the page behind the pop-up. Returns the remover. */
function blockPagePan(doc: Document): () => void {
  let x = 0;
  let y = 0;
  /** Decided on the first real move of a touch, then kept: a scroll that reaches its end must not freeze mid-gesture. */
  let allowed: boolean | null = null;
  const onStart = (event: TouchEvent) => {
    allowed = null;
    x = event.touches[0]?.clientX ?? 0;
    y = event.touches[0]?.clientY ?? 0;
  };
  const onMove = (event: TouchEvent) => {
    if (event.touches.length !== 1 || !event.cancelable) return; // two fingers = zoom
    const dx = event.touches[0].clientX - x;
    const dy = event.touches[0].clientY - y;
    if (allowed === null) {
      if (dx === 0 && dy === 0) return;
      allowed = touchHasScroller(event.target, dy, doc);
    }
    if (!allowed) event.preventDefault();
  };
  doc.addEventListener("touchstart", onStart, { passive: true, capture: true });
  doc.addEventListener("touchmove", onMove, { passive: false });
  return () => {
    doc.removeEventListener("touchstart", onStart, { capture: true });
    doc.removeEventListener("touchmove", onMove);
  };
}

export function lockScroll(doc: Document = document): void {
  depth += 1;
  if (depth > 1) return;
  const root = doc.documentElement;
  saved = { scrollY: doc.defaultView?.scrollY ?? 0, overflow: root.style.overflow, release: blockPagePan(doc) };
  root.style.overflow = "hidden";
  doc.body.setAttribute("data-overlay-open", "");
  notify();
}

/**
 * The page under the pop-up just became a DIFFERENT page (the player picked another Fantasy Sim page from the navigator
 * menu, which is itself a pop-up) and was scrolled to `top`: that is now the position to keep. Returns false when nothing is locked.
 */
export function retargetLockedScroll(top = 0): boolean {
  if (depth === 0 || !saved) return false;
  saved.scrollY = Math.max(0, top);
  return true;
}

export function unlockScroll(doc: Document = document): void {
  if (depth === 0) return;
  depth -= 1;
  if (depth > 0 || !saved) return;
  const { scrollY, overflow, release } = saved;
  saved = null;
  release();
  doc.documentElement.style.overflow = overflow;
  doc.body.removeAttribute("data-overlay-open");
  // Normally a no-op. iOS can nudge the page to show a focused search field above the keyboard: put that back.
  const win = doc.defaultView;
  if (win && Math.abs((win.scrollY ?? 0) - scrollY) > 1) win.scrollTo({ top: scrollY, left: 0, behavior: "instant" as ScrollBehavior });
  notify();
}

/** Test hook: forget all state. */
export function __resetScrollLock(): void {
  saved?.release();
  document.documentElement.style.overflow = "";
  document.body.removeAttribute("data-overlay-open");
  depth = 0;
  saved = null;
}
