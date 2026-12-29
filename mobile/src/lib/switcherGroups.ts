/**
 * The league switcher sheet is a list of GROUPS, so sports and games can be added later without reshaping it (founder 2026-12-29:
 * the header switcher "will also be a main way to swap between sports and games"). Today: the saved leagues, then the games.
 * A new group is one more entry here plus its rows in components/LeagueSwitcherHeaderButton.tsx. Pure data, no React.
 */
export type SwitcherGroupKey = 'leagues' | 'games';

export interface SwitcherGroup {
  key: SwitcherGroupKey;
  /** Small caption over the group; null for the first group (the sheet's own title says it). */
  caption: string | null;
}

export function switcherGroups(): SwitcherGroup[] {
  return [
    { key: 'leagues', caption: null },
    { key: 'games', caption: 'Games' },
  ];
}
