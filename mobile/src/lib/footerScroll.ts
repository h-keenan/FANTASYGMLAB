import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

import { footerScrollStore, isVerticalScroll } from './footerScrollStore.ts';

/**
 * Spread on a screen's vertical ScrollView / FlatList / SectionList so the footer hides while scrolling down and returns
 * scrolling up: `<ScrollView {...FOOTER_SCROLL}>`. A screen that already has its own onScroll calls `reportFooterScroll(e)` from it.
 */
export function reportFooterScroll(e: NativeSyntheticEvent<NativeScrollEvent>): void {
  const n = e.nativeEvent;
  if (!isVerticalScroll(n)) return;
  footerScrollStore.report(n.contentOffset.y);
}

export const FOOTER_SCROLL = { onScroll: reportFooterScroll, scrollEventThrottle: 16 } as const;
