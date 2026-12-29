import { FOOTER_ALWAYS_SHOW_TOP_PX, FOOTER_HIDE_THRESHOLD_PX } from './bottomNav.ts';

export type FooterScrollState = { hidden: boolean; lastY: number; anchorY: number; dir: number };

/** Same rule as bottomNav.nextFooterScroll (unpinned). A worklet so it can run on the UI thread. */
export function stepFooterScroll(prev: FooterScrollState, y: number): FooterScrollState {
  'worklet';
  if (y <= FOOTER_ALWAYS_SHOW_TOP_PX) return { hidden: false, lastY: y, anchorY: y, dir: 0 };
  const dir = y > prev.lastY ? 1 : y < prev.lastY ? -1 : prev.dir;
  if (dir === 0) return { hidden: prev.hidden, lastY: y, anchorY: prev.anchorY, dir };
  const anchorY = dir === prev.dir ? prev.anchorY : prev.lastY;
  const moved = y - anchorY;
  const hidden = moved >= FOOTER_HIDE_THRESHOLD_PX ? true : moved <= -FOOTER_HIDE_THRESHOLD_PX ? false : prev.hidden;
  return { hidden, lastY: y, anchorY, dir };
}

