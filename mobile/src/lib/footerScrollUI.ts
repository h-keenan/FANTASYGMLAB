/**
 * Footer hide-on-scroll decided on the UI thread.
 *
 * The scroll event of a Reanimated scroll handler runs on the UI thread, where the hide/show decision below is made and written to a
 * shared value the footer reads in its own animated style: no event crosses to JS, so a busy JS thread (a page mounting) can never make
 * the footer lag the finger. The decision is the same rule as `bottomNav.nextFooterScroll` (the web uses that one); a test feeds both the
 * same random scrolls and requires the same answer. Screens that still use the plain JS `FOOTER_SCROLL` write the same shared value from JS.
 */
import { makeMutable, useAnimatedScrollHandler } from 'react-native-reanimated';

import { stepFooterScroll, type FooterScrollState } from './footerStep.ts';

/** 1 while the footer is hidden by scrolling, else 0. The footer animates toward it. */
export const footerHiddenSV = makeMutable(0);
/** The decision machine's memory, on the UI runtime. */
const stateSV = makeMutable<FooterScrollState>({ hidden: false, lastY: 0, anchorY: 0, dir: 0 });

/**
 * The open page's scroll offset, for the header's ribbon (it folds away once the page is scrolled). Not reset on a page change: a header
 * reacts only to scrolling that happens while its own page is open, so a page left half-way down keeps its ribbon folded.
 */
export const pageScrollYSV = makeMutable(0);

/** onScroll for a Reanimated scroller (Animated.ScrollView / Animated.FlatList): runs entirely on the UI thread. */
export function useFooterScrollHandler() {
  return useAnimatedScrollHandler({
    onScroll: (e) => {
      // A horizontal carousel must never move the footer.
      if (e.contentSize.width > e.layoutMeasurement.width + 1 && e.contentSize.height <= e.layoutMeasurement.height + 1) return;
      const y = Math.max(0, e.contentOffset.y);
      pageScrollYSV.value = y;
      const next = stepFooterScroll(stateSV.value, y);
      stateSV.value = next;
      const want = next.hidden ? 1 : 0;
      if (footerHiddenSV.value !== want) footerHiddenSV.value = want;
    },
  });
}

/** A new page: back to shown. Safe from JS. */
export function resetFooterScrollUI(): void {
  stateSV.value = { hidden: false, lastY: 0, anchorY: 0, dir: 0 };
  footerHiddenSV.value = 0;
}

/** Mirror a JS-side decision (screens on the plain FOOTER_SCROLL path) into the shared value the footer reads. */
export function setFooterHiddenFromJS(hidden: boolean): void {
  footerHiddenSV.value = hidden ? 1 : 0;
  stateSV.value = { ...stateSV.value, hidden };
}
