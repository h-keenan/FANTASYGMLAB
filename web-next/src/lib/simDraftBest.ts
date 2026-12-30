import type { SimGamePlayer, SimPos } from './simGame';

/** One position's best-available read: it worked (a player, or nobody left) or it failed. A missing entry has not been read yet. */
export type SimBestRead = { kind: 'ok'; player: SimGamePlayer | null } | { kind: 'failed' };

export type SimBestStatus = 'ready' | 'none' | 'failed' | 'loading';

export interface SimBestChip {
  pos: SimPos;
  player: SimGamePlayer | null;
  status: SimBestStatus;
}

/**
 * What each best-available chip shows. "None left" is only said when a read succeeded and found nobody; a failed read is
 * "failed" (with a retry), and a player who was just drafted is never offered again: that position is "loading" until
 * the next read returns his replacement.
 */
export function simDraftBestChips(reads: Record<string, SimBestRead | undefined>, drafted: ReadonlySet<string>, positions: SimPos[]): SimBestChip[] {
  return positions.map((pos) => {
    const read = reads[pos];
    if (!read) return { pos, player: null, status: 'loading' as const };
    if (read.kind === 'failed') return { pos, player: null, status: 'failed' as const };
    if (!read.player) return { pos, player: null, status: 'none' as const };
    if (drafted.has(read.player.id)) return { pos, player: null, status: 'loading' as const };
    return { pos, player: read.player, status: 'ready' as const };
  });
}

export function simBestChipLabel(chip: SimBestChip): string {
  if (chip.status === 'ready' && chip.player) return `Best available ${chip.pos}: ${chip.player.name}`;
  if (chip.status === 'failed') return `Could not load the best ${chip.pos}. Tap to try again`;
  if (chip.status === 'loading') return `Loading the best ${chip.pos}`;
  return `No ${chip.pos} left`;
}
