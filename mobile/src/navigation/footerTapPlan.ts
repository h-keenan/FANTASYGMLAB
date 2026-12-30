/** What a footer tap does. Pure, so the node test runner can check every case (see footerNavigation.ts for the effects). */
export type FooterTapPlan =
  /** The open tab again: `tabPress` (pop its stack to the root, then scroll to the top). */
  | 'tab-press'
  /** A tab opened before, tabs are on top: switch to it, nothing rebuilt. */
  | 'switch'
  /** A tab opened before, but a page is open above the tabs: close it and show that tab. */
  | 'switch-from-above'
  /** A tab not opened yet, or the tabs show another league: navigate by page name (the root router builds the Tabs host). */
  | 'navigate';

export function planFooterTap(input: {
  hasTabs: boolean;
  sameLeague: boolean;
  tabsFocused: boolean;
  focusedKey: string | null;
  key: string;
  mounted: boolean;
}): FooterTapPlan {
  if (!input.hasTabs || !input.sameLeague) return 'navigate';
  if (input.tabsFocused && input.focusedKey === input.key) return 'tab-press';
  if (input.mounted) return input.tabsFocused ? 'switch' : 'switch-from-above';
  return 'navigate';
}
