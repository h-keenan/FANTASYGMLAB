/**
 * The Trade Hub filter chips as ONE row, like the website's TradeHubFilters: "All (N)", one chip per impact tag present on the board
 * (Buy Low, Sell High, High Impact), then one chip per position on the board (only when there is more than one). Tapping an active
 * chip clears it. Pure. Counts come from the ideas the server already returned.
 */

export type ImpactChipKey = 'buy_low' | 'sell_high' | 'high_impact';

const IMPACT_LABELS: Record<ImpactChipKey, string> = { buy_low: 'Buy Low', sell_high: 'Sell High', high_impact: 'High Impact' };
const IMPACT_ORDER: readonly ImpactChipKey[] = ['buy_low', 'sell_high', 'high_impact'];
const POSITION_ORDER = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF', 'DL', 'LB', 'DB'];

export interface ChipIdea {
  impact_tag?: string | null;
  package: { send: ReadonlyArray<{ asset_type: string; position?: string | null }>; receive: ReadonlyArray<{ asset_type: string; position?: string | null }> };
}

/** Positions involved in an idea (both sides, players only), deduped. */
export function ideaPositions(idea: ChipIdea): string[] {
  const seen = new Set<string>();
  for (const asset of [...idea.package.send, ...idea.package.receive]) {
    if (asset.asset_type === 'player' && asset.position) seen.add(asset.position);
  }
  return [...seen];
}

/** Every position on the board in a stable fantasy-friendly order. */
export function boardPositions(ideas: readonly ChipIdea[]): string[] {
  const all = new Set<string>();
  for (const idea of ideas) for (const pos of ideaPositions(idea)) all.add(pos);
  const rank = (pos: string) => (POSITION_ORDER.indexOf(pos) === -1 ? 99 : POSITION_ORDER.indexOf(pos));
  return [...all].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

export interface HubChip {
  key: string;
  kind: 'all' | 'impact' | 'position';
  label: string;
  /** The impact tag or the position code; null for "All". */
  value: string | null;
}

/** The chips in row order. Empty when there are no ideas. */
export function hubChips(ideas: readonly ChipIdea[]): HubChip[] {
  if (ideas.length === 0) return [];
  const chips: HubChip[] = [{ key: 'all', kind: 'all', label: `All (${ideas.length})`, value: null }];
  for (const tag of IMPACT_ORDER) {
    const count = ideas.filter((idea) => idea.impact_tag === tag).length;
    if (count > 0) chips.push({ key: tag, kind: 'impact', label: `${IMPACT_LABELS[tag]} (${count})`, value: tag });
  }
  const positions = boardPositions(ideas);
  if (positions.length > 1) for (const pos of positions) chips.push({ key: `pos-${pos}`, kind: 'position', label: pos, value: pos });
  return chips;
}

export interface HubFilter {
  impact: ImpactChipKey | null;
  position: string | null;
}

/** The filter after a chip is tapped: "All" clears both, a tapped active chip clears just its own kind. */
export function applyChip(filter: HubFilter, chip: HubChip): HubFilter {
  if (chip.kind === 'all') return { impact: null, position: null };
  if (chip.kind === 'impact') return { ...filter, impact: filter.impact === chip.value ? null : (chip.value as ImpactChipKey) };
  return { ...filter, position: filter.position === chip.value ? null : chip.value };
}

export function isChipActive(filter: HubFilter, chip: HubChip): boolean {
  if (chip.kind === 'all') return !filter.impact && !filter.position;
  if (chip.kind === 'impact') return filter.impact === chip.value;
  return filter.position === chip.value;
}
