/**
 * The Trade Finder's three collapsible modules and their one-line summaries, the website's exact titles and wording
 * (web-next TradeFinderContent.tsx). Pure. Sentence case, middle dots, no em-dashes.
 */
import type { CompactTone } from './compactModule.ts';

export const FINDER_MODULE_TITLES = {
  players: "Players you'd trade away",
  picks: "Picks you'd trade away",
  want: 'What you want back',
} as const;

export type ReturnScope = 'any' | 'picks' | 'players';

export interface FinderPart {
  key: string;
  text: string;
  strong?: boolean;
  tone?: CompactTone;
}

/** "3 selected" and up to three short names, or "Pick from N players". */
export function playersParts(selectedNames: readonly string[], selectedCount: number, rosterCount: number): FinderPart[] {
  if (selectedCount === 0) return [{ key: 'sel', text: `Pick from ${rosterCount} players`, tone: 'muted' }];
  return [
    { key: 'sel', text: `${selectedCount} selected`, strong: true, tone: 'accent' },
    ...(selectedNames.length > 0 ? [{ key: 'names', text: selectedNames.slice(0, 3).join(', ') }] : []),
  ];
}

/** "2 selected", or "N picks you own", then the per-search cap. */
export function picksParts(selectedCount: number, ownedCount: number, maxPicks: number): FinderPart[] {
  return [
    selectedCount > 0 ? { key: 'sel', text: `${selectedCount} selected`, strong: true, tone: 'accent' } : { key: 'sel', text: `${ownedCount} picks you own`, tone: 'muted' },
    { key: 'max', text: `Up to ${maxPicks} per search` },
  ];
}

export function wantBackParts(scope: ReturnScope): FinderPart[] {
  return [
    { key: 'scope', text: scope === 'picks' ? 'Picks back' : scope === 'players' ? 'Players back' : 'Any return', strong: true },
    { key: 'hint', text: 'Tap to change', tone: 'muted' },
  ];
}
