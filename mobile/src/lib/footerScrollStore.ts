/**
 * Hide-on-scroll state for the app footer (port of web's useFooterHideOnScroll). Screens report their vertical scroll
 * offset (FOOTER_SCROLL in lib/footerScroll.ts); the state machine is bottomNav.nextFooterScroll, the same one web uses.
 * Module-level store like bottomPillStore: the screens and the footer live in different branches of the tree.
 */
import { nextFooterScroll } from './bottomNav.ts';

type Machine = ReturnType<typeof nextFooterScroll>;
const START: Machine = { hidden: false, lastY: 0, anchorY: 0, dir: 0 };
let machine: Machine = START;
const listeners = new Set<() => void>();
/** The UI-thread mirror (lib/footerScrollUI.ts), registered by the footer; kept out of this file so it stays plain JS. */
let mirror: { set: (hidden: boolean) => void; reset: () => void } | null = null;
export function setFooterMirror(m: typeof mirror): void {
  mirror = m;
}

export const footerScrollStore = {
  /** The footer is hidden by scrolling down. */
  get: (): boolean => machine.hidden,
  subscribe(l: () => void): () => void {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** A vertical scroll offset (pixels from the top; negative overscroll counts as the top). */
  report(y: number, pinned = false): void {
    const before = machine.hidden;
    machine = nextFooterScroll(machine, Math.max(0, y), pinned);
    if (machine.hidden !== before) {
      mirror?.set(machine.hidden);
      listeners.forEach((l) => l());
    }
  },
  /** A new page: back to shown, offset forgotten. */
  reset(): void {
    const before = machine.hidden;
    machine = START;
    mirror?.reset();
    if (before) listeners.forEach((l) => l());
  },
};

/** A scroll event from a vertical scroller (a horizontal carousel must never move the footer). */
export function isVerticalScroll(e: { contentSize: { width: number; height: number }; layoutMeasurement: { width: number; height: number } }): boolean {
  return e.contentSize.width <= e.layoutMeasurement.width + 1 || e.contentSize.height > e.layoutMeasurement.height + 1;
}
