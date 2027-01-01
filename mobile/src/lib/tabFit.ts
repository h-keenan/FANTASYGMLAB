// Twin file: web-next/src/lib/tabFit.ts and mobile/src/lib/tabFit.ts stay identical.
//
// One rule for the size of a tab label (Module 2): 15 px, and when the labels of one row do not fit the row, a little smaller, never
// under 13 px and never a cut word. When even 13 px does not fit, the row scrolls sideways (the callers do that).

export const TAB_FONT_MAX = 15;
export const TAB_FONT_MIN = 13;
/** Average width of one label character, as a share of the font size (semibold sans, sentence case). */
const CHAR_EM = 0.56;
/** Room one tab needs around its label (both paddings and the gap to the next tab), in px. */
const TAB_CHROME = 28;

/** The label size (px) for a row `width` px wide holding these labels. */
export function tabFontSize(width: number, labels: readonly string[]): number {
  if (!(width > 0) || labels.length === 0) return TAB_FONT_MAX;
  const chars = labels.reduce((sum, label) => sum + label.length, 0);
  const room = width - labels.length * TAB_CHROME;
  const fit = room / (chars * CHAR_EM);
  return Math.max(TAB_FONT_MIN, Math.min(TAB_FONT_MAX, Math.floor(fit * 2) / 2));
}

/** True when the labels do not fit the row even at the smallest size: the row then scrolls sideways (each tab keeps its whole label). */
export function tabsOverflow(width: number, labels: readonly string[]): boolean {
  if (!(width > 0) || labels.length === 0) return false;
  const chars = labels.reduce((sum, label) => sum + label.length, 0);
  return chars * CHAR_EM * TAB_FONT_MIN + labels.length * TAB_CHROME > width;
}
